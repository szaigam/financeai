import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { ConnectorsService } from '../../src/modules/connectors/connectors.js';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let admin: Session;
let checker: Session;
let mock: Server;
let base: string;
const calls: string[] = [];
const outage = new Set<string>();

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const body = (req: IncomingMessage) => new Promise<string>((resolve) => {
  let data = '';
  req.on('data', (c) => { data += c; });
  req.on('end', () => resolve(data));
});

// Shapes follow each vendor's published API: Zoho Books v3, Google Sheets v4, SAP OData V2, Tally XML.
const zohoAccounts = [
  { account_id: '9001', account_code: 'Z1000', account_name: 'Zoho Bank', account_type: 'bank', last_modified_time: '2026-01-01T10:00:00+0000' },
  { account_id: '9002', account_code: 'Z4000', account_name: 'Zoho Sales', account_type: 'income', last_modified_time: '2026-01-02T10:00:00+0000' },
  { account_id: '9003', account_code: 'Z6000', account_name: 'Zoho Rent', account_type: 'expense', last_modified_time: '2026-01-03T10:00:00+0000' },
];
const tallyLedgers = `<ENVELOPE><BODY><DATA><COLLECTION>
  <LEDGER NAME="Tally Cash"><PARENT>Cash-in-Hand</PARENT><GUID>g-1</GUID><ALTERID>11</ALTERID></LEDGER>
  <LEDGER NAME="Acme &amp; Sons"><PARENT>Sundry Debtors</PARENT><GUID>g-2</GUID><ALTERID>12</ALTERID><CURRENCYNAME>USD</CURRENCYNAME></LEDGER>
</COLLECTION></DATA></BODY></ENVELOPE>`;
const tallyVouchers = `<ENVELOPE><BODY><DATA><COLLECTION>
  <VOUCHER><DATE>20260310</DATE><VOUCHERNUMBER>T-7</VOUCHERNUMBER><VOUCHERTYPENAME>Journal</VOUCHERTYPENAME><NARRATION>Tally journal</NARRATION><GUID>v-1</GUID><ALTERID>40</ALTERID>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Rent</LEDGERNAME><AMOUNT>-250.00</AMOUNT></ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>Bank</LEDGERNAME><AMOUNT>250.00</AMOUNT></ALLLEDGERENTRIES.LIST>
  </VOUCHER></COLLECTION></DATA></BODY></ENVELOPE>`;

