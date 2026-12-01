import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let maker: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const journal = async (date: string, narration: string, debit: string, credit: string, amount: string) => {
  const j = ok(await maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration,
    lines: [{ accountId: w.account[debit], currency: 'USD', debit: amount }, { accountId: w.account[credit], currency: 'USD', credit: amount }],
  }), 201);
  ok(await maker.post(`/journals/${j.id}/submit`));
  await w.approveAndPost(j.id);
};

before(async () => {
  w = await startWorld({ name: 'equity', calcPort: 18119 });
  maker = w.sessions.maker;
  await journal('2026-01-05', 'Founders subscribe for shares', '1000', '3000', '10000');
  await journal('2026-01-20', 'Cash sale', '1000', '4000', '2500');
  await journal('2026-02-10', 'Further share issue', '1000', '3000', '4000');
  await journal('2026-02-15', 'Cash sale', '1000', '4000', '1000');
  await journal('2026-02-25', 'Dividend declared', '3190', '1000', '600');
});
after(async () => { await w.close(); });

describe('statement of changes in equity', () => {
  it('rolls opening equity through the result and each equity journal to the balance sheet', async () => {
    const r = ok(await maker.get(`/reports/equity-changes?entityId=${w.entityId}&periodId=${w.period['2026-02']}&view=period`));
    const capital = r.columns.find((c: any) => c.code === '3000').account_id;
    const dividends = r.columns.find((c: any) => c.code === '3190').account_id;
    assert.equal(r.labels.opening, 'Opening balance');
    assert.equal(r.opening.cells[capital], '10000.0000');
    assert.equal(r.opening.results, '2500.0000');
    assert.equal(r.profit.results, '1000.0000');
    assert.deepEqual(r.movements.map((m: any) => m.label.replace(/^\S+ /, '')), ['2026-02-10 Further share issue', '2026-02-25 Dividend declared']);
    assert.equal(r.movements[1].cells[dividends], '-600.0000');
    assert.equal(r.closing.total, '16900.0000');
    assert.equal(r.balance_sheet_equity, '16900.0000');
    assert.equal(r.balanced, true);
  });

  it('covers the year to date', async () => {
    const r = ok(await maker.get(`/reports/equity-changes?entityId=${w.entityId}&periodId=${w.period['2026-02']}&view=ytd`));
    assert.equal(r.opening.total, '0.0000');
    assert.equal(r.profit.results, '3500.0000');
    assert.equal(r.movements.length, 3);
    assert.equal(r.closing.total, '16900.0000');
  });
});
