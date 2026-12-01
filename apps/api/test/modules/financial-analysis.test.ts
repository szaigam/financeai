import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { toXlsx } from '../../src/modules/platform/files.js';
import { readAmount } from '../../src/modules/statements/spreadsheet.js';
import { startWorld, type World } from '../harness.js';

// The source statements of the reference Financial Analysis Suite (FY2014/FY2015), with the wording and layout of the
// files uploaded for Avantal. Expected values are the reference workbook's own results (sheets F02 and F09).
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
const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body).slice(0, 400)); return res.body; };

before(async () => {
  w = await startWorld({ name: 'finanalysis', calcPort: 18171 });
  const admin = w.sessions.admin;
  ok(await admin.post('/entities', { name: 'Reference Co', jurisdictionCode: 'IN', functionalCurrency: 'INR', fiscalYearStartMonth: 4, standardCode: 'IFRS' }), 201);
  entityId = ok(await admin.get('/context')).entities.find((e: any) => e.name === 'Reference Co').id;
});
after(async () => { await w?.close(); });

describe('financial analysis from uploaded statements', () => {
  let uploadId: string;

  it('reads both statements and maps share capital as equity, not as a count of shares (FIN-001..003)', async () => {
    const admin = w.sessions.admin;
    uploadId = ok(await admin.post('/statement-imports', { entityId, title: 'Reference statements' }), 201).id;
    ok(await admin.post(`/statement-imports/${uploadId}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv', content: BALANCE }), 201);
    ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
    ok(await admin.post(`/statement-imports/${uploadId}/files`, { kindCode: 'INCOME', fileName: 'pl.csv', content: INCOME }), 201);
    ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
    ok(await admin.post(`/statement-imports/${uploadId}/auto-map`));
    // Matches found only by wording wait for a person; the test confirms them as a person would.
    ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
    const upload = ok(await admin.get(`/statement-imports/${uploadId}`));
    const line = (kind: string, key: string) => upload.lines.find((l: any) => l.kind_code === kind && l.line_key === key);
    assert.equal(line('BALANCE', 'common shares').treatment, 'ACCOUNT', 'share capital is posted');
    const [acc] = await w.db.query('SELECT subtype FROM accounts WHERE id = ?', [line('BALANCE', 'common shares').account_id]);
    assert.equal(acc.subtype, 'EQUITY');
    const [sti] = await w.db.query('SELECT subtype FROM accounts WHERE id = ?', [line('BALANCE', 'short-term investments').account_id]);
    assert.equal(sti.subtype, 'SHORT_TERM_INVESTMENT');
    assert.equal(line('INCOME', 'shares').treatment, 'IGNORE', 'a count of shares on the income statement is a memo line');
  });

  it('refuses statements whose year does not end with the company\'s financial year, until the year is changed (FIN-004)', async () => {
    const admin = w.sessions.admin;
    const preview = ok(await admin.get(`/statement-imports/${uploadId}/preview`));
    assert.ok(preview.problems.some((p: string) => /financial year ends in March/.test(p)), JSON.stringify(preview.problems));
    ok(await admin.patch(`/entities/${entityId}`, { fiscalYearStartMonth: 1 }));
    const after = ok(await admin.get(`/statement-imports/${uploadId}/preview`));
    assert.deepEqual(after.problems, []);
    const status = (end: string, code: string) => after.periods.find((p: any) => p.period_end === end).checks.find((c: any) => c.code === code).status;
    assert.equal(status('2015-12-31', 'V2'), 'PASS', 'assets equal liabilities and equity');
    assert.equal(status('2015-12-31', 'V18'), 'PASS', 'the posted balance sheet agrees with the stated total');
    ok(await admin.post(`/statement-imports/${uploadId}/submit`));
    ok(await w.sessions.checker.post(`/statement-imports/${uploadId}/approve`));
  });

  it('calculates the reference suite\'s ratios for both years, with formulas and inputs (FIN-005..009, FIN-015)', async () => {
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2015-12-31'`, [entityId]);
    const r = ok(await w.sessions.admin.get(`/analysis/ratios?entityId=${entityId}&periodId=${period.id}&view=ytd&compare=year`));
    assert.deepEqual([r.current_range.from, r.current_range.to], ['2015-01-01', '2015-12-31']);
    const ratio = (k: string) => r.ratios.find((x: any) => x.ratio_key === k);
    const expect: Record<string, [string, string]> = {
      // FY2015, FY2014 — reference F09 (percentages ×100)
      current_ratio: ['14.2857', '11.5385'], quick_ratio: ['13.9235', '11.3846'], liquid_ratio: ['12.0724', '10.0000'],
      debt_to_equity: ['1.0744', '2.2680'], liabilities_to_assets: ['0.5266', '0.6997'], equity_ratio: ['0.4734', '0.3003'],
      equity_multiplier: ['2.1124', '3.3299'], debt_to_ebitda: ['1.7808', '4.0000'], interest_cover: ['11.1212', '4.9091'], ebitda_cover: ['11.2222', '5.0000'],
      gross_margin: ['53.9625', '45.4545'], ebitda_margin: ['36.5340', '25.0000'], ebit_margin: ['36.2052', '24.5455'], pretax_margin: ['32.9497', '19.5455'],
      net_margin: ['24.7123', '14.6591'], return_on_assets: ['19.3188', '9.9845'], return_on_equity: ['40.8091', '33.2474'],
      roce: ['30.2348', '18.1818'], roic: ['100.7012', '71.0526'], asset_turnover: ['0.7817', '0.6811'], fixed_asset_turnover: ['8.9441', '9.5652'],
      net_debt_to_ebitda: ['-0.9194', '-0.7273'], defensive_interval: ['654.3523', '654.7879'],
      dso: ['55.2121', '59.7273'], dio: ['23.4643', '12.1667'], dpo: ['18.2500', '18.2500'], cash_conversion_cycle: ['60.4264', '53.6439'],
    };
    for (const [k, [now, before]] of Object.entries(expect)) {
      const x = ratio(k);
      assert.ok(x, `${k} is defined`);
      assert.equal(x.value, now, `${k} FY2015`);
      assert.equal(x.comparative, before, `${k} FY2014`);
      assert.ok(x.formula, `${k} carries its formula`);
    }
    assert.deepEqual([ratio('roce').numerator, ratio('roce').denominator], ['550500.0000', '1820750.0000'], 'inputs are shown');
    // FY2015 cash from operations, derived from the two balance sheets and the income statement (reference A23: 310,750).
    assert.equal(r.measures.operating_cash_flow, '310750.0000');
    assert.equal(ratio('ocf_ratio').value, '2.5010');
    // FY2014 is the first uploaded balance sheet: no opening position, so no cash flow is derived for it (FIN-016).
    assert.equal(ratio('ocf_ratio').comparative, null);
    assert.match(r.comparative_unavailable.operating_cash_flow, /first uploaded balance sheet/);
    assert.ok(!r.insights.some((x: any) => x.subject === 'ocf_ratio' && x.kind === 'RATIO_CHANGE'), 'no change is reported against a figure that does not exist');
    // Turnovers use the average of opening and closing balances where an opening exists (the reference uses closing).
    assert.equal(ratio('receivables_turnover').value, '7.4171');
    assert.equal(ratio('receivables_turnover').averaged, true);
    // Without recorded repayments, debt service cover is not guessed.
    assert.equal(ratio('debt_service_cover').status, 'NOT_AVAILABLE');
    assert.match(ratio('debt_service_cover').reason, /Principal repayments are not recorded/);
    // Growth of every measure (FIN-009, FIN-011)
    assert.deepEqual([r.growth.revenue.change, r.growth.revenue.change_pct], ['420500.0000', '38.23']);
    assert.equal(r.growth.ebitda.change_pct, '102.00');
    assert.equal(r.growth.net_income.change_pct, '133.02');
    assert.equal(r.growth.total_debt.change, '-110750.0000');
    // Deterministic findings cite the figures, both periods and the formula (FIN-012, FIN-013)
    const finding = (kind: string, subject: string | null) => r.insights.find((x: any) => x.kind === kind && x.subject === subject);
    const revenue = finding('GROWTH', 'revenue');
    assert.equal(revenue.severity, 'positive');
    assert.match(revenue.text, /Revenue grew 38\.23%, from 1,100,000 in 2014-01-01 to 2014-12-31 to 1,520,500 in 2015-01-01 to 2015-12-31/);
    const debt = finding('GROWTH', 'total_debt');
    assert.equal(debt.change_pct, '-10.07');
    assert.equal(debt.severity, 'positive', 'less debt is favourable');
    const de = finding('RATIO_CHANGE', 'debt_to_equity');
    assert.equal(de.severity, 'positive', 'less leverage is an improvement');
    assert.ok(de.formula);
    const gap = r.insights.find((x: any) => x.kind === 'NOT_AVAILABLE' && /Debt service cover/.test(x.label));
    assert.match(gap.text, /Principal repayments are not recorded/);
    assert.equal(finding('REVIEW', 'current_ratio'), undefined, 'a current ratio of 14.29 is within its review limit');
  });

  it('gives common-size and year-on-year statements from the same figures (FIN-010, FIN-011)', async () => {
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2015-12-31'`, [entityId]);
    const s = ok(await w.sessions.admin.get(`/analysis/statements?entityId=${entityId}&periodId=${period.id}&view=ytd&compare=year`));
    const flat = (rows: any[]) => rows.flatMap((r: any) => [r, ...(r.lines ?? [])]);
    const equity = flat(s.balance).find((r: any) => r.key === 'total_equity' || r.line_key === 'total_equity');
    assert.equal(equity.current, '920750.0000');
    assert.equal(s.balanced, true);
    const shareCapital = flat(s.balance).find((r: any) => /common shares/i.test(r.name ?? ''));
    assert.equal(shareCapital.current, '75000.0000', 'share capital stands on its own, not inside retained earnings');
    // The cash flow statement says when a year is the first uploaded position rather than a year of cash flow (FIN-016).
    const [first] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2014-12-31'`, [entityId]);
    const cf2014 = ok(await w.sessions.admin.get(`/reports/cash-flow?entityId=${entityId}&periodId=${first.id}&view=ytd&compare=year`));
    assert.match(cf2014.notice, /first uploaded balance sheet/);
    const cf2015 = ok(await w.sessions.admin.get(`/reports/cash-flow?entityId=${entityId}&periodId=${period.id}&view=ytd&compare=year`));
    assert.equal(cf2015.notice, null);
    assert.equal(cf2015.operating, '310750.0000');
    assert.equal(cf2015.investing, '-60000.0000', 'net PP&E depreciation is excluded from investing outflows');
    assert.equal(cf2015.financing, '-50750.0000');
    assert.equal(cf2015.net_change, '200000.0000');
    assert.equal(cf2015.reconciled, true);
  });

  it('reconciles executive overview net debt, free cash flow, working capital days, and analysis scores with the suite', async () => {
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2015-12-31'`, [entityId]);
    const ratios = ok(await w.sessions.cfo.get(`/analysis/ratios?entityId=${entityId}&periodId=${period.id}&view=ytd&compare=year`));
    assert.equal(ratios.measures.free_cash_flow, '250750.0000');

    const ov = ok(await w.sessions.cfo.get(`/reports/overview?entityId=${entityId}&periodId=${period.id}&range=YTD`));
    assert.equal(ov.kpis.net_debt.value, '-510750.0000');
    assert.equal(ov.kpis.net_debt.previous, '-200000.0000');
    assert.equal(ov.cash_bridge.investing, '-60000.0000');
    assert.equal(ov.cash_bridge.net, '200000.0000');
    assert.equal(ov.working_capital_details.net_debt, '-510750.0000');
    assert.equal(ov.working_capital_details.dso, '55.2');
    assert.equal(ov.working_capital_details.dio, '23.5');
    assert.equal(ov.working_capital_details.dpo, '18.3');
    assert.equal(ov.working_capital_details.cash_conversion_cycle, '60.4');

    const sc = ok(await w.sessions.cfo.get(`/analysis/scores?entityId=${entityId}&periodId=${period.id}`));
    const score = (code: string) => sc.scores.find((s: any) => s.code === code);
    const comp = (s: any, key: string) => s.components.find((c: any) => c.key === key);
    assert.equal(score('ALTMAN_Z_DOUBLE_PRIME').value, '9.8310');
    assert.equal(comp(score('BENEISH_M'), 'depi').value, '1.4583');
    assert.equal(score('EARNINGS_QUALITY').status, 'COMPLETE');
    assert.equal(comp(score('EARNINGS_QUALITY'), 'accruals_ratio').value, '3.6517');
    assert.equal(score('GROWTH').status, 'COMPLETE');
    assert.equal(comp(score('GROWTH'), 'revenue').value, '38.2273');
    assert.equal(score('PIOTROSKI_F').tested, 6);
    assert.equal(score('PIOTROSKI_F').points, 4);
  });

  it('parses scientific notation figures and auto-maps Excel statements end to end', async () => {
    assert.equal(readAmount('-5.0000000000000044E-2'), '-0.050000000000000044');
    assert.equal(readAmount('9.0909090909090912E-2'), '0.090909090909090912');
    assert.equal(readAmount('1.5e6'), '1500000');

    const bsBook = toXlsx([{
      name: 'Balance Sheet',
      rows: [
        ['', '12/31/2014', '', '12/31/2015', '', '$ Change from 2014 to 2015'],
        ['Cash and cash equivalents', '400000', '', '600000', '', '200000'],
        ['Short-term investments', '900000', '', '900000', '', '0'],
        ['Accounts receivable', '180000', '', '230000', '', '50000'],
        ['Inventory', '20000', '', '45000', '', '25000'],
        ['Building we own, net of depreciation', '100000', '', '95000', '', '-5000'],
        ['Land', '15000', '', '25000', '', '10000'],
        ['Machine', '0', '', '50000', '', '50000'],
        ['Total Assets', '1615000', '', '1945000', '', '330000'],
        ['Accounts payable', '30000', '', '35000', '', '5000'],
        ['Short-term debt', '100000', '', '89250', '', '-10750'],
        ['Long-term debt', '1000000', '', '900000', '', '-100000'],
        ['Retained Earnings', '470000', '', '845750', '', '375750'],
        ['Common Shares', '15000', '', '75000', '', '60000'],
        ['Total Liabilities and Equity', '1615000', '', '1945000', '', '330000'],
      ],
    }]);
    const isBook = toXlsx([{
      name: 'Income Statement',
      rows: [
        ['', '12/31/2014', '', '12/31/2015', '', '% Change from 2014 to 2015'],
        ['REVENUE', '1100000', '', '1520500', '', '3.8227272727272727E-1'],
        ["Cost of Good Sold ('C.O.G.S')", '600000', '', '700000', '', '1.6666666666666666E-1'],
        ['GROSS PROFIT', '500000', '', '820500', '', '0.641'],
        ["Sales and Marketing ('S&M')", '100000', '', '120000', '', '0.2'],
        ["Research and Development ('R&D')", '50000', '', '60000', '', '0.2'],
        ["General and Administrative ('G&A')", '75000', '', '85000', '', '0.1333'],
        ['Interest', '55000', '', '49500', '', '-0.1'],
        ['Depreciation & Amortization', '5000', '', '5000', '', '0'],
        ['Taxes', '53750', '', '125250', '', '1.3302'],
        ["Net Profit (or 'Net Income')", '161250', '', '375750', '', '1.3302'],
        ['Shares', '100000', '', '100000', '', '0'],
        ["Earnings Per Share ('E.P.S.')", '1.6125', '', '3.7575', '', '1.3302'],
      ],
    }]);

    const admin = w.sessions.admin;
    ok(await admin.post('/entities', { name: 'Excel Suite Co', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'US_GAAP' }), 201);
    const xlsxEntityId = ok(await admin.get('/context')).entities.find((e: any) => e.name === 'Excel Suite Co').id;
    const impId = ok(await admin.post('/statement-imports', { entityId: xlsxEntityId, title: 'Excel Suite Upload' }), 201).id;
    const bsRes = ok(await admin.post(`/statement-imports/${impId}/files`, {
      kindCode: 'AUTO', fileName: 'Balance+Sheet+Example.xlsx', content: bsBook.toString('base64'), encoding: 'base64',
    }), 201);
    const isRes = ok(await admin.post(`/statement-imports/${impId}/files`, {
      kindCode: 'AUTO', fileName: 'Income+Statement+Example++.xlsx', content: isBook.toString('base64'), encoding: 'base64',
    }), 201);
    assert.deepEqual(bsRes.auto_map.unmatched, []);
    assert.deepEqual(isRes.auto_map.unmatched, []);
    ok(await admin.post(`/statement-imports/${impId}/confirm-mappings`, {}));
    const preview = ok(await admin.get(`/statement-imports/${impId}/preview`));
    assert.deepEqual(preview.problems, []);
  });
  it('shows each ratio on both bases, links it to the formula registry, and serves reporting scales (UI foundation)', async () => {
    const admin = w.sessions.admin;
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2015-12-31'`, [entityId]);
    const r = ok(await admin.get(`/analysis/ratios?entityId=${entityId}&periodId=${period.id}&view=ytd&compare=year&basis=default`));
    const ratio = (k: string) => r.ratios.find((x: any) => x.ratio_key === k);
    // Receivables turnover: 1,520,500 / 230,000 closing; / average of 180,000 and 230,000.
    assert.deepEqual([ratio('receivables_turnover').value_closing, ratio('receivables_turnover').value_average], ['6.6109', '7.4171']);
    assert.equal(ratio('gross_margin').value_average, null, 'a ratio of flows has no average basis');
    assert.equal(ratio('current_ratio').formula_id, 'RAT-LIQ-01');
    assert.equal(ratio('return_on_equity').formula_id, 'RAT-PRF-07', 'linked across the two names');
    assert.deepEqual(r.kpi_targets, [], 'no target is invented where the company set none');

    const scales = ok(await admin.get('/context')).reportingScales;
    assert.deepEqual(scales.map((s: any) => s.code), ['UNITS', 'THOUSANDS', 'LAKHS', 'MILLIONS', 'CRORES', 'BILLIONS']);
    assert.equal(scales.find((s: any) => s.code === 'CRORES').divisor, '10000000');
    ok(await admin.put(`/companies/${entityId}/assumptions`, { reporting_scale: 'lakhs' }));
    assert.equal(ok(await admin.get('/context')).entities.find((e: any) => e.id === entityId).reporting_scale, 'LAKHS');
    assert.equal((await admin.put(`/companies/${entityId}/assumptions`, { reporting_scale: 'BOGUS' })).status, 422);

    // The statements accept the twelve months to the period end, with the same ranges as the analysis reports.
    const ltm = ok(await admin.get(`/reports/income-statement?entityId=${entityId}&periodId=${period.id}&view=ltm&compare=year`));
    const ratiosLtm = ok(await admin.get(`/analysis/ratios?entityId=${entityId}&periodId=${period.id}&view=ltm&compare=year`));
    assert.deepEqual([ltm.current_range, ltm.comparative_range], [ratiosLtm.current_range, ratiosLtm.comparative_range]);
    assert.deepEqual([ltm.current_range.from, ltm.current_range.to], ['2015-01-01', '2015-12-31']);
  });

  it('gives each accounting area its general-ledger analysis, as the workbook does (A06, A08, A11-A14)', async () => {
    const admin = w.sessions.admin;
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND end_date = '2015-12-31'`, [entityId]);
    const { sections } = ok(await admin.get(`/analysis/ledger-sections?entityId=${entityId}&periodId=${period.id}&view=ytd&compare=year`));
    const row = (s: string, k: string) => sections[s].rows.find((r: any) => r.key === k);
    // A06: AP 35,000 / COGS 700,000 x 365 = 18.25 days. Turnover on average payables, as the ratio report computes it, so
    // the same ratio reads the same on both pages: 700,000 / ((30,000 + 35,000) / 2) = 21.54x.
    assert.deepEqual([row('payables', 'dpo').current, row('payables', 'ap_turnover').current], ['18.25', '21.54']);
    // Payments to suppliers balance the roll-forward: 30,000 + 725,000 purchases - 35,000 = 720,000.
    const payments = sections.payables.roll_forward.rows.find((r: any) => /payments/.test(r.label));
    assert.deepEqual([payments.amount, payments.source], ['-720000.0000', 'DERIVED']);
    // A08: DSO 230,000 / 1,520,500 x 365 = 55.21 days.
    assert.equal(row('receivables', 'dso').current, '55.21');
    // A11: capital expenditure = 170,000 - 115,000 + 5,000 depreciation = 60,000.
    assert.equal(row('fixed_assets', 'capex').current, '60000.0000');
    // A14: effective tax rate 125,250 / 501,000 = 25%.
    assert.equal(row('tax', 'etr').current, '25.00');
    // A13: operating leverage = EBIT growth 103.89% / revenue growth 38.23% = 2.72.
    assert.equal(row('expenses', 'dol').current, '2.72');
    for (const s of Object.values(sections) as any[]) assert.ok(s.missing.length, `${s.key} says what needs transaction records`);

    // The registers cannot speak for uploaded balances, and say so rather than "agrees to the ledger".
    const assets = ok(await admin.get(`/assets/reconciliation?entityId=${entityId}&asOf=2015-12-31`));
    assert.equal(assets.uncovered.reduce((n: number, u: any) => n + Number(u.balance), 0), 170000);
  });
});
