import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type Actor, companiesWith, holdsIn } from '../../src/auth/auth.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let usd: string;
let jpy: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

/** A submitted journal in a company, prepared by the maker, waiting for approval. */
async function pending(entityId: string, currency: string) {
  const j = ok(await w.sessions.maker.post('/journals', {
    entityId, journalDate: entityId === usd ? '2026-03-10' : '2026-05-10', narration: `Pending in ${currency}`,
    lines: [{ accountId: w.account['6000'], currency, debit: '100' }, { accountId: w.account['1000'], currency, credit: '100' }],
  }), 201);
  ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
  return j.id as string;
}

async function signIn(email: string) {
  const s = new Session();
  ok(await s.post('/auth/login', { email, password: PASSWORD }));
  return s;
}

before(async () => {
  w = await startWorld({ name: 'company_roles', calcPort: 18130 });
  usd = w.entityId;
  jpy = w.jpyEntityId;
});
after(async () => { await w.close(); });

describe('the permission rule', () => {
  const actor = (over: Partial<Actor>): Actor => ({
    id: 'u', tenantId: 't', name: 'n', email: 'e', locale: 'en', timeZone: 'UTC', roles: [], permissions: [],
    entityIds: null, orgEntityIds: null, entityPermissions: {}, entityRoles: {}, ...over,
  });

  it('applies organisation roles where the user can go and company roles in their company only', () => {
    const a = actor({ permissions: ['ledger.read'], orgEntityIds: ['A'], entityPermissions: { B: ['journal.approve', 'ledger.read'] } });
    assert.deepEqual(companiesWith(a, 'ledger.read')!.sort(), ['A', 'B']);
    assert.deepEqual(companiesWith(a, 'journal.approve'), ['B'], 'a company role does not spread to A');
    assert.deepEqual(companiesWith(a, 'journal.post'), []);
    assert.equal(holdsIn(a, 'journal.approve', 'A'), false);
    assert.equal(companiesWith(actor({ permissions: ['ledger.read'] }), 'ledger.read'), null, 'an unrestricted organisation role reaches every company');
  });
});

