import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
let maker: World['sessions'][string];
let checker: World['sessions'][string];
let bank: string;
let eurBank: string;
let customer: string;
let vendor: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const net = async (code: string, asOf: string) => {
  const [row] = await w.db.query(
    `SELECT COALESCE(SUM(l.base_credit - l.base_debit), 0) AS net FROM journal_lines l JOIN journals j ON j.id = l.journal_id
     WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`,
    [w.entityId, w.account[code], asOf],
  );
  return row.net as string;
};
const journal = async (date: string, lines: [string, string, string][]) => {
  const created = ok(await maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration: 'Test',
    lines: lines.map(([code, debit, credit]) => ({ accountId: w.account[code], currency: 'USD', debit, credit })),
  }), 201);
  ok(await maker.post(`/journals/${created.id}/submit`));
  await w.approveAndPost(created.id);
};
const document = async (typeCode: string, partyId: string, account: string, price: string, date: string, over: object = {}) => {
  const created = ok(await maker.post('/subledger/documents', {
    entityId: w.entityId, partyId, typeCode, documentDate: date, narration: 'Doc', currency: 'USD', lines: [{ accountId: w.account[account], unitPrice: price }], ...over,
  }), 201);
  ok(await maker.post(`/subledger/documents/${created.id}/submit`));
  const doc = ok(await maker.get(`/subledger/documents/${created.id}`));
  await w.approveAndPost(doc.journal_id);
  return ok(await maker.get(`/subledger/documents/${created.id}`));
};
const ratioOf = (report: any, key: string) => report.ratios.find((r: any) => r.ratio_key === key);

before(async () => {
  w = await startWorld({ name: 'treasury', calcPort: 18104 });
  maker = w.sessions.maker;
  checker = w.sessions.checker;
  bank = ok(await maker.post('/bank-accounts', { entityId: w.entityId, accountId: w.account['1000'], name: 'Main', currency: 'USD', openingBalance: '0' }), 201).id;
  const eurGl = ok(await w.sessions.admin.post('/accounts', { code: '1010', name: 'Euro bank', subtype: 'CASH', cashFlowTag: 'CASH' }), 201).id;
  w.account['1010'] = eurGl;
  eurBank = ok(await maker.post('/bank-accounts', { entityId: w.entityId, accountId: eurGl, name: 'Euro', currency: 'EUR', openingBalance: '0' }), 201).id;
  customer = ok(await maker.post('/subledger/ar/parties', { code: 'C1', name: 'Customer', currency: 'USD', paymentTermsDays: 30 }), 201).id;
  vendor = ok(await maker.post('/subledger/ap/parties', { code: 'V1', name: 'Vendor', currency: 'USD', paymentTermsDays: 30 }), 201).id;

  // Capital 500,000 in January. Revenue 300,000 by invoice, cost of sales 180,000 by bill, salaries 40,000, depreciation none.
  await journal('2026-01-02', [['1000', '500000', '0'], ['3000', '0', '500000']]);
  await journal('2026-03-31', [['6000', '40000', '0'], ['1000', '0', '40000']]);
  await document('SALES_INVOICE', customer, '4000', '300000', '2026-03-10');
  await document('PURCHASE_BILL', vendor, '5000', '180000', '2026-03-12');
});
after(async () => { await w?.close(); });

