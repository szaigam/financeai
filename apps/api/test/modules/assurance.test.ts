import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let cfo: Session;
let maker: Session;
let checker: Session;
let auditor: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

const net = async (code: string, asOf: string) => {
  const [row] = await w.db.query(
    `SELECT COALESCE(SUM(l.base_debit - l.base_credit), 0) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
     WHERE j.entity_id = ? AND a.code = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`, [w.entityId, code, asOf],
  );
  return row.n;
};

before(async () => {
  w = await startWorld({ name: 'assurance', calcPort: 18112 });
  cfo = w.sessions.cfo;
  maker = w.sessions.maker;
  checker = w.sessions.checker;
  auditor = w.sessions.auditor;
  const party = ok(await maker.post('/subledger/ar/parties', { code: 'C1', name: 'Customer', currency: 'USD', paymentTermsDays: 30 }), 201).id;
  const doc = ok(await maker.post('/subledger/documents', {
    entityId: w.entityId, partyId: party, typeCode: 'SALES_INVOICE', documentDate: '2026-01-10', narration: 'Sale', currency: 'USD', lines: [{ accountId: w.account['4000'], unitPrice: '10000' }],
  }), 201);
  ok(await maker.post(`/subledger/documents/${doc.id}/submit`));
  await w.approveAndPost(ok(await maker.get(`/subledger/documents/${doc.id}`)).journal_id);
});
after(async () => { await w.close(); });

describe('risk', () => {
  it('scores risks and rates them from data', async () => {
    const id = ok(await cfo.post('/risk/register', { entityId: w.entityId, code: 'R1', title: 'Liquidity', categoryCode: 'LIQUIDITY', likelihood: 4, impact: 5 }), 201).id;
    assert.equal((await cfo.post('/risk/register', { entityId: w.entityId, code: 'R2', title: 'x', categoryCode: 'NOPE', likelihood: 1, impact: 1 })).status, 422);
    assert.equal((await cfo.post('/risk/register', { entityId: w.entityId, code: 'R3', title: 'x', categoryCode: 'CREDIT', likelihood: 6, impact: 1 })).status, 400);
    let row = ok(await cfo.get(`/risk/register?entityId=${w.entityId}`)).rows[0];
    assert.deepEqual([row.score, row.rating], [20, 'High']);
    ok(await cfo.patch(`/risk/register/${id}`, { likelihood: 1, impact: 2 }));
    row = ok(await cfo.get(`/risk/register?entityId=${w.entityId}`)).rows[0];
    assert.deepEqual([row.score, row.rating], [2, 'Low']);
  });

  it('records operational events', async () => {
    const id = ok(await cfo.post('/risk/events', { entityId: w.entityId, title: 'Outage', occurredOn: '2026-02-01', estimatedLoss: '500' }), 201).id;
    ok(await cfo.post(`/risk/events/${id}/close`));
    assert.equal(ok(await cfo.get(`/risk/events?entityId=${w.entityId}`))[0].is_open, false);
  });

  it('measures credit exposure from real receivables and calculates the allowance by hand', async () => {
    // Invoice 10,000 due 9 Feb. At 30 June it is 141 days late, the last bucket. 25% of it is 2,500.
    const buckets = (await w.db.query('SELECT sort_order FROM aging_buckets ORDER BY sort_order')).map((b: any) => b.sort_order);
    ok(await cfo.put('/risk/credit/rates', { entityId: w.entityId, rates: [{ bucketOrder: buckets[buckets.length - 1], ratePercent: '25' }] }));
    const report = ok(await cfo.get(`/risk/credit?entityId=${w.entityId}&asOf=2026-06-30`));
    assert.equal(report.required, '2500.0000');
    assert.equal(report.adjustment, '2500.0000');
    assert.equal(report.concentration.top_share_percent, '100.00');
    assert.match(report.rates_basis, /estimate/);
  });

  let run: any;

  it('posts the allowance only through approval, and ties to the ledger', async () => {
    run = ok(await cfo.post('/risk/credit/allowance', { entityId: w.entityId, asOf: '2026-06-30' }), 201);
    assert.equal(await net('1190', '2026-06-30'), '0.0000', 'nothing posts before approval');
    assert.equal((await cfo.post('/risk/credit/allowance', { entityId: w.entityId, asOf: '2026-06-30' })).status, 409, 'one run at a time');
    assert.equal((await cfo.post(`/journals/${run.journal_id}/approve`)).status, 403, 'the preparer cannot approve');
    await w.approveAndPost(run.journal_id);
    assert.equal(await net('1190', '2026-06-30'), '-2500.0000');
    assert.equal(await net('6950', '2026-06-30'), '2500.0000');
    const report = ok(await cfo.get(`/risk/credit?entityId=${w.entityId}&asOf=2026-06-30`));
    assert.equal(report.adjustment, '0.0000');
    assert.equal(report.runs[0].status, 'POSTED');
    assert.equal((await cfo.post('/risk/credit/allowance', { entityId: w.entityId, asOf: '2026-06-30' })).status, 409, 'nothing left to adjust');
  });

  it('refuses a manual journal to the allowance account', async () => {
    const res = await maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-06-30', narration: 'By hand',
      lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '1' }, { accountId: w.account['1190'], currency: 'USD', credit: '1' }],
    });
    assert.notEqual(res.status, 201);
  });

  it('releases the allowance when a rate falls', async () => {
    const [{ sort_order: last }] = await w.db.query('SELECT MAX(sort_order) AS sort_order FROM aging_buckets');
    ok(await cfo.put('/risk/credit/rates', { entityId: w.entityId, rates: [{ bucketOrder: last, ratePercent: '10' }] }));
    const release = ok(await cfo.post('/risk/credit/allowance', { entityId: w.entityId, asOf: '2026-06-30' }), 201);
    assert.equal(release.adjustment, '-1500.0000');
    await w.approveAndPost(release.journal_id);
    assert.equal(await net('1190', '2026-06-30'), '-1000.0000');
  });
});

