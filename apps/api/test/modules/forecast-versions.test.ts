import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

// Saved cash forecast versions: inputs frozen at save, maker-checker approval, supersession, actual against forecast with
// the variance attributed by heading, and comparison of two versions. Expected figures are worked out by hand below.

let w: World;
let maker: World['sessions'][string];
let checker: World['sessions'][string];
let bank: string;
let customer: string;
let vendor: string;
let invoice: string;
const v: Record<string, string> = {};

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
const document = async (typeCode: string, partyId: string, account: string, price: string, date: string) => {
  const created = ok(await maker.post('/subledger/documents', {
    entityId: w.entityId, partyId, typeCode, documentDate: date, narration: 'Doc', currency: 'USD', lines: [{ accountId: w.account[account], unitPrice: price }],
  }), 201);
  ok(await maker.post(`/subledger/documents/${created.id}/submit`));
  const doc = ok(await maker.get(`/subledger/documents/${created.id}`));
  await w.approveAndPost(doc.journal_id);
  return created.id as string;
};
const save = (name: string, over: object = {}, session = maker) =>
  session.post('/treasury/forecast/versions', { entityId: w.entityId, name, asOf: '2026-03-01', ...over });

before(async () => {
  w = await startWorld({ name: 'forecast_versions', calcPort: 18202 });
  maker = w.sessions.maker;
  checker = w.sessions.checker;
  bank = ok(await maker.post('/bank-accounts', { entityId: w.entityId, accountId: w.account['1000'], name: 'Main', currency: 'USD', openingBalance: '0' }), 201).id;
  customer = ok(await maker.post('/subledger/ar/parties', { code: 'C1', name: 'Customer', currency: 'USD', paymentTermsDays: 30 }), 201).id;
  vendor = ok(await maker.post('/subledger/ap/parties', { code: 'V1', name: 'Vendor', currency: 'USD', paymentTermsDays: 30 }), 201).id;
  // Cash 100,000. Invoice 30,000 due 2026-03-03; bill 10,000 due 2026-03-04: both in forecast week 1 (1 to 7 March).
  await journal('2026-01-02', [['1000', '100000', '0'], ['3000', '0', '100000']]);
  invoice = await document('SALES_INVOICE', customer, '4000', '30000', '2026-02-01');
  await document('PURCHASE_BILL', vendor, '5000', '10000', '2026-02-02');
});
after(async () => { await w?.close(); });

describe('saving and approving forecast versions', () => {
  it('saves the forecast with its inputs, weekly and monthly from one engine run', async () => {
    assert.equal((await save('Base', {}, w.sessions.auditor)).status, 403);
    v.base = ok(await save('Base'), 201).id;
    assert.equal((await save('Base')).status, 409);
    const d = ok(await checker.get(`/treasury/forecast/versions/${v.base}`));
    assert.equal(d.status, 'DRAFT');
    assert.equal(d.forecast.opening_cash, '100000.0000');
    const w1 = d.forecast.weeks[0];
    assert.deepEqual([w1.start, w1.end, w1.inflows.AR_OPEN, w1.outflows.AP_OPEN, w1.closing], ['2026-03-01', '2026-03-07', '30000.0000', '10000.0000', '120000.0000']);
    assert.equal(d.forecast.closing_cash, '120000.0000');
    assert.equal(d.forecast.months[0].month, '2026-03');
    assert.equal(d.forecast.months[0].net, '20000.0000');
    assert.equal(d.forecast.months.at(-1).closing, d.forecast.closing_cash);
    // Everything in it rests on posted documents.
    assert.equal(d.evidence.contractual_pct, '100.00');
    assert.equal(d.evidence.gross, '40000.0000');
  });

  it('needs a second person to approve, and approving supersedes the previous approved version', async () => {
    assert.equal((await checker.post(`/treasury/forecast/versions/${v.base}/submit`)).status, 403); // not the preparer
    ok(await maker.post(`/treasury/forecast/versions/${v.base}/submit`));
    assert.equal((await maker.post(`/treasury/forecast/versions/${v.base}/approve`)).status, 403); // no treasury.approve
    ok(await checker.post(`/treasury/forecast/versions/${v.base}/approve`, { note: 'Agreed' }));
    assert.equal(ok(await checker.get(`/treasury/forecast/versions/${v.base}`)).status, 'APPROVED');
    assert.equal((await checker.post(`/treasury/forecast/versions/${v.base}/approve`)).status, 409);

    // The controller prepares the next one and cannot approve their own; the CFO does.
    v.second = ok(await save('Second', {}, checker), 201).id;
    ok(await checker.post(`/treasury/forecast/versions/${v.second}/submit`));
    assert.equal((await checker.post(`/treasury/forecast/versions/${v.second}/approve`)).status, 403);
    ok(await w.sessions.cfo.post(`/treasury/forecast/versions/${v.second}/approve`));
    const list = ok(await checker.get(`/treasury/forecast/versions?entityId=${w.entityId}`));
    const status = Object.fromEntries(list.map((x: any) => [x.name, x.status]));
    assert.deepEqual(status, { Base: 'SUPERSEDED', Second: 'APPROVED' });
  });

  it('can be withdrawn by its preparer, and a rejection needs a reason and is final', async () => {
    ok(await maker.post('/treasury/scenarios', { code: 'NOAR', name: 'No collections', description: 'Customers pay nothing', arHaircutPct: '100' }), 201);
    v.stress = ok(await save('Stress', { scenarioCode: 'NOAR' }), 201).id;
    const s = ok(await checker.get(`/treasury/forecast/versions/${v.stress}`));
    assert.equal(s.scenario_code, 'NOAR');
    assert.equal(s.forecast.weeks[0].inflows.AR_OPEN ?? '0.0000', '0.0000');
    assert.equal(s.forecast.closing_cash, '90000.0000'); // 100,000 - 10,000 with nothing collected
    ok(await maker.post(`/treasury/forecast/versions/${v.stress}/submit`));
    ok(await maker.post(`/treasury/forecast/versions/${v.stress}/withdraw`));
    ok(await maker.post(`/treasury/forecast/versions/${v.stress}/submit`));
    assert.equal((await checker.post(`/treasury/forecast/versions/${v.stress}/reject`, {})).status, 400);
    ok(await checker.post(`/treasury/forecast/versions/${v.stress}/reject`, { note: 'Too severe for the base plan' }));
    assert.equal((await maker.post(`/treasury/forecast/versions/${v.stress}/submit`)).status, 409);
    // Saved figures cannot be edited behind the screen either.
    await assert.rejects(w.db.run(`UPDATE cash_forecast_versions SET closing_cash = 1 WHERE id = ?`, [v.base]), /cannot change|final/);
    await assert.rejects(w.db.run(`DELETE FROM cash_forecast_versions WHERE id = ?`, [v.base]), /cannot be deleted/);
  });

  it('keeps other companies out', async () => {
    assert.equal((await w.sessions.stranger.get(`/treasury/forecast/versions/${v.base}`)).status, 404);
  });
});