describe('roles held for one company', () => {
  it('classify every permission, keeping organisation-wide data out of company roles', async () => {
    const scopes = Object.fromEntries((await w.db.query('SELECT code, scope FROM permissions')).map((p: any) => [p.code, p.scope]));
    for (const code of ['users.manage', 'accounts.manage', 'rates.manage', 'billing.manage', 'consolidation.manage']) assert.equal(scopes[code], 'ORGANISATION', code);
    for (const code of ['ledger.read', 'journal.approve', 'journal.post', 'bank.manage', 'planning.edit']) assert.equal(scopes[code], 'COMPANY', code);
  });

  it('refuse a role that would grant nothing in one company, and a company of another organisation', async () => {
    const admins = ok(await w.sessions.admin.post('/roles', { name: 'User admins', description: 'Users only', permissions: ['users.manage'] }), 201).code;
    const res = await w.sessions.admin.post('/users', { email: 'none@test.example', name: 'None', password: PASSWORD, companyRoles: [{ entityId: usd, roleCode: admins }] });
    assert.equal(res.status, 422);
    assert.match(res.body.message, /no permissions that can be held for one company/);
    const cross = await w.sessions.admin.post('/users', { email: 'cross@test.example', name: 'Cross', password: PASSWORD, companyRoles: [{ entityId: w.strangerEntityId, roleCode: 'CONTROLLER' }] });
    assert.equal(cross.status, 422);
    assert.equal((await w.sessions.admin.post('/users', { email: 'empty@test.example', name: 'Empty', password: PASSWORD })).status, 422, 'some role is needed');
  });

  it('let a user approve in their company and nowhere else', async () => {
    ok(await w.sessions.admin.post('/users', {
      email: 'usdapprover@test.example', name: 'USD approver', password: PASSWORD, allEntities: false, entityIds: [],
      companyRoles: [{ entityId: usd, roleCode: 'CONTROLLER' }],
    }), 201);
    const approver = await signIn('usdapprover@test.example');
    const context = ok(await approver.get('/context'));
    assert.deepEqual(context.entities.map((e: any) => e.id), [usd], 'the company role lets them open that company only');
    assert.ok(context.user.entityPermissions[usd].includes('journal.approve'));
    assert.equal(context.user.entityPermissions[usd].includes('accounts.manage'), false, 'organisation-wide permissions of the role are not given');

    const inUsd = await pending(usd, 'USD');
    const inJpy = await pending(jpy, 'JPY');
    ok(await approver.post(`/journals/${inUsd}/approve`));
    assert.equal((await approver.post(`/journals/${inJpy}/approve`)).status, 404, 'the other company does not exist for them');
    assert.equal((await approver.get(`/journals?entityId=${usd}`)).status, 200);
    assert.equal((await approver.get(`/journals?entityId=${jpy}`)).status, 404);
    assert.equal((await approver.post('/accounts', { code: '9990', name: 'Not allowed', subtype: 'OPERATING_EXPENSES' })).status, 403, 'chart of accounts is organisation-wide');
  });

  it('keep organisation roles inside the user’s company access', async () => {
    ok(await w.sessions.admin.post('/users', {
      email: 'mixed@test.example', name: 'Mixed', password: PASSWORD, roles: ['ACCOUNTANT'], allEntities: false, entityIds: [jpy],
      companyRoles: [{ entityId: usd, roleCode: 'AUDITOR' }],
    }), 201);
    const mixed = await signIn('mixed@test.example');
    const me = ok(await mixed.get('/context')).user;
    assert.deepEqual(me.orgEntityIds, [jpy]);
    // ACCOUNTANT prepares journals; AUDITOR does not. So journals can be prepared in JPY only.
    const inJpy = await mixed.post('/journals', {
      entityId: jpy, journalDate: '2026-05-11', narration: 'Mixed in JPY',
      lines: [{ accountId: w.account['6000'], currency: 'JPY', debit: '1000' }, { accountId: w.account['1000'], currency: 'JPY', credit: '1000' }],
    });
    assert.equal(inJpy.status, 201, JSON.stringify(inJpy.body));
    const inUsd = await mixed.post('/journals', {
      entityId: usd, journalDate: '2026-03-11', narration: 'Mixed in USD',
      lines: [{ accountId: w.account['6000'], currency: 'USD', debit: '10' }, { accountId: w.account['1000'], currency: 'USD', credit: '10' }],
    });
    assert.equal(inUsd.status, 404, 'the accountant role does not reach USD just because a company role opened it');
    assert.equal((await mixed.get(`/journals?entityId=${usd}`)).status, 200, 'but the auditor role there reads it');
  });

  it('show approvals only where the user may approve', async () => {
    const approver = await signIn('usdapprover@test.example');
    const ids = (await w.db.query(`SELECT id, entity_id FROM journals WHERE status = 'PENDING_APPROVAL'`)) as { id: string; entity_id: string }[];
    const items = ok(await approver.get('/workspace/notifications')).items.filter((i: any) => i.category === 'APPROVAL');
    const shown = new Set(items.map((i: any) => i.link.split('/').pop()));
    for (const j of ids) assert.equal(shown.has(j.id), j.entity_id === usd, `${j.entity_id === usd ? 'USD' : 'JPY'} journal`);
  });

  it('route approvals by tier, with higher tiers covering lower ones, and count company roles', async () => {
    const journal = async (amount: string) => {
      const j = ok(await w.sessions.maker.post('/journals', {
        entityId: usd, journalDate: '2026-03-12', narration: `Tier ${amount}`,
        lines: [{ accountId: w.account['6000'], currency: 'USD', debit: amount }, { accountId: w.account['1000'], currency: 'USD', credit: amount }],
      }), 201);
      ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
      return j.id as string;
    };
    const rules = [
      ok(await w.sessions.admin.post('/automation/approval-rules', { minAmount: '1000', roleCode: 'CONTROLLER' }), 201).id,
      ok(await w.sessions.admin.post('/automation/approval-rules', { minAmount: '10000', roleCode: 'CFO' }), 201).id,
    ];
    const treasury = ok(await w.sessions.admin.post('/roles', { name: 'Treasury approver', description: 'Approves the largest journals', permissions: ['journal.approve', 'ledger.read'] }), 201).code;
    rules.push(ok(await w.sessions.admin.post('/automation/approval-rules', { minAmount: '100000', roleCode: treasury }), 201).id);
    assert.equal((await w.sessions.stranger.post('/automation/approval-rules', { minAmount: '5', roleCode: treasury })).status === 201, false, 'another organisation cannot use the role');

    const small = await journal('5000');
    const medium = await journal('50000');
    const large = await journal('500000');
    ok(await w.sessions.cfo.post(`/journals/${small}/approve`), 200);
    const refused = await w.sessions.checker.post(`/journals/${medium}/approve`);
    assert.equal(refused.status, 403);
    assert.match(refused.body.message, /needs approval from a CFO, or a role with a higher approval limit/);
    ok(await w.sessions.cfo.post(`/journals/${medium}/approve`), 200);
    assert.equal((await w.sessions.cfo.post(`/journals/${large}/approve`)).status, 403);

    // The organisation's own role, held only for this company, carries the top tier there.
    ok(await w.sessions.admin.post('/users', { email: 'treasury@test.example', name: 'Treasury', password: PASSWORD, companyRoles: [{ entityId: usd, roleCode: treasury }] }), 201);
    const treasurer = await signIn('treasury@test.example');
    ok(await treasurer.post(`/journals/${large}/approve`), 200);

    assert.equal((await w.sessions.admin.delete(`/roles/${treasury}`)).status, 409, 'held by a user');
    for (const id of rules) ok(await w.sessions.admin.delete(`/automation/approval-rules/${id}`));
  });

  it('can be given by invitation, and are checked again when it is accepted', async () => {
    assert.equal((await w.sessions.admin.post('/security/invitations', { email: 'none@test.example', name: 'None' })).status, 422, 'some role is needed');
    const sent = ok(await w.sessions.admin.post('/security/invitations', {
      email: 'invited@test.example', name: 'Invited', companyRoles: [{ entityId: jpy, roleCode: 'AUDITOR' }],
    }), 201);
    const list = ok(await w.sessions.admin.get('/security/invitations'));
    assert.deepEqual(JSON.parse(list.find((i: any) => i.email === 'invited@test.example').company_roles), [{ entityId: jpy, roleCode: 'AUDITOR' }]);
    ok(await new Session().post('/security/invitations/accept', { token: sent.token, password: PASSWORD }));
    const invited = await signIn('invited@test.example');
    const me = ok(await invited.get('/context')).user;
    assert.deepEqual(me.roles, [], 'no organisation role');
    assert.deepEqual(me.entityRoles, { [jpy]: ['AUDITOR'] });
    assert.equal((await invited.get(`/journals?entityId=${jpy}`)).status, 200);
    assert.equal((await invited.get(`/journals?entityId=${usd}`)).status, 404);

    const stale = ok(await w.sessions.admin.post('/roles', { name: 'Short-lived', description: 'Deleted before acceptance', permissions: ['ledger.read'] }), 201).code;
    const late = ok(await w.sessions.admin.post('/security/invitations', { email: 'late@test.example', name: 'Late', companyRoles: [{ entityId: usd, roleCode: stale }] }), 201);
    ok(await w.sessions.admin.delete(`/roles/${stale}`));
    const refused = await new Session().post('/security/invitations/accept', { token: late.token, password: PASSWORD });
    assert.equal(refused.status, 422);
    assert.match(refused.body.message, /no longer exists/);
    assert.equal((await w.db.query(`SELECT accepted_at FROM invitations WHERE email = 'late@test.example'`))[0].accepted_at, null, 'the refusal leaves the invitation unused');
  });

  it('are listed with the user, editable, and keep their role from being deleted', async () => {
    const reviewer = ok(await w.sessions.admin.post('/roles', { name: 'JPY reviewer', description: 'Reads the ledger', permissions: ['ledger.read'] }), 201).code;
    const users = ok(await w.sessions.admin.get('/users'));
    const mixed = users.find((u: any) => u.email === 'mixed@test.example');
    assert.deepEqual(mixed.company_roles, [{ entityId: usd, roleCode: 'AUDITOR' }]);
    ok(await w.sessions.admin.patch(`/users/${mixed.id}`, { companyRoles: [{ entityId: usd, roleCode: 'AUDITOR' }, { entityId: jpy, roleCode: reviewer }] }));
    assert.equal((await w.sessions.admin.delete(`/roles/${reviewer}`)).status, 409, 'held as a company role');
    ok(await w.sessions.admin.patch(`/users/${mixed.id}`, { name: 'Mixed renamed' }));
    const after = ok(await w.sessions.admin.get('/users')).find((u: any) => u.id === mixed.id);
    assert.equal(after.company_roles.length, 2, 'an edit that does not mention company roles keeps them');
    // A partial edit once arrived with every default filled in, quietly giving a restricted user every company.
    assert.deepEqual(
      { all: after.all_entities, entities: after.entity_ids, roles: after.roles, locale: after.locale },
      { all: false, entities: [jpy], roles: ['ACCOUNTANT'], locale: 'en' },
      'fields the edit left out keep their values',
    );
    const removed = await w.sessions.admin.patch(`/users/${mixed.id}`, { roles: [], companyRoles: [] });
    assert.equal(removed.status, 422, 'a user cannot be left with no role');
  });
});
