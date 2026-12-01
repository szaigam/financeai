import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let op: Session;
let admin: Session;
let tenantId: string;
let planCode: string;

const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };
const cap = (e: any, code: string) => e.capabilities.find((c: any) => c.code === code);
const allCapabilities = async () => ((await w.db.query('SELECT code FROM module_capabilities')) as { code: string }[]).map((c) => c.code);
const entityBody = (name: string) => ({ name, jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS' });
const companies = async () => Number((await w.db.query('SELECT COUNT(*) AS n FROM legal_entities WHERE tenant_id = ?', [tenantId]))[0].n);

before(async () => {
  w = await startWorld({ name: 'entitlements', calcPort: 18154 });
  admin = w.sessions.admin;
  tenantId = (await admin.get('/context')).body.tenant.id;
  [{ plan_code: planCode }] = await w.db.query('SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]);
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'entitlements@ops.example', name: 'Entitlements', password: PASSWORD });
  op = new Session();
  ok(await op.post('/platform/auth/login', { email: 'entitlements@ops.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) }));
});
after(async () => {
  await w.db.run('UPDATE plans SET max_entities = NULL WHERE code = ?', [planCode]);
  await w?.close();
});

describe('entitlements', () => {
  it('start with everything a plan has today, and say so to the organisation', async () => {
    const e = ok(await admin.get('/org/entitlements'));
    assert.equal(e.plan.code, planCode);
    assert.ok(e.capabilities.length >= 13);
    assert.ok(e.capabilities.every((c: any) => c.open), 'migration keeps every existing plan whole');
    assert.ok(e.limits.some((l: any) => l.code === 'entities' && 'used' in l && 'effective' in l));
    ok(await admin.get(`/tax/returns?entityId=${w.entityId}`));
    assert.equal((await admin.get('/platform/entitlements/registry')).status, 401, 'operator endpoints refuse tenant sessions');
  });

  it('enforce a capability removed from the plan in the API, and an organisation override can restore it', async () => {
    const rest = (await allCapabilities()).filter((c) => c !== 'tax.returns');
    ok(await op.put(`/platform/plans/${planCode}/capabilities`, { capabilities: rest }));
    const refused = await admin.get(`/tax/returns?entityId=${w.entityId}`);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'PLAN_CAPABILITY');
    ok(await admin.get('/tax/codes')); // the rest of the module still works
    assert.equal(cap(ok(await admin.get('/org/entitlements')), 'tax.returns').reason, 'PLAN');

    const restored = ok(await op.put(`/platform/tenants/${tenantId}/capabilities/tax.returns`, { enabled: true, reason: 'Pilot' }));
    assert.equal(cap(restored, 'tax.returns').open, true);
    ok(await admin.get(`/tax/returns?entityId=${w.entityId}`));
    ok(await op.put(`/platform/tenants/${tenantId}/capabilities/tax.returns`, { enabled: null, reason: 'End of pilot' }));
    assert.equal((await admin.get(`/tax/returns?entityId=${w.entityId}`)).status, 403);
    const audit = await w.db.query(`SELECT action FROM platform_audit_log WHERE action IN ('plan.capabilities_set','tenant.capability_override')`);
    assert.equal(audit.length, 3, 'every change is in the operator audit log');
  });

  it('let an add-on open a capability, and take it away again when the add-on ends', async () => {
    assert.equal((await op.post('/platform/add-ons', { code: 'BAD', name: 'Bad', description: 'x', grants: [{ kind: 'CAPABILITY', target: 'no.such' }] })).status, 422);
    ok(await op.post('/platform/add-ons', { code: 'TAX_RETURNS', name: 'Tax returns', description: 'Prepare and file returns', grants: [{ kind: 'CAPABILITY', target: 'tax.returns' }] }), 201);
    const assigned = ok(await op.post(`/platform/tenants/${tenantId}/add-ons`, { addOnCode: 'TAX_RETURNS', note: 'Bought by phone' }), 201);
    assert.equal(cap(assigned.entitlements, 'tax.returns').open, true);
    ok(await admin.get(`/tax/returns?entityId=${w.entityId}`));
    const ended = ok(await op.post(`/platform/tenants/${tenantId}/add-ons/${assigned.id}/end`));
    assert.equal(cap(ended, 'tax.returns').open, false);
    assert.equal((await admin.get(`/tax/returns?entityId=${w.entityId}`)).status, 403);
    ok(await op.put(`/platform/plans/${planCode}/capabilities`, { capabilities: await allCapabilities() }));
  });

  it('add an add-on\'s quantity to a plan limit', async () => {
    await w.db.run('UPDATE plans SET max_entities = ? WHERE code = ?', [await companies(), planCode]);
    const refused = await admin.post('/entities', entityBody('Over the limit'));
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'PLAN_LIMIT');
    ok(await op.post('/platform/add-ons', { code: 'EXTRA_COMPANIES', name: 'Two more companies', description: 'Adds two companies per unit', grants: [{ kind: 'LIMIT', target: 'entities', quantity: 2 }] }), 201);
    const { id } = ok(await op.post(`/platform/tenants/${tenantId}/add-ons`, { addOnCode: 'EXTRA_COMPANIES' }), 201);
    const limit = ok(await admin.get('/org/entitlements')).limits.find((l: any) => l.code === 'entities');
    assert.equal(limit.add_ons, 2);
    assert.equal(limit.effective, limit.plan + 2);
    ok(await admin.post('/entities', entityBody('Extra one')), 201);
    ok(await admin.post('/entities', entityBody('Extra two')), 201);
    const third = await admin.post('/entities', entityBody('Extra three'));
    assert.equal(third.status, 403);
    assert.match(third.body.message, /add-ons\) allows/);
    ok(await op.post(`/platform/tenants/${tenantId}/add-ons/${id}/end`));
    assert.equal(ok(await admin.get('/org/entitlements')).limits.find((l: any) => l.code === 'entities').add_ons, 0);
  });

  it('hold a limit when requests arrive at the same moment', async () => {
    await w.db.run('UPDATE plans SET max_entities = ? WHERE code = ?', [(await companies()) + 1, planCode]);
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => admin.post('/entities', entityBody(`Parallel ${i}`))));
    assert.deepEqual(results.map((r) => r.status).filter((s) => s === 201).length, 1, JSON.stringify(results.map((r) => r.status)));
    assert.ok(results.every((r) => r.status === 201 || r.body?.code === 'PLAN_LIMIT'));
    await w.db.run('UPDATE plans SET max_entities = NULL WHERE code = ?', [planCode]);
  });

  it('close and hide a module that is not released, whatever the plan says', async () => {
    assert.ok(ok(await admin.get('/context')).modules.some((m: any) => m.code === 'tax'));
    ok(await op.patch('/platform/modules/tax', { releaseStateCode: 'DISABLED' }));
    const refused = await admin.get('/tax/codes');
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'PLAN_MODULE');
    assert.ok(!ok(await admin.get('/context')).modules.some((m: any) => m.code === 'tax'), 'not shown in the menu');
    const e = ok(await admin.get('/org/entitlements'));
    assert.equal(e.modules.find((m: any) => m.code === 'tax').reason, 'RELEASE');
    assert.equal(cap(e, 'tax.codes').reason, 'RELEASE');
    ok(await op.patch('/platform/modules/tax', { releaseStateCode: 'PUBLISHED', version: '1.1' }));
    ok(await admin.get('/tax/codes'));
    const [unbuilt] = await w.db.query('SELECT code FROM modules WHERE parent_code IS NOT NULL AND route IS NULL LIMIT 1');
    if (unbuilt) assert.equal((await op.patch(`/platform/modules/${unbuilt.code}`, { releaseStateCode: 'PUBLISHED' })).status, 422, 'a screen that does not exist cannot be released');
  });

  it('close a module whose dependency is closed, and refuse a circle of dependencies', async () => {
    ok(await op.put('/platform/modules/consolidated-statements/dependencies', { dependsOn: ['intercompany'] }));
    assert.equal((await op.put('/platform/modules/intercompany/dependencies', { dependsOn: ['consolidated-statements'] })).status, 422);
    ok(await op.put(`/platform/tenants/${tenantId}/modules/intercompany`, { enabled: false, reason: 'Not used' }));
    const e = ok(await admin.get('/org/entitlements'));
    assert.equal(e.modules.find((m: any) => m.code === 'consolidated-statements').reason, 'DEPENDENCY');
    assert.equal(cap(e, 'consolidation.report').open, false);
    ok(await op.put(`/platform/tenants/${tenantId}/modules/intercompany`, { enabled: null, reason: 'Back' }));
    ok(await op.put('/platform/modules/consolidated-statements/dependencies', { dependsOn: [] }));
    assert.equal(cap(ok(await admin.get('/org/entitlements')), 'consolidation.report').open, true);
  });

  it('let an operator see one organisation\'s entitlements, and nobody else\'s data leaks through them', async () => {
    const e = ok(await op.get(`/platform/tenants/${tenantId}/entitlements`));
    assert.equal(e.plan.code, planCode);
    assert.equal((await op.get('/platform/tenants/00000000-0000-0000-0000-000000000000/entitlements')).status, 404);
    const registry = ok(await op.get('/platform/entitlements/registry'));
    assert.ok(registry.capabilities.find((c: any) => c.code === 'reports.export').rules.length === 2);
    assert.ok(registry.release_states.some((s: any) => s.code === 'PUBLISHED' && s.is_customer_available));
  });
});
