import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let admin: Session;
let maker: Session;
let checker: Session;
let task: string;
const today = new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const userId = async (email: string) => (await w.db.query('SELECT id FROM users WHERE email = ?', [email]))[0].id;

before(async () => {
  w = await startWorld({ name: 'workspace', calcPort: 18121 });
  admin = w.sessions.admin;
  maker = w.sessions.maker;
  checker = w.sessions.checker;
});
after(async () => { await w.close(); });

describe('workspace', () => {
  it('gives a task to someone, who sees it as assigned and overdue', async () => {
    const options = ok(await admin.get('/tasks/options'));
    assert.ok(options.people.some((p: any) => p.name === 'maker'));
    assert.deepEqual(options.priorities.map((p: any) => p.code), ['URGENT', 'HIGH', 'NORMAL', 'LOW']);
    const created = ok(await admin.post('/tasks', {
      title: 'Reconcile the operating bank account', description: 'September statement', priorityCode: 'HIGH', assigneeId: await userId('maker@test.example'),
      dueDate: yesterday, entityId: w.entityId, link: '/banking',
    }), 201);
    task = created.id;
    assert.equal(created.status_code, 'OPEN');
    const mine = ok(await maker.get('/tasks?view=assigned&due=overdue'));
    assert.equal(mine.length, 1);
    assert.equal(mine[0].overdue, true);
    assert.equal(ok(await maker.get('/tasks/summary')).overdue, 1);
    assert.equal(ok(await admin.get('/tasks?view=created')).length, 1);
    assert.equal((await admin.post('/tasks', { title: 'x', link: 'https://elsewhere.example' })).status, 400, 'links stay inside the application');
  });

  it('records comments, attachment references and a history of changes', async () => {
    ok(await maker.post(`/tasks/${task}/comments`, { body: 'Two items left to match.' }), 201);
    ok(await maker.post(`/tasks/${task}/attachments`, { label: 'Bank statement', location: 'SharePoint/Finance/Bank/2026-09.pdf' }), 201);
    const done = ok(await maker.patch(`/tasks/${task}`, { statusCode: 'DONE' }));
    assert.equal(done.is_closed, true);
    assert.ok(done.completed_at);
    assert.equal(done.comments[0].body, 'Two items left to match.');
    assert.equal(done.attachments[0].label, 'Bank statement');
    assert.deepEqual(done.history.map((h: any) => h.action), ['task.created', 'task.commented', 'task.attachment_added', 'task.updated']);
    assert.deepEqual(done.history[3].detail.status, { from: 'OPEN', to: 'DONE' });
    assert.equal(ok(await maker.get('/tasks?view=assigned&due=completed')).length, 1);
    assert.equal(ok(await maker.get('/tasks?view=assigned&due=open')).length, 0);
  });

  it('lets only the creator or the assignee rewrite a task', async () => {
    assert.equal((await checker.patch(`/tasks/${task}`, { title: 'Hijacked' })).status, 403);
    assert.equal((await w.sessions.stranger.get(`/tasks/${task}`)).status, 404, 'another organisation cannot see it');
    const auditor = await userId('auditor@test.example');
    const reassigned = ok(await admin.patch(`/tasks/${task}`, { assigneeId: auditor, statusCode: 'OPEN', dueDate: today }));
    assert.equal(reassigned.assignee_id, auditor);
    assert.equal(reassigned.completed_at, null);
  });

  it('notifies the assignee by category', async () => {
    const items = ok(await w.sessions.auditor.get('/workspace/notifications')).items;
    const item = items.find((i: any) => i.category === 'TASK');
    assert.ok(item, JSON.stringify(items));
    assert.match(item.link, new RegExp(task));
  });

  it('summarises approvals, recent postings and deadlines for the overview', async () => {
    const j = ok(await maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-03-01', narration: 'Owner funding',
      lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '500' }, { accountId: w.account['3000'], currency: 'USD', credit: '500' }],
    }), 201);
    ok(await maker.post(`/journals/${j.id}/submit`));
    assert.equal(ok(await checker.get(`/workspace/overview?entityId=${w.entityId}`)).approvals.journal, 1);
    await w.approveAndPost(j.id);
    const view = ok(await checker.get(`/workspace/overview?entityId=${w.entityId}`));
    assert.equal(view.approvals.journal, 0);
    assert.equal(view.recent_journals[0].narration, 'Owner funding');
    assert.equal(view.recent_journals[0].amount, '500.0000');
    assert.ok(view.last_posted_at);
    assert.equal((await w.sessions.stranger.get(`/workspace/overview?entityId=${w.entityId}`)).status, 404);
  });

  it('filters the activity trail and keeps the old shape without filters', async () => {
    const plain = ok(await admin.get('/workspace/activity'));
    assert.ok(Array.isArray(plain));
    const filtered = ok(await admin.get('/workspace/activity?type=task&facets=1&limit=2'));
    assert.equal(filtered.rows.length, 2);
    assert.ok(filtered.rows.every((r: any) => r.subject_type === 'task'));
    assert.ok(filtered.types.includes('journal'));
    const older = ok(await admin.get(`/workspace/activity?type=task&before=${filtered.rows[1].seq}`));
    assert.ok(older.length >= 1 && older.every((r: any) => r.seq < filtered.rows[1].seq));
    assert.equal(ok(await admin.get('/workspace/activity?facets=false')).length > 0, true, 'false means no facets');
  });
});
