import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let op: Session;
let tenantId: string;
let otherTenant: string;

const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };
const sub = async () => (await w.db.query('SELECT * FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]))[0];
const events = async (t = tenantId) => w.db.query('SELECT * FROM subscription_events WHERE tenant_id = ? ORDER BY occurred_at, event_code', [t]);

before(async () => {
  w = await startWorld({ name: 'subevents', calcPort: 18161 });
  tenantId = (await w.sessions.admin.get('/context')).body.tenant.id;
  otherTenant = (await w.sessions.stranger.get('/context')).body.tenant.id;
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'history@ops.example', name: 'History', password: PASSWORD });
  op = new Session();
  ok(await op.post('/platform/auth/login', { email: 'history@ops.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) }));
});
after(async () => { await w?.close(); });

describe('subscription events', () => {
  it('start with the sign-up, from the system', async () => {
    const [first] = await events();
    assert.equal(first.event_code, 'STARTED');
    assert.equal(first.source, 'SYSTEM');
    assert.equal(first.from_status, null);
    assert.equal(first.to_status, (await sub()).status);
  });

  it('record a customer scheduling and withdrawing a cancellation, with the dates that moved', async () => {
    await w.db.run(`UPDATE tenant_subscriptions SET status = 'ACTIVE', trial_ends_on = NULL, renews_on = '2099-01-01', grace_ends_on = '2099-01-08' WHERE tenant_id = ?`, [tenantId]);
    ok(await w.sessions.admin.post('/org/billing/cancellation'));
    ok(await w.sessions.admin.post('/org/billing/cancellation/withdraw'));
    const history = ok(await w.sessions.admin.get('/org/billing/history'));
    assert.deepEqual(history.slice(0, 2).map((e: any) => e.event_code).sort(), ['CANCELLATION_SCHEDULED', 'CANCELLATION_WITHDRAWN']);
    const scheduled = history.find((e: any) => e.event_code === 'CANCELLATION_SCHEDULED');
    assert.equal(scheduled.source, 'CUSTOMER');
    assert.deepEqual(scheduled.detail.cancel_at, { from: null, to: '2099-01-01' });
    assert.equal((await w.sessions.maker.get('/org/billing/history')).status, 403, 'needs billing.manage');
  });

  it('let an operator make an allowed change, and refuse one the transitions table does not allow', async () => {
    const { plan_code: plan } = await sub();
    ok(await op.post(`/platform/tenants/${tenantId}/plan`, { planCode: plan, status: 'PAST_DUE' }));
    const refused = await op.post(`/platform/tenants/${tenantId}/plan`, { planCode: plan, status: 'ACTIVE' });
    ok(refused); // PAST_DUE -> ACTIVE is allowed to an operator
    await w.db.run(`DELETE FROM subscription_transitions WHERE from_status = 'ACTIVE' AND to_status = 'CANCELLED'`);
    try {
      const blocked = await op.post(`/platform/tenants/${tenantId}/plan`, { planCode: plan, status: 'CANCELLED' });
      assert.equal(blocked.status, 422);
      assert.match(blocked.body.message, /ACTIVE to CANCELLED/);
      assert.equal((await sub()).status, 'ACTIVE', 'the refused change left nothing behind');
    } finally {
      await w.db.run(`INSERT INTO subscription_transitions VALUES ('ACTIVE','CANCELLED','GATEWAY,OPERATOR','The subscription is cancelled at the gateway or by the operator.')`);
    }
    const assigned = (await events()).filter((e: any) => e.event_code === 'ASSIGNED_BY_OPERATOR');
    assert.deepEqual(assigned.map((e: any) => [e.from_status, e.to_status]), [['ACTIVE', 'PAST_DUE'], ['PAST_DUE', 'ACTIVE']]);
    assert.ok(assigned.every((e: any) => e.source === 'OPERATOR' && e.actor_name === 'Platform operator History'));
  });

  it('refuse a change from a source the transition does not name', async () => {
    const { recordSubscriptionChange, lockSubscription } = await import('../../src/modules/platform/subscription-events.js');
    await assert.rejects(w.db.tx(async (tx: any) => {
      const before = await lockSubscription(tx, tenantId);
      await tx.run(`UPDATE tenant_subscriptions SET status = 'TRIAL' WHERE tenant_id = ?`, [tenantId]);
      await recordSubscriptionChange(tx, tenantId, before, 'TEST', 'GATEWAY', 'Gateway');
    }), /ACTIVE to TRIAL by gateway/);
    assert.equal((await sub()).status, 'ACTIVE');
  });

  it('record a renewal by payment, and a plan change the operator approves', async () => {
    const { BillingService } = await import('../../src/modules/platform/billing.js');
    const billing = w.app.get(BillingService);
    const { plan_code: plan } = await sub();
    await w.db.tx((tx: any) => billing.extend(tx, tenantId, plan, { code: 'stripe' }, {}));
    const renewed = (await events()).find((e: any) => e.event_code === 'RENEWED');
    assert.equal(renewed.source, 'GATEWAY');
    assert.equal(renewed.actor_name, 'Payment gateway stripe');

    const [other] = await w.db.query('SELECT code FROM plans WHERE code <> ? AND is_active = 1 LIMIT 1', [plan]);
    if (other) {
      const request = ok(await w.sessions.admin.post('/org/billing/change-requests', { planCode: other.code }), 201);
      ok(await op.post(`/platform/change-requests/${request.id}/decide`, { approve: true }));
      const changed = (await events()).find((e: any) => e.event_code === 'PLAN_CHANGED');
      assert.deepEqual([changed.from_plan, changed.to_plan], [plan, other.code]);
    }
  });

  it('cannot be edited or removed', async () => {
    await assert.rejects(w.db.run(`UPDATE subscription_events SET actor_name = 'x' WHERE tenant_id = ?`, [tenantId]), /cannot change/);
    await assert.rejects(w.db.run('DELETE FROM subscription_events WHERE tenant_id = ?', [tenantId]), /cannot be deleted/);
  });

  it('show an operator one organisation, and never another organisation to a customer', async () => {
    const mine = ok(await op.get(`/platform/tenants/${tenantId}/subscription-history`));
    assert.ok(mine.length >= 5);
    assert.equal((await op.get('/platform/tenants/00000000-0000-0000-0000-000000000000/subscription-history')).status, 404);
    const theirs = await events(otherTenant);
    assert.ok(theirs.length >= 1 && theirs.every((e: any) => !mine.some((m: any) => m.id === e.id)), 'another organisation keeps its own history');
    assert.equal((await w.sessions.stranger.get('/org/billing/history')).status, 403, 'a controller without billing.manage sees none');
    assert.equal((await w.sessions.admin.get(`/platform/tenants/${tenantId}/subscription-history`)).status, 401);
    const transitions = ok(await op.get('/platform/subscription-transitions'));
    assert.equal(transitions.length, 10);
  });
});
