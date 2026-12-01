import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { toXlsx } from '../../src/modules/platform/files.js';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let admin: Session;
let checker: Session;
let upload: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

// A customer's file exactly as sent: codes and names of its own chart, debit and credit columns, a period and a currency.
const TB = `Standard Account Code,Standard Account Name,Debit Amount,Credit Amount,Period,Currency
1010,Cash and Cash Equivalents,450000.00,0.00,FY 2024,USD
1030,Accounts Receivable,520000.00,0.00,FY 2024,USD
1050,Inventory,380000.00,0.00,FY 2024,USD
1510,"Property, Plant & Equipment",1850000.00,0.00,FY 2024,USD
1520,Accumulated Depreciation,0.00,420000.00,FY 2024,USD
1610,Intangible Assets & Goodwill,600000.00,0.00,FY 2024,USD
2010,Accounts Payable,0.00,340000.00,FY 2024,USD
2020,Short-Term Debt & Current Portion of LTD,0.00,150000.00,FY 2024,USD
2030,Accrued Expenses & Other Current Liabilities,0.00,95000.00,FY 2024,USD
2510,Long-Term Debt,0.00,850000.00,FY 2024,USD
3010,Common Stock & Share Capital,0.00,1000000.00,FY 2024,USD
3030,Retained Earnings,0.00,630000.00,FY 2024,USD
4010,Gross Revenue,0.00,3200000.00,FY 2024,USD
4020,Sales Returns & Discounts,50000.00,0.00,FY 2024,USD
5010,Cost of Goods Sold - Materials,1250000.00,0.00,FY 2024,USD
5020,Cost of Goods Sold - Direct Labour,450000.00,0.00,FY 2024,USD
6010,Salaries & Employee Benefits,520000.00,0.00,FY 2024,USD
6020,Sales & Marketing,180000.00,0.00,FY 2024,USD
6050,Rent & Facilities,95000.00,0.00,FY 2024,USD
6060,Depreciation & Amortisation Expense,110000.00,0.00,FY 2024,USD
8010,Interest & Finance Costs,65000.00,0.00,FY 2024,USD
9010,Income Tax Expense,165000.00,0.00,FY 2024,USD
`;

const accountOf = async (label: string) => {
  const view = ok(await admin.get(`/statement-imports/${upload}`));
  const line = view.lines.find((l: any) => l.label === label);
  const [row] = await w.db.query('SELECT code, subtype FROM accounts WHERE id = ?', [line.account_id]);
  return { treatment: line.treatment, ...row };
};

before(async () => {
  w = await startWorld({ name: 'trial_balance', calcPort: 18122 });
  admin = w.sessions.admin;
  checker = w.sessions.checker;
});
after(async () => { await w.close(); });

