import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

let w: World;
let maker: Session;
let checker: Session;
let vendor: string;
let order: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const bill = (reference: string, price: string) => maker.post('/subledger/documents', {
  entityId: w.entityId, partyId: vendor, typeCode: 'PURCHASE_BILL', documentDate: '2026-03-05', reference, narration: 'Supplies', currency: 'USD', lines: [{ accountId: w.account['5000'], unitPrice: price }],
});

before(async () => {
  w = await startWorld({ name: 'purchasing', calcPort: 18118 });
  maker = w.sessions.maker;
  checker = w.sessions.checker;
  vendor = ok(await maker.post('/subledger/ap/parties', { code: 'V1', name: 'Parts Supplier', currency: 'USD', paymentTermsDays: 30 }), 201).id;
});
after(async () => { await w.close(); });

describe('purchasing', () => {
  it('refuses a vendor invoice entered twice, and lists same-amount bills for review', async () => {
    const first = ok(await bill('INV-77', '400'), 201);
    ok(await maker.post(`/subledger/documents/${first.id}/submit`));
    const second = ok(await bill(' inv-77 ', '400'), 201);
    const refused = await maker.post(`/subledger/documents/${second.id}/submit`);
    assert.equal(refused.status, 409);
    assert.match(refused.body.message, /already been entered/);
    const third = ok(await bill('INV-78', '400'), 201);
    ok(await maker.post(`/subledger/documents/${third.id}/submit`));
    const flagged = ok(await maker.get(`/purchasing/duplicates?entityId=${w.entityId}`));
    assert.ok(flagged.some((d: any) => [d.first_id, d.second_id].includes(third.id)));
  });

  it('needs a second person to approve an order, and numbers it then', async () => {
    order = ok(await maker.post('/purchasing/orders', {
      entityId: w.entityId, partyId: vendor, orderDate: '2026-03-01', currency: 'USD', narration: 'Widgets',
      lines: [{ description: 'Widget', accountId: w.account['5000'], quantity: '10', unitPrice: '50' }, { description: 'Bolt', accountId: w.account['5000'], quantity: '100', unitPrice: '1' }],
    }), 201).id;
    assert.equal((await maker.post(`/purchasing/orders/${order}/receipts`, { receiptDate: '2026-03-02', lines: [] })).status, 400);
    ok(await maker.post(`/purchasing/orders/${order}/submit`));
    assert.equal((await maker.post(`/purchasing/orders/${order}/approve`)).status, 403);
    const approved = ok(await checker.post(`/purchasing/orders/${order}/approve`));
    assert.equal(approved.status, 'APPROVED');
    assert.match(approved.number, /^PO/);
    assert.equal(approved.match.ordered_value, '600.0000');
  });

  it('records goods received and refuses more than ordered', async () => {
    const view = ok(await maker.get(`/purchasing/orders/${order}`));
    const [widget, bolt] = view.lines;
    assert.equal((await maker.post(`/purchasing/orders/${order}/receipts`, { receiptDate: '2026-03-03', lines: [{ lineId: widget.id, quantity: '11' }] })).status, 422);
    ok(await maker.post(`/purchasing/orders/${order}/receipts`, { receiptDate: '2026-03-03', lines: [{ lineId: widget.id, quantity: '6' }, { lineId: bolt.id, quantity: '100' }] }), 201);
    const after = ok(await maker.get(`/purchasing/orders/${order}`));
    assert.equal(after.match.received_value, '400.0000');
    assert.equal(after.lines[0].to_receive, '4.0000');
  });

  it('drafts a bill for what was received and blocks one above it beyond the tolerance', async () => {
    const drafted = ok(await maker.post(`/purchasing/orders/${order}/bill`, { documentDate: '2026-03-05', reference: 'PS-1001' }), 201);
    const doc = ok(await maker.get(`/subledger/documents/${drafted.document_id}`));
    assert.equal(doc.net_total, '400.0000');
    ok(await maker.post(`/subledger/documents/${drafted.document_id}/submit`));

    const widget = ok(await maker.get(`/purchasing/orders/${order}`)).lines[0];
    ok(await maker.post(`/purchasing/orders/${order}/receipts`, { receiptDate: '2026-03-06', lines: [{ lineId: widget.id, quantity: '4' }] }), 201);
    const next = ok(await maker.post(`/purchasing/orders/${order}/bill`, { documentDate: '2026-03-07', reference: 'PS-1002' }), 201);
    const line = ok(await maker.get(`/subledger/documents/${next.document_id}`)).lines[0];
    assert.equal(line.unit_price, '200.0000', 'only the value not yet billed');
    // 2% of the 600 received allows up to 612; raising the second bill to 220 takes the order to 620.
    ok(await maker.patch(`/subledger/documents/${next.document_id}`, {
      entityId: w.entityId, partyId: vendor, typeCode: 'PURCHASE_BILL', documentDate: '2026-03-07', reference: 'PS-1002', narration: 'Second bill', currency: 'USD',
      lines: [{ accountId: w.account['5000'], unitPrice: '220' }],
    }));
    const blocked = await maker.post(`/subledger/documents/${next.document_id}/submit`);
    assert.equal(blocked.status, 422);
    assert.match(blocked.body.message, /above the 600\.0000 received/);
  });

  it('closes an order, and will not cancel one with goods received', async () => {
    assert.equal((await maker.post(`/purchasing/orders/${order}/cancel`)).status, 409);
    assert.equal(ok(await maker.post(`/purchasing/orders/${order}/close`)).status, 'CLOSED');
    assert.ok(ok(await maker.get(`/purchasing/orders?entityId=${w.entityId}`)).some((o: any) => o.id === order && o.receipts === 2));
  });
});
