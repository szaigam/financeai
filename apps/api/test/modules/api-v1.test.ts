import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { resolveV1 } from '../../src/v1.js';
import { type Session, startWorld, type World } from '../harness.js';

let w: World;
let admin: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
/** A v1 answer: the envelope, with its data. */
const v1 = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body).sort(), ['data', 'errors', 'metadata', 'success', 'warnings']);
  assert.equal(res.body.metadata.apiVersion, 'v1');
  assert.ok(res.body.metadata.requestId);
  return res.body;
};

before(async () => {
  w = await startWorld({ name: 'apiv1', calcPort: 18197 });
  admin = w.sessions.admin;
});
after(async () => { await w.close(); });

describe('versioned API', () => {
  it('serves the canonical names from the existing controllers', () => {
    assert.equal(resolveV1('GET', '/api/v1/trial-balance?entityId=e&periodId=p'), '/api/reports/trial-balance?entityId=e&periodId=p');
    assert.equal(resolveV1('GET', '/api/v1/general-ledger?accountId=a'), '/api/ledger?accountId=a');
    assert.equal(resolveV1('POST', '/api/v1/journal-entries/j1/submit'), '/api/journals/j1/submit');
    assert.equal(resolveV1('GET', '/api/v1/companies'), '/api/clients');
    assert.equal(resolveV1('POST', '/api/v1/companies'), '/api/entities');
    assert.equal(resolveV1('GET', '/api/v1/budgets?entityId=e'), '/api/planning/versions?entityId=e&kind=BUDGET');
    assert.equal(resolveV1('GET', '/api/v1/financial-statements/balance-sheet'), '/api/reports/balance-sheet');
    assert.equal(resolveV1('GET', '/api/v1/context'), '/api/context', 'any other route keeps its own name');
  });

  it('wraps every answer in one envelope, with the same data as /api', async () => {
    const plain = ok(await admin.get(`/reports/trial-balance?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    const res = v1(await admin.get(`/v1/trial-balance?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    assert.equal(res.success, true);
    assert.deepEqual(res.data.totals, plain.totals);
    assert.equal(res.metadata.companyId, w.entityId);
    assert.deepEqual(res.errors, []);
  });

  it('reports errors in the envelope: validation, permission, another organisation', async () => {
    const invalid = v1(await admin.get('/v1/general-ledger'), 400);
    assert.equal(invalid.success, false);
    assert.equal(invalid.data, null);
    assert.equal(invalid.errors[0].code, 'INVALID_REQUEST');
    assert.ok(invalid.errors[0].message);
    const forbidden = v1(await w.sessions.auditor.post('/v1/journal-entries', { entityId: w.entityId }), 403);
    assert.equal(forbidden.errors[0].code, 'FORBIDDEN');
    const stranger = v1(await w.sessions.stranger.get(`/v1/trial-balance?entityId=${w.entityId}&periodId=${w.period['2026-03']}`), 404);
    assert.equal(stranger.errors[0].code, 'NOT_FOUND');
  });

  it('gives each metric its value, unit, period, status, formula and source', async () => {
    const before = v1(await admin.get(`/v1/financial-metrics?entityId=${w.entityId}&periodId=${w.period['2026-03']}&metrics=current_ratio,gross_margin`));
    assert.ok(before.data.metrics.every((m: any) => m.status === 'NOT_CALCULATED'));
    assert.ok(before.warnings.some((x: string) => /No calculation has run/.test(x)));
    // Calculations need posted figures for the period.
    const j = ok(await w.sessions.maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-03-05', narration: 'Opening cash',
      lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '500' }, { accountId: w.account['3000'], currency: 'USD', credit: '500' }],
    }), 201);
    ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
    await w.approveAndPost(j.id);
    ok(await admin.post('/formulas/execute', { entityId: w.entityId, periodId: w.period['2026-03'] }));
    const res = v1(await admin.get(`/v1/financial-metrics?entityId=${w.entityId}&periodId=${w.period['2026-03']}&metrics=current_ratio,gross_margin,no_such_metric`));
    const ratio = res.data.metrics.find((m: any) => m.metric === 'current_ratio');
    assert.equal(ratio.unit, 'TIMES');
    assert.equal(ratio.formula, 'INP-001 / INP-004');
    assert.equal(ratio.source.formulaId, 'RAT-LIQ-01');
    assert.ok(ratio.source.runId);
    assert.ok(['CALCULATED', 'MISSING_INPUT', 'NOT_APPLICABLE', 'UNVERIFIED', 'BLOCKED'].includes(ratio.status));
    if (ratio.value === null) assert.ok(ratio.explanation, 'a missing value says why');
    assert.equal(res.data.metrics.find((m: any) => m.metric === 'gross_margin').unit, 'PERCENT');
    assert.ok(res.warnings.some((x: string) => /no_such_metric/.test(x)));
  });
});

