import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
const ids: Record<string, string> = {};

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const journal = async (date: string, lines: [string, string, string][]) => {
  const created = ok(await w.sessions.maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration: 'Test',
    lines: lines.map(([code, debit, credit]) => ({ accountId: w.account[code], currency: 'USD', debit, credit })),
  }), 201);
  ok(await w.sessions.maker.post(`/journals/${created.id}/submit`));
  await w.approveAndPost(created.id);
  return created.id as string;
};
const range = (from = '2026-01-01', to = '2026-01-31') => `entityId=${w.entityId}&from=${from}&to=${to}`;
const rulesOf = (j: any) => Object.fromEntries(j.flags.map((f: any) => [f.rule, f.reasons]));

before(async () => {
  w = await startWorld({ name: 'anomalies', calcPort: 18144 });
  // An approval threshold of 50,000 for the CFO; journals below it need no special approver.
  ok(await w.sessions.admin.post('/automation/approval-rules', { minAmount: '50000', roleCode: 'CFO' }), 201);
  // 2026-01-03 is a Saturday. Every journal is posted today, long after January closed, so each is posted late.
  ids.weekend = await journal('2026-01-03', [['6000', '20000', '0'], ['1000', '0', '20000']]);
  ids.near = await journal('2026-01-14', [['6000', '45000', '0'], ['1000', '0', '45000']]);
  ids.plain = await journal('2026-01-14', [['1000', '1234.56', '0'], ['4000', '0', '1234.56']]);
});
after(async () => { await w?.close(); });

