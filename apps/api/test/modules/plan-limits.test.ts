import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PLAN_LIMITS, RESOURCES } from '../../src/modules/platform/billing-rules.js';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let tenantId: string;
let planCode: string;

const setLimit = (column: string, value: number | null) => w.db.run(`UPDATE plans SET ${column} = ? WHERE code = ?`, [value, planCode]);

before(async () => {
  w = await startWorld({ name: 'plan_limits', calcPort: 18128 });
  tenantId = (await w.sessions.admin.get('/context')).body.tenant.id;
  [{ plan_code: planCode }] = await w.db.query('SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]);
});
after(async () => {
  for (const r of RESOURCES) await setLimit(PLAN_LIMITS[r].column, null);
  await w.close();
});

describe('plan limits', () => {
  it('has wording and a plan column for every limit, and nothing else', async () => {
    const kinds = (await w.db.query('SELECT code FROM plan_limit_kinds')).map((k: any) => k.code).sort();
    assert.deepEqual(kinds, [...RESOURCES].sort());
    const columns = new Set((await w.db.query(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'plans'`)).map((r: any) => r.c));
    for (const r of RESOURCES) assert.ok(columns.has(PLAN_LIMITS[r].column), `plans.${PLAN_LIMITS[r].column}`);
  });

  it('shows usage against every limit on Subscription & Billing', async () => {
    const billing = (await w.sessions.admin.get('/org/billing')).body;
    assert.deepEqual(billing.limits.map((l: any) => l.code), ['users', 'entities', 'journals', 'connections', 'imports', 'ai_tokens', 'exports']);
    for (const r of RESOURCES) assert.equal(typeof billing.usage[r].used, 'number', r);
    assert.equal(billing.usage.connections.limit, null, 'existing plans stay unlimited');
  });

  it('limits accounting connections, not counting disconnected ones', async () => {
    await setLimit('max_connections', 1);
    const first = await w.sessions.admin.post('/connections', { connectorCode: 'FILES', name: 'One', settings: {} });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const second = await w.sessions.admin.post('/v1/connections', { connectorCode: 'FILES', name: 'Two', settings: {} });
    assert.equal(second.status, 403);
    // A v1 answer: the error is in the envelope.
    assert.equal(second.body.success, false);
    assert.equal(second.body.errors[0].code, 'PLAN_LIMIT');
    assert.match(second.body.errors[0].message, /allows 1 accounting connections/);
    await w.db.run(`UPDATE connections SET status = 'DISCONNECTED' WHERE id = ?`, [first.body.id]);
    assert.equal((await w.sessions.admin.post('/connections', { connectorCode: 'FILES', name: 'Three', settings: {} })).status, 201);
  });

  it('limits file imports a month, for uploads and for connector syncs alike', async () => {
    await setLimit('max_monthly_imports', 0);
    const upload = await w.sessions.admin.post('/statement-imports', { entityId: w.entityId, title: 'Over the limit' });
    assert.equal(upload.status, 403);
    assert.equal(upload.body.code, 'PLAN_LIMIT');
    const { ImportsService } = await import('../../src/modules/platform/imports.js');
    const imports = w.app.get(ImportsService);
    const { loadActor } = await import('../../src/auth/auth.js');
    const [admin] = await w.db.query(`SELECT id FROM users WHERE email = 'admin@test.example'`);
    await assert.rejects(
      imports.createFromRows((await loadActor(w.db, admin.id))!, 'CUSTOMERS', null, 'sync', [{ code: 'C1', name: 'Customer', currency: 'USD' }]),
      (e: any) => e.getStatus() === 403 && e.getResponse().code === 'PLAN_LIMIT',
    );
    await setLimit('max_monthly_imports', null);
    assert.equal((await w.sessions.admin.post('/statement-imports', { entityId: w.entityId, title: 'Allowed' })).status, 201);
  });

  it('limits AI usage a month by tokens', async () => {
    const [user] = await w.db.query(`SELECT id FROM users WHERE email = 'admin@test.example'`);
    const conversation = crypto.randomUUID();
    const now = new Date().toISOString().slice(0, 23).replace('T', ' ');
    await w.db.run(`INSERT INTO ai_conversations (id, tenant_id, user_id, entity_id, persona_code, title, created_at, updated_at)
      SELECT ?, ?, ?, ?, code, 'Usage', ?, ? FROM ai_personas LIMIT 1`, [conversation, tenantId, user.id, w.entityId, now, now]);
    await w.db.run(`INSERT INTO ai_messages (id, conversation_id, role, content, input_tokens, output_tokens, created_at) VALUES (?, ?, 'ASSISTANT', 'x', 700, 300, ?)`,
      [crypto.randomUUID(), conversation, now]);
    assert.equal((await w.sessions.admin.get('/org/billing')).body.usage.ai_tokens.used, 1000);
    await setLimit('max_monthly_ai_tokens', 1000);
    const asked = await w.sessions.admin.post('/copilot/ask', { entityId: w.entityId, persona: 'cfo', question: 'How are we doing?' });
    assert.equal(asked.status, 403);
    assert.equal(asked.body.code, 'PLAN_LIMIT');
    assert.match(asked.body.message, /AI tokens this month/);
  });

  it('lets an operator set and clear every limit on a plan', async () => {
    const { createOperator } = await import('../../src/modules/platform/operator.js');
    const created = await createOperator(w.db, { email: 'limits@ops.example', name: 'Limits', password: PASSWORD });
    const op = new Session();
    assert.equal((await op.post('/platform/auth/login', { email: 'limits@ops.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) })).status, 200);
    const reference = (await op.get('/platform/reference')).body;
    assert.deepEqual(reference.limits.map((l: any) => l.input), RESOURCES.map((r) => PLAN_LIMITS[r].input));
    assert.equal(reference.limits[0].count, undefined, 'only wording, column and field are sent');

    const [before] = await w.db.query('SELECT max_users FROM plans WHERE code = ?', [planCode]);
    assert.equal((await op.patch(`/platform/plans/${planCode}`, { maxConnections: 5, maxMonthlyAiTokens: 50000 })).status, 200);
    let [plan] = await w.db.query('SELECT max_connections, max_monthly_ai_tokens, max_users FROM plans WHERE code = ?', [planCode]);
    assert.deepEqual({ ...plan }, { max_connections: 5, max_monthly_ai_tokens: 50000, max_users: before.max_users }, 'limits not sent keep their value');
    assert.equal((await op.patch(`/platform/plans/${planCode}`, { maxConnections: null })).status, 200);
    [plan] = await w.db.query('SELECT max_connections, max_monthly_ai_tokens FROM plans WHERE code = ?', [planCode]);
    assert.deepEqual({ ...plan }, { max_connections: null, max_monthly_ai_tokens: 50000 }, 'a limit left out keeps its value');

    const made = await op.post('/platform/plans', { code: 'METERED', name: 'Metered', description: 'Test', price: '10', currency: 'USD', billingPeriod: 'MONTHLY', maxMonthlyImports: 3 });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const [metered] = await w.db.query('SELECT max_monthly_imports, max_users FROM plans WHERE code = ?', ['METERED']);
    assert.deepEqual({ ...metered }, { max_monthly_imports: 3, max_users: null });
  });
});
