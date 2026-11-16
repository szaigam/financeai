import {
  Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity, loadEntity, nextSequence } from '../../ledger/entities.js';
import { amount, isoDate } from '../../ledger/journals.service.js';
import { SubledgerService } from '../../subledger/subledger.service.js';

const OrderBody = z.object({
  entityId: z.string().min(1), partyId: z.string().min(1), orderDate: isoDate, expectedDate: isoDate.optional().nullable(), currency: z.string().length(3),
  narration: z.string().trim().min(1).max(255),
  lines: z.array(z.object({ description: z.string().trim().min(1).max(255), accountId: z.string().min(1), quantity: amount, unitPrice: amount })).min(1).max(200),
});
const ReceiptBody = z.object({ receiptDate: isoDate, reference: z.string().trim().max(64).optional().nullable(), lines: z.array(z.object({ lineId: z.string().min(1), quantity: amount })).min(1).max(200) });
const BillBody = z.object({ documentDate: isoDate, reference: z.string().trim().min(1).max(64) });
const VOID = `('REJECTED','VOID')`;

@Injectable()
export class PurchasingService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient, @Inject(SubledgerService) private subledger: SubledgerService) {
    subledger.submitChecks.push((actor, doc) => this.checkBill(actor, doc));
  }

  async list(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT o.id, o.number, o.order_date, o.expected_date, o.currency, o.status, o.narration, x.name AS vendor,
         (SELECT COALESCE(SUM(l.quantity * l.unit_price), 0) FROM purchase_order_lines l WHERE l.po_id = o.id) AS ordered_value,
         (SELECT COUNT(*) FROM goods_receipts r WHERE r.po_id = o.id) AS receipts
       FROM purchase_orders o JOIN parties x ON x.id = o.party_id WHERE o.tenant_id = ? AND o.entity_id = ? ORDER BY o.order_date DESC, o.created_at DESC LIMIT 300`,
      [actor.tenantId, entityId],
    );
  }

  private async load(actor: Actor, id: string, db: Queryable = this.db) {
    const [row] = await db.query('SELECT * FROM purchase_orders WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Purchase order not found.');
    return row;
  }

  private async figures(order: any, excludeBill: string | null, thisBill = '0') {
    const lines = await this.db.query(
      `SELECT l.id, l.line_no, l.description, l.account_id, a.code AS account_code, a.name AS account_name, l.quantity, l.unit_price,
         COALESCE((SELECT SUM(g.quantity) FROM goods_receipt_lines g WHERE g.po_line_id = l.id), 0) AS received
       FROM purchase_order_lines l JOIN accounts a ON a.id = l.account_id WHERE l.po_id = ? ORDER BY l.line_no`, [order.id],
    );
    const [billed] = await this.db.query(
      `SELECT COALESCE(SUM(d.net_total), 0) AS total FROM purchase_bill_links b JOIN documents d ON d.id = b.document_id
       WHERE b.po_id = ? AND d.status NOT IN ${VOID} AND d.id <> ?`, [order.id, excludeBill ?? ''],
    );
    const [currency] = await this.db.query('SELECT minor_units FROM currencies WHERE code = ?', [order.currency]);
    // Both tolerances are configured settings (migration 085 adds the amount at 0). Nothing is assumed when one is missing.
    const tolerancePercent = String(await getSetting(this.db, 'three_way_match_tolerance_percent'));
    const toleranceAmount = String(await getSetting(this.db, 'three_way_match_tolerance_amount'));
    const result = await this.calc.call('/v1/purchasing/match', {
      lines: lines.map((l) => ({ id: l.id, quantity: l.quantity, received: l.received, unit_price: l.unit_price })),
      billed_before: billed.total,
      this_bill: thisBill,
      tolerance_percent: tolerancePercent,
      tolerance_amount: toleranceAmount,
      minor_units: currency.minor_units,
    });
    return { lines: lines.map((l) => ({ ...l, ...result.lines.find((r: any) => r.id === l.id) })), match: result };
  }

  async get(actor: Actor, id: string) {
    const order = await this.load(actor, id);
    const [{ lines, match }, receipts, bills, [vendor]] = await Promise.all([
      this.figures(order, null),
      this.db.query(
        `SELECT r.id, r.receipt_date, r.reference, u.name AS created_by_name, (SELECT COUNT(*) FROM goods_receipt_lines g WHERE g.receipt_id = r.id) AS line_count
         FROM goods_receipts r JOIN users u ON u.id = r.created_by WHERE r.po_id = ? ORDER BY r.receipt_date`, [id],
      ),
      this.db.query(`SELECT d.id, d.number, d.reference, d.document_date, d.net_total, d.total, d.status FROM purchase_bill_links b JOIN documents d ON d.id = b.document_id WHERE b.po_id = ? ORDER BY d.document_date`, [id]),
      this.db.query('SELECT name FROM parties WHERE id = ?', [order.party_id]),
    ]);
    return { ...order, vendor: vendor?.name, lines, match, receipts, bills };
  }

  async create(actor: Actor, input: z.infer<typeof OrderBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [party] = await this.db.query(`SELECT id FROM parties WHERE id = ? AND tenant_id = ? AND ledger_code = 'AP'`, [input.partyId, actor.tenantId]);
    if (!party) throw new UnprocessableEntityException('Choose a vendor.');
    const accounts = await this.db.query('SELECT id FROM accounts WHERE tenant_id = ? AND is_active = 1 AND id IN (?)', [actor.tenantId, [...new Set(input.lines.map((l) => l.accountId))]]);
    if (accounts.length !== new Set(input.lines.map((l) => l.accountId)).size) throw new UnprocessableEntityException('One or more accounts are not available.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO purchase_orders (id, tenant_id, entity_id, party_id, order_date, expected_date, currency, narration, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.partyId, input.orderDate, input.expectedDate ?? null, input.currency, input.narration, actor.id, timestamp(), timestamp()],
      );
      for (const [n, l] of input.lines.entries()) {
        await tx.run('INSERT INTO purchase_order_lines (id, po_id, line_no, description, account_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?)', [crypto.randomUUID(), id, n + 1, l.description, l.accountId, l.quantity, l.unitPrice]);
      }
      await audit(tx, actor, 'purchase_order.created', 'purchase_order', id, { vendor: input.partyId });
    });
    return { id };
  }

  private async move(actor: Actor, id: string, from: string[], to: string, extra: string, args: unknown[], action: string) {
    await this.db.tx(async (tx) => {
      const order = await this.load(actor, id, tx);
      if (!from.includes(order.status)) throw new ConflictException(`A ${order.status.toLowerCase().replace('_', ' ')} order cannot do that.`);
      await tx.run(`UPDATE purchase_orders SET status = ?, updated_at = ? ${extra} WHERE id = ? AND status = ?`, [to, timestamp(), ...args, id, order.status]);
      await audit(tx, actor, action, 'purchase_order', id);
    });
    return this.get(actor, id);
  }

  submit(actor: Actor, id: string) {
    return this.move(actor, id, ['DRAFT'], 'PENDING_APPROVAL', ', submitted_by = ?', [actor.id], 'purchase_order.submitted');
  }

  /** The number is given on approval, so abandoned drafts leave no gaps. */
  async approve(actor: Actor, id: string) {
    const order = await this.load(actor, id);
    if (order.created_by === actor.id || order.submitted_by === actor.id) throw new ForbiddenException('A second person approves a purchase order.');
    await this.db.tx(async (tx) => {
      const number = await nextSequence(tx, order.entity_id, 'PURCHASE_ORDER', 'PO');
      const changed = await tx.run(`UPDATE purchase_orders SET status = 'APPROVED', number = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ? AND status = 'PENDING_APPROVAL'`, [number, actor.id, timestamp(), timestamp(), id]);
      if (!changed) throw new ConflictException('Only an order waiting for approval can be approved.');
      await audit(tx, actor, 'purchase_order.approved', 'purchase_order', id, { number });
    });
    return this.get(actor, id);
  }

  reject(actor: Actor, id: string) {
    return this.move(actor, id, ['PENDING_APPROVAL'], 'DRAFT', ', submitted_by = NULL', [], 'purchase_order.returned');
  }

  close(actor: Actor, id: string) {
    return this.move(actor, id, ['APPROVED'], 'CLOSED', '', [], 'purchase_order.closed');
  }

  async cancel(actor: Actor, id: string) {
    if ((await this.db.query('SELECT id FROM goods_receipts WHERE po_id = ? LIMIT 1', [id])).length) throw new ConflictException('Goods have been received against this order. Close it instead.');
    return this.move(actor, id, ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'], 'CANCELLED', '', [], 'purchase_order.cancelled');
  }

  async receive(actor: Actor, id: string, input: z.infer<typeof ReceiptBody>) {
    const order = await this.load(actor, id);
    if (order.status !== 'APPROVED') throw new ConflictException('Goods can only be received against an approved order.');
    if (input.receiptDate < order.order_date) throw new UnprocessableEntityException('Goods cannot arrive before the order.');
    const { lines } = await this.figures(order, null);
    for (const r of input.lines) {
      const line = lines.find((l) => l.id === r.lineId);
      if (!line) throw new UnprocessableEntityException('A line is not on this order.');
      if (Number(r.quantity) > Number(line.to_receive)) throw new UnprocessableEntityException(`Only ${line.to_receive} of "${line.description}" is still to come.`);
    }
    const receiptId = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO goods_receipts (id, po_id, receipt_date, reference, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', [receiptId, id, input.receiptDate, input.reference ?? null, actor.id, timestamp()]);
      for (const r of input.lines.filter((l) => Number(l.quantity) > 0)) await tx.run('INSERT INTO goods_receipt_lines (receipt_id, po_line_id, quantity) VALUES (?, ?, ?)', [receiptId, r.lineId, r.quantity]);
      await audit(tx, actor, 'purchase_order.received', 'purchase_order', id, { receipt: receiptId, lines: input.lines.length });
    });
    return { id: receiptId };
  }

  /** Drafts a bill for what has been received and not yet billed, at the order's prices, linked to the order. */
  async bill(actor: Actor, id: string, input: z.infer<typeof BillBody>) {
    const order = await this.load(actor, id);
    if (!['APPROVED', 'CLOSED'].includes(order.status)) throw new ConflictException('Bill an approved order.');
    const { lines, match } = await this.figures(order, null);
    if (Number(match.unbilled_received) <= 0) throw new ConflictException('Everything received has already been billed.');
    // The first bill lists each line received; a later one covers only the value not yet billed, so nothing is billed twice.
    const docLines = match.unbilled_received === match.received_value
      ? lines.filter((l) => Number(l.received) > 0).map((l) => ({ accountId: l.account_id, description: `${order.number}: ${l.description}`.slice(0, 255), quantity: String(l.received), unitPrice: String(l.unit_price), dimensionIds: [] }))
      : [{ accountId: lines[0].account_id, description: `${order.number}: goods received, not yet billed`, quantity: '1', unitPrice: match.unbilled_received, dimensionIds: [] }];
    const doc = await this.subledger.createDocument(actor, {
      entityId: order.entity_id, partyId: order.party_id, typeCode: 'PURCHASE_BILL', documentDate: input.documentDate, reference: input.reference,
      narration: `Bill for ${order.number}: ${order.narration}`.slice(0, 500), currency: order.currency, exchangeRate: '1', taxInclusive: false, lines: docLines,
    } as any);
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO purchase_bill_links (document_id, po_id) VALUES (?, ?)', [doc.id, id]);
      await audit(tx, actor, 'purchase_order.billed', 'purchase_order', id, { document: doc.id });
    });
    return { document_id: doc.id };
  }

  /** Runs on every bill submission: refuses a vendor reference entered twice, and a bill above what its order received. */
  async checkBill(actor: Actor, doc: any) {
    if (doc.ledger_code !== 'AP' || Number(doc.direction) !== 1) return;
    if (doc.reference?.trim()) {
      const [dup] = await this.db.query(
        `SELECT d.number FROM documents d JOIN document_types t ON t.code = d.type_code WHERE d.tenant_id = ? AND d.party_id = ? AND t.ledger_code = 'AP' AND t.direction = 1
           AND LOWER(TRIM(d.reference)) = LOWER(TRIM(?)) AND d.id <> ? AND d.status NOT IN ${VOID} LIMIT 1`,
        [actor.tenantId, doc.party_id, doc.reference, doc.id],
      );
      if (dup) throw new ConflictException(`This vendor's invoice ${doc.reference} has already been entered${dup.number ? ` as ${dup.number}` : ''}. It looks like a duplicate.`);
    }
    const [link] = await this.db.query('SELECT po_id FROM purchase_bill_links WHERE document_id = ?', [doc.id]);
    if (!link) return;
    const [order] = await this.db.query('SELECT * FROM purchase_orders WHERE id = ?', [link.po_id]);
    const { match } = await this.figures(order, doc.id, doc.net_total);
    if (!match.within) {
      throw new UnprocessableEntityException(`This bill takes ${order.number} to ${match.billed_value}, above the ${match.received_value} received plus tolerance (${match.limit}). Record the goods received first, or correct the bill.`);
    }
  }

  /** Bills of one vendor with the same amount close together, for a person to review. */
  async possibleDuplicates(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const days = await getSetting(this.db, 'duplicate_bill_window_days');
    return this.db.query(
      `SELECT a.id AS first_id, a.number AS first_number, a.reference AS first_reference, a.document_date AS first_date,
         b.id AS second_id, b.number AS second_number, b.reference AS second_reference, b.document_date AS second_date, a.total, a.currency, x.name AS vendor
       FROM documents a JOIN documents b ON b.party_id = a.party_id AND b.total = a.total AND b.currency = a.currency AND b.id > a.id AND ABS(DATEDIFF(b.document_date, a.document_date)) <= ?
       JOIN document_types t ON t.code = a.type_code AND t.ledger_code = 'AP' AND t.direction = 1 JOIN document_types u ON u.code = b.type_code AND u.code = t.code
       JOIN parties x ON x.id = a.party_id
       WHERE a.tenant_id = ? AND a.entity_id = ? AND a.status NOT IN ${VOID} AND b.status NOT IN ${VOID} ORDER BY b.document_date DESC LIMIT 100`,
      [days, actor.tenantId, entityId],
    );
  }
}

