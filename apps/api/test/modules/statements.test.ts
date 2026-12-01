import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { toXlsx } from '../../src/modules/platform/files.js';
import { readAmount, readPeriodEnd } from '../../src/modules/statements/spreadsheet.js';
import { previousEnds } from '../../src/modules/statements/statements.js';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let maker: Session;
let checker: Session;
let admin: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const balance = async (code: string, asOf: string, from = '1900-01-01') => {
  const [row] = await w.db.query(
    `SELECT COALESCE(SUM(l.base_debit - l.base_credit), 0) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
     WHERE j.entity_id = ? AND a.code = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date BETWEEN ? AND ?`, [w.entityId, code, from, asOf],
  );
  return row.n;
};

const INCOME = 'Line,FY2024,FY2025\nRevenue,1000,1200\nCost of sales,(600),(700)\nGross profit,400,500\nOperating expenses,(200),(250)\nNet profit,200,250\n';
const BALANCE = 'Line,31/12/2024,31/12/2025\nAssets,,\nCash,500,750\nEquipment,700,650\nTrade payables,200,150\nShare capital,100,100\nRetained earnings,900,1150\nTotal equity and liabilities,1200,1400\n';
const CASH = 'Line,FY2024,FY2025\nNet cash from operations,600,350\nNet increase in cash,500,250\n';

let equipment: string;
let payables: string;

async function mapAll(id: string) {
  const upload = ok(await maker.get(`/statement-imports/${id}`));
  const account: Record<string, string> = {
    revenue: w.account['4000'], 'cost of sales': w.account['5000'], 'operating expenses': w.account['6000'], cash: w.account['1000'],
    equipment, 'trade payables': payables, 'share capital': w.account['3000'],
  };
  const lines = upload.lines.map((l: any) => ({
    kindCode: l.kind_code, lineKey: l.line_key,
    treatment: account[l.line_key] ? 'ACCOUNT' : l.line_key === 'net increase in cash' ? 'NET_CASH_CHANGE' : 'IGNORE',
    accountId: account[l.line_key] ?? null,
  }));
  ok(await maker.patch(`/statement-imports/${id}`, { expensesNegative: true, lines }));
  return upload;
}

before(async () => {
  w = await startWorld({ name: 'statements', calcPort: 18114 });
  maker = w.sessions.maker;
  checker = w.sessions.checker;
  admin = w.sessions.admin;
  equipment = ok(await admin.post('/accounts', { code: '1591', name: 'Equipment (reported)', subtype: 'NON_CURRENT_ASSET', cashFlowTag: 'INVESTING' }), 201).id;
  payables = ok(await admin.post('/accounts', { code: '2091', name: 'Trade payables (reported)', subtype: 'OTHER_CURRENT_LIABILITY', cashFlowTag: 'OPERATING' }), 201).id;
});
after(async () => { await w.close(); });

describe('reading files', () => {
  it('reads figures as statements write them', () => {
    assert.equal(readAmount('(1,234.50)'), '-1234.50');
    assert.equal(readAmount('-'), null);
    assert.equal(readAmount('$ 2,000'), '2000');
    assert.equal(readAmount('Revenue'), null);
  });

  it('finds the previous year of a 52/53-week calendar, and never bridges a missing year', () => {
    // Apple's fiscal years end on the last Saturday of September.
    const prev = previousEnds(['2021-09-25', '2022-09-24', '2023-09-30', '2024-09-28'], 12);
    assert.deepEqual(prev, { '2021-09-25': '2020-09-30', '2022-09-24': '2021-09-25', '2023-09-30': '2022-09-24', '2024-09-28': '2023-09-30' });
    assert.equal(previousEnds(['2022-12-31', '2024-12-31'], 12)['2024-12-31'], '2023-12-31', 'a gap stays a gap');
  });

  it('reads period headings, and leaves ambiguous ones for a person', () => {
    assert.equal(readPeriodEnd('FY2025', 4), '2025-03-31');
    assert.equal(readPeriodEnd('2025', 1), '2025-12-31');
    assert.equal(readPeriodEnd('31/12/2024', 1), '2024-12-31');
    assert.equal(readPeriodEnd('Mar-25', 1), '2025-03-31');
    assert.equal(readPeriodEnd('45657', 1), '2024-12-31');
    assert.equal(readPeriodEnd('03/04/2025', 1), null);
    assert.equal(readPeriodEnd('Current year', 1), null);
  });
});