describe('figures from more than one source', () => {
  const importJournal = async (ref: string) => {
    const batch = ok(await admin.post('/org/imports', {
      kind: 'JOURNALS', fileName: `${ref}.csv`, entityId: w.entityId,
      csv: `journal_ref,date,narration,account_code,debit,credit\n${ref},2026-03-12,Sales ${ref},1000,250,\n${ref},2026-03-12,Sales ${ref},4000,,250\n`,
    }), 201);
    ok(await admin.post(`/org/imports/${batch.id}/commit`));
    const [link] = await w.db.query('SELECT journal_id FROM import_journals WHERE batch_id = ?', [batch.id]);
    await w.approveAndPost(link.journal_id);
    return { batch: batch.id, journal: link.journal_id };
  };

  it('finds the same balance brought in twice, and keeps both until a person chooses', async () => {
    const first = await importJournal('SRC-A');
    const second = await importJournal('SRC-B');
    const res = v1(await admin.get(`/v1/source-conflicts?entityId=${w.entityId}&periodId=${w.period['2026-03']}`));
    assert.equal(res.data.status, 'CONFLICTING');
    assert.ok(res.data.sources.some((s: any) => s.key === `FILE:${first.batch}`));
    const cash = res.data.conflicts.find((c: any) => c.code === '1000');
    assert.equal(cash.by_source.length, 2);
    assert.deepEqual(cash.by_source.map((s: any) => s.debit).sort(), ['250.0000', '250.0000']);
    // Nothing is combined or removed by looking.
    assert.equal((await w.db.query('SELECT status FROM journals WHERE id = ?', [second.journal]))[0].status, 'POSTED');

    // Only someone allowed to reverse journals chooses the authoritative source.
    assert.equal((await w.sessions.auditor.post('/data-quality/source-conflicts/resolve', { entityId: w.entityId, periodId: w.period['2026-03'], authoritativeSource: `FILE:${first.batch}`, reason: 'x' })).status, 403);
    const resolved = ok(await w.sessions.checker.post('/data-quality/source-conflicts/resolve', {
      entityId: w.entityId, periodId: w.period['2026-03'], authoritativeSource: `FILE:${first.batch}`, reason: 'The second file repeats the first',
    }));
    assert.equal(resolved.reversed_journals.length, 1);
    assert.equal(resolved.after.status, 'SINGLE_SOURCE');
    assert.equal(resolved.after.decisions.length, 1);
    assert.ok(resolved.recalculation.run_id, 'the affected results are worked out again');
    // The superseded journal is reversed, not deleted: the previous version stays in the ledger.
    assert.equal((await w.db.query('SELECT status FROM journals WHERE id = ?', [second.journal]))[0].status, 'REVERSED');
    assert.equal((await w.sessions.checker.post('/data-quality/source-conflicts/resolve', {
      entityId: w.entityId, periodId: w.period['2026-03'], authoritativeSource: `FILE:${first.batch}`, reason: 'again',
    })).status, 409);
    assert.equal((await w.sessions.stranger.get(`/data-quality/source-conflicts?entityId=${w.entityId}&periodId=${w.period['2026-03']}`)).status, 404);
  });
});
