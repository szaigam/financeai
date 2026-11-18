import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let operator: Session;
let admin: Session;
let maker: Session;
let tenantId: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

before(async () => {
  w = await startWorld({ name: 'masters', calcPort: 18110 });
  admin = w.sessions.admin;
  maker = w.sessions.maker;
  tenantId = (await admin.get('/context')).body.tenant.id;
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'op@masters.example', name: 'Olive Operator', password: PASSWORD });
  operator = new Session();
  ok(await operator.post('/platform/auth/login', { email: 'op@masters.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) }));
});
after(async () => { await w.close(); });

describe('masters', () => {
  it('registers only tables that exist and hold no organisation data', async () => {
    const definitions = await w.db.query('SELECT table_name FROM master_definitions');
    assert.ok(definitions.length > 60);
    for (const { table_name: table } of definitions) {
      const columns = await w.db.query('SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table]);
      assert.ok(columns.length, `${table} does not exist`);
      assert.ok(!columns.some((c: any) => c.name === 'tenant_id'), `${table} holds organisation data`);
    }
  });

  it('opens every master without a fault', async () => {
    const groups = ok(await operator.get('/platform/masters'));
    for (const group of groups) for (const master of group.masters) ok(await operator.get(`/platform/masters/${master.table_name}`));
  });

  it('describes fields from the schema, with choices from foreign keys', async () => {
    const { fields } = ok(await operator.get('/platform/masters/tax_packs'));
    const jurisdiction = fields.find((f: any) => f.name === 'jurisdiction_code');
    assert.ok(jurisdiction.options.some((o: any) => o.value === 'GB'));
    assert.equal(fields.find((f: any) => f.name === 'pack_code').isKey, true);
    assert.equal(ok(await operator.get('/platform/masters/currencies')).fields.find((f: any) => f.name === 'is_active').type, 'boolean');
  });

  it('adds, edits and removes a row, and audits each step', async () => {
    ok(await operator.post('/platform/masters/support_categories', { values: { code: 'TESTING', label: 'Testing', sort_order: 9 } }), 201);
    assert.equal((await operator.post('/platform/masters/support_categories', { values: { code: 'TESTING', label: 'Again', sort_order: 9 } })).status, 409);
    ok(await operator.patch('/platform/masters/support_categories', { key: { code: 'TESTING' }, values: { label: 'Renamed' } }));
    assert.equal(ok(await operator.get('/platform/masters/support_categories?search=Renamed')).total, 1);
    assert.ok(ok(await admin.get('/org/support')).categories.some((c: any) => c.label === 'Renamed'), 'the workspace sees the change at once');
    ok(await operator.post('/platform/masters/support_categories/delete', { key: { code: 'TESTING' } }));
    const log = ok(await operator.get('/platform/audit?limit=20'));
    for (const action of ['master.created', 'master.updated', 'master.deleted']) assert.ok(log.some((l: any) => l.action === action && l.subject_id === 'support_categories'));
  });

  it('validates values on the server', async () => {
    assert.equal((await operator.post('/platform/masters/support_categories', { values: { label: 'No code', sort_order: 1 } })).status, 422);
    assert.equal((await operator.post('/platform/masters/support_categories', { values: { code: 'X', label: 'Bad', sort_order: 'soon' } })).status, 422);
    assert.equal((await operator.post('/platform/masters/support_categories', { values: { code: 'X', label: 'Bad', sort_order: 1, nope: 1 } })).status, 422);
    assert.equal((await operator.post('/platform/masters/tax_packs', { values: { pack_code: 'ZZ', jurisdiction_code: 'not-a-place' } })).status, 422);
  });

  it('protects keys, locked columns and application-defined rows', async () => {
    assert.equal((await operator.patch('/platform/masters/support_categories', { key: { code: 'OTHER' }, values: { code: 'NEW' } })).status, 403);
    assert.equal((await operator.patch('/platform/masters/account_subtypes', { key: { code: 'CASH' }, values: { normal_side: 'CREDIT' } })).status, 403);
    assert.equal((await operator.post('/platform/masters/account_subtypes', { values: { code: 'X' } })).status, 403);
    assert.equal((await operator.post('/platform/masters/account_subtypes/delete', { key: { code: 'CASH' } })).status, 403);
    assert.equal((await operator.patch('/platform/masters/formula_versions', { key: { formula_key: 'x', version: 1 }, values: { label: 'x' } })).status, 403);
    ok(await operator.patch('/platform/masters/account_subtypes', { key: { code: 'CASH' }, values: { label: 'Cash' } }));
  });

  it('refuses to remove a row in use', async () => {
    const res = await operator.post('/platform/masters/roles/delete', { key: { code: 'ACCOUNTANT' } });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /in use/);
  });

  it('refuses anything outside the registry, even a table name passed in the URL', async () => {
    for (const table of ['users', 'journals', 'platform_operators', 'master_definitions', 'users;drop table users']) {
      assert.equal((await operator.get(`/platform/masters/${encodeURIComponent(table)}`)).status, 404, table);
      assert.equal((await operator.post(`/platform/masters/${encodeURIComponent(table)}`, { values: { id: 'x' } })).status, 404, table);
    }
  });

  it('refuses a tenant-held table even if someone registers it', async () => {
    await w.db.run(`INSERT INTO master_definitions (table_name, group_code, label, description) VALUES ('accounts', 'PLATFORM', 'Bad', 'Bad')`);
    assert.equal((await operator.get('/platform/masters/accounts')).status, 403);
    await w.db.run(`DELETE FROM master_definitions WHERE table_name = 'accounts'`);
  });

  it('is closed to tenant users', async () => {
    assert.equal((await admin.get('/platform/masters')).status, 401);
    assert.equal((await admin.post('/platform/masters/roles', { values: { code: 'X' } })).status, 401);
    assert.equal((await admin.get('/platform/role-matrix')).status, 401);
  });

  it('keeps an operator edit through later reference loads and hides what is switched off', async () => {
    const { loadReferenceData } = await import('../../src/db/reference.js');
    ok(await operator.patch('/platform/masters/currencies', { key: { code: 'XPF' }, values: { name: 'Edited franc', is_active: false } }));
    await loadReferenceData(w.db);
    const [row] = await w.db.query(`SELECT name, is_active FROM currencies WHERE code = 'XPF'`);
    assert.equal(row.name, 'Edited franc');
    assert.ok(!ok(await admin.get('/context')).currencies.some((c: any) => c.code === 'XPF'));
    ok(await operator.patch('/platform/masters/currencies', { key: { code: 'XPF' }, values: { is_active: true } }));
  });

  it('grants a new role through the matrix, and it applies to users at once', async () => {
    ok(await operator.post('/platform/masters/roles', { values: { code: 'REVIEWER', name: 'Reviewer', description: 'Reads the ledger only' } }), 201);
    assert.ok(ok(await admin.get('/context')).roles.some((r: any) => r.code === 'REVIEWER'));
    assert.equal((await operator.put('/platform/role-matrix/REVIEWER', { permissions: ['nonsense'] })).status, 422);
    ok(await operator.put('/platform/role-matrix/REVIEWER', { permissions: ['ledger.read'] }));
    const reviewer = await w.addUser('reviewer', 'REVIEWER');
    ok(await reviewer.get(`/accounts`));
    assert.equal((await reviewer.post('/accounts', { code: '9999' })).status, 403);
    const log = ok(await operator.get('/platform/audit?limit=20'));
    assert.ok(log.find((l: any) => l.action === 'role.permissions_changed' && l.subject_id === 'REVIEWER').detail.includes('ledger.read'));
  });
});

describe('plan entitlements', () => {
  const setPlan = (modules: string[]) => operator.put('/platform/plans/GROWTH/modules', { modules });

  before(async () => {
    ok(await operator.post(`/platform/tenants/${tenantId}/plan`, { planCode: 'GROWTH', status: 'ACTIVE' }));
  });

  it('locks a group outside the plan in the API as well as the sidebar', async () => {
    ok(await setPlan(['accounting', 'reports', 'investment-banking', 'intelligence', 'corporate-finance', 'risk']));
    const res = await admin.get(`/planning/versions?entityId=${w.entityId}`);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'PLAN_MODULE');
    const locked = ok(await admin.get('/org/status')).locked_modules;
    assert.ok(locked.includes('fpa') && locked.includes('budgeting') && locked.includes('treasury'));
    assert.ok(!locked.includes('liquidity-risk'), 'liquidity risk is a Risk feature, so it stays open');
    assert.ok(!locked.includes('chart') && !locked.includes('journals'), 'core bookkeeping comes with every plan');
  });

  it('grants single features, in the API and in model types', async () => {
    ok(await setPlan(['accounting', 'budgeting', 'dcf']));
    assert.notEqual((await admin.get(`/planning/versions?entityId=${w.entityId}`)).status, 403, 'budgeting opens planning');
    assert.equal((await maker.get(`/treasury/position?entityId=${w.entityId}`)).status, 403, 'treasury stays closed');
    const locked = ok(await admin.get('/org/status')).locked_modules;
    assert.ok(!locked.includes('fpa'), 'a group with any open feature shows');
    assert.ok(locked.includes('treasury') && !locked.includes('budgeting'));
    const kinds = ok(await w.sessions.cfo.get('/corporate/kinds'));
    assert.equal(kinds.find((k: any) => k.code === 'dcf').in_plan, true);
    assert.equal(kinds.find((k: any) => k.code === 'lbo').in_plan, false);
    const dcf = { free_cash_flows: '100', wacc: '10', terminal_method: 'PERPETUITY', terminal_growth: '0' };
    ok(await w.sessions.cfo.post('/corporate/calculate', { kind: 'dcf', assumptions: dcf }));
    const lbo = await w.sessions.cfo.post('/corporate/calculate', { kind: 'lbo', assumptions: {} });
    assert.equal(lbo.status, 403);
    assert.equal(lbo.body.code, 'PLAN_MODULE');
    const plan = ok(await operator.get('/platform/plans')).find((p: any) => p.code === 'GROWTH');
    assert.ok(plan.modules.some((m: any) => m.code === 'dcf') && !plan.modules.some((m: any) => m.code === 'lbo'));
    ok(await setPlan(['accounting', 'reports', 'investment-banking', 'intelligence', 'corporate-finance', 'risk']));
  });

  it('leaves other tenants and always-included groups alone', async () => {
    assert.notEqual((await w.sessions.stranger.get('/planning/reference')).status, 403);
    ok(await admin.get('/context'));
    ok(await admin.get('/org/settings'));
  });

  it('never locks a similarly named path', async () => {
    const { moduleProblem } = await import('../../src/modules/platform/billing-rules.js');
    assert.equal(await moduleProblem(w.db, tenantId, '/api/treasuryx'), null);
  });

  it('lets the operator grant one organisation a group, with a recorded reason', async () => {
    assert.equal((await operator.put(`/platform/tenants/${tenantId}/modules/treasury`, { enabled: true })).status, 400);
    assert.equal((await operator.put(`/platform/tenants/${tenantId}/modules/admin`, { enabled: false, reason: 'No' })).status, 422);
    ok(await operator.put(`/platform/tenants/${tenantId}/modules/treasury`, { enabled: true, reason: 'Pilot' }));
    assert.ok(!ok(await admin.get('/org/status')).locked_modules.includes('treasury'));
    assert.notEqual((await maker.get(`/treasury/position?entityId=${w.entityId}`)).status, 403);
    const view = ok(await operator.get(`/platform/tenants/${tenantId}/workspace`)).modules.find((m: any) => m.code === 'treasury');
    assert.deepEqual([view.in_plan, view.override, view.enabled], [false, true, true]);
    ok(await operator.put(`/platform/tenants/${tenantId}/modules/treasury`, { enabled: null, reason: 'Pilot ended' }));
    assert.ok(ok(await admin.get('/org/status')).locked_modules.includes('treasury'));
    ok(await setPlan(['data', 'accounting', 'financial-statements', 'analysis', 'fpa', 'treasury', 'corporate-finance', 'investment-banking', 'risk', 'intelligence', 'reports', 'dashboard']));
    assert.deepEqual(ok(await admin.get('/org/status')).locked_modules, []);
  });

  it('warns the workspace as a trial ends', async () => {
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    ok(await operator.post(`/platform/tenants/${tenantId}/plan`, { planCode: 'GROWTH', status: 'TRIAL', trialEndsOn: soon }));
    const status = ok(await admin.get('/org/status'));
    assert.equal(status.notice.tone, 'warning');
    assert.ok(status.notice.message.includes(soon));
    ok(await operator.post(`/platform/tenants/${tenantId}/plan`, { planCode: 'GROWTH', status: 'ACTIVE', trialEndsOn: null }));
    assert.equal(ok(await admin.get('/org/status')).notice, null);
  });
});

