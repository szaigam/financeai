import {
  Body, ConflictException, Controller, Get, Inject, Injectable, NotFoundException, Param, Post, Req, UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, Public, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import { amount } from '../../ledger/journals.service.js';
import { operatorAudit, textSetting } from './billing-rules.js';
import { type Operator, OperatorArea, OperatorGuard } from './operator.js';

const CreditBody = z.object({
  reasonCode: z.string().min(1).max(32),
  note: z.string().max(255).optional().nullable(),
  // Either the whole amount still open on the invoice, or a subtotal before tax; tax follows at the invoice's rate.
  full: z.boolean().default(false),
  subtotal: amount.optional(),
}).refine((b) => b.full !== Boolean(b.subtotal), { message: 'Give a subtotal, or credit the full remaining amount, not both.' });

export type CreditInput = { reasonCode: string; note?: string | null; full: boolean; subtotal?: string };

const RefundBody = z.object({
  creditNoteId: z.string().uuid(),
  amount,
  reference: z.string().min(1).max(96),
});

@Injectable()
export class CreditNoteService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient) {}

  /** What credit notes have not yet covered on an invoice, from the stored figures. */
  private async open(tx: Queryable, invoice: any) {
    const [row] = await tx.query(
      `SELECT CAST(? AS DECIMAL(19,4)) - COALESCE(SUM(subtotal), 0) AS subtotal, CAST(? AS DECIMAL(19,4)) - COALESCE(SUM(tax_amount), 0) AS tax_amount, CAST(? AS DECIMAL(19,4)) - COALESCE(SUM(amount), 0) AS amount
       FROM subscription_credit_notes WHERE invoice_id = ?`,
      [invoice.subtotal, invoice.tax_amount, invoice.amount, invoice.id],
    );
    return row as { subtotal: string; tax_amount: string; amount: string };
  }

  issue(operator: Operator, invoiceId: string, input: CreditInput) {
    return this.db.tx((tx) => this.issueIn(tx, operator, invoiceId, input));
  }

  async issueIn(tx: Queryable, operator: Operator, invoiceId: string, input: CreditInput) {
    const [reason] = await tx.query('SELECT code FROM credit_note_reasons WHERE code = ? AND is_active = 1', [input.reasonCode]);
    if (!reason) throw new UnprocessableEntityException('Unknown credit note reason.');
    {
      const [invoice] = await tx.query('SELECT * FROM subscription_invoices WHERE id = ? FOR UPDATE', [invoiceId]);
      if (!invoice) throw new NotFoundException('Invoice not found.');
      if (!['ISSUED', 'PAID'].includes(invoice.status)) throw new ConflictException(`An invoice that is ${invoice.status.toLowerCase()} cannot be credited.`);
      const open = await this.open(tx, invoice);
      let figures: { subtotal: string; tax_amount: string; total: string };
      if (input.full) {
        figures = { subtotal: open.subtotal, tax_amount: open.tax_amount, total: open.amount };
      } else {
        const [currency] = await tx.query('SELECT minor_units FROM currencies WHERE code = ?', [invoice.currency]);
        figures = await this.calc.call('/v1/platform/invoice-total', { subtotal: input.subtotal, tax_rate_percent: String(invoice.tax_rate), minor_units: currency.minor_units });
        const [fits] = await tx.query('SELECT (CAST(? AS DECIMAL(19,4)) <= CAST(? AS DECIMAL(19,4))) AND (CAST(? AS DECIMAL(19,4)) <= CAST(? AS DECIMAL(19,4))) AS ok', [figures.total, open.amount, figures.tax_amount, open.tax_amount]);
        if (!Number(fits.ok)) throw new UnprocessableEntityException(`Only ${open.amount} ${invoice.currency} of invoice ${invoice.number} is still open to credit.`);
      }
      const [positive] = await tx.query('SELECT CAST(? AS DECIMAL(19,4)) > 0 AS ok', [figures.total]);
      if (!Number(positive.ok)) throw new ConflictException(`Invoice ${invoice.number} is already fully credited.`);

      const [prefix, padding] = await Promise.all([textSetting(tx, 'credit_note_number_prefix'), getSetting(tx, 'invoice_number_padding')]);
      const [sequence] = await tx.query(`SELECT next_value FROM platform_sequences WHERE sequence_key = 'SUBSCRIPTION_CREDIT_NOTE' FOR UPDATE`);
      await tx.run(`UPDATE platform_sequences SET next_value = next_value + 1 WHERE sequence_key = 'SUBSCRIPTION_CREDIT_NOTE'`);
      const id = crypto.randomUUID();
      const number = `${prefix}-${String(sequence.next_value).padStart(padding, '0')}`;
      await tx.run(
        `INSERT INTO subscription_credit_notes (id, number, tenant_id, invoice_id, reason_code, note, subtotal, tax_amount, amount, currency, issued_by, issued_by_name, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, number, invoice.tenant_id, invoice.id, input.reasonCode, input.note ?? null, figures.subtotal, figures.tax_amount, figures.total, invoice.currency,
          operator.id, `Platform operator ${operator.name}`, timestamp()],
      );
      const after = await this.open(tx, invoice);
      const [settled] = await tx.query('SELECT CAST(? AS DECIMAL(19,4)) <= 0 AS done', [after.amount]);
      if (Number(settled.done)) await tx.run(`UPDATE subscription_invoices SET status = 'CREDITED' WHERE id = ?`, [invoice.id]);
      const detail = { number, invoice: invoice.number, amount: figures.total, currency: invoice.currency, reason: input.reasonCode };
      await operatorAudit(tx, operator, 'credit_note.issued', 'invoice', invoice.id, detail);
      await audit(tx, { id: operator.id, tenantId: invoice.tenant_id, name: `Platform operator ${operator.name}` }, 'billing.credit_note_issued', 'invoice', invoice.id, detail);
      return { id, number, subtotal: figures.subtotal, tax_amount: figures.tax_amount, amount: figures.total, currency: invoice.currency, invoice_open: after.amount };
    }
  }

  /** Records money returned against a successful payment. It must follow a credit note on the invoice paid. */
  async refund(operator: Operator, paymentId: string, input: z.infer<typeof RefundBody>) {
    return this.db.tx(async (tx) => {
      const [payment] = await tx.query('SELECT * FROM subscription_payments WHERE id = ? FOR UPDATE', [paymentId]);
      if (!payment) throw new NotFoundException('Payment not found.');
      if (payment.status !== 'SUCCEEDED') throw new ConflictException('Only a successful payment can be refunded.');
      const [note] = await tx.query('SELECT * FROM subscription_credit_notes WHERE id = ? FOR UPDATE', [input.creditNoteId]);
      if (!note || note.tenant_id !== payment.tenant_id) throw new NotFoundException('Credit note not found.');
      if (!payment.invoice_id || note.invoice_id !== payment.invoice_id) throw new UnprocessableEntityException('The credit note must be for the invoice this payment paid.');
      const [room] = await tx.query(
        `SELECT CAST(? AS DECIMAL(19,4)) - (SELECT COALESCE(SUM(amount), 0) FROM subscription_refunds WHERE payment_id = ?) AS payment_left,
                CAST(? AS DECIMAL(19,4)) - (SELECT COALESCE(SUM(amount), 0) FROM subscription_refunds WHERE credit_note_id = ?) AS note_left`,
        [payment.amount, payment.id, note.amount, note.id],
      );
      const [fits] = await tx.query('SELECT (CAST(? AS DECIMAL(19,4)) <= CAST(? AS DECIMAL(19,4))) AND (CAST(? AS DECIMAL(19,4)) <= CAST(? AS DECIMAL(19,4))) AS ok', [input.amount, room.payment_left, input.amount, room.note_left]);
      if (!Number(fits.ok)) {
        throw new UnprocessableEntityException(`At most ${room.payment_left} ${payment.currency} of this payment and ${room.note_left} of credit note ${note.number} remain to refund.`);
      }
      const id = crypto.randomUUID();
      await tx.run(
        `INSERT INTO subscription_refunds (id, tenant_id, payment_id, credit_note_id, amount, currency, method, reference, recorded_by, recorded_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'MANUAL', ?, ?, ?, ?)`,
        [id, payment.tenant_id, payment.id, note.id, input.amount, payment.currency, input.reference, operator.id, `Platform operator ${operator.name}`, timestamp()],
      );
      const detail = { creditNote: note.number, amount: input.amount, currency: payment.currency, reference: input.reference };
      await operatorAudit(tx, operator, 'refund.recorded', 'payment', payment.id, detail);
      await audit(tx, { id: operator.id, tenantId: payment.tenant_id, name: `Platform operator ${operator.name}` }, 'billing.refund_recorded', 'payment', payment.id, detail);
      return { id };
    });
  }

  async forTenant(tenantId: string) {
    const [creditNotes, refunds, reasons] = await Promise.all([
      this.db.query(
        `SELECT c.id, c.number, c.invoice_id, i.number AS invoice_number, c.reason_code, r.label AS reason, c.note, c.subtotal, c.tax_amount, c.amount, c.currency,
           c.issued_by_name, c.issued_at
         FROM subscription_credit_notes c JOIN subscription_invoices i ON i.id = c.invoice_id JOIN credit_note_reasons r ON r.code = c.reason_code
         WHERE c.tenant_id = ? ORDER BY c.issued_at DESC`, [tenantId],
      ),
      this.db.query(
        `SELECT f.id, f.payment_id, f.credit_note_id, c.number AS credit_note_number, f.amount, f.currency, f.method, f.reference, f.recorded_by_name, f.created_at
         FROM subscription_refunds f JOIN subscription_credit_notes c ON c.id = f.credit_note_id WHERE f.tenant_id = ? ORDER BY f.created_at DESC`, [tenantId],
      ),
      this.db.query('SELECT code, label, description FROM credit_note_reasons WHERE is_active = 1 ORDER BY sort_order'),
    ]);
    return { credit_notes: creditNotes, refunds, reasons };
  }

  async operatorTenant(tenantId: string) {
    if (!(await this.db.query('SELECT id FROM tenants WHERE id = ?', [tenantId])).length) throw new NotFoundException('Organisation not found.');
    const [docs, payments] = await Promise.all([
      this.forTenant(tenantId),
      this.db.query(
        `SELECT p.id, p.invoice_id, i.number AS invoice_number, p.method, p.amount, p.currency, p.reference, p.created_at,
           p.amount - (SELECT COALESCE(SUM(f.amount), 0) FROM subscription_refunds f WHERE f.payment_id = p.id) AS refundable
         FROM subscription_payments p LEFT JOIN subscription_invoices i ON i.id = p.invoice_id
         WHERE p.tenant_id = ? AND p.status = 'SUCCEEDED' ORDER BY p.created_at DESC LIMIT 100`, [tenantId],
      ),
    ]);
    return { ...docs, payments };
  }
}

@Controller('org/billing')
export class OrgCreditNotesController {
  constructor(@Inject(CreditNoteService) private s: CreditNoteService) {}

  @Get('credit-notes') @RequirePermission('billing.manage')
  list(@CurrentActor() a: Actor) { return this.s.forTenant(a.tenantId); }
}

@Public()
@UseGuards(OperatorGuard)
@Controller('platform')
export class PlatformCreditNotesController {
  constructor(@Inject(CreditNoteService) private s: CreditNoteService) {}

  @OperatorArea('billing') @Get('tenants/:id/credit-notes') tenant(@Param('id') id: string) { return this.s.operatorTenant(id); }
  @OperatorArea('billing') @Post('invoices/:id/credit-notes') issue(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.s.issue(r.operator, id, parse(CreditBody, b)); }
  @OperatorArea('billing') @Post('payments/:id/refunds') refund(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.s.refund(r.operator, id, parse(RefundBody, b)); }
}