describe('actual against forecast', () => {
  it('attributes each week’s variance by heading and scores accuracy', async () => {
    // Week 1 actual: the customer pays 25,000 of 30,000 on 3 March; an unforecast 2,000 rent is paid on 5 March; the bill is not paid.
    const payment = ok(await maker.post('/subledger/payments', {
      entityId: w.entityId, ledger: 'AR', partyId: customer, bankAccountId: bank, paymentDate: '2026-03-03', currency: 'USD', amount: '25000',
      allocations: [{ documentId: invoice, amount: '25000' }],
    }), 201);
    const submitted = ok(await maker.post(`/subledger/payments/${payment.id}/submit`));
    await w.approveAndPost(submitted.journal_id);
    await journal('2026-03-05', [['6000', '2000', '0'], ['1000', '0', '2000']]);

    const a = ok(await checker.get(`/treasury/forecast/versions/${v.base}/actuals`));
    assert.equal(a.weeks_compared, 13);
    const w1 = a.weeks[0];
    // Forecast net +20,000 (30,000 in, 10,000 out); actual +23,000 (25,000 in, 2,000 out): 3,000 more cash than forecast.
    assert.deepEqual([w1.forecast_net, w1.actual_net, w1.variance], ['20000.0000', '23000.0000', '3000.0000']);
    assert.deepEqual([w1.forecast_closing, w1.actual_closing, w1.closing_variance], ['120000.0000', '123000.0000', '3000.0000']);
    const drivers = Object.fromEntries(w1.drivers.map((d: any) => [d.category, d.variance]));
    assert.deepEqual(drivers, { AP_OPEN: '10000.0000', AR_OPEN: '-5000.0000', OTHER: '-2000.0000' });
    assert.equal(w1.drivers[0].category, 'AP_OPEN'); // largest first
    assert.match(w1.explanation, /Other cash movements below forecast by 2000\.0000 \(not forecast\)/);
    // Weeks 2 to 13: nothing forecast, nothing moved. Error 3,000 over actual movement 23,000: WAPE 13.04%.
    assert.ok(a.weeks.slice(1).every((x: any) => x.variance === '0.0000'));
    assert.equal(a.wape_pct, '13.04');
    assert.equal(a.accuracy_pct, '86.96');
    assert.equal(a.bias, '3000.0000');
  });

  it('compares two versions week by week, by heading', async () => {
    // Saved after the receipt: 5,000 of the invoice is still open, so week 1 expects 25,000 less from customers.
    v.after = ok(await save('After receipt'), 201).id;
    const c = ok(await checker.get(`/treasury/forecast/compare?base=${v.base}&other=${v.after}`));
    assert.equal(c.overlapping_weeks, 13);
    assert.equal(c.weeks[0].net_change, '-25000.0000');
    assert.deepEqual(c.weeks[0].by_category, { AR_OPEN: '-25000.0000' });
    assert.equal(c.base.name, 'Base');
    assert.equal((await checker.get(`/treasury/forecast/compare?base=${v.base}`)).status, 400);
  });
});
