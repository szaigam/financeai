import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;

before(async () => { w = await startWorld({ name: 'foundation', calcPort: 18125 }); });
after(async () => { await w.close(); });

/** A raw request, so headers and the /api/v1 prefix can be checked directly. */
async function raw(path: string, init: { method?: string; cookie?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const res = await fetch(`${Session.base}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.cookie ? { cookie: init.cookie } : {}), ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

describe('health checks', () => {
  it('answers liveness and readiness without signing in', async () => {
    assert.deepEqual((await raw('/api/health')).body, { status: 'ok' });
    const ready = await raw('/api/ready');
    assert.equal(ready.status, 200);
    assert.deepEqual(ready.body, { status: 'ready', checks: { database: 'ok', engine: 'ok', schema: 'ok' } });
  });

  it('is not ready when the database is behind the code, and says so', async () => {
    const [last] = await w.db.query('SELECT name, applied_at FROM schema_migrations ORDER BY name DESC LIMIT 1');
    await w.db.run('DELETE FROM schema_migrations WHERE name = ?', [last.name]);
    try {
      const ready = await raw('/api/ready');
      assert.equal(ready.status, 503);
      assert.equal(ready.body.checks.schema, 'migrations_pending');
      const { pendingMigrations } = await import('../../src/db/migrate.js');
      assert.deepEqual(await pendingMigrations(w.db), [last.name]);
    } finally {
      await w.db.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', [last.name, last.applied_at]);
    }
    assert.equal((await raw('/api/ready')).status, 200);
  });
});

describe('sign-in lockout', () => {
  it('counts failures in the database, so every API instance shares them, and clears them on success', async () => {
    const email = 'maker@test.example';
    const failures = async () => Number((await w.db.query('SELECT failures FROM login_failures WHERE login_key = ?', [email]))[0]?.failures ?? 0);
    const before = await failures();
    assert.equal((await raw('/api/auth/login', { method: 'POST', body: { email, password: 'not the password at all' } })).status, 401);
    assert.equal(await failures(), before + 1, 'the legacy route records the failure in login_failures');
    assert.equal((await raw('/api/security/login', { method: 'POST', body: { email, password: 'still not the password' } })).status, 401);
    assert.equal(await failures(), before + 2, 'both sign-in routes count against the same record');
    assert.equal((await raw('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } })).status, 200);
    assert.equal(await failures(), 0, 'a successful sign-in clears it');
  });
});

describe('versioned addresses', () => {
  it('serves /api/v1 from the same handlers as /api', async () => {
    const cookie = w.sessions.admin.cookie;
    const plain = await raw('/api/context', { cookie });
    const versioned = await raw('/api/v1/context', { cookie });
    assert.equal(versioned.status, 200);
    // v1 wraps the same answer in the envelope (src/v1.ts).
    assert.equal(versioned.body.success, true);
    assert.deepEqual(versioned.body.data, plain.body);
    assert.equal((await raw('/api/v1/context')).status, 401, 'and still needs a session');
  });

  it('applies the plan check to /api/v1 exactly as to /api', async () => {
    const [tenant] = await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]);
    const cookie = w.sessions.checker.cookie;
    assert.notEqual((await raw('/api/v1/assurance/close', { cookie })).status, 403);
    await w.db.run(`DELETE FROM plan_modules WHERE module_code = 'close-checklist' AND plan_code = (SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?)`, [tenant.tenant_id]);
    assert.equal((await raw('/api/assurance/close', { cookie })).status, 403);
    assert.equal((await raw('/api/v1/assurance/close', { cookie })).status, 403);
  });

  it('applies the two-step check to sign-in on /api/v1', async () => {
    const user = await w.addUser('twostep', 'ACCOUNTANT');
    const { base32Decode, totp, totpStep } = await import('../../src/modules/platform/crypto.js');
    const enrol = await user.post('/security/mfa/enrol');
    assert.equal(enrol.status, 200, JSON.stringify(enrol.body));
    assert.equal((await user.post('/security/mfa/confirm', { code: totp(base32Decode(enrol.body.secret), totpStep()) })).status, 200);
    const res = await raw('/api/v1/auth/login', { method: 'POST', body: { email: 'twostep@test.example', password: PASSWORD } });
    assert.equal(res.status, 403);
    assert.equal(res.body.errors[0].code, 'MFA_REQUIRED');
  });
});

describe('OpenAPI document', () => {
  it('needs a sign-in', async () => {
    assert.equal((await raw('/api/v1/openapi.json')).status, 401);
  });

  it('lists every route with its access rule and plan feature', async () => {
    const doc = (await raw('/api/v1/openapi.json', { cookie: w.sessions.auditor.cookie })).body.data;
    assert.equal(doc.openapi, '3.1.0');
    const operations = Object.values(doc.paths).flatMap((p: any) => Object.values(p));
    assert.ok(operations.length > 450, `only ${operations.length} operations`);

    const health = doc.paths['/api/v1/health'].get;
    assert.deepEqual(health.security, []);
    const journal = doc.paths['/api/v1/journals/{id}/approve'].post;
    assert.deepEqual(journal.parameters, [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }]);
    assert.deepEqual(journal.security, [{ session: [] }]);
    assert.equal(journal['x-permission'], 'journal.approve');
    assert.ok(journal.responses['200'], 'the declared success status is used');
    const close = doc.paths['/api/v1/assurance/close'].get;
    assert.equal(close['x-permission'], 'assurance.read');
    assert.ok(close['x-plan-features'].includes('Close Checklist'));

    assert.ok(doc.paths['/api/platform/auth/login'].post, 'Super Admin routes are published at /api/platform');
    assert.equal(Object.keys(doc.paths).filter((k) => k.startsWith('/api/v1/platform')).length, 0);
    const operatorOnly = Object.entries(doc.paths).filter(([k]) => k.startsWith('/api/platform/'))
      .flatMap(([, ops]) => Object.values(ops as object)).filter((o: any) => o.security?.[0]?.operator);
    assert.ok(operatorOnly.length > 20, 'Super Admin routes are marked as needing the operator session');
  });
});

describe('data encryption key', () => {
  const A = 'a'.repeat(64);
  const B = 'b'.repeat(64);
  const restore: { current?: string; previous?: string } = {};
  before(() => {
    restore.current = process.env.DATA_ENCRYPTION_KEY;
    restore.previous = process.env.DATA_ENCRYPTION_KEYS_PREVIOUS;
  });
  after(() => {
    for (const [name, value] of [['DATA_ENCRYPTION_KEY', restore.current], ['DATA_ENCRYPTION_KEYS_PREVIOUS', restore.previous]] as const) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });

  async function signInWithCode(step: number) {
    const { base32Decode, totp, unseal } = await import('../../src/modules/platform/crypto.js');
    const [row] = await w.db.query(`SELECT m.secret_enc FROM user_mfa m JOIN users u ON u.id = m.user_id WHERE u.email = 'twostep@test.example'`);
    const s = new Session();
    const first = await s.post('/security/login', { email: 'twostep@test.example', password: PASSWORD });
    assert.equal(first.body.mfaRequired, true, JSON.stringify(first.body));
    const code = totp(base32Decode(unseal(row.secret_enc)), step);
    return (await s.post('/security/login/mfa', { challenge: first.body.challenge, code })).status;
  }

  it('keeps reading values sealed before the key existed, and moves them onto it', async () => {
    const { seal, unseal, keyId } = await import('../../src/modules/platform/crypto.js');
    const { rotateDataKey } = await import('../../src/modules/platform/rotate-data-key.js');
    const { totpStep } = await import('../../src/modules/platform/crypto.js');
    delete process.env.DATA_ENCRYPTION_KEY;
    delete process.env.DATA_ENCRYPTION_KEYS_PREVIOUS;
    const legacy = seal('secret');
    assert.equal(legacy.split('.').length, 3, 'without a key, development keeps the old form');

    process.env.DATA_ENCRYPTION_KEY = A;
    // The test user's two-step secret was sealed under the harness key, which now becomes a previous key.
    if (restore.current) process.env.DATA_ENCRYPTION_KEYS_PREVIOUS = restore.current;
    assert.equal(unseal(legacy), 'secret', 'old values still open');
    const sealed = seal('secret');
    assert.ok(sealed.startsWith(`v2.${keyId(Buffer.from(A, 'hex'))}.`));
    assert.equal(unseal(sealed), 'secret');

    const counts = await rotateDataKey(w.db);
    assert.ok(counts.user_mfa >= 1, JSON.stringify(counts));
    const [row] = await w.db.query(`SELECT m.secret_enc FROM user_mfa m JOIN users u ON u.id = m.user_id WHERE u.email = 'twostep@test.example'`);
    assert.ok(row.secret_enc.startsWith('v2.'));
    assert.deepEqual(Object.values(await rotateDataKey(w.db)).filter((n) => n > 0), [], 'a second run changes nothing');
    assert.equal(await signInWithCode(totpStep() + 1), 200, 'two-step sign-in works on the re-sealed secret');
  });

  it('rotates to a new key while the old one is listed as previous', async () => {
    const { unseal, totpStep } = await import('../../src/modules/platform/crypto.js');
    const { rotateDataKey } = await import('../../src/modules/platform/rotate-data-key.js');
    const [before] = await w.db.query(`SELECT m.secret_enc FROM user_mfa m JOIN users u ON u.id = m.user_id WHERE u.email = 'twostep@test.example'`);
    process.env.DATA_ENCRYPTION_KEY = B;
    delete process.env.DATA_ENCRYPTION_KEYS_PREVIOUS;
    assert.throws(() => unseal(before.secret_enc), /DATA_ENCRYPTION_KEYS_PREVIOUS/, 'an unknown key is named, not guessed');
    process.env.DATA_ENCRYPTION_KEYS_PREVIOUS = A;
    await rotateDataKey(w.db);
    delete process.env.DATA_ENCRYPTION_KEYS_PREVIOUS;
    // Codes are single use; let the next one through again, as platform.test.ts does.
    await w.db.run(`UPDATE user_mfa m JOIN users u ON u.id = m.user_id SET m.last_step = ? WHERE u.email = 'twostep@test.example'`, [totpStep() - 2]);
    assert.equal(await signInWithCode(totpStep() + 1), 200, 'works with the old key removed');
    const [audit] = await w.db.query(`SELECT action FROM platform_audit_log WHERE action = 'data_key.rotated' ORDER BY seq DESC LIMIT 1`);
    assert.equal(audit.action, 'data_key.rotated');
  });

  it('refuses to start in production without a key, and refuses a malformed one', async () => {
    const { config } = await import('../../src/config.js');
    const env = process.env.NODE_ENV;
    delete process.env.DATA_ENCRYPTION_KEY;
    process.env.NODE_ENV = 'production';
    try {
      assert.throws(() => config.dataKeys, /required in production/);
    } finally {
      if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
    }
    process.env.DATA_ENCRYPTION_KEY = 'short';
    assert.throws(() => config.dataKeys, /64 hex characters/);
    delete process.env.DATA_ENCRYPTION_KEY;
  });
});

describe('request ids', () => {
  it('returns a new id, or the caller\'s own when well formed', async () => {
    const fresh = (await raw('/api/health')).headers.get('x-request-id');
    assert.match(String(fresh), /^[0-9a-f-]{36}$/);
    assert.equal((await raw('/api/health', { headers: { 'x-request-id': 'trace-12345678' } })).headers.get('x-request-id'), 'trace-12345678');
    const replaced = (await raw('/api/health', { headers: { 'x-request-id': 'bad id <script>' } })).headers.get('x-request-id');
    assert.notEqual(replaced, 'bad id <script>');
  });
});

describe('rate limits', () => {
  async function setLimits(auth: string, api: string) {
    await w.db.run(`UPDATE platform_settings SET value = ? WHERE setting_key = 'auth_requests_per_minute'`, [auth]);
    await w.db.run(`UPDATE platform_settings SET value = ? WHERE setting_key = 'api_requests_per_minute'`, [api]);
    const { RateLimiter } = await import('../../src/rate-limit.js');
    w.app.get(RateLimiter).reload();
  }

  /** Counts reset each clock minute, so start a check well inside one. */
  async function freshMinute() {
    const into = Date.now() % 60_000;
    if (into > 50_000) await new Promise((r) => setTimeout(r, 60_000 - into + 50));
  }

  it('refuses sign-in attempts from one address above the limit, with a wait', async () => {
    await setLimits('3', '0');
    await freshMinute();
    const attempt = () => raw('/api/auth/login', { method: 'POST', body: { email: 'nobody@test.example', password: 'wrong' } });
    for (let i = 0; i < 3; i++) assert.equal((await attempt()).status, 401);
    const refused = await attempt();
    assert.equal(refused.status, 429);
    assert.equal(refused.body.code, 'RATE_LIMITED');
    assert.ok(Number(refused.headers.get('retry-after')) > 0);
    assert.equal((await raw('/api/v1/auth/login', { method: 'POST', body: { email: 'nobody@test.example', password: 'wrong' } })).status, 429, 'the versioned address shares the count');
    assert.equal((await raw('/api/health')).status, 200, 'health checks are never limited');
    await setLimits('0', '0');
  });

  it('counts other requests per session when a general limit is set', async () => {
    await setLimits('0', '2');
    await freshMinute();
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await raw('/api/context', { cookie: w.sessions.auditor.cookie })).status);
    const other = (await raw('/api/context', { cookie: w.sessions.cfo.cookie })).status;
    await setLimits('0', '0');
    assert.deepEqual(statuses, [200, 200, 429]);
    assert.equal(other, 200, 'another session has its own count');
  });
});