async function handle(req: IncomingMessage) {
  const url = new URL(req.url!, base);
  calls.push(`${req.method} ${url.pathname}`);
  if (outage.has(url.pathname)) return { status: 503, body: 'down for maintenance' };
  const payload = await body(req);
  if (url.pathname === '/oauth/v2/token' || url.pathname === '/google/token') {
    const form = new URLSearchParams(payload);
    if (form.get('refresh_token') !== 'good-refresh') return { status: 400, body: JSON.stringify({ error: 'invalid_code' }) };
    return { status: 200, body: JSON.stringify({ access_token: 'access-1', expires_in: 3600 }) };
  }
  if (url.pathname.startsWith('/books/v3/')) {
    if (req.headers.authorization !== 'Zoho-oauthtoken access-1') return { status: 401, body: '{"code":57,"message":"not authorised"}' };
    const resource = url.pathname.slice('/books/v3/'.length);
    if (resource === 'organizations') return { status: 200, body: JSON.stringify({ code: 0, organizations: [{ organization_id: '555', name: 'Zoho Test Org' }] }) };
    if (url.searchParams.get('organization_id') !== '555') return { status: 400, body: '{"code":6041,"message":"organisation"}' };
    const page = Number(url.searchParams.get('page'));
    if (resource === 'chartofaccounts') {
      const items = page === 1 ? zohoAccounts.slice(0, 2) : zohoAccounts.slice(2);
      return { status: 200, body: JSON.stringify({ code: 0, chartofaccounts: items, page_context: { page, has_more_page: page === 1 } }) };
    }
    if (resource === 'journals') {
      return { status: 200, body: JSON.stringify({ code: 0, journals: [{ journal_id: 'j-1', journal_number: 'ZJ-1', journal_date: '2026-03-05', last_modified_time: '2026-03-05T09:00:00+0000' }], page_context: { has_more_page: false } }) };
    }
    if (resource === 'journals/j-1') {
      return { status: 200, body: JSON.stringify({ code: 0, journal: { journal_id: 'j-1', journal_number: 'ZJ-1', journal_date: '2026-03-05', notes: 'Rent from Zoho', line_items: [
        { account_name: 'Zoho Rent', debit_or_credit: 'debit', amount: 300, description: 'March rent' },
        { account_name: 'Zoho Bank', debit_or_credit: 'credit', amount: 300 },
      ] } }) };
    }
  }
  if (url.pathname.startsWith('/sheets/spreadsheets/sheet-1')) {
    if (url.searchParams.get('key') !== 'sheet-key') return { status: 403, body: '{"error":{"message":"denied"}}' };
    if (url.pathname.endsWith('/sheet-1')) return { status: 200, body: JSON.stringify({ properties: { title: 'Budget workbook' } }) };
    return { status: 200, body: JSON.stringify({ range: 'Vendors!A1:C3', values: [['Vendor code', 'Vendor', 'Ccy'], ['GS1', 'Sheet Supplier', 'USD'], ['GS2', 'Second Supplier', 'USD']] }) };
  }
  if (url.pathname.startsWith('/sap/')) {
    if (req.headers.authorization !== `Basic ${Buffer.from('sapuser:sappass').toString('base64')}`) return { status: 401, body: 'no' };
    if (url.pathname.endsWith('$metadata')) return { status: 200, body: '<edmx:Edmx><EntitySet Name="A_JournalEntryItem"/><EntitySet Name="A_Customer"/></edmx:Edmx>' };
    if (url.pathname.endsWith('/A_JournalEntryItem')) {
      if (!url.searchParams.get('$skiptoken')) {
        return { status: 200, body: JSON.stringify({ d: { results: [
          { __metadata: {}, CompanyCode: '1000', FiscalYear: '2026', AccountingDocument: '100000001', PostingDate: '/Date(1773100800000)/', GLAccount: 'S6100', DebitCreditCode: 'S', AmountInCompanyCodeCurrency: '120.50', AccountingDocumentHeaderText: 'SAP rent', LastChangeDateTime: '/Date(1773187200000)/' },
        ], __next: `${base}/sap/A_JournalEntryItem?$skiptoken=2` } }) };
      }
      return { status: 200, body: JSON.stringify({ d: { results: [
        { CompanyCode: '1000', FiscalYear: '2026', AccountingDocument: '100000001', PostingDate: '/Date(1773100800000)/', GLAccount: 'S1000', DebitCreditCode: 'H', AmountInCompanyCodeCurrency: '-120.50', AccountingDocumentHeaderText: 'SAP rent', LastChangeDateTime: '/Date(1773187200000)/' },
      ] } }) };
    }
  }
  if (url.pathname === '/tally') {
    if (payload.includes('<TYPE>Company</TYPE>')) return { status: 200, body: '<ENVELOPE><BODY><DATA><COLLECTION><COMPANY NAME="Tally Co"/></COLLECTION></DATA></BODY></ENVELOPE>' };
    if (!payload.includes('<SVCURRENTCOMPANY>Tally Co</SVCURRENTCOMPANY>')) return { status: 200, body: '<ENVELOPE><LINEERROR>Company not open</LINEERROR></ENVELOPE>' };
    return { status: 200, body: payload.includes('<TYPE>Voucher</TYPE>') ? tallyVouchers : tallyLedgers };
  }
  if (url.pathname.startsWith('/prices/')) {
    if (req.headers['x-api-key'] !== 'market-key') return { status: 401, body: 'key' };
    const symbol = url.pathname.split('/').pop();
    return { status: 200, body: JSON.stringify({ meta: { symbol }, 'Time Series (Daily)': { '2026-03-02': { '4. close': symbol === 'AAA' ? '101.25' : '55.5' }, '2026-03-03': { '4. close': symbol === 'AAA' ? '102.00' : '56.0' } } }) };
  }
  return { status: 404, body: 'not found' };
}

