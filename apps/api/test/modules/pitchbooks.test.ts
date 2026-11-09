import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let cfo: Session;
let admin: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

before(async () => {
  w = await startWorld({ name: 'pitchbooks', calcPort: 18116 });
  cfo = w.sessions.cfo;
  admin = w.sessions.admin;
  const j = ok(await w.sessions.maker.post('/journals', {
    entityId: w.entityId, journalDate: '2026-03-15', narration: 'Sale', lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '900' }, { accountId: w.account['4000'], currency: 'USD', credit: '900' }],
  }), 201);
  ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
  await w.approveAndPost(j.id);
});
after(async () => { await w.close(); });

describe('pitchbooks', () => {
  let id: string;
  let model: string;

  it('starts with the usual sections, figures drawn from the ledger and models', async () => {
    model = ok(await cfo.post('/corporate/models', {
      entityId: w.entityId, kind: 'comps', name: 'Peers', assumptions: { target_ebitda: '50', peers: [{ name: 'A', enterprise_value: '1000', ebitda: '100' }] },
    }), 201).id;
    id = ok(await cfo.post('/pitchbooks', { entityId: w.entityId, periodId: w.period['2026-03'], title: 'Project One', preparedFor: 'Board' }), 201).id;
    const book = ok(await cfo.get(`/pitchbooks/${id}`));
    assert.deepEqual(book.sections.map((s: any) => s.type_code), ['SUMMARY', 'FINANCIALS', 'RATIOS', 'VALUATION', 'DISCLAIMER'], 'no deal section without a deal');
    const revenue = book.sections.find((s: any) => s.type_code === 'FINANCIALS').data.income.find((r: any) => /revenue/i.test(r.label ?? ''));
    assert.equal(revenue.current, '900.0000');
    assert.equal(book.sections.find((s: any) => s.type_code === 'VALUATION').data[0].low, '500.00');
  });

  it('adds a model section and edits commentary', async () => {
    assert.equal((await cfo.post(`/pitchbooks/${id}/sections`, { typeCode: 'MODEL', heading: 'Peers' })).status, 422);
    const section = ok(await cfo.post(`/pitchbooks/${id}/sections`, { typeCode: 'MODEL', heading: 'Peers', modelId: model }), 201).id;
    ok(await cfo.patch(`/pitchbooks/sections/${section}`, { commentary: 'Our view' }));
    const book = ok(await cfo.get(`/pitchbooks/${id}`));
    const added = book.sections.find((s: any) => s.id === section);
    assert.equal(added.commentary, 'Our view');
    assert.ok(added.data.result.summary.length);
  });

  it('freezes figures when a second person finalises', async () => {
    assert.equal((await cfo.post(`/pitchbooks/${id}/finalise`)).status, 403);
    ok(await admin.post(`/pitchbooks/${id}/finalise`));
    const j = ok(await w.sessions.maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-03-20', narration: 'Later sale', lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '100' }, { accountId: w.account['4000'], currency: 'USD', credit: '100' }],
    }), 201);
    ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
    await w.approveAndPost(j.id);
    const book = ok(await cfo.get(`/pitchbooks/${id}`));
    assert.equal(book.frozen, true);
    assert.equal(book.sections.find((s: any) => s.type_code === 'FINANCIALS').data.income.find((r: any) => /revenue/i.test(r.label ?? '')).current, '900.0000');
    assert.equal((await cfo.patch(`/pitchbooks/${id}`, { title: 'Changed' })).status, 409);
    await assert.rejects(w.db.run(`UPDATE pitchbooks SET title = 'x' WHERE id = ?`, [id]));
  });

  it('copies a final pitchbook into a new draft with current figures', async () => {
    const copy = ok(await cfo.post(`/pitchbooks/${id}/copy`), 201).id;
    const book = ok(await cfo.get(`/pitchbooks/${copy}`));
    assert.equal(book.status, 'DRAFT');
    assert.equal(book.sections.find((s: any) => s.type_code === 'FINANCIALS').data.income.find((r: any) => /revenue/i.test(r.label ?? '')).current, '1000.0000');
  });

  it('keeps other organisations and roles out', async () => {
    assert.equal((await w.sessions.stranger.get(`/pitchbooks/${id}`)).status, 404);
    assert.equal((await w.sessions.maker.post('/pitchbooks', { entityId: w.entityId, periodId: w.period['2026-03'], title: 'x' })).status, 403);
    assert.equal((await cfo.post('/pitchbooks', { entityId: w.entityId, periodId: w.period['2026-03'], dealId: 'nope', title: 'x' })).status, 422);
  });
});