describe('anomaly detection', () => {
  it('runs the journal rules and scores each journal by the weights of the rules it meets', async () => {
    const r = ok(await w.sessions.auditor.get(`/anomalies/journals?${range()}`));
    assert.equal(r.totals.tested, 3);
    assert.equal(r.totals.flagged, 3);
    assert.equal(r.totals.open_reviews, 3);
    const by = Object.fromEntries(r.journals.map((j: any) => [j.id, j]));
    // Weekend 15 + late posting 10 + round amount 10 + rarely used accounts 15 = 50.
    assert.deepEqual(Object.keys(rulesOf(by[ids.weekend])).sort(), ['OUTSIDE_PERIOD', 'RARE_ACCOUNT', 'ROUND_AMOUNT', 'WEEKEND']);
    assert.equal(by[ids.weekend].score, 50);
    assert.equal(rulesOf(by[ids.weekend]).ROUND_AMOUNT.length, 2, 'both lines are 20,000');
    assert.equal(rulesOf(by[ids.weekend]).WEEKEND[0], 'Dated Saturday 2026-01-03, a non-working day.');
    // 45,000 is within 10% below the 50,000 threshold: 25 + round 10 + late 10 + rare 15 = 60.
    assert.equal(by[ids.near].score, 60);
    assert.equal(rulesOf(by[ids.near]).BELOW_THRESHOLD[0], 'Total 45,000.00 is 5,000.00 below the 50,000.00 threshold for approval by CFO (band 10%).');
    assert.equal(by[ids.near].total, '45000.0000');
    // 1,234.56 is not round, and revenue 4000 had no earlier line: late 10 + rare 15 = 25.
    assert.equal(by[ids.plain].score, 25);
    assert.deepEqual(r.journals.map((j: any) => j.id), [ids.near, ids.weekend, ids.plain], 'highest score first');
    const rules = Object.fromEntries(r.rules.map((x: any) => [x.code, x]));
    assert.equal(rules.SAME_USER.hits, 0, 'each journal had a second person approve it');
    assert.equal(rules.PERIOD_END.hits, 0, 'three journals are fewer than the five a period needs');
    assert.equal(rules.BELOW_THRESHOLD.ran, true);
    assert.ok(rules.LARGE_VS_HISTORY.params.some((p: any) => p.key === 'std_devs' && p.value === '3'));
  });

  it('tests leading digits against Benford and declines a conclusion on a small sample', async () => {
    const r = ok(await w.sessions.auditor.get(`/anomalies/benford?${range()}`));
    const [first, firstTwo] = r.tests;
    // Lines 20,000 x2, 45,000 x2 and 1,234.56 x2: first digits 2, 4 and 1, twice each.
    assert.equal(first.records, 6);
    assert.deepEqual(first.rows.slice(0, 4).map((x: any) => x.observed), [2, 2, 0, 2]);
    assert.equal(first.rows[0].observed_pct, '33.33');
    assert.equal(first.sufficient, false);
    assert.equal(first.conformity, null);
    assert.match(first.conclusion, /Too few records/);
    assert.equal(firstTwo.code, 'FIRST_TWO');
    assert.equal(firstTwo.rows.find((x: any) => x.digit === 45).observed, 2);
    assert.equal(firstTwo.rows.find((x: any) => x.digit === 12).observed, 2);
    const empty = ok(await w.sessions.auditor.get(`/anomalies/benford?${range('2026-02-01', '2026-02-28')}`));
    assert.equal(empty.tests[0].records, 0);
  });

  it('keeps every query inside the tenant and entity the person can reach', async () => {
    assert.equal((await w.sessions.stranger.get(`/anomalies/journals?${range()}`)).status, 404);
    assert.equal((await w.sessions.stranger.get(`/anomalies/benford?${range()}`)).status, 404);
    assert.equal((await w.sessions.stranger.patch(`/anomalies/reviews/${ids.weekend}`, { statusCode: 'INVESTIGATING' })).status, 404);
    assert.equal((await w.sessions.auditor.get(`/anomalies/journals?entityId=${w.entityId}&from=2026-02-01&to=2026-01-01`)).status, 400);
  });

  it('records reviews, needs a note to clear, and reopens when a new rule flags the journal', async () => {
    const checker = w.sessions.checker;
    assert.equal((await w.sessions.maker.patch(`/anomalies/reviews/${ids.weekend}`, { statusCode: 'INVESTIGATING' })).status, 403, 'viewing does not allow reviewing');
    assert.equal((await checker.patch(`/anomalies/reviews/${ids.weekend}`, { statusCode: 'NOPE' })).status, 422);
    assert.equal((await checker.patch(`/anomalies/reviews/${ids.weekend}`, { statusCode: 'CLEARED' })).status, 422, 'clearing needs a note');
    ok(await checker.patch(`/anomalies/reviews/${ids.weekend}`, { statusCode: 'INVESTIGATING' }));
    const saved = ok(await checker.patch(`/anomalies/reviews/${ids.weekend}`, { statusCode: 'CLEARED', note: 'Rent paid in advance under the lease.' }));
    assert.deepEqual(saved.rule_codes.sort(), ['OUTSIDE_PERIOD', 'RARE_ACCOUNT', 'ROUND_AMOUNT', 'WEEKEND']);

    let r = ok(await w.sessions.auditor.get(`/anomalies/journals?${range()}`));
    let row = r.journals.find((j: any) => j.id === ids.weekend);
    assert.equal(row.review.status_code, 'CLEARED');
    assert.equal(row.review.note, 'Rent paid in advance under the lease.');
    assert.equal(row.review.reviewed_by_name, 'checker');
    assert.equal(r.totals.open_reviews, 2);

    const [log] = await w.db.query(`SELECT detail FROM audit_log WHERE action = 'anomaly.reviewed' AND subject_id = ? ORDER BY created_at DESC LIMIT 1`, [ids.weekend]);
    assert.equal(JSON.parse(log.detail).status, 'CLEARED');

    // Had the review been made before the weekend rule flagged it, the new indicator reopens the journal.
    await w.db.run(`UPDATE anomaly_reviews SET rule_codes = 'OUTSIDE_PERIOD,RARE_ACCOUNT,ROUND_AMOUNT' WHERE journal_id = ?`, [ids.weekend]);
    r = ok(await w.sessions.auditor.get(`/anomalies/journals?${range()}`));
    row = r.journals.find((j: any) => j.id === ids.weekend);
    assert.equal(row.review.status_code, 'OPEN');
    assert.equal(row.review.stored_status_code, 'CLEARED');
    assert.deepEqual(row.review.new_rules_since_review, ['WEEKEND']);
  });

  it('takes rule parameters from the master table', async () => {
    await w.db.run(`UPDATE anomaly_rule_params SET value = '5,6' WHERE rule_code = 'WEEKEND' AND param_key = 'weekend_days'`);
    await w.db.run(`UPDATE anomaly_rules SET is_active = 0 WHERE code = 'RARE_ACCOUNT'`);
    const r = ok(await w.sessions.auditor.get(`/anomalies/journals?${range()}`));
    const by = Object.fromEntries(r.journals.map((j: any) => [j.id, j]));
    // Saturday is still a weekend day under a Friday-Saturday weekend; the rare-account rule no longer runs.
    assert.ok(rulesOf(by[ids.weekend]).WEEKEND);
    assert.equal(by[ids.weekend].score, 35);
    assert.ok(!r.rules.some((x: any) => x.code === 'RARE_ACCOUNT'));
  });
});