let svc: ConnectorsService;
const connect = async (connectorCode: string, name: string, settings: Record<string, string>, entityId: string | null = null) =>
  ok(await admin.post('/connections', { connectorCode, name, settings, entityId }), 201);
const enable = (id: string, code: string, extra: object = {}) =>
  admin.put(`/connections/${id}/datasets/${code}`, { isEnabled: true, frequencyCode: 'MANUAL', ...extra });
const sync = async (id: string, code: string, mode?: string) => ok(await admin.post(`/connections/${id}/datasets/${code}/sync`, mode ? { mode } : {}));
const accountCodes = async () => new Set((await w.db.query('SELECT code FROM accounts WHERE tenant_id = (SELECT tenant_id FROM legal_entities WHERE id = ?)', [w.entityId])).map((r: any) => r.code));

before(async () => {
  mock = createServer((req, res) => {
    handle(req).then((r) => { res.writeHead(r.status, { 'Content-Type': r.body.startsWith('<') ? 'application/xml' : 'application/json' }); res.end(r.body); });
  });
  await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', resolve));
  // Never the reason the test process stays alive, even if setup fails before after() can close it.
  mock.unref();
  base = `http://127.0.0.1:${(mock.address() as any).port}`;
  w = await startWorld({ name: 'connectors', calcPort: 18120 });
  admin = w.sessions.admin;
  checker = w.sessions.checker;
  svc = w.app.get(ConnectorsService);
  await w.db.run(`UPDATE platform_settings SET value = '1' WHERE setting_key = 'connector_allow_private_hosts'`);
  // The mock stands in for the vendors' hosts through the same master data an operator would edit.
  const [zoho] = await w.db.query(`SELECT settings_spec FROM connector_types WHERE code = 'ZOHO_BOOKS'`);
  const spec = JSON.parse(zoho.settings_spec);
  spec[0].choices.push({ value: 'test', label: 'Test', accounts: base, api: base });
  await w.db.run(`UPDATE connector_types SET settings_spec = ? WHERE code = 'ZOHO_BOOKS'`, [JSON.stringify(spec)]);
  await w.db.run(`UPDATE connector_types SET oauth_spec = JSON_SET(oauth_spec, '$.api', ?, '$.token', ?) WHERE code = 'GOOGLE_SHEETS'`, [`${base}/sheets`, `${base}/google/token`]);
});
after(async () => {
  await w.close();
  mock.close();
});