describe('close', () => {
  const scope = () => `entityId=${w.entityId}&periodId=${w.period['2026-01']}`;

  it('needs a second person to sign off a task', async () => {
    assert.equal(ok(await maker.get(`/assurance/close?${scope()}`)).tasks.length >= 9, true);
    assert.equal((await maker.post(`/assurance/close/tasks/BANK/review?${scope()}`)).status, 409);
    ok(await maker.post(`/assurance/close/tasks/BANK/prepare?${scope()}`, { evidenceReference: 'Bank rec 2026-01' }));
    assert.equal((await maker.post(`/assurance/close/tasks/BANK/review?${scope()}`)).status, 403);
    ok(await checker.post(`/assurance/close/tasks/BANK/review?${scope()}`));
    await assert.rejects(w.db.run(`UPDATE close_tasks SET reviewed_by = prepared_by WHERE template_code = 'BANK'`), 'the database refuses it too');
    assert.ok(ok(await maker.get(`/assurance/close?${scope()}`)).tasks.find((t: any) => t.code === 'BANK').reviewed_at);
  });

  it('substantiates balances against the ledger', async () => {
    const before = ok(await maker.get(`/assurance/close?${scope()}`));
    const receivables = before.accounts.find((a: any) => a.code === '1100');
    assert.equal(receivables.ledger_balance, '10000.0000');
    assert.equal(receivables.agrees, false);
    ok(await maker.post('/assurance/close/substantiation', { entityId: w.entityId, periodId: w.period['2026-01'], accountId: receivables.id, supportedBalance: '10000', evidenceReference: 'Aged listing' }));
    const row = ok(await maker.get(`/assurance/close?${scope()}`)).accounts.find((a: any) => a.code === '1100');
    assert.equal(row.agrees, true);
    assert.equal((await maker.post(`/assurance/close/substantiation/${row.substantiation_id}/review`)).status, 403);
    ok(await checker.post(`/assurance/close/substantiation/${row.substantiation_id}/review`));
  });

  it('gives the evidence for a period in one read', async () => {
    const evidence = ok(await auditor.get(`/assurance/evidence?${scope()}`));
    assert.equal(evidence.tasks_reviewed, 1);
    assert.ok(evidence.journals.some((j: any) => j.status === 'POSTED'));
  });
});

