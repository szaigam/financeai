import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let maker: Session;
let customer: string;
let invoice: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const net = async (code: string) => {
  const [row] = await w.db.query(
    `SELECT COALESCE(SUM(l.base_debit - l.base_credit), 0) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
     WHERE j.entity_id = ? AND a.code = ? AND j.status IN ('POSTED','REVERSED')`, [w.entityId, code],
  );
  return row.n;
};
const posted = async (date: string, price: string) => {
  const doc = ok(await maker.post('/subledger/documents', {
    entityId: w.entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: date, narration: 'Sale', currency: 'USD', lines: [{ accountId: w.account['4000'], unitPrice: price }],
  }), 201);
  ok(await maker.post(`/subledger/documents/${doc.id}/submit`));
  await w.approveAndPost(ok(await maker.get(`/subledger/documents/${doc.id}`)).journal_id);
  return doc.id;
};

before(async () => {
  w = await startWorld({ name: 'collections', calcPort: 18117 });
  maker = w.sessions.maker;
  customer = ok(await maker.post('/subledger/ar/parties', { code: 'C1', name: 'Slow Payer Ltd', currency: 'USD', paymentTermsDays: 30 }), 201).id;
  invoice = await posted('2026-01-10', '1000');
  await posted('2026-06-20', '300');
});
after(async () => { await w.close(); });

describe('collections', () => {
  it('lists overdue customers from the aging, with the next reminder due', async () => {
    const view = ok(await maker.get(`/collections?entityId=${w.entityId}&asOf=2026-06-30`));
    const c = view.customers.find((x: any) => x.party_id === customer);
    assert.equal(c.oldest_days, 141);
    assert.equal(c.invoices, 1, 'the June invoice is not yet due');
    assert.equal(c.overdue, '1300.0000', 'the total owed, overdue or not');
    assert.equal(c.next_level.level, 1);
    assert.ok(view.dso === null || 'value' in view.dso);
  });

  it('sends reminders in order and stops when none is due', async () => {
    const first = ok(await maker.post('/collections/reminders', { entityId: w.entityId, partyId: customer, asOf: '2026-06-30' }), 201);
    assert.equal(first.level, 1);
    assert.match(first.letter, /Slow Payer Ltd/);
    assert.match(first.letter, /141 days overdue/);
    assert.equal(ok(await maker.post('/collections/reminders', { entityId: w.entityId, partyId: customer, asOf: '2026-06-30' }), 201).level, 2);
    assert.equal(ok(await maker.post('/collections/reminders', { entityId: w.entityId, partyId: customer, asOf: '2026-06-30' }), 201).level, 3);
    assert.equal((await maker.post('/collections/reminders', { entityId: w.entityId, partyId: customer, asOf: '2026-06-30' })).status, 409);
    assert.equal(ok(await maker.get(`/collections/reminders?entityId=${w.entityId}&partyId=${customer}`)).length, 3);
  });

  it('writes off an invoice through approval, then clears it from the aging', async () => {
    const before = await net('6950');
    const raised = ok(await maker.post('/collections/write-offs', { invoiceId: invoice, reason: 'Customer insolvent', date: '2026-06-30' }), 201);
    assert.equal(raised.amount, '1000.0000');
    assert.equal((await maker.post('/collections/write-offs', { invoiceId: invoice, reason: 'Again', date: '2026-06-30' })).status, 409, 'one write-off at a time');
    assert.equal((await maker.post(`/collections/write-offs/${raised.id}/apply`)).status, 409, 'not before the credit note posts');
    await w.approveAndPost(ok(await maker.get(`/subledger/documents/${raised.credit_note_id}`)).journal_id);
    assert.equal(Number(await net('6950')) - Number(before), 1000, 'bad-debt expense charged');
    const applied = ok(await maker.post(`/collections/write-offs/${raised.id}/apply`));
    await w.approveAndPost(ok(await maker.get(`/subledger/payments/${applied.payment_id}`)).journal_id);
    const view = ok(await maker.get(`/collections?entityId=${w.entityId}&asOf=2026-06-30`));
    assert.ok(!view.customers.some((c: any) => c.party_id === customer), 'nothing overdue remains');
    assert.equal(view.total, '300.0000');
    const rec = ok(await maker.get(`/subledger/ar/reconciliation?entityId=${w.entityId}&asOf=2026-06-30`));
    assert.equal(rec.reconciled, true, 'the aging still ties to the ledger');
    assert.equal(view.write_offs[0].allocation_status, 'POSTED');
  });

  it('can charge a write-off to the credit-loss allowance', async () => {
    const other = await posted('2026-02-01', '200');
    const raised = ok(await maker.post('/collections/write-offs', { invoiceId: other, reason: 'Provided for', chargeTo: 'ALLOWANCE', date: '2026-06-30' }), 201);
    await w.approveAndPost(ok(await maker.get(`/subledger/documents/${raised.credit_note_id}`)).journal_id);
    assert.equal(await net('1190'), '200.0000', 'the allowance is used, not expense');
  });

  it('refuses what cannot be written off, and keeps others out', async () => {
    const draft = ok(await maker.post('/subledger/documents', {
      entityId: w.entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: '2026-03-01', narration: 'Draft', currency: 'USD', lines: [{ accountId: w.account['4000'], unitPrice: '5' }],
    }), 201).id;
    assert.equal((await maker.post('/collections/write-offs', { invoiceId: draft, reason: 'x', date: '2026-06-30' })).status, 422);
    assert.equal((await w.sessions.stranger.post('/collections/write-offs', { invoiceId: invoice, reason: 'x', date: '2026-06-30' })).status, 404);
    assert.equal((await w.sessions.auditor.post('/collections/reminders', { entityId: w.entityId, partyId: customer, asOf: '2026-06-30' })).status, 403);
    assert.equal((await w.sessions.stranger.get(`/collections?entityId=${w.entityId}&asOf=2026-06-30`)).status, 404);
  });
});
