import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

// The public website's API: configuration read as configured, enquiries stored before success is reported, no account
// discovery through password reset, one-time links that expire, and sign-up that reports the real email outcome.

let w: World;
const anon = () => new Session();
const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

before(async () => {
  w = await startWorld({ name: 'public_site', calcPort: 18204 });
  await w.db.run(`UPDATE platform_settings SET value = '3' WHERE setting_key = 'public_requests_per_hour'`);
});
after(async () => { await w?.close(); });

describe('public catalogue', () => {
  it('serves plans, limits and modules exactly as configured, with sample prices flagged', async () => {
    const d = ok(await anon().get('/public/plans'));
    const rows = await w.db.query('SELECT code, price, max_users, is_sample_price FROM plans WHERE is_active = 1 ORDER BY sort_order');
    assert.deepEqual(d.plans.map((p: any) => p.code), rows.map((r: any) => r.code));
    for (const r of rows) {
      const p = d.plans.find((x: any) => x.code === r.code);
      assert.equal(Number(p.price), Number(r.price));
      assert.equal(p.limits.users, r.max_users === null ? null : Number(r.max_users));
      assert.equal(p.is_sample_price, Boolean(r.is_sample_price));
    }
    // A change by the Super Admin shows at once: nothing is hard-coded on the site.
    await w.db.run(`UPDATE plans SET price = 123.4500 WHERE code = ?`, [rows[1].code]);
    assert.equal(ok(await anon().get('/public/plans')).plans[1].price, '123.4500');
    assert.equal(d.payments.live, false); // no live gateway in tests
  });

  it('lists features with the plans that include them, and integrations with honest statuses', async () => {
    const features = ok(await anon().get('/public/features'));
    const ratios = features.find((f: any) => f.code === 'ratios');
    assert.ok(ratios && ratios.plans.length > 0);
    const integrations = ok(await anon().get('/public/integrations'));
    assert.equal(integrations.find((i: any) => i.code === 'FILES').status, 'AVAILABLE');
    assert.ok(integrations.every((i: any) => ['AVAILABLE', 'BETA', 'NOT_CONFIGURED'].includes(i.status)));
    // OAuth providers with no registered platform app are not shown as ready.
    const zoho = integrations.find((i: any) => i.code === 'ZOHO_BOOKS');
    if (!process.env.ZOHO_CLIENT_ID) assert.equal(zoho.status, 'NOT_CONFIGURED');
    const site = ok(await anon().get('/public/site'));
    assert.equal(site.email_delivery, 'NOT_CONFIGURED');
    assert.equal(site.legal_entity, null); // not invented
    assert.ok(site.inquiry_types.length >= 4);
  });
});

describe('contact form', () => {
  const enquiry = { typeCode: 'SALES', name: 'Asha', email: 'asha@example.com', subject: 'Pricing', message: 'Please send pricing for three companies.' };

  it('validates, refuses automated submissions, stores before reporting success, and limits each address', async () => {
    assert.equal((await anon().post('/public/contact', { ...enquiry, email: 'not-an-email' })).status, 400);
    assert.equal((await anon().post('/public/contact', { ...enquiry, message: 'short' })).status, 400);
    assert.equal((await anon().post('/public/contact', { ...enquiry, typeCode: 'NOPE' })).status, 422);
    assert.equal((await anon().post('/public/contact', { ...enquiry, website: 'http://spam.example' })).status, 422);
    const r = ok(await anon().post('/public/contact', enquiry), 201);
    assert.equal(r.status, 'RECEIVED');
    assert.equal(r.notified_by_email, false); // no inbox or provider configured: not claimed
    const [row] = await w.db.query('SELECT * FROM contact_inquiries WHERE id = ?', [r.id]);
    assert.equal(row.email, 'asha@example.com');
    assert.equal(row.notification_status, 'NOT_CONFIGURED');
    // Limit 3 an hour: two more accepted, the next refused.
    ok(await anon().post('/public/contact', enquiry), 201);
    ok(await anon().post('/public/contact', enquiry), 201);
    assert.equal((await anon().post('/public/contact', enquiry)).status, 429);
    assert.equal((await w.db.query('SELECT COUNT(*) AS n FROM contact_inquiries'))[0].n, 3);
  });

  it('keeps enquiries away from signed-in users and anonymous callers', async () => {
    assert.ok([401, 403].includes((await w.sessions.admin.get('/platform/enquiries')).status));
    assert.ok([401, 403].includes((await anon().get('/platform/enquiries')).status));
  });
});

