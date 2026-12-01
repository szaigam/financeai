import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

// The lender's own (variable) repayment schedule, and the actual-debt-reduction DSCR fed from the debt sub-ledger's posted
// repayments and drawdowns. Every expected figure below is worked out by hand from the transactions this file posts.

let w: World;
let maker: World['sessions'][string];
let bank: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const journal = async (date: string, lines: [string, string, string][]) => {
  const created = ok(await maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration: 'Test',
    lines: lines.map(([code, debit, credit]) => ({ accountId: w.account[code], currency: 'USD', debit, credit })),
  }), 201);
  ok(await maker.post(`/journals/${created.id}/submit`));
  await w.approveAndPost(created.id);
};
const facility = (over: object = {}) => ({
  entityId: w.entityId, code: 'LS1', name: 'Lender schedule loan', lender: 'Bank', typeCode: 'TERM_LOAN', limitAmount: '100000', rateBasis: 'FIXED',
  interestRate: '6', dayCount: 'THIRTY_360', methodCode: 'LENDER_SCHEDULE', startDate: '2026-04-01',
  // Uneven: a first instalment, a principal holiday, then a balloon.
  scheduleLines: [
    { dueDate: '2026-05-15', principal: '10000', interest: '500' },
    { dueDate: '2026-06-15', principal: '0', interest: '450' },
    { dueDate: '2026-07-15', principal: '90000', interest: '450' },
  ],
  ...over,
});
const dscr = async (periodKey: string) => {
  const run = ok(await w.sessions.admin.post('/formulas/execute', { entityId: w.entityId, periodId: w.period[periodKey] }));
  return run.results.find((r: any) => r.formula_id === 'RAT-SOL-09C');
};

before(async () => {
  w = await startWorld({ name: 'loan_repayment', calcPort: 18201 });
  maker = w.sessions.maker;
  bank = ok(await maker.post('/bank-accounts', { entityId: w.entityId, accountId: w.account['1000'], name: 'Main', currency: 'USD', openingBalance: '0' }), 201).id;
  await journal('2026-01-02', [['1000', '500000', '0'], ['3000', '0', '500000']]);
});
after(async () => { await w?.close(); });

describe("lender's schedule", () => {
  it('refuses a schedule that does not repay exactly the facility, or runs backwards', async () => {
    const short = facility({ code: 'X1', scheduleLines: [{ dueDate: '2026-05-15', principal: '99999.99', interest: '0' }] });
    assert.match(ok(await maker.post('/treasury/facilities', short), 422).message, /repay the facility in full/);
    const over = facility({ code: 'X2', scheduleLines: [{ dueDate: '2026-05-15', principal: '100000.01', interest: '0' }] });
    assert.equal((await maker.post('/treasury/facilities', over)).status, 422);
    const backwards = facility({ code: 'X3', scheduleLines: [{ dueDate: '2026-06-15', principal: '50000', interest: '0' }, { dueDate: '2026-05-15', principal: '50000', interest: '0' }] });
    assert.match(ok(await maker.post('/treasury/facilities', backwards), 422).message, /after the previous one/);
    const beforeStart = facility({ code: 'X4', scheduleLines: [{ dueDate: '2026-03-31', principal: '100000', interest: '0' }] });
    assert.equal((await maker.post('/treasury/facilities', beforeStart)).status, 422);
    const fractions = facility({ code: 'X5', scheduleLines: [{ dueDate: '2026-05-15', principal: '99999.995', interest: '0' }, { dueDate: '2026-06-15', principal: '0.005', interest: '0' }] });
    assert.equal((await maker.post('/treasury/facilities', fractions)).status, 422);
    assert.equal((await maker.post('/treasury/facilities', facility({ code: 'X6', scheduleLines: [] }))).status, 422);
  });

  it('stores the instalments as stated, with balances worked out and maturity at the last instalment', async () => {
    const preview = ok(await maker.post('/treasury/facilities/preview', facility()), 200);
    assert.equal(preview.maturity_date, '2026-07-15');
    const id = ok(await maker.post('/treasury/facilities', facility()), 201).id;
    const { schedule, facility: stored } = ok(await w.sessions.checker.get(`/treasury/facilities/${id}`));
    assert.equal(String(stored.maturity_date).slice(0, 10), '2026-07-15');
    assert.deepEqual(schedule.map((l: any) => [String(l.due_date).slice(0, 10), l.opening_balance, l.principal, l.interest, l.payment, l.closing_balance]), [
      ['2026-05-15', '100000.0000', '10000.0000', '500.0000', '10500.0000', '90000.0000'],
      ['2026-06-15', '90000.0000', '0.0000', '450.0000', '450.0000', '90000.0000'],
      ['2026-07-15', '90000.0000', '90000.0000', '450.0000', '90450.0000', '0.0000'],
    ]);
  });
});

