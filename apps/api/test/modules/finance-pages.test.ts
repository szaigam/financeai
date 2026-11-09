import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
let budgetId: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

/** Posts a two-line journal against the bank account: revenue as a credit, an expense as a debit. */
async function post(date: string, code: string, amount: string, side: 'debit' | 'credit') {
  const other = side === 'debit' ? 'credit' : 'debit';
  const j = ok(await w.sessions.maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration: `Test ${code}`,
    lines: [{ accountId: w.account[code], currency: 'USD', [side]: amount }, { accountId: w.account['1000'], currency: 'USD', [other]: amount }],
  }), 201);
  ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
  await w.approveAndPost(j.id);
}

const lines = (code: string, amount: string, months: string[]) => months.map((periodStart) => ({ accountId: w.account[code], periodStart, amount }));

before(async () => {
  w = await startWorld({ name: 'finance_pages', calcPort: 18131 });
  // Revenue: Jan 1000, Feb 1200, Mar 1500. Salaries: Jan 400, Feb 450, Mar 600.
  await post('2026-01-15', '4000', '1000', 'credit');
  await post('2026-02-15', '4000', '1200', 'credit');
  await post('2026-03-15', '4000', '1500', 'credit');
  await post('2026-01-20', '6000', '400', 'debit');
  await post('2026-02-20', '6000', '450', 'debit');
  await post('2026-03-20', '6000', '600', 'debit');
  budgetId = ok(await w.sessions.maker.post('/planning/versions', { entityId: w.entityId, kind: 'BUDGET', name: 'FY26 budget', fiscalYear: 2026 }), 201).id;
  const q1 = ['2026-01-01', '2026-02-01', '2026-03-01'];
  ok(await w.sessions.maker.patch(`/planning/versions/${budgetId}/lines`, { lines: [...lines('4000', '1100', q1), ...lines('6000', '500', q1)] }));
  const forecast = ok(await w.sessions.maker.post('/planning/versions', { entityId: w.entityId, kind: 'FORECAST', name: 'Rolling Q2', startMonth: '2026-03-01', months: 6, isRolling: true }), 201).id;
  ok(await w.sessions.maker.patch(`/planning/versions/${forecast}/lines`, { lines: [...lines('4000', '1600', ['2026-04-01', '2026-05-01']), ...lines('6000', '620', ['2026-04-01', '2026-05-01'])] }));
});
after(async () => { await w.close(); });

