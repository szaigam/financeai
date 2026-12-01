import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

// Statements whose years end in December, uploaded to a company whose year runs April to March: the upload is held
// back, and the preview offers the financial year the statements follow, which a company manager can apply at once.
const BALANCE = `Line,12/31/2014,12/31/2015
Cash and cash equivalents,400000,600000
Accounts receivable,180000,230000
Total Current Assets,580000,830000
Total Assets,580000,830000
Accounts payable,30000,35000
Total Liabilities,30000,35000
Retained Earnings,535000,720000
Common Shares,15000,75000
Total Equity,550000,795000
Total Liabilities and Equity,580000,830000
`;

let w: World;
const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body).slice(0, 400)); return res.body; };

before(async () => { w = await startWorld({ name: 'fyfix', calcPort: 18173 }); });
after(async () => { await w?.close(); });

describe('a financial year that does not match the statements', () => {
  it('offers the year the statements follow, and applying it clears the problem', async () => {
    const admin = w.sessions.admin;
    ok(await admin.post('/entities', { name: 'April Co', jurisdictionCode: 'IN', functionalCurrency: 'INR', fiscalYearStartMonth: 4, standardCode: 'IFRS' }), 201);
    const entityId = ok(await admin.get('/context')).entities.find((e: any) => e.name === 'April Co').id;
    const uploadId = ok(await admin.post('/statement-imports', { entityId, title: 'December years' }), 201).id;
    ok(await admin.post(`/statement-imports/${uploadId}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv', content: BALANCE }), 201);
    ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
    ok(await admin.post(`/statement-imports/${uploadId}/auto-map`));
    // Matches found only by wording wait for a person; the test confirms them as a person would.
    ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));

    const before = ok(await admin.get(`/statement-imports/${uploadId}/preview`));
    assert.ok(before.problems.some((p: string) => /financial year ends in March/.test(p)));
    assert.deepEqual(
      [before.fiscal_year_fix.current_start_month, before.fiscal_year_fix.suggested_start_month, before.fiscal_year_fix.allowed],
      [4, 1, true],
    );
    assert.equal(before.fiscal_year_fix.label, "Make April Co's financial year run January to December");

    ok(await admin.patch(`/entities/${before.fiscal_year_fix.entity_id}`, { fiscalYearStartMonth: before.fiscal_year_fix.suggested_start_month }));
    const after = ok(await admin.get(`/statement-imports/${uploadId}/preview`));
    assert.ok(!after.problems.some((p: string) => /financial year/.test(p)), JSON.stringify(after.problems));
    assert.equal(after.fiscal_year_fix, null);
  });

  it('says why when a closed period stops the change', async () => {
    const admin = w.sessions.admin;
    ok(await admin.post('/entities', { name: 'Closed Co', jurisdictionCode: 'IN', functionalCurrency: 'INR', fiscalYearStartMonth: 4, standardCode: 'IFRS' }), 201);
    const entityId = ok(await admin.get('/context')).entities.find((e: any) => e.name === 'Closed Co').id;
    await w.db.run(`UPDATE accounting_periods SET status = 'CLOSED' WHERE entity_id = ? ORDER BY start_date LIMIT 1`, [entityId]);
    const uploadId = ok(await admin.post('/statement-imports', { entityId, title: 'December years' }), 201).id;
    ok(await admin.post(`/statement-imports/${uploadId}/files`, { kindCode: 'BALANCE', fileName: 'bs.csv', content: BALANCE }), 201);
    ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
    ok(await admin.post(`/statement-imports/${uploadId}/auto-map`));
    // Matches found only by wording wait for a person; the test confirms them as a person would.
    ok(await admin.post(`/statement-imports/${uploadId}/confirm-mappings`, {}));
    const preview = ok(await admin.get(`/statement-imports/${uploadId}/preview`));
    assert.equal(preview.fiscal_year_fix.allowed, false);
    assert.match(preview.fiscal_year_fix.reason, /Reopen the closed periods/);
  });
});
