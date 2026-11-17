import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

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

let w: World;
let entityId: string;
let periodId: string;
const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body).slice(0, 500));
  return res.body;
};

before(async () => {
  w = await startWorld({ name: 'wbparity', calcPort: 18179 });
  const admin = w.sessions.admin;
  ok(await admin.post('/entities', {
    name: 'Parity Co',
    jurisdictionCode: 'US',
    functionalCurrency: 'USD',
    fiscalYearStartMonth: 1,
    standardCode: 'US_GAAP',
  }), 201);
  entityId = ok(await admin.get('/context')).entities.find((e: any) => e.name === 'Parity Co').id;

  const uploadId = ok(await admin.post('/statement-imports', { entityId, title: 'FY14-15' }), 201).id;
  ok(await admin.post(`/statement-imports/${uploadId}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv', content: BALANCE }), 201);
  ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${uploadId}/files`, { kindCode: 'INCOME', fileName: 'pl.csv', content: INCOME }), 201);
  ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${uploadId}/auto-map`));
  // Matches found only by wording wait for a person; the test confirms them as a person would.
  ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
  ok(await admin.post(`/statement-imports/${uploadId}/submit`));
  ok(await w.sessions.checker.post(`/statement-imports/${uploadId}/approve`));

  const [p15] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2015-12-31'`, [entityId]);
  assert.ok(p15?.id);
  periodId = p15.id;
});

after(async () => { await w?.close(); });

