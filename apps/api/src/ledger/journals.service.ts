import {
  ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import type { Actor } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../db/db.js';
import { possibleDuplicatesOf } from './duplicates.js';
import { audit, canAccessEntity, loadEntity } from './entities.js';

export const amount = z.string().regex(/^\d{1,15}(\.\d{1,4})?$/, 'Use a positive amount with up to 4 decimals');
export const rate = z.string().regex(/^\d{1,9}(\.\d{1,10})?$/, 'Use a positive rate with up to 10 decimals');
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const Line = z.object({
  accountId: z.string().min(1),
  description: z.string().max(255).optional().nullable(),
  currency: z.string().length(3),
  debit: amount.default('0'),
  credit: amount.default('0'),
  exchangeRate: rate.default('1'),
  dimensionIds: z.array(z.string()).max(16).default([]),
});
export const JournalBody = z.object({
  entityId: z.string().min(1),
  journalDate: isoDate,
  reference: z.string().max(64).optional().nullable(),
  narration: z.string().min(1).max(500),
  lines: z.array(Line).min(1).max(500),
});
export const PreviewBody = z.object({
  entityId: z.string().min(1),
  lines: z.array(Line.extend({
    accountId: z.string().default(''),
    debit: amount.or(z.literal('').transform(() => '0')).default('0'),
    credit: amount.or(z.literal('').transform(() => '0')).default('0'),
  })).max(500),
});
export const ReverseBody = z.object({ journalDate: isoDate, reason: z.string().min(1).max(500) });
export const RejectBody = z.object({ reason: z.string().min(1).max(500) });
export const AdjustBalanceBody = z.object({
  entityId: z.string().min(1),
  periodId: z.string().min(1),
  accountId: z.string().min(1),
  // A number, with thousands separators allowed. Anything else is a 400, not a server error.
  targetAmount: z.coerce.string()
    .transform((val) => String(val).replace(/,/g, '').trim())
    .refine((s) => s !== '' && Number.isFinite(Number(s)), { message: 'Enter the target amount as a number.' })
    .transform((s) => Number(s).toFixed(4)),
  balancingAccountId: z.string().optional().nullable(),
  mode: z.enum(['adjusting_journal', 'direct_rebalance', 'auto']).default('auto'),
  reason: z.string().max(500).optional().nullable(),
  isCumulative: z.boolean().default(false),
  scope: z.enum(['period', 'closing', 'opening']).default('period'),
});

type JournalInput = z.infer<typeof JournalBody>;

interface StoredLine {
  accountId: string; description: string | null; currency: string; debit: string; credit: string;
  exchangeRate: string; baseDebit: string; baseCredit: string; dimensionIds: string[];
}

const placeholders = (values: unknown[]) => values.map(() => '?').join(',');

/** Lets subledgers follow their journal through approval, so there is only one approval flow. */
export interface JournalHooks {
  onSubmitted?(tx: Queryable, actor: Actor, journal: any): Promise<void>;
  beforeApprove?(actor: Actor, journal: any): Promise<void>;
  onApproved?(tx: Queryable, actor: Actor, journal: any): Promise<void>;
  onPosted?(tx: Queryable, actor: Actor, journal: any): Promise<void>;
  onRejected?(tx: Queryable, actor: Actor, journal: any): Promise<void>;
  onWithdrawn?(tx: Queryable, actor: Actor, journal: any): Promise<void>;
  beforeReverse?(actor: Actor, journal: any): Promise<void>;
  onReversed?(tx: Queryable, actor: Actor, journal: any): Promise<void>;
}

/** Sources an organisation may let post without a second person. Everything else always needs one. */
const UNAPPROVED_SOURCES = new Set(['STATEMENT_IMPORT', 'ADJUSTMENT']);

@Injectable()
export class JournalsService {
  readonly hooks: JournalHooks[] = [];

  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient) {}

  private validate(minorUnits: number, lines: { accountId: string; debit: string; credit: string; exchangeRate: string }[]) {
    return this.calc.call('/v1/journal/validate', {
      functional_minor_units: minorUnits,
      lines: lines.map((l) => ({
        account_id: l.accountId, txn_debit: l.debit, txn_credit: l.credit, exchange_rate: l.exchangeRate,
      })),
    });
  }

  async preview(actor: Actor, body: z.infer<typeof PreviewBody>) {
    const entity = await loadEntity(this.db, actor, body.entityId);
    return this.validate(entity.minor_units, body.lines);
  }

  private async openPeriodFor(db: Queryable, actor: Actor, entityId: string, journalDate: string) {
    const [period] = await db.query(
      `SELECT id, name, status FROM accounting_periods
       WHERE tenant_id = ? AND entity_id = ? AND start_date <= ? AND end_date >= ?`,
      [actor.tenantId, entityId, journalDate, journalDate],
    );
    if (!period) throw new UnprocessableEntityException(`No accounting period covers ${journalDate}.`);
    if (period.status !== 'OPEN') throw new ConflictException(`Period ${period.name} is closed.`);
    return period;
  }

  private async checkDimensions(actor: Actor, input: JournalInput) {
    const ids = [...new Set(input.lines.flatMap((l) => l.dimensionIds))];
    if (!ids.length) return;
    const rows = await this.db.query(
      `SELECT id, type_code FROM dimensions WHERE tenant_id = ? AND is_active = 1 AND id IN (${placeholders(ids)})`,
      [actor.tenantId, ...ids],
    );
    if (rows.length !== ids.length) throw new UnprocessableEntityException('One or more dimensions are not available.');
    const typeOf = new Map(rows.map((r) => [r.id, r.type_code]));
    for (const line of input.lines) {
      const types = line.dimensionIds.map((id) => typeOf.get(id));
      if (new Set(types).size !== types.length) {
        throw new UnprocessableEntityException('A line can carry only one value per dimension type.');
      }
    }
  }

  private async checkLines(actor: Actor, entity: any, input: JournalInput, source = 'MANUAL') {
    const ids = [...new Set(input.lines.map((l) => l.accountId))];
    if (source === 'MANUAL') {
      // Control accounts move only through their subledger, which is what keeps the two in agreement.
      const [control] = await this.db.query(
        `SELECT 1 AS found FROM control_accounts c JOIN control_account_roles r ON r.code = c.role_code
         WHERE c.tenant_id = ? AND r.subledger_only = 1 AND c.account_id IN (${placeholders(ids)})
         UNION ALL
         SELECT 1 FROM asset_classes a WHERE a.tenant_id = ?
           AND (a.cost_account_id IN (${placeholders(ids)}) OR a.depreciation_account_id IN (${placeholders(ids)}))
         UNION ALL
         SELECT 1 FROM items i WHERE i.tenant_id = ? AND i.inventory_account_id IN (${placeholders(ids)}) LIMIT 1`,
        [actor.tenantId, ...ids, actor.tenantId, ...ids, ...ids, actor.tenantId, ...ids],
      );
      if (control) throw new UnprocessableEntityException('A control account can only be posted through its subledger.');
    }
    const accounts = await this.db.query(
      `SELECT id FROM accounts WHERE tenant_id = ? AND is_active = 1 AND id IN (${placeholders(ids)})`,
      [actor.tenantId, ...ids],
    );
    if (accounts.length !== ids.length) throw new UnprocessableEntityException('One or more accounts are not available.');

    const codes = [...new Set(input.lines.map((l) => l.currency))];
    const known = await this.db.query(`SELECT code FROM currencies WHERE code IN (${placeholders(codes)})`, codes);
    if (known.length !== codes.length) throw new UnprocessableEntityException('Unknown currency.');

    for (const line of input.lines) {
      if (line.currency === entity.functional_currency && Number(line.exchangeRate) !== 1) {
        throw new UnprocessableEntityException(`A ${entity.functional_currency} line must use an exchange rate of 1.`);
      }
    }
    await this.checkDimensions(actor, input);
    const result = await this.validate(entity.minor_units, input.lines);
    if (!result.valid) {
      throw new UnprocessableEntityException({ message: 'The journal cannot be saved.', errors: result.errors });
    }
    return result;
  }

  private toStored(input: JournalInput, computed: any): StoredLine[] {
    return input.lines.map((line, index) => ({
      accountId: line.accountId, description: line.description ?? null, currency: line.currency,
      debit: line.debit, credit: line.credit, exchangeRate: line.exchangeRate,
      baseDebit: computed.lines[index].base_debit, baseCredit: computed.lines[index].base_credit,
      dimensionIds: line.dimensionIds,
    }));
  }

  private async insertLines(db: Queryable, actor: Actor, journalId: string, lines: StoredLine[]) {
    for (const [index, line] of lines.entries()) {
      const lineId = crypto.randomUUID();
      await db.run(
        `INSERT INTO journal_lines (id, tenant_id, journal_id, line_no, account_id, description, txn_currency,
           txn_debit, txn_credit, exchange_rate, base_debit, base_credit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [lineId, actor.tenantId, journalId, index + 1, line.accountId, line.description, line.currency,
          line.debit, line.credit, line.exchangeRate, line.baseDebit, line.baseCredit],
      );
      for (const dimensionId of line.dimensionIds) {
        await db.run('INSERT INTO journal_line_dimensions (line_id, dimension_id) VALUES (?, ?)', [lineId, dimensionId]);
      }
    }
  }

  async create(actor: Actor, input: JournalInput, source = 'MANUAL') {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const period = await this.openPeriodFor(this.db, actor, input.entityId, input.journalDate);
    const computed = await this.checkLines(actor, entity, input, source);
    const id = crypto.randomUUID();
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO journals (id, tenant_id, entity_id, period_id, journal_date, reference, narration, source, status,
           created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, period.id, input.journalDate, input.reference ?? null, input.narration,
          source, actor.id, now, now],
      );
      await this.insertLines(tx, actor, id, this.toStored(input, computed));
      await audit(tx, actor, 'journal.created', 'journal', id, { total: computed.total_debit });
    });
    return this.get(actor, id);
  }

  async update(actor: Actor, id: string, input: JournalInput) {
    const current = await this.load(actor, id);
    if (!['DRAFT', 'REJECTED'].includes(current.status)) throw new ConflictException(`A ${current.status} journal cannot be edited.`);
    const canEdit = current.created_by === actor.id || actor.roles?.includes('ADMIN') || actor.roles?.includes('CFO') || actor.permissions?.includes('journal.create');
    if (!canEdit) throw new ForbiddenException('Only the preparer or an administrator can edit a draft.');
    if (current.source !== 'MANUAL') throw new ConflictException('Change this through its invoice, payment or statement line.');
    if (input.entityId !== current.entity_id) throw new UnprocessableEntityException('The entity of a journal cannot change.');
    const entity = await loadEntity(this.db, actor, input.entityId);
    const period = await this.openPeriodFor(this.db, actor, input.entityId, input.journalDate);
    const computed = await this.checkLines(actor, entity, input);
    await this.db.tx(async (tx) => {
      await this.transition(
        tx, actor, id, current.status, 'DRAFT',
        'period_id = ?, journal_date = ?, reference = ?, narration = ?, rejected_by = NULL, rejection_reason = NULL',
        [period.id, input.journalDate, input.reference ?? null, input.narration],
      );
      await tx.run(
        `DELETE d FROM journal_line_dimensions d JOIN journal_lines l ON l.id = d.line_id WHERE l.journal_id = ?`, [id],
      );
      await tx.run('DELETE FROM journal_lines WHERE journal_id = ?', [id]);
      await this.insertLines(tx, actor, id, this.toStored(input, computed));
      await audit(tx, actor, 'journal.updated', 'journal', id, { total: computed.total_debit });
    });
    return this.get(actor, id);
  }

  private async load(actor: Actor, id: string) {
    const [journal] = await this.db.query('SELECT * FROM journals WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!journal || !canAccessEntity(actor, journal.entity_id)) throw new NotFoundException('Journal not found.');
    return journal;
  }

  private async loadLines(id: string): Promise<any[]> {
    const lines = await this.db.query(
      `SELECT l.*, a.code AS account_code, a.name AS account_name
       FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY l.line_no`,
      [id],
    );
    const tags = await this.db.query(
      `SELECT ld.line_id, d.id, d.type_code, d.code, d.name, t.label AS type_label
       FROM journal_line_dimensions ld
       JOIN journal_lines l ON l.id = ld.line_id
       JOIN dimensions d ON d.id = ld.dimension_id
       JOIN dimension_types t ON t.code = d.type_code
       WHERE l.journal_id = ? ORDER BY t.sort_order`,
      [id],
    );
    return lines.map((line) => ({ ...line, dimensions: tags.filter((t) => t.line_id === line.id) }));
  }

  async get(actor: Actor, id: string): Promise<any> {
    const journal = await this.load(actor, id);
    const lines = await this.loadLines(id);
    const history = await this.db.query(
      `SELECT action, actor_name, detail, created_at FROM audit_log
       WHERE tenant_id = ? AND subject_type = 'journal' AND subject_id = ? ORDER BY seq`,
      [actor.tenantId, id],
    );
    const people = [journal.created_by, journal.approved_by, journal.posted_by].filter(Boolean);
    const names = await this.db.query(`SELECT id, name FROM users WHERE id IN (${placeholders(people)})`, people);
    const nameOf = (userId: string | null) => names.find((u) => u.id === userId)?.name ?? null;
    return {
      ...journal,
      prepared_by_name: nameOf(journal.created_by),
      approved_by_name: nameOf(journal.approved_by),
      posted_by_name: nameOf(journal.posted_by),
      lines,
      history,
      // Same company, date and lines as this one: shown for a person to judge, never blocked automatically.
      possible_duplicates: await possibleDuplicatesOf(this.db, actor.tenantId, id),
    };
  }

  async list(actor: Actor, q: { entityId: string; status?: string; limit: number; offset: number }) {
    await loadEntity(this.db, actor, q.entityId);
    const filter = q.status ? 'AND j.status = ?' : '';
    const args = [actor.tenantId, q.entityId, ...(q.status ? [q.status] : [])];
    const rows = await this.db.query(
      `SELECT j.id, j.number, j.journal_date, j.reference, j.narration, j.status, j.created_by,
         u.name AS prepared_by, SUM(l.base_debit) AS total
       FROM journals j JOIN users u ON u.id = j.created_by
       LEFT JOIN journal_lines l ON l.journal_id = j.id
       WHERE j.tenant_id = ? AND j.entity_id = ? ${filter}
       GROUP BY j.id, j.number, j.journal_date, j.reference, j.narration, j.status, j.created_by, u.name, j.created_at
       ORDER BY j.journal_date DESC, j.created_at DESC LIMIT ? OFFSET ?`,
      [...args, q.limit, q.offset],
    );
    const [count] = await this.db.query(
      `SELECT COUNT(*) AS total FROM journals j WHERE j.tenant_id = ? AND j.entity_id = ? ${filter}`, args,
    );
    return { rows, total: Number(count.total) };
  }

  /** Compare-and-set on status, so two concurrent actions cannot both win. */
  private async transition(tx: Queryable, actor: Actor, id: string, from: string, to: string, set: string, args: unknown[]) {
    const changed = await tx.run(
      `UPDATE journals SET status = ?, ${set}, updated_at = ? WHERE id = ? AND tenant_id = ? AND status = ?`,
      [to, ...args, timestamp(), id, actor.tenantId, from],
    );
    if (!changed) throw new ConflictException('The journal changed. Reload and try again.');
  }

  private requireStatus(journal: any, status: string) {
    if (journal.status !== status) throw new ConflictException(`This journal is ${journal.status}, not ${status}.`);
  }

  async submit(actor: Actor, id: string) {
    const journal = await this.load(actor, id);
    this.requireStatus(journal, 'DRAFT');
    await this.db.tx(async (tx) => {
      await this.transition(tx, actor, id, 'DRAFT', 'PENDING_APPROVAL', 'submitted_by = ?', [actor.id]);
      await audit(tx, actor, 'journal.submitted', 'journal', id);
      for (const hook of this.hooks) await hook.onSubmitted?.(tx, actor, journal);
    });
    return this.get(actor, id);
  }

  async approve(actor: Actor, id: string) {
    const journal = await this.load(actor, id);
    this.requireStatus(journal, 'PENDING_APPROVAL');
    const isSelf = actor.id === journal.created_by || actor.id === journal.submitted_by;
    if (isSelf) throw new ForbiddenException('Maker-checker: the preparer cannot approve their own journal.');
    for (const hook of this.hooks) await hook.beforeApprove?.(actor, journal);
    await this.db.tx(async (tx) => {
      await this.transition(tx, actor, id, 'PENDING_APPROVAL', 'APPROVED', 'approved_by = ?', [actor.id]);
      await audit(tx, actor, 'journal.approved', 'journal', id);
      for (const hook of this.hooks) await hook.onApproved?.(tx, actor, journal);
    });
    return this.get(actor, id);
  }

  /**
   * The preparer takes back a journal awaiting approval, to correct it: it returns to draft and its approval workflow
   * closes as withdrawn. Nobody else can withdraw it; once approved it can only be rejected or reversed.
   */
  async withdraw(actor: Actor, id: string) {
    const journal = await this.load(actor, id);
    this.requireStatus(journal, 'PENDING_APPROVAL');
    if (actor.id !== journal.created_by && actor.id !== journal.submitted_by) throw new ForbiddenException('Only the person who prepared or submitted this journal can withdraw it.');
    await this.db.tx(async (tx) => {
      await this.transition(tx, actor, id, 'PENDING_APPROVAL', 'DRAFT', 'submitted_by = NULL', []);
      await audit(tx, actor, 'journal.withdrawn', 'journal', id);
      for (const hook of this.hooks) await hook.onWithdrawn?.(tx, actor, journal);
    });
    return this.get(actor, id);
  }

  async reject(actor: Actor, id: string, reason: string) {
    const journal = await this.load(actor, id);
    this.requireStatus(journal, 'PENDING_APPROVAL');
    const isSelf = actor.id === journal.created_by;
    if (isSelf) throw new ForbiddenException('The preparer cannot reject their own journal.');
    // A hook may discard a rejected system journal, so the response is read before it can disappear.
    const before = await this.get(actor, id);
    await this.db.tx(async (tx) => {
      await this.transition(tx, actor, id, 'PENDING_APPROVAL', 'REJECTED', 'rejected_by = ?, rejection_reason = ?', [actor.id, reason]);
      await audit(tx, actor, 'journal.rejected', 'journal', id, { reason });
      for (const hook of this.hooks) await hook.onRejected?.(tx, actor, journal);
    });
    return { ...before, status: 'REJECTED', rejected_by: actor.id, rejection_reason: reason };
  }

  /** A preparer or administrator may delete their own manual draft. Anything submitted or posted stays, and is reversed instead. */
  async remove(actor: Actor, id: string) {
    const journal = await this.load(actor, id);
    if (!['DRAFT', 'REJECTED'].includes(journal.status)) throw new ConflictException(`A ${journal.status.toLowerCase().replace('_', ' ')} journal cannot be deleted. Reverse it instead.`);
    if (journal.source !== 'MANUAL') throw new ConflictException('Delete this through its invoice, payment or upload.');
    const canDelete = journal.created_by === actor.id || actor.roles?.includes('ADMIN') || actor.roles?.includes('CFO');
    if (!canDelete) throw new ForbiddenException('Only the preparer or an administrator can delete a draft.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE d FROM journal_line_dimensions d JOIN journal_lines l ON l.id = d.line_id WHERE l.journal_id = ?', [id]);
      await tx.run('DELETE FROM journal_lines WHERE journal_id = ?', [id]);
      await tx.run(`DELETE FROM journals WHERE id = ? AND status IN ('DRAFT','REJECTED')`, [id]);
      await audit(tx, actor, 'journal.deleted', 'journal', id, { narration: journal.narration });
    });
    return { ok: true };
  }

  /** Removes a rejected system journal once its source has been corrected, so it cannot block period close. */
  async discard(tx: Queryable, actor: Actor, id: string) {
    await tx.run('DELETE d FROM journal_line_dimensions d JOIN journal_lines l ON l.id = d.line_id WHERE l.journal_id = ?', [id]);
    await tx.run('DELETE FROM journal_lines WHERE journal_id = ?', [id]);
    await tx.run(`DELETE FROM journals WHERE id = ? AND tenant_id = ? AND source <> 'MANUAL' AND status IN ('DRAFT','REJECTED')`, [id, actor.tenantId]);
    await audit(tx, actor, 'journal.discarded', 'journal', id);
  }

  /** The row lock serialises numbering per entity until the transaction commits, so numbers stay gapless. */
  private async nextNumber(tx: Queryable, entityId: string) {
    const [row] = await tx.query('SELECT next_journal_number FROM legal_entities WHERE id = ? FOR UPDATE', [entityId]);
    const value = Number(row.next_journal_number);
    await tx.run('UPDATE legal_entities SET next_journal_number = ? WHERE id = ?', [value + 1, entityId]);
    return `JE-${String(value).padStart(6, '0')}`;
  }

  async post(actor: Actor, id: string) {
    const journal = await this.load(actor, id);
    this.requireStatus(journal, 'APPROVED');
    const entity = await loadEntity(this.db, actor, journal.entity_id);
    const [period] = await this.db.query('SELECT name, status FROM accounting_periods WHERE id = ?', [journal.period_id]);
    if (period.status !== 'OPEN') throw new ConflictException(`Period ${period.name} is closed.`);

    const lines = await this.loadLines(id);
    const check = await this.validate(entity.minor_units, lines.map((l) => ({
      accountId: l.account_id, debit: String(l.txn_debit), credit: String(l.txn_credit), exchangeRate: String(l.exchange_rate),
    })));
    if (!check.valid) throw new UnprocessableEntityException({ message: 'The journal cannot be posted.', errors: check.errors });

    await this.db.tx(async (tx) => {
      const number = await this.nextNumber(tx, journal.entity_id);
      await this.transition(tx, actor, id, 'APPROVED', 'POSTED', 'number = ?, posted_by = ?, posted_at = ?', [number, actor.id, timestamp()]);
      await audit(tx, actor, 'journal.posted', 'journal', id, { number, total: check.total_debit });
      for (const hook of this.hooks) await hook.onPosted?.(tx, actor, journal);
    });
    return this.get(actor, id);
  }

  /**
   * Posts a draft without a second person, for the few sources an organisation may exempt from maker-checker (uploaded
   * statements, which restate the client's own figures). The same balance and period checks apply, here and in the
   * database, and the audit trail says it was posted without approval and why.
   */
  async postWithoutApproval(actor: Actor, id: string, reason: string) {
    const journal = await this.load(actor, id);
    this.requireStatus(journal, 'DRAFT');
    if (!UNAPPROVED_SOURCES.has(journal.source)) throw new ForbiddenException('This journal needs a second person to approve it.');
    const entity = await loadEntity(this.db, actor, journal.entity_id);
    const [period] = await this.db.query('SELECT name, status FROM accounting_periods WHERE id = ?', [journal.period_id]);
    if (period.status !== 'OPEN') throw new ConflictException(`Period ${period.name} is closed.`);
    const lines = await this.loadLines(id);
    const check = await this.validate(entity.minor_units, lines.map((l) => ({
      accountId: l.account_id, debit: String(l.txn_debit), credit: String(l.txn_credit), exchangeRate: String(l.exchange_rate),
    })));
    if (!check.valid) throw new UnprocessableEntityException({ message: 'The journal cannot be posted.', errors: check.errors });
    await this.db.tx(async (tx) => {
      const number = await this.nextNumber(tx, journal.entity_id);
      await this.transition(tx, actor, id, 'DRAFT', 'POSTED', 'number = ?, submitted_by = ?, posted_by = ?, posted_at = ?', [number, actor.id, actor.id, timestamp()]);
      await audit(tx, actor, 'journal.posted_without_approval', 'journal', id, { number, total: check.total_debit, reason });
      for (const hook of this.hooks) await hook.onPosted?.(tx, actor, journal);
    });
    return this.get(actor, id);
  }

  async reverse(actor: Actor, id: string, input: z.infer<typeof ReverseBody>) {
    const journal = await this.load(actor, id);
    this.requireStatus(journal, 'POSTED');
    const isPreparer = actor.id === journal.created_by;
    const isSupervisory = actor.roles?.includes('ADMIN') || actor.roles?.includes('CFO') || actor.permissions?.includes('journal.reverse');
    if (isPreparer && !isSupervisory) throw new ForbiddenException('The preparer cannot reverse their own journal.');
    if (journal.reversal_of_id) throw new ConflictException('A reversal cannot itself be reversed.');
    if (input.journalDate < journal.journal_date) {
      throw new UnprocessableEntityException('A reversal cannot be dated before the original journal.');
    }
    for (const hook of this.hooks) await hook.beforeReverse?.(actor, journal);
    const period = await this.openPeriodFor(this.db, actor, journal.entity_id, input.journalDate);
    const swapped: StoredLine[] = (await this.loadLines(id)).map((l) => ({
      accountId: l.account_id, description: l.description, currency: l.txn_currency, exchangeRate: l.exchange_rate,
      debit: l.txn_credit, credit: l.txn_debit, baseDebit: l.base_credit, baseCredit: l.base_debit,
      dimensionIds: l.dimensions.map((d: any) => d.id),
    }));
    const reversalId = crypto.randomUUID();
    const now = timestamp();

    await this.db.tx(async (tx) => {
      // Inserted APPROVED so that moving to POSTED passes the same database guards as any other journal.
      await tx.run(
        `INSERT INTO journals (id, tenant_id, entity_id, period_id, journal_date, reference, narration, source, status,
           created_by, reversal_of_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'REVERSAL', 'APPROVED', ?, ?, ?, ?)`,
        [reversalId, actor.tenantId, journal.entity_id, period.id, input.journalDate, journal.number,
          `Reversal of ${journal.number}: ${input.reason}`.slice(0, 500), actor.id, id, now, now],
      );
      await this.insertLines(tx, actor, reversalId, swapped);
      const number = await this.nextNumber(tx, journal.entity_id);
      await this.transition(tx, actor, reversalId, 'APPROVED', 'POSTED', 'number = ?, posted_by = ?, posted_at = ?', [number, actor.id, now]);
      await this.transition(tx, actor, id, 'POSTED', 'REVERSED', 'reversed_by_id = ?', [reversalId]);
      await audit(tx, actor, 'journal.reversed', 'journal', id, { reversal: number, reason: input.reason });
      for (const hook of this.hooks) await hook.onReversed?.(tx, actor, journal);
      await audit(tx, actor, 'journal.posted', 'journal', reversalId, { number, reversalOf: journal.number });
    });
    return this.get(actor, reversalId);
  }

  async adjustBalance(actor: Actor, input: z.infer<typeof AdjustBalanceBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);

    const [period] = await this.db.query(
      `SELECT id, name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, status FROM accounting_periods
       WHERE tenant_id = ? AND entity_id = ? AND id = ?`,
      [actor.tenantId, input.entityId, input.periodId],
    );
    if (!period) throw new NotFoundException('Period not found.');
    if (period.status !== 'OPEN') throw new ConflictException(`Period ${period.name} is closed.`);

    const [account] = await this.db.query(
      `SELECT a.id, a.code, a.name, a.subtype, s.statement, s.section, s.normal_side, s.account_type
       FROM accounts a
       JOIN account_subtypes s ON s.code = a.subtype
       WHERE a.id = ? AND a.tenant_id = ?`,
      [input.accountId, actor.tenantId],
    );
    if (!account) throw new NotFoundException('Account not found.');

    const isCumulative = input.isCumulative || input.scope === 'closing' || account.statement === 'BS';
    const startDate = String(period.start_date);
    const endDate = String(period.end_date);

    let curDebit = 0;
    let curCredit = 0;
    if (isCumulative) {
      const [row] = await this.db.query(
        `SELECT SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit
         FROM journal_lines l
         JOIN journals j ON j.id = l.journal_id
         WHERE j.tenant_id = ? AND j.entity_id = ? AND l.account_id = ?
           AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`,
        [actor.tenantId, input.entityId, input.accountId, endDate],
      );
      curDebit = Number(row?.debit ?? 0);
      curCredit = Number(row?.credit ?? 0);
    } else {
      const [row] = await this.db.query(
        `SELECT SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit
         FROM journal_lines l
         JOIN journals j ON j.id = l.journal_id
         WHERE j.tenant_id = ? AND j.entity_id = ? AND l.account_id = ?
           AND j.status IN ('POSTED','REVERSED') AND j.journal_date BETWEEN ? AND ?`,
        [actor.tenantId, input.entityId, input.accountId, startDate, endDate],
      );
      curDebit = Number(row?.debit ?? 0);
      curCredit = Number(row?.credit ?? 0);
    }

    const curAmount = account.normal_side === 'CREDIT' ? (curCredit - curDebit) : (curDebit - curCredit);
    const target = Number(input.targetAmount);
    const delta = target - curAmount;

    let balAccountId = input.balancingAccountId;
    if (balAccountId) {
      const [balAcc] = await this.db.query(
        'SELECT id, code, name FROM accounts WHERE id = ? AND tenant_id = ?',
        [balAccountId, actor.tenantId],
      );
      if (!balAcc) throw new NotFoundException('Balancing account not found.');
    } else {
      if (account.subtype === 'REVENUE' || account.section === 'REVENUE') {
        const [match] = await this.db.query(
          `SELECT id FROM accounts WHERE tenant_id = ? AND (code = '1100' OR subtype = 'RECEIVABLES' OR code = '1001' OR code = '3100')
           ORDER BY CASE WHEN code = '1100' THEN 1 WHEN code = '1001' THEN 2 WHEN code = '3100' THEN 3 ELSE 4 END ASC, code ASC LIMIT 1`,
          [actor.tenantId],
        );
        balAccountId = match?.id;
      } else if (account.section === 'OPEX' || account.section === 'COGS') {
        const [match] = await this.db.query(
          `SELECT id FROM accounts WHERE tenant_id = ? AND (code = '2000' OR subtype = 'PAYABLES' OR code = '1001' OR code = '3100')
           ORDER BY CASE WHEN code = '2000' THEN 1 WHEN code = '1001' THEN 2 WHEN code = '3100' THEN 3 ELSE 4 END ASC, code ASC LIMIT 1`,
          [actor.tenantId],
        );
        balAccountId = match?.id;
      } else {
        const [match] = await this.db.query(
          `SELECT id FROM accounts WHERE tenant_id = ? AND (code = '3100' OR subtype = 'EQUITY' OR code = '1001')
           ORDER BY CASE WHEN code = '3100' THEN 1 WHEN code = '1001' THEN 2 ELSE 3 END ASC, code ASC LIMIT 1`,
          [actor.tenantId],
        );
        balAccountId = match?.id;
      }
      if (!balAccountId) {
        const [fallback] = await this.db.query(
          'SELECT id FROM accounts WHERE tenant_id = ? AND id <> ? LIMIT 1',
          [actor.tenantId, account.id],
        );
        balAccountId = fallback?.id;
      }
    }

    if (Math.abs(delta) < 0.0001) {
      return {
        ok: true,
        adjusted: false,
        message: 'Account balance is already at target amount.',
        currentBalance: curAmount,
        targetAmount: target,
        delta: 0,
      };
    }

    if (input.mode === 'direct_rebalance') {
      const [importLine] = await this.db.query(
        `SELECT l.id, l.journal_id, l.base_debit, l.base_credit, j.source, j.number
         FROM journal_lines l
         JOIN journals j ON j.id = l.journal_id
         WHERE j.tenant_id = ? AND j.entity_id = ? AND j.period_id = ?
           AND l.account_id = ? AND j.status IN ('POSTED', 'APPROVED', 'DRAFT')
         ORDER BY j.journal_date DESC LIMIT 1`,
        [actor.tenantId, input.entityId, input.periodId, input.accountId],
      );

      if (importLine) {
        const oldLineDebit = Number(importLine.base_debit);
        const oldLineCredit = Number(importLine.base_credit);
        let newLineDebit = oldLineDebit;
        let newLineCredit = oldLineCredit;

        if (account.normal_side === 'CREDIT') {
          const newNet = oldLineCredit - oldLineDebit + delta;
          if (newNet >= 0) {
            newLineCredit = newNet;
            newLineDebit = 0;
          } else {
            newLineCredit = 0;
            newLineDebit = Math.abs(newNet);
          }
        } else {
          const newNet = oldLineDebit - oldLineCredit + delta;
          if (newNet >= 0) {
            newLineDebit = newNet;
            newLineCredit = 0;
          } else {
            newLineDebit = 0;
            newLineCredit = Math.abs(newNet);
          }
        }

        const debitDiff = newLineDebit - oldLineDebit;
        const creditDiff = newLineCredit - oldLineCredit;
        const netJournalDebitDelta = debitDiff - creditDiff;

        await this.db.tx(async (tx) => {
          await tx.run(
            'UPDATE journal_lines SET base_debit = ?, base_credit = ?, txn_debit = ?, txn_credit = ? WHERE id = ?',
            [newLineDebit.toFixed(4), newLineCredit.toFixed(4), newLineDebit.toFixed(4), newLineCredit.toFixed(4), importLine.id],
          );

          const [existBal] = await tx.query(
            'SELECT id, base_debit, base_credit FROM journal_lines WHERE journal_id = ? AND account_id = ? LIMIT 1',
            [importLine.journal_id, balAccountId],
          );

          if (existBal) {
            let bDeb = Number(existBal.base_debit);
            let bCred = Number(existBal.base_credit);
            if (netJournalDebitDelta > 0) {
              bCred += netJournalDebitDelta;
            } else {
              bDeb += Math.abs(netJournalDebitDelta);
            }
            await tx.run(
              'UPDATE journal_lines SET base_debit = ?, base_credit = ?, txn_debit = ?, txn_credit = ? WHERE id = ?',
              [bDeb.toFixed(4), bCred.toFixed(4), bDeb.toFixed(4), bCred.toFixed(4), existBal.id],
            );
          } else {
            const lineNoRow = await tx.query('SELECT COALESCE(MAX(line_no), 0) + 1 AS next_no FROM journal_lines WHERE journal_id = ?', [importLine.journal_id]);
            const nextNo = Number(lineNoRow[0]?.next_no ?? 2);
            const bDeb = netJournalDebitDelta < 0 ? Math.abs(netJournalDebitDelta).toFixed(4) : '0.0000';
            const bCred = netJournalDebitDelta > 0 ? netJournalDebitDelta.toFixed(4) : '0.0000';
            await tx.run(
              `INSERT INTO journal_lines (id, tenant_id, journal_id, line_no, account_id, description, txn_currency, txn_debit, txn_credit, exchange_rate, base_debit, base_credit)
               VALUES (?, ?, ?, ?, ?, 'Balancing rebalance line', ?, ?, ?, '1', ?, ?)`,
              [crypto.randomUUID(), actor.tenantId, importLine.journal_id, nextNo, balAccountId, entity.functional_currency, bDeb, bCred, bDeb, bCred],
            );
          }

          await audit(tx, actor, 'journal.updated', 'journal', importLine.journal_id, {
            type: 'DIRECT_REBALANCE',
            account: `${account.code} ${account.name}`,
            oldAmount: curAmount,
            targetAmount: target,
            delta,
          });
        });

        return {
          ok: true,
          adjusted: true,
          mode: 'direct_rebalance',
          journalId: importLine.journal_id,
          journalNumber: importLine.number,
          account: `${account.code} - ${account.name}`,
          previousBalance: curAmount,
          newBalance: target,
          delta,
        };
      }
    }

    const absDelta = Math.abs(delta).toFixed(4);
    let targetDebit = '0.0000';
    let targetCredit = '0.0000';
    let balDebit = '0.0000';
    let balCredit = '0.0000';

    if (account.normal_side === 'CREDIT') {
      if (delta > 0) {
        targetCredit = absDelta;
        balDebit = absDelta;
      } else {
        targetDebit = absDelta;
        balCredit = absDelta;
      }
    } else {
      if (delta > 0) {
        targetDebit = absDelta;
        balCredit = absDelta;
      } else {
        targetCredit = absDelta;
        balDebit = absDelta;
      }
    }

    const journalId = crypto.randomUUID();
    const journalDate = endDate;
    const narration = input.reason?.trim() ||
      `Adjustment: ${account.code} ${account.name} updated to ${target.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    await this.db.tx(async (tx) => {
      const now = timestamp();
      await tx.run(
        `INSERT INTO journals (id, tenant_id, entity_id, period_id, journal_date, reference, narration, status, source, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'ADJUST', ?, 'DRAFT', 'ADJUSTMENT', ?, ?, ?)`,
        [journalId, actor.tenantId, input.entityId, input.periodId, journalDate, narration, actor.id, now, now],
      );

      const line1Id = crypto.randomUUID();
      const line2Id = crypto.randomUUID();
      await tx.run(
        `INSERT INTO journal_lines (id, tenant_id, journal_id, line_no, account_id, description, txn_currency, txn_debit, txn_credit, exchange_rate, base_debit, base_credit)
         VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, '1', ?, ?),
                (?, ?, ?, 2, ?, ?, ?, ?, ?, '1', ?, ?)`,
        [
          line1Id, actor.tenantId, journalId, account.id, narration, entity.functional_currency, targetDebit, targetCredit, targetDebit, targetCredit,
          line2Id, actor.tenantId, journalId, balAccountId, `Offset: ${narration}`, entity.functional_currency, balDebit, balCredit, balDebit, balCredit,
        ],
      );

      // An adjustment is a journal like any other: submitted here, approved and posted by a second person, so the
      // ledger changes only once someone other than the requester has agreed.
      await this.transition(tx, actor, journalId, 'DRAFT', 'PENDING_APPROVAL', 'submitted_by = ?', [actor.id]);

      await audit(tx, actor, 'journal.submitted', 'journal', journalId, {
        type: 'INLINE_ADJUSTMENT',
        account: `${account.code} ${account.name}`,
        targetAmount: target,
        delta,
        balancingAccountId: balAccountId,
      });
    });

    return {
      ok: true,
      adjusted: false,
      mode: 'adjusting_journal',
      status: 'PENDING_APPROVAL',
      journalId,
      account: `${account.code} - ${account.name}`,
      previousBalance: curAmount,
      proposedBalance: target,
      delta,
      message: 'The adjustment is submitted for approval. Balances change once a second person approves and posts it.',
    };
  }
}