describe('FP&A', () => {
  it('compares this month with the budget covering it, measure by measure', async () => {
    const d = ok(await w.sessions.cfo.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}&range=MTD`));
    assert.equal(d.budget.name, 'FY26 budget');
    assert.equal(d.forecast.name, 'Rolling Q2');
    assert.deepEqual(d.compared_months, ['2026-03-01']);
    const by = Object.fromEntries(d.comparison.map((c: any) => [c.measure, c]));
    assert.deepEqual([by.revenue.actual, by.revenue.plan, by.revenue.variance, by.revenue.variance_percent, by.revenue.favourable], ['1500.0000', '1100.0000', '400.0000', '36.36', true]);
    assert.deepEqual([by.operating_expenses.variance, by.operating_expenses.favourable], ['100.0000', false], 'spending more than budget is adverse');
    assert.equal(by.net_income.actual, '900.0000');
    assert.equal(by.revenue.label, 'Revenue', 'wording from the summary lines');
  });

  it('covers the year to date, shows months ahead from the forecast, and names the largest differences', async () => {
    const d = ok(await w.sessions.cfo.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}&range=YTD`));
    assert.deepEqual(d.compared_months, ['2026-01-01', '2026-02-01', '2026-03-01']);
    assert.equal(d.comparison.find((c: any) => c.measure === 'revenue').variance, '400.0000', '3700 actual against 3300 budget');
    const april = d.months.find((m: any) => m.month === '2026-04-01');
    assert.equal(april.is_future, true);
    assert.equal(april.ACTUAL, null, 'no actuals for a month not yet reached');
    assert.equal(april.FORECAST.revenue, '1600.0000');
    const january = d.months.find((m: any) => m.month === '2026-01-01');
    assert.equal(january.FORECAST, null, 'the forecast is shown from the current month on');
    const december = d.months.find((m: any) => m.month === '2025-12-01');
    assert.equal(december.ACTUAL.revenue, '0.0000', 'a past month without postings had no activity');
    assert.deepEqual(d.drivers.map((x: any) => [x.code, x.variance, x.favourable]), [['4000', '400.0000', true], ['6000', '-50.0000', true]]);
  });

  it('opens in the view for the role, and remembers a chosen or custom view', async () => {
    const cfo = ok(await w.sessions.cfo.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    assert.equal(cfo.view.code, 'CFO');
    assert.deepEqual(cfo.views.map((v: any) => v.code), ['CFO', 'CA', 'FINANCE', 'CUSTOM']);
    const auditor = ok(await w.sessions.auditor.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    assert.equal(auditor.view.code, 'CA');

    ok(await w.sessions.cfo.put('/planning/fpa/view', { viewCode: 'CUSTOM', measures: ['revenue', 'net_income'], sections: ['trend', 'drivers'] }));
    const custom = ok(await w.sessions.cfo.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    assert.deepEqual([custom.view.code, custom.view.measures, custom.view.sections], ['CUSTOM', ['revenue', 'net_income'], ['trend', 'drivers']]);
    ok(await w.sessions.cfo.put('/planning/fpa/view', { viewCode: 'FINANCE' }));
    assert.equal(ok(await w.sessions.cfo.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}`)).view.code, 'FINANCE');
    ok(await w.sessions.cfo.put('/planning/fpa/view', { viewCode: 'CUSTOM' }));
    assert.deepEqual(ok(await w.sessions.cfo.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}`)).view.measures, ['revenue', 'net_income'], 'the custom choice is kept');
    assert.equal((await w.sessions.cfo.put('/planning/fpa/view', { viewCode: 'CUSTOM', measures: ['bogus'] })).status, 422);
  });

  it('stays inside the organisation and the planning permission', async () => {
    assert.equal((await w.sessions.stranger.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}`)).status, 404);
    assert.equal((await w.sessions.cfo.get(`/planning/fpa?entityId=${w.entityId}&periodId=${w.period['2026-03']}&budgetId=nope`)).status, 404);
  });
});

describe('Finance Overview', () => {
  it('compares the summary lines and ratios with the previous range, worded and directed by the masters', async () => {
    const d = ok(await w.sessions.cfo.get(`/reports/overview?entityId=${w.entityId}&periodId=${w.period['2026-03']}&range=MTD`));
    const by = Object.fromEntries(d.summary.map((s: any) => [s.measure, s]));
    assert.deepEqual(d.summary.map((s: any) => s.measure).slice(0, 5), ['revenue', 'gross_profit', 'operating_expenses', 'ebitda', 'net_income']);
    assert.deepEqual([by.revenue.current, by.revenue.previous, by.revenue.change, by.revenue.change_pct], ['1500.0000', '1200.0000', '300.0000', '25.00']);
    assert.deepEqual([by.operating_expenses.label, by.operating_expenses.rise_is_good], ['Operating expenses', false]);
    assert.equal(by.receivables.rise_is_good, null, 'neither good nor bad in itself');
    const net = d.ratios.find((r: any) => r.key === 'net_margin');
    assert.deepEqual([net.label, net.suffix, net.value, net.previous, net.change], ['Net margin', '%', '60.00', '62.50', '-2.50']);
  });
});

describe('Subscription', () => {
  it('gives the billing details, the days left and the recommended plan', async () => {
    const d = ok(await w.sessions.admin.get('/org/billing'));
    assert.equal(d.billing.organisation, 'Test Co');
    assert.equal(d.billing.contact_name, 'admin');
    assert.equal(typeof d.subscription.days_left, 'number');
    assert.ok(d.plans.every((p: any) => typeof p.is_recommended === 'boolean'));
  });
});
