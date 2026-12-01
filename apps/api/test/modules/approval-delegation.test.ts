import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';
import { WorkflowsService } from '../../src/modules/workflows/workflows.js';

let w: World;
let maker: Session;
let checker: Session;
let cfo: Session;
let cover: Session;
let auditor: Session;
let workflows: WorkflowsService;
const id: Record<string, string> = {};

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const today = new Date().toISOString().slice(0, 10);

/** A 5,000 journal, submitted by the maker: above the CFO step's 1,000 threshold, so it needs both steps. */
async function submitted() {
  const j = ok(await maker.post('/journals', {
    entityId: w.entityId, journalDate: '2026-03-15', narration: 'Accrual',
    lines: [{ accountId: w.account['6000'], currency: 'USD', debit: '5000' }, { accountId: w.account['1000'], currency: 'USD', credit: '5000' }],
  }), 201);
  ok(await maker.post(`/journals/${j.id}/submit`));
  return j.id as string;
}
const instanceOf = async (journalId: string) => ok(await checker.get(`/workflows/journals/${journalId}`)).instances[0];

before(async () => {
  w = await startWorld({ name: 'approvaldelegation', calcPort: 18200 });
  ({ maker, checker, cfo, auditor } = w.sessions);
  cover = await w.addUser('cover', 'CONTROLLER');
  workflows = w.app.get(WorkflowsService);
  for (const key of ['maker', 'checker', 'cfo', 'cover', 'auditor', 'admin']) {
    id[key] = (await w.db.query('SELECT id FROM users WHERE email = ?', [`${key}@test.example`]))[0].id;
  }
  ok(await w.sessions.admin.put('/workflows/JOURNAL', {
    name: 'Two-step', steps: [{ name: 'Controller review', roleCode: 'CONTROLLER', minAmount: '0' }, { name: 'CFO sign-off', roleCode: 'CFO', minAmount: '1000', slaHours: 1 }],
  }));
});
after(async () => { await w.close(); });

describe('approval withdrawal', () => {
  it('lets the preparer withdraw a journal awaiting approval, back to draft, closing its workflow', async () => {
    const journal = await submitted();
    assert.equal((await checker.post(`/journals/${journal}/withdraw`)).status, 403, 'only the preparer');
    const back = ok(await maker.post(`/journals/${journal}/withdraw`));
    assert.equal(back.status, 'DRAFT');
    const instance = await instanceOf(journal);
    assert.equal(instance.status, 'WITHDRAWN');
    assert.equal(instance.actions.at(-1).action, 'WITHDRAW');
    // Resubmitted, it starts a fresh workflow.
    ok(await maker.post(`/journals/${journal}/submit`));
    assert.equal((await instanceOf(journal)).status, 'RUNNING');
  });

  it('cannot withdraw a journal that is not awaiting approval', async () => {
    const j = ok(await maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-03-15', narration: 'Draft',
      lines: [{ accountId: w.account['6000'], currency: 'USD', debit: '10' }, { accountId: w.account['1000'], currency: 'USD', credit: '10' }],
    }), 201);
    assert.equal((await maker.post(`/journals/${j.id}/withdraw`)).status, 409);
  });
});