describe('Workbook Parity End-to-End Integration', () => {
  it('returns INCOMPLETE diagnostics when entity assumptions are absent rather than fabricating values', async () => {
    const admin = w.sessions.admin;
    const cfo = w.sessions.cfo;
    const surplus = ok(await admin.get(`/treasury/surplus-analysis?entityId=${entityId}&periodId=${periodId}`));
    assert.equal(surplus.status, 'INCOMPLETE');
    assert.ok(surplus.missing_assumptions.includes('min_cash_days'));

    const afn = ok(await admin.post('/planning/fpa/afn-growth', { entityId, periodId }));
    assert.equal(afn.valid, false);
    assert.equal(afn.status, 'INCOMPLETE');

    const corpBoot = ok(await cfo.post('/corporate/models/bootstrap', { entityId, periodId }));
    assert.equal(corpBoot.status, 'INCOMPLETE');
  });

  it('persists generic entity assumptions and unlocks workbook-parity Ratios, Valuation Multiples, and Scores', async () => {
    const admin = w.sessions.admin;
    const before = ok(await admin.get(`/companies/${entityId}/assumptions`));
    assert.equal(before.configured, false);

    ok(await admin.put(`/companies/${entityId}/assumptions`, {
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
    }));

    const afterCfg = ok(await admin.get(`/companies/${entityId}/assumptions`));
    assert.equal(afterCfg.configured, true);
    assert.equal(afterCfg.share_price, 45);
    assert.equal(afterCfg.ratio_basis, 'closing');

    const rClose = ok(await admin.get(`/analysis/ratios?entityId=${entityId}&periodId=${periodId}&view=ytd&compare=year`));
    assert.equal(rClose.basis_applied, 'closing');
    const byKey = (k: string) => rClose.ratios.find((x: any) => x.ratio_key === k);
    assert.equal(byKey('receivables_turnover').value, '6.6109');
    assert.equal(byKey('inventory_turnover').value, '15.5556');
    assert.equal(byKey('payables_turnover').value, '20.0000');
    assert.equal(byKey('dpo').value, '18.2500');
    assert.equal(byKey('cash_conversion_cycle').value, '60.4264');
    assert.equal(byKey('debt_service_cover').status, 'AVAILABLE');
    assert.equal(byKey('debt_service_cover').source_basis, 'ASSUMED_POLICY');
    assert.equal(rClose.valuation_multiples.status, 'AVAILABLE');
    assert.equal(rClose.valuation_multiples.eps, '3.7575');
    assert.equal(rClose.valuation_multiples.pe_ratio, '11.9760');

    // Average mode still overrides cleanly on demand
    const rAvg = ok(await admin.get(`/analysis/ratios?entityId=${entityId}&periodId=${periodId}&view=ytd&compare=year&basis=average`));
    assert.equal(rAvg.basis_applied, 'average');
    assert.equal(rAvg.ratios.find((x: any) => x.ratio_key === 'receivables_turnover').value, '7.4171');

    // Scores in workbook convention
    const sc = ok(await admin.get(`/analysis/scores?entityId=${entityId}&periodId=${periodId}`));
    assert.equal(sc.convention, 'workbook');
    const score = (c: string) => sc.scores.find((s: any) => s.code === c);
    const part = (s: any, k: string) => s.components.find((c: any) => c.key === k);
    assert.equal(score('ALTMAN_Z').value, '5.9783');
    assert.equal(score('ALTMAN_Z').zone.code, 'SAFE');
    assert.equal(score('PIOTROSKI_F').points, 7);
    assert.equal(score('PIOTROSKI_F').tested, 9);
    assert.equal(part(score('BENEISH_M'), 'depi').value, '1.4286');
    assert.equal(part(score('BENEISH_M'), 'sgai').value, '0.8475');
  });

  it('computes Treasury Surplus (F08), FP&A Bridge/AFN/Scenarios/Forecast Bootstrap, Corporate C02/C05/C06, Assurance R07/R08, Anomalies R09, and KPI Scorecard (X03)', async () => {
    const admin = w.sessions.admin;
    const maker = w.sessions.maker;
    const cfo = w.sessions.cfo;

    // Treasury F08
    const surplus = ok(await admin.get(`/treasury/surplus-analysis?entityId=${entityId}&periodId=${periodId}`));
    assert.equal(surplus.status, 'COMPLETE');
    assert.equal(surplus.recommendation, 'PREPAY_DEBT');
    assert.ok(Number(surplus.surplus_liquidity) > 1_000_000);

    // FP&A F03, F10, F05/F11, Bootstrap Forecast
    const bridge = ok(await admin.post('/planning/fpa/flexed-bridge', { entityId, periodId, budgetGrowth: 0.2 }));
    assert.equal(bridge.valid, true);
    assert.equal(bridge.ebitda_bridge.check_vs_actual, '0.0000');

    const afn = ok(await admin.post('/planning/fpa/afn-growth', { entityId, periodId }));
    assert.equal(afn.valid, true);
    assert.ok(Number(afn.sgr_pct) > 50);

    const suite = ok(await admin.post('/planning/fpa/scenario-suite', { entityId, periodId }));
    assert.equal(suite.valid, true);
    assert.equal(suite.projection.length, 5);
    assert.equal(suite.grid_2d_ebitda.rows.length, 5);
    assert.ok(suite.tornado.length >= 4);

    const bootFc = ok(await maker.post('/planning/fpa/bootstrap-forecast', { entityId, periodId }), 201);
    assert.equal(bootFc.ok, true);
    assert.equal(bootFc.months, 12);

    // Corporate Finance Bootstrap + C05 Debt Financing calculate check
    const corpBoot = ok(await cfo.post('/corporate/models/bootstrap', { entityId, periodId }));
    assert.equal(corpBoot.status, 'COMPLETE');
    assert.ok(corpBoot.models.some((m: any) => m.kind === 'wacc'));
    assert.ok(corpBoot.models.some((m: any) => m.kind === 'capital-structure'));
    assert.ok(corpBoot.models.some((m: any) => m.kind === 'eva'));
    assert.ok(corpBoot.models.some((m: any) => m.kind === 'dcf'));

    const debtFin = ok(await admin.post('/corporate/calculate', {
      kind: 'debt-financing',
      assumptions: {
        ebitda: '555500',
        total_debt: '989250',
        max_debt_ebitda: '3',
        new_financing: '200000',
        debt_interest_rate: '6',
        issue_price: '45',
        existing_ebit: '550500',
        return_on_new_capital: '15',
        existing_interest: '49500',
        existing_shares: '100000',
        tax_rate: '25',
      },
    }));
    assert.equal(debtFin.valid, true);

    // Assurance R08 & R07
    const sch = ok(await admin.get(`/assurance/schedule-iii?entityId=${entityId}&periodId=${periodId}`));
    assert.equal(sch.ratios.length, 11);
    assert.ok(sch.explain_count >= 1);

    const mat = ok(await admin.get(`/assurance/audit-materiality?entityId=${entityId}&periodId=${periodId}`));
    assert.equal(mat.valid, true);
    assert.equal(mat.findings.length, 5);

    // Anomalies R09
    const mov = ok(await admin.get(`/anomalies/statement-movements?entityId=${entityId}&periodId=${periodId}`));
    assert.ok(mov.movements.length >= 15);
    assert.ok(mov.consistency_checks.length >= 1);

    // KPI Scorecard X03
    ok(await maker.put('/analysis/kpi-scorecard', {
      entityId,
      targets: [
        { kpi_key: 'gross_margin', label: 'Gross Margin %', target_value: 50, tolerance_pct: 10, direction: 'HIGHER', unit_code: 'PERCENT', sort_order: 1 },
        { kpi_key: 'current_ratio', label: 'Current Ratio (x)', target_value: 2.0, tolerance_pct: 15, direction: 'HIGHER', unit_code: 'TIMES', sort_order: 2 },
        { kpi_key: 'debt_to_equity', label: 'Debt / Equity (x)', target_value: 1.2, tolerance_pct: 10, direction: 'LOWER', unit_code: 'TIMES', sort_order: 3 },
      ],
    }));
    const kpi = ok(await admin.get(`/analysis/kpi-scorecard?entityId=${entityId}&periodId=${periodId}&view=ytd&compare=year`));
    assert.equal(kpi.configured, true);
    assert.equal(kpi.items.length, 3);
    assert.equal(kpi.items[0].status, 'ON_TRACK');
  });
});
