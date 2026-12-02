import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

// Report builder: every source, calculated fields, filters, grouping, sorting, comparatives, combining companies and
// drill-down. Expected figures are worked out by hand from the journals posted below.

let w: World;
let maker: World['sessions'][string];
let admin: World['sessions'][string];
let second: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const journal = async (entityId: string, date: string, lines: [string, string, string][]) => {
  const created = ok(await maker.post('/journals', {
    entityId, journalDate: date, narration: 'Test',
    lines: lines.map(([code, debit, credit]) => ({ accountId: w.account[code], currency: 'USD', debit, credit })),
  }), 201);
  ok(await maker.post(`/journals/${created.id}/submit`));
  await w.approveAndPost(created.id);
};
const define = async (name: string, sourceCode: string, columns: string[], config: object = {}) =>
  ok(await admin.post('/report-builder/definitions', { name, sourceCode, columns, config }), 201).id as string;
const run = async (id: string, period = '2026-02', entityId = w.entityId) => ok(await admin.get(`/report-builder/definitions/${id}/run?entityId=${entityId}&periodId=${w.period[period]}`));
const byCode = (rows: any[]) => Object.fromEntries(rows.map((r) => [r.code, r]));

before(async () => {
  w = await startWorld({ name: 'report_engine', calcPort: 18203 });
  maker = w.sessions.maker;
  admin = w.sessions.admin;
  // January: capital 100,000. February: revenue 40,000, cost of sales 15,000, salaries 5,000.
  await journal(w.entityId, '2026-01-02', [['1000', '100000', '0'], ['3000', '0', '100000']]);
  await journal(w.entityId, '2026-02-10', [['1000', '40000', '0'], ['4000', '0', '40000']]);
  await journal(w.entityId, '2026-02-11', [['5000', '15000', '0'], ['1000', '0', '15000']]);
  await journal(w.entityId, '2026-02-12', [['6000', '5000', '0'], ['1000', '0', '5000']]);
  // A second US-dollar company in the same tenant: capital 30,000 in January.
  const [{ tenant_id: tenantId }] = await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]);
  const { createEntity, generatePeriods } = await import('../../src/admin/provision.js');
  second = await createEntity(w.db, tenantId, { name: 'Second Inc', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS' });
  await generatePeriods(w.db, tenantId, second, 2026, 1);
  await journal(second, '2026-01-05', [['1000', '30000', '0'], ['3000', '0', '30000']]);
});
after(async () => { await w?.close(); });