describe('DSCR on actual debt reduction', () => {
  it('waits when there is no evidence of repayment, rather than assuming one', async () => {
    // January: no facility movement and no earlier balance sheet to compare.
    const r = await dscr('2026-01');
    assert.notEqual(r.status, 'COMPLETE');
    assert.equal(r.result ?? null, null);
  });

  it('nets drawdowns against repayments from the posted sub-ledger, and separates interest', async () => {
    const [{ id }] = await w.db.query(`SELECT id FROM debt_facilities WHERE code = 'LS1' AND entity_id = ?`, [w.entityId]);
    const draw = ok(await maker.post(`/treasury/facilities/${id}/drawdown`, { date: '2026-04-01', amount: '100000', bankAccountId: bank }), 201);
    await w.approveAndPost(draw.journal_id);
    const pay = ok(await maker.post(`/treasury/facilities/${id}/repayment`, { date: '2026-05-15', principal: '10000', interest: '0', bankAccountId: bank }), 201);
    await w.approveAndPost(pay.journal_id);

    // May trading: revenue 50,000, cost of sales 5,000, operating cost 20,000, interest 500 charged to the interest account (7000).
    await journal('2026-05-20', [['1000', '50000', '0'], ['4000', '0', '50000']]);
    await journal('2026-05-20', [['5000', '5000', '0'], ['1000', '0', '5000']]);
    await journal('2026-05-21', [['6000', '20000', '0'], ['1000', '0', '20000']]);
    await journal('2026-05-31', [['7000', '500', '0'], ['1000', '0', '500']]);

    // April: 100,000 drawn and nothing repaid, so the net reduction is zero, not negative.
    const april = await dscr('2026-04');
    assert.equal(april.inputs.principal_reduction_actual, '0.0000');

    // May: EBITDA 50,000 - 5,000 - 20,000 = 25,000; / (interest 500 + principal 10,000) = 2.380952...
    const may = await dscr('2026-05');
    assert.equal(may.inputs.principal_reduction_actual, '10000.0000');
    assert.equal(may.status, 'COMPLETE', JSON.stringify(may));
    assert.ok(Math.abs(Number(may.result) - 25000 / 10500) < 0.0001, may.result);
    const ref = (may.source_references ?? []).find?.((s: any) => s.subtype === 'DEBT_SUBLEDGER')
      ?? may.source_references?.principal_reduction_actual?.[0];
    assert.ok(ref, JSON.stringify(may.source_references));
    assert.equal(ref.code, 'LS1');
    assert.equal(ref.amount, '10000.0000');
  });

  it('ignores repayments that are not yet posted', async () => {
    const [{ id }] = await w.db.query(`SELECT id FROM debt_facilities WHERE code = 'LS1' AND entity_id = ?`, [w.entityId]);
    ok(await maker.post(`/treasury/facilities/${id}/repayment`, { date: '2026-05-30', principal: '5000', interest: '0', bankAccountId: bank }), 201);
    const may = await dscr('2026-05');
    assert.equal(may.inputs.principal_reduction_actual, '10000.0000');
  });
});
