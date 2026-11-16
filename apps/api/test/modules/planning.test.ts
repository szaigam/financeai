import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
let maker: World['sessions'][string];
let checker: World['sessions'][string];
let cfo: World['sessions'][string];
let auditor: World['sessions'][string];
let stranger: World['sessions'][string];

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

/** Posts a two-line journal: revenue credit against bank, or expense debit against bank. */
async function post(date: string, code: string, amount: string, side: 'debit' | 'credit', extra: object = {}, status: 'POSTED' | 'PENDING' = 'POSTED') {
  const other = side === 'debit' ? 'credit' : 'debit';
  const journal = ok(await maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration: `Test ${code}`,
    lines: [
      { accountId: w.account[code], currency: 'USD', [side]: amount, ...extra },
      { accountId: w.account['1000'], currency: 'USD', [other]: amount },
    ],
  }), 201);
  ok(await maker.post(`/journals/${journal.id}/submit`));
  if (status === 'POSTED') await w.approveAndPost(journal.id);
  return journal.id as string;
}

const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`);
const budget = async (name: string, by = maker) => ok(await by.post('/planning/versions', { entityId: w.entityId, kind: 'BUDGET', name, fiscalYear: 2026 }), 201).id as string;
const lines = (code: string, amount: string, periods = months) => periods.map((periodStart) => ({ accountId: w.account[code], periodStart, amount }));

before(async () => {
  w = await startWorld({ name: 'planning', calcPort: 18103 });
  ({ maker, checker, cfo, auditor, stranger } = w.sessions);
  // Revenue history: Jan 1000, Feb 1100, Mar 1200. Rent: Jan 400. Salaries Feb 300.
  await post('2026-01-15', '4000', '1000', 'credit');
  await post('2026-02-15', '4000', '1100', 'credit');
  await post('2026-03-15', '4000', '1200', 'credit');
  await post('2026-01-20', '6100', '400', 'debit');
  await post('2026-02-20', '6000', '300', 'debit');
});
after(async () => { await w?.close(); });

describe('planning', () => {
  let main: string;

  it('exposes options as data and opens the sidebar routes', async () => {
    const reference = ok(await maker.get('/planning/reference'));
    assert.deepEqual(reference.statuses.map((s: any) => s.code), ['DRAFT', 'SUBMITTED', 'APPROVED', 'LOCKED']);
    assert.deepEqual(reference.scenarioTypes.map((s: any) => s.code), ['BASE', 'BEST', 'WORST', 'MANAGEMENT', 'CUSTOM']);
    assert.equal(reference.methods.find((m: any) => m.code === 'LINEAR_TREND').supports_interval, 1);
    assert.equal(reference.methods.find((m: any) => m.code === 'MOVING_AVERAGE').supports_interval, 0);
    const context = ok(await maker.get('/context'));
    const routes = context.modules.map((m: any) => m.route);
    // FP&A addresses since migration 086; the older /finance/... addresses stay served by aliases.
    for (const route of ['/fpa/planning', '/fpa/budgets', '/fpa/forecasts', '/fpa/scenarios', '/fpa']) assert.ok(routes.includes(route), route);
  });

  it('creates a budget for the fiscal year of the entity, which starts in April for Test KK', async () => {
    main = await budget('FY26 v1');
    const version = ok(await maker.get(`/planning/versions/${main}`));
    assert.equal(version.start_month, '2026-01-01');
    assert.equal(version.months, 12);
    assert.equal(version.status, 'DRAFT');
    const kk = ok(await maker.post('/planning/versions', { entityId: w.jpyEntityId, kind: 'BUDGET', name: 'KK', fiscalYear: 2026 }), 201);
    const row = ok(await maker.get(`/planning/versions/${kk.id}`));
    assert.equal(row.start_month, '2026-04-01');
    assert.equal(row.periods[11], '2027-03-01');
  });

  it('refuses a fiscal year without periods and a duplicate name', async () => {
    ok(await maker.post('/planning/versions', { entityId: w.entityId, kind: 'BUDGET', name: 'FY30', fiscalYear: 2030 }), 422);
    ok(await maker.post('/planning/versions', { entityId: w.entityId, kind: 'BUDGET', name: 'FY26 v1', fiscalYear: 2026 }), 409);
  });

  it('saves a grid and totals it by month, quarter and year', async () => {
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [...lines('4000', '1000.50'), ...lines('6100', '500')] }));
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [{ accountId: w.account['4000'], periodStart: '2026-01-01', amount: '2000' }] }));
    const monthly = ok(await maker.get(`/planning/versions/${main}/grid?view=REVENUE&dimensionId=none`));
    assert.equal(monthly.editable, true);
    const row = monthly.rows.find((r: any) => r.code === '4000');
    assert.equal(row.cells[0], '2000.0000');
    // 2000 + 11 × 1000.50 = 13005.50
    assert.equal(row.total, '13005.5000');
    const quarterly = ok(await maker.get(`/planning/versions/${main}/grid?view=REVENUE&bucket=QUARTER`));
    assert.deepEqual(quarterly.buckets, ['FY2026 Q1', 'FY2026 Q2', 'FY2026 Q3', 'FY2026 Q4']);
    assert.equal(quarterly.rows.find((r: any) => r.code === '4000').cells[0], '4001.0000');
    assert.equal(quarterly.editable, false);
    const annual = ok(await maker.get(`/planning/versions/${main}/grid?bucket=YEAR`));
    assert.deepEqual(annual.buckets, ['FY2026']);
    assert.equal(annual.total, '19005.5000');
  });

  it('deletes a cell with null and refuses lines outside the version', async () => {
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [{ accountId: w.account['6100'], periodStart: '2026-12-01', amount: null }] }));
    const [row] = await w.db.query('SELECT COUNT(*) AS total FROM plan_lines WHERE version_id = ? AND account_id = ?', [main, w.account['6100']]);
    assert.equal(Number(row.total), 11);
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [{ accountId: w.account['4000'], periodStart: '2027-01-01', amount: '1' }] }), 422);
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [{ accountId: 'nope', periodStart: '2026-01-01', amount: '1' }] }), 422);
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [{ accountId: w.account['4000'], periodStart: '2026-01-15', amount: '1' }] }), 400);
  });

  it('classifies views from the chart: capex by tag, workforce by tagged accounts', async () => {
    const view = async (code: string) => ok(await maker.get(`/planning/versions/${main}/grid?view=${code}`)).rows.map((r: any) => r.code);
    const capex = await view('CAPEX');
    assert.ok(capex.includes('1500') && !capex.includes('1590') && !capex.includes('6100'));
    assert.deepEqual(await view('CASH'), ['1000']);
    const workforce = await view('WORKFORCE');
    assert.ok(workforce.includes('6000') && !workforce.includes('6100'));
    assert.ok((await view('OPEX')).includes('6100'));
    assert.ok(!(await view('REVENUE')).includes('6100'));
    ok(await checker.post('/planning/views/WORKFORCE/accounts', { accountId: w.account['6100'], tagged: true }));
    assert.ok((await view('WORKFORCE')).includes('6100'));
    ok(await checker.post('/planning/views/WORKFORCE/accounts', { accountId: w.account['6100'], tagged: false }));
    assert.ok(!(await view('WORKFORCE')).includes('6100'));
    ok(await checker.post('/planning/views/CAPEX/accounts', { accountId: w.account['6100'], tagged: true }), 422);
    ok(await maker.post('/planning/views/WORKFORCE/accounts', { accountId: w.account['6100'], tagged: true }), 403);
    ok(await maker.get(`/planning/versions/${main}/grid?view=NOPE`), 422);
  });

  it('takes budgets by dimension and keeps untagged lines apart', async () => {
    const dimension = ok(await checker.post('/dimensions', { typeCode: 'DEPARTMENT', code: 'SALES', name: 'Sales' }), 201);
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [{ accountId: w.account['6200'], periodStart: '2026-01-01', dimensionId: dimension.id, amount: '700' }] }));
    await post('2026-01-25', '6200', '650', 'debit', { dimensionIds: [dimension.id] });
    const tagged = ok(await maker.get(`/planning/versions/${main}/grid?dimensionId=${dimension.id}`));
    assert.equal(tagged.total, '700.0000');
    assert.equal(tagged.rows.length, 1);
    const untagged = ok(await maker.get(`/planning/versions/${main}/grid?dimensionId=none`));
    assert.ok(!untagged.rows.some((r: any) => r.code === '6200'));
    const variance = ok(await maker.get(`/planning/versions/${main}/variance?through=2026-01&dimensionId=${dimension.id}`));
    const row = variance.rows.find((r: any) => r.code === '6200');
    assert.equal(row.plan, '700.0000');
    assert.equal(row.actual, '650.0000');
    assert.equal(row.direction, 'FAVOURABLE');
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [{ accountId: w.account['6200'], periodStart: '2026-01-01', dimensionId: dimension.id, amount: null }] }));
    ok(await maker.get(`/planning/versions/${main}/grid?dimensionId=${crypto.randomUUID()}`), 422);
  });

  it('reads variance from posted journals, with direction from classification', async () => {
    const pending = await post('2026-02-25', '4000', '99999', 'credit', {}, 'PENDING');
    const result = ok(await maker.get(`/planning/versions/${main}/variance?through=2026-03`));
    assert.equal(result.actual_label, 'Actuals (posted journals)');
    assert.equal(result.plan_label, 'Budget');
    assert.deepEqual(result.buckets, ['2026-01', '2026-02', '2026-03']);
    const revenue = result.rows.find((r: any) => r.code === '4000');
    // Plan 2000 + 1000.50 + 1000.50 = 4001; posted 1000 + 1100 + 1200 = 3300; the pending journal is excluded.
    assert.equal(revenue.plan, '4001.0000');
    assert.equal(revenue.actual, '3300.0000');
    assert.equal(revenue.variance, '-701.0000');
    assert.equal(revenue.direction, 'ADVERSE');
    const rent = result.rows.find((r: any) => r.code === '6100');
    // Plan 1500; actual 400; under plan is favourable for an expense.
    assert.equal(rent.variance, '-1100.0000');
    assert.equal(rent.direction, 'FAVOURABLE');
    const salaries = result.rows.find((r: any) => r.code === '6000');
    assert.equal(salaries.plan, '0.0000');
    assert.equal(salaries.actual, '300.0000');
    assert.equal(salaries.direction, 'ADVERSE');
    assert.equal(salaries.variance_percent, null);
    ok(await checker.post(`/journals/${pending}/reject`, { reason: 'test' }));
  });

  it('compares only months through the cut-off, and nets out a reversal', async () => {
    const early = ok(await maker.get(`/planning/versions/${main}/variance?through=2026-01&view=REVENUE`));
    assert.equal(early.rows.find((r: any) => r.code === '4000').plan, '2000.0000');
    const before2026 = ok(await maker.get(`/planning/versions/${main}/variance?through=2025-12`));
    assert.deepEqual(before2026.rows, []);
    const id = await post('2026-01-28', '4000', '50', 'credit');
    ok(await checker.post(`/journals/${id}/reverse`, { reason: 'test', journalDate: '2026-01-29' }));
    const reversed = ok(await maker.get(`/planning/versions/${main}/variance?through=2026-01&view=REVENUE`));
    assert.equal(reversed.rows.find((r: any) => r.code === '4000').actual, '1000.0000');
  });

  it('keeps assumptions labelled and traces every driver figure to its formula', async () => {
    const id = await budget('Driven');
    ok(await maker.post(`/planning/versions/${id}/assumptions`, { code: 'units', name: 'Units', value: '10', unit: 'units', basis: 'Sales plan', byPeriod: { '2026-02-01': '12' } }), 201);
    ok(await maker.post(`/planning/versions/${id}/assumptions`, { code: 'PRICE', name: 'Price', value: '99.5' }), 201);
    ok(await maker.post(`/planning/versions/${id}/assumptions`, { code: 'PRICE', name: 'Price', value: '1' }), 409);
    ok(await maker.post(`/planning/versions/${id}/assumptions`, { code: 'OUTSIDE', name: 'X', value: '1', byPeriod: { '2027-02-01': '1' } }), 422);
    ok(await maker.post(`/planning/versions/${id}/drivers`, { name: 'Bad', accountId: w.account['4000'], formula: 'UNITS *' }), 422);
    ok(await maker.post(`/planning/versions/${id}/drivers`, { name: 'Unknown', accountId: w.account['4000'], formula: 'UNITS * MARGIN' }), 422);
    ok(await maker.post(`/planning/versions/${id}/drivers`, { name: 'Sales', accountId: w.account['4000'], formula: 'UNITS * PRICE' }), 201);
    ok(await maker.post(`/planning/versions/${id}/drivers`, { name: 'Again', accountId: w.account['4000'], formula: 'UNITS' }), 409);
    assert.deepEqual(ok(await maker.post(`/planning/versions/${id}/drivers/apply`)), { lines: 12 });
    const grid = ok(await maker.get(`/planning/versions/${id}/grid?view=REVENUE&dimensionId=none`));
    const row = grid.rows.find((r: any) => r.code === '4000');
    assert.equal(row.cells[0], '995.0000');
    assert.equal(row.cells[1], '1194.0000');
    const detail = grid.detail[`${w.account['4000']}|2026-02-01`];
    assert.equal(detail.source, 'DRIVER');
    assert.equal(detail.is_assumption, true);
    assert.equal(detail.trace, 'Sales: UNITS * PRICE = 12 * 99.5 = 1194.00');
    ok(await maker.patch(`/planning/versions/${id}/lines`, { lines: [{ accountId: w.account['4000'], periodStart: '2026-01-01', amount: '1' }] }));
    const edited = ok(await maker.get(`/planning/versions/${id}/grid?view=REVENUE&dimensionId=none`));
    assert.equal(edited.detail[`${w.account['4000']}|2026-01-01`].source, 'MANUAL');
    assert.equal(edited.detail[`${w.account['4000']}|2026-01-01`].trace, null);
    const copy = ok(await maker.post(`/planning/versions/${id}/copy`, { name: 'Driven copy' }), 201);
    const copied = ok(await maker.get(`/planning/versions/${copy.id}`));
    assert.equal(copied.based_on_id, id);
    assert.equal(copied.version_no, 3); // FY26 v1 is 1, Driven 2, this copy 3, numbered per entity, kind and year
    assert.equal(copied.assumptions.find((a: any) => a.code === 'UNITS').by_period['2026-02-01'], '12.00000000');
    assert.equal(copied.drivers.length, 1);
    ok(await maker.post(`/planning/versions/${id}/assumptions`, { code: 'ZERO', name: 'Zero', value: '0' }), 201);
    ok(await maker.post(`/planning/versions/${id}/drivers`, { name: 'Div', accountId: w.account['6100'], formula: 'PRICE / ZERO' }), 201);
    ok(await maker.post(`/planning/versions/${id}/drivers/apply`), 422);
  });

  it('needs a second person to approve, and then the figures cannot change', async () => {
    const empty = await budget('Empty');
    ok(await maker.post(`/planning/versions/${empty}/submit`), 422);
    ok(await maker.post(`/planning/versions/${main}/approve`), 403);
    ok(await checker.post(`/planning/versions/${main}/approve`), 409);
    ok(await maker.post(`/planning/versions/${main}/submit`));
    ok(await maker.patch(`/planning/versions/${main}/lines`, { lines: [{ accountId: w.account['4000'], periodStart: '2026-01-01', amount: '1' }] }), 409);
    const rejected = ok(await checker.post(`/planning/versions/${main}/reject`, { reason: 'Revenue looks high' }));
    assert.equal(rejected.status, 'DRAFT');
    assert.equal(rejected.rejection_reason, 'Revenue looks high');
    ok(await checker.post(`/planning/versions/${main}/lock`), 409);

    const own = await budget('Own', checker);
    ok(await checker.patch(`/planning/versions/${own}/lines`, { lines: lines('4000', '1', ['2026-01-01']) }));
    ok(await checker.post(`/planning/versions/${own}/submit`));
    const refused = await checker.post(`/planning/versions/${own}/approve`);
    assert.equal(refused.status, 403);
    assert.match(refused.body.message, /second person/);
    ok(await cfo.post(`/planning/versions/${own}/approve`));

    ok(await maker.post(`/planning/versions/${main}/submit`));
    const approved = ok(await checker.post(`/planning/versions/${main}/approve`));
    assert.equal(approved.status, 'APPROVED');
    assert.equal(approved.approved_by_name, 'checker');
    ok(await maker.delete(`/planning/versions/${main}`), 409);
    const locked = ok(await checker.post(`/planning/versions/${main}/lock`));
    assert.equal(locked.status, 'LOCKED');
    assert.equal(locked.locked_by_name, 'checker');
  });

  it('enforces the same controls in the database', async () => {
    await assert.rejects(w.db.run('UPDATE plan_lines SET amount = 1 WHERE version_id = ?', [main]), /locked once submitted/);
    await assert.rejects(w.db.run('DELETE FROM plan_lines WHERE version_id = ?', [main]), /locked once submitted/);
    await assert.rejects(w.db.run(`UPDATE plan_versions SET status = 'DRAFT' WHERE id = ?`, [main]), /locked plan versions/);
    await assert.rejects(w.db.run('DELETE FROM plan_versions WHERE id = ?', [main]), /only draft/);
    const [row] = await w.db.query(`SELECT id FROM plan_versions WHERE name = 'Own'`);
    await assert.rejects(w.db.run(`UPDATE plan_versions SET status = 'DRAFT' WHERE id = ?`, [row.id]), /only be locked/);
    const draft = await budget('Self approve');
    const [creator] = await w.db.query('SELECT created_by FROM plan_versions WHERE id = ?', [draft]);
    await assert.rejects(w.db.run(`UPDATE plan_versions SET approved_by = ? WHERE id = ?`, [creator.created_by, draft]), /chk_plan_second_person|CONSTRAINT/i);
  });

  it('copies an approved version into a new draft, the way to change it', async () => {
    const copy = ok(await maker.post(`/planning/versions/${main}/copy`, { name: 'FY26 v2' }), 201);
    const version = ok(await maker.get(`/planning/versions/${copy.id}`));
    assert.equal(version.status, 'DRAFT');
    assert.equal(version.based_on_id, main);
    ok(await maker.patch(`/planning/versions/${copy.id}/lines`, { lines: lines('4000', '5', ['2026-01-01']) }));
    const original = ok(await maker.get(`/planning/versions/${main}/grid?view=REVENUE`));
    assert.equal(original.rows.find((r: any) => r.code === '4000').cells[0], '2000.0000');
    ok(await maker.delete(`/planning/versions/${copy.id}`));
  });

  describe('forecasts', () => {
    let forecast: string;

    it('previews each method from posted history with its method shown, and a range only where supported', async () => {
      const body = { entityId: w.entityId, accountId: w.account['4000'], startMonth: '2026-04-01', horizon: 2 };
      const average = ok(await maker.post('/planning/statistical/preview', { ...body, method: 'MOVING_AVERAGE', window: 2, confidence: 95 }));
      assert.equal(average.ok, true);
      assert.equal(average.method.label, 'Moving average');
      assert.equal(average.method.confidence, null);
      assert.equal(average.forecast_label, 'Forecast (not actuals)');
      assert.deepEqual(average.history.map((h: any) => h.amount), ['1000.0000', '1100.0000', '1200.0000']);
      assert.equal(average.forecast[0].amount, '1150.0000');
      assert.equal(average.forecast[0].lower, null);
      const trend = ok(await maker.post('/planning/statistical/preview', { ...body, method: 'LINEAR_TREND', confidence: 95 }));
      assert.equal(trend.method.confidence, 95);
      assert.deepEqual(trend.forecast.map((f: any) => f.amount), ['1300.0000', '1400.0000']);
      assert.equal(trend.forecast[0].lower, '1300.0000'); // an exact line has no residual, so no width
      const seasonal = ok(await maker.post('/planning/statistical/preview', { ...body, method: 'SEASONAL_NAIVE' }));
      assert.equal(seasonal.ok, false);
      assert.match(seasonal.error, /Needs 12 months/);
      assert.deepEqual(seasonal.forecast, []);
      ok(await maker.post('/planning/statistical/preview', { ...body, method: 'MAGIC' }), 422);
      ok(await maker.post('/planning/statistical/preview', { ...body, method: 'LINEAR_TREND', confidence: 42 }), 422);
    });

    it('fills a forecast version, labels lines and skips accounts without history', async () => {
      forecast = ok(await maker.post('/planning/versions', { entityId: w.entityId, kind: 'FORECAST', name: 'Rolling Apr', startMonth: '2026-04-01', months: 3, isRolling: true }), 201).id;
      const result = ok(await maker.post(`/planning/versions/${forecast}/statistical`, { method: 'LINEAR_TREND', view: 'REVENUE', confidence: 80 }));
      assert.equal(result.written, 3);
      assert.equal(result.method.label, 'Linear trend');
      assert.ok(result.skipped.some((s: any) => s.code === '4100' && /Needs 3 months/.test(s.reason)));
      const grid = ok(await maker.get(`/planning/versions/${forecast}/grid?view=REVENUE&dimensionId=none`));
      const row = grid.rows.find((r: any) => r.code === '4000');
      assert.deepEqual(row.cells, ['1300.0000', '1400.0000', '1500.0000']);
      assert.equal(grid.version.plan_label, 'Forecast (not actuals)');
      const detail = grid.detail[`${w.account['4000']}|2026-04-01`];
      assert.equal(detail.source, 'STATISTICAL');
      assert.equal(detail.is_assumption, true);
      assert.match(detail.trace, /Linear trend/);
      const version = ok(await maker.get(`/planning/versions/${forecast}`));
      assert.equal(version.runs[0].method_label, 'Linear trend');
      assert.equal(version.runs[0].history_to, '2026-03-01');
    });

    it('refuses to run statistics on a budget and leaves the ledger untouched', async () => {
      const id = await budget('No stats');
      ok(await maker.post(`/planning/versions/${id}/statistical`, { method: 'LINEAR_TREND', view: 'REVENUE' }), 422);
      const [before] = await w.db.query('SELECT COUNT(*) AS total FROM journals');
      ok(await maker.post(`/planning/versions/${forecast}/statistical`, { method: 'MOVING_AVERAGE', view: 'REVENUE', window: 2 }));
      ok(await maker.post(`/planning/versions/${forecast}/drivers/apply`));
      const [afterwards] = await w.db.query('SELECT COUNT(*) AS total FROM journals');
      assert.equal(afterwards.total, before.total);
      const grid = ok(await maker.get(`/planning/versions/${forecast}/grid?view=REVENUE&dimensionId=none`));
      assert.deepEqual(grid.rows.find((r: any) => r.code === '4000').cells, ['1150.0000', '1150.0000', '1150.0000']);
      assert.equal(grid.detail[`${w.account['4000']}|2026-04-01`].lower, null);
    });

    it('rolls forward, keeping the overlap and filling only the new month', async () => {
      ok(await maker.patch(`/planning/versions/${forecast}/lines`, { lines: [{ accountId: w.account['4000'], periodStart: '2026-05-01', amount: '7777' }] }));
      const rolled = ok(await maker.post(`/planning/versions/${forecast}/roll`, { name: 'Rolling May', method: 'LINEAR_TREND' }), 201);
      const version = ok(await maker.get(`/planning/versions/${rolled.id}`));
      assert.equal(version.start_month, '2026-05-01');
      assert.equal(version.months, 3);
      assert.equal(version.is_rolling, 1);
      const grid = ok(await maker.get(`/planning/versions/${rolled.id}/grid?view=REVENUE&dimensionId=none`));
      // May and June carry over; July is new. History still ends in April, which adds a zero month: 1000, 1100, 1200, 0.
      const row = grid.rows.find((r: any) => r.code === '4000');
      assert.equal(row.cells[0], '7777.0000');
      assert.equal(row.cells[1], '1150.0000');
      assert.notEqual(row.cells[2], '0.0000');
      assert.equal(rolled.statistical.written, 1);
      ok(await maker.post(`/planning/versions/${main}/roll`, { name: 'Bad roll' }), 422);
    });

    it('compares forecast with actual and scores accuracy, labelled as forecast', async () => {
      const past = ok(await maker.post('/planning/versions', { entityId: w.entityId, kind: 'FORECAST', name: 'Back test', startMonth: '2026-01-01', months: 3 }), 201).id;
      ok(await maker.patch(`/planning/versions/${past}/lines`, { lines: [
        { accountId: w.account['4000'], periodStart: '2026-01-01', amount: '1100' },
        { accountId: w.account['4000'], periodStart: '2026-02-01', amount: '1100' },
        { accountId: w.account['4000'], periodStart: '2026-03-01', amount: '900' },
      ] }));
      const variance = ok(await maker.get(`/planning/versions/${past}/variance?through=2026-03&view=REVENUE`));
      assert.equal(variance.plan_label, 'Forecast (not actuals)');
      assert.equal(variance.rows.find((r: any) => r.code === '4000').variance, '200.0000');
      const accuracy = ok(await maker.get(`/planning/versions/${past}/accuracy?through=2026-03`));
      // Errors 100, 0, 300 = 400 over actuals 3300: WAPE 12.12. MAPE (10 + 0 + 25) ÷ 3 = 11.67. Bias 3100 − 3300 = −200.
      assert.equal(accuracy.overall.wape_percent, '12.12');
      assert.equal(accuracy.overall.mape_percent, '11.67');
      assert.equal(accuracy.overall.accuracy_percent, '87.88');
      assert.equal(accuracy.overall.bias, '-200.0000');
      assert.equal(accuracy.rows[0].code, '4000');
    });
  });

  describe('scenarios', () => {
    let driven: string;
    let best: string;
    let worst: string;

    before(async () => {
      driven = await budget('Scenario base');
      ok(await maker.post(`/planning/versions/${driven}/assumptions`, { code: 'UNITS', name: 'Units', value: '100' }), 201);
      ok(await maker.post(`/planning/versions/${driven}/drivers`, { name: 'Sales', accountId: w.account['4000'], formula: 'UNITS * 10' }), 201);
      ok(await maker.post(`/planning/versions/${driven}/drivers/apply`));
      ok(await maker.patch(`/planning/versions/${driven}/lines`, { lines: lines('6100', '100') }));
    });

    it('compares scenarios, from assumption overrides and percentage adjustments, with the base', async () => {
      best = ok(await maker.post('/planning/scenarios', {
        entityId: w.entityId, baseVersionId: driven, typeCode: 'BEST', name: 'Best',
        adjustments: [{ viewCode: 'OPEX', percent: '-10', note: 'Cut' }], assumptions: [{ code: 'units', value: '120' }],
      }), 201).id;
      worst = ok(await maker.post('/planning/scenarios', {
        entityId: w.entityId, baseVersionId: driven, typeCode: 'WORST', name: 'Worst',
        adjustments: [{ accountId: w.account['4000'], percent: '-20' }],
      }), 201).id;
      const compared = ok(await maker.get(`/planning/scenarios/compare?ids=${best},${worst}`));
      assert.match(compared.label, /assumptions, not actuals/);
      // Base: revenue 12 × 1000 = 12000, rent 12 × 100 = 1200, net 10800.
      assert.equal(compared.base.net_result, '10800.0000');
      const [b, x] = compared.scenarios;
      assert.equal(b.type_label, 'Best case');
      // Best: 12 × 1200 = 14400; rent 1080; net 13320.
      assert.equal(b.groups.find((g: any) => g.group === 'Revenue').amount, '14400.0000');
      assert.equal(b.groups.find((g: any) => g.group === 'Operating expenses').amount, '1080.0000');
      assert.equal(b.net_result, '13320.0000');
      assert.equal(b.net_change, '2520.0000');
      assert.equal(b.net_change_percent, '23.33');
      // Worst: 9600 − 1200 = 8400.
      assert.equal(x.net_result, '8400.0000');
    });

    it('validates scenario references and refuses to compare different bases', async () => {
      const base = { entityId: w.entityId, baseVersionId: driven, typeCode: 'CUSTOM', name: 'X' };
      ok(await maker.post('/planning/scenarios', { ...base, typeCode: 'NOPE' }), 422);
      ok(await maker.post('/planning/scenarios', { ...base, assumptions: [{ code: 'MISSING', value: '1' }] }), 422);
      ok(await maker.post('/planning/scenarios', { ...base, adjustments: [{ percent: '1' }] }), 400);
      ok(await maker.post('/planning/scenarios', { ...base, adjustments: [{ viewCode: 'NOPE', percent: '1' }] }), 422);
      ok(await maker.post('/planning/scenarios', { ...base, name: 'Best' }), 409);
      const [kk] = await w.db.query(`SELECT id FROM plan_versions WHERE entity_id = ? LIMIT 1`, [w.jpyEntityId]);
      ok(await maker.post('/planning/scenarios', { ...base, baseVersionId: kk.id }), 422);
      const other = ok(await maker.post('/planning/scenarios', { ...base, baseVersionId: main, name: 'Other base' }), 201);
      ok(await maker.get(`/planning/scenarios/compare?ids=${best},${other.id}`), 422);
      ok(await maker.delete(`/planning/scenarios/${other.id}`));
    });

    it('updates a scenario, lists it, and protects the base version', async () => {
      ok(await maker.patch(`/planning/scenarios/${worst}`, { entityId: w.entityId, baseVersionId: driven, typeCode: 'MANAGEMENT', name: 'Mgmt', adjustments: [{ viewCode: 'REVENUE', percent: '5' }] }));
      const list = ok(await maker.get(`/planning/scenarios?entityId=${w.entityId}`));
      const row = list.find((s: any) => s.id === worst);
      assert.equal(row.type_label, 'Management case');
      assert.equal(row.adjustments[0].view_label, 'Revenue');
      ok(await maker.delete(`/planning/versions/${driven}`), 409);
    });
  });

  describe('access', () => {
    it('keeps other tenants out', async () => {
      ok(await stranger.get(`/planning/versions/${main}`), 404);
      ok(await stranger.get(`/planning/versions/${main}/grid`), 404);
      ok(await stranger.get(`/planning/versions/${main}/variance`), 404);
      ok(await stranger.post(`/planning/versions/${main}/copy`, { name: 'Stolen' }), 404);
      ok(await stranger.get(`/planning/versions?entityId=${w.entityId}`), 404);
      ok(await stranger.get(`/planning/scenarios?entityId=${w.entityId}`), 404);
      ok(await stranger.post('/planning/statistical/preview', { entityId: w.entityId, accountId: w.account['4000'], startMonth: '2026-04-01', horizon: 1, method: 'LINEAR_TREND' }), 404);
      const [scenario] = await w.db.query('SELECT id FROM plan_scenarios LIMIT 1');
      ok(await stranger.get(`/planning/scenarios/compare?ids=${scenario.id}`), 404);
      ok(await stranger.delete(`/planning/scenarios/${scenario.id}`), 404);
      const [assumption] = await w.db.query('SELECT id FROM plan_assumptions LIMIT 1');
      ok(await stranger.delete(`/planning/assumptions/${assumption.id}`), 404);
      const [driver] = await w.db.query('SELECT id FROM plan_drivers LIMIT 1');
      ok(await stranger.delete(`/planning/drivers/${driver.id}`), 404);
      ok(await stranger.post('/planning/versions', { entityId: w.entityId, kind: 'BUDGET', name: 'Nope', fiscalYear: 2026 }), 404);
    });

    it('does not accept another tenant\'s account or dimension', async () => {
      const [foreign] = await w.db.query('SELECT id FROM accounts WHERE tenant_id <> (SELECT tenant_id FROM legal_entities WHERE id = ?) LIMIT 1', [w.entityId]);
      const id = await budget('Foreign');
      ok(await maker.patch(`/planning/versions/${id}/lines`, { lines: [{ accountId: foreign.id, periodStart: '2026-01-01', amount: '1' }] }), 422);
    });

    it('refuses an entity outside the user\'s access', async () => {
      const limited = await w.addUser('limited', 'ACCOUNTANT', { allEntities: false, entityIds: [w.jpyEntityId] });
      ok(await limited.get(`/planning/versions/${main}`), 404);
      ok(await limited.get(`/planning/versions?entityId=${w.entityId}`), 404);
      ok(await limited.post('/planning/versions', { entityId: w.entityId, kind: 'BUDGET', name: 'Nope', fiscalYear: 2026 }), 404);
      ok(await limited.get(`/planning/versions?entityId=${w.jpyEntityId}`));
    });

    it('holds each permission', async () => {
      ok(await auditor.get(`/planning/versions?entityId=${w.entityId}`));
      ok(await auditor.get(`/planning/versions/${main}/variance?through=2026-03`));
      ok(await auditor.post('/planning/versions', { entityId: w.entityId, kind: 'BUDGET', name: 'Nope', fiscalYear: 2026 }), 403);
      ok(await auditor.patch(`/planning/versions/${main}/lines`, { lines: lines('4000', '1', ['2026-01-01']) }), 403);
      ok(await auditor.post(`/planning/versions/${main}/copy`, { name: 'N' }), 403);
      ok(await auditor.post('/planning/scenarios', {}), 403);
      ok(await maker.post(`/planning/versions/${main}/lock`), 403);
      ok(await maker.post(`/planning/versions/${main}/reject`, { reason: 'x' }), 403);
    });

    it('audits changes', async () => {
      const rows = await w.db.query(`SELECT action FROM audit_log WHERE subject_id = ? ORDER BY seq`, [main]);
      const actions = rows.map((r: any) => r.action);
      for (const action of ['planning.version_created', 'planning.lines_saved', 'planning.version_submitted', 'planning.version_rejected', 'planning.version_approved', 'planning.version_locked']) {
        assert.ok(actions.includes(action), action);
      }
    });
  });
});
