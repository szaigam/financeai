import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let op: Session;
let tenantId: string;
let strangerTenant: string;

const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };
const invoice = async (id: string) => (await w.db.query('SELECT * FROM subscription_invoices WHERE id = ?', [id]))[0];
const plan = async () => (await w.db.query('SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]))[0].plan_code;
const paidInvoice = async () => {
  const issued = ok(await op.post(`/platform/tenants/${tenantId}/invoices`, {}), 201);
  const paid = ok(await op.post(`/platform/invoices/${issued.id}/record-payment`, { reference: `BANK-${issued.number}` }));
  return { ...issued, paymentId: paid.id };
};

before(async () => {
  w = await startWorld({ name: 'billingdocs', calcPort: 18165 });
  tenantId = (await w.sessions.admin.get('/context')).body.tenant.id;
  strangerTenant = (await w.sessions.stranger.get('/context')).body.tenant.id;
  // One tax rule for every country, so the figures below are exact: 10%.
  await w.db.run('UPDATE invoice_tax_rules SET is_active = 0');
  await w.db.run(`INSERT INTO invoice_tax_rules (id, country_code, label, rate_percent, is_active, created_at) VALUES (UUID(), NULL, 'Sales tax', 10, 1, NOW(3))`);
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'docs@ops.example', name: 'Docs', password: PASSWORD });
  op = new Session();
  ok(await op.post('/platform/auth/login', { email: 'docs@ops.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) }));
  ok(await op.post(`/platform/tenants/${tenantId}/plan`, { planCode: 'GROWTH', status: 'ACTIVE' }));
});
after(async () => { await w?.close(); });

describe('credit notes and refunds', () => {
  let first: any;
  let fullNote: any;

  it('credit part of an unpaid invoice at its own tax rate, and the payment collects only what is due', async () => {
    first = ok(await op.post(`/platform/tenants/${tenantId}/invoices`, {}), 201);
    assert.equal((await invoice(first.id)).amount, '108.9000');
    const note = ok(await op.post(`/platform/invoices/${first.id}/credit-notes`, { reasonCode: 'BILLING_ERROR', subtotal: '10' }), 201);
    assert.deepEqual([note.subtotal, note.tax_amount, note.amount, note.invoice_open], ['10.0000', '1.0000', '11.0000', '97.9000']);
    assert.match(note.number, /^CN-\d+$/);
    const paid = ok(await op.post(`/platform/invoices/${first.id}/record-payment`, { reference: 'BANK-1' }));
    first.paymentId = paid.id;
    assert.equal((await w.db.query('SELECT amount FROM subscription_payments WHERE id = ?', [paid.id]))[0].amount, '97.9000');
  });

  it('refuse more credit than is open, and credit the rest exactly', async () => {
    const tooMuch = await op.post(`/platform/invoices/${first.id}/credit-notes`, { reasonCode: 'GOODWILL', subtotal: '90' });
    assert.equal(tooMuch.status, 422);
    assert.match(tooMuch.body.message, /97\.9000/);
    fullNote = ok(await op.post(`/platform/invoices/${first.id}/credit-notes`, { reasonCode: 'GOODWILL', full: true }), 201);
    assert.deepEqual([fullNote.subtotal, fullNote.tax_amount, fullNote.amount], ['89.0000', '8.9000', '97.9000']);
    assert.equal((await invoice(first.id)).status, 'CREDITED');
    assert.equal((await op.post(`/platform/invoices/${first.id}/credit-notes`, { reasonCode: 'GOODWILL', full: true })).status, 409);
    assert.equal((await op.post(`/platform/invoices/${first.id}/credit-notes`, { reasonCode: 'NOT_A_REASON', full: true })).status, 422);
  });

  it('record refunds against the paid invoice credit note, never more than was paid or credited', async () => {
    ok(await op.post(`/platform/payments/${first.paymentId}/refunds`, { creditNoteId: fullNote.id, amount: '50.00', reference: 're_1' }), 201);
    const over = await op.post(`/platform/payments/${first.paymentId}/refunds`, { creditNoteId: fullNote.id, amount: '60.00', reference: 're_2' });
    assert.equal(over.status, 422);
    assert.match(over.body.message, /47\.9000/);
    const other = await paidInvoice();
    const wrong = await op.post(`/platform/payments/${other.paymentId}/refunds`, { creditNoteId: fullNote.id, amount: '1.00', reference: 're_3' });
    assert.equal(wrong.status, 422, 'a credit note on another invoice cannot back this refund');
  });

  it('keep credit notes and refunds as records', async () => {
    await assert.rejects(w.db.run('UPDATE subscription_credit_notes SET amount = 1 WHERE id = ?', [fullNote.id]), /cannot change/);
    await assert.rejects(w.db.run('DELETE FROM subscription_refunds WHERE tenant_id = ?', [tenantId]), /cannot be deleted/);
  });

  it('show the organisation its own documents, with billing.manage only', async () => {
    const mine = ok(await w.sessions.admin.get('/org/billing/credit-notes'));
    assert.equal(mine.credit_notes.length, 2);
    assert.equal(mine.refunds.length, 1);
    assert.equal((await w.sessions.maker.get('/org/billing/credit-notes')).status, 403);
    assert.equal((await w.db.query('SELECT COUNT(*) AS n FROM subscription_credit_notes WHERE tenant_id = ?', [strangerTenant]))[0].n, 0);
    assert.equal((await w.sessions.admin.post(`/platform/invoices/${first.id}/credit-notes`, { reasonCode: 'GOODWILL', full: true })).status, 401);
  });
});

describe('proration', () => {
  it('refuse when no paid invoice covers today, instead of assuming a period', async () => {
    const res = await op.post('/platform/billing/proration/preview', { tenantId: strangerTenant, targetPlanCode: 'ENTERPRISE' });
    assert.equal(res.status, 422);
    assert.match(res.body.message, /No paid invoice covers today/);
  });

  it('invoice an upgrade for the days left, with tax and a real invoice number', async () => {
    const paid = await paidInvoice();
    const preview = ok(await op.post('/platform/billing/proration/preview', { tenantId, targetPlanCode: 'ENTERPRISE' }));
    assert.equal(preview.paid_invoice.number, paid.number);
    assert.equal(preview.calculation.days_remaining, preview.calculation.days_in_period, 'the paid period starts today');
    assert.deepEqual([preview.calculation.unused_credit, preview.calculation.new_plan_cost, preview.calculation.net_payable], ['99.0000', '499.0000', '400.0000']);
    assert.deepEqual([preview.document.kind, preview.document.tax_amount, preview.document.total], ['INVOICE', '40.0000', '440.0000']);
    const applied = ok(await op.post('/platform/billing/proration/apply', { tenantId, targetPlanCode: 'ENTERPRISE' }));
    assert.equal(applied.issued.kind, 'INVOICE');
    assert.match(applied.issued.number, /^SUB-\d+$/);
    const issued = await invoice(applied.issued.id);
    assert.deepEqual([issued.status, issued.amount, issued.plan_code], ['ISSUED', '440.0000', 'ENTERPRISE']);
    assert.equal(await plan(), 'ENTERPRISE');
    const [event] = await w.db.query(`SELECT * FROM subscription_events WHERE tenant_id = ? AND event_code = 'PLAN_CHANGED' ORDER BY occurred_at DESC LIMIT 1`, [tenantId]);
    assert.deepEqual([event.from_plan, event.to_plan], ['GROWTH', 'ENTERPRISE']);
  });

  it('credit a downgrade on the paid invoice, ready to refund', async () => {
    const preview = ok(await op.post('/platform/billing/proration/preview', { tenantId, targetPlanCode: 'TRIAL' }));
    assert.deepEqual([preview.document.kind, preview.document.subtotal, preview.document.total], ['CREDIT_NOTE', '99.0000', '108.9000']);
    const applied = ok(await op.post('/platform/billing/proration/apply', { tenantId, targetPlanCode: 'TRIAL' }));
    assert.equal(applied.issued.kind, 'CREDIT_NOTE');
    const [note] = await w.db.query('SELECT * FROM subscription_credit_notes WHERE id = ?', [applied.issued.id]);
    assert.deepEqual([note.reason_code, note.amount, note.invoice_id], ['DOWNGRADE', '108.9000', applied.paid_invoice.id]);
    assert.equal(await plan(), 'TRIAL');
    assert.equal((await op.post('/platform/billing/proration/preview', { tenantId, targetPlanCode: 'TRIAL' })).status, 422, 'already on the plan');
  });
});
