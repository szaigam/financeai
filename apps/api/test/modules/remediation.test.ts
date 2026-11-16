import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

// Remediation programme 2026-11-16: GAP-A01 support sessions, GAP-A03 inbound ERP webhooks, and the provider-backed
// routes that must say "not configured" instead of returning invented data.

let w: World;
let admin: Session;
let operator: Session;
let tenantId: string;
let strangerTenantId: string;

const QBO_KEY = 'qbo-verifier-test';
const XERO_KEY = 'xero-key-test';
const sign = (key: string, raw: string) => createHmac('sha256', key).update(raw).digest('base64');
const post = (path: string, raw: string, headers: Record<string, string> = {}) =>
  fetch(`${Session.base}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

before(async () => {
  w = await startWorld({ name: 'remediation', calcPort: 18190 });
  admin = w.sessions.admin;
  tenantId = (await admin.get('/context')).body.tenant.id;
  strangerTenantId = (await w.sessions.stranger.get('/context')).body.tenant.id;
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'op@platform.example', name: 'Olive Operator', password: PASSWORD });
  operator = new Session();
  const res = await operator.post('/platform/auth/login', { email: 'op@platform.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
});
after(async () => { await w.close(); });

/** Opens a support session and returns a client holding the impersonation cookie. */
async function supportSession(scope = 'READ_ONLY', tenant = tenantId) {
  const req = await operator.post('/platform/impersonation/request', { tenantId: tenant, reason: 'Investigating a report', durationMinutes: 30, scope });
  assert.equal(req.status, 201, JSON.stringify(req.body));
  const s = new Session();
  s.cookie = operator.cookie;
  const started = await s.post(`/platform/impersonation/${req.body.id}/start`);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.match(s.cookie, /^fin_session=/);
  return { id: req.body.id as string, s };
}

describe('GAP-A01 support sessions', () => {
  it('reads, never writes, and logs every request against the operator', async () => {
    for (const scope of ['READ_ONLY', 'DIAGNOSTIC_SUPPORT']) {
      const { id, s } = await supportSession(scope);
      const me = await s.get('/auth/me');
      assert.equal(me.status, 200);
      assert.equal(me.body.impersonation.operatorName, 'Olive Operator');
      const write = await s.post('/workspace/notifications/read', { keys: ['x'] });
      assert.equal(write.status, 403, scope);
      assert.equal(write.body.code, 'IMPERSONATION_READ_ONLY');
      const journal = await s.post('/journals', { entityId: w.entityId, date: '2026-03-01', narration: 'x', lines: [] });
      assert.equal(journal.status, 403);
      const log = await w.db.query('SELECT action, method, operator_id FROM impersonation_audit_log WHERE impersonation_id = ?', [id]);
      assert.ok(log.some((l: any) => l.action === 'REQUEST' && l.method === 'GET'));
      assert.equal(log.filter((l: any) => l.action === 'WRITE_REFUSED').length, 2);
    }
  });

  it('ends a session already in use when its request is revoked', async () => {
    const { id, s } = await supportSession();
    assert.equal((await s.get('/context')).status, 200);
    assert.equal((await operator.post(`/platform/impersonation/${id}/revoke`)).status, 200);
    const after = await s.get('/context');
    assert.equal(after.status, 401);
    assert.equal(after.body.code, 'IMPERSONATION_ENDED');
  });

  it('emergency revoke-all ends every live session for the organisation, and only that one', async () => {
    const a = await supportSession();
    const b = await supportSession();
    const other = await supportSession('READ_ONLY', strangerTenantId);
    const res = await operator.post('/platform/impersonation/revoke-all', { tenantId });
    assert.equal(res.status, 200);
    assert.ok(res.body.revoked >= 2);
    assert.equal((await a.s.get('/context')).status, 401);
    assert.equal((await b.s.get('/context')).status, 401);
    assert.equal((await other.s.get('/context')).status, 200);
    const log = await w.db.query(`SELECT action FROM platform_audit_log WHERE action = 'impersonation.revoke_all'`);
    assert.equal(log.length, 1);
  });

  it('refuses an impersonation token that names no request (forged or issued before this rule)', async () => {
    const [user] = await w.db.query(`SELECT id FROM users WHERE email = 'admin@test.example'`);
    const forged = new Session();
    forged.cookie = `fin_session=${jwt.sign({ is_impersonated: true, impersonated_by: 'x', operator_name: 'x', scope: 'READ_ONLY' }, 'test-jwt-secret', { subject: user.id, expiresIn: '10m' })}`;
    const res = await forged.get('/context');
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'IMPERSONATION_INVALID');
  });

  it('exit ends the session and records it', async () => {
    const { id, s } = await supportSession();
    const cookie = s.cookie;
    assert.equal((await s.post('/auth/exit-impersonation')).status, 200);
    const reuse = new Session();
    reuse.cookie = cookie;
    assert.equal((await reuse.get('/context')).status, 401);
    const [ended] = await w.db.query(`SELECT 1 AS x FROM impersonation_audit_log WHERE impersonation_id = ? AND action = 'SESSION_ENDED'`, [id]);
    assert.ok(ended);
  });

  it('names the operator in the tenant audit trail for anything recorded during a support session', async () => {
    const { audit } = await import('../../src/ledger/entities.js');
    await audit(w.db, { id: 'u', tenantId, name: 'Ada', impersonation: { isImpersonated: true, operatorName: 'Olive Operator' } } as any, 'test.action', 'x', 'y');
    const [row] = await w.db.query(`SELECT actor_name FROM audit_log WHERE action = 'test.action'`);
    assert.equal(row.actor_name, 'Ada (support session by operator Olive Operator)');
  });
});

describe('GAP-A03 inbound ERP webhooks', () => {
  let qbo: string;
  let xero: string;
  const qboBody = (realm: string, entity = 'Customer', id = '7') =>
    JSON.stringify({ eventNotifications: [{ realmId: realm, dataChangeEvent: { entities: [{ name: entity, id, operation: 'Update', lastUpdated: '2026-11-16T10:00:00Z' }] } }] });

  before(async () => {
    const created = await admin.post('/connections', { connectorCode: 'QUICKBOOKS', name: 'QBO', settings: { realm_id: '4620816365' } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    qbo = created.body.id;
    assert.equal((await admin.put(`/connections/${qbo}/datasets/CUSTOMERS`, { isEnabled: true, frequencyCode: 'MANUAL' })).status, 200);
    const x = await admin.post('/connections', { connectorCode: 'XERO', name: 'Xero', settings: { xero_tenant_id: 'xt-1' } });
    assert.equal(x.status, 201, JSON.stringify(x.body));
    xero = x.body.id;
  });

  it('fails closed when the server has no webhook key', async () => {
    delete process.env.QBO_WEBHOOK_VERIFIER_TOKEN;
    const raw = qboBody('4620816365');
    assert.equal((await post('/webhooks/quickbooks', raw, { 'intuit-signature': sign('anything', raw) })).status, 503);
    assert.equal((await post('/webhooks/not-a-connector', raw)).status, 404);
  });

  it('refuses a missing or wrong signature, in every environment', async () => {
    process.env.QBO_WEBHOOK_VERIFIER_TOKEN = QBO_KEY;
    const raw = qboBody('4620816365');
    assert.equal((await post('/webhooks/quickbooks', raw)).status, 401);
    assert.equal((await post('/webhooks/quickbooks', raw, { 'intuit-signature': sign('wrong-key', raw) })).status, 401);
    // Signed bytes must be the bytes received: re-serialised JSON with different spacing fails.
    assert.equal((await post('/webhooks/quickbooks', raw.replace('{', '{ '), { 'intuit-signature': sign(QBO_KEY, raw) })).status, 401);
    const [{ n }] = await w.db.query('SELECT COUNT(*) AS n FROM connector_webhook_deliveries');
    assert.equal(Number(n), 0);
  });

  it('stores a verified delivery once, queues events for the matching connection, and ignores a replay', async () => {
    const raw = qboBody('4620816365');
    const first = await post('/webhooks/quickbooks', raw, { 'intuit-signature': sign(QBO_KEY, raw) });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(first.body, { received: true, events: 1, queued: 1 });
    const replay = await post('/webhooks/quickbooks', raw, { 'intuit-signature': sign(QBO_KEY, raw) });
    assert.deepEqual(replay.body, { received: true, duplicate: true });
    const events = await w.db.query('SELECT tenant_id, connection_id, dataset_code, status, external_id FROM connector_webhook_events');
    assert.equal(events.length, 1);
    assert.deepEqual({ ...events[0] }, { tenant_id: tenantId, connection_id: qbo, dataset_code: 'CUSTOMERS', status: 'QUEUED', external_id: '7' });
  });

  it('records events for unknown accounts and for datasets not switched on, without queuing them', async () => {
    const unknown = qboBody('999');
    assert.equal((await post('/webhooks/quickbooks', unknown, { 'intuit-signature': sign(QBO_KEY, unknown) })).body.queued, 0);
    const vendor = qboBody('4620816365', 'Vendor', '8');
    assert.equal((await post('/webhooks/quickbooks', vendor, { 'intuit-signature': sign(QBO_KEY, vendor) })).body.queued, 0);
    const rows = await w.db.query(`SELECT status, tenant_id FROM connector_webhook_events WHERE status IN ('UNMATCHED','IGNORED') ORDER BY status`);
    assert.deepEqual(rows.map((r: any) => [r.status, r.tenant_id]), [['IGNORED', tenantId], ['UNMATCHED', null]]);
  });

  it('answers Xero intent-to-receive: 200 for a valid signature, 401 otherwise', async () => {
    process.env.XERO_WEBHOOK_KEY = XERO_KEY;
    const raw = JSON.stringify({ events: [], firstEventSequence: 0, lastEventSequence: 0, entropy: 'ABC' });
    assert.equal((await post('/webhooks/xero', raw, { 'x-xero-signature': sign(XERO_KEY, raw) })).status, 200);
    assert.equal((await post('/webhooks/xero', raw, { 'x-xero-signature': sign('nope', raw) })).status, 401);
  });

  it('processes the queue through the sync engine, retries, then dead-letters after the configured attempts', async () => {
    await w.db.run(`UPDATE platform_settings SET value = '2' WHERE setting_key = 'webhook_max_attempts'`);
    const { ConnectorWebhooksService } = await import('../../src/modules/connectors/webhooks.controller.js');
    const svc = w.app.get(ConnectorWebhooksService);
    // The connection has no OAuth credentials, so the engine's sync fails before any network call: a real failure path.
    await svc.processQueue();
    let [e] = await w.db.query(`SELECT status, attempts, last_error, sync_run_id, claim_token FROM connector_webhook_events WHERE connection_id = ? AND dataset_code = 'CUSTOMERS'`, [qbo]);
    assert.equal(e.status, 'QUEUED');
    assert.equal(Number(e.attempts), 1);
    assert.ok(e.last_error);
    assert.equal(e.claim_token, null);
    const [run] = await w.db.query('SELECT trigger_code, status, created_by FROM sync_runs WHERE id = ?', [e.sync_run_id]);
    assert.deepEqual({ ...run }, { trigger_code: 'WEBHOOK', status: 'FAILED', created_by: null });
    await svc.processQueue();
    [e] = await w.db.query(`SELECT status, attempts, processed_at FROM connector_webhook_events WHERE connection_id = ? AND dataset_code = 'CUSTOMERS'`, [qbo]);
    assert.equal(e.status, 'FAILED');
    assert.equal(Number(e.attempts), 2);
    assert.ok(e.processed_at);
  });

  it('shows integration history to the organisation and to nobody else', async () => {
    const mine = await admin.get(`/connections/${qbo}/webhook-events`);
    assert.equal(mine.status, 200);
    assert.ok(mine.body.length >= 2);
    assert.equal((await w.sessions.stranger.get(`/connections/${qbo}/webhook-events`)).status, 404);
    assert.equal((await w.sessions.stranger.get(`/connections/${xero}/webhook-events`)).status, 404);
  });
});

describe('Provider-backed routes report "not configured" instead of inventing data', () => {
  it('bank feed sync writes nothing and says no provider is connected', async () => {
    const bank = await w.sessions.maker.post('/bank-accounts', { entityId: w.entityId, accountId: w.account['1000'], name: 'Main', currency: 'USD', openingBalance: '0' });
    assert.equal(bank.status, 201, JSON.stringify(bank.body));
    const [{ n: before }] = await w.db.query('SELECT COUNT(*) AS n FROM bank_statement_lines');
    for (const path of ['sync', 'connect']) {
      const res = await admin.post(`/bank-accounts/${bank.body.id}/feed/${path}`, { provider: 'PLAID', publicToken: 'x' });
      assert.equal(res.status, 503, path);
      assert.equal(res.body.code, 'PROVIDER_NOT_CONFIGURED');
    }
    const [{ n: afterCount }] = await w.db.query('SELECT COUNT(*) AS n FROM bank_statement_lines');
    assert.equal(Number(afterCount), Number(before));
  });

  it('market data, address sales tax and e-invoice IRN return no invented figures', async () => {
    for (const path of ['/corporate/market/rates', '/corporate/market/peers']) {
      const res = await admin.get(path);
      assert.equal(res.status, 503, path);
      assert.equal(res.body.code, 'PROVIDER_NOT_CONFIGURED');
    }
    const tax = await admin.post('/tax/calculate-sales-tax', { entityId: w.entityId, amount: '100' });
    assert.equal(tax.status, 503);
    assert.equal(tax.body.combined_rate, undefined);
    assert.equal((await admin.post('/tax/einvoice/generate', { documentId: '00000000-0000-0000-0000-000000000000' })).status, 404);
    assert.equal((await w.sessions.auditor.post('/tax/einvoice/generate', { documentId: 'x' })).status, 403);
  });

  it('three-way match amount tolerance is a configured setting at 0, not an assumed 5.00', async () => {
    const [row] = await w.db.query(`SELECT value FROM platform_settings WHERE setting_key = 'three_way_match_tolerance_amount'`);
    assert.equal(row.value, '0');
  });
});

describe('Test email is sent through a real provider or refused, never logged as sent (migration 087)', () => {
  const sentLogs = async () => (await w.db.query(`SELECT status, provider_code FROM email_delivery_logs ORDER BY sent_at`));
  const provider = (id: string, adapter: string, password?: string) => operator.post('/platform/email/providers', {
    id, label: id, adapter, port: 587, fromAddress: 'ops@platform.example', fromName: 'Ops', isEnabled: true, isDefault: false, ...(password ? { password } : {}),
  });

  it('removed the seeded mock provider and the mock adapter', async () => {
    const list = (await operator.get('/platform/email/providers')).body;
    assert.ok(!list.some((p: any) => p.adapter === 'mock'));
    assert.equal((await provider('fake', 'mock')).status, 400);
  });

  it('refuses SMTP and SES, and a provider without an API key, writing no log', async () => {
    assert.ok([200, 201].includes((await provider('relay', 'smtp')).status));
    const smtp = await operator.post('/platform/email/send-test', { recipientEmail: 'a@b.example', templateCode: 'INVITATION', providerCode: 'relay' });
    assert.equal(smtp.status, 503);
    assert.ok([200, 201].includes((await provider('sg-nokey', 'sendgrid')).status));
    assert.equal((await operator.post('/platform/email/send-test', { recipientEmail: 'a@b.example', templateCode: 'INVITATION', providerCode: 'sg-nokey' })).status, 503);
    assert.equal((await sentLogs()).length, 0);
  });

  it('calls SendGrid and logs SENT only when it accepts; a refusal is logged FAILED', async () => {
    assert.ok([200, 201].includes((await provider('sg', 'sendgrid', 'SG.test-key')).status));
    const real = globalThis.fetch;
    const calls: { url: string; body: any; auth: string | null }[] = [];
    let answer = 202;
    globalThis.fetch = (async (url: any, init: any) => {
      if (String(url).startsWith('https://api.sendgrid.com/')) {
        calls.push({ url: String(url), body: JSON.parse(init.body), auth: new Headers(init.headers).get('authorization') });
        return new Response(null, { status: answer });
      }
      return real(url, init);
    }) as typeof fetch;
    try {
      const ok = await operator.post('/platform/email/send-test', { recipientEmail: 'a@b.example', templateCode: 'INVITATION', providerCode: 'sg' });
      assert.equal(ok.body.status, 'SENT');
      assert.equal(calls[0].auth, 'Bearer SG.test-key');
      assert.equal(calls[0].body.personalizations[0].to[0].email, 'a@b.example');
      assert.ok(!/Valued FinAI Customer|INV-2026-TEST/.test(JSON.stringify(calls[0].body)), 'no invented customer data');
      answer = 401;
      const refused = await operator.post('/platform/email/send-test', { recipientEmail: 'a@b.example', templateCode: 'INVITATION', providerCode: 'sg' });
      assert.equal(refused.body.status, 'FAILED');
    } finally {
      globalThis.fetch = real;
    }
    assert.deepEqual((await sentLogs()).map((l: any) => l.status), ['SENT', 'FAILED']);
  });
});
