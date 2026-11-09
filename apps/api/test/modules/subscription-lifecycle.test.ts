import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { lifecycle } from '../../src/modules/platform/billing-rules.js';
import { PASSWORD, startWorld, type World } from '../harness.js';

let w: World;
let tenantId: string;

before(async () => {
  w = await startWorld({ name: 'lifecycle', calcPort: 18127 });
  tenantId = (await w.sessions.admin.get('/context')).body.tenant.id;
});
after(async () => { await w.close(); });

describe('lifecycle state', () => {
  const on = '2026-06-15';
  const base = { status: 'ACTIVE', trial_ends_on: null, renews_on: '2026-07-01', grace_ends_on: '2026-07-08', cancel_at: null };
  const none = { suspended: false, checkoutOpen: false };
  const state = (sub: object, facts = none) => lifecycle({ ...base, ...sub }, facts, on);

  it('names every state from the stored facts', () => {
    assert.equal(state({}), 'ACTIVE');
    assert.equal(state({ status: 'TRIAL', trial_ends_on: '2026-06-30', renews_on: null, grace_ends_on: null }), 'TRIAL');
    assert.equal(state({ status: 'TRIAL', trial_ends_on: '2026-06-01', renews_on: null, grace_ends_on: null }), 'EXPIRED');
    assert.equal(state({}, { suspended: false, checkoutOpen: true }), 'PAYMENT_PENDING');
    assert.equal(state({ status: 'PAST_DUE', grace_ends_on: '2026-06-20' }), 'GRACE_PERIOD');
    assert.equal(state({ status: 'PAST_DUE', grace_ends_on: null }), 'PAST_DUE');
    assert.equal(state({ renews_on: '2026-06-10', grace_ends_on: '2026-06-17' }), 'GRACE_PERIOD', 'renewal date passed, inside grace');
    assert.equal(state({ renews_on: '2026-06-01', grace_ends_on: '2026-06-08' }), 'EXPIRED', 'grace ran out');
    assert.equal(state({ cancel_at: '2026-07-01' }), 'CANCEL_SCHEDULED');
    assert.equal(state({ cancel_at: '2026-06-15' }), 'CANCELLED', 'from the cancellation date itself');
    assert.equal(state({ status: 'CANCELLED' }), 'CANCELLED');
  });

  it('puts suspension first, then cancellation, then billing', () => {
    assert.equal(state({ status: 'PAST_DUE' }, { suspended: true, checkoutOpen: true }), 'SUSPENDED');
    assert.equal(state({ status: 'TRIAL', trial_ends_on: '2026-06-01', cancel_at: '2026-06-01' }), 'CANCELLED');
    assert.equal(state({ cancel_at: '2026-07-01' }, { suspended: false, checkoutOpen: true }), 'CANCEL_SCHEDULED');
  });

  it('has a label for every state', async () => {
    const labels = (await w.db.query(`SELECT code FROM status_labels WHERE domain = 'LIFECYCLE'`)).map((r: any) => r.code).sort();
    assert.deepEqual(labels, ['ACTIVE', 'CANCELLED', 'CANCEL_SCHEDULED', 'EXPIRED', 'GRACE_PERIOD', 'PAST_DUE', 'PAYMENT_PENDING', 'SUSPENDED', 'TRIAL']);
  });
});

describe('scheduled cancellation', () => {
  const sub = async () => (await w.db.query('SELECT * FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]))[0];

  it('is scheduled for the end of the paid or trial period, and shows everywhere', async () => {
    await w.db.run(`UPDATE tenant_subscriptions SET status = 'ACTIVE', trial_ends_on = NULL, renews_on = '2099-01-01', grace_ends_on = '2099-01-08' WHERE tenant_id = ?`, [tenantId]);
    const res = await w.sessions.admin.post('/org/billing/cancellation');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.cancelAt, '2099-01-01');
    assert.equal((await w.sessions.admin.post('/org/billing/cancellation')).status, 409, 'not twice');

    const billing = (await w.sessions.admin.get('/org/billing')).body;
    assert.equal(billing.subscription.lifecycle, 'CANCEL_SCHEDULED');
    const status = (await w.sessions.maker.get('/org/status')).body;
    assert.equal(status.plan.lifecycle, 'CANCEL_SCHEDULED');
    assert.equal(status.plan.status_label, 'Cancellation scheduled');
    assert.match(status.notice.message, /cancelled from 2099-01-01/);
    assert.equal((await w.sessions.maker.post('/org/billing/cancellation')).status, 403, 'needs billing.manage');
  });

  it('can be withdrawn before it takes effect, and is audited both ways', async () => {
    assert.equal((await w.sessions.admin.post('/org/billing/cancellation/withdraw')).status, 200);
    assert.equal((await sub()).cancel_at, null);
    assert.equal((await w.sessions.admin.post('/org/billing/cancellation/withdraw')).status, 409);
    const actions = (await w.db.query(`SELECT action FROM audit_log WHERE action LIKE 'billing.cancellation%' ORDER BY seq`)).map((r: any) => r.action);
    assert.deepEqual(actions, ['billing.cancellation_scheduled', 'billing.cancellation_withdrawn']);
  });

  it('applies plan limits once the date passes, and cannot then be withdrawn', async () => {
    await w.db.run(`UPDATE tenant_subscriptions SET cancel_at = '2020-01-01' WHERE tenant_id = ?`, [tenantId]);
    assert.equal((await w.sessions.admin.get('/org/billing')).body.subscription.lifecycle, 'CANCELLED');
    const refused = await w.sessions.admin.post('/users', { email: 'after@test.example', name: 'After', password: PASSWORD, roles: ['ACCOUNTANT'] });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'SUBSCRIPTION_LAPSED');
    assert.equal((await w.sessions.admin.post('/org/billing/cancellation/withdraw')).status, 409);
  });

  it('is withdrawn by paying again', async () => {
    const { BillingService } = await import('../../src/modules/platform/billing.js');
    await w.db.run(`UPDATE tenant_subscriptions SET cancel_at = '2099-01-01' WHERE tenant_id = ?`, [tenantId]);
    const billing = w.app.get(BillingService);
    const plan = (await sub()).plan_code;
    await w.db.tx((tx: any) => billing.extend(tx, tenantId, plan, null, {}));
    assert.equal((await sub()).cancel_at, null);
  });
});
