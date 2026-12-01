import { Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity } from '../../ledger/entities.js';
import { isoDate } from '../../ledger/journals.service.js';
import { SubledgerService } from '../../subledger/subledger.service.js';
import { AnalysisService } from '../treasury/analysis.js';

const Scope = z.object({ entityId: z.string().min(1), asOf: isoDate });
const ReminderBody = Scope.extend({ partyId: z.string().min(1) });
const WriteOffBody = z.object({ invoiceId: z.string().min(1), reason: z.string().trim().min(1).max(255), chargeTo: z.enum(['EXPENSE', 'ALLOWANCE']).default('EXPENSE'), date: isoDate });

@Injectable()
export class CollectionsService {
  constructor(@Inject(DB) private db: Db, @Inject(SubledgerService) private subledger: SubledgerService, @Inject(AnalysisService) private analysis: AnalysisService) {}

  /** Customers with overdue invoices, oldest first, with the reminder each is due next. All amounts come from the aging report. */
  async overview(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [aging, levels, sent, writeOffs, [period]] = await Promise.all([
      this.subledger.aging(actor, 'AR', q.entityId, q.asOf),
      this.db.query('SELECT level, label, days_overdue FROM reminder_levels ORDER BY level'),
      this.db.query(
        `SELECT r.party_id, MAX(r.level) AS level, MAX(r.created_at) AS last_sent FROM collection_reminders r WHERE r.entity_id = ? GROUP BY r.party_id`, [q.entityId],
      ),
      this.writeOffs(actor, q.entityId),
      this.db.query('SELECT * FROM accounting_periods WHERE entity_id = ? AND start_date <= ? AND end_date >= ?', [q.entityId, q.asOf, q.asOf]),
    ]);
    const overdue = aging.items.filter((i: any) => i.direction === 1 && i.days_overdue > 0);
    const customers = [...new Set(overdue.map((i: any) => i.party_id as string))].map((partyId) => {
      const items = overdue.filter((i: any) => i.party_id === partyId);
      const oldest = Math.max(...items.map((i: any) => i.days_overdue));
      const last = sent.find((s) => s.party_id === partyId);
      const due = levels.find((l) => l.days_overdue <= oldest && (!last || l.level > Number(last.level)));
      return {
        party_id: partyId, name: items[0].party_name, oldest_days: oldest, invoices: items.length,
        overdue: aging.rows.find((r: any) => r.party_id === partyId)?.total ?? null, items,
        last_level: last ? Number(last.level) : null, last_sent: last?.last_sent ?? null, next_level: due ? { level: due.level, label: due.label } : null,
      };
    }).sort((a, b) => b.oldest_days - a.oldest_days);
    let dso: any = null;
    if (period) {
      const report = await this.analysis.ratioReport(actor, entity, period, 'ltm', 'year');
      dso = report.ratios.find((r: any) => r.ratio_key === 'dso') ?? null;
    }
    // The receivables control account beside the invoices: with no invoices recorded (balances uploaded from statements),
    // the ledger still holds what customers owe, and the page must say so rather than show nothing owed.
    const control = await this.subledger.reconciliation(actor, 'AR', q.entityId, q.asOf);
    const ledger = { balance: control.control_balance, in_use: control.in_use, imported_balance: control.imported_balance, reconciled: control.reconciled };
    return { as_of: q.asOf, currency: entity.functional_currency, totals: aging.totals, buckets: aging.buckets, total: aging.total, customers, levels, write_offs: writeOffs, dso, ledger };
  }

  private async writeOffs(actor: Actor, entityId: string) {
    return this.db.query(
      `SELECT w.id, w.reason, w.charge_to, w.created_at, i.number AS invoice_number, x.name AS customer, n.total AS amount, n.currency, n.status AS credit_note_status,
         n.id AS credit_note_id, p.status AS allocation_status, u.name AS created_by_name
       FROM bad_debt_writeoffs w JOIN documents i ON i.id = w.invoice_id JOIN documents n ON n.id = w.credit_note_id JOIN parties x ON x.id = i.party_id
       LEFT JOIN payments p ON p.id = w.allocation_payment_id JOIN users u ON u.id = w.created_by
       WHERE w.tenant_id = ? AND w.entity_id = ? ORDER BY w.created_at DESC LIMIT 100`, [actor.tenantId, entityId],
    );
  }

