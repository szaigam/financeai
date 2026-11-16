import { Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, loadEntity } from '../../ledger/entities.js';
import { JournalBody, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';
import { assertWithinLimit } from './billing-rules.js';
import { parseCsv } from './files.js';

const MAX_BYTES = 5_000_000;
const MAX_JOURNAL_LINES = 500;
const AMOUNT = /^\d{1,15}(\.\d{1,4})?$/;
const SOURCE = 'IMPORT';

const ImportBody = z.object({ kind: z.string().min(1), fileName: z.string().min(1).max(190), csv: z.string().min(1).max(MAX_BYTES), entityId: z.string().optional().nullable() });

export type Row = Record<string, string>;
const OPTIONAL_COLUMNS = ['email', 'tax_id', 'payment_terms_days', 'description'];

const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/** A row of import_kinds (migration 087 adds what used to be decided by the kind's code). */
interface ImportKind {
  code: string; label: string; columns_spec: string; needs_entity: number; posts_journal: number;
  ledger_code: string | null; journal_group_column: string | null; single_journal_reference: string | null; required_values: string | null;
}

/** The journal a row belongs to: its value in the kind's grouping column, or one journal for the whole file. */
const journalKey = (kind: ImportKind, r: Row) => (kind.journal_group_column ? r[kind.journal_group_column] : (kind.single_journal_reference ?? kind.label));

@Injectable()
export class ImportsService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  kinds() { return this.db.query('SELECT * FROM import_kinds ORDER BY sort_order'); }

  private async kindRow(code: string) {
    const [kind] = await this.db.query('SELECT * FROM import_kinds WHERE code = ?', [code]);
    if (!kind) throw new UnprocessableEntityException('Unknown import type.');
    return kind as ImportKind;
  }

  /** Master data: parties when the kind names a ledger (AR, AP), otherwise accounts. */
  private async validateMaster(actor: Actor, kind: ImportKind, rows: Row[]): Promise<string[][]> {
    const subtypes = new Set((await this.db.query('SELECT code FROM account_subtypes')).map((r) => r.code));
    const currencies = new Set((await this.db.query('SELECT code FROM currencies')).map((r) => r.code));
    const existing = new Set((!kind.ledger_code
      ? await this.db.query('SELECT code FROM accounts WHERE tenant_id = ?', [actor.tenantId])
      : await this.db.query('SELECT code FROM parties WHERE tenant_id = ? AND ledger_code = ?', [actor.tenantId, kind.ledger_code])).map((r) => r.code));
    const seen = new Set<string>();
    return rows.map((r) => {
      const errors: string[] = [];
      if (!r.code || r.code.length > 32) errors.push('code is required, up to 32 characters');
      if (!r.name || r.name.length > 160) errors.push('name is required, up to 160 characters');
      if (existing.has(r.code)) errors.push(`${r.code} already exists`);
      if (seen.has(r.code)) errors.push(`${r.code} appears twice in this file`);
      seen.add(r.code);
      if (!kind.ledger_code) {
        if (!subtypes.has(r.subtype)) errors.push(`unknown subtype ${r.subtype}`);
      } else {
        if (!currencies.has(r.currency)) errors.push(`unknown currency ${r.currency}`);
        if (r.email && !/^[^@\s]+@[^@\s]+$/.test(r.email)) errors.push('email is not valid');
        if (r.payment_terms_days && !/^\d{1,4}$/.test(r.payment_terms_days)) errors.push('payment_terms_days must be a whole number');
      }
      return errors;
    });
  }

  /** Control accounts stay closed here too: a direct balance would break the tie between subledger and ledger. */
  private async closedAccounts(actor: Actor) {
    const rows = await this.db.query(
      `SELECT c.account_id FROM control_accounts c JOIN control_account_roles r ON r.code = c.role_code WHERE c.tenant_id = ? AND r.subledger_only = 1
       UNION SELECT cost_account_id FROM asset_classes WHERE tenant_id = ? UNION SELECT depreciation_account_id FROM asset_classes WHERE tenant_id = ?
       UNION SELECT inventory_account_id FROM items WHERE tenant_id = ?`,
      [actor.tenantId, actor.tenantId, actor.tenantId, actor.tenantId],
    );
    return new Set(rows.map((r) => r.account_id));
  }

  private async validateJournal(actor: Actor, kind: ImportKind, entityId: string, rows: Row[]): Promise<string[][]> {
    const accounts = new Map((await this.db.query('SELECT id, code, is_active FROM accounts WHERE tenant_id = ?', [actor.tenantId])).map((a) => [a.code, a]));
    const closed = await this.closedAccounts(actor);
    const periods = await this.db.query(`SELECT start_date, end_date FROM accounting_periods WHERE entity_id = ? AND status = 'OPEN'`, [entityId]);
    const keyOf = (r: Row) => journalKey(kind, r);
    const required = (kind.required_values ?? '').split(',').map((c) => c.trim()).filter(Boolean);
    const firstOf = new Map<string, number>();
    const errors = rows.map((r, index) => {
      const problems: string[] = [];
      for (const column of required) if (!r[column]) problems.push(`${column} is required`);
      if (!validDate(r.date)) problems.push('date must be YYYY-MM-DD');
      else if (!periods.some((p) => p.start_date <= r.date && r.date <= p.end_date)) problems.push(`no open period covers ${r.date}`);
      const account = accounts.get(r.account_code);
      if (!account || !account.is_active) problems.push(`unknown account ${r.account_code}`);
      else if (closed.has(account.id)) problems.push(`${r.account_code} is a control account and only moves through its subledger`);
      const debit = r.debit || '0';
      const credit = r.credit || '0';
      if (!AMOUNT.test(debit) || !AMOUNT.test(credit)) problems.push('debit and credit must be positive amounts with up to 4 decimals');
      else if (!(/[1-9]/.test(debit) !== /[1-9]/.test(credit))) problems.push('enter either a debit or a credit');
      const key = keyOf(r);
      const first = firstOf.get(key);
      if (first === undefined) firstOf.set(key, index);
      else if (rows[first].date !== r.date || (rows[first].narration ?? '') !== (r.narration ?? '')) problems.push(`date and narration must match the first line of ${key}`);
      return problems;
    });
    const groups = new Map<string, { key: string; debits: string[]; credits: string[]; count: number }>();
    rows.forEach((r, i) => {
      if (errors[i].some((e) => e.startsWith('debit and credit'))) return;
      const group = groups.get(keyOf(r)) ?? { key: keyOf(r), debits: [], credits: [], count: 0 };
      group.debits.push(r.debit || '0');
      group.credits.push(r.credit || '0');
      group.count++;
      groups.set(keyOf(r), group);
    });
    const list = [...groups.values()];
    if (list.length) {
      const result = await this.calc.call('/v1/platform/balance-check', { groups: list.map(({ key, debits, credits }) => ({ key, debits, credits })) });
      for (const g of result.groups) {
        const index = firstOf.get(g.key) as number;
        if (!g.balanced) errors[index].push(`${kind.journal_group_column ? g.key : 'the file'} does not balance: debits ${g.debit}, credits ${g.credit}, difference ${g.difference}`);
        if ((groups.get(g.key)?.count ?? 0) > MAX_JOURNAL_LINES) errors[index].push(`a journal can have at most ${MAX_JOURNAL_LINES} lines`);
      }
    }
    return errors;
  }

  private async validate(actor: Actor, code: string, entityId: string | null, rows: Row[]) {
    const kind = await this.kindRow(code);
    if (!kind.posts_journal) return this.validateMaster(actor, kind, rows);
    if (!entityId) throw new UnprocessableEntityException('Choose an entity for this import.');
    return this.validateJournal(actor, kind, entityId, rows);
  }

  async create(actor: Actor, input: z.infer<typeof ImportBody>) {
    const [kind] = await this.db.query('SELECT columns_spec FROM import_kinds WHERE code = ?', [input.kind]);
    if (!kind) throw new UnprocessableEntityException('Unknown import type.');
    const table = parseCsv(input.csv);
    if (!table.length) throw new UnprocessableEntityException('The file is empty.');
    const header = table[0].map((h) => h.trim().toLowerCase());
    const absent = (kind.columns_spec as string).split(',').filter((c) => !header.includes(c) && !OPTIONAL_COLUMNS.includes(c));
    if (absent.length) throw new UnprocessableEntityException(`Missing columns: ${absent.join(', ')}.`);
    const rows = table.slice(1).map((cells) => Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()])) as Row);
    return this.createFromRows(actor, input.kind, input.entityId ?? null, input.fileName, rows);
  }

  /** Validates rows already read, from a file or an outside system, and stores them as a batch to commit. */
  async createFromRows(actor: Actor, kindCode: string, entityIdInput: string | null, fileName: string, rows: Row[]) {
    const [kind] = await this.db.query('SELECT * FROM import_kinds WHERE code = ?', [kindCode]);
    if (!kind) throw new UnprocessableEntityException('Unknown import type.');
    if (kind.needs_entity) {
      if (!entityIdInput) throw new UnprocessableEntityException('Choose an entity for this import.');
      await loadEntity(this.db, actor, entityIdInput);
    }
    if (!rows.length) throw new UnprocessableEntityException('The file has no rows.');
    await assertWithinLimit(this.db, actor.tenantId, 'imports');
    const maxRows = await getSetting(this.db, 'import_max_rows');
    if (rows.length > maxRows) throw new UnprocessableEntityException(`A file can have at most ${maxRows} rows.`);
    const entityId = kind.needs_entity ? entityIdInput : null;
    const errors = await this.validate(actor, kind.code, entityId, rows);
    const errorCount = errors.filter((e) => e.length).length;
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO import_batches (id, tenant_id, entity_id, kind, file_name, status, row_count, error_count, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, entityId, kind.code, fileName.slice(0, 190), errorCount ? 'FAILED' : 'VALIDATED', rows.length, errorCount, actor.id, timestamp()],
      );
      for (const [i, row] of rows.entries()) {
        await tx.run('INSERT INTO import_rows (batch_id, row_no, data, errors) VALUES (?, ?, ?, ?)', [id, i + 2, JSON.stringify(row), errors[i].length ? JSON.stringify(errors[i]) : null]);
      }
      await audit(tx, actor, 'import.validated', 'import_batch', id, { kind: kind.code, rows: rows.length, errors: errorCount });
    });
    return this.get(actor, id);
  }

  list(actor: Actor) {
    return this.db.query(
      `SELECT b.id, b.kind, k.label AS kind_label, b.file_name, b.status, b.row_count, b.error_count, b.created_at, b.committed_at, e.name AS entity_name
       FROM import_batches b JOIN import_kinds k ON k.code = b.kind LEFT JOIN legal_entities e ON e.id = b.entity_id
       WHERE b.tenant_id = ? ORDER BY b.created_at DESC LIMIT 100`, [actor.tenantId],
    );
  }

  private async load(actor: Actor, id: string) {
    const [batch] = await this.db.query('SELECT * FROM import_batches WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!batch || (batch.entity_id && actor.entityIds && !actor.entityIds.includes(batch.entity_id))) throw new NotFoundException('Import not found.');
    return batch;
  }

  async get(actor: Actor, id: string): Promise<any> {
    const batch = await this.load(actor, id);
    const failed = await this.db.query('SELECT row_no, data, errors FROM import_rows WHERE batch_id = ? AND errors IS NOT NULL ORDER BY row_no LIMIT 500', [id]);
    const journals = await this.db.query('SELECT journal_id, status FROM import_journals WHERE batch_id = ?', [id]);
    return { ...batch, errors: failed.map((r) => ({ row: r.row_no, data: JSON.parse(r.data), messages: JSON.parse(r.errors) })), journals };
  }

  async commit(actor: Actor, id: string) {
    const batch = await this.load(actor, id);
    if (batch.status !== 'VALIDATED') throw new ConflictException(`A ${batch.status} import cannot be committed.`);
    const stored = await this.db.query('SELECT data FROM import_rows WHERE batch_id = ? ORDER BY row_no', [id]);
    const rows: Row[] = stored.map((r) => JSON.parse(r.data));
    // The world may have moved since validation, for example a period closed or a code was taken.
    const errors = await this.validate(actor, batch.kind, batch.entity_id, rows);
    if (errors.some((e) => e.length)) throw new ConflictException({ message: 'The file no longer validates. Import it again.', errors: errors.flat().slice(0, 20) });
    if (!(await this.db.run(`UPDATE import_batches SET status = 'COMMITTED', committed_at = ? WHERE id = ? AND status = 'VALIDATED'`, [timestamp(), id]))) {
      throw new ConflictException('This import has already been committed.');
    }
    const kind = await this.kindRow(batch.kind);
    if (kind.posts_journal) await this.submitJournals(actor, batch, kind, rows);
    else {
      await this.db.tx(async (tx) => {
        await this.insertMaster(tx, actor, await this.kindRow(batch.kind), rows);
        await audit(tx, actor, 'import.committed', 'import_batch', id, { rows: rows.length });
      });
    }
    return this.get(actor, id);
  }

  private async insertMaster(tx: Queryable, actor: Actor, kind: ImportKind, rows: Row[]) {
    const subtypes = new Map((await tx.query('SELECT code, default_cash_flow_tag FROM account_subtypes')).map((s) => [s.code, s.default_cash_flow_tag]));
    const defaultTerms = await getSetting(tx, 'default_payment_terms_days');
    for (const r of rows) {
      if (!kind.ledger_code) {
        await tx.run(
          'INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [crypto.randomUUID(), actor.tenantId, r.code, r.name, r.subtype, subtypes.get(r.subtype), timestamp()],
        );
      } else {
        await tx.run(
          'INSERT INTO parties (id, tenant_id, ledger_code, code, name, tax_id, email, payment_terms_days, currency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [crypto.randomUUID(), actor.tenantId, kind.ledger_code, r.code, r.name, r.tax_id || null, r.email || null, r.payment_terms_days ? Number(r.payment_terms_days) : defaultTerms, r.currency, timestamp()],
        );
      }
    }
  }

  private async submitJournals(actor: Actor, batch: any, kind: ImportKind, rows: Row[]) {
    const entity = await loadEntity(this.db, actor, batch.entity_id);
    const accounts = new Map((await this.db.query('SELECT id, code FROM accounts WHERE tenant_id = ?', [actor.tenantId])).map((a) => [a.code, a.id]));
    const groups = new Map<string, Row[]>();
    for (const r of rows) groups.set(journalKey(kind, r), [...(groups.get(journalKey(kind, r)) ?? []), r]);
    const created: string[] = [];
    try {
      for (const [key, lines] of groups) {
        const journal = await this.journals.create(actor, JournalBody.parse({
          entityId: batch.entity_id, journalDate: lines[0].date, reference: key.slice(0, 64), narration: (lines[0].narration || `${key} imported from ${batch.file_name}`).slice(0, 500),
          lines: lines.map((l) => ({
            accountId: accounts.get(l.account_code), currency: entity.functional_currency, debit: l.debit || '0', credit: l.credit || '0', description: l.description ? l.description.slice(0, 255) : null,
          })),
        }), SOURCE);
        created.push(journal.id);
      }
    } catch (error) {
      await this.db.tx(async (tx) => {
        for (const journalId of created) await this.journals.discard(tx, actor, journalId);
        await tx.run(`UPDATE import_batches SET status = 'VALIDATED', committed_at = NULL WHERE id = ?`, [batch.id]);
      });
      throw error;
    }
    await this.db.tx(async (tx) => {
      for (const journalId of created) await tx.run('INSERT INTO import_journals (journal_id, batch_id) VALUES (?, ?)', [journalId, batch.id]);
      await tx.run(`UPDATE import_batches SET status = 'SUBMITTED' WHERE id = ?`, [batch.id]);
      await audit(tx, actor, 'import.submitted', 'import_batch', batch.id, { journals: created.length });
    });
    for (const journalId of created) await this.journals.submit(actor, journalId);
  }

  private async follow(tx: Queryable, journalId: string, status: string) {
    await tx.run('UPDATE import_journals SET status = ? WHERE journal_id = ?', [status, journalId]);
    const [link] = await tx.query('SELECT batch_id FROM import_journals WHERE journal_id = ?', [journalId]);
    return link?.batch_id as string | undefined;
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    const batchId = await this.follow(tx, journal.id, 'POSTED');
    if (!batchId) return;
    const [open] = await tx.query(`SELECT COUNT(*) AS n FROM import_journals WHERE batch_id = ? AND status <> 'POSTED'`, [batchId]);
    if (!Number(open.n)) await tx.run(`UPDATE import_batches SET status = 'POSTED' WHERE id = ?`, [batchId]);
    await audit(tx, actor, 'import.journal_posted', 'import_batch', batchId, { journal: journal.id });
  }

  /** Nothing is left to correct on an imported journal, so it is discarded and can be imported again. */
  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const batchId = await this.follow(tx, journal.id, 'REJECTED');
    if (!batchId) return;
    await tx.run(`UPDATE import_batches SET status = 'REJECTED' WHERE id = ?`, [batchId]);
    await this.journals.discard(tx, actor, journal.id);
    await audit(tx, actor, 'import.journal_rejected', 'import_batch', batchId, { journal: journal.id });
  }

  async onReversed(tx: Queryable, actor: Actor, journal: any) {
    const batchId = await this.follow(tx, journal.id, 'REVERSED');
    if (!batchId) return;
    await tx.run(`UPDATE import_batches SET status = 'REVERSED' WHERE id = ?`, [batchId]);
    await audit(tx, actor, 'import.journal_reversed', 'import_batch', batchId, { journal: journal.id });
  }
}

@Controller('org/imports')
export class ImportsController {
  constructor(@Inject(ImportsService) private imports: ImportsService) {}

  @Get('kinds') @RequirePermission('imports.manage')
  kinds() { return this.imports.kinds(); }

  @Get() @RequirePermission('imports.manage')
  list(@CurrentActor() actor: Actor) { return this.imports.list(actor); }

  @Post() @RequirePermission('imports.manage')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.imports.create(actor, parse(ImportBody, body)); }

  @Get(':id') @RequirePermission('imports.manage')
  get(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.imports.get(actor, id); }

  @Post(':id/commit') @HttpCode(200) @RequirePermission('imports.manage')
  commit(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.imports.commit(actor, id); }
}
