import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';
import { ReportBuilderService } from '../../src/modules/platform/reports.js';

let w: World;
let runner: ReportBuilderService;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};

before(async () => {
  w = await startWorld({ name: 'reportschedules', calcPort: 18199 });
  runner = w.app.get(ReportBuilderService);
  const j = ok(await w.sessions.maker.post('/journals', {
    entityId: w.entityId, journalDate: '2026-03-15', narration: 'Sale', lines: [{ accountId: w.account['1000'], currency: 'USD', debit: '900' }, { accountId: w.account['4000'], currency: 'USD', credit: '900' }],
  }), 201);
  ok(await w.sessions.maker.post(`/journals/${j.id}/submit`));
  await w.approveAndPost(j.id);
});
after(async () => { await w.close(); });

describe('report schedules', () => {
  let definition: string;
  let schedule: string;

  it('offers daily and weekly as well as monthly, quarterly and annual', async () => {
    const meta = ok(await w.sessions.admin.get('/report-builder/sources'));
    assert.deepEqual(meta.frequencies.map((f: any) => f.code).sort(), ['ANNUAL', 'DAILY', 'MONTHLY', 'QUARTERLY', 'WEEKLY']);
  });

  it('records a due schedule as not sent when no email provider is set up, and keeps its date', async () => {
    definition = ok(await w.sessions.admin.post('/report-builder/definitions', { name: 'TB', sourceCode: 'TRIAL_BALANCE', columns: ['code', 'name', 'closing_debit', 'closing_credit'] }), 201).id;
    schedule = ok(await w.sessions.admin.post('/report-builder/schedules', {
      definitionId: definition, entityId: w.entityId, frequencyCode: 'MONTHLY', recipients: 'finance@test.example', nextRunOn: '2026-04-01',
    }), 201).id;
    const results = await runner.runDueSchedules('2026-04-02');
    const mine = results.find((r) => r.id === schedule);
    assert.equal(mine?.status, 'NOT_CONFIGURED');
    assert.match(mine?.detail ?? '', /No email provider/);
    const [row] = await w.db.query('SELECT next_run_on, last_status, last_detail FROM report_schedules WHERE id = ?', [schedule]);
    assert.equal(String(row.next_run_on).slice(0, 10), '2026-04-01', 'not sent, so the date does not move on');
    assert.equal(row.last_status, 'NOT_CONFIGURED');
    const listed = ok(await w.sessions.admin.get('/report-builder/schedules')).find((s: any) => s.id === schedule);
    assert.equal(listed.last_status, 'NOT_CONFIGURED', 'the screen shows why nothing was sent');
    const logged = await w.db.query("SELECT status FROM email_delivery_logs WHERE template_code = 'REPORT_SCHEDULE'");
    assert.equal(logged.length, 0, 'nothing is logged as sent');
  });

  it('waits a day before trying a failed schedule again', async () => {
    const again = await runner.runDueSchedules('2026-04-02');
    assert.equal(again.find((r) => r.id === schedule), undefined);
  });

  it('does not run a schedule whose date has not come', async () => {
    const later = ok(await w.sessions.admin.post('/report-builder/schedules', {
      definitionId: definition, entityId: w.entityId, frequencyCode: 'WEEKLY', recipients: 'finance@test.example', nextRunOn: '2026-12-01',
    }), 201).id;
    const results = await runner.runDueSchedules('2026-04-02');
    assert.equal(results.find((r) => r.id === later), undefined);
  });

  it('refuses to send for an author who can no longer read reports', async () => {
    const id = ok(await w.sessions.admin.post('/report-builder/schedules', {
      definitionId: definition, entityId: w.entityId, frequencyCode: 'MONTHLY', recipients: 'finance@test.example', nextRunOn: '2026-04-01',
    }), 201).id;
    await w.db.run("UPDATE users SET is_active = 0 WHERE email = 'admin@test.example'");
    const results = await runner.runDueSchedules('2026-04-03');
    await w.db.run("UPDATE users SET is_active = 1 WHERE email = 'admin@test.example'");
    const mine = results.find((r) => r.id === id);
    assert.equal(mine?.status, 'FAILED');
    assert.match(mine?.detail ?? '', /can no longer read reports/);
  });
});