describe('connectors', () => {
  it('lists every connector with its method, priority and availability note', async () => {
    const catalog = ok(await admin.get('/connections/catalog'));
    const codes = catalog.connectors.map((c: any) => c.code);
    for (const code of ['FILES', 'PDF', 'ZOHO_BOOKS', 'TALLY', 'SAP', 'GOOGLE_SHEETS', 'POWER_BI', 'MARKET_DATA']) assert.ok(codes.includes(code), code);
    const zoho = catalog.connectors.find((c: any) => c.code === 'ZOHO_BOOKS');
    assert.equal(zoho.priority_code, 'HIGH');
    assert.equal(zoho.acquisition_method, 'API and scheduled sync');
    assert.match(zoho.availability_note, /edition/);
    assert.equal(catalog.connectors.find((c: any) => c.code === 'FILES').priority_code, 'CRITICAL');
  });

  it('maps an uploaded file, imports it once, and skips it the second time', async () => {
    const files = await connect('FILES', 'Uploads', {});
    const csv = 'Account No,Account Name,Type\nF1001,Petty cash box,Bank\nF6001,Courier costs,OPEX\n';
    const preview = ok(await admin.post(`/connections/${files.id}/datasets/ACCOUNTS/upload`, { fileName: 'coa.csv', content: csv, preview: true }));
    assert.deepEqual(preview.fields, ['Account No', 'Account Name', 'Type']);
    ok(await enable(files.id, 'ACCOUNTS', { fieldMap: { code: 'Account No', name: 'Account Name', subtype: 'Type' } }));
    const failed = ok(await admin.post(`/connections/${files.id}/datasets/ACCOUNTS/upload`, { fileName: 'coa.csv', content: csv }));
    assert.equal(failed.status, 'FAILED');
    assert.ok(failed.logs.some((l: any) => /unknown subtype Bank/.test(l.message)), 'the validation message reaches the log');
    ok(await admin.put(`/connections/${files.id}/value-maps`, { column: 'subtype', source: 'Bank', target: 'CASH' }));
    const run = ok(await admin.post(`/connections/${files.id}/datasets/ACCOUNTS/upload`, { fileName: 'coa.csv', content: csv }));
    assert.equal(run.status, 'SUCCEEDED', JSON.stringify(run.logs));
    assert.equal(run.records_new, 2);
    const [cash] = await w.db.query(`SELECT subtype FROM accounts WHERE code = 'F1001'`);
    assert.equal(cash.subtype, 'CASH');
    const again = ok(await admin.post(`/connections/${files.id}/datasets/ACCOUNTS/upload`, { fileName: 'coa.csv', content: csv }));
    assert.equal(again.records_new, 0);
    assert.equal(again.records_skipped, 2);
  });

  it('keeps credentials secret, tests the connection, and imports from Zoho page by page', async () => {
    const zoho = await connect('ZOHO_BOOKS', 'Zoho', { data_center: 'test', organization_id: '555' }, w.entityId);
    ok(await admin.put(`/connections/${zoho.id}/credentials`, { values: { client_id: 'cid', client_secret: 'csecret', refresh_token: 'good-refresh' } }));
    const view = ok(await admin.get(`/connections/${zoho.id}`));
    assert.deepEqual(view.credentials_set, { client_id: true, client_secret: true, refresh_token: true });
    assert.ok(!JSON.stringify(view).includes('good-refresh'));
    const [stored] = await w.db.query('SELECT credentials_enc FROM connections WHERE id = ?', [zoho.id]);
    assert.ok(!stored.credentials_enc.includes('good-refresh'), 'stored encrypted');
    const test = ok(await admin.post(`/connections/${zoho.id}/test`));
    assert.equal(test.ok, true, test.message);
    assert.match(test.message, /Zoho Test Org/);

    for (const [from, to] of [['bank', 'CASH'], ['income', 'REVENUE'], ['expense', 'OPEX']]) ok(await admin.put(`/connections/${zoho.id}/value-maps`, { column: 'subtype', source: from, target: to }));
    ok(await enable(zoho.id, 'ACCOUNTS'));
    const first = await sync(zoho.id, 'ACCOUNTS');
    assert.equal(first.trigger_code, 'INITIAL');
    assert.equal(first.records_new, 3, JSON.stringify(first.logs));
    assert.equal(first.cursor_after, '2026-01-03T10:00:00+0000');
    assert.ok((await accountCodes()).has('Z6000'));

    zohoAccounts.push({ account_id: '9004', account_code: 'Z6100', account_name: 'Zoho Travel', account_type: 'expense', last_modified_time: '2026-02-01T10:00:00+0000' });
    zohoAccounts[0].account_name = 'Zoho Bank renamed';
    zohoAccounts[0].last_modified_time = '2026-02-02T10:00:00+0000';
    const second = await sync(zoho.id, 'ACCOUNTS');
    assert.equal(second.mode, 'INCREMENTAL');
    assert.equal(second.records_read, 2, 'only records changed since the last sync');
    assert.equal(second.records_new, 1);
    assert.ok(second.logs.some((l: any) => l.level === 'WARN' && /9001 changed in the source/.test(l.message)));
    assert.equal(second.records_changed, 1, 'a record changed at the source is counted, never overwritten');
    assert.equal(second.reconciliation_status, 'NOT_APPLICABLE', 'master data has nothing to reconcile against the ledger');
    assert.equal(second.cursor_after, '2026-02-02T10:00:00+0000');
  });

  it('brings a Zoho journal in with its lines and sends it for approval', async () => {
    const [zoho] = await w.db.query(`SELECT id FROM connections WHERE name = 'Zoho'`);
    ok(await admin.put(`/connections/${zoho.id}/value-maps`, { column: 'account_code', source: 'Zoho Rent', target: 'Z6000' }));
    ok(await admin.put(`/connections/${zoho.id}/value-maps`, { column: 'account_code', source: 'Zoho Bank', target: 'Z1000' }));
    ok(await enable(zoho.id, 'JOURNALS'));
    const run = await sync(zoho.id, 'JOURNALS');
    assert.equal(run.status, 'SUCCEEDED', JSON.stringify(run.logs));
    assert.equal(run.reconciliation_status, 'RECONCILED', 'every journal read is here once, as in the source');
    const [journal] = await w.db.query(`SELECT id, status, narration FROM journals WHERE reference = 'ZJ-1'`);
    assert.equal(journal.status, 'PENDING_APPROVAL', 'maker-checker still applies');
    assert.equal(journal.narration, 'Rent from Zoho');
    const lines = await w.db.query('SELECT a.code, l.base_debit AS debit, l.base_credit AS credit FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY a.code', [journal.id]);
    assert.deepEqual(lines.map((l: any) => [l.code, l.debit, l.credit]), [['Z1000', '0.0000', '300.0000'], ['Z6000', '300.0000', '0.0000']]);
    await w.approveAndPost(journal.id);
    assert.equal((await sync(zoho.id, 'JOURNALS')).records_new, 0, 'nothing is imported twice');
  });

  it('retries a failure caused by the source being down, with a growing wait', async () => {
    const [zoho] = await w.db.query(`SELECT id FROM connections WHERE name = 'Zoho'`);
    outage.add('/books/v3/chartofaccounts');
    const failed = await sync(zoho.id, 'ACCOUNTS', 'FULL');
    assert.equal(failed.status, 'FAILED');
    assert.ok(failed.next_retry_at);
    assert.ok(failed.logs.some((l: any) => /Will retry in 5 minutes \(attempt 2 of 3\)/.test(l.message)));
    await w.db.run('UPDATE sync_runs SET next_retry_at = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [failed.id]);
    await svc.runDue();
    const [second] = await w.db.query(`SELECT * FROM sync_runs WHERE retry_of = ?`, [failed.id]);
    assert.equal(second.trigger_code, 'RETRY');
    assert.equal(second.attempt, 2);
    assert.equal(second.status, 'FAILED');
    const logs = await w.db.query('SELECT message FROM sync_run_logs WHERE run_id = ?', [second.id]);
    assert.ok(logs.some((l: any) => /Will retry in 10 minutes/.test(l.message)));
    outage.clear();
    await w.db.run('UPDATE sync_runs SET next_retry_at = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [second.id]);
    await svc.runDue();
    const [third] = await w.db.query(`SELECT * FROM sync_runs WHERE retry_of = ?`, [second.id]);
    assert.equal(third.status, 'SUCCEEDED');
    assert.equal((await w.db.query('SELECT next_retry_at FROM sync_runs WHERE id = ?', [failed.id]))[0].next_retry_at, null);
  });

  it('does not retry a credential problem, and runs a schedule when it is due', async () => {
    const [zoho] = await w.db.query(`SELECT id FROM connections WHERE name = 'Zoho'`);
    ok(await admin.put(`/connections/${zoho.id}/credentials`, { values: { refresh_token: 'revoked' } }));
    const refused = await sync(zoho.id, 'ACCOUNTS');
    assert.equal(refused.status, 'FAILED');
    assert.equal(refused.next_retry_at, null);
    ok(await admin.put(`/connections/${zoho.id}/credentials`, { values: { refresh_token: 'good-refresh' } }));
    const set = ok(await enable(zoho.id, 'ACCOUNTS', { frequencyCode: 'HOURLY' }));
    assert.ok(set.datasets.find((d: any) => d.code === 'ACCOUNTS').next_run_at);
    await w.db.run(`UPDATE connection_datasets SET next_run_at = NOW() - INTERVAL 1 MINUTE WHERE connection_id = ? AND dataset_code = 'ACCOUNTS'`, [zoho.id]);
    await svc.runDue();
    const [scheduled] = await w.db.query(`SELECT * FROM sync_runs WHERE connection_id = ? AND trigger_code = 'SCHEDULE'`, [zoho.id]);
    assert.equal(scheduled.status, 'SUCCEEDED');
    const [next] = await w.db.query(`SELECT next_run_at > NOW() + INTERVAL 50 MINUTE AS later FROM connection_datasets WHERE connection_id = ? AND dataset_code = 'ACCOUNTS'`, [zoho.id]);
    assert.equal(Number(next.later), 1);
  });

  it('reads SAP OData V2 journal items across pages and joins them into one journal', async () => {
    for (const [code, subtype] of [['S6100', 'OPEX'], ['S1000', 'CASH']]) ok(await admin.post('/accounts', { code, name: `SAP ${code}`, subtype, cashFlowTag: 'OPERATING' }), 201);
    const sap = await connect('SAP', 'SAP', { service_url: `${base}/sap`, version: 'v2', auth: 'basic' }, w.entityId);
    ok(await admin.put(`/connections/${sap.id}/credentials`, { values: { username: 'sapuser', password: 'sappass' } }));
    const test = ok(await admin.post(`/connections/${sap.id}/test`));
    assert.match(test.message, /A_JournalEntryItem/);
    ok(await enable(sap.id, 'JOURNALS', { sourceConfig: { entity_set: 'A_JournalEntryItem' } }));
    const run = await sync(sap.id, 'JOURNALS');
    assert.equal(run.status, 'SUCCEEDED', JSON.stringify(run.logs));
    assert.equal(run.records_read, 1);
    const [journal] = await w.db.query(`SELECT id, journal_date FROM journals WHERE reference = '100000001'`);
    assert.equal(String(journal.journal_date).slice(0, 10) === '2026-03-10' || new Date(journal.journal_date).toISOString().startsWith('2026-03-10'), true);
    const lines = await w.db.query('SELECT a.code, l.base_debit AS debit, l.base_credit AS credit FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY a.code', [journal.id]);
    assert.deepEqual(lines.map((l: any) => [l.code, l.debit, l.credit]), [['S1000', '0.0000', '120.5000'], ['S6100', '120.5000', '0.0000']]);
  });

  it('reads Tally over XML: ledgers, debtors and vouchers with Tally signs', async () => {
    for (const [code, subtype] of [['Rent', 'OPEX'], ['Bank', 'CASH']]) ok(await admin.post('/accounts', { code, name: `Tally ${code}`, subtype, cashFlowTag: 'OPERATING' }), 201);
    const tally = await connect('TALLY', 'Tally', { mode: 'http', url: `${base}/tally`, company: 'Tally Co', from_date: '2026-01-01' }, w.entityId);
    assert.match(ok(await admin.post(`/connections/${tally.id}/test`)).message, /Tally Co/);
    ok(await enable(tally.id, 'CUSTOMERS'));
    const debtors = await sync(tally.id, 'CUSTOMERS');
    assert.equal(debtors.records_new, 1, JSON.stringify(debtors.logs));
    assert.equal((await w.db.query(`SELECT name FROM parties WHERE code = 'Acme & Sons'`))[0].name, 'Acme & Sons');
    ok(await enable(tally.id, 'JOURNALS'));
    const vouchers = await sync(tally.id, 'JOURNALS');
    assert.equal(vouchers.status, 'SUCCEEDED', JSON.stringify(vouchers.logs));
    const [journal] = await w.db.query(`SELECT id FROM journals WHERE reference = 'T-7'`);
    const lines = await w.db.query('SELECT a.code, l.base_debit AS debit, l.base_credit AS credit FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY a.code', [journal.id]);
    assert.deepEqual(lines.map((l: any) => [l.code, l.debit, l.credit]), [['Bank', '0.0000', '250.0000'], ['Rent', '250.0000', '0.0000']], 'a negative Tally amount is a debit');
  });

  it('reads a Tally XML export file the same way', async () => {
    const file = await connect('TALLY', 'Tally export', { mode: 'file' });
    ok(await enable(file.id, 'ACCOUNTS'));
    ok(await admin.put(`/connections/${file.id}/value-maps`, { column: 'subtype', source: 'Cash-in-Hand', target: 'CASH' }));
    ok(await admin.put(`/connections/${file.id}/value-maps`, { column: 'subtype', source: 'Sundry Debtors', target: 'RECEIVABLES' }));
    assert.equal((await admin.post(`/connections/${file.id}/datasets/ACCOUNTS/sync`, {})).status, 422, 'a file connection is refreshed by uploading');
    const run = ok(await admin.post(`/connections/${file.id}/datasets/ACCOUNTS/upload`, { fileName: 'ledgers.xml', content: tallyLedgers }));
    assert.equal(run.records_read, 2);
    assert.ok((await accountCodes()).has('Tally Cash'));
  });

  it('reads a Google Sheet range with an API key', async () => {
    const sheet = await connect('GOOGLE_SHEETS', 'Sheet', { spreadsheet_id: 'sheet-1' });
    ok(await admin.put(`/connections/${sheet.id}/credentials`, { values: { api_key: 'sheet-key' } }));
    assert.match(ok(await admin.post(`/connections/${sheet.id}/test`)).message, /Budget workbook/);
    ok(await enable(sheet.id, 'VENDORS', { sourceConfig: { range: 'Vendors!A1:C3', key_column: 'Vendor code' }, fieldMap: { code: 'Vendor code', name: 'Vendor', currency: 'Ccy' } }));
    const run = await sync(sheet.id, 'VENDORS');
    assert.equal(run.records_new, 2, JSON.stringify(run.logs));
    assert.equal((await w.db.query(`SELECT COUNT(*) AS n FROM parties WHERE code IN ('GS1','GS2') AND ledger_code = 'AP'`))[0].n, 2);
  });

  it('stores licensed market prices as given and replaces a corrected one', async () => {
    const market = await connect('MARKET_DATA', 'Prices', {
      provider: 'Test provider', url_template: `${base}/prices/{symbol}`, format: 'json-keyed', records_path: 'Time Series (Daily)', date_field: 'date', close_field: '4. close',
      key_header: 'X-Api-Key', symbols: 'AAA, BBB', currency: 'USD',
    });
    ok(await admin.put(`/connections/${market.id}/credentials`, { values: { api_key: 'market-key' } }));
    ok(await enable(market.id, 'DAILY_PRICES'));
    const run = await sync(market.id, 'DAILY_PRICES');
    assert.equal(run.records_new, 4, JSON.stringify(run.logs));
    const prices = await w.db.query(`SELECT symbol, price_date, close FROM market_prices WHERE connection_id = ? ORDER BY symbol, price_date`, [market.id]);
    assert.deepEqual(prices.map((p: any) => [p.symbol, p.close]), [['AAA', '101.250000'], ['AAA', '102.000000'], ['BBB', '55.500000'], ['BBB', '56.000000']]);
    assert.equal((await sync(market.id, 'DAILY_PRICES')).records_read, 0, 'nothing newer than the last date');
  });

  it('delivers posted figures to Power BI only with the current token', async () => {
    const feed = await connect('POWER_BI', 'Power BI', {});
    const { token, url } = ok(await admin.post(`/connections/${feed.id}/feed-token`));
    assert.match(url, /\/api\/feeds\/powerbi$/);
    const read = (t: string, q = '') => fetch(`${Session.base}/api/feeds/powerbi/general_ledger?entityId=${w.entityId}${q}`, { headers: { Authorization: `Bearer ${t}` } });
    const res = await read(token);
    assert.equal(res.status, 200);
    const rows = await res.json() as any[];
    assert.ok(rows.some((r) => r.journal_number && r.account_code === 'Z6000'), 'the posted Zoho journal is in the feed');
    const csv = await (await read(token, '&format=csv')).text();
    assert.match(csv.split('\n')[0], /journal_number,journal_date/);
    assert.equal((await read('fai_wrong')).status, 401);
    const rotated = ok(await admin.post(`/connections/${feed.id}/feed-token`));
    assert.equal((await read(token)).status, 401, 'the old token stops working');
    assert.equal((await read(rotated.token)).status, 200);
    const runs = ok(await admin.get(`/connections/${feed.id}/runs`));
    assert.ok(runs.some((r: any) => r.trigger_code === 'FEED'));
  });

  it('refuses private addresses unless the platform allows them', async () => {
    await w.db.run(`UPDATE platform_settings SET value = '0' WHERE setting_key = 'connector_allow_private_hosts'`);
    const [tally] = await w.db.query(`SELECT id FROM connections WHERE name = 'Tally'`);
    const test = ok(await admin.post(`/connections/${tally.id}/test`));
    assert.equal(test.ok, false);
    assert.match(test.message, /private or local network/);
    await w.db.run(`UPDATE platform_settings SET value = '1' WHERE setting_key = 'connector_allow_private_hosts'`);
  });

  it('disconnects: credentials are forgotten and syncs stop', async () => {
    const [sap] = await w.db.query(`SELECT id FROM connections WHERE name = 'SAP'`);
    const off = ok(await admin.post(`/connections/${sap.id}/disconnect`));
    assert.equal(off.status, 'DISCONNECTED');
    assert.deepEqual(off.credentials_set, { username: false, password: false });
    assert.equal((await admin.post(`/connections/${sap.id}/datasets/JOURNALS/sync`, {})).status, 409);
    assert.equal(off.runs.length > 0, true, 'history stays');
  });

  it('follows the plan: a connector not in the plan cannot be connected', async () => {
    const [tenant] = await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]);
    await w.db.run(`DELETE FROM plan_modules WHERE module_code = 'int-market' AND plan_code = (SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?)`, [tenant.tenant_id]);
    assert.equal((await admin.post('/connections', { connectorCode: 'MARKET_DATA', name: 'Blocked', settings: {} })).status, 403);
    const catalog = ok(await admin.get('/connections/catalog'));
    assert.equal(catalog.connectors.find((c: any) => c.code === 'MARKET_DATA').in_plan, false);
  });

  it('lets only people with the integration permission change connections', async () => {
    const [zoho] = await w.db.query(`SELECT id FROM connections WHERE name = 'Zoho'`);
    assert.equal((await w.sessions.maker.post(`/connections/${zoho.id}/test`)).status, 403);
    assert.equal((await checker.get(`/connections/${zoho.id}`)).status, 200, 'a controller can read');
  });
});