describe('analysis', () => {
  it('computes hand-checked ratios from the ledger', async () => {
    const r = ok(await checker.get(`/analysis/ratios?entityId=${w.entityId}&periodId=${w.period['2026-03']}&view=ytd`));
    // Cash 460,000; receivables 300,000; payables 180,000. Net income 300,000 - 180,000 - 40,000 = 80,000. Equity 580,000. Assets 760,000.
    assert.equal(r.measures.cash, '460000.0000');
    assert.equal(r.measures.net_income, '80000.0000');
    assert.equal(r.measures.total_equity, '580000.0000');
    assert.equal(ratioOf(r, 'current_ratio').value, '4.2222'); // 760 / 180
    assert.equal(ratioOf(r, 'cash_ratio').value, '2.5556');
    assert.equal(ratioOf(r, 'gross_margin').value, '40.0000');
    assert.equal(ratioOf(r, 'net_margin').value, '26.6667');
    // Three months' profit on a yearly footing (migration 110): 80 x 12 / 3 / 580. A return for a part year read as if
    // it were a year's understated it fourfold beside the full-year figures on the same page.
    assert.equal(ratioOf(r, 'return_on_equity').value, '55.1724');
    assert.equal(r.days, 90);
    assert.equal(ratioOf(r, 'dso').value, '90.0000'); // 300 / 300 * 90
    assert.equal(ratioOf(r, 'dpo').value, '90.0000'); // 180 / 180 * 90
    assert.equal(ratioOf(r, 'dio').value, '0.0000'); // no stock against real cost of sales is a real zero
    assert.equal(ratioOf(r, 'cash_conversion_cycle').value, '0.0000');
  });

  it('shows undefined ratios as not available, never zero', async () => {
    const r = ok(await checker.get(`/analysis/ratios?entityId=${w.entityId}&periodId=${w.period['2026-01']}&view=period`));
    for (const key of ['gross_margin', 'dso', 'dio', 'dpo', 'cash_conversion_cycle', 'interest_cover', 'current_ratio']) {
      const ratio = ratioOf(r, key);
      assert.equal(ratio.value, null, key);
      assert.equal(ratio.status, 'NOT_AVAILABLE');
      assert.ok(ratio.reason);
    }
  });

  it('DuPont multiplies out to return on equity', async () => {
    const r = ok(await checker.get(`/analysis/ratios?entityId=${w.entityId}&periodId=${w.period['2026-03']}&view=ytd`));
    for (const model of r.dupont) assert.equal(model.result_percent, ratioOf(r, 'return_on_equity').value);
  });

  it('gives horizontal and common-size analysis', async () => {
    const r = ok(await checker.get(`/analysis/statements?entityId=${w.entityId}&periodId=${w.period['2026-03']}&view=period&compare=previous`));
    const revenue = r.income.find((x: any) => x.key === 'REVENUE');
    assert.equal(revenue.current, '300000.0000');
    assert.equal(revenue.common_size, '100.00');
    assert.equal(revenue.change_pct, null); // no prior revenue
    assert.equal(r.income.find((x: any) => x.key === 'gross_profit').common_size, '40.00');
    assert.equal(r.balance.find((x: any) => x.key === 'total_assets').common_size, '100.00');
    assert.equal(r.balanced, true);
  });

  it('ties the working capital cycle to the subledgers', async () => {
    const r = ok(await checker.get(`/analysis/working-capital?entityId=${w.entityId}&periodId=${w.period['2026-03']}&view=ytd`));
    assert.equal(r.receivables_check.reconciled, true);
    assert.equal(r.payables_check.reconciled, true);
    // The tie-out names the control account it was checked against (the AR_CONTROL / AP_CONTROL roles).
    assert.ok(r.receivables_check.control_account?.code, 'receivables control account');
    assert.ok(r.payables_check.control_account?.code, 'payables control account');
    assert.ok(r.ratios.every((x: any) => x.category_code === 'WORKING_CAPITAL'));
  });

  it('takes peers only from users, labelled and removable', async () => {
    const before = ok(await checker.get(`/analysis/ratios?entityId=${w.entityId}&periodId=${w.period['2026-03']}&view=ytd`));
    assert.ok(before.ratios.every((x: any) => x.peers.length === 0));
    assert.equal((await maker.post('/analysis/peers', { entityId: w.entityId, ratioKey: 'current_ratio', peerName: 'Rival', periodLabel: 'FY25', value: '2' })).status, 400);
    const peer = ok(await maker.post('/analysis/peers', { entityId: w.entityId, ratioKey: 'current_ratio', peerName: 'Rival', periodLabel: 'FY25', value: '2', sourceNote: 'Their annual report' }), 201);
    const after = ok(await checker.get(`/analysis/ratios?entityId=${w.entityId}&periodId=${w.period['2026-03']}&view=ytd`));
    assert.equal(ratioOf(after, 'current_ratio').peers[0].difference, '2.2222');
    assert.equal((await w.sessions.stranger.delete(`/analysis/peers/${peer.id}`)).status, 404);
    ok(await maker.delete(`/analysis/peers/${peer.id}`));
  });
});

