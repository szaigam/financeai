import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const deal = async (code: string, value: string | null, typeCode = 'ACQUISITION', probability: string | null = null) =>
  ok(await w.sessions.cfo.post('/deals', { entityId: w.entityId, code, name: `Project ${code}`, typeCode, counterparty: `${code} Ltd`, indicativeValue: value, probability }), 201).id as string;
const pipeline = async (month: string) => ok(await w.sessions.cfo.get(`/deals/pipeline?entityId=${w.entityId}&periodId=${w.period[month]}`));

before(async () => { w = await startWorld({ name: 'deal_pipeline', calcPort: 18133 }); });
after(async () => { await w.close(); });

describe('deal pipeline', () => {
  let a: string;
  let b: string;
  let c: string;

  it('records every stage a deal enters, including approved moves', async () => {
    a = await deal('A', '100');
    b = await deal('B', '50', 'FUNDRAISING');
    c = await deal('C', '30');
    await deal('D', null, 'ACQUISITION', '50');
    ok(await w.sessions.cfo.post(`/deals/${a}/stage`, { stageCode: 'NEGOTIATION' }));
    const asked = ok(await w.sessions.cfo.post(`/deals/${b}/stage`, { stageCode: 'CLOSED' }));
    assert.equal(asked.moved, false, 'completion needs approval');
    ok(await w.sessions.admin.post(`/deals/requests/${asked.requestId}/decide`, { approve: true }));
    ok(await w.sessions.cfo.post(`/deals/${c}/stage`, { stageCode: 'ABANDONED' }));
    const events = await w.db.query('SELECT to_stage FROM deal_stage_events WHERE deal_id = ? ORDER BY happened_at', [b]);
    assert.deepEqual(events.map((e: any) => e.to_stage), ['ORIGINATION', 'CLOSED']);
  });

  it('counts, values and weighs the pipeline as at the end of the period', async () => {
    const p = await pipeline('2026-12');
    assert.equal(p.kpis.total.value, 4);
    assert.deepEqual([p.kpis.active.value, p.kpis.active.amount], [2, '100.0000'], 'A and D are open; D has no value');
    assert.deepEqual([p.kpis.won.value, p.kpis.won.amount], [1, '50.0000']);
    assert.equal(p.kpis.win_rate.value, '50.00', 'one won of one won and one abandoned');
    assert.equal(p.kpis.pipeline_value.weighted, '60.0000', 'A at negotiation’s 60%; D carries no value');
    assert.equal(p.kpis.pipeline_value.unvalued, 1);
    const negotiation = p.stages.find((s: any) => s.code === 'NEGOTIATION');
    assert.deepEqual([negotiation.label, negotiation.count, negotiation.deal_ids, negotiation.probability], ['Negotiation', 1, [a], '60.00']);
    assert.deepEqual(p.by_type.map((t: any) => [t.label, t.count]), [['Acquisition', 3], ['Capital raising', 1]]);
    assert.equal(p.trend.length > 0, true);
  });

  it('reads an earlier date without deals that did not exist yet', async () => {
    const p = await pipeline('2026-01');
    assert.equal(p.kpis.total.value, 0, 'every deal here was created after January 2026');
  });

  it('lets a deal override its stage’s probability, and lists the probability in use', async () => {
    ok(await w.sessions.cfo.patch(`/deals/${a}`, { probability: '80' }));
    const list = ok(await w.sessions.cfo.get(`/deals?entityId=${w.entityId}`));
    const row = list.find((d: any) => d.id === a);
    assert.deepEqual([row.probability, row.probability_override], ['80.00', '80.00']);
    assert.equal(list.find((d: any) => d.code === 'C').probability, '0.00', 'abandoned follows its stage');
    assert.equal((await pipeline('2026-12')).kpis.pipeline_value.weighted, '80.0000');
    assert.equal((await w.sessions.cfo.patch(`/deals/${a}`, { probability: '101' })).status, 400);
  });

  it('stays inside the organisation', async () => {
    assert.equal((await w.sessions.stranger.get(`/deals/pipeline?entityId=${w.entityId}&periodId=${w.period['2026-12']}`)).status, 404);
  });
});