@Controller('purchasing')
export class PurchasingController {
  constructor(@Inject(PurchasingService) private p: PurchasingService) {}

  @Get('orders') @RequirePermission('ledger.read') list(@CurrentActor() a: Actor, @Query('entityId') e: string) { return this.p.list(a, e); }
  @Post('orders') @RequirePermission('purchasing.manage') create(@CurrentActor() a: Actor, @Body() b: unknown) { return this.p.create(a, parse(OrderBody, b)); }
  @Get('orders/:id') @RequirePermission('ledger.read') get(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.get(a, id); }
  @Post('orders/:id/submit') @HttpCode(200) @RequirePermission('purchasing.manage') submit(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.submit(a, id); }
  @Post('orders/:id/approve') @HttpCode(200) @RequirePermission('purchasing.approve') approve(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.approve(a, id); }
  @Post('orders/:id/reject') @HttpCode(200) @RequirePermission('purchasing.approve') reject(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.reject(a, id); }
  @Post('orders/:id/close') @HttpCode(200) @RequirePermission('purchasing.manage') close(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.close(a, id); }
  @Post('orders/:id/cancel') @HttpCode(200) @RequirePermission('purchasing.manage') cancel(@CurrentActor() a: Actor, @Param('id') id: string) { return this.p.cancel(a, id); }
  @Post('orders/:id/receipts') @RequirePermission('purchasing.manage') receive(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.p.receive(a, id, parse(ReceiptBody, b)); }
  @Post('orders/:id/bill') @RequirePermission('subledger.manage') bill(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.p.bill(a, id, parse(BillBody, b)); }
  @Get('duplicates') @RequirePermission('ledger.read') duplicates(@CurrentActor() a: Actor, @Query('entityId') e: string) { return this.p.possibleDuplicates(a, e); }
}
