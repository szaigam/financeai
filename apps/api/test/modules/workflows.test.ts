import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };

const journal = async (amount: string, narration: string) => {
  const j = ok(await w.sessions.maker.post('/journals', {
    entityId: w.entityId, journalDate: '2026-03-10', narration,
    lines: [{ accountId: w.account['1000'], currency: 'USD', debit: amount }, { accountId: w.account['3000'], currency: 'USD', credit: amount }],
  }), 201);
  ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
  return j.id as string;
};
const flow = async (id: string, who = w.sessions.checker) => ok(await who.get(`/workflows/journals/${id}`));
const twoSteps = { name: 'Journal approval', steps: [
  { name: 'Finance review', roleCode: 'CFO', minAmount: '1000', slaHours: 24 },
  { name: 'Controller approval', roleCode: 'CONTROLLER' },
] };

before(async () => { w = await startWorld({ name: 'workflows', calcPort: 18169 }); });
after(async () => { await w?.close(); });

describe('approval workflows', () => {
  it('refuse a last step whose role cannot approve journals, and an unknown role', async () => {
    const res = await w.sessions.admin.put('/workflows/JOURNAL', { name: 'x', steps: [{ name: 'Review', roleCode: 'AUDITOR' }] });
    assert.equal(res.status, 422);
    assert.match(res.body.message, /journal\.approve/);
    assert.equal((await w.sessions.admin.put('/workflows/JOURNAL', { name: 'x', steps: [{ name: 'Review', roleCode: 'NOPE' }] })).status, 422);
    assert.equal((await w.sessions.maker.put('/workflows/JOURNAL', twoSteps)).status, 403, 'needs workflows.manage');
    ok(await w.sessions.admin.put('/workflows/JOURNAL', twoSteps));
    const defs = ok(await w.sessions.maker.get('/workflows'));
    assert.deepEqual(defs.definitions[0].steps.map((s: any) => s.role_code), ['CFO', 'CONTROLLER']);
  });

  it('take a large journal through each step in order, a different person each time, never the preparer', async () => {
    const id = await journal('5000', 'Large');
    let f = await flow(id);
    assert.deepEqual(f.instances[0].steps.map((s: any) => s.name), ['Finance review', 'Controller approval']);
    const early = await w.sessions.checker.post(`/journals/${id}/approve`);
    assert.equal(early.status, 403);
    assert.match(early.body.message, /waiting for step 1, Finance review/);
    assert.equal(ok(await w.sessions.checker.get('/workflows/inbox')).length, 0, 'not the controller\'s step yet');
    const cfoInbox = ok(await w.sessions.cfo.get('/workflows/inbox'));
    assert.deepEqual(cfoInbox.map((i: any) => i.subject_id), [id]);
    const instance = cfoInbox[0].id;
    const note = (items: any[]) => items.find((i) => i.link === `/accounts/journals/${id}`);
    assert.match(note(ok(await w.sessions.cfo.get('/workspace/notifications')).items).topic, /^Approval needed: step 1, Finance review/);
    assert.equal(note(ok(await w.sessions.checker.get('/workspace/notifications')).items), undefined, 'not yet the controller\'s turn');
    await w.db.run('UPDATE workflow_instances SET step_started_at = NOW(3) - INTERVAL 2 DAY WHERE id = ?', [instance]);
    assert.match(note(ok(await w.sessions.cfo.get('/workspace/notifications')).items).topic, /^Approval overdue/);
    assert.ok(ok(await w.sessions.cfo.get('/workflows/inbox'))[0].overdue);
    assert.equal((await w.sessions.maker.post(`/workflows/instances/${instance}/approve`, {})).status, 403, 'the preparer approves no step');
    ok(await w.sessions.cfo.post(`/workflows/instances/${instance}/approve`, { note: 'Checked to the bank letter' }));
    assert.equal((await w.sessions.cfo.post(`/journals/${id}/approve`)).status, 403, 'one person, one step');
    ok(await w.sessions.checker.post(`/journals/${id}/approve`));
    f = await flow(id);
    assert.equal(f.instances[0].status, 'APPROVED');
    assert.deepEqual(f.instances[0].actions.map((a: any) => [a.step_no, a.action, a.actor_name]), [[1, 'APPROVE', 'cfo'], [2, 'APPROVE', 'checker']]);
  });

  it('skip a step the amount does not reach', async () => {
    const id = await journal('10', 'Small');
    assert.deepEqual((await flow(id)).instances[0].steps.map((s: any) => s.step_no), [2]);
    ok(await w.sessions.checker.post(`/journals/${id}/approve`));
  });

  it('reject the journal from any step, with the reason on record', async () => {
    const id = await journal('2000', 'To reject');
    const instance = (await flow(id)).instances[0].id;
    ok(await w.sessions.cfo.post(`/workflows/instances/${instance}/reject`, { reason: 'No supporting document' }));
    const f = await flow(id);
    assert.equal(f.instances[0].status, 'REJECTED');
    assert.deepEqual([f.instances[0].actions[0].action, f.instances[0].actions[0].note], ['REJECT', 'No supporting document']);
    assert.equal((await w.db.query('SELECT status FROM journals WHERE id = ?', [id]))[0].status, 'REJECTED');
  });

  it('keep a journal in flight on the steps it started with, and keep every action', async () => {
    const id = await journal('3000', 'In flight');
    ok(await w.sessions.admin.put('/workflows/JOURNAL', { name: 'Simpler', steps: [{ name: 'Controller approval', roleCode: 'CONTROLLER' }] }));
    assert.equal((await w.sessions.checker.post(`/journals/${id}/approve`)).status, 403, 'still needs the finance review it started with');
    const later = await journal('3000', 'After the change');
    assert.equal((await flow(later)).instances[0].steps.length, 1);
    await assert.rejects(w.db.run(`UPDATE workflow_actions SET note = 'x'`), /cannot change/);
    await assert.rejects(w.db.run('DELETE FROM workflow_actions'), /cannot be deleted/);
  });

  it('keep other organisations out', async () => {
    const id = await journal('4000', 'Private');
    const instance = (await flow(id)).instances[0].id;
    assert.equal((await w.sessions.stranger.get(`/workflows/journals/${id}`)).status, 404);
    assert.equal((await w.sessions.stranger.post(`/workflows/instances/${instance}/approve`, {})).status, 404);
    assert.equal(ok(await w.sessions.stranger.get('/workflows/inbox')).length, 0);
  });
});
