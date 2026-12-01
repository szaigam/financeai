import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
let entityId: string;
let inrEntityId: string;
let fy15PeriodId: string;
let inrPeriodId: string;

const ok = (res: { status: number; body: any }, expected = 200) => {
  assert.equal(res.status, expected, JSON.stringify(res.body).slice(0, 500));
  return res.body;
};

const BALANCE = `Line,12/31/2014,12/31/2015
Cash and cash equivalents,400000,600000
Short-term investments,900000,900000
Accounts receivable,180000,230000
Inventory,20000,45000
Total Current Assets,1500000,1775000
"Building we own, net of depreciation",100000,95000
Land,15000,25000
Machine,0,50000
Total Long Term Assets,115000,170000
Total Assets,1615000,1945000
Accounts payable,30000,35000
Short-term debt,100000,89250
Total Current Liabilities,130000,124250
Long-term debt,1000000,900000
Total Liabilities,1130000,1024250
Retained Earnings,470000,845750
Common Shares,15000,75000
Total Equity,485000,920750
Total Liabilities and Equity,1615000,1945000
`;

const INCOME = `Line,12/31/2014,12/31/2015
REVENUE,1100000,1520500
Cost of Good Sold ('C.O.G.S'),600000,700000
GROSS PROFIT,500000,820500
Sales and Marketing ('S&M'),100000,120000
Research and Development ('R&D'),50000,60000
General and Administrative ('G&A'),75000,85000
TOTAL OPERATING EXPENSES,225000,265000
OPERATING PROFIT (E.B.I.T.D.A.),275000,555500
Interest,55000,49500
Depreciation & Amortization,5000,5000
PROFIT BEFORE TAXES,215000,501000
Taxes,53750,125250
Net Profit (or 'Net Income'),161250,375750
Shares,100000,100000
`;

const INR_BALANCE = `Line,2024-03-31,2025-03-31
Cash and cash equivalents,100000,150000
Accounts receivable,80000,100000
Inventory,60000,75000
Total Current Assets,240000,325000
Property Plant and Equipment,500000,475000
Total Assets,740000,800000
Accounts payable,40000,50000
Total Current Liabilities,40000,50000
Long-term debt,300000,250000
Total Liabilities,340000,300000
Common Shares,200000,200000
Retained Earnings,200000,300000
Total Equity,400000,500000
Total Liabilities and Equity,740000,800000
`;

const INR_INCOME = `Line,2024-03-31,2025-03-31
REVENUE,900000,1200000
Cost of goods sold,450000,600000
Gross profit,450000,600000
Operating expenses,200000,250000
EBITDA,250000,350000
Depreciation,25000,30000
Interest expense,25000,20000
Profit before tax,200000,300000
Income tax,50000,75000
Net income,150000,225000
`;