describe('approval delegation', () => {
  let journal: string;
  let delegation: string;

  it('refuses a controller the CFO step without a delegation', async () => {
    journal = await submitted();
    const instance = await instanceOf(journal);
    ok(await checker.post(`/workflows/instances/${instance.id}/approve`, { note: 'Reviewed' }));
    assert.equal((await cover.post(`/journals/${journal}/approve`)).status, 403);
  });

  it('refuses delegations that would break the rules', async () => {
    assert.equal((await cfo.post('/workflows/delegations', { delegateId: id.cfo, startsOn: today, endsOn: today, reason: 'x' })).status, 422, 'to oneself');
    assert.equal((await cfo.post('/workflows/delegations', { delegateId: id.auditor, startsOn: today, endsOn: today, reason: 'x' })).status, 422, 'to someone who cannot approve journals');
    assert.equal((await cfo.post('/workflows/delegations', { delegateId: id.cover, startsOn: today, endsOn: '2000-01-01', reason: 'x' })).status, 422, 'ending before it starts');
    assert.equal((await maker.post('/workflows/delegations', { delegateId: id.cover, startsOn: today, endsOn: today, reason: 'x' })).status, 403, 'by someone who cannot approve');
    // An administrator of workflows records a delegation for an absent colleague, and revokes it.
    const arranged = ok(await w.sessions.admin.post('/workflows/delegations', { delegatorId: id.checker, delegateId: id.cover, startsOn: today, endsOn: today, reason: 'Arranged by admin' }), 201).id;
    ok(await w.sessions.admin.post(`/workflows/delegations/${arranged}/revoke`));
  });

  it('lets the delegate approve the CFO step, recording whose authority was used', async () => {
    delegation = ok(await cfo.post('/workflows/delegations', { delegateId: id.cover, startsOn: today, endsOn: today, reason: 'Annual leave', subjectType: 'JOURNAL' }), 201).id;
    const inbox = ok(await cover.get('/workflows/inbox'));
    assert.ok(inbox.some((i: any) => i.subject_id === journal), 'the delegated step is in the delegate\'s inbox');
    ok(await cover.post(`/journals/${journal}/approve`));
    const instance = await instanceOf(journal);
    assert.equal(instance.status, 'APPROVED');
    const last = instance.actions.at(-1);
    assert.deepEqual([last.action, last.actor_name, last.on_behalf_of_name], ['APPROVE', 'cover', 'cfo']);
  });

  it('never lets a delegate approve the journal of the person who delegated', async () => {
    // The CFO also prepares journals here (an Accountant role as well); the cover holds the CFO's delegation but cannot
    // use it on the CFO's own journal.
    await w.db.run("INSERT INTO user_roles (user_id, role_code) VALUES (?, 'ACCOUNTANT')", [id.cfo]);
    const j = ok(await cfo.post('/journals', {
      entityId: w.entityId, journalDate: '2026-03-15', narration: 'CFO accrual',
      lines: [{ accountId: w.account['6000'], currency: 'USD', debit: '5000' }, { accountId: w.account['1000'], currency: 'USD', credit: '5000' }],
    }), 201);
    ok(await cfo.post(`/journals/${j.id}/submit`));
    const instance = await instanceOf(j.id);
    ok(await checker.post(`/workflows/instances/${instance.id}/approve`, {}));
    assert.equal((await cover.post(`/journals/${j.id}/approve`)).status, 403);
    await w.db.run("DELETE FROM user_roles WHERE user_id = ? AND role_code = 'ACCOUNTANT'", [id.cfo]);
  });

  it('stops working once revoked', async () => {
    assert.equal((await auditor.post(`/workflows/delegations/${delegation}/revoke`)).status, 403, 'only the delegator or a workflow administrator');
    ok(await cfo.post(`/workflows/delegations/${delegation}/revoke`));
    const next = await submitted();
    const instance = await instanceOf(next);
    ok(await checker.post(`/workflows/instances/${instance.id}/approve`, {}));
    assert.equal((await cover.post(`/journals/${next}/approve`)).status, 403);
    const list = ok(await cfo.get('/workflows/delegations'));
    assert.ok(list.find((d: any) => d.id === delegation).revoked_at);
  });
});

describe('approval escalation', () => {
  it('escalates a step past its response time once, and shows it', async () => {
    const journal = await submitted();
    const instance = await instanceOf(journal);
    ok(await checker.post(`/workflows/instances/${instance.id}/approve`, {}));
    assert.deepEqual(await workflows.escalateOverdue(new Date()), [], 'not overdue yet');
    const later = new Date(Date.now() + 2 * 3_600_000);
    assert.ok((await workflows.escalateOverdue(later)).includes(instance.id));
    assert.ok(!(await workflows.escalateOverdue(later)).includes(instance.id), 'only once');
    const after = await instanceOf(journal);
    assert.equal(after.escalated, true);
    assert.equal(after.actions.at(-1).action, 'ESCALATE');
  });
});
