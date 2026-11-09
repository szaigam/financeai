import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let reviewer: string;

before(async () => { w = await startWorld({ name: 'tenant_roles', calcPort: 18129 }); });
after(async () => { await w.close(); });

describe("an organisation's own roles", () => {
  it('are created with chosen permissions and listed beside the platform roles', async () => {
    const res = await w.sessions.admin.post('/roles', { name: 'Reviewer', description: 'Reads the ledger and approves journals', permissions: ['ledger.read', 'reports.read', 'journal.approve'] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    reviewer = res.body.code;
    assert.match(reviewer, /^ORG_[0-9A-F]{12}$/);
    const context = (await w.sessions.admin.get('/context')).body;
    const role = context.roles.find((r: any) => r.code === reviewer);
    assert.deepEqual({ name: role.name, is_custom: role.is_custom }, { name: 'Reviewer', is_custom: true });
    assert.equal(context.roles.find((r: any) => r.code === 'ADMIN').is_custom, false);
    assert.deepEqual(context.rolePermissions.filter((p: any) => p.role_code === reviewer).map((p: any) => p.permission_code).sort(), ['journal.approve', 'ledger.read', 'reports.read']);
  });

  it('refuse unknown permissions, duplicate names and platform role names', async () => {
    assert.equal((await w.sessions.admin.post('/roles', { name: 'Bad', description: 'x', permissions: ['no.such'] })).status, 422);
    assert.equal((await w.sessions.admin.post('/roles', { name: 'Reviewer', description: 'x', permissions: ['ledger.read'] })).status, 409);
    assert.equal((await w.sessions.admin.post('/roles', { name: 'Accountant', description: 'x', permissions: ['ledger.read'] })).status, 409);
    assert.equal((await w.sessions.maker.post('/roles', { name: 'Mine', description: 'x', permissions: ['ledger.read'] })).status, 403, 'needs users.manage');
  });

  it('give a user exactly their permissions, alone or with a platform role', async () => {
    const created = await w.sessions.admin.post('/users', { email: 'rev@test.example', name: 'Rev', password: PASSWORD, roles: [reviewer] });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const rev = new Session();
    assert.equal((await rev.post('/auth/login', { email: 'rev@test.example', password: PASSWORD })).status, 200);
    const me = (await rev.get('/context')).body.user;
    assert.deepEqual(me.roles, [reviewer]);
    assert.deepEqual([...me.permissions].sort(), ['journal.approve', 'ledger.read', 'reports.read']);
    assert.equal((await rev.get(`/accounts?entityId=${w.entityId}`)).status, 200);
    assert.equal((await rev.post('/users', { email: 'x@test.example', name: 'X', password: PASSWORD, roles: ['AUDITOR'] })).status, 403);

    const users = (await w.sessions.admin.get('/users')).body;
    const id = users.find((u: any) => u.email === 'rev@test.example').id;
    assert.equal((await w.sessions.admin.patch(`/users/${id}`, { roles: [reviewer, 'AUDITOR'] })).status, 200);
    const both = (await rev.get('/context')).body.user;
    assert.deepEqual([...both.roles].sort(), ['AUDITOR', reviewer].sort());
    assert.ok(both.permissions.includes('audit.read') && both.permissions.includes('journal.approve'), 'the union of both');
  });

  it('apply a permission change at once to everyone holding the role', async () => {
    assert.equal((await w.sessions.admin.patch(`/roles/${reviewer}`, { permissions: ['ledger.read'] })).status, 200);
    const rev = new Session();
    await rev.post('/auth/login', { email: 'rev@test.example', password: PASSWORD });
    assert.equal((await rev.get('/context')).body.user.permissions.includes('journal.approve'), false);
  });

  it('stay inside their organisation', async () => {
    const stranger = w.sessions.stranger;
    assert.equal((await stranger.get('/context')).body.roles.some((r: any) => r.code === reviewer), false, 'not listed elsewhere');
    assert.equal((await stranger.patch(`/roles/${reviewer}`, { name: 'Taken' })).status, 403, 'a controller cannot manage roles at all');
    const [strangerUser] = await w.db.query(`SELECT id FROM users WHERE email = 'stranger@test.example'`);
    await w.db.run('INSERT INTO user_roles (user_id, role_code) VALUES (?, ?)', [strangerUser.id, 'ADMIN']);
    assert.equal((await stranger.patch(`/roles/${reviewer}`, { name: 'Taken' })).status, 404, 'an admin elsewhere cannot touch it');
    assert.equal((await stranger.delete(`/roles/${reviewer}`)).status, 404);
    const assign = await stranger.post('/users', { email: 'cross@test.example', name: 'Cross', password: PASSWORD, roles: [reviewer] });
    assert.equal(assign.status, 422, 'another organisation cannot assign it');
    // Even a row put there by hand grants nothing outside the role's organisation.
    await w.db.run('INSERT INTO user_tenant_roles (user_id, role_code) VALUES (?, ?)', [strangerUser.id, reviewer]);
    const { loadActor } = await import('../../src/auth/auth.js');
    const actor = await loadActor(w.db, strangerUser.id);
    assert.equal(actor!.roles.includes(reviewer), false);
    await w.db.run('DELETE FROM user_tenant_roles WHERE user_id = ?', [strangerUser.id]);
  });

  it('cannot be edited so the editor loses user management, nor deleted while held', async () => {
    const managers = (await w.sessions.admin.post('/roles', { name: 'People admin', description: 'Manages users', permissions: ['users.manage', 'ledger.read'] })).body.code;
    await w.addUser('people', 'AUDITOR');
    const [person] = await w.db.query(`SELECT id FROM users WHERE email = 'people@test.example'`);
    assert.equal((await w.sessions.admin.patch(`/users/${person.id}`, { roles: [managers] })).status, 200);
    const people = new Session();
    await people.post('/auth/login', { email: 'people@test.example', password: PASSWORD });
    const lockout = await people.patch(`/roles/${managers}`, { permissions: ['ledger.read'] });
    assert.equal(lockout.status, 403);
    assert.match(lockout.body.message, /your own ability/);
    assert.equal((await w.sessions.admin.delete(`/roles/${managers}`)).status, 409);
    assert.equal((await w.sessions.admin.patch(`/users/${person.id}`, { roles: ['AUDITOR'] })).status, 200);
    assert.equal((await w.sessions.admin.delete(`/roles/${managers}`)).status, 200);
    const actions = (await w.db.query(`SELECT action FROM audit_log WHERE action LIKE 'role.%' ORDER BY seq`)).map((r: any) => r.action);
    assert.deepEqual([...new Set(actions)].sort(), ['role.created', 'role.deleted', 'role.updated']);
  });
});
