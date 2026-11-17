import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let maker: Session;
let admin: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

before(async () => {
  w = await startWorld({ name: 'datafoundation', calcPort: 18196 });
  maker = w.sessions.maker;
  admin = w.sessions.admin;
});
after(async () => { await w.close(); });

describe('account mapping review', () => {
  let upload: string;

  it('leaves a match by wording waiting for a person, and the upload cannot post until it is confirmed', async () => {
    upload = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'Wording' }), 201).id;
    ok(await admin.post(`/statement-imports/${upload}/files`, { kindCode: 'INCOME', fileName: 'pl.csv', content: 'Line,2025\nNet sales,500\nGross margin,300\n' }), 201);
    const got = ok(await admin.get(`/statement-imports/${upload}`));
    const sales = got.lines.find((l: any) => l.line_key === 'net sales');
    assert.equal(sales.review_status, 'PENDING_REVIEW');
    assert.ok(['MEDIUM', 'LOW'].includes(sales.confidence));
    // A total line is checked against, never posted, and needs no review.
    assert.equal(got.lines.find((l: any) => l.line_key === 'gross margin').review_status, 'APPROVED');
    const preview = ok(await admin.get(`/statement-imports/${upload}/preview`));
    assert.ok(preview.problems.some((p: string) => /confirm or change the suggested mapping of "Net sales"/.test(p)), JSON.stringify(preview.problems));
    assert.equal((await admin.post(`/statement-imports/${upload}/submit`)).status, 422);

    const confirmed = ok(await admin.post(`/statement-imports/${upload}/confirm-mappings`, {}));
    assert.ok(confirmed.confirmed >= 1);
    const after = ok(await admin.get(`/statement-imports/${upload}/preview`));
    assert.ok(!after.problems.some((p: string) => /suggested mapping/.test(p)));
  });

  it('keeps every change of a mapping, and lists pending and unmapped lines', async () => {
    const history = ok(await admin.get(`/account-mappings/history?entityId=${w.entityId}&kindCode=INCOME&lineKey=${encodeURIComponent('net sales')}`));
    assert.deepEqual(history.map((h: any) => h.action).reverse(), ['SUGGESTED', 'CONFIRMED']);
    ok(await admin.put('/account-mappings', { entityId: w.entityId, kindCode: 'INCOME', lineKey: 'net sales', treatment: 'ACCOUNT', accountId: w.account['4000'] }));
    const again = ok(await admin.get(`/account-mappings/history?entityId=${w.entityId}&kindCode=INCOME&lineKey=${encodeURIComponent('net sales')}`));
    assert.equal(again[0].action, 'CHANGED');
    assert.equal(again[0].method_code, 'MANUAL');
    const list = ok(await admin.get(`/account-mappings?entityId=${w.entityId}`));
    assert.equal(list.counts.pending, 0);
    assert.ok(list.rows.some((r: any) => r.line_key === 'net sales' && r.account_id === w.account['4000'] && r.review_status === 'APPROVED'));
    assert.ok(list.methods.some((m: any) => m.code === 'NEW_ACCOUNT' && m.needs_review === 1));
    // A person without import rights cannot change mappings; another organisation cannot see them.
    assert.equal((await w.sessions.auditor.put('/account-mappings', { entityId: w.entityId, kindCode: 'INCOME', lineKey: 'net sales', treatment: 'IGNORE', accountId: null })).status, 403);
    assert.equal((await w.sessions.stranger.get(`/account-mappings?entityId=${w.entityId}`)).status, 404);
  });
});

describe('onboarding from a file', () => {
  it('refuses to assume a currency, country, standard or fiscal year the file does not state', async () => {
    const res = await admin.post('/statement-imports/onboard', {
      fileName: 'tb.csv', content: 'Account Code,Account Name,Debit,Credit\n1000,Cash at bank,500,0\n3000,Share capital,0,500\n',
    });
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.ok(res.body.missing.includes('functional currency'), JSON.stringify(res.body));
    assert.ok(res.body.missing.includes('month the fiscal year starts'));
  });
});

