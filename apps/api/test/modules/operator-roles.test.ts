import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let tenantId: string;
const operators: Record<string, { session: Session; id: string }> = {};

async function addOperator(key: string, roleCode: string) {
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: `${key}@ops.example`, name: key, password: PASSWORD, roleCode });
  const session = new Session();
  const res = await session.post('/platform/auth/login', { email: `${key}@ops.example`, password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  operators[key] = { session, id: created.id };
  return session;
}

const status = async (key: string, method: 'get' | 'post' | 'put' | 'patch', path: string, body: unknown = {}) =>
  (method === 'get' ? await operators[key].session.get(path) : await (operators[key].session as any)[method](path, body)).status;

before(async () => {
  w = await startWorld({ name: 'operator_roles', calcPort: 18126 });
  tenantId = (await w.sessions.admin.get('/context')).body.tenant.id;
  await addOperator('root', 'SUPER_ADMIN');
  await addOperator('support', 'SUPPORT');
  await addOperator('billing', 'BILLING');
  await addOperator('security', 'SECURITY');
});
after(async () => { await w.close(); });

describe('Super Admin roles', () => {
  it('tells each operator their role and areas', async () => {
    const me = (await operators.support.session.get('/platform/auth/me')).body;
    assert.equal(me.role, 'SUPPORT');
    assert.equal(me.roleLabel, 'Support Admin');
    assert.deepEqual(me.areas, { overview: false, tenants: false, plans: false, support: true });
  });

  it('lets support answer customers but not touch money, configuration or operators', async () => {
    assert.equal(await status('support', 'get', '/platform/support'), 200);
    assert.equal(await status('support', 'get', '/platform/tenants'), 200);
    assert.equal(await status('support', 'post', '/platform/announcements', { title: 'Hello', body: 'Maintenance tonight.', severityCode: 'INFO', startsOn: '2026-11-03' }) === 403, false);
    assert.equal(await status('support', 'post', `/platform/tenants/${tenantId}/suspend`, { reason: 'test' }), 403, 'viewing organisations is not managing them');
    assert.equal(await status('support', 'get', '/platform/payments'), 403);
    assert.equal(await status('support', 'get', '/platform/masters'), 403);
    assert.equal(await status('support', 'get', '/platform/audit'), 403);
    assert.equal(await status('support', 'post', '/platform/operators', { name: 'x', email: 'x@ops.example', password: PASSWORD, roleCode: 'SUPER_ADMIN' }), 403);
    assert.equal(await status('support', 'put', `/platform/operators/${operators.support.id}/role`, { roleCode: 'SUPER_ADMIN' }), 403, 'cannot promote itself');
  });

  it('lets billing change plans and payments, and nothing about security', async () => {
    assert.equal(await status('billing', 'get', '/platform/payments'), 200);
    assert.equal(await status('billing', 'get', '/platform/gateways'), 200);
    assert.equal(await status('billing', 'patch', '/platform/plans/NO_SUCH_PLAN', { name: 'x' }) === 403, false, 'plans are billing’s to change');
    assert.equal(await status('billing', 'get', '/platform/security'), 403);
    assert.equal(await status('billing', 'patch', '/platform/settings/session_hours', { value: '1' }), 403);
  });

  it('lets security read the audit log and configuration without changing configuration', async () => {
    assert.equal(await status('security', 'get', '/platform/audit'), 200);
    assert.equal(await status('security', 'get', '/platform/security'), 200);
    assert.equal(await status('security', 'get', '/platform/settings'), 200);
    assert.equal(await status('security', 'patch', '/platform/settings/session_hours', { value: '1' }), 403);
    assert.equal(await status('security', 'get', '/platform/payments'), 403);
    assert.equal(await status('security', 'get', '/platform/operator-roles'), 200, 'every operator can read what the roles mean');
  });

  it('lets only a Super Admin change a role, which applies at once and is audited', async () => {
    assert.equal(await status('root', 'put', `/platform/operators/${operators.root.id}/role`, { roleCode: 'SUPPORT' }), 403, 'not their own');
    assert.equal(await status('root', 'put', `/platform/operators/${operators.support.id}/role`, { roleCode: 'NOPE' }), 422);
    assert.equal(await status('support', 'get', '/platform/payments'), 403);
    assert.equal(await status('root', 'put', `/platform/operators/${operators.support.id}/role`, { roleCode: 'BILLING' }), 200);
    assert.equal(await status('support', 'get', '/platform/payments'), 200, 'the same session picks up the new role');
    assert.equal(await status('support', 'get', '/platform/support'), 403);
    const [entry] = await w.db.query(`SELECT detail FROM platform_audit_log WHERE action = 'operator.role_changed' ORDER BY seq DESC LIMIT 1`);
    assert.deepEqual(JSON.parse(entry.detail), { from: 'SUPPORT', to: 'BILLING' });
  });

  it('requires a role when adding an operator', async () => {
    assert.equal(await status('root', 'post', '/platform/operators', { name: 'New', email: 'new@ops.example', password: PASSWORD }), 400);
    assert.equal(await status('root', 'post', '/platform/operators', { name: 'New', email: 'new@ops.example', password: PASSWORD, roleCode: 'NOPE' }), 422);
    assert.equal(await status('root', 'post', '/platform/operators', { name: 'New', email: 'new@ops.example', password: PASSWORD, roleCode: 'SECURITY' }), 201);
  });

  it('gives every Super Admin route an area, so none is open by accident', async () => {
    const { ModulesContainer } = await import('@nestjs/core');
    const { routes } = await import('../../src/openapi.js');
    const operatorRoutes = routes(w.app.get(ModulesContainer)).filter((r) => r.operator);
    assert.ok(operatorRoutes.length > 50);
    const missing = operatorRoutes.filter((r) => !r.area).map((r) => `${r.method} ${r.path}`);
    assert.deepEqual(missing, []);
    const known = new Set([...(await w.db.query('SELECT code FROM operator_areas')).map((a: any) => a.code), 'self']);
    assert.deepEqual(operatorRoutes.filter((r) => !known.has(r.area!)).map((r) => `${r.path} ${r.area}`), []);
  });
});
