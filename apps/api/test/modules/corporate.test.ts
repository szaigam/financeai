import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let cfo: Session;
let maker: Session;
let auditor: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const figure = (result: any, label: string) => result.summary.find((f: any) => f.label === label)?.value;
const dcf = { free_cash_flows: '100,100', wacc: '10', terminal_method: 'PERPETUITY', terminal_growth: '0', net_debt: '200' };

before(async () => {
  w = await startWorld({ name: 'corporate', calcPort: 18111 });
  cfo = w.sessions.cfo;
  maker = w.sessions.maker;
  auditor = w.sessions.auditor;
});
after(async () => { await w.close(); });

describe('models', () => {
  let id: string;

  it('offers model types as data, with their forms', async () => {
    const kinds = ok(await cfo.get('/corporate/kinds'));
    assert.ok(kinds.length >= 13);
    assert.ok(kinds.find((k: any) => k.code === 'dcf').fields.some((f: any) => f.key === 'wacc'));
  });

  it('previews a figure worked by hand without saving anything', async () => {
    const result = ok(await cfo.post('/corporate/calculate', { kind: 'dcf', assumptions: dcf }));
    assert.equal(figure(result, 'Enterprise value'), '1000.00');
    assert.equal(ok(await cfo.get(`/corporate/models?entityId=${w.entityId}`)).length, 0);
    // A model output is never an actual: a DCF rests on projected cash flows, so it is FORECAST, with the reason (migration 095).
    assert.equal(result.calculation_status, 'FORECAST');
    assert.match(result.calculation_note, /projected cash flows/);
  });

  it('refuses numbers, so a float can never enter a model', async () => {
    assert.equal((await cfo.post('/corporate/calculate', { kind: 'dcf', assumptions: { wacc: 10 } })).status, 400);
  });

  it('explains an impossible model instead of guessing', async () => {
    const res = await cfo.post('/corporate/calculate', { kind: 'dcf', assumptions: { ...dcf, wacc: '0', terminal_growth: '5' } });
    assert.equal(res.status, 422);
    assert.match(res.body.message, /WACC must exceed/);
  });

  it('saves versions that stay as they were', async () => {
    id = ok(await cfo.post('/corporate/models', { entityId: w.entityId, kind: 'dcf', name: 'Base', assumptions: dcf }), 201).id;
    assert.equal((await cfo.post('/corporate/models', { entityId: w.entityId, kind: 'dcf', name: 'Base', assumptions: dcf })).status, 409);
    ok(await cfo.post(`/corporate/models/${id}/versions`, { assumptions: { ...dcf, net_debt: '300' }, note: 'More debt' }), 201);
    const model = ok(await cfo.get(`/corporate/models/${id}`));
    assert.deepEqual(model.versions.map((v: any) => v.version_no), [2, 1]);
    assert.equal(figure(model.versions[1].result, 'Equity value'), '800.00');
    assert.equal(figure(model.versions[0].result, 'Equity value'), '700.00');
    await assert.rejects(w.db.run('UPDATE finance_model_versions SET note = ? WHERE model_id = ?', ['x', id]));
    await assert.rejects(w.db.run('DELETE FROM finance_model_versions WHERE model_id = ?', [id]));
  });

  it('never touches the ledger', async () => {
    const [{ n }] = await w.db.query(`SELECT COUNT(*) AS n FROM journals WHERE source LIKE 'CORP%'`);
    assert.equal(Number(n), 0);
  });

  it('builds a football field from the latest saved range of each valuation', async () => {
    ok(await cfo.post('/corporate/models', {
      entityId: w.entityId, kind: 'comps', name: 'Peers',
      assumptions: { target_ebitda: '50', peers: [{ name: 'A', enterprise_value: '1000', ebitda: '100' }, { name: 'B', enterprise_value: '1200', ebitda: '100' }] },
    }), 201);
    const field = ok(await cfo.get(`/corporate/football-field?entityId=${w.entityId}`));
    // 10x and 12x: the interquartile range is 10.5x to 11.5x, on EBITDA of 50.
    assert.deepEqual(field.find((f: any) => f.name === 'Peers').low, '525.00');
    assert.equal(field.find((f: any) => f.name === 'Base').version, 2);
  });

  it('measures capital structure from posted journals', async () => {
    const j = ok(await w.sessions.maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-03-15', narration: 'Capital',
      lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '1000' }, { accountId: w.account['3000'], currency: 'USD', credit: '1000' }],
    }), 201);
    ok(await maker.post(`/journals/${j.id}/submit`));
    await w.approveAndPost(j.id);
    const report = ok(await cfo.get(`/corporate/capital-structure?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    assert.equal(report.cash, '1000.0000');
    assert.equal(report.total_debt, '0.0000');
    assert.match(report.basis, /posted journals/);
  });

  it("fills a form from the company's own figures, and says why where it cannot", async () => {
    const kinds = ok(await cfo.get('/corporate/kinds'));
    assert.equal(kinds.find((k: any) => k.code === 'wacc').fields.find((f: any) => f.key === 'debt_value').source, 'measure:total_debt');
    const r = ok(await cfo.post('/corporate/models/prefill', { entityId: w.entityId, periodId: w.period['2026-03'], kind: 'wacc' }));
    assert.equal(r.values.debt_value, '0'); // the ledger holds no debt: a real zero, from the ledger
    const reasons = Object.fromEntries(r.missing.map((m: any) => [m.key, m.reason]));
    assert.match(reasons.pre_tax_cost_of_debt, /no debt/); // its cost cannot be read, so it is not filled with zero
    assert.ok(!('pre_tax_cost_of_debt' in r.values));
    assert.match(r.basis.measures, /Twelve months/);
    // A form about another company names no sources and gets nothing.
    assert.deepEqual(ok(await cfo.post('/corporate/models/prefill', { entityId: w.entityId, periodId: w.period['2026-03'], kind: 'earnout' })).values, {});
    assert.equal((await w.sessions.stranger.post('/corporate/models/prefill', { entityId: w.entityId, periodId: w.period['2026-03'], kind: 'wacc' })).status, 404);
  });

  it('keeps other tenants and restricted roles out', async () => {
    assert.equal((await w.sessions.stranger.get(`/corporate/models/${id}`)).status, 404);
    assert.equal((await w.sessions.stranger.get(`/corporate/models?entityId=${w.entityId}`)).status, 404);
    assert.equal((await auditor.post('/corporate/models', { entityId: w.entityId, kind: 'dcf', name: 'No', assumptions: dcf })).status, 403);
    ok(await auditor.get(`/corporate/models/${id}`));
  });
});

describe('deals', () => {
  let id: string;

  it('runs a deal through stages, with stages as data', async () => {
    const options = ok(await cfo.get('/deals/options'));
    assert.ok(options.stages.some((s: any) => s.needs_approval));
    id = ok(await cfo.post('/deals', { entityId: w.entityId, code: 'D1', name: 'Project One', typeCode: 'ACQUISITION', counterparty: 'Target', indicativeValue: '1000000' }), 201).id;
    assert.equal(ok(await cfo.get(`/deals/${id}`)).stage_code, 'ORIGINATION');
    assert.equal(ok(await cfo.post(`/deals/${id}/stage`, { stageCode: 'SCREENING' })).moved, true);
    assert.equal(ok(await cfo.get(`/deals/${id}`)).timeline.length, 2);
  });

  it('holds a controlled stage for a second person', async () => {
    const { moved, requestId } = ok(await cfo.post(`/deals/${id}/stage`, { stageCode: 'DILIGENCE', note: 'Ready' }));
    assert.equal(moved, false);
    assert.equal(ok(await cfo.get(`/deals/${id}`)).stage_code, 'SCREENING');
    assert.equal((await cfo.post(`/deals/${id}/stage`, { stageCode: 'DILIGENCE' })).status, 409);
    assert.equal((await cfo.post(`/deals/requests/${requestId}/decide`, { approve: true })).status, 403, 'the requester cannot approve');
    assert.equal((await maker.post(`/deals/requests/${requestId}/decide`, { approve: true })).status, 403, 'no approval permission');
    ok(await w.sessions.admin.post(`/deals/requests/${requestId}/decide`, { approve: true }));
    assert.equal(ok(await cfo.get(`/deals/${id}`)).stage_code, 'DILIGENCE');
    assert.equal((await w.sessions.admin.post(`/deals/requests/${requestId}/decide`, { approve: true })).status, 404);
  });

  it('tracks diligence with evidence references', async () => {
    const task = ok(await cfo.post(`/deals/${id}/tasks`, { areaCode: 'TAX', title: 'Tax review' }), 201).id;
    assert.equal((await cfo.post(`/deals/${id}/tasks`, { areaCode: 'NOPE', title: 'x' })).status, 422);
    ok(await cfo.patch(`/deals/tasks/${task}`, { isDone: true, evidenceReference: 'Data room 4.2' }));
    const list = ok(await cfo.get(`/deals?entityId=${w.entityId}`));
    assert.deepEqual([list[0].tasks, list[0].tasks_done], [1, 1]);
  });

  it('keeps other tenants out', async () => {
    assert.equal((await w.sessions.stranger.get(`/deals/${id}`)).status, 404);
    assert.equal((await w.sessions.stranger.post(`/deals/${id}/stage`, { stageCode: 'ABANDONED' })).status, 404);
    assert.equal((await maker.post('/deals', { entityId: w.entityId, code: 'D2', name: 'x', typeCode: 'MERGER', counterparty: 'y' })).status, 403);
  });

  it("files a deal's models under it, and only a deal of the same company", async () => {
    const lbo = {
      entry_ebitda: '100', entry_multiple: '8', tranches: [{ name: 'Senior', multiple: '4', rate: '10', amortisation: '' }], ebitda_growth: '10', exit_multiple: '8', holding_years: '2',
    };
    const model = ok(await cfo.post('/corporate/models', { entityId: w.entityId, dealId: id, kind: 'lbo', name: 'Project One LBO', assumptions: lbo }), 201);
    assert.equal(model.result.detail.exit.irr, '34.72'); // worked by hand in the engine's tests
    const filed = ok(await cfo.get(`/corporate/models?entityId=${w.entityId}&dealId=${id}`));
    assert.deepEqual(filed.map((m: any) => [m.name, m.deal_name]), [['Project One LBO', 'Project One']]);
    assert.equal(ok(await cfo.get(`/corporate/models/${model.id}`)).deal_id, id);
    const elsewhere = ok(await w.sessions.cfo.post('/deals', { entityId: w.jpyEntityId, code: 'D3', name: 'Elsewhere', typeCode: 'ACQUISITION', counterparty: 'z' }), 201).id;
    assert.equal((await cfo.post('/corporate/models', { entityId: w.entityId, dealId: elsewhere, kind: 'lbo', name: 'Wrong', assumptions: lbo })).status, 422);
    assert.equal((await cfo.get(`/corporate/models?entityId=${w.entityId}&dealId=${elsewhere}`)).status, 422, 'refuses deal of another entity');

    // Same company, different deal isolation
    const deal2 = ok(await cfo.post('/deals', { entityId: w.entityId, code: 'D4', name: 'Project Two', typeCode: 'ACQUISITION', counterparty: 'Alpha' }), 201).id;
    const deal2Models = ok(await cfo.get(`/corporate/models?entityId=${w.entityId}&dealId=${deal2}`));
    assert.equal(deal2Models.length, 0, 'new deal has no models filed under it');

    // Unassigned model created at entity level without a deal
    const unassigned = ok(await cfo.post('/corporate/models', { entityId: w.entityId, kind: 'lbo', name: 'Entity Level LBO', assumptions: lbo }), 201);
    assert.equal(ok(await cfo.get(`/corporate/models/${unassigned.id}`)).deal_id, null);

    // Strict deal query does NOT leak entity-level unassigned models
    const strictDealModels = ok(await cfo.get(`/corporate/models?entityId=${w.entityId}&dealId=${id}`));
    assert.deepEqual(strictDealModels.map((m: any) => m.name), ['Project One LBO']);

    // Explicit includeUnassigned=true includes both deal models and unassigned models
    const combinedModels = ok(await cfo.get(`/corporate/models?entityId=${w.entityId}&dealId=${id}&includeUnassigned=true`));
    assert.ok(combinedModels.some((m: any) => m.name === 'Project One LBO'));
    assert.ok(combinedModels.some((m: any) => m.name === 'Entity Level LBO'));
  });

  it('tracks diligence progress, findings, actions and documents', async () => {
    const task = ok(await cfo.post(`/deals/${id}/tasks`, { areaCode: 'FINANCIAL', title: 'Quality of earnings' }), 201).id;
    ok(await cfo.post(`/deals/${id}/tasks`, { areaCode: 'FINANCIAL', title: 'Net debt review' }), 201);
    ok(await cfo.patch(`/deals/tasks/${task}`, { started: true }));
    let d = ok(await cfo.get(`/deals/${id}/diligence`));
    // The tax task from earlier is done; of the two financial ones, one is started and none done.
    assert.deepEqual([d.totals.items, d.totals.done, d.totals.in_progress, d.totals.not_started, d.totals.progress_pct], [3, 1, 1, 1, 33.3]);
    const finding = ok(await cfo.post(`/deals/${id}/findings`, { areaCode: 'FINANCIAL', title: 'Revenue recognised early', riskCode: 'HIGH' }), 201).id;
    ok(await cfo.post(`/deals/${id}/findings`, { areaCode: 'FINANCIAL', title: 'Minor', riskCode: 'LOW' }), 201);
    const action = ok(await cfo.post(`/deals/${id}/actions`, { title: 'Restate revenue', findingId: finding, dueOn: '2020-01-31' }), 201).id;
    ok(await cfo.post(`/deals/${id}/documents`, { areaCode: 'FINANCIAL', title: 'Audited accounts', location: 'Data room 1.1' }), 201);
    ok(await cfo.post(`/deals/${id}/documents`, { areaCode: 'FINANCIAL', title: 'Audited accounts', location: 'Data room 1.1 v2' }), 201);
    d = ok(await cfo.get(`/deals/${id}/diligence`));
    assert.equal(d.areas.find((a: any) => a.code === 'FINANCIAL').risk_code, 'HIGH');
    assert.deepEqual([d.totals.high_risk_open, d.totals.open_actions, d.totals.overdue_actions], [1, 1, 1]);
    assert.deepEqual(d.documents.map((x: any) => x.version_no), [2, 1]);
    assert.equal((await cfo.patch(`/deals/findings/${finding}`, { resolved: true })).status, 422, 'a resolution must be written down');
    ok(await cfo.patch(`/deals/findings/${finding}`, { resolved: true, resolution: 'Restated' }));
    ok(await cfo.patch(`/deals/actions/${action}`, { done: true }));
    ok(await cfo.patch(`/deals/documents/${d.documents[0].id}`, { statusCode: 'REVIEWED' }));
    d = ok(await cfo.get(`/deals/${id}/diligence`));
    assert.deepEqual([d.areas.find((a: any) => a.code === 'FINANCIAL').risk_code, d.totals.high_risk_open, d.totals.open_actions, d.totals.documents_reviewed], ['LOW', 0, 0, 1]);
    assert.equal((await w.sessions.stranger.get(`/deals/${id}/diligence`)).status, 404);
    assert.equal((await w.sessions.stranger.patch(`/deals/findings/${finding}`, { riskCode: 'LOW' })).status, 404);
  });

  it("blends the deal's valuations, equally until weights are set", async () => {
    const save = (kind: string, name: string, assumptions: object) => cfo.post('/corporate/models', { entityId: w.entityId, dealId: id, kind, name, assumptions });
    const dcfId = ok(await save('dcf', 'Project One DCF', { ...dcf, net_debt: '200' }), 201).id; // EV 1000, as in the engine's tests
    const compsId = ok(await save('comps', 'Project One peers', {
      target_ebitda: '50', net_debt: '200', peers: [{ name: 'A', enterprise_value: '1000', ebitda: '100' }, { name: 'B', enterprise_value: '1200', ebitda: '100' }],
    }), 201).id; // 11x median on 50 = 550
    const read = () => cfo.get(`/corporate/valuation-summary?entityId=${w.entityId}&dealId=${id}`);
    let s = ok(await read());
    assert.equal(s.blend.equal_weights, true);
    assert.equal(s.blend.blended.enterprise_value, '775.00');
    assert.equal(s.blend.implied_multiples.ebitda, '15.50');
    assert.equal(s.blend.offer.position, 'ABOVE'); // the deal's indicative value of 1,000,000
    assert.equal(s.multiples.peer_median, '11.00');
    ok(await cfo.put('/corporate/valuation-weights', { entityId: w.entityId, dealId: id, weights: [{ modelId: dcfId, weight: '60' }, { modelId: compsId, weight: '40' }] }));
    s = ok(await read());
    assert.equal(s.blend.blended.enterprise_value, '820.00'); // 600 + 220
    assert.deepEqual(s.methods.map((m: any) => m.weight), ['60.00', '40.00']);
    assert.equal((await cfo.put('/corporate/valuation-weights', { entityId: w.entityId, dealId: id, weights: [{ modelId: dcfId, weight: '60' }] })).status, 422);
    assert.equal((await maker.put('/corporate/valuation-weights', { entityId: w.entityId, dealId: id, weights: [] })).status, 403);
  });
});
