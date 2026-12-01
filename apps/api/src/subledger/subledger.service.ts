import {
  ConflictException, Inject, Injectable, NotFoundException, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { patchOf, removeRecord } from '../http.js';
import type { Actor } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../db/db.js';
import { InventoryService } from '../inventory/inventory.js';
import { audit, canAccessEntity, controlAccount, loadEntity, nextSequence } from '../ledger/entities.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService, rate } from '../ledger/journals.service.js';
import { IMPORTED_SOURCES, uncoveredBalances } from '../ledger/balances.js';

const DocumentLine = z.object({
  accountId: z.string().min(1),
  description: z.string().max(255).optional().nullable(),
  quantity: amount.default('1'),
  unitPrice: amount,
  dimensionIds: z.array(z.string()).max(16).default([]),
  taxCodeId: z.string().optional().nullable(),
  itemId: z.string().optional().nullable(),
  warehouseId: z.string().optional().nullable(),
});
export const DocumentBody = z.object({
  entityId: z.string().min(1),
  partyId: z.string().min(1),
  typeCode: z.string().min(1),
  documentDate: isoDate,
  dueDate: isoDate.optional().nullable(),
  reference: z.string().max(64).optional().nullable(),
  narration: z.string().min(1).max(500),
  currency: z.string().length(3),
  exchangeRate: rate.default('1'),
  taxInclusive: z.boolean().default(false),
  lines: z.array(DocumentLine).min(1).max(500),
});
export const DocumentPreview = z.object({
  entityId: z.string().min(1),
  currency: z.string().length(3),
  exchangeRate: rate.or(z.literal('').transform(() => '0')).default('1'),
  documentDate: isoDate.optional(),
  taxInclusive: z.boolean().default(false),
  lines: z.array(z.object({
    taxCodeId: z.string().optional().nullable(),
    quantity: amount.or(z.literal('').transform(() => '0')).default('1'),
    unitPrice: amount.or(z.literal('').transform(() => '0')).default('0'),
  })).max(500),
});
export const PaymentBody = z.object({
  entityId: z.string().min(1),
  ledger: z.string().length(2),
  partyId: z.string().min(1),
  bankAccountId: z.string().optional().nullable(),
  paymentDate: isoDate,
  reference: z.string().max(64).optional().nullable(),
  currency: z.string().length(3),
  exchangeRate: rate.default('1'),
  amount: amount.default('0'),
  allocations: z.array(z.object({ documentId: z.string().min(1), amount })).max(500).default([]),
});
export const PartyBody = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  taxId: z.string().max(64).optional().nullable(),
  email: z.string().email().max(190).optional().nullable().or(z.literal('').transform(() => null)),
  paymentTermsDays: z.coerce.number().int().min(0).max(3650).default(30),
  currency: z.string().length(3),
});
export const CreditLimitBody = z.object({
  entityId: z.string().min(1),
  creditLimit: amount.nullable().or(z.literal('').transform(() => null)),
});
export const PartyPatch = patchOf(PartyBody.omit({ code: true })).extend({ isActive: z.boolean().optional() });

type DocumentInput = z.infer<typeof DocumentBody>;
type PaymentInput = z.infer<typeof PaymentBody>;

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A rule another module adds to document submission, such as matching a bill to its purchase order. It throws to refuse. */
export type SubmitCheck = (actor: Actor, doc: any) => Promise<void>;

