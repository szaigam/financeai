import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let admin: Session;
let op: Session;
let tenantId: string;
let planCode: string;

const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };
const meter = (u: any, code: string) => u.meters.find((m: any) => m.code === code).by_month.at(-1) as number;
const exportCsv = (id: string) => fetch(`${Session.base}/api/report-builder/definitions/${id}/export?entityId=${w.entityId}&periodId=${w.period['2026-01']}&format=csv`, { headers: { cookie: admin.cookie } });

before(async () => {
  w = await startWorld({ name: 'usage', calcPort: 18155 });
  admin = w.sessions.admin;
  tenantId = (await admin.get('/context')).body.tenant.id;
  [{ plan_code: planCode }] = await w.db.query('SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]);
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'usage@ops.example', name: 'Usage', password: PASSWORD });
  op = new Session();
  ok(await op.post('/platform/auth/login', { email: 'usage@ops.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) }));
});
after(async () => {
  await w.db.run('UPDATE plans SET max_monthly_exports = NULL WHERE code = ?', [planCode]);
  await w?.close();
});

describe('usage metering', () => {
  it('counts API requests per organisation and day, after the response', async () => {
    const before = meter(ok(await admin.get('/org/usage')), 'API_REQUESTS');
    for (let i = 0; i < 5; i++) ok(await admin.get('/context'));
    await new Promise((r) => setTimeout(r, 300));
    const after = meter(ok(await admin.get('/org/usage')), 'API_REQUESTS');
    assert.ok(after >= before + 5, `${before} -> ${after}`);
    const [{ n }] = await w.db.query(`SELECT COUNT(*) AS n FROM usage_events WHERE meter_code = 'API_REQUESTS'`);
    assert.equal(Number(n), 0, 'requests are counted, not logged one by one');
  });

  it('records model calculations and statement uploads as events with who did them', async () => {
    const dcf = { free_cash_flows: '100,100', wacc: '10', terminal_method: 'PERPETUITY', terminal_growth: '0', net_debt: '200' };
    ok(await w.sessions.cfo.post('/corporate/calculate', { kind: 'dcf', assumptions: dcf }));
    ok(await w.sessions.maker.post('/statement-imports', { entityId: w.entityId, title: 'Metered upload' }), 201);
    const usage = ok(await admin.get('/org/usage?months=3'));
    assert.equal(usage.months.length, 3);
    assert.ok(meter(usage, 'MODEL_CALCULATIONS') >= 1);
    assert.equal(meter(usage, 'STATEMENT_IMPORTS'), 1);
    const [event] = await w.db.query(`SELECT user_id, subject_type FROM usage_events WHERE meter_code = 'STATEMENT_IMPORTS'`);
    assert.equal(event.user_id, (await w.db.query(`SELECT id FROM users WHERE email = 'maker@test.example'`))[0].id);
    assert.equal(event.subject_type, 'statement_import');
  });

  it('meters report exports and refuses one past the monthly export limit', async () => {
    const id = ok(await admin.post('/report-builder/definitions', { name: 'TB', sourceCode: 'TRIAL_BALANCE', columns: ['code', 'name', 'closing_debit'] }), 201).id;
    assert.equal((await exportCsv(id)).status, 200);
    assert.equal(meter(ok(await admin.get('/org/usage')), 'REPORT_EXPORTS'), 1);
    await w.db.run('UPDATE plans SET max_monthly_exports = 1 WHERE code = ?', [planCode]);
    const refused = await exportCsv(id);
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).code, 'PLAN_LIMIT');
    const limit = ok(await admin.get('/org/usage')).limits.find((l: any) => l.code === 'exports');
    assert.equal(limit.state, 'AT_LIMIT');
    const notes = ok(await admin.get('/workspace/notifications')).items.filter((i: any) => i.category === 'BILLING');
    assert.ok(notes.some((n: any) => n.topic === 'Usage limit reached' && /Report exports/.test(n.title)), JSON.stringify(notes));
    assert.ok(!ok(await w.sessions.maker.get('/workspace/notifications')).items.some((i: any) => i.category === 'BILLING'), 'only those who manage billing are told');

    ok(await op.post('/platform/add-ons', { code: 'EXPORTS_10', name: 'Ten more exports', description: 'Ten exports a month', grants: [{ kind: 'LIMIT', target: 'exports', quantity: 10 }] }), 201);
    ok(await op.post(`/platform/tenants/${tenantId}/add-ons`, { addOnCode: 'EXPORTS_10' }), 201);
    assert.equal((await exportCsv(id)).status, 200, 'an add-on raises the export limit through the same engine');
  });

  it('shows the operator every organisation\'s use, and refuses tenants', async () => {
    const platform = ok(await op.get('/platform/usage'));
    const api = platform.meters.find((m: any) => m.code === 'API_REQUESTS');
    assert.ok(api.total > 0 && api.tenants.some((t: any) => t.tenant_id === tenantId));
    assert.equal(ok(await op.get(`/platform/tenants/${tenantId}/usage`)).limits.length, 7);
    assert.equal((await admin.get('/platform/usage')).status, 401);
    assert.equal((await w.sessions.stranger.get('/org/usage')).body.meters.find((m: any) => m.code === 'REPORT_EXPORTS').by_month.at(-1), 0, 'each organisation sees only its own use');
  });
});
