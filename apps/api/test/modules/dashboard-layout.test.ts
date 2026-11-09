import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const get = (who: string) => w.sessions[who].get('/workspace/dashboard-layout?dashboard=WORKSPACE');

before(async () => { w = await startWorld({ name: 'dashboard_layout', calcPort: 18132 }); });
after(async () => { await w.close(); });

describe('arranged dashboards', () => {
  it('start from the standard layout, without panels the person may not see', async () => {
    const d = ok(await get('cfo'));
    assert.equal(d.source, 'DEFAULT');
    assert.deepEqual(d.layout.map((i: any) => i.code).slice(0, 3), ['trend', 'margins', 'insights']);
    assert.ok(d.widgets.some((w: any) => w.code === 'aging'), 'the CFO reads the ledger, so sees aging');
    const employee = await w.addUser('emp', 'EMPLOYEE');
    const e = ok(await employee.get('/workspace/dashboard-layout?dashboard=WORKSPACE'));
    assert.equal(e.widgets.some((x: any) => x.code === 'aging'), false, 'aging needs ledger.read');
    assert.equal(e.layout.some((x: any) => x.code === 'aging'), false);
    assert.equal((await w.sessions.cfo.get('/workspace/dashboard-layout?dashboard=NOPE')).status, 422);
  });

  it('keep a person’s own layout, for them only', async () => {
    ok(await w.sessions.cfo.put('/workspace/dashboard-layout', { dashboard: 'WORKSPACE', scope: 'PERSONAL', layout: [{ code: 'health', size: 3 }, { code: 'trend', size: 2 }] }));
    const d = ok(await get('cfo'));
    assert.equal(d.source, 'PERSONAL');
    assert.deepEqual(d.layout, [{ code: 'health', size: 3 }, { code: 'trend', size: 2 }]);
    assert.equal(ok(await get('maker')).source, 'DEFAULT', 'nobody else is affected');
    assert.equal((await w.sessions.cfo.put('/workspace/dashboard-layout', { dashboard: 'WORKSPACE', scope: 'PERSONAL', layout: [{ code: 'bogus', size: 1 }] })).status, 422);
    assert.equal((await w.sessions.cfo.put('/workspace/dashboard-layout', { dashboard: 'WORKSPACE', scope: 'PERSONAL', layout: [{ code: 'trend', size: 1 }, { code: 'trend', size: 2 }] })).status, 422);
    assert.equal((await w.sessions.cfo.put('/workspace/dashboard-layout', { dashboard: 'WORKSPACE', scope: 'PERSONAL', layout: [{ code: 'trend', size: 4 }] })).status, 400);
  });

  it('let an organisation administrator set everyone’s starting layout, which personal layouts still override', async () => {
    assert.equal((await w.sessions.maker.put('/workspace/dashboard-layout', { dashboard: 'WORKSPACE', scope: 'ORGANISATION', layout: [{ code: 'trend', size: 3 }] })).status, 403);
    ok(await w.sessions.admin.put('/workspace/dashboard-layout', { dashboard: 'WORKSPACE', scope: 'ORGANISATION', layout: [{ code: 'cash_runway', size: 2 }, { code: 'insights', size: 1 }] }));
    const maker = ok(await get('maker'));
    assert.deepEqual([maker.source, maker.layout.map((i: any) => i.code)], ['ORGANISATION', ['cash_runway', 'insights']]);
    assert.equal(ok(await get('cfo')).source, 'PERSONAL');
    assert.equal(ok(await get('stranger')).source, 'DEFAULT', 'another organisation keeps its own');
    const [audit] = await w.db.query(`SELECT action FROM audit_log WHERE action = 'dashboard.organisation_layout_set'`);
    assert.ok(audit);
  });

  it('fall back when a saved layout is removed', async () => {
    ok(await w.sessions.cfo.delete('/workspace/dashboard-layout?dashboard=WORKSPACE'));
    assert.equal(ok(await get('cfo')).source, 'ORGANISATION');
    assert.equal((await w.sessions.maker.delete('/workspace/dashboard-layout?dashboard=WORKSPACE&scope=ORGANISATION')).status, 403);
    ok(await w.sessions.admin.delete('/workspace/dashboard-layout?dashboard=WORKSPACE&scope=ORGANISATION'));
    assert.equal(ok(await get('cfo')).source, 'DEFAULT');
  });

  it('drop a panel withdrawn from the catalogue out of saved layouts', async () => {
    ok(await w.sessions.cfo.put('/workspace/dashboard-layout', { dashboard: 'WORKSPACE', scope: 'PERSONAL', layout: [{ code: 'aging', size: 1 }, { code: 'trend', size: 1 }] }));
    await w.db.run(`UPDATE dashboard_widgets SET permission_code = 'org.manage' WHERE code = 'aging'`);
    assert.deepEqual(ok(await get('cfo')).layout.map((i: any) => i.code), ['trend']);
    await w.db.run(`UPDATE dashboard_widgets SET permission_code = 'ledger.read' WHERE code = 'aging'`);
  });
});