describe('panel links', () => {
  it('shows announcements by plan, once dismissed never again, and only when live', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const all = ok(await operator.post('/platform/announcements', { title: 'Everyone', body: 'Hello', severityCode: 'INFO', startsOn: today }), 201).id;
    ok(await operator.post('/platform/announcements', { title: 'Enterprise only', body: 'Hello', severityCode: 'INFO', planCode: 'ENTERPRISE', startsOn: today }), 201);
    ok(await operator.post('/platform/announcements', { title: 'Future', body: 'Hello', severityCode: 'INFO', startsOn: '2099-01-01' }), 201);
    assert.equal((await operator.post('/platform/announcements', { title: 'Bad', body: 'x', severityCode: 'NOPE', startsOn: today })).status, 422);
    assert.deepEqual(ok(await admin.get('/org/status')).announcements.map((a: any) => a.title), ['Everyone']);
    ok(await admin.post(`/org/announcements/${all}/dismiss`));
    assert.deepEqual(ok(await admin.get('/org/status')).announcements, []);
    assert.equal(ok(await maker.get('/org/status')).announcements.length, 1, 'dismissing is per person');
    ok(await operator.patch(`/platform/announcements/${all}`, { isActive: false }));
    assert.deepEqual(ok(await maker.get('/org/status')).announcements, []);
  });

  it('carries a support request between the two panels', async () => {
    const { categories } = ok(await maker.get('/org/support'));
    const id = ok(await maker.post('/org/support', { subject: 'Need an entity', categoryCode: categories[0].code, body: 'Please help' }), 201).id;
    assert.equal((await maker.post('/org/support', { subject: 'x', categoryCode: 'NOPE', body: 'y' })).status, 422);

    const queue = ok(await operator.get('/platform/support'));
    assert.ok(queue.some((t: any) => t.id === id && t.status === 'OPEN'));
    ok(await operator.post(`/platform/support/${id}/reply`, { body: 'Done' }));
    assert.equal(ok(await maker.get(`/org/support/${id}`)).messages.length, 2);
    assert.equal(ok(await maker.get('/org/status')).answered_tickets, 1);

    assert.ok(ok(await admin.get('/org/support')).tickets.some((t: any) => t.id === id), 'an administrator sees the organisation\'s requests');
    assert.equal((await w.sessions.checker.get(`/org/support/${id}`)).status, 404, 'a colleague does not');
    assert.equal((await w.sessions.stranger.get(`/org/support/${id}`)).status, 404, 'nor does another organisation');

    ok(await maker.post(`/org/support/${id}/close`));
    assert.equal((await maker.post(`/org/support/${id}/reply`, { body: 'More' })).status, 409);
    assert.equal((await operator.post(`/platform/support/${id}/reply`, { body: 'More' })).status, 409);
  });

  it('shows an operator users and modules, but no ledger content', async () => {
    const view = ok(await operator.get(`/platform/tenants/${tenantId}/workspace`));
    assert.ok(view.users.some((u: any) => u.roles?.includes('ADMIN')));
    assert.ok(!JSON.stringify(view).includes('password_hash'));
    assert.equal((await operator.get(`/journals?entityId=${w.entityId}`)).status, 401);
    assert.equal((await operator.get(`/accounts`)).status, 401);
  });

  it('invites another administrator to an organisation', async () => {
    const { invitation } = ok(await operator.post(`/platform/tenants/${tenantId}/administrators`, { name: 'New Admin', email: 'second@masters.example' }), 201);
    assert.ok(invitation.link.includes('/invite'));
    assert.equal((await operator.post(`/platform/tenants/${tenantId}/administrators`, { name: 'Dup', email: 'second@masters.example' })).status === 201, true, 'an unaccepted invitation can be reissued');
  });

  it('manages operators, and nobody can lock themselves out', async () => {
    const added = ok(await operator.post('/platform/operators', { name: 'Second', email: 'two@masters.example', password: PASSWORD, roleCode: 'SUPPORT' }), 201);
    assert.ok(added.uri.startsWith('otpauth://'));
    assert.equal((await operator.post('/platform/operators', { name: 'Short', email: 'three@masters.example', password: 'x', roleCode: 'SUPPORT' })).status, 422);
    const { operators } = ok(await operator.get('/platform/security'));
    assert.ok(!JSON.stringify(operators).includes('totp') && !JSON.stringify(operators).includes('password'));
    ok(await operator.post(`/platform/operators/${added.id}/deactivate`));
    const self = operators.find((o: any) => o.email === 'op@masters.example');
    assert.equal((await operator.post(`/platform/operators/${self.id}/deactivate`)).status, 403);
  });

  it('reports system health', async () => {
    const health = ok(await operator.get('/platform/monitoring'));
    assert.equal(health.engine.ok, true);
    assert.ok(health.database.migrations_applied >= 10);
    assert.equal((await admin.get('/platform/monitoring')).status, 401);
  });
});