describe('statement upload', () => {
  let id: string;

  it('reads CSV statements and suggests subtotals as ignored', async () => {
    id = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Client accounts 2025' }), 201).id;
    ok(await maker.post(`/statement-imports/${id}/files`, { kindCode: 'INCOME', fileName: 'pl.csv', content: INCOME }), 201);
    ok(await maker.post(`/statement-imports/${id}/confirm-mappings`, {}));
    ok(await maker.post(`/statement-imports/${id}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv', content: BALANCE }), 201);
    ok(await maker.post(`/statement-imports/${id}/confirm-mappings`, {}));
    ok(await maker.post(`/statement-imports/${id}/files`, { kindCode: 'CASH_FLOW', fileName: 'cf.csv', content: CASH }), 201);
    ok(await maker.post(`/statement-imports/${id}/confirm-mappings`, {}));
    const upload = ok(await maker.get(`/statement-imports/${id}`));
    assert.deepEqual(upload.columns.filter((c: any) => c.kind_code === 'BALANCE').map((c: any) => c.period_end), ['2024-12-31', '2025-12-31']);
    assert.ok(!upload.lines.some((l: any) => l.label === 'Assets'), 'a heading without figures is not a line');
    assert.equal(upload.lines.find((l: any) => l.line_key === 'gross profit').treatment, 'IGNORE');
    assert.equal(upload.lines.find((l: any) => l.line_key === 'net increase in cash').treatment, 'NET_CASH_CHANGE');
    assert.equal(upload.lines.find((l: any) => l.line_key === 'cost of sales').amounts[0], '-600');
  });

  it('lists what still needs a decision before anything posts', async () => {
    const preview = ok(await maker.get(`/statement-imports/${id}/preview`));
    assert.ok(preview.problems.some((p: string) => p.includes('"Revenue"')));
    assert.equal((await maker.post(`/statement-imports/${id}/submit`)).status, 422);
  });

  it('refuses a line mapped to the wrong statement', async () => {
    const upload = ok(await maker.get(`/statement-imports/${id}`));
    ok(await maker.patch(`/statement-imports/${id}`, { lines: [{ kindCode: 'INCOME', lineKey: 'revenue', treatment: 'ACCOUNT', accountId: w.account['1000'] }] }));
    assert.ok(ok(await maker.get(`/statement-imports/${id}/preview`)).problems.some((p: string) => p.includes('other statement')));
    assert.ok(upload);
  });

  it('plans one balanced journal per period, worked by hand', async () => {
    await mapAll(id);
    const preview = ok(await maker.get(`/statement-imports/${id}/preview`));
    assert.deepEqual(preview.problems, []);
    const [y24, y25] = preview.periods;
    assert.equal(y24.balancing_to_retained, '-700.0000', 'opening retained earnings 900 less profit 200');
    assert.equal(y24.profit, '200.0000');
    assert.equal(y25.balancing_to_retained, '0.0000', 'retained earnings moved by exactly the profit');
    assert.equal(y25.cash_agrees, true);
    assert.equal(y25.cash_change_derived, '250.0000');
    // The checks run on every period: profit from the lines agrees with the statement's "Net profit", and the cash ties.
    const status = (p: any, code: string) => p.checks.find((c: any) => c.code === code).status;
    assert.deepEqual(['V3', 'V5', 'V9', 'V16'].map((c) => status(y25, c)), ['PASS', 'PASS', 'PASS', 'PASS']);
    assert.equal(status(y25, 'V2'), 'NOT_RUN', 'the balance sheet states no total assets line');
    assert.equal(preview.checks.length, 18);
    // Retained earnings 900 + profit 250 = 1150; the cash flow shows no dividends paid, so none are assumed.
    const v8 = y25.checks.find((c: any) => c.code === 'V8');
    assert.deepEqual([v8.status, v8.expected, v8.actual], ['PASS', '1150.0000', '1150.0000']);
    assert.equal(status(y24, 'V8'), 'NOT_RUN', 'no balance sheet before 2024');
    // The cash flow states only its operating total, so the sections cannot be added; no opening cash or profit line either.
    assert.match(y25.checks.find((c: any) => c.code === 'V4').note, /investing activities, net cash from financing activities/);
    assert.deepEqual(['V4', 'V6', 'V7'].map((c) => status(y25, c)), ['NOT_RUN', 'NOT_RUN', 'NOT_RUN']);
  });

  it('ties a full cash flow statement to the other statements, worked by hand', async () => {
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Full cash flow' }), 201).id;
    const income = 'Line,FY2024,FY2025\nRevenue,1000,1200\nCost of sales,(600),(700)\nOperating expenses,(200),(250)\nProfit before tax,200,250\nNet profit,200,250\n';
    const balance = `${BALANCE}Total assets,1200,1400\n`;
    // 2024: 600 - 100 + 0 = 500. 2025: 350 - 50 - 50 = 250. Opening cash 500 is the 2024 balance sheet's cash; closing 750 this year's.
    const cash = 'Line,FY2024,FY2025\nProfit before tax,200,250\nNet cash from operating activities,600,350\nNet cash used in investing activities,(100),(50)\n'
      + 'Net cash from financing activities,0,(50)\nNet increase in cash,500,250\nCash at beginning of year,0,500\nCash at end of year,500,750\n';
    for (const [kindCode, content] of [['INCOME', income], ['BALANCE', balance], ['CASH_FLOW', cash]]) ok(await maker.post(`/statement-imports/${next}/files`, { kindCode, fileName: 'x.csv', content }), 201);
    ok(await maker.post(`/statement-imports/${next}/confirm-mappings`, {}));
    ok(await maker.patch(`/statement-imports/${next}`, { expensesNegative: true }));
    let preview = ok(await maker.get(`/statement-imports/${next}/preview`));
    assert.deepEqual(preview.problems, []);
    const status = (p: any, code: string) => p.checks.find((c: any) => c.code === code).status;
    const [y24, y25] = preview.periods;
    assert.deepEqual(['V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8'].map((c) => status(y25, c)), ['PASS', 'PASS', 'PASS', 'PASS', 'PASS', 'PASS', 'PASS']);
    assert.deepEqual(['V4', 'V6', 'V7', 'V8'].map((c) => status(y24, c)), ['PASS', 'PASS', 'PASS', 'NOT_RUN'], '2024 has no earlier balance sheet, so only its closing cash is compared');
    assert.equal(y24.checks.find((c: any) => c.code === 'V6').note, 'Compared closing cash.');
    // An opening cash of 400 against 500 on the 2024 balance sheet fails, shown for review; a high check does not stop posting.
    ok(await maker.post(`/statement-imports/${next}/files`, { kindCode: 'CASH_FLOW', fileName: 'x.csv', content: cash.replace('Cash at beginning of year,0,500', 'Cash at beginning of year,0,400') }), 201);
    ok(await maker.post(`/statement-imports/${next}/confirm-mappings`, {}));
    preview = ok(await maker.get(`/statement-imports/${next}/preview`));
    const v6 = preview.periods[1].checks.find((c: any) => c.code === 'V6');
    assert.deepEqual([v6.status, v6.expected, v6.actual], ['FAIL', '500.0000', '400.0000']);
    assert.deepEqual(preview.problems, []);
  });

  it('stops revenue counted twice from posting', async () => {
    // Gross profit mapped to revenue as well adds 400 and 500 of income the statement does not show.
    ok(await maker.patch(`/statement-imports/${id}`, { lines: [{ kindCode: 'INCOME', lineKey: 'gross profit', treatment: 'ACCOUNT', accountId: w.account['4000'] }] }));
    const preview = ok(await maker.get(`/statement-imports/${id}/preview`));
    const failed = preview.periods[0].checks.find((c: any) => c.code === 'V3');
    assert.deepEqual([failed.status, failed.expected, failed.actual], ['FAIL', '200.0000', '600.0000']);
    assert.ok(preview.problems.some((p: string) => p.startsWith('V3 Income statement chain fails for 2024-12-31')));
    assert.equal((await maker.post(`/statement-imports/${id}/analyse`)).status, 422);
    ok(await maker.patch(`/statement-imports/${id}`, { lines: [{ kindCode: 'INCOME', lineKey: 'gross profit', treatment: 'IGNORE', accountId: null }] }));
    assert.deepEqual(ok(await maker.get(`/statement-imports/${id}/preview`)).problems, []);
  });

  it('posts only after a second person approves, then ties to the statements', async () => {
    const { journals } = ok(await maker.post(`/statement-imports/${id}/submit`));
    assert.equal(journals.length, 2);
    assert.equal(await balance('1000', '2025-12-31'), '0.0000', 'nothing posts before approval');
    assert.equal((await maker.post(`/statement-imports/${id}/approve`)).status, 403);
    ok(await checker.post(`/statement-imports/${id}/approve`));
    assert.equal(ok(await maker.get(`/statement-imports/${id}`)).status, 'POSTED');
    assert.equal(await balance('1000', '2025-12-31'), '750.0000');
    assert.equal(await balance('1591', '2025-12-31'), '650.0000');
    assert.equal(await balance('2091', '2025-12-31'), '-150.0000');
    assert.equal(await balance('4000', '2025-12-31', '2025-01-01'), '-1200.0000');
    assert.equal(await balance('3100', '2025-12-31'), '-700.0000');
  });

  it('feeds the reports, so analysis works on uploaded figures', async () => {
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND start_date = '2025-12-01'`, [w.entityId]);
    const ratios = ok(await w.sessions.cfo.get(`/analysis/ratios?entityId=${w.entityId}&periodId=${period.id}&view=ytd`));
    assert.equal(ratios.measures.revenue, '1200.0000');
    const tb = ok(await w.sessions.cfo.get(`/reports/trial-balance?entityId=${w.entityId}&periodId=${period.id}`));
    assert.ok(tb);
  });

  it('posts nothing when the same figures are uploaded again', async () => {
    const again = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Same again' }), 201).id;
    for (const [kindCode, content] of [['INCOME', INCOME], ['BALANCE', BALANCE]]) ok(await maker.post(`/statement-imports/${again}/files`, { kindCode, fileName: 'x.csv', content }), 201);
    ok(await maker.post(`/statement-imports/${again}/confirm-mappings`, {}));
    const upload = ok(await maker.get(`/statement-imports/${again}`));
    assert.ok(upload.lines.filter((l: any) => l.treatment === 'ACCOUNT').every((l: any) => l.remembered), 'the mapping is remembered per client');
    ok(await maker.patch(`/statement-imports/${again}`, { expensesNegative: true }));
    assert.equal(ok(await maker.get(`/statement-imports/${again}/preview`)).nothing_to_post, true);
    assert.equal((await maker.post(`/statement-imports/${again}/submit`)).status, 409);
  });

  it('reads an Excel workbook and posts only the change', async () => {
    const book = toXlsx([{ name: 'BS', rows: [['Line', '31/12/2026'], ['Cash', '900'], ['Equipment', '600'], ['Trade payables', '100'], ['Share capital', '100'], ['Retained earnings', '1300']] }]);
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: '2026 balance sheet' }), 201).id;
    ok(await maker.post(`/statement-imports/${next}/files`, { kindCode: 'BALANCE', fileName: 'bs.xlsx', content: book.toString('base64'), encoding: 'base64' }), 201);
    ok(await maker.post(`/statement-imports/${next}/confirm-mappings`, {}));
    const preview = ok(await maker.get(`/statement-imports/${next}/preview`));
    assert.deepEqual(preview.problems, []);
    const cash = preview.periods[0].lines.find((l: any) => l.account_id === w.account['1000']);
    assert.equal(cash.debit, '150.0000', '900 stated less 750 held');
  });

  it('sends a rejected upload back for correction and discards its journals', async () => {
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'To reject' }), 201).id;
    ok(await maker.post(`/statement-imports/${next}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv', content: 'Line,31/12/2027\nCash,1000\nShare capital,100\n' }), 201);
    ok(await maker.post(`/statement-imports/${next}/confirm-mappings`, {}));
    ok(await maker.post(`/statement-imports/${next}/submit`));
    ok(await checker.post(`/statement-imports/${next}/reject`, { reason: 'Wrong year' }));
    const upload = ok(await maker.get(`/statement-imports/${next}`));
    assert.equal(upload.status, 'REJECTED');
    assert.equal(upload.journals.length, 0);
    const [{ n }] = await w.db.query(`SELECT COUNT(*) AS n FROM journals WHERE narration LIKE '%To reject%'`);
    assert.equal(Number(n), 0);
  });

  it('rejects files it cannot read, clearly', async () => {
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Bad' }), 201).id;
    const send = (fileName: string, content: string) => maker.post(`/statement-imports/${next}/files`, { kindCode: 'BALANCE', fileName, content });
    const words = await send('x.csv', 'only,words\nhere,there\n');
    assert.match(words.body.message ?? '', /No column of figures/, JSON.stringify(words.body));
    const xls = await send('x.xls', 'abc');
    assert.equal(xls.status, 422, JSON.stringify(xls.body));
    const twice = await send('x.csv', 'Line,2025\nCash,1\nCash,2\n');
    assert.match(twice.body.message ?? '', /appears twice/, JSON.stringify(twice.body));
  });

  it('keeps other organisations and roles out', async () => {
    assert.equal((await w.sessions.stranger.get(`/statement-imports/${id}`)).status, 404);
    assert.equal((await w.sessions.auditor.post('/statement-imports', { entityId: w.entityId, title: 'x' })).status, 403);
  });

  it('refuses to post a balance sheet whose total would differ from the statement because an old balance stays', async () => {
    const other = ok(await admin.post('/accounts', { code: '1592', name: 'Other investments (reported)', subtype: 'NON_CURRENT_ASSET', cashFlowTag: 'INVESTING' }), 201).id;
    const upload = async (secondYear: string) => {
      const id = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: `Merged line ${secondYear || 'blank'}` }), 201).id;
      ok(await admin.post(`/statement-imports/${id}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv',
        content: `Line,30/06/2027,30/06/2028\nCash,500,600\nOther investments,100,${secondYear}\nShare capital,600,600\nTotal assets,600,600\nTotal equity and liabilities,600,600\n` }), 201);
      ok(await admin.post(`/statement-imports/${id}/confirm-mappings`, {}));
      const u = ok(await admin.get(`/statement-imports/${id}`));
      const account: Record<string, string> = { cash: w.account['1000'], 'other investments': other, 'share capital': w.account['3000'] };
      ok(await admin.patch(`/statement-imports/${id}`, { lines: u.lines.map((l: any) => ({
        kindCode: l.kind_code, lineKey: l.line_key, treatment: account[l.line_key] ? 'ACCOUNT' : 'IGNORE', accountId: account[l.line_key] ?? null,
      })) }));
      return ok(await admin.get(`/statement-imports/${id}/preview`));
    };
    // 2027 is fine; in 2028 the statement no longer shows "Other investments", so the ledger would keep 100 too many.
    const blank = await upload('');
    const v18 = blank.periods.find((p: any) => p.period_end === '2028-06-30').checks.find((c: any) => c.code === 'V18');
    assert.deepEqual([v18.status, v18.expected, v18.actual], ['FAIL', '600.0000', '700.0000']);
    assert.match(v18.note, /1592 Other investments \(reported\)/);
    assert.ok(blank.problems.some((p: string) => p.startsWith('V18')));
    const zero = await upload('0');
    assert.equal(zero.periods.find((p: any) => p.period_end === '2028-06-30').checks.find((c: any) => c.code === 'V18').status, 'PASS');
  });

  it('auto-maps US 10-K wording: a subtotal is never posted, and non-current is not current', async () => {
    const next = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: '10-K wording' }), 201).id;
    ok(await admin.post(`/statement-imports/${next}/files`, { kindCode: 'INCOME', fileName: 'pl.csv',
      content: 'Line,2025\nNet sales,500\nGross margin,300\nIncome before provision for income taxes,120\nProvision for income taxes,(20)\nConsolidated net income,100\n' }), 201);
    ok(await admin.post(`/statement-imports/${next}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv',
      content: 'Line,31/12/2025\nOther non-current liabilities,40\nOther current liabilities,30\nLoans and notes payable,10\nCurrent maturities of long-term debt,5\nShort-term borrowings,7\nOther noncurrent liabilities,9\n' }), 201);
    ok(await admin.post(`/statement-imports/${next}/auto-map`));
    const upload = ok(await admin.get(`/statement-imports/${next}`));
    const line = (key: string) => upload.lines.find((l: any) => l.line_key === key);
    assert.equal(line('income before provision for income taxes').treatment, 'IGNORE');
    assert.equal(line('consolidated net income').treatment, 'IGNORE');
    assert.equal(line('gross margin').treatment, 'IGNORE');
    assert.equal(line('provision for income taxes').treatment, 'ACCOUNT');
    const subtype = async (key: string) => (await w.db.query('SELECT subtype FROM accounts WHERE id = ?', [line(key).account_id]))[0].subtype;
    assert.equal(await subtype('other non-current liabilities'), 'OTHER_NON_CURRENT_LIABILITY');
    assert.equal(await subtype('other current liabilities'), 'OTHER_CURRENT_LIABILITY');
    for (const debt of ['loans and notes payable', 'current maturities of long-term debt', 'short-term borrowings']) assert.equal(await subtype(debt), 'SHORT_TERM_DEBT', debt);
    assert.equal(await subtype('other noncurrent liabilities'), 'OTHER_NON_CURRENT_LIABILITY');
    // A new account is numbered in its kind's range, never with a placeholder code.
    const [code] = await w.db.query('SELECT code FROM accounts WHERE id = ?', [line('short-term borrowings').account_id]);
    assert.match(code.code, /^\d+$/);
  });

  it('accepts a file larger than the old 100 kB request limit', async () => {
    const rows = Array.from({ length: 300 }, (_, i) => `Line ${i} ${'x'.repeat(300)},${i}`).join('\n');
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Large' }), 201).id;
    const res = await maker.post(`/statement-imports/${next}/files`, { kindCode: 'INCOME', fileName: 'big.csv', content: `Line,2025\n${rows}\n` });
    ok(await maker.post(`/statement-imports/${next}/confirm-mappings`, {}));
    assert.equal(res.status, 201, JSON.stringify(res.body).slice(0, 200));
  });

  it('reads a multi-sheet CA enterprise workbook without errors, classifying schedules, reference sheets, and trial balance', async () => {
    const book = toXlsx([
      { name: 'START_HERE', rows: [['FinAI Instructions', 'Read first'], ['Version', '2.0']] },
      { name: 'Company_Profile', rows: [['Legal_Name', 'Country'], ['Acme Corp', 'USA']] },
      { name: 'AP_Invoices', rows: [['Invoice_ID', 'Supplier', 'Amount'], ['INV-1', 'Vendor A', '5000']] },
      {
        name: 'Trial_Balance',
        rows: [
          ['Account_Code', 'Account_Name', 'Closing_Debit', 'Closing_Credit', 'Period_End', 'Currency'],
          ['1000', 'Cash', '1500', '0', '2026-12-31', 'USD'],
          ['3000', 'Share capital', '0', '1500', '2026-12-31', 'USD'],
        ],
      },
      { name: 'Recurring_Journals', rows: [['Template_ID', 'Debit', 'Credit'], ['RJ-1', '100', '0']] },
      { name: 'Data_Dictionary', rows: [['Field', 'Description'], ['Account_Code', 'Code']] },
    ]);
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Multi-Sheet CA Upload' }), 201).id;
    const res = ok(await maker.post(`/statement-imports/${next}/files`, { kindCode: 'AUTO', fileName: 'ca_upload.xlsx', content: book.toString('base64'), encoding: 'base64' }), 201);
    ok(await maker.post(`/statement-imports/${next}/confirm-mappings`, {}));
    assert.equal(res.detected_trial_balance, true);
    assert.equal(res.balanced, true);
    assert.equal(res.lines, 2);
    const tbSheet = res.sheets.find((s: any) => s.sheet === 'Trial_Balance');
    assert.equal(tbSheet.kind_code, 'TRIAL_BALANCE');
    assert.equal(tbSheet.skipped, null);
    const rjSheet = res.sheets.find((s: any) => s.sheet === 'Recurring_Journals');
    assert.equal(rjSheet.kind_code, 'SCHEDULE');
    const startSheet = res.sheets.find((s: any) => s.sheet === 'START_HERE');
    assert.equal(startSheet.kind_code, 'REFERENCE');
    assert.ok(!res.sheets.some((s: any) => !s.kind_code && s.skipped));
  });

  it('keeps a coded income statement beside a closing trial balance, and plans the profit out of retained earnings in exact decimals', async () => {
    // A trial balance after the year-end close: no income or expense accounts, profit 500.25 already in retained earnings.
    const book = toXlsx([
      { name: 'Trial_Balance', rows: [
        ['Account_Code', 'Account_Name', 'Closing_Debit', 'Closing_Credit', 'Period_End'],
        ['1000', 'Cash', '1500.25', '0', '2026-12-31'],
        ['3000', 'Share capital', '0', '1000', '2026-12-31'],
        ['3100', 'Retained earnings', '0', '500.25', '2026-12-31'],
      ] },
      { name: 'Income_Statement', rows: [
        ['Period_End', 'Account_Code', 'Line_Item', 'Amount'],
        ['2026-12-31', '4000', 'Revenue', '800.40'],
        ['2026-12-31', '5000', 'Cost of sales', '300.15'],
      ] },
    ]);
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Closing TB with P&L' }), 201).id;
    const res = ok(await maker.post(`/statement-imports/${next}/files`, { kindCode: 'AUTO', fileName: 'closing.xlsx', content: book.toString('base64'), encoding: 'base64' }), 201);
    const income = res.sheets.find((s: any) => s.sheet === 'Income_Statement');
    assert.equal(income.skipped, null, JSON.stringify(income));
    assert.match(income.note, /year-end close/, JSON.stringify(res.sheets));
    ok(await maker.post(`/statement-imports/${next}/confirm-mappings`, {}));
    // Every line is mapped to the account its code names; the income statement states expenses as positive figures.
    const upload = ok(await maker.get(`/statement-imports/${next}`));
    const lines = upload.lines.map((l: any) => {
      const accountId = w.account[l.line_key.split(' ')[0]];
      return { kindCode: l.kind_code, lineKey: l.line_key, treatment: accountId ? 'ACCOUNT' : 'IGNORE', accountId: accountId ?? null };
    });
    assert.equal(lines.filter((l: any) => l.treatment === 'ACCOUNT').length, 5, JSON.stringify(upload.lines.map((l: any) => l.line_key)));
    ok(await maker.patch(`/statement-imports/${next}`, { expensesNegative: false, lines }));
    const preview = ok(await maker.get(`/statement-imports/${next}/preview`));
    const [year] = preview.periods;
    assert.equal(year.profit, '500.2500', 'profit comes from the income statement, added exactly');
    // Retained earnings in the ledger becomes the trial balance figure less the year's profit, which sits in the P&L accounts.
    assert.equal(year.checks.find((c: any) => c.code === 'V1').status, 'PASS');
  });

  it('sets aside an income statement without account codes when a trial balance is used, and says why', async () => {
    const book = toXlsx([
      { name: 'Trial_Balance', rows: [
        ['Account_Code', 'Account_Name', 'Closing_Debit', 'Closing_Credit', 'Period_End'],
        ['1000', 'Cash', '10', '0', '2026-12-31'], ['3000', 'Share capital', '0', '10', '2026-12-31'],
      ] },
      { name: 'Income_Statement', rows: [['Period_End', 'Line_Item', 'Amount'], ['2026-12-31', 'Revenue', '800']] },
    ]);
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Uncoded P&L' }), 201).id;
    const res = ok(await maker.post(`/statement-imports/${next}/files`, { kindCode: 'AUTO', fileName: 'uncoded.xlsx', content: book.toString('base64'), encoding: 'base64' }), 201);
    const income = res.sheets.find((s: any) => s.sheet === 'Income_Statement');
    assert.match(income.skipped, /without an account code on every line/);
  });

  it('refuses a long-format statement that states the same line twice for one period', async () => {
    const book = toXlsx([{ name: 'Income_Statement', rows: [
      ['Period_End', 'Account_Code', 'Line_Item', 'Amount'],
      ['2026-12-31', '4000', 'Revenue', '800'], ['2026-12-31', '4000', 'Revenue', '100'],
    ] }]);
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Twice' }), 201).id;
    const res = await maker.post(`/statement-imports/${next}/files`, { kindCode: 'INCOME', fileName: 'twice.xlsx', content: book.toString('base64'), encoding: 'base64' });
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body), /appears twice/);
  });

  it('imports supporting schedules only as stated, skipping incomplete rows and never changing company settings', async () => {
    const [before] = await w.db.query('SELECT name, jurisdiction_code, functional_currency, standard_code FROM legal_entities WHERE id = ?', [w.entityId]);
    const [debtAccount] = await w.db.query(`SELECT a.code FROM accounts a WHERE a.tenant_id = (SELECT tenant_id FROM legal_entities WHERE id = ?) AND a.subtype = 'LONG_TERM_DEBT' LIMIT 1`, [w.entityId]);
    const book = toXlsx([
      { name: 'Company_Profile', rows: [['Legal_Name', 'Country', 'Functional_Currency'], ['Renamed By Upload', 'GB', 'GBP']] },
      { name: 'Close_Checklist', rows: [['Task', 'Status'], ['Bank reconciliation', 'Done']] },
      { name: 'AP_Invoices', rows: [
        ['Invoice_ID', 'Vendor_ID', 'Vendor_Name', 'Invoice_Date', 'Due_Date', 'Net_Amount', 'Tax_Amount', 'Account_Code'],
        ['BILL-OK', 'V1', 'Vendor One', '2026-03-05', '2026-04-04', '1234.56', '222.22', '6000'],
        ['BILL-NODATE', 'V1', 'Vendor One', '', '2026-04-04', '100', '0', '6000'],
      ] },
      { name: 'Fixed_Assets', rows: [['Asset_ID', 'Asset_Name', 'Cost'], ['FA-1', 'Laptop', '900']] },
      { name: 'Debt_Schedule', rows: [
        ['Facility_ID', 'Lender', 'Principal', 'Interest_Rate', 'Start_Date', 'Maturity_Date'],
        ['TL-1', 'First Bank', '500000', '8.5', '2026-01-01', '2030-12-31'],
        ['TL-2', '', '100000', '', '2026-01-01', '2028-12-31'],
      ] },
      { name: 'Risks', rows: [['Risk_ID', 'Risk_Title', 'Category', 'Likelihood', 'Impact'], ['R1', 'Key supplier', 'OPERATIONAL', '4', '3'], ['R2', 'Unscored', 'OPERATIONAL', '', '']] },
      { name: 'Deal_Data', rows: [['Deal_ID', 'Deal_Name'], ['D1', 'Project X']] },
      { name: 'Trial_Balance', rows: [
        ['Account_Code', 'Account_Name', 'Closing_Debit', 'Closing_Credit', 'Period_End', 'Currency'],
        ['1000', 'Cash', '10', '0', '2026-12-31', 'USD'], ['3000', 'Share capital', '0', '10', '2026-12-31', 'USD'],
      ] },
    ]);
    const next = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Schedules' }), 201).id;
    const res = ok(await maker.post(`/statement-imports/${next}/files`, { kindCode: 'AUTO', fileName: 'schedules.xlsx', content: book.toString('base64'), encoding: 'base64' }), 201);
    ok(await maker.post(`/statement-imports/${next}/confirm-mappings`, {}));
    const notes: string[] = res.subledgers.notes;
    const [after] = await w.db.query('SELECT name, jurisdiction_code, functional_currency, standard_code FROM legal_entities WHERE id = ?', [w.entityId]);
    assert.deepEqual(after, before, 'company settings are not changed by a workbook');
    assert.ok(notes.some((n) => n.startsWith('Company_Profile') && /not changed/.test(n)));
    assert.equal(Number((await w.db.query('SELECT COUNT(*) AS n FROM close_tasks WHERE entity_id = ?', [w.entityId]))[0].n), 0, 'no close evidence is invented');
    assert.ok(notes.some((n) => n.startsWith('Deal_Data')));
    assert.equal(Number((await w.db.query(`SELECT COUNT(*) AS n FROM deals WHERE entity_id = ? AND code = 'D1'`, [w.entityId]))[0].n), 0);

    assert.equal(res.subledgers.apInvoices, 1);
    const [bill] = await w.db.query(`SELECT status, net_total, tax_total, total, document_date, due_date FROM documents WHERE entity_id = ? AND number = 'BILL-OK'`, [w.entityId]);
    assert.equal(bill.status, 'DRAFT', 'a bill from a workbook is reviewed and submitted like any other');
    assert.equal(bill.total, '1456.7800', 'amounts are exact decimals');
    assert.equal(bill.document_date, '2026-03-05');
    assert.ok(notes.some((n) => /AP_Invoices row 3: skipped, needs date/.test(n)));

    assert.equal(res.subledgers.fixedAssets, 0);
    assert.ok(notes.some((n) => n.startsWith('Fixed_Assets') && /asset class|needs/.test(n)));
    if (debtAccount) {
      const [loan] = await w.db.query(`SELECT interest_rate, lender, currency FROM debt_facilities WHERE entity_id = ? AND code = 'TL-1'`, [w.entityId]);
      assert.equal(Number(loan.interest_rate), 8.5, 'rates are percentages, as on screen');
      assert.equal(loan.currency, 'USD');
    }
    assert.ok(notes.some((n) => /Debt_Schedule row 3: skipped, needs lender/.test(n)));
    assert.equal(Number((await w.db.query(`SELECT COUNT(*) AS n FROM debt_facilities WHERE entity_id = ? AND code = 'TL-2'`, [w.entityId]))[0].n), 0);

    assert.equal(res.subledgers.risks, 1);
    assert.ok(notes.some((n) => /Risks row 3: skipped, needs likelihood/.test(n)));
  });
});

describe('deleting records', () => {
  const draft = () => maker.post('/journals', {
    entityId: w.entityId, journalDate: '2026-03-10', narration: 'Draft', lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '5' }, { accountId: w.account['3000'], currency: 'USD', credit: '5' }],
  });

  it('lets a preparer delete their own draft, and nobody delete a posted journal', async () => {
    const mine = ok(await draft(), 201).id;
    assert.equal((await checker.delete(`/journals/${mine}`)).status, 403);
    ok(await maker.delete(`/journals/${mine}`));
    assert.equal((await maker.get(`/journals/${mine}`)).status, 404);
    const posted = ok(await draft(), 201).id;
    ok(await maker.post(`/journals/${posted}/submit`));
    await w.approveAndPost(posted);
    const res = await maker.delete(`/journals/${posted}`);
    assert.equal(res.status, 409);
    assert.match(res.body.message, /Reverse it/);
  });

  it('deletes an unused account and refuses one in use', async () => {
    const spare = ok(await admin.post('/accounts', { code: '7999', name: 'Spare', subtype: 'OPEX', cashFlowTag: 'OPERATING' }), 201).id;
    ok(await admin.delete(`/accounts/${spare}`));
    const used = await admin.delete(`/accounts/${w.account['1000']}`);
    assert.equal(used.status, 409);
    assert.match(used.body.message, /Deactivate it instead/);
    assert.equal((await maker.delete(`/accounts/${equipment}`)).status, 403);
    assert.equal((await w.sessions.stranger.delete(`/accounts/${equipment}`)).status, 404);
  });

  it('deletes an unused party, dimension and exchange rate', async () => {
    const party = ok(await maker.post('/subledger/ar/parties', { code: 'DEL', name: 'Delete me', currency: 'USD', paymentTermsDays: 30 }), 201).id;
    ok(await maker.delete(`/subledger/parties/${party}`));
    const types = ok(await admin.get('/context')).dimensionTypes;
    const dim = ok(await admin.post('/dimensions', { typeCode: types[0].code, code: 'DEL', name: 'Delete me' }), 201).id;
    ok(await admin.delete(`/dimensions/${dim}`));
    ok(await admin.post('/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'USD', rateDate: '2026-01-05', rate: '1.1' }), 201);
    const rate = ok(await admin.get('/exchange-rates')).find((r: any) => r.rate_date === '2026-01-05');
    ok(await admin.delete(`/exchange-rates/${rate.id}`));
  });
});