describe('uploading a trial balance', () => {
  it('reads a trial balance whatever statement was chosen, and maps every line', async () => {
    upload = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'FY 2024 trial balance' }), 201).id;
    const read = ok(await admin.post(`/statement-imports/${upload}/files`, { kindCode: 'INCOME', fileName: 'finai_standard_trial_balance.csv', content: TB }), 201);
    ok(await admin.post(`/statement-imports/${upload}/confirm-mappings`, {}));
    assert.equal(read.kind_code, 'TRIAL_BALANCE');
    assert.equal(read.detected_trial_balance, true);
    assert.equal(read.lines, 22);
    assert.equal(read.columns, 1);
    assert.equal(read.balanced, true);
    assert.deepEqual(read.auto_map.unmatched, [], 'nothing left to choose');
    assert.equal(read.auto_map.mapped, 22);
    const view = ok(await admin.get(`/statement-imports/${upload}`));
    assert.equal(view.columns[0].heading, 'FY 2024');
    assert.equal(view.columns[0].period_end, '2024-12-31');
    assert.equal(view.lines.find((l: any) => l.label === '4010 Gross Revenue').amounts[0], '-3200000.0000', 'a credit balance is negative');
  });

  it('classifies each line by what it is, not by a code that means something else here', async () => {
    assert.equal((await accountOf('6020 Sales & Marketing')).subtype, 'OPEX');
    assert.equal((await accountOf('4020 Sales Returns & Discounts')).subtype, 'REVENUE');
    assert.equal((await accountOf('1520 Accumulated Depreciation')).subtype, 'NON_CURRENT_ASSET');
    assert.equal((await accountOf('6060 Depreciation & Amortisation Expense')).subtype, 'DEPRECIATION');
    assert.equal((await accountOf('2020 Short-Term Debt & Current Portion of LTD')).subtype, 'SHORT_TERM_DEBT');
    const salaries = await accountOf('6010 Salaries & Employee Benefits');
    assert.equal(salaries.subtype, 'OPEX');
    assert.notEqual(salaries.code, '6010', 'the chart already uses 6010 for a project control account, so a new account takes another code');
    assert.equal((await accountOf('3030 Retained Earnings')).code, '3100', 'retained earnings goes to the company account for it');
    assert.equal((await accountOf('1050 Inventory')).code, '1200', 'an account of the same name is reused');
  });

  it('previews one balanced journal with no problems, and posts after approval', async () => {
    const preview = ok(await admin.get(`/statement-imports/${upload}/preview`));
    assert.deepEqual(preview.problems, []);
    assert.equal(preview.periods.length, 1);
    assert.equal(preview.periods[0].balancing_to_retained, '0.0000', 'a balanced trial balance needs nothing from retained earnings');
    assert.equal(preview.periods[0].profit, '315000.0000');
    ok(await admin.post(`/statement-imports/${upload}/submit`));
    ok(await checker.post(`/statement-imports/${upload}/approve`));
    const [cash] = await w.db.query(
      `SELECT SUM(l.base_debit - l.base_credit) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
       WHERE j.entity_id = ? AND a.code = '1010' AND j.status = 'POSTED'`, [w.entityId],
    );
    assert.equal(cash.n, '450000.0000');
  });

  it('remembers the mapping, so the next upload of the same lines needs nothing', async () => {
    const next = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'Again' }), 201).id;
    const read = ok(await admin.post(`/statement-imports/${next}/files`, { kindCode: 'TRIAL_BALANCE', fileName: 'tb.csv', content: TB }), 201);
    ok(await admin.post(`/statement-imports/${next}/confirm-mappings`, {}));
    assert.equal(read.auto_map.mapped, 0, 'already saved for this company');
    assert.equal(read.auto_map.created.length, 0);
    assert.ok(ok(await admin.get(`/statement-imports/${next}`)).lines.every((l: any) => l.treatment && l.remembered));
    assert.equal(ok(await admin.get(`/statement-imports/${next}/preview`)).nothing_to_post, true, 'the same figures post nothing again');
  });

  it('analyses: posts straight away when the organisation does not require approval of uploads', async () => {
    const next = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'Corrected' }), 201).id;
    const corrected = TB.replace('1010,Cash and Cash Equivalents,450000.00', '1010,Cash and Cash Equivalents,460000.00').replace('4010,Gross Revenue,0.00,3200000.00', '4010,Gross Revenue,0.00,3210000.00');
    ok(await admin.post(`/statement-imports/${next}/files`, { kindCode: 'TRIAL_BALANCE', fileName: 'tb.csv', content: corrected }), 201);
    ok(await admin.post(`/statement-imports/${next}/confirm-mappings`, {}));
    const done = ok(await admin.post(`/statement-imports/${next}/analyse`));
    assert.equal(done.status, 'POSTED');
    assert.equal(done.posted, 1);
    assert.equal(ok(await admin.get(`/statement-imports/${next}`)).status, 'POSTED');
    const [journal] = await w.db.query(`SELECT j.status, j.approved_by, j.posted_by FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ?`, [next]);
    assert.equal(journal.status, 'POSTED');
    assert.equal(journal.approved_by, null, 'nobody approved it, and the record says so');
    const [trail] = await w.db.query(`SELECT detail FROM audit_log WHERE action = 'journal.posted_without_approval' ORDER BY seq DESC LIMIT 1`);
    assert.match(trail.detail, /does not require approval/);
    const [cash] = await w.db.query(
      `SELECT SUM(l.base_debit - l.base_credit) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id WHERE j.entity_id = ? AND a.code = '1010' AND j.status = 'POSTED'`, [w.entityId],
    );
    assert.equal(cash.n, '460000.0000', 'only the change was posted');
    const again = ok(await admin.post(`/statement-imports/${next}/analyse`));
    assert.deepEqual([again.status, again.posted, again.already_held], ['POSTED', 0, true], 'analysing again only shows the results');
  });

  it('waits for a second person when the organisation asks for approval of uploads', async () => {
    ok(await admin.patch('/org/settings', { uploadApprovalRequired: true }));
    const next = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'Needs approval' }), 201).id;
    const changed = TB.replace('1010,Cash and Cash Equivalents,450000.00', '1010,Cash and Cash Equivalents,470000.00').replace('4010,Gross Revenue,0.00,3200000.00', '4010,Gross Revenue,0.00,3220000.00');
    ok(await admin.post(`/statement-imports/${next}/files`, { kindCode: 'TRIAL_BALANCE', fileName: 'tb.csv', content: changed }), 201);
    ok(await admin.post(`/statement-imports/${next}/confirm-mappings`, {}));
    assert.equal(ok(await admin.get(`/statement-imports/${next}`)).approval_required, true);
    const sent = ok(await admin.post(`/statement-imports/${next}/analyse`));
    assert.equal(sent.status, 'SUBMITTED');
    assert.equal(sent.approval_required, true);
    const [journal] = await w.db.query(`SELECT j.status FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ?`, [next]);
    assert.equal(journal.status, 'PENDING_APPROVAL');
    ok(await admin.patch('/org/settings', { uploadApprovalRequired: false }));
    const posted = ok(await admin.post(`/statement-imports/${next}/analyse`));
    assert.deepEqual([posted.status, posted.posted], ['POSTED', 1], 'once approval is no longer required, Analyse posts what was waiting');
    const [after] = await w.db.query(`SELECT j.status, j.approved_by FROM statement_import_journals x JOIN journals j ON j.id = x.journal_id WHERE x.import_id = ?`, [next]);
    assert.deepEqual([after.status, after.approved_by], ['POSTED', null]);
  });

  it('never posts a waiting upload from a stale plan, so figures posted since are not counted twice', async () => {
    const figures = TB.replace('1010,Cash and Cash Equivalents,450000.00', '1010,Cash and Cash Equivalents,480000.00').replace('4010,Gross Revenue,0.00,3200000.00', '4010,Gross Revenue,0.00,3230000.00');
    ok(await admin.patch('/org/settings', { uploadApprovalRequired: true }));
    const waiting = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'Waiting' }), 201).id;
    ok(await admin.post(`/statement-imports/${waiting}/files`, { kindCode: 'TRIAL_BALANCE', fileName: 'tb.csv', content: figures }), 201);
    ok(await admin.post(`/statement-imports/${waiting}/confirm-mappings`, {}));
    assert.equal(ok(await admin.post(`/statement-imports/${waiting}/analyse`)).status, 'SUBMITTED');
    ok(await admin.patch('/org/settings', { uploadApprovalRequired: false }));
    const same = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'Same figures' }), 201).id;
    ok(await admin.post(`/statement-imports/${same}/files`, { kindCode: 'TRIAL_BALANCE', fileName: 'tb.csv', content: figures }), 201);
    ok(await admin.post(`/statement-imports/${same}/confirm-mappings`, {}));
    assert.equal(ok(await admin.post(`/statement-imports/${same}/analyse`)).status, 'POSTED');
    const late = ok(await admin.post(`/statement-imports/${waiting}/analyse`));
    assert.equal(late.posted, 0, 'the figures are already in the ledger');
    assert.equal(late.already_held, true);
    const [cash] = await w.db.query(
      `SELECT SUM(l.base_debit - l.base_credit) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id WHERE j.entity_id = ? AND a.code = '1010' AND j.status = 'POSTED'`, [w.entityId],
    );
    assert.equal(cash.n, '480000.0000', 'cash as stated, not doubled');
    const pending = await w.db.query(`SELECT COUNT(*) AS n FROM journals WHERE entity_id = ? AND source = 'STATEMENT_IMPORT' AND status = 'PENDING_APPROVAL'`, [w.entityId]);
    assert.equal(Number(pending[0].n), 0, 'the stale journal was withdrawn');
  });

  it('gives a line without a code the next number among accounts of its kind', async () => {
    const next = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'Statement without codes' }), 201).id;
    const read = ok(await admin.post(`/statement-imports/${next}/files`, { kindCode: 'INCOME', fileName: 'pl.csv', content: 'Line,FY2025\nConsulting revenue,1000\nTotal revenue,1000\n' }), 201);
    ok(await admin.post(`/statement-imports/${next}/confirm-mappings`, {}));
    assert.equal(read.kind_code, 'INCOME');
    const created = read.auto_map.created.find((c: any) => c.name === 'Consulting revenue');
    assert.ok(created, JSON.stringify(read.auto_map));
    const [max] = await w.db.query(`SELECT MAX(CAST(code AS UNSIGNED)) AS n FROM accounts WHERE subtype = 'REVENUE' AND code REGEXP '^[0-9]+$' AND code <> ?`, [created.code]);
    assert.equal(Number(created.code), Number(max.n) + 1);
    assert.equal(ok(await admin.get(`/statement-imports/${next}`)).lines.find((l: any) => l.label === 'Total revenue').treatment, 'IGNORE', 'subtotals are ignored');
  });

  it('refuses to post a trial balance in another currency, saying why', async () => {
    // The file is read so a person can see what it holds; its currency is a problem that stops posting (validation
    // errors become preview problems), never a figure that reaches a ledger kept in another currency.
    const jpy = ok(await admin.post('/statement-imports', { entityId: w.jpyEntityId, title: 'Wrong currency' }), 201).id;
    ok(await admin.post(`/statement-imports/${jpy}/files`, { kindCode: 'TRIAL_BALANCE', fileName: 'tb.csv', content: TB }), 201);
    ok(await admin.post(`/statement-imports/${jpy}/confirm-mappings`, {}));
    const preview = ok(await admin.get(`/statement-imports/${jpy}/preview`));
    assert.ok(preview.problems.some((p: string) => /stated in USD, but .* keeps its books in JPY/.test(p)), JSON.stringify(preview.problems));
    const refused = await admin.post(`/statement-imports/${jpy}/submit`, {});
    assert.equal(refused.status, 422);
    assert.match(refused.body.message, /stated in USD, but .* keeps its books in JPY/);
  });
});