describe('treasury', () => {
  let loan: string;
  const facility = (over: object = {}) => ({
    entityId: w.entityId, code: 'L1', name: 'Loan', lender: 'Bank', typeCode: 'TERM_LOAN', limitAmount: '120000', rateBasis: 'FIXED', interestRate: '6',
    dayCount: 'THIRTY_360', methodCode: 'ANNUITY', frequencyCode: 'MONTHLY', termPeriods: 12, startDate: '2026-04-01', ...over,
  });

  it('stores an amortisation schedule ending at exactly zero', async () => {
    assert.equal((await w.sessions.auditor.post('/treasury/facilities', facility())).status, 403);
    assert.equal((await maker.post('/treasury/facilities', facility({ liabilityAccountId: w.account['6000'] }))).status, 422);
    loan = ok(await maker.post('/treasury/facilities', facility()), 201).id;
    assert.equal((await maker.post('/treasury/facilities', facility())).status, 409);
    const { schedule, facility: stored } = ok(await checker.get(`/treasury/facilities/${loan}`));
    assert.equal(schedule.length, 12);
    assert.equal(schedule[0].payment, '10327.9700'); // 120000 * .005 / (1 - 1.005^-12)
    assert.equal(schedule[0].interest, '600.0000');
    assert.equal(schedule[11].closing_balance, '0.0000');
    assert.equal(stored.maturity_date, '2027-04-01');
    await assert.rejects(w.db.run('UPDATE loan_schedule_lines SET principal = 1 WHERE facility_id = ?', [loan]), /cannot change/);
  });

  it('draws down through approval and refuses over the limit', async () => {
    assert.equal((await maker.post(`/treasury/facilities/${loan}/drawdown`, { date: '2026-04-01', amount: '120001', bankAccountId: bank })).status, 422);
    assert.equal((await maker.post(`/treasury/facilities/${loan}/drawdown`, { date: '2026-03-31', amount: '1', bankAccountId: bank })).status, 422);
    assert.equal((await maker.post(`/treasury/facilities/${loan}/drawdown`, { date: '2026-04-01', amount: '1', bankAccountId: eurBank })).status, 422);
    const draw = ok(await maker.post(`/treasury/facilities/${loan}/drawdown`, { date: '2026-04-01', amount: '120000', bankAccountId: bank }), 201);
    assert.equal(ok(await checker.get(`/treasury/facilities?entityId=${w.entityId}&asOf=2026-04-30`)).outstanding, '0.0000');
    assert.equal((await maker.post(`/treasury/facilities/${loan}/accrual`, { periodId: w.period['2026-04'] })).status, 409);
    await w.approveAndPost(draw.journal_id);
    assert.equal(ok(await checker.get(`/treasury/facilities?entityId=${w.entityId}&asOf=2026-04-30`)).outstanding, '120000.0000');
    assert.equal(await net('2500', '2026-04-30'), '120000.0000');
    assert.equal((await maker.post(`/treasury/facilities/${loan}/drawdown`, { date: '2026-04-02', amount: '1', bankAccountId: bank })).status, 422);
  });

  it('accrues interest through journal approval, consecutive and once only', async () => {
    const preview = ok(await checker.get(`/treasury/facilities/${loan}/accrual?periodId=${w.period['2026-04']}`));
    assert.equal(preview.interest, '600.0000'); // 120000 * 6% * 30/360
    assert.equal(preview.from, '2026-04-01');
    const accrual = ok(await maker.post(`/treasury/facilities/${loan}/accrual`, { periodId: w.period['2026-04'] }), 201);
    assert.equal((await maker.post(`/treasury/facilities/${loan}/accrual`, { periodId: w.period['2026-05'] })).status, 409);
    await checker.post(`/journals/${accrual.journal_id}/reject`, { reason: 'Wrong' });
    assert.equal((await checker.get(`/journals/${accrual.journal_id}`)).status, 404);
    const retry = ok(await maker.post(`/treasury/facilities/${loan}/accrual`, { periodId: w.period['2026-04'] }), 201);
    await w.approveAndPost(retry.journal_id);
    assert.equal(await net('2350', '2026-04-30'), '600.0000');
    assert.equal((await maker.post(`/treasury/facilities/${loan}/accrual`, { periodId: w.period['2026-04'] })).status, 409);
    const manual = await maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-04-30', narration: 'x',
      lines: [{ accountId: w.account['7000'], currency: 'USD', debit: '1' }, { accountId: w.account['2350'], currency: 'USD', credit: '1' }],
    });
    assert.equal(manual.status, 422); // accrued interest is a control account
  });

  it('repays through approval, within what is owed, and ties to the ledger', async () => {
    assert.equal((await maker.post(`/treasury/facilities/${loan}/repayment`, { date: '2026-04-30', principal: '1', interest: '0', bankAccountId: bank })).status, 409);
    assert.equal((await maker.post(`/treasury/facilities/${loan}/repayment`, { date: '2026-05-01', principal: '120001', interest: '0', bankAccountId: bank })).status, 422);
    assert.equal((await maker.post(`/treasury/facilities/${loan}/repayment`, { date: '2026-05-01', principal: '1', interest: '601', bankAccountId: bank })).status, 422);
    assert.equal((await maker.post(`/treasury/facilities/${loan}/repayment`, { date: '2026-05-01', principal: '0', interest: '0', bankAccountId: bank })).status, 422);
    const pay = ok(await maker.post(`/treasury/facilities/${loan}/repayment`, { date: '2026-05-01', principal: '9727.97', interest: '600', bankAccountId: bank }), 201);
    await w.approveAndPost(pay.journal_id);
    assert.equal(await net('2500', '2026-05-31'), '110272.0300');
    assert.equal(await net('2350', '2026-05-31'), '0.0000');
    const rec = ok(await checker.get(`/treasury/reconciliation?entityId=${w.entityId}&asOf=2026-05-31`));
    assert.equal(rec.debt.reconciled, true);
    assert.equal(rec.accrued_interest.reconciled, true);
    const ratios = ok(await checker.get(`/analysis/ratios?entityId=${w.entityId}&periodId=${w.period['2026-05']}&view=period`));
    assert.equal(ratios.measures.debt_service, '9727.9700'); // no interest expense in May yet; principal repaid
  });

  it('allows only the latest movement to be reversed', async () => {
    const [draw] = await w.db.query(`SELECT journal_id FROM debt_transactions WHERE facility_id = ? AND kind = 'DRAWDOWN'`, [loan]);
    assert.equal((await checker.post(`/journals/${draw.journal_id}/reverse`, { journalDate: '2026-06-01', reason: 'x' })).status, 409);
    const [pay] = await w.db.query(`SELECT id, journal_id FROM debt_transactions WHERE facility_id = ? AND kind = 'REPAYMENT'`, [loan]);
    ok(await checker.post(`/journals/${pay.journal_id}/reverse`, { journalDate: '2026-06-01', reason: 'Bounced' }));
    assert.equal(ok(await checker.get(`/treasury/facilities?entityId=${w.entityId}&asOf=2026-06-30`)).outstanding, '120000.0000');
    await assert.rejects(w.db.run(`UPDATE debt_transactions SET principal = 1 WHERE id = ?`, [pay.id]), /cannot change/);
    await assert.rejects(w.db.run(`DELETE FROM debt_transactions WHERE id = ?`, [pay.id]), /cannot be deleted/);
    const rec = ok(await checker.get(`/treasury/reconciliation?entityId=${w.entityId}&asOf=2026-06-30`));
    assert.equal(rec.debt.reconciled, true);
    assert.equal(rec.accrued_interest.reconciled, true);
  });

  it('shows the multi-bank position tied to the ledger', async () => {
    const r = ok(await checker.get(`/treasury/position?entityId=${w.entityId}&asOf=2026-06-30`));
    assert.equal(r.total, '580000.0000'); // 460,000 + 120,000 drawn; repayment reversed
    assert.equal(r.other_cash, '0.0000');
    assert.equal(r.rows.find((x: any) => x.name === 'Main').book_base, '580000.0000');
    assert.equal(r.rows.find((x: any) => x.name === 'Euro').statement_balance, null);
  });

  it('forecasts from open items, schedules and manual items', async () => {
    ok(await maker.post('/treasury/policy', { entityId: w.entityId, minimumCash: '50000' }));
    const item = ok(await maker.post('/treasury/items', { entityId: w.entityId, description: 'Rent', flow: 'OUT', amount: '1000', dueDate: '2026-06-03', frequencyCode: 'MONTHLY' }), 201);
    const r = ok(await checker.get(`/treasury/forecast?entityId=${w.entityId}&asOf=2026-06-01`));
    assert.equal(r.opening_cash, '580000.0000');
    assert.equal(r.weeks.length, 13);
    // Invoice and bill are overdue at 1 June (30 day terms from March), so both land in week 1.
    assert.equal(r.weeks[0].inflows.AR_OPEN, '300000.0000');
    assert.equal(r.weeks[0].outflows.AP_OPEN, '180000.0000');
    assert.equal(r.overdue_in, '300000.0000');
    assert.equal(r.weeks[0].outflows.SCHEDULED_OUT, '1000.0000');
    assert.ok(r.weeks[0].outflows.DEBT_SERVICE);
    assert.equal(r.minimum_cash, '50000.0000');
    assert.equal(r.weeks[0].status, 'SURPLUS');
    assert.ok(r.sources.some((s: any) => s.basis_code === 'MANUAL'));
    ok(await maker.delete(`/treasury/items/${item.id}`));
    assert.equal((await w.sessions.stranger.get(`/treasury/forecast?entityId=${w.entityId}`)).status, 404);
  });

  it('reports runway only when cash is burning', async () => {
    const r = ok(await checker.get(`/treasury/forecast?entityId=${w.entityId}&asOf=2026-04-15`));
    // Completed months with cash: Jan +500,000, Mar -40,000 (window of three: Jan to Mar) = positive average.
    assert.equal(r.runway.status, 'GENERATING');
    assert.equal(r.runway.runway_months, null);
    const later = ok(await checker.get(`/treasury/forecast?entityId=${w.entityId}&asOf=2026-08-01`));
    // Window May to Jul: May -10,327.97, June +10,327.97 reversal, July 0 gives a zero average, which is not a burn.
    assert.equal(later.runway.status, 'GENERATING');
  });

  it('stresses liquidity with labelled assumptions and matches a hand figure', async () => {
    const r = ok(await checker.get(`/treasury/stress?entityId=${w.entityId}&asOf=2026-06-01`));
    assert.equal(r.cases.length, 3);
    const late = r.cases.find((c: any) => c.code === 'SLOW_COLLECTIONS');
    assert.ok(late.description.startsWith('Illustrative assumption'));
    // The whole invoice arrives 30 days later but stays inside 13 weeks if due date plus 30 is past 1 June.
    assert.ok(Number(late.weeks[0].closing) < Number(r.base.weeks[0].closing));
    const loss = r.cases.find((c: any) => c.code === 'CUSTOMER_LOSS');
    assert.equal(loss.closing_change, '-60000.0000'); // 20% of 300,000
    ok(await maker.post('/treasury/scenarios', { code: 'MINE', name: 'Mine', description: 'My assumption', arHaircutPct: '100' }), 201);
    const mine = ok(await checker.get(`/treasury/stress?entityId=${w.entityId}&asOf=2026-06-01`)).cases.find((c: any) => c.code === 'MINE');
    assert.equal(mine.closing_change, '-300000.0000');
    assert.equal((await maker.post('/treasury/scenarios', { code: 'MINE', name: 'Mine', description: 'x' })).status, 409);
  });

  it('tests covenants from actual ratios, keeps breaches and never passes the untestable', async () => {
    const cov = (code: string, ratioKey: string, operatorCode: string, threshold: string, over: object = {}) => maker.post('/treasury/covenants', {
      entityId: w.entityId, facilityId: loan, code, name: code, ratioKey, operatorCode, threshold, testView: 'period', ...over,
    });
    ok(await cov('C-PASS', 'current_ratio', 'GTE', '1.5'), 201);
    ok(await cov('C-BREACH', 'current_ratio', 'GTE', '100'), 201);
    ok(await cov('C-NA', 'interest_cover', 'GTE', '2'), 201);
    assert.equal((await cov('C-PASS', 'current_ratio', 'GTE', '1')).status, 409);
    assert.equal((await cov('C-X', 'made_up', 'GTE', '1')).status, 422);
    assert.equal((await w.sessions.auditor.post('/treasury/covenants/test', { entityId: w.entityId, periodId: w.period['2026-03'] })).status, 403);
    const tested = ok(await maker.post('/treasury/covenants/test', { entityId: w.entityId, periodId: w.period['2026-03'] }));
    const status = Object.fromEntries(tested.rows.map((c: any) => [c.code, c.status_code]));
    assert.deepEqual(status, { 'C-BREACH': 'BREACH', 'C-NA': 'NOT_AVAILABLE', 'C-PASS': 'PASS' });
    assert.equal(tested.breaches, 1);
    const report = ok(await checker.get(`/treasury/covenants?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    assert.equal(report.history.length, 3);
    await assert.rejects(w.db.run(`UPDATE covenant_tests SET status_code = 'PASS'`), /cannot change/);
  });

  it('measures FX exposure from open foreign balances, with no rate invented', async () => {
    await w.db.run(
      `INSERT INTO exchange_rates (id, tenant_id, from_currency, to_currency, rate_date, rate, source, created_at)
       SELECT UUID(), tenant_id, 'EUR', 'USD', '2026-06-01', 1.25, 'Test', UTC_TIMESTAMP(3) FROM legal_entities WHERE id = ?`, [w.entityId],
    );
    await document('SALES_INVOICE', customer, '4000', '1000', '2026-06-02', { currency: 'EUR', exchangeRate: '1.2' });
    await document('SALES_INVOICE', customer, '4000', '500', '2026-06-02', { currency: 'GBP', exchangeRate: '1.3' });
    const r = ok(await checker.get(`/treasury/fx-exposure?entityId=${w.entityId}&asOf=2026-06-30`));
    const eur = r.rows.find((x: any) => x.currency === 'EUR');
    assert.equal(eur.net, '1000.0000');
    assert.equal(eur.carrying_base, '1200.0000');
    assert.equal(eur.revalued_base, '1250.0000');
    assert.equal(eur.unrealised, '50.0000');
    assert.equal(eur.shock_effect, '125.0000');
    const gbp = r.rows.find((x: any) => x.currency === 'GBP');
    assert.equal(gbp.rate, null);
    assert.equal(gbp.unrealised, null);
    assert.equal(r.revalued_base, null);
  });

  it('shows the maturity ladder, rate sensitivity and floating rate changes', async () => {
    const revolver = ok(await maker.post('/treasury/facilities', facility({
      code: 'R1', typeCode: 'REVOLVER', limitAmount: '100000', rateBasis: 'FLOATING', methodCode: 'REVOLVING', frequencyCode: null, termPeriods: null, startDate: '2026-06-01', maturityDate: '2029-06-01', dayCount: 'ACT_360',
    })), 201).id;
    const draw = ok(await maker.post(`/treasury/facilities/${revolver}/drawdown`, { date: '2026-06-01', amount: '40000', bankAccountId: bank }), 201);
    await w.approveAndPost(draw.journal_id);
    const report = ok(await checker.get(`/treasury/facilities?entityId=${w.entityId}&asOf=2026-06-30`));
    assert.equal(report.outstanding, '160000.0000');
    assert.equal(report.committed_undrawn, '60000.0000');
    const ladder = Object.fromEntries(report.ladder.map((b: any) => [b.label, b.amount]));
    assert.equal(ladder['2 to 5 years'], '40000.0000');
    const sum = await w.app.get((await import('../../src/calc.js')).CalcClient).call('/v1/treasury/open-items', { rows: report.ladder.map((b: any) => ({ direction: 1, outstanding: b.amount })) });
    assert.equal(sum.total, '160000.0000');
    const sensitivity = ok(await checker.get(`/treasury/rate-sensitivity?entityId=${w.entityId}&asOf=2026-06-30`));
    assert.equal(sensitivity.floating, '40000.0000');
    assert.equal(sensitivity.fixed, '120000.0000');
    assert.equal(sensitivity.shocks.find((s: any) => s.basis_points === 100).interest_change, '400.0000');
    assert.equal((await maker.post(`/treasury/facilities/${loan}/rate`, { interestRate: '5', note: 'x' })).status, 409);
    ok(await maker.post(`/treasury/facilities/${revolver}/rate`, { interestRate: '7.25', note: 'Lender notice' }));
    const accrual = ok(await checker.get(`/treasury/facilities/${revolver}/accrual?periodId=${w.period['2026-06']}`));
    assert.equal(accrual.interest, '241.6700'); // 40000 * 7.25% * 30 / 360
  });

  it('records holdings through approval, with entered valuations', async () => {
    const h = ok(await maker.post('/treasury/holdings', { entityId: w.entityId, code: 'H1', name: 'Deposit', typeCode: 'TERM_DEPOSIT', cost: '10000', purchaseDate: '2026-06-02', bankAccountId: bank }), 201);
    assert.equal(ok(await checker.get(`/treasury/holdings?entityId=${w.entityId}`)).cost, '0.0000');
    await w.approveAndPost(h.journal_id);
    assert.equal(ok(await checker.get(`/treasury/holdings?entityId=${w.entityId}`)).cost, '10000.0000');
    ok(await maker.post(`/treasury/holdings/${h.id}/valuation`, { marketValue: '10150', valuationDate: '2026-06-30', source: 'Bank statement' }));
    const report = ok(await checker.get(`/treasury/holdings?entityId=${w.entityId}`));
    assert.equal(report.rows[0].unrealised, '150.0000');
    assert.equal(report.rows[0].market_value_source, 'Bank statement');
    assert.equal(await net('1270', '2026-06-30'), '-10000.0000');
  });

  it('keeps other tenants and restricted users out', async () => {
    const s = w.sessions.stranger;
    for (const path of [`/treasury/position?entityId=${w.entityId}`, `/treasury/facilities?entityId=${w.entityId}`, `/treasury/fx-exposure?entityId=${w.entityId}`,
      `/treasury/holdings?entityId=${w.entityId}`, `/analysis/ratios?entityId=${w.entityId}&periodId=${w.period['2026-03']}`, `/treasury/facilities/${loan}`]) {
      assert.equal((await s.get(path)).status, 404, path);
    }
    assert.equal((await s.post(`/treasury/facilities/${loan}/accrual`, { periodId: w.period['2026-07'] })).status, 404);
    const limited = await w.addUser('limited', 'CONTROLLER', { allEntities: false, entityIds: [w.jpyEntityId] });
    assert.equal((await limited.get(`/treasury/position?entityId=${w.entityId}`)).status, 404);
    assert.equal((await limited.get(`/treasury/facilities/${loan}`)).status, 404);
    assert.equal((await w.sessions.auditor.post('/treasury/policy', { entityId: w.entityId, minimumCash: '1' })).status, 403);
    ok(await w.sessions.auditor.get(`/treasury/position?entityId=${w.entityId}`));
  });

  it('lists liquidity risk under risk and compliance', async () => {
    const [row] = await w.db.query(`SELECT route FROM modules WHERE code = 'liquidity-risk'`);
    assert.equal(row.route, '/risk-compliance/liquidity-risk');
  });
});