@Injectable()
export class SubledgerService implements JournalHooks {
  readonly submitChecks: SubmitCheck[] = [];

  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
    @Inject(InventoryService) private inventory: InventoryService,
  ) {
    journals.hooks.push(this);
  }

  async ledger(code: string) {
    const [row] = await this.db.query('SELECT * FROM subledgers WHERE code = ?', [code.toUpperCase()]);
    if (!row) throw new NotFoundException('Ledger not found.');
    return row;
  }

  private async currencyMinorUnits(code: string): Promise<number> {
    const [row] = await this.db.query('SELECT minor_units FROM currencies WHERE code = ?', [code]);
    if (!row) throw new UnprocessableEntityException('Unknown currency.');
    return row.minor_units;
  }

  // Parties

  /** Parties are shared across entities, so a credit limit belongs to an entity, in its functional currency. */
  listParties(actor: Actor, ledger: string, entityId?: string) {
    return this.db.query(
      `SELECT p.id, p.code, p.name, p.tax_id, p.email, p.payment_terms_days, p.currency, p.is_active, c.credit_limit
       FROM parties p LEFT JOIN party_credit_limits c ON c.party_id = p.id AND c.entity_id = ?
       WHERE p.tenant_id = ? AND p.ledger_code = ? ORDER BY p.code`,
      [entityId ?? '', actor.tenantId, ledger],
    );
  }

  async setCreditLimit(actor: Actor, id: string, input: z.infer<typeof CreditLimitBody>) {
    await this.loadParty(actor, id);
    await loadEntity(this.db, actor, input.entityId);
    await this.db.tx(async (tx) => {
      if (input.creditLimit === null) {
        await tx.run('DELETE FROM party_credit_limits WHERE party_id = ? AND entity_id = ?', [id, input.entityId]);
      } else {
        await tx.run(
          'INSERT INTO party_credit_limits (party_id, entity_id, credit_limit) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE credit_limit = VALUES(credit_limit)',
          [id, input.entityId, input.creditLimit],
        );
      }
      await audit(tx, actor, 'party.credit_limit_set', 'party', id, input);
    });
    return { ok: true };
  }

  private async loadParty(actor: Actor, id: string) {
    const [party] = await this.db.query('SELECT * FROM parties WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!party) throw new NotFoundException('Party not found.');
    return party;
  }

  async createParty(actor: Actor, ledger: string, input: z.infer<typeof PartyBody>) {
    await this.currencyMinorUnits(input.currency);
    const [existing] = await this.db.query(
      'SELECT id FROM parties WHERE tenant_id = ? AND ledger_code = ? AND code = ?', [actor.tenantId, ledger, input.code],
    );
    if (existing) throw new ConflictException(`${input.code} already exists.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO parties (id, tenant_id, ledger_code, code, name, tax_id, email, payment_terms_days, currency, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, ledger, input.code, input.name, input.taxId ?? null, input.email ?? null,
          input.paymentTermsDays, input.currency, timestamp()],
      );
      await audit(tx, actor, 'party.created', 'party', id, input);
    });
    return { id };
  }

  /** A party with documents or payments stays; its credit limits go with it. */
  removeParty(actor: Actor, id: string) {
    return removeRecord(this.db, actor, { table: 'parties', id, label: 'Party', subject: 'party', before: ['DELETE FROM party_credit_limits WHERE party_id = ?'] });
  }

  async updateParty(actor: Actor, id: string, input: z.infer<typeof PartyPatch>) {
    const party = await this.loadParty(actor, id);
    if (input.currency) await this.currencyMinorUnits(input.currency);
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE parties SET name = ?, tax_id = ?, email = ?, payment_terms_days = ?, currency = ?, is_active = ? WHERE id = ?`,
        [input.name ?? party.name, input.taxId === undefined ? party.tax_id : input.taxId,
          input.email === undefined ? party.email : input.email, input.paymentTermsDays ?? party.payment_terms_days,
          input.currency ?? party.currency, input.isActive ?? Boolean(party.is_active), id],
      );
      await audit(tx, actor, 'party.updated', 'party', id, input);
    });
    return { ok: true };
  }

  // Documents

  /** The approved rate on the document date. Drafts never apply, which is what makes approval a real control. */
  private async taxRate(actor: Actor, taxCodeId: string, date: string) {
    const [rate] = await this.db.query(
      `SELECT r.id, r.rate FROM tax_rates r JOIN tax_codes c ON c.id = r.tax_code_id
       WHERE r.tax_code_id = ? AND c.tenant_id = ? AND c.is_active = 1 AND r.status = 'APPROVED'
         AND r.effective_from <= ? AND (r.effective_to IS NULL OR r.effective_to >= ?)`,
      [taxCodeId, actor.tenantId, date, date],
    );
    if (!rate) {
      const [code] = await this.db.query('SELECT code FROM tax_codes WHERE id = ? AND tenant_id = ?', [taxCodeId, actor.tenantId]);
      throw new UnprocessableEntityException(`${code?.code ?? 'This tax code'} has no approved rate on ${date}.`);
    }
    return rate;
  }

  async previewDocument(actor: Actor, input: z.infer<typeof DocumentPreview>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const date = input.documentDate ?? new Date().toISOString().slice(0, 10);
    const rates = await Promise.all(input.lines.map((l) => (l.taxCodeId ? this.taxRate(actor, l.taxCodeId, date) : null)));
    const result = await this.calc.call('/v1/subledger/document', {
      lines: input.lines.map((l, i) => ({ quantity: l.quantity, unit_price: l.unitPrice, tax_percent: rates[i]?.rate ?? '0' })),
      exchange_rate: input.exchangeRate, tax_inclusive: input.taxInclusive,
      currency_minor_units: await this.currencyMinorUnits(input.currency),
      functional_minor_units: entity.minor_units,
    });
    return { ...result, rates };
  }

  private async checkDocument(actor: Actor, input: DocumentInput) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const party = await this.loadParty(actor, input.partyId);
    if (!party.is_active) throw new UnprocessableEntityException('This party is inactive.');
    const [type] = await this.db.query('SELECT * FROM document_types WHERE code = ?', [input.typeCode]);
    if (!type || type.is_system || type.ledger_code !== party.ledger_code) {
      throw new UnprocessableEntityException('This document type does not apply to this party.');
    }
    if (input.currency === entity.functional_currency && Number(input.exchangeRate) !== 1) {
      throw new UnprocessableEntityException(`A ${entity.functional_currency} document must use an exchange rate of 1.`);
    }
    for (const line of input.lines) {
      if (!line.itemId) continue;
      const [item] = await this.db.query('SELECT inventory_account_id FROM items WHERE id = ? AND tenant_id = ?', [line.itemId, actor.tenantId]);
      if (!item) throw new UnprocessableEntityException('This item is not available.');
      // A purchased item is stock, so it debits inventory whatever account the line named.
      if (party.ledger_code === 'AP') line.accountId = item.inventory_account_id;
    }
    const computed = await this.previewDocument(actor, input);
    if (!computed.valid) throw new UnprocessableEntityException({ message: 'The document cannot be saved.', errors: computed.errors });
    return { entity, party, type, computed };
  }

  private async insertLines(tx: Queryable, documentId: string, input: DocumentInput, computed: any) {
    for (const [index, line] of input.lines.entries()) {
      const id = crypto.randomUUID();
      await tx.run(
        `INSERT INTO document_lines (id, document_id, line_no, account_id, description, quantity, unit_price, amount,
           tax_rate_id, tax_percent, tax_amount, base_amount, base_tax_amount, item_id, warehouse_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, documentId, index + 1, line.accountId, line.description ?? null, line.quantity, line.unitPrice, computed.lines[index].amount,
          computed.rates[index]?.id ?? null, computed.rates[index]?.rate ?? '0', computed.lines[index].tax_amount,
          computed.lines[index].base_amount, computed.lines[index].base_tax_amount, line.itemId ?? null, line.warehouseId ?? null],
      );
      for (const dimensionId of line.dimensionIds) {
        await tx.run('INSERT INTO document_line_dimensions (line_id, dimension_id) VALUES (?, ?)', [id, dimensionId]);
      }
    }
  }

  async createDocument(actor: Actor, input: DocumentInput) {
    const { party, computed } = await this.checkDocument(actor, input);
    const id = crypto.randomUUID();
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO documents (id, tenant_id, entity_id, party_id, type_code, document_date, due_date, reference, narration,
           currency, exchange_rate, total, base_total, tax_inclusive, net_total, tax_total, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.partyId, input.typeCode, input.documentDate,
          input.dueDate || addDays(input.documentDate, party.payment_terms_days), input.reference ?? null, input.narration,
          input.currency, input.exchangeRate, computed.total, computed.base_total, input.taxInclusive, computed.net_total, computed.tax_total, actor.id, now, now],
      );
      await this.insertLines(tx, id, input, computed);
      await audit(tx, actor, 'document.created', 'document', id, { total: computed.total });
    });
    return this.getDocument(actor, id);
  }

  private async loadDocument(actor: Actor, id: string) {
    const [doc] = await this.db.query('SELECT * FROM documents WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!doc || !canAccessEntity(actor, doc.entity_id)) throw new NotFoundException('Document not found.');
    return doc;
  }

  private async clearLines(tx: Queryable, documentId: string) {
    await tx.run('DELETE d FROM document_line_dimensions d JOIN document_lines l ON l.id = d.line_id WHERE l.document_id = ?', [documentId]);
    await tx.run('DELETE FROM document_lines WHERE document_id = ?', [documentId]);
  }

  async updateDocument(actor: Actor, id: string, input: DocumentInput) {
    const doc = await this.loadDocument(actor, id);
    if (!['DRAFT', 'REJECTED'].includes(doc.status)) throw new ConflictException(`A ${doc.status} document cannot be edited.`);
    if (input.entityId !== doc.entity_id) throw new UnprocessableEntityException('The entity of a document cannot change.');
    const { party, computed } = await this.checkDocument(actor, input);
    await this.db.tx(async (tx) => {
      const journalId = doc.journal_id;
      await tx.run(
        `UPDATE documents SET status = 'DRAFT', journal_id = NULL, party_id = ?, type_code = ?, document_date = ?, due_date = ?, reference = ?,
           narration = ?, currency = ?, exchange_rate = ?, total = ?, base_total = ?, tax_inclusive = ?, net_total = ?, tax_total = ?, updated_at = ? WHERE id = ?`,
        [input.partyId, input.typeCode, input.documentDate, input.dueDate || addDays(input.documentDate, party.payment_terms_days),
          input.reference ?? null, input.narration, input.currency, input.exchangeRate, computed.total, computed.base_total, input.taxInclusive, computed.net_total, computed.tax_total, timestamp(), id],
      );
      if (journalId) await this.journals.discard(tx, actor, journalId);
      await this.clearLines(tx, id);
      await this.insertLines(tx, id, input, computed);
      await audit(tx, actor, 'document.updated', 'document', id, { total: computed.total });
    });
    return this.getDocument(actor, id);
  }

  async deleteDocument(actor: Actor, id: string) {
    const doc = await this.loadDocument(actor, id);
    if (doc.status !== 'DRAFT') throw new ConflictException('Only a draft can be deleted.');
    await this.db.tx(async (tx) => {
      await this.clearLines(tx, id);
      await tx.run('DELETE FROM documents WHERE id = ?', [id]);
      await audit(tx, actor, 'document.deleted', 'document', id);
    });
    return { ok: true };
  }

  async getDocument(actor: Actor, id: string): Promise<any> {
    const doc = await this.loadDocument(actor, id);
    const lines = await this.db.query(
      `SELECT l.*, a.code AS account_code, a.name AS account_name, r.tax_code_id, c.code AS tax_code FROM document_lines l
       JOIN accounts a ON a.id = l.account_id
       LEFT JOIN tax_rates r ON r.id = l.tax_rate_id LEFT JOIN tax_codes c ON c.id = r.tax_code_id
       WHERE l.document_id = ? ORDER BY l.line_no`,
      [id],
    );
    const tags = await this.db.query(
      `SELECT d.line_id, d.dimension_id FROM document_line_dimensions d JOIN document_lines l ON l.id = d.line_id WHERE l.document_id = ?`, [id],
    );
    const allocations = await this.db.query(
      `SELECT a.amount, a.base_amount, p.id AS payment_id, p.number, p.payment_date, p.status
       FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
       WHERE a.document_id = ? AND p.status IN ('SUBMITTED','POSTED') ORDER BY p.payment_date`,
      [id],
    );
    const [party] = await this.db.query('SELECT name, code, ledger_code FROM parties WHERE id = ?', [doc.party_id]);
    const [type] = await this.db.query('SELECT label, direction FROM document_types WHERE code = ?', [doc.type_code]);
    return {
      ...doc,
      party_name: party.name, party_code: party.code, ledger_code: party.ledger_code, type_label: type.label, direction: type.direction,
      lines: lines.map((l) => ({ ...l, dimension_ids: tags.filter((t) => t.line_id === l.id).map((t) => t.dimension_id) })),
      allocations,
    };
  }

  async listDocuments(actor: Actor, ledger: string, q: { entityId: string; status?: string; limit: number; offset: number }) {
    await loadEntity(this.db, actor, q.entityId);
    const filter = q.status ? 'AND d.status = ?' : '';
    const args = [actor.tenantId, q.entityId, ledger, ...(q.status ? [q.status] : [])];
    const scope = `FROM documents d JOIN document_types t ON t.code = d.type_code JOIN parties p ON p.id = d.party_id
      WHERE d.tenant_id = ? AND d.entity_id = ? AND t.ledger_code = ? ${filter}`;
    const rows = await this.db.query(
      `SELECT d.id, d.number, d.document_date, d.due_date, d.currency, d.total, d.base_total, d.status, d.journal_id, d.narration,
         t.label AS type_label, t.direction, p.name AS party_name
       ${scope} ORDER BY d.document_date DESC, d.created_at DESC LIMIT ? OFFSET ?`,
      [...args, q.limit, q.offset],
    );
    const [count] = await this.db.query(`SELECT COUNT(*) AS total ${scope}`, args);
    return { rows, total: Number(count.total) };
  }

  private async exposure(actor: Actor, party: any, entityId: string) {
    const report = await this.aging(actor, party.ledger_code, entityId, new Date().toISOString().slice(0, 10));
    return report.rows.find((r: any) => r.party_id === party.id)?.total ?? '0';
  }

  async submitDocument(actor: Actor, id: string) {
    const doc = await this.getDocument(actor, id);
    if (doc.status !== 'DRAFT') throw new ConflictException(`This document is ${doc.status}, not DRAFT.`);
    for (const check of this.submitChecks) await check(actor, doc);
    const [ledger] = await this.db.query('SELECT * FROM subledgers WHERE code = ?', [doc.ledger_code]);
    const party = await this.loadParty(actor, doc.party_id);
    const entity = await loadEntity(this.db, actor, doc.entity_id);

    const [limit] = await this.db.query('SELECT credit_limit FROM party_credit_limits WHERE party_id = ? AND entity_id = ?', [doc.party_id, doc.entity_id]);
    if (doc.direction === 1 && limit) {
      const check = await this.calc.call('/v1/subledger/document', {
        lines: doc.lines.map((l: any) => ({ quantity: l.quantity, unit_price: l.unit_price, tax_percent: l.tax_percent })),
        tax_inclusive: Boolean(doc.tax_inclusive), exchange_rate: doc.exchange_rate, currency_minor_units: await this.currencyMinorUnits(doc.currency),
        functional_minor_units: entity.minor_units, credit_limit: limit.credit_limit, exposure: await this.exposure(actor, party, doc.entity_id),
      });
      if (check.over_credit_limit) throw new UnprocessableEntityException(`This takes ${party.name} over their credit limit.`);
    }

    const control = await controlAccount(this.db, actor.tenantId, ledger.control_role);
    const taxed = doc.lines.some((l: any) => Number(l.tax_amount) > 0);
    const taxAccount = taxed ? await controlAccount(this.db, actor.tenantId, ledger.tax_role) : '';
    const controlIsDebit = (ledger.control_side === 'DEBIT') === (doc.direction === 1);
    const side = (debit: boolean, value: string) => (debit ? { debit: value } : { credit: value });
    const lines = doc.lines.flatMap((line: any) => {
      const common = { currency: doc.currency, exchangeRate: String(doc.exchange_rate), description: line.description };
      const tax = Number(line.tax_amount) > 0 ? [
        { ...common, accountId: taxAccount, ...side(!controlIsDebit, line.tax_amount) },
        { ...common, accountId: control, ...side(controlIsDebit, line.tax_amount) },
      ] : [];
      return [
        { ...common, accountId: line.account_id, dimensionIds: line.dimension_ids, ...side(!controlIsDebit, line.amount) },
        { ...common, accountId: control, ...side(controlIsDebit, line.amount) },
        ...tax,
      ];
    });
    const stock = await this.inventory.planForDocument(actor, doc, doc.ledger_code);
    if (stock) lines.push(...stock.extra);
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: doc.entity_id, journalDate: doc.document_date, reference: doc.reference,
      narration: `${doc.type_label}: ${party.name} - ${doc.narration}`.slice(0, 500), lines,
    }), doc.ledger_code);

    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE documents SET status = 'SUBMITTED', journal_id = ?, updated_at = ? WHERE id = ? AND status = 'DRAFT'`, [journal.id, timestamp(), id]);
      if (stock) await this.inventory.recordForDocument(tx, actor, doc, stock, journal.id);
      await audit(tx, actor, 'document.submitted', 'document', id, { journal: journal.id });
    });
    await this.journals.submit(actor, journal.id);
    return this.getDocument(actor, id);
  }

  // Payments

  private async loadPayment(actor: Actor, id: string) {
    const [payment] = await this.db.query('SELECT * FROM payments WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!payment || !canAccessEntity(actor, payment.entity_id)) throw new NotFoundException('Payment not found.');
    return payment;
  }

  /** Open amounts on the given documents, counting submitted payments so two cannot claim the same balance. */
  private openDocuments(db: Queryable, tenantId: string, ids: string[], excludePaymentId: string | null, lock = false) {
    if (!ids.length) return Promise.resolve([]);
    return db.query(
      `SELECT d.id, d.party_id, d.entity_id, d.currency, d.exchange_rate, d.status, d.number, t.direction,
         d.total - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
           WHERE a.document_id = d.id AND p.status IN ('SUBMITTED','POSTED') AND p.id <> ?), 0) AS outstanding,
         d.base_total - COALESCE((SELECT SUM(a.base_amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
           WHERE a.document_id = d.id AND p.status IN ('SUBMITTED','POSTED') AND p.id <> ?), 0) AS base_outstanding
       FROM documents d JOIN document_types t ON t.code = d.type_code
       WHERE d.tenant_id = ? AND d.id IN (${ids.map(() => '?').join(',')}) ${lock ? 'FOR UPDATE' : ''}`,
      [excludePaymentId ?? '', excludePaymentId ?? '', tenantId, ...ids],
    );
  }

  async openItems(actor: Actor, ledger: string, q: { entityId: string; partyId: string; currency: string; excludePaymentId?: string }) {
    await loadEntity(this.db, actor, q.entityId);
    const docs = await this.db.query(
      `SELECT d.id FROM documents d JOIN document_types t ON t.code = d.type_code
       WHERE d.tenant_id = ? AND d.entity_id = ? AND d.party_id = ? AND d.currency = ? AND d.status = 'POSTED' AND t.ledger_code = ?`,
      [actor.tenantId, q.entityId, q.partyId, q.currency, ledger],
    );
    const open = await this.openDocuments(this.db, actor.tenantId, docs.map((d) => d.id), q.excludePaymentId ?? null);
    const meta = await this.db.query(
      `SELECT d.id, d.due_date, d.document_date, t.label AS type_label FROM documents d JOIN document_types t ON t.code = d.type_code
       WHERE d.id IN (${docs.map(() => '?').join(',') || "''"})`, docs.map((d) => d.id),
    );
    return open.filter((o) => Number(o.outstanding) > 0).map((o) => ({ ...o, ...meta.find((m) => m.id === o.id) }));
  }

  private async computeSettlement(db: Queryable, actor: Actor, ledger: any, entity: any, input: {
    amount: string; exchangeRate: string; allocations: { documentId: string; amount: string }[]; partyId: string; currency: string;
  }, paymentId: string | null) {
    const ids = input.allocations.map((a) => a.documentId);
    if (new Set(ids).size !== ids.length) throw new UnprocessableEntityException('A document can only be allocated once.');
    const open = await this.openDocuments(db, actor.tenantId, ids, paymentId);
    const allocations = input.allocations.map((a) => {
      const doc = open.find((o) => o.id === a.documentId);
      if (!doc || doc.status !== 'POSTED' || doc.party_id !== input.partyId || doc.entity_id !== entity.id) {
        throw new UnprocessableEntityException('Allocations must be posted documents of this party and entity.');
      }
      if (doc.currency !== input.currency) throw new UnprocessableEntityException('Allocate only to documents in the payment currency.');
      return {
        document_id: doc.id, amount: a.amount, direction: doc.direction, document_rate: doc.exchange_rate,
        outstanding: doc.outstanding, base_outstanding: doc.base_outstanding,
      };
    });
    const result = await this.calc.call('/v1/subledger/settlement', {
      control_side: ledger.control_side, amount: input.amount, exchange_rate: input.exchangeRate,
      functional_minor_units: entity.minor_units, allocations,
    });
    if (!result.valid) throw new UnprocessableEntityException({ message: result.errors[0].message, errors: result.errors });
    return result;
  }

  private async checkPayment(actor: Actor, input: PaymentInput, paymentId: string | null) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const ledger = await this.ledger(input.ledger);
    const party = await this.loadParty(actor, input.partyId);
    if (party.ledger_code !== ledger.code) throw new UnprocessableEntityException('This party belongs to another ledger.');
    if (input.currency === entity.functional_currency && Number(input.exchangeRate) !== 1) {
      throw new UnprocessableEntityException(`A ${entity.functional_currency} payment must use an exchange rate of 1.`);
    }
    if (Number(input.amount) > 0) {
      if (!input.bankAccountId) throw new UnprocessableEntityException('Choose a bank account.');
      const [bank] = await this.db.query(
        'SELECT currency FROM bank_accounts WHERE id = ? AND tenant_id = ? AND entity_id = ? AND is_active = 1',
        [input.bankAccountId, actor.tenantId, input.entityId],
      );
      if (!bank) throw new UnprocessableEntityException('This bank account is not available.');
      if (bank.currency !== input.currency) throw new UnprocessableEntityException(`This bank account is in ${bank.currency}.`);
    }
    const result = await this.computeSettlement(this.db, actor, ledger, entity, input, paymentId);
    return { ledger, entity, result };
  }

  private async savePaymentRows(tx: Queryable, id: string, result: any) {
    await tx.run('DELETE FROM payment_allocations WHERE payment_id = ?', [id]);
    for (const a of result.allocations) {
      await tx.run('INSERT INTO payment_allocations (payment_id, document_id, amount, base_amount) VALUES (?, ?, ?, ?)', [id, a.document_id, a.amount, a.base_amount]);
    }
  }

  async previewPayment(actor: Actor, input: PaymentInput) {
    return (await this.checkPayment(actor, input, null)).result;
  }

  async createPayment(actor: Actor, input: PaymentInput) {
    const { ledger, result } = await this.checkPayment(actor, input, null);
    const id = crypto.randomUUID();
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO payments (id, tenant_id, entity_id, ledger_code, party_id, bank_account_id, payment_date, reference, currency,
           exchange_rate, amount, unapplied, unapplied_base, control_base, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, ledger.code, input.partyId, input.bankAccountId ?? null, input.paymentDate, input.reference ?? null,
          input.currency, input.exchangeRate, input.amount, result.unapplied, result.unapplied_base, result.control_base, actor.id, now, now],
      );
      await this.savePaymentRows(tx, id, result);
      await audit(tx, actor, 'payment.created', 'payment', id, { amount: input.amount, fx: result.fx_difference });
    });
    return this.getPayment(actor, id);
  }

  async updatePayment(actor: Actor, id: string, input: PaymentInput) {
    const payment = await this.loadPayment(actor, id);
    if (!['DRAFT', 'REJECTED'].includes(payment.status)) throw new ConflictException(`A ${payment.status} payment cannot be edited.`);
    const { result } = await this.checkPayment(actor, input, id);
    await this.db.tx(async (tx) => {
      const journalId = payment.journal_id;
      await tx.run(
        `UPDATE payments SET status = 'DRAFT', journal_id = NULL, party_id = ?, bank_account_id = ?, payment_date = ?, reference = ?, currency = ?,
           exchange_rate = ?, amount = ?, unapplied = ?, unapplied_base = ?, control_base = ?, updated_at = ? WHERE id = ?`,
        [input.partyId, input.bankAccountId ?? null, input.paymentDate, input.reference ?? null, input.currency, input.exchangeRate,
          input.amount, result.unapplied, result.unapplied_base, result.control_base, timestamp(), id],
      );
      if (journalId) await this.journals.discard(tx, actor, journalId);
      await this.savePaymentRows(tx, id, result);
      await audit(tx, actor, 'payment.updated', 'payment', id, { amount: input.amount });
    });
    return this.getPayment(actor, id);
  }

  async deletePayment(actor: Actor, id: string) {
    const payment = await this.loadPayment(actor, id);
    if (payment.status !== 'DRAFT') throw new ConflictException('Only a draft can be deleted.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM payment_allocations WHERE payment_id = ?', [id]);
      await tx.run('DELETE FROM payments WHERE id = ?', [id]);
      await audit(tx, actor, 'payment.deleted', 'payment', id);
    });
    return { ok: true };
  }

  async getPayment(actor: Actor, id: string): Promise<any> {
    const payment = await this.loadPayment(actor, id);
    const allocations = await this.db.query(
      `SELECT a.document_id, a.amount, a.base_amount, d.number, t.label AS type_label
       FROM payment_allocations a JOIN documents d ON d.id = a.document_id JOIN document_types t ON t.code = d.type_code
       WHERE a.payment_id = ?`,
      [id],
    );
    const [party] = await this.db.query('SELECT name FROM parties WHERE id = ?', [payment.party_id]);
    return { ...payment, party_name: party.name, allocations };
  }

  async listPayments(actor: Actor, ledger: string, q: { entityId: string; status?: string; limit: number; offset: number }) {
    await loadEntity(this.db, actor, q.entityId);
    const filter = q.status ? 'AND p.status = ?' : '';
    const args = [actor.tenantId, q.entityId, ledger, ...(q.status ? [q.status] : [])];
    const scope = `FROM payments p JOIN parties x ON x.id = p.party_id WHERE p.tenant_id = ? AND p.entity_id = ? AND p.ledger_code = ? ${filter}`;
    const rows = await this.db.query(
      `SELECT p.id, p.number, p.payment_date, p.currency, p.amount, p.unapplied, p.status, p.journal_id, p.reference, x.name AS party_name
       ${scope} ORDER BY p.payment_date DESC, p.created_at DESC LIMIT ? OFFSET ?`,
      [...args, q.limit, q.offset],
    );
    const [count] = await this.db.query(`SELECT COUNT(*) AS total ${scope}`, args);
    return { rows, total: Number(count.total) };
  }

  async submitPayment(actor: Actor, id: string) {
    const payment = await this.getPayment(actor, id);
    if (payment.status !== 'DRAFT') throw new ConflictException(`This payment is ${payment.status}, not DRAFT.`);
    const ledger = await this.ledger(payment.ledger_code);
    const entity = await loadEntity(this.db, actor, payment.entity_id);
    const result = await this.computeSettlement(this.db, actor, ledger, entity, {
      amount: payment.amount, exchangeRate: payment.exchange_rate, partyId: payment.party_id, currency: payment.currency,
      allocations: payment.allocations.map((a: any) => ({ documentId: a.document_id, amount: a.amount })),
    }, id);

    const control = await controlAccount(this.db, actor.tenantId, ledger.control_role);
    const fxAccount = await controlAccount(this.db, actor.tenantId, 'FX_GAIN_LOSS');
    const [bank] = payment.bank_account_id
      ? await this.db.query('SELECT account_id FROM bank_accounts WHERE id = ?', [payment.bank_account_id])
      : [null];
    const numberOf = new Map(payment.allocations.map((a: any) => [a.document_id, a.number]));
    const lines = result.entries.map((e: any) => {
      if (e.role === 'BANK') {
        const isDebit = Number(e.base_debit) > 0;
        return {
          accountId: bank!.account_id, currency: payment.currency, exchangeRate: String(payment.exchange_rate),
          [isDebit ? 'debit' : 'credit']: e.txn_amount,
        };
      }
      // Control and exchange lines are stated in functional currency, so each clears the exact carrying amount.
      return {
        accountId: e.role === 'FX' ? fxAccount : control, currency: entity.functional_currency,
        debit: e.base_debit, credit: e.base_credit, description: numberOf.get(e.document_id) ?? null,
      };
    });
    const [party] = await this.db.query('SELECT name FROM parties WHERE id = ?', [payment.party_id]);
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: payment.entity_id, journalDate: payment.payment_date, reference: payment.reference,
      narration: `${ledger.settlement_label}: ${party.name}`, lines,
    }), ledger.code);

    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE payments SET status = 'SUBMITTED', journal_id = ?, unapplied = ?, unapplied_base = ?, control_base = ?, updated_at = ? WHERE id = ? AND status = 'DRAFT'`,
        [journal.id, result.unapplied, result.unapplied_base, result.control_base, timestamp(), id],
      );
      await audit(tx, actor, 'payment.submitted', 'payment', id, { journal: journal.id });
    });
    await this.journals.submit(actor, journal.id);
    return this.getPayment(actor, id);
  }

  // Journal lifecycle

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    const docs = await tx.query(
      `SELECT d.id, d.entity_id, d.type_code, t.number_prefix FROM documents d JOIN document_types t ON t.code = d.type_code
       WHERE d.journal_id = ? AND d.status = 'SUBMITTED'`,
      [journal.id],
    );
    for (const doc of docs) {
      const number = await nextSequence(tx, doc.entity_id, doc.type_code, doc.number_prefix);
      await tx.run(`UPDATE documents SET status = 'POSTED', number = ?, updated_at = ? WHERE id = ?`, [number, timestamp(), doc.id]);
      await audit(tx, actor, 'document.posted', 'document', doc.id, { number });
    }

    const [payment] = await tx.query(`SELECT * FROM payments WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    if (!payment) return;
    const allocations = await tx.query('SELECT document_id, amount FROM payment_allocations WHERE payment_id = ?', [payment.id]);
    // Locked re-check: only the payment being posted may claim these balances right now.
    const open = await this.openDocuments(tx, payment.tenant_id, allocations.map((a) => a.document_id), payment.id, true);
    for (const a of allocations) {
      const doc = open.find((o) => o.id === a.document_id);
      if (!doc || doc.status !== 'POSTED' || Number(a.amount) > Number(doc.outstanding)) {
        throw new ConflictException('A document in this payment is no longer open by that amount.');
      }
    }
    const [ledger] = await tx.query('SELECT * FROM subledgers WHERE code = ?', [payment.ledger_code]);
    const number = await nextSequence(tx, payment.entity_id, ledger.code, ledger.number_prefix);
    await tx.run(`UPDATE payments SET status = 'POSTED', number = ?, updated_at = ? WHERE id = ?`, [number, timestamp(), payment.id]);
    await audit(tx, actor, 'payment.posted', 'payment', payment.id, { number });

    if (Number(payment.unapplied) > 0) {
      const [type] = await tx.query('SELECT * FROM document_types WHERE code = ?', [ledger.on_account_type]);
      const docNumber = await nextSequence(tx, payment.entity_id, type.code, type.number_prefix);
      const now = timestamp();
      await tx.run(
        `INSERT INTO documents (id, tenant_id, entity_id, party_id, type_code, number, document_date, due_date, reference, narration, currency,
           exchange_rate, total, base_total, status, journal_id, source_payment_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), payment.tenant_id, payment.entity_id, payment.party_id, type.code, docNumber, payment.payment_date, payment.payment_date,
          number, `${type.label} from ${number}`, payment.currency, payment.exchange_rate, payment.unapplied, payment.unapplied_base,
          journal.id, payment.id, payment.created_by, now, now],
      );
    }
  }

  async onRejected(tx: Queryable, _actor: Actor, journal: any) {
    await tx.run(`UPDATE documents SET status = 'REJECTED', updated_at = ? WHERE journal_id = ? AND status = 'SUBMITTED'`, [timestamp(), journal.id]);
    await tx.run(`UPDATE payments SET status = 'REJECTED', updated_at = ? WHERE journal_id = ? AND status = 'SUBMITTED'`, [timestamp(), journal.id]);
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [used] = await this.db.query(
      `SELECT COUNT(*) AS total FROM payment_allocations a
       JOIN documents d ON d.id = a.document_id JOIN payments p ON p.id = a.payment_id
       WHERE d.journal_id = ? AND p.status IN ('SUBMITTED','POSTED')`,
      [journal.id],
    );
    if (Number(used.total) > 0) throw new ConflictException('Reverse the payments allocated to this document first.');
  }

  async onReversed(tx: Queryable, _actor: Actor, journal: any) {
    await tx.run(`UPDATE documents SET status = 'VOID', updated_at = ? WHERE journal_id = ? AND status = 'POSTED'`, [timestamp(), journal.id]);
    await tx.run(`UPDATE payments SET status = 'VOID', updated_at = ? WHERE journal_id = ? AND status = 'POSTED'`, [timestamp(), journal.id]);
  }

  // Reports

  async aging(actor: Actor, ledger: string, entityId: string, asOf: string) {
    await loadEntity(this.db, actor, entityId);
    const [buckets, items] = await Promise.all([
      this.db.query('SELECT * FROM aging_buckets ORDER BY sort_order'),
      this.db.query(
        `SELECT d.id AS document_id, d.party_id, d.number, d.document_date, d.due_date, d.currency, d.total, d.base_total,
           t.direction, t.label AS type_label, x.code AS party_code, x.name AS party_name,
           COALESCE(SUM(a.amount), 0) AS allocated, COALESCE(SUM(a.base_amount), 0) AS base_allocated
         FROM documents d
         JOIN document_types t ON t.code = d.type_code
         JOIN parties x ON x.id = d.party_id
         LEFT JOIN (
           SELECT pa.document_id, pa.amount, pa.base_amount FROM payment_allocations pa
           JOIN payments p ON p.id = pa.payment_id WHERE p.status = 'POSTED' AND p.payment_date <= ?
         ) a ON a.document_id = d.id
         WHERE d.tenant_id = ? AND d.entity_id = ? AND t.ledger_code = ? AND d.status = 'POSTED' AND d.document_date <= ?
         GROUP BY d.id, d.party_id, d.number, d.document_date, d.due_date, d.currency, d.total, d.base_total,
           t.direction, t.label, x.code, x.name`,
        [asOf, actor.tenantId, entityId, ledger, asOf],
      ),
    ]);
    return this.calc.call('/v1/subledger/aging', { as_of: asOf, buckets, items });
  }

  async reconciliation(actor: Actor, code: string, entityId: string, asOf: string) {
    const ledger = await this.ledger(code);
    const report = await this.aging(actor, ledger.code, entityId, asOf);
    const account = await controlAccount(this.db, actor.tenantId, ledger.control_role);
    const imported = IMPORTED_SOURCES.map(() => '?').join(',');
    const [[gl], [docs]] = await Promise.all([
      this.db.query(
        // The control balance, and the part of it brought in by statement uploads or file imports rather than booked here.
        `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit,
           COALESCE(SUM(CASE WHEN j.source IN (${imported}) THEN l.base_debit ELSE 0 END), 0) AS imported_debit,
           COALESCE(SUM(CASE WHEN j.source IN (${imported}) THEN l.base_credit ELSE 0 END), 0) AS imported_credit
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`,
        [...IMPORTED_SOURCES, ...IMPORTED_SOURCES, entityId, account, asOf],
      ),
      this.db.query(
        `SELECT COUNT(*) AS n FROM documents d JOIN document_types t ON t.code = d.type_code
         WHERE t.ledger_code = ? AND d.entity_id = ? AND d.status IN ('POSTED','VOID') AND d.document_date <= ?`,
        [ledger.code, entityId, asOf],
      ),
    ]);
    const [result, importedBalance] = await Promise.all([
      this.calc.call<any>('/v1/subledger/reconcile', {
        subledger_total: report.total, control_debit: gl.debit, control_credit: gl.credit, control_side: ledger.control_side,
      }),
      // Signed on the control side by the same engine rule, so it reads in the same terms as the control balance.
      this.calc.call<any>('/v1/subledger/reconcile', {
        subledger_total: '0', control_debit: gl.imported_debit, control_credit: gl.imported_credit, control_side: ledger.control_side,
      }),
    ]);
    const kinds = ({ AP: ['PAYABLES'], AR: ['RECEIVABLES'] } as Record<string, string[]>)[ledger.code];
    const documentsPosted = Number(docs?.n ?? 0);
    return {
      ...result,
      documents_posted: documentsPosted,
      // No invoice or bill has ever been recorded in the sub-ledger: there is nothing to tie the control account to, so a
      // difference is not a reconciling item. The balance then comes from journals, usually an uploaded statement.
      in_use: documentsPosted > 0,
      imported_balance: importedBalance.control_balance,
      uncovered: kinds ? await uncoveredBalances(this.db, entityId, asOf, kinds, [account]) : [],
    };
  }

  async statement(actor: Actor, partyId: string, q: { entityId: string; from: string; to: string }) {
    await loadEntity(this.db, actor, q.entityId);
    const party = await this.loadParty(actor, partyId);
    const ledger = await this.ledger(party.ledger_code);
    const onControlSide = ledger.control_side === 'DEBIT';
    // Unapplied documents are skipped: the payment that created them already carries the full amount.
    const movements = `
      SELECT d.id, d.document_date AS entry_date, d.number, t.label AS type_label, d.narration,
        CASE WHEN t.direction = 1 THEN d.base_total ELSE 0 END AS raised, CASE WHEN t.direction = 1 THEN 0 ELSE d.base_total END AS cleared
      FROM documents d JOIN document_types t ON t.code = d.type_code
      WHERE d.party_id = ? AND d.entity_id = ? AND d.status IN ('POSTED','VOID') AND d.source_payment_id IS NULL
      UNION ALL
      SELECT p.id, p.payment_date, p.number, ?, COALESCE(p.reference, ''), 0, p.control_base
      FROM payments p WHERE p.party_id = ? AND p.entity_id = ? AND p.status IN ('POSTED','VOID')`;
    const args = [partyId, q.entityId, ledger.settlement_label, partyId, q.entityId];
    const [opening] = await this.db.query(
      `SELECT COALESCE(SUM(m.raised), 0) AS raised, COALESCE(SUM(m.cleared), 0) AS cleared FROM (${movements}) m WHERE m.entry_date < ?`, [...args, q.from],
    );
    const rows = await this.db.query(
      `SELECT m.* FROM (${movements}) m WHERE m.entry_date BETWEEN ? AND ? ORDER BY m.entry_date, m.number`, [...args, q.from, q.to],
    );
    const running = await this.calc.call('/v1/ledger/running-balance', {
      opening_debit: opening.raised, opening_credit: opening.cleared, page_offset_debit: '0', page_offset_credit: '0',
      entries: rows.map((r) => ({ id: r.id, debit: r.raised, credit: r.cleared })),
    });
    const balances = new Map<string, string>(running.entries.map((e: any) => [e.id, e.balance]));
    return {
      party: { id: party.id, code: party.code, name: party.name }, on_control_side: onControlSide,
      opening_balance: running.opening_balance, rows: rows.map((r) => ({ ...r, balance: balances.get(r.id) })),
    };
  }
}