describe('reading workbooks and several files', () => {
  const base64 = (sheets: { name: string; rows: unknown[][] }[]) => toXlsx(sheets).toString('base64');

  it('reads every sheet of a workbook, tells the statements apart and skips a cover page', async () => {
    const id = ok(await admin.post('/statement-imports', { entityId: w.jpyEntityId, title: 'Workbook' }), 201).id;
    const content = base64([
      { name: 'Cover', rows: [['Sample KK annual report'], ['Prepared by the finance team']] },
      { name: 'Profit and loss', rows: [['Line', 'FY2024', 'FY2025'], ['Revenue', '9000', '10000'], ['Operating expenses', '6000', '7000'], ['Net profit', '3000', '3000']] },
      { name: 'Balance sheet', rows: [['Line', 'FY2025'], ['Cash', '20000'], ['Share capital', '5000'], ['Retained earnings', '15000']] },
    ]);
    const read = ok(await admin.post(`/statement-imports/${id}/files`, { kindCode: 'AUTO', fileName: 'report.xlsx', content, encoding: 'base64' }), 201);
    ok(await admin.post(`/statement-imports/${id}/confirm-mappings`, {}));
    const by = (sheet: string) => read.sheets.find((x: any) => x.sheet === sheet);
    assert.equal(by('Profit and loss').kind_code, 'INCOME');
    assert.equal(by('Profit and loss').columns, 2);
    assert.equal(by('Balance sheet').kind_code, 'BALANCE');
    assert.ok(by('Cover').skipped, 'a sheet without figures is skipped, not fatal');
    assert.deepEqual(read.auto_map.unmatched, []);
  });

  it('adds an earlier year from a second file beside the first, and replaces a year sent again', async () => {
    const [{ id }] = (await w.db.query(`SELECT id FROM statement_imports WHERE title = 'Workbook'`));
    ok(await admin.post(`/statement-imports/${id}/files`, { kindCode: 'AUTO', fileName: 'income-2023.csv', content: 'Income statement,FY2023\nRevenue,8000\nOperating expenses,5000\n' }), 201);
    ok(await admin.post(`/statement-imports/${id}/confirm-mappings`, {}));
    ok(await admin.post(`/statement-imports/${id}/files`, { kindCode: 'AUTO', fileName: 'income-2025-restated.csv', content: 'Income statement,FY2025\nRevenue,10500\nOperating expenses,7000\n' }), 201);
    ok(await admin.post(`/statement-imports/${id}/confirm-mappings`, {}));
    const view = ok(await admin.get(`/statement-imports/${id}`));
    const income = view.columns.filter((c: any) => c.kind_code === 'INCOME').map((c: any) => c.heading);
    assert.deepEqual(income.sort(), ['FY2023', 'FY2024', 'FY2025']);
    const revenue = view.lines.find((l: any) => l.kind_code === 'INCOME' && l.label === 'Revenue');
    const col = (h: string) => view.columns.find((c: any) => c.kind_code === 'INCOME' && c.heading === h).column_no;
    assert.equal(revenue.amounts[col('FY2025')], '10500', 'the year sent again replaces the earlier figures');
    assert.equal(revenue.amounts[col('FY2023')], '8000');
    const netProfit = view.lines.find((l: any) => l.kind_code === 'INCOME' && l.label === 'Net profit');
    assert.equal(netProfit.amounts[col('FY2025')], null, 'a line the new figures leave out is cleared for that year');
    assert.deepEqual(ok(await admin.get(`/statement-imports/${id}/preview`)).problems, []);
  });

  it('merges trial balance sheets for several years into one', async () => {
    const id = ok(await admin.post('/statement-imports', { entityId: w.jpyEntityId, title: 'Two years' }), 201).id;
    const tb = (year: string, cash: string) => [['Account code', 'Account name', 'Debit', 'Credit', 'Period'], ['1010', 'Cash at bank', cash, '0', year], ['3010', 'Share capital', '0', cash, year]];
    const content = base64([{ name: 'TB 2024', rows: tb('FY 2024', '700') }, { name: 'TB 2025', rows: tb('FY 2025', '900') }]);
    const read = ok(await admin.post(`/statement-imports/${id}/files`, { kindCode: 'AUTO', fileName: 'tb.xlsx', content, encoding: 'base64' }), 201);
    ok(await admin.post(`/statement-imports/${id}/confirm-mappings`, {}));
    assert.equal(read.detected_trial_balance, true);
    const view = ok(await admin.get(`/statement-imports/${id}`));
    assert.deepEqual(view.columns.map((c: any) => c.heading), ['FY 2024', 'FY 2025']);
    assert.deepEqual(view.lines.find((l: any) => l.label === '1010 Cash at bank').amounts, ['700.0000', '900.0000']);
  });

  it('posts only real lines from a summary of headline figures, never its subtotals or settings', async () => {
    const id = ok(await admin.post('/statement-imports', { entityId: w.jpyEntityId, title: 'Summary' }), 201).id;
    const content = ['Metric,FY 2024', 'Dataset Version,1', 'FX Translation Rate,1', 'Gross Revenue,315000', 'Net Operating Revenue,190000', 'Operating Profit (EBITDA),99500', 'Operating Income (EBIT),76500', 'Net Income (PAT),33800'].join('\n');
    ok(await admin.post(`/statement-imports/${id}/files`, { kindCode: 'INCOME', fileName: 'summary.csv', content }), 201);
    ok(await admin.post(`/statement-imports/${id}/confirm-mappings`, {}));
    const lines = ok(await admin.get(`/statement-imports/${id}`)).lines;
    const treatment = (label: string) => lines.find((l: any) => l.label === label).treatment;
    assert.equal(treatment('Gross Revenue'), 'ACCOUNT');
    for (const label of ['Dataset Version', 'FX Translation Rate', 'Net Operating Revenue', 'Operating Profit (EBITDA)', 'Operating Income (EBIT)', 'Net Income (PAT)']) {
      assert.equal(treatment(label), 'IGNORE', label);
    }
  });
});
