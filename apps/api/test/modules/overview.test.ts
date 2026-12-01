import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let maker: Session;
let cfo: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const post = async (date: string, narration: string, debit: string, credit: string, amount: string) => {
  const j = ok(await maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration,
    lines: [{ accountId: w.account[debit], currency: 'USD', debit: amount }, { accountId: w.account[credit], currency: 'USD', credit: amount }],
  }), 201);
  ok(await maker.post(`/journals/${j.id}/submit`));
  await w.approveAndPost(j.id);
};

before(async () => {
  w = await startWorld({ name: 'overview', calcPort: 18123 });
  maker = w.sessions.maker;
  cfo = w.sessions.cfo;
  await post('2026-01-10', 'Owner funding', '1000', '3000', '5000');
  await post('2026-01-20', 'Cash sale', '1000', '4000', '1000');
  await post('2026-02-15', 'Cash sale', '1000', '4000', '1500');
  await post('2026-03-05', 'March rent', '6100', '1000', '300');
});
after(async () => { await w.close(); });

describe('executive overview', () => {
  const get = (range: string) => cfo.get(`/reports/overview?entityId=${w.entityId}&periodId=${w.period['2026-03']}&range=${range}`);

  it('compares the month with the month before', async () => {
    const r = ok(await get('MTD'));
    assert.equal(r.range, 'MTD');
    assert.deepEqual(r.kpis.revenue, { value: '0.0000', previous: '1500.0000', change_pct: '-100.00' });
    assert.equal(r.kpis.net_income.value, '-300.0000');
    assert.equal(r.kpis.cash.value, '7200.0000');
    assert.equal(r.cash_bridge.operating, '-300.0000');
  });

  it('adds up the quarter and the year to date', async () => {
    const qtd = ok(await get('QTD'));
    assert.equal(qtd.current.start, '2026-01-01');
    assert.equal(qtd.kpis.revenue.value, '2500.0000');
    assert.equal(qtd.kpis.net_income.value, '2200.0000');
    assert.equal(qtd.cash_bridge.financing, '5000.0000', 'the owner funding is financing');
    const ytd = ok(await get('YTD'));
    assert.equal(ytd.kpis.revenue.value, '2500.0000');
    assert.equal(ytd.kpis.revenue.previous, '0.0000');
    assert.equal(ytd.margins.net_margin.value, '88.00');
  });

  it('shows the monthly trend with quarterly and yearly totals, and the score with its parts', async () => {
    const r = ok(await get('MTD'));
    const jan = r.trend.monthly.find((m: any) => m.start === '2026-01-01');
    assert.equal(jan.revenue, '1000.0000');
    const quarter = r.trend.quarterly.find((x: any) => x.start === '2026-01-01');
    assert.equal(quarter.revenue, '2500.0000');
    assert.equal(r.runway.status, 'GENERATING');
    assert.ok(r.health.components.length >= 5);
    assert.ok(r.health.components.every((c: any) => 'weight' in c && 'value' in c));
    // This company has no current liabilities or debt, so most parts cannot be measured and no score is given.
    assert.ok(r.health.score === null ? Boolean(r.health.reason) : ['Healthy', 'Watch', 'At risk'].includes(r.health.band));
  });
});