  /** The next reminder due, as a letter ready to send. Email is not connected, so the letter is returned to print or copy. */
  async remind(actor: Actor, input: z.infer<typeof ReminderBody>) {
    const overview = await this.overview(actor, input);
    const customer = overview.customers.find((c) => c.party_id === input.partyId);
    if (!customer) throw new UnprocessableEntityException('This customer has nothing overdue.');
    if (!customer.next_level) throw new ConflictException('Every reminder due for this customer has already been sent.');
    const [level] = await this.db.query('SELECT * FROM reminder_levels WHERE level = ?', [customer.next_level.level]);
    const [entity] = await this.db.query('SELECT name FROM legal_entities WHERE id = ?', [input.entityId]);
    const currency = overview.currency;
    const lines = customer.items.map((i: any) => `  ${i.number ?? 'Invoice'}  due ${i.due_date}  ${i.base_outstanding} ${currency}  (${i.days_overdue} days overdue)`).join('\n');
    const letter = String(level.letter).replace(/\\n/g, '\n')
      .replaceAll('{{customer}}', customer.name).replaceAll('{{amount}}', customer.overdue ?? '0').replaceAll('{{currency}}', currency)
      .replaceAll('{{date}}', input.asOf).replaceAll('{{invoices}}', lines).replaceAll('{{company}}', entity.name);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO collection_reminders (id, tenant_id, entity_id, party_id, level, as_of, amount, currency, letter, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.partyId, level.level, input.asOf, customer.overdue ?? '0', currency, letter, actor.id, timestamp()],
      );
      await audit(tx, actor, 'collections.reminder_sent', 'party', input.partyId, { level: level.level, amount: customer.overdue });
    });
    return { id, level: level.level, label: level.label, letter };
  }

  async reminders(actor: Actor, entityId: string, partyId?: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT r.id, r.level, l.label, r.as_of, r.amount, r.currency, r.letter, r.created_at, x.name AS customer, u.name AS created_by_name FROM collection_reminders r
       JOIN reminder_levels l ON l.level = r.level JOIN parties x ON x.id = r.party_id JOIN users u ON u.id = r.created_by
       WHERE r.tenant_id = ? AND r.entity_id = ? ${partyId ? 'AND r.party_id = ?' : ''} ORDER BY r.created_at DESC LIMIT 100`,
      [actor.tenantId, entityId, ...(partyId ? [partyId] : [])],
    );
  }

  /** Raises a credit note for what is still owed, charged to bad-debt expense or to the credit-loss allowance, for a second person to approve. */
  async writeOff(actor: Actor, input: z.infer<typeof WriteOffBody>) {
    const [invoice] = await this.db.query(
      `SELECT d.*, t.ledger_code, t.direction FROM documents d JOIN document_types t ON t.code = d.type_code WHERE d.id = ? AND d.tenant_id = ?`, [input.invoiceId, actor.tenantId],
    );
    if (!invoice || !canAccessEntity(actor, invoice.entity_id)) throw new NotFoundException('Invoice not found.');
    if (invoice.ledger_code !== 'AR' || invoice.direction !== 1 || invoice.status !== 'POSTED') throw new UnprocessableEntityException('Only a posted customer invoice can be written off.');
    if ((await this.db.query(`SELECT w.id FROM bad_debt_writeoffs w JOIN documents n ON n.id = w.credit_note_id WHERE w.invoice_id = ? AND n.status IN ('DRAFT','SUBMITTED','POSTED')`, [invoice.id])).length) {
      throw new ConflictException('A write-off of this invoice is already under way.');
    }
    const aging = await this.subledger.aging(actor, 'AR', invoice.entity_id, input.date);
    const item = aging.items.find((i: any) => i.document_id === invoice.id);
    if (!item || Number(item.outstanding) <= 0) throw new ConflictException('Nothing is owed on this invoice.');
    const account = await controlAccount(this.db, actor.tenantId, input.chargeTo === 'ALLOWANCE' ? 'ECL_ALLOWANCE' : 'ECL_EXPENSE');
    const note = await this.subledger.createDocument(actor, {
      entityId: invoice.entity_id, partyId: invoice.party_id, typeCode: 'SALES_CREDIT_NOTE', documentDate: input.date, dueDate: input.date,
      reference: invoice.number, narration: `Bad debt written off: ${invoice.number}. ${input.reason}`.slice(0, 500), currency: invoice.currency, exchangeRate: String(invoice.exchange_rate),
      taxInclusive: false, lines: [{ accountId: account, description: `Write-off of ${invoice.number}`, quantity: '1', unitPrice: item.outstanding, dimensionIds: [] }],
    } as any);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO bad_debt_writeoffs (id, tenant_id, entity_id, invoice_id, credit_note_id, charge_to, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, invoice.entity_id, invoice.id, note.id, input.chargeTo, input.reason, actor.id, timestamp()],
      );
      await audit(tx, actor, 'collections.write_off_raised', 'document', invoice.id, { amount: item.outstanding, chargeTo: input.chargeTo, reason: input.reason });
    });
    await this.subledger.submitDocument(actor, note.id);
    return { id, credit_note_id: note.id, amount: item.outstanding };
  }

  /** Once the credit note has posted, settles it against the invoice with no cash, through the usual approval. */
  async apply(actor: Actor, id: string) {
    const [row] = await this.db.query(
      `SELECT w.*, n.status AS note_status, n.total, n.currency, n.exchange_rate, n.party_id, n.document_date FROM bad_debt_writeoffs w JOIN documents n ON n.id = w.credit_note_id WHERE w.id = ? AND w.tenant_id = ?`,
      [id, actor.tenantId],
    );
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Write-off not found.');
    if (row.note_status !== 'POSTED') throw new ConflictException('The credit note must be approved and posted first.');
    if (row.allocation_payment_id) {
      const [p] = await this.db.query('SELECT status FROM payments WHERE id = ?', [row.allocation_payment_id]);
      if (p && p.status !== 'REJECTED') throw new ConflictException('This write-off has already been applied.');
    }
    const payment = await this.subledger.createPayment(actor, {
      entityId: row.entity_id, ledger: 'AR', partyId: row.party_id, bankAccountId: null, paymentDate: row.document_date, reference: 'WRITE-OFF',
      currency: row.currency, exchangeRate: String(row.exchange_rate), amount: '0',
      allocations: [{ documentId: row.invoice_id, amount: row.total }, { documentId: row.credit_note_id, amount: row.total }],
    } as any);
    await this.db.run('UPDATE bad_debt_writeoffs SET allocation_payment_id = ? WHERE id = ?', [payment.id, id]);
    await this.subledger.submitPayment(actor, payment.id);
    await audit(this.db, actor, 'collections.write_off_applied', 'document', row.invoice_id, { payment: payment.id });
    return { payment_id: payment.id };
  }
}

@Controller('collections')
export class CollectionsController {
  constructor(@Inject(CollectionsService) private c: CollectionsService) {}

  @Get() @RequirePermission('ledger.read') overview(@CurrentActor() a: Actor, @Query() q: unknown) { return this.c.overview(a, parse(Scope, q)); }
  @Get('reminders') @RequirePermission('ledger.read') reminders(@CurrentActor() a: Actor, @Query('entityId') e: string, @Query('partyId') p?: string) { return this.c.reminders(a, e, p); }
  @Post('reminders') @RequirePermission('collections.manage') remind(@CurrentActor() a: Actor, @Body() b: unknown) { return this.c.remind(a, parse(ReminderBody, b)); }
  @Post('write-offs') @RequirePermission('collections.manage') writeOff(@CurrentActor() a: Actor, @Body() b: unknown) { return this.c.writeOff(a, parse(WriteOffBody, b)); }
  @Post('write-offs/:id/apply') @HttpCode(200) @RequirePermission('collections.manage') apply(@CurrentActor() a: Actor, @Param('id') id: string) { return this.c.apply(a, id); }
}