describe('report builder engine', () => {
  it('lists every source with its amount columns, line key and drill route', async () => {
    const { sources } = ok(await admin.get('/report-builder/sources'));
    const codes = sources.map((s: any) => s.code);
    for (const c of ['TRIAL_BALANCE', 'INCOME_STATEMENT', 'BALANCE_SHEET', 'CASH_FLOW', 'GENERAL_LEDGER', 'AR_AGING', 'AP_AGING', 'FIXED_ASSETS', 'INVENTORY',
      'BANK_BALANCES', 'DEBT_FACILITIES', 'CASH_FORECAST', 'RATIOS', 'BUDGET_VARIANCE', 'RISK_REGISTER', 'VALUATION']) assert.ok(codes.includes(c), c);
    const tb = sources.find((s: any) => s.code === 'TRIAL_BALANCE');
    assert.deepEqual([tb.key, tb.numeric], ['code', ['closing_debit', 'closing_credit']]);
  });

  it('adds calculated fields, a comparative period and drill-down links', async () => {
    const id = await define('TB with net', 'TRIAL_BALANCE', ['code', 'closing_debit', 'closing_credit', 'net', 'closing_debit_cmp', 'closing_debit_change'], {
      calculated: [{ key: 'net', label: 'Net', expression: 'closing_debit - closing_credit' }],
      comparative: 'PREVIOUS_PERIOD', sort: [{ column: 'code', direction: 'asc' }],
    });
    const r = await run(id);
    assert.equal(r.labels.net, 'Net');
    assert.match(r.comparative_period, /^2026-01-01 to 2026-01-31$/);
    const rows = byCode(r.rows);
    const drill = Object.fromEntries(r.rows.map((x: any, i: number) => [x.code, r.drill[i]]));
    // Cash at February end: 100,000 + 40,000 - 15,000 - 5,000 = 120,000; at January end 100,000.
    assert.equal(rows['1000'].closing_debit, '120000.0000');
    assert.equal(rows['1000'].net, '120000.0000');
    assert.equal(rows['1000'].closing_debit_cmp, '100000.0000');
    assert.equal(rows['1000'].closing_debit_change, '20000.0000');
    assert.equal(rows['4000'].net, '-40000.0000');
    assert.equal(rows['4000'].closing_debit_cmp, null); // a line new in February has no comparative, not zero
    assert.deepEqual(r.rows.map((x: any) => x.code), [...r.rows.map((x: any) => x.code)].sort());
    assert.match(drill['1000'], /^\/accounts\/ledger\?account=[0-9a-f-]{36}$/);
  });

  it('filters, groups and sorts exactly', async () => {
    const filtered = await define('Big debits', 'TRIAL_BALANCE', ['code', 'closing_debit'], {
      filters: [{ column: 'closing_debit', op: 'gt', value: '10000' }], sort: [{ column: 'closing_debit', direction: 'desc' }],
    });
    assert.deepEqual((await run(filtered)).rows.map((x: any) => [x.code, x.closing_debit]), [['1000', '120000.0000'], ['5000', '15000.0000']]);

    // February's ledger lines grouped by account: cash in 40,000, out 20,000, three lines.
    const grouped = await define('GL by account', 'GENERAL_LEDGER', ['code', 'debit', 'credit', 'net', 'line_count'], { groupBy: 'code', sort: [{ column: 'code', direction: 'asc' }] });
    const gr = await run(grouped);
    const g = byCode(gr.rows);
    assert.deepEqual([g['1000'].debit, g['1000'].credit, g['1000'].net, g['1000'].line_count], ['40000.0000', '20000.0000', '20000.0000', 3]);
    assert.equal(Object.keys(g).length, 4);
    assert.ok(gr.drill.every((d: unknown) => d === null)); // a grouped line has no single document to open
    assert.ok(gr.rows.every((x: any) => !('_drill' in x)));
  });

  it('leaves a calculation blank rather than inventing a figure, and refuses bad definitions', async () => {
    const id = await define('Ratio of sides', 'TRIAL_BALANCE', ['code', 'share'], { calculated: [{ key: 'share', label: 'Debit / credit', expression: 'closing_debit / closing_credit' }] });
    const rows = byCode((await run(id)).rows);
    assert.equal(rows['1000'].share, null); // cash has no credit balance: division by zero
    for (const bad of [
      { calculated: [{ key: 'x', label: 'x', expression: 'closing_debit +' }] },
      { calculated: [{ key: 'x', label: 'x', expression: 'name * 2' }] },
      { calculated: [{ key: 'x', label: 'x', expression: 'process.exit()' }] },
      { filters: [{ column: 'nope', op: 'eq', value: '1' }] },
    ]) assert.equal((await admin.post('/report-builder/definitions', { name: `Bad ${Math.random()}`, sourceCode: 'TRIAL_BALANCE', columns: ['code'], config: bad })).status, 422, JSON.stringify(bad));
  });

  it('adds companies in the same currency line by line, and refuses a different currency', async () => {
    const id = await define('Group TB', 'TRIAL_BALANCE', ['code', 'closing_debit', 'closing_credit'], { entityIds: [second] });
    const r = await run(id, '2026-01');
    assert.deepEqual(r.companies, ['Test Inc', 'Second Inc']);
    assert.equal(byCode(r.rows)['1000'].closing_debit, '130000.0000'); // 100,000 + 30,000
    assert.equal(byCode(r.rows)['3000'].closing_credit, '130000.0000');
    const jpy = await define('Mixed currency', 'TRIAL_BALANCE', ['code'], { entityIds: [w.jpyEntityId] });
    const res = await admin.get(`/report-builder/definitions/${jpy}/run?entityId=${w.entityId}&periodId=${w.period['2026-01']}`);
    assert.equal(res.status, 422);
    assert.match(res.body.message, /Consolidation/);
  });

  it('runs every source without a server error', async () => {
    const { sources } = ok(await admin.get('/report-builder/sources'));
    for (const s of sources) {
      const id = await define(`All ${s.code}`, s.code, s.columns);
      const res = await admin.get(`/report-builder/definitions/${id}/run?entityId=${w.entityId}&periodId=${w.period['2026-02']}`);
      // A company with no approved budget is told so; nothing else may fail.
      if (s.code === 'BUDGET_VARIANCE' && res.status === 422) { assert.match(res.body.message, /approved budget/); continue; }
      assert.equal(res.status, 200, `${s.code}: ${JSON.stringify(res.body)}`);
      for (const row of res.body.rows) for (const c of s.columns) assert.ok(c in row, `${s.code}.${c}`);
    }
  });

  it('exports with the calculated and comparative columns but no drill links', async () => {
    const id = await define('Export me', 'TRIAL_BALANCE', ['code', 'net'], { calculated: [{ key: 'net', label: 'Net', expression: 'closing_debit - closing_credit' }] });
    const res = await fetch(`${(await import('../harness.js')).Session.base}/api/report-builder/definitions/${id}/export?entityId=${w.entityId}&periodId=${w.period['2026-02']}&format=csv`, {
      headers: { cookie: admin.cookie },
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /120000\.0000/);
    assert.doesNotMatch(text, /_drill|\/accounts\/ledger/);
  });
});