before(async () => {
  w = await startWorld({ name: 'freg', calcPort: 18181 });
  const admin = w.sessions.admin;

  ok(await admin.post('/entities', {
    name: 'Registry USD Entity', jurisdictionCode: 'US', functionalCurrency: 'USD',
    fiscalYearStartMonth: 1, standardCode: 'US_GAAP',
  }), 201);
  ok(await admin.post('/entities', {
    name: 'Bharat INR Entity', jurisdictionCode: 'IN', functionalCurrency: 'INR',
    fiscalYearStartMonth: 4, standardCode: 'IND_AS',
  }), 201);
  const entities = ok(await admin.get('/context')).entities;
  entityId = entities.find((e: any) => e.name === 'Registry USD Entity').id;
  inrEntityId = entities.find((e: any) => e.name === 'Bharat INR Entity').id;

  const usdUploadId = ok(await admin.post('/statement-imports', { entityId, title: 'USD FY14-15' }), 201).id;
  ok(await admin.post(`/statement-imports/${usdUploadId}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv', content: BALANCE }), 201);
  ok(await admin.post(`/statement-imports/${usdUploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${usdUploadId}/files`, { kindCode: 'INCOME', fileName: 'pl.csv', content: INCOME }), 201);
  ok(await admin.post(`/statement-imports/${usdUploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${usdUploadId}/auto-map`));
  // Matches found only by wording wait for a person; the test confirms them as a person would.
  ok(await admin.post(`/statement-imports/${usdUploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${usdUploadId}/submit`));
  ok(await w.sessions.checker.post(`/statement-imports/${usdUploadId}/approve`));

  const inrUploadId = ok(await admin.post('/statement-imports', { entityId: inrEntityId, title: 'INR FY24-25' }), 201).id;
  ok(await admin.post(`/statement-imports/${inrUploadId}/files`, { kindCode: 'BALANCE', fileName: 'bs_inr.csv', content: INR_BALANCE }), 201);
  ok(await admin.post(`/statement-imports/${inrUploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${inrUploadId}/files`, { kindCode: 'INCOME', fileName: 'pl_inr.csv', content: INR_INCOME }), 201);
  ok(await admin.post(`/statement-imports/${inrUploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${inrUploadId}/auto-map`));
  // Matches found only by wording wait for a person; the test confirms them as a person would.
  ok(await admin.post(`/statement-imports/${inrUploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${inrUploadId}/submit`));
  ok(await w.sessions.checker.post(`/statement-imports/${inrUploadId}/approve`));

  // The company tags its share capital account (Chart of Accounts), as it would to have new shares issued detected;
  // an untagged account would leave share capital missing, never zero.
  await w.db.run(`INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code)
    SELECT tenant_id, id, 'SHARE_CAPITAL' FROM accounts WHERE name = 'Common Shares'`);

  const [p15] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2015-12-31'`, [entityId]);
  const [p25] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2025-03-31'`, [inrEntityId]);
  fy15PeriodId = p15.id;
  inrPeriodId = p25.id;
});

after(async () => {
  await w?.close();
});

describe('Executable Formula Registry, Dependency DAG & Traceability', () => {
  it('loads authoritative registry, conflict register, inventory, and valid topological DAG', async () => {
    const admin = w.sessions.admin;
    const reg = ok(await admin.get('/formulas'));
    assert.ok(reg.total >= 50, `Expected seeded formula registry, got ${reg.total}`);
    assert.ok(reg.formulas.some((f: any) => f.formula_id === 'RAT-LIQ-01'));
    assert.ok(reg.formulas.some((f: any) => f.formula_id === 'SCR-ALT-Z'));

    const dag = ok(await admin.get('/formulas/dag'));
    assert.equal(dag.valid, true);
    assert.deepEqual(dag.circular_dependencies, []);
    assert.ok(dag.levels.length >= 4);

    const conflicts = ok(await admin.get('/formulas/conflicts'));
    assert.ok(conflicts.conflicts.length >= 8);
    assert.ok(conflicts.conflicts.some((c: any) => c.formula_id === 'RAT-SOL-09'));

    const inv = ok(await admin.get('/formulas/inventory'));
    assert.ok(Array.isArray(inv.items) && inv.items.length >= 9);
  });

  it('auto-executed DAG upon statement approval and reported INCOMPLETE where market/policy assumptions were missing', async () => {
    const admin = w.sessions.admin;
    const runs = ok(await admin.get(`/formulas/runs?entityId=${entityId}`));
    assert.ok(runs.runs.length >= 2);
    assert.equal(runs.runs[0].trigger_event, 'STATEMENT_APPROVED');

    const altZ = ok(await admin.get(`/formulas/SCR-ALT-Z/trace?entityId=${entityId}&periodId=${fy15PeriodId}`));
    assert.equal(altZ.latest.status, 'INCOMPLETE');
    assert.ok(altZ.latest.missing_dependencies.includes('market_cap'));

    // Statement-only formulas with no missing assumptions ARE complete with exact ledger provenance
    const cr = ok(await admin.get(`/formulas/RAT-LIQ-01/trace?entityId=${entityId}&periodId=${fy15PeriodId}`));
    assert.equal(cr.latest.status, 'COMPLETE');
    assert.equal(cr.latest.result_value, '14.285700');
    assert.ok(Array.isArray(cr.latest.source_references) && cr.latest.source_references.length > 0);
  });

  it('triggers assumption audit history and incremental downstream recalculation on assumption edit', async () => {
    const admin = w.sessions.admin;
    const saved = ok(await admin.put(`/companies/${entityId}/assumptions`, {
      share_price: 45,
      shares_outstanding: 100000,
      risk_free_rate: 0.04,
      equity_beta: 1.1,
      equity_risk_premium: 0.055,
      terminal_growth_rate: 0.03,
      forecast_da_rate: 0.05,
      scheduled_ltd_repayment: 100000,
      dividend_payout_ratio: 0,
      revenue_growth_y1: 0.2,
      growth_fade_pp: 0.02,
      capex_pct_revenue: 0.08,
      sti_market_yield: 0.025,
      min_operating_cash_days: 90,
      audit_materiality_pct: 0.05,
      days_in_year: 365,
      ratio_basis: 'closing',
      score_convention: 'workbook',
      reporting_currency: 'USD',
      reporting_scale: 'UNITS',
      assumption_source: 'WORKBOOK_IMPORT',
      validation_status: 'VALID',
    }));
    assert.equal(saved.assumption_version, 1);
    assert.equal(saved.assumption_source, 'WORKBOOK_IMPORT');
    assert.ok(saved.recalculation);
    assert.equal(saved.recalculation.trigger_event, 'ASSUMPTION_UPDATED');

    // Execute full DAG to lock full workbook-parity baseline across all formulas
    const fullRun = ok(await admin.post('/formulas/execute', { entityId, periodId: fy15PeriodId }));
    const byId = new Map<string, any>(fullRun.results.map((r: any) => [r.formula_id, r]));
    assert.equal(byId.get('INP-001')?.result, '1775000.00');
    assert.equal(byId.get('INP-003')?.result, '1945000.00');
    assert.equal(byId.get('INP-012')?.result, '375750.00');
    assert.equal(byId.get('INP-013')?.result, '3.7575');
    // Diluted EPS needs the diluted share count; without it the result is missing, never basic EPS in its place (migration 096).
    assert.equal(byId.get('INP-013D')?.calculation_status, 'MISSING_INPUT');
    assert.equal(byId.get('INP-013D')?.result ?? null, null);
    assert.equal(byId.get('STM-001')?.result, '725000.00');
    assert.equal(byId.get('RAT-LIQ-01')?.result, '14.2857');
    assert.equal(byId.get('RAT-LIQ-03')?.result, '12.0724');
    assert.equal(byId.get('RAT-LIQ-03A')?.result, '4.8290');
    assert.equal(byId.get('RAT-EFF-05')?.result, '20.0000');
    assert.equal(byId.get('RAT-EFF-05R')?.result, '22.3077');
    assert.equal(byId.get('RAT-WC-03')?.result, '18.2500');
    assert.equal(byId.get('RAT-WC-04')?.result, '60.4264');
    assert.equal(byId.get('RAT-SOL-09')?.result, '3.7157');
    assert.equal(byId.get('RAT-SOL-09C')?.result, '3.4665');
    assert.equal(byId.get('RAT-SOL-09R')?.result, '2.6849');
    assert.equal(byId.get('RAT-PRF-07')?.result, '40.8091');
    assert.equal(byId.get('RAT-PRF-07R')?.result, '53.4590');
    assert.equal(byId.get('RAT-VAL-06')?.result, '4500000.00');
    assert.equal(byId.get('SCR-ALT-Z')?.result, '5.9791');
    assert.equal(byId.get('SCR-ALT-ZPP')?.result, '9.8310');
    assert.equal(byId.get('SCR-PIO-F')?.result, '7');

    // Now modify ONLY share_price -> incremental run must NOT recompute INP-001, MUST update RAT-VAL-06 & SCR-ALT-Z
    const inc = ok(await admin.put(`/companies/${entityId}/assumptions`, { share_price: 50 }));
    assert.equal(inc.assumption_version, 2);
    assert.deepEqual(inc.changed_fields, ['share_price']);
    assert.equal(inc.recalculation.trigger_event, 'ASSUMPTION_UPDATED');
    const incIds = new Set(inc.recalculation.results.map((r: any) => r.formula_id));
    assert.equal(incIds.has('INP-001'), false, 'Unrelated INP-001 must not recompute on share_price change');
    assert.equal(incIds.has('RAT-VAL-06'), true);
    assert.equal(incIds.has('SCR-ALT-Z'), true);

    const mcapTrace = ok(await admin.get(`/formulas/RAT-VAL-06/trace?entityId=${entityId}&periodId=${fy15PeriodId}`));
    assert.equal(mcapTrace.latest.result_value, '5000000.000000');
    assert.equal(mcapTrace.history.length >= 2, true);

    const hist = ok(await admin.get(`/companies/${entityId}/assumptions/history`));
    assert.equal(hist.history.length, 2);
    assert.equal(hist.history[0].assumption_version, 2);
    assert.deepEqual(hist.history[0].changed_fields, ['share_price']);

    // With 125,000 weighted average diluted shares: 375,750 / 125,000 = 3.0060, worked by hand. Only the formulas that
    // depend on the diluted share count are recalculated.
    const dil = ok(await admin.put(`/companies/${entityId}/assumptions`, { diluted_shares_outstanding: 125000 }));
    assert.deepEqual(dil.changed_fields, ['diluted_shares_outstanding']);
    const dilIds = new Set(dil.recalculation.results.map((r: any) => r.formula_id));
    assert.equal(dilIds.has('INP-013D'), true);
    assert.equal(dilIds.has('INP-001'), false);
    const dByid = new Map<string, any>(dil.recalculation.results.map((r: any) => [r.formula_id, r]));
    assert.equal(dByid.get('INP-013D')?.result, '3.0060');
  });

  it('supports custom formula registration, immutable versioning, rollback, and rejects circular dependencies', async () => {
    const admin = w.sessions.admin;
    const reg = ok(await admin.post('/formulas', {
      formula_id: 'KPI-CUSTOM-01',
      metric_key: 'custom_cash_buffer_ratio',
      name: 'Custom Cash to Revenue Ratio',
      module_code: 'CUSTOM',
      formula_expression: 'cash / revenue',
      expression_spec: { op: 'div', args: [{ var: 'cash' }, { var: 'revenue' }] },
      dependencies: ['cash', 'revenue'],
      precision_digits: 4,
    }), 201);
    assert.equal(reg.formula.active_version, 1);

    // Versioning + rollback
    const v2 = ok(await admin.put('/formulas/KPI-CUSTOM-01', {
      precision_digits: 6,
      change_reason: 'Higher precision check',
    }));
    assert.equal(v2.formula.active_version, 2);
    assert.equal(v2.versions.length, 2);

    const rolled = ok(await admin.post('/formulas/KPI-CUSTOM-01/activate', { version: 1 }));
    assert.equal(rolled.formula.active_version, 1);

    // Attempting to make INP-001 depend on RAT-LIQ-01 (which depends on INP-001) must fail with 422 cycle error
    const cycleRes = await admin.put('/formulas/INP-001', {
      dependencies: ['cash', 'RAT-LIQ-01'],
      change_reason: 'Intentional cycle test',
    });
    assert.equal(cycleRes.status, 422);
    assert.equal(cycleRes.body.code, 'CIRCULAR_DEPENDENCY');
  });

  it('executes dynamically in non-USD currencies without hardcoded conversion', async () => {
    const admin = w.sessions.admin;
    const inrRun = ok(await admin.post('/formulas/execute', { entityId: inrEntityId, periodId: inrPeriodId }));
    assert.equal(inrRun.entity.currency, 'INR');
    const cr = inrRun.results.find((r: any) => r.formula_id === 'RAT-LIQ-01');
    assert.equal(cr.status, 'COMPLETE');
    // Cash 150k + AR 100k + Inv 75k = 325k / AP 50k = 6.5000
    assert.equal(cr.result, '6.5000');

    const cmp = ok(await admin.get(`/formulas/compare?entityId=${inrEntityId}`));
    assert.equal(cmp.entity.currency, 'INR');
    assert.ok(cmp.periods.length >= 2);
  });
});
