import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
const ok = (r: { status: number; body: any }, status = 200, what = '') => { assert.equal(r.status, status, `${what} ${JSON.stringify(r.body)}`); return r.body; };

before(async () => { w = await startWorld({ name: 'cash_flow_direct', calcPort: 18198 }); });
after(async () => { await w.close(); });

async function post(date: string, narration: string, lines: { code: string; debit?: string; credit?: string }[]) {
  const j = ok(await w.sessions.maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration,
    lines: lines.map((l) => ({ accountId: w.account[l.code], currency: 'USD', ...(l.debit ? { debit: l.debit } : { credit: l.credit }) })),
  }), 201, narration);
  ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
  await w.approveAndPost(j.id);
}

describe('direct-method cash flow statement', () => {
  it('reads every journal that moved cash, classifies it by its other lines, and agrees with the cash accounts, worked by hand', async () => {
    await post('2026-04-03', 'Capital paid in', [{ code: '1000', debit: '10000' }, { code: '3000', credit: '10000' }]);
    await post('2026-04-05', 'Cash sale', [{ code: '1000', debit: '1500.50' }, { code: '4000', credit: '1500.50' }]);
    await post('2026-04-11', 'Salaries paid', [{ code: '6000', debit: '1200.25' }, { code: '1000', credit: '1200.25' }]);
    await post('2026-04-13', 'Investment bought', [{ code: '1680', debit: '4000' }, { code: '1000', credit: '4000' }]);
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND start_date = '2026-04-01'`, [w.entityId]);
    const d = ok(await w.sessions.cfo.get(`/reports/cash-flow/direct?entityId=${w.entityId}&periodId=${period.id}&view=period`));
    const line = (code: string) => d.sections.flatMap((s: any) => s.lines).find((l: any) => l.code === code)?.amount ?? null;
    assert.equal(line('CUSTOMERS'), '1500.5000', 'the cash sale');
    assert.equal(line('SUPPLIERS_EMPLOYEES'), '-1200.2500');
    assert.equal(line('NON_CURRENT_ASSETS'), '-4000.0000');
    assert.equal(line('EQUITY'), '10000.0000');
    assert.equal(d.net_change, '6300.2500', '10,000 + 1,500.50 - 1,200.25 - 4,000');
    assert.equal(d.agrees, true, 'the lines add up to the cash accounts\' own movement');
    // The indirect statement for the same range ends at the same closing cash.
    const indirect = ok(await w.sessions.cfo.get(`/reports/cash-flow?entityId=${w.entityId}&periodId=${period.id}&view=period`));
    assert.equal(d.closing_cash, indirect.closing_cash);
    assert.equal(d.notice, null, 'no uploaded statements in this range');
  });

  it('keeps other organisations out', async () => {
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? LIMIT 1`, [w.entityId]);
    assert.equal((await w.sessions.stranger.get(`/reports/cash-flow/direct?entityId=${w.entityId}&periodId=${period.id}`)).status, 404);
  });
});