describe('trial balance and data validation', () => {
  it('checks the trial balance and states expected, actual and difference', async () => {
    const tb = ok(await w.sessions.checker.get(`/reports/trial-balance?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    const closing = tb.checks.find((c: any) => c.code === 'TB_CLOSING_BALANCED');
    assert.equal(closing.status, 'PASS');
    assert.equal(closing.difference, '0.0000');
    assert.ok(tb.checks.some((c: any) => c.code === 'SUSPENSE_CLEARED' && c.status === 'NOT_CONFIGURED'));
  });

  it('fails an uncleared suspense account and flags journals entered twice', async () => {
    const suspense = ok(await admin.post('/accounts', { code: '1999', name: 'Suspense', subtype: 'OTHER_CURRENT_ASSET', cashFlowTag: 'OPERATING' }), 201).id;
    await w.db.run("INSERT INTO plan_account_tags (tenant_id, account_id, view_code) SELECT tenant_id, id, 'SUSPENSE' FROM accounts WHERE id = ?", [suspense]);
    const body = {
      entityId: w.entityId, journalDate: '2026-03-20', narration: 'Unclassified receipt',
      lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '75' }, { accountId: suspense, currency: 'USD', credit: '75' }],
    };
    const first = ok(await maker.post('/journals', body), 201);
    ok(await maker.post(`/journals/${first.id}/submit`));
    await w.approveAndPost(first.id);
    const second = ok(await maker.post('/journals', body), 201);
    const detail = ok(await maker.get(`/journals/${second.id}`));
    assert.deepEqual(detail.possible_duplicates.map((d: any) => d.id), [first.id]);

    const v = ok(await w.sessions.checker.get(`/data-quality/validation?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    const susp = v.results.find((r: any) => r.label.startsWith('Suspense cleared'));
    assert.equal(susp.status, 'FAIL');
    assert.equal(susp.actual, '-75.0000');
    const dup = v.results.find((r: any) => r.area === 'Journals' && r.status === 'REVIEW');
    assert.ok(dup, JSON.stringify(v.results.filter((r: any) => r.area === 'Journals')));
    for (const r of v.results) for (const k of ['expected', 'actual', 'difference', 'status', 'source', 'explanation', 'action']) assert.ok(k in r, `${r.label}: ${k}`);
  });
});

describe('reconciliation centre and import history', () => {
  it('reports every sub-ledger in one format, and never calls an unchecked area reconciled', async () => {
    const r = ok(await w.sessions.checker.get(`/data-quality/reconciliation?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    const areas = new Set(r.results.map((x: any) => x.area));
    for (const a of ['Receivables', 'Payables', 'Fixed assets', 'Inventory', 'Bank']) assert.ok(areas.has(a), a);
    for (const x of r.results) assert.ok(['PASS', 'FAIL', 'REVIEW', 'NOT_CONFIGURED', 'NO_DATA'].includes(x.status));
    const bank = r.results.find((x: any) => x.area === 'Bank');
    assert.notEqual(bank.status, 'PASS'); // no bank account set up: nothing to agree
    assert.equal((await w.sessions.stranger.get(`/data-quality/reconciliation?entityId=${w.entityId}&periodId=${w.period['2026-03']}`)).status, 404);
  });

  it('lists every upload with what it did', async () => {
    const h = ok(await w.sessions.checker.get(`/data-quality/imports?entityId=${w.entityId}`));
    assert.ok(h.rows.some((r: any) => r.source === 'STATEMENT_UPLOAD' && r.name === 'Wording' && r.records === 2));
  });
});

describe('CSV formats', () => {
  it('reads numbers in the file\'s own format and leaves dates and text alone', async () => {
    const { normaliseNumbers } = await import('../../src/modules/statements/spreadsheet.js');
    const eu = { delimiter: ';', decimal: ',', thousands: '.' } as const;
    assert.deepEqual(normaliseNumbers([['Revenue', '1.234,56', '(2.000,5)', '31.12.2025', '12']], eu), [['Revenue', '1234.56', '(2000.5)', '31.12.2025', '12']]);
    const ch = { delimiter: ',', decimal: '.', thousands: "'" } as const;
    assert.deepEqual(normaliseNumbers([["1'234.50", "-1'000"]], ch), [['1234.50', '-1000']]);
  });

  it('uploads a semicolon file with decimal commas, and refuses a format that cannot be read', async () => {
    const id = ok(await admin.post('/statement-imports', { entityId: w.entityId, title: 'European CSV' }), 201).id;
    ok(await admin.post(`/statement-imports/${id}/files`, {
      kindCode: 'INCOME', fileName: 'eu.csv', content: 'Line;2025\nRevenue;1.234,56\nCost of sales;(234,56)\n',
      csv: { delimiter: ';', decimal: ',', thousands: '.' },
    }), 201);
    const got = ok(await admin.get(`/statement-imports/${id}`));
    assert.equal(got.lines.find((l: any) => l.line_key === 'revenue').amounts[0], '1234.56');
    const bad = await admin.post(`/statement-imports/${id}/files`, { kindCode: 'INCOME', fileName: 'x.csv', content: 'a,b\n', csv: { delimiter: ',', decimal: ',', thousands: '.' } });
    assert.equal(bad.status, 400); // the request itself is invalid: a comma cannot be both
  });
});
