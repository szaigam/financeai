import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };
const balance = async (accountId: string) => {
  const [r] = await w.db.query(
    `SELECT COALESCE(SUM(l.base_debit) - SUM(l.base_credit), 0) AS net FROM journal_lines l JOIN journals j ON j.id = l.journal_id
     WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED')`, [w.entityId, accountId],
  );
  return Number(r.net);
};

before(async () => { w = await startWorld({ name: 'adjustments', calcPort: 18153 }); });
after(async () => { await w?.close(); });

describe('balance adjustments', () => {
  it('go through maker-checker like any journal, and need permission to create journals', async () => {
    const { maker, checker, auditor } = w.sessions;
    const body = { entityId: w.entityId, periodId: w.period['2026-03'], accountId: w.account['1000'], targetAmount: '1,250.00', balancingAccountId: w.account['3000'] };
    assert.equal((await auditor.post('/ledger/adjust-balance', body)).status, 403, 'a read-only role cannot change the ledger');
    assert.equal((await auditor.post('/journals/adjust-balance', body)).status, 403);
    assert.equal((await maker.post('/ledger/adjust-balance', { ...body, targetAmount: 'twelve' })).status, 400, 'a bad amount is a 400, not a server error');

    const before = await balance(w.account['1000']);
    const res = ok(await maker.post('/ledger/adjust-balance', body));
    assert.equal(res.status, 'PENDING_APPROVAL');
    assert.equal(await balance(w.account['1000']), before, 'nothing is posted until a second person approves');
    const [journal] = await w.db.query('SELECT status, submitted_by, posted_at FROM journals WHERE id = ?', [res.journalId]);
    assert.equal(journal.status, 'PENDING_APPROVAL');
    assert.equal(journal.posted_at, null);

    assert.ok((await maker.post(`/journals/${res.journalId}/approve`)).status >= 400, 'the requester cannot approve their own adjustment');
    await w.approveAndPost(res.journalId);
    assert.equal(await balance(w.account['1000']), 1250, 'once approved and posted the account holds the target');
  });
});