describe('password reset and email verification', () => {
  it('answers the same for any address and says when email cannot be sent', async () => {
    await w.db.run('DELETE FROM public_request_log');
    const known = ok(await anon().post('/public/password/forgot', { email: 'maker@test.example' }));
    const unknown = ok(await anon().post('/public/password/forgot', { email: 'nobody@test.example' }));
    assert.deepEqual(known, unknown);
    assert.deepEqual(known, { accepted: true, email_delivery: 'NOT_CONFIGURED' });
    assert.equal((await w.db.query("SELECT COUNT(*) AS n FROM account_tokens WHERE purpose = 'RESET'"))[0].n, 0);
  });

  it('resets with a valid link once, signs the old sessions out, and refuses used or expired links', async () => {
    const { issueAccountToken } = await import('../../src/modules/platform/public-site.js');
    const [user] = await w.db.query("SELECT id FROM users WHERE email = 'auditor@test.example'");
    const { token } = await issueAccountToken(w.db, user.id, 'RESET');
    assert.equal((await anon().post('/public/password/reset', { token, password: 'short' })).status, 422);
    ok(await anon().post('/public/password/reset', { token, password: 'a brand new long password' }));
    await new Promise((r) => setTimeout(r, 1100)); // tokens carry whole-second issue times
    assert.equal((await anon().post('/public/password/reset', { token, password: 'another long password!' })).status, 422);
    // The old session no longer works; the old password does not sign in; the new one does.
    assert.equal((await w.sessions.auditor.get('/auth/me')).status, 401);
    assert.equal((await anon().post('/auth/login', { email: 'auditor@test.example', password: PASSWORD })).status, 401);
    ok(await anon().post('/auth/login', { email: 'auditor@test.example', password: 'a brand new long password' }));
    // An expired link is refused.
    const second = await issueAccountToken(w.db, user.id, 'RESET');
    await w.db.run("UPDATE account_tokens SET expires_at = '2000-01-01 00:00:00' WHERE used_at IS NULL AND purpose = 'RESET'");
    assert.equal((await anon().post('/public/password/reset', { token: second.token, password: 'yet another long password' })).status, 422);
    const audit = await w.db.query("SELECT action FROM audit_log WHERE action = 'account.password_reset' AND subject_id = ?", [user.id]);
    assert.equal(audit.length, 1);
  });

  it('verifies an email address with its link', async () => {
    const { issueAccountToken } = await import('../../src/modules/platform/public-site.js');
    const [user] = await w.db.query("SELECT id FROM users WHERE email = 'cfo@test.example'");
    const { token } = await issueAccountToken(w.db, user.id, 'VERIFY');
    assert.equal((await anon().post('/public/email/verify', { token: 'x'.repeat(43) })).status, 422);
    ok(await anon().post('/public/email/verify', { token }));
    assert.ok((await w.db.query('SELECT email_verified_at FROM users WHERE id = ?', [user.id]))[0].email_verified_at);
    const state = ok(await w.sessions.cfo.get('/account/email-verification'));
    assert.ok(state.verified_at);
    assert.equal(ok(await w.sessions.cfo.post('/account/email-verification')).status, 'ALREADY_VERIFIED');
  });

  it('reports the real verification email outcome at sign-up', async () => {
    await w.db.run(`UPDATE platform_settings SET value = '1' WHERE setting_key = 'signup_enabled'`);
    const r = ok(await anon().post('/onboarding', {
      organisation: 'Web Co', name: 'Web Co Ltd', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS',
      adminName: 'Web Admin', email: 'web.admin@test.example', password: 'a long enough password',
    }), 201);
    assert.equal(r.verification_email, 'NOT_CONFIGURED');
    const [u] = await w.db.query("SELECT email_verified_at FROM users WHERE email = 'web.admin@test.example'");
    assert.equal(u.email_verified_at, null);
  });
});