describe('audit', () => {
  let engagement: string;

  it('lets an auditor run an engagement without being able to change financial records', async () => {
    engagement = ok(await auditor.post('/assurance/engagements', { entityId: w.entityId, code: 'A1', name: 'Year end', typeCode: 'EXTERNAL', periodFrom: '2026-01-01', periodTo: '2026-12-31' }), 201).id;
    assert.equal((await auditor.post('/journals', { entityId: w.entityId, journalDate: '2026-02-01', narration: 'x', lines: [] })).status, 403);
    assert.equal((await auditor.post('/risk/credit/allowance', { entityId: w.entityId, asOf: '2026-06-30' })).status, 403);
    assert.equal((await maker.post('/assurance/engagements', { entityId: w.entityId, code: 'A2', name: 'x', typeCode: 'INTERNAL', periodFrom: '2026-01-01', periodTo: '2026-02-01' })).status, 403);
  });

  it('draws a sample from real posted journals that can be repeated', async () => {
    const first = ok(await auditor.post(`/assurance/engagements/${engagement}/samples`, { size: 2, seed: 'fy26' }), 201);
    const second = ok(await auditor.post(`/assurance/engagements/${engagement}/samples`, { size: 2, seed: 'fy26' }), 201);
    assert.deepEqual(first.selected, second.selected);
    const detail = ok(await auditor.get(`/assurance/engagements/${engagement}`));
    assert.equal(detail.samples[0].seed, 'fy26');
    assert.ok(detail.samples[0].journals.every((j: any) => j.status === 'POSTED'));
  });

  it('tracks a finding, closed by someone else', async () => {
    const id = ok(await auditor.post(`/assurance/engagements/${engagement}/findings`, { title: 'Late approvals', detail: 'Seen in sample', severityCode: 'MEDIUM', correctiveAction: 'Weekly review' }), 201).id;
    assert.equal((await auditor.post(`/assurance/findings/${id}/close`)).status, 403);
    const second = await w.addUser('auditor2', 'AUDITOR');
    ok(await second.post(`/assurance/findings/${id}/close`));
    ok(await auditor.post(`/assurance/engagements/${engagement}/workpapers`, { title: 'Sample test', evidenceReference: 'Shared drive WP-1' }), 201);
    const list = ok(await auditor.get(`/assurance/engagements?entityId=${w.entityId}`));
    assert.equal(list[0].open_findings, 0);
  });

  it('keeps other organisations out', async () => {
    assert.equal((await w.sessions.stranger.get(`/assurance/engagements/${engagement}`)).status, 404);
    assert.equal((await w.sessions.stranger.get(`/risk/register?entityId=${w.entityId}`)).status, 404);
    assert.equal((await w.sessions.stranger.get(`/assurance/obligations?entityId=${w.entityId}`)).status, 404);
  });
});

describe('compliance and recurring journals', () => {
  it('rolls an obligation forward when completed', async () => {
    const id = ok(await maker.post('/assurance/obligations', { entityId: w.entityId, title: 'Return', jurisdictionCode: 'GB', frequencyCode: 'QUARTERLY', nextDueOn: '2026-03-31' }), 201).id;
    assert.equal((await maker.post('/assurance/obligations', { entityId: w.entityId, title: 'x', jurisdictionCode: '00', frequencyCode: 'QUARTERLY', nextDueOn: '2026-03-31' })).status, 422);
    assert.equal(ok(await maker.post(`/assurance/obligations/${id}/complete`, { completedOn: '2026-03-20', evidenceReference: 'Filing receipt' })).next_due_on, '2026-06-30');
    assert.equal(ok(await maker.get(`/assurance/obligations?entityId=${w.entityId}`)).history.length, 1);
  });

  it('runs a recurring journal through normal approval', async () => {
    const id = ok(await maker.post('/assurance/recurring', {
      entityId: w.entityId, name: 'Rent accrual', narration: 'Monthly rent', frequencyCode: 'MONTHLY', nextRunOn: '2026-03-31', endsOn: '2026-04-30',
      lines: [{ accountId: w.account['6000'], debit: '100' }, { accountId: w.account['1000'], credit: '100' }],
    }), 201).id;
    const first = ok(await maker.post(`/assurance/recurring/${id}/run`));
    assert.equal(first.next_run_on, '2026-04-30');
    assert.equal(ok(await maker.get(`/journals/${first.journal_id}`)).status, 'PENDING_APPROVAL');
    assert.equal((await maker.post(`/journals/${first.journal_id}/approve`)).status, 403, 'maker-checker still applies');
    await w.approveAndPost(first.journal_id);
    ok(await maker.post(`/assurance/recurring/${id}/run`));
    assert.equal((await maker.post(`/assurance/recurring/${id}/run`)).status, 409, 'it ends on its end date');
  });

  it('still refuses a control account on a recurring journal', async () => {
    const id = ok(await maker.post('/assurance/recurring', {
      entityId: w.entityId, name: 'Sneaky', narration: 'x', frequencyCode: 'MONTHLY', nextRunOn: '2026-03-31',
      lines: [{ accountId: w.account['1100'], debit: '1' }, { accountId: w.account['1000'], credit: '1' }],
    }), 201).id;
    assert.notEqual((await maker.post(`/assurance/recurring/${id}/run`)).status, 200);
  });
});
