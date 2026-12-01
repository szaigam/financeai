import { Controller, Get, HttpException, Inject, Injectable, NotFoundException, Query } from '@nestjs/common';
import { z } from 'zod';
import { AssetsService } from '../../assets/assets.js';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { DB, type Db } from '../../db/db.js';
import { parse } from '../../http.js';
import { InventoryService } from '../../inventory/inventory.js';
import { duplicateGroups } from '../../ledger/duplicates.js';
import { loadEntity } from '../../ledger/entities.js';
import { ReportsService } from '../../reports/reports.js';
import { BankingService } from '../../subledger/banking.js';
import { SubledgerService } from '../../subledger/subledger.service.js';

const Scope = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
const HistoryQuery = z.object({ entityId: z.string().min(1), limit: z.coerce.number().int().min(1).max(500).default(100) });

/**
 * One result in the format every data-quality page uses: what was expected, what the records hold, the difference, a
 * status, where the figures come from, why it matters and what to do. PASS and FAIL are facts; REVIEW needs a person;
 * NOT_CONFIGURED and NO_DATA say a check could not run and why, so nothing is reported as reconciled that was not checked.
 */
export interface Result {
  area: string; label: string; status: 'PASS' | 'FAIL' | 'REVIEW' | 'NOT_CONFIGURED' | 'NO_DATA';
  expected: string | null; actual: string | null; difference: string | null;
  source: string; explanation: string; action: string; link: string | null;
}

const isZero = (v: unknown) => v === null || v === undefined || Number(v) === 0;

@Injectable()
export class DataQualityService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(ReportsService) private reports: ReportsService,
    @Inject(SubledgerService) private subledgers: SubledgerService,
    @Inject(AssetsService) private assets: AssetsService,
    @Inject(InventoryService) private inventory: InventoryService,
    @Inject(BankingService) private banking: BankingService,
  ) {}

  private async scope(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND tenant_id = ? AND entity_id = ?', [q.periodId, actor.tenantId, q.entityId]);
    if (!period) throw new NotFoundException('Period not found.');
    const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
    return { entity, period: { ...period, name: String(period.name), start: iso(period.start_date), end: iso(period.end_date) } as Record<string, any> & { name: string; start: string; end: string } };
  }

  /** A configuration gap (no control account set) becomes NOT_CONFIGURED with its message, not an error page. */
  private async attempt<T>(run: () => Promise<T>): Promise<{ ok: T } | { missing: string }> {
    try {
      return { ok: await run() };
    } catch (e) {
      if (e instanceof HttpException && e.getStatus() === 422) return { missing: String((e.getResponse() as any)?.message ?? e.message) };
      throw e;
    }
  }

  private fromReconcile(area: string, label: string, r: any, sub: string, link: string): Result[] {
    const out: Result[] = [];
    const empty = isZero(r.subledger_total) && isZero(r.control_balance);
    // Only the receivables and payables reconciliations report in_use; elsewhere a sub-ledger is assumed to be in use.
    const unused = !empty && r.in_use === false;
    const imported = r.imported_balance !== undefined && !isZero(r.imported_balance);
    out.push({
      area, label, status: empty || unused ? 'NO_DATA' : r.reconciled ? 'PASS' : 'FAIL',
      expected: r.subledger_total, actual: r.control_balance, difference: r.difference,
      source: `${sub} against the control account in posted journals`,
      explanation: empty ? `Neither the ${sub.toLowerCase()} nor its control account holds a balance.`
        : unused ? `No document has been recorded in the ${sub.toLowerCase()}, so there is nothing to tie the control account to. Its balance of ${r.control_balance} comes from journals${imported ? `, ${r.imported_balance} of it from uploaded statements or imports` : ''}.`
          : r.reconciled ? `The ${sub.toLowerCase()} agrees to the control account.`
            : `The control account differs from the ${sub.toLowerCase()} by ${r.difference}.`,
      action: empty || r.reconciled ? 'None.'
        : unused ? `To reconcile at item level, record open items in the ${sub.toLowerCase()}; otherwise none.`
          : `Find postings made straight to the control account, or ${sub.toLowerCase()} items not posted, and correct them.`,
      link,
    });
    for (const u of r.uncovered ?? []) {
      out.push({
        area, label: `${label}: balance outside the ${sub.toLowerCase()} (${u.code} ${u.name})`, status: 'REVIEW',
        expected: null, actual: u.balance, difference: null, source: 'Posted journals',
        explanation: `Account ${u.code} holds a balance of this kind that no ${sub.toLowerCase()} records, so the ${sub.toLowerCase()} cannot speak for it (for example, balances uploaded from statements).`,
        action: `Record the items in the ${sub.toLowerCase()}, or accept that this balance is held only in the ledger.`, link,
      });
    }
    return out;
  }

  async reconciliation(actor: Actor, query: z.infer<typeof Scope>) {
    const { entity, period } = await this.scope(actor, query);
    const asOf = period.end;
    const results: Result[] = [];
    for (const [code, label, link] of [['AR', 'Receivables', '/accounting/receivables'], ['AP', 'Payables', '/accounting/payables']] as const) {
      const r = await this.attempt(() => this.subledgers.reconciliation(actor, code, entity.id, asOf));
      if ('ok' in r) results.push(...this.fromReconcile(label, `${label} sub-ledger to control account`, r.ok, `${label} sub-ledger`, link));
      else results.push({ area: label, label: `${label} sub-ledger to control account`, status: 'NOT_CONFIGURED', expected: null, actual: null, difference: null, source: 'Control accounts', explanation: r.missing, action: 'Set the control account under Administration.', link: null });
    }
    const fa = await this.assets.reconciliation(actor, entity.id, asOf);
    results.push(...this.fromReconcile('Fixed assets', 'Asset register cost to the ledger', { ...fa.cost, uncovered: fa.uncovered }, 'Asset register', '/accounting/fixed-assets'));
    results.push(...this.fromReconcile('Fixed assets', 'Accumulated depreciation to the ledger', { ...fa.accumulated, uncovered: [] }, 'Asset register', '/accounting/fixed-assets'));
    const inv = await this.inventory.reconciliation(actor, entity.id, asOf);
    results.push(...this.fromReconcile('Inventory', 'Stock valuation to the ledger', inv, 'Stock records', '/accounting/inventory'));
    const banks = await this.db.query('SELECT id, name FROM bank_accounts WHERE entity_id = ? ORDER BY name', [entity.id]);
    if (!banks.length) {
      results.push({ area: 'Bank', label: 'Bank statements to the ledger', status: 'NO_DATA', expected: null, actual: null, difference: null, source: 'Bank accounts', explanation: 'No bank account is set up for this company, so no bank statement can be reconciled.', action: 'Add the bank accounts under Banking & Reconciliation and import their statements.', link: '/accounting/banking' });
    }
    for (const b of banks) {
      const s = (await this.banking.reconciliation(actor, b.id, asOf)).summary;
      results.push({
        area: 'Bank', label: `Bank: ${b.name}`, status: s.reconciled ? 'PASS' : 'FAIL',
        expected: s.statement_balance, actual: s.adjusted_book_balance, difference: s.difference,
        source: 'Imported bank statement against the ledger, after unmatched items',
        explanation: s.reconciled ? 'The statement balance agrees to the book balance after unmatched items.'
          : `After unmatched items the book balance differs from the statement by ${s.difference}.`,
        action: s.reconciled ? 'None.' : 'Match the open statement and book lines, and post the missing bank entries.', link: '/accounting/banking',
      });
    }
    return { entity: entity.name, currency: entity.functional_currency, as_of: asOf, period: period.name, results };
  }

  async validation(actor: Actor, query: z.infer<typeof Scope>) {
    const { entity, period } = await this.scope(actor, query);
    const results: Result[] = [];
    const tb = await this.reports.trialBalance(actor, query);
    for (const c of tb.checks ?? []) {
      results.push({ area: 'Trial balance', ...c, link: c.account ? `/accounting/ledger?account=${encodeURIComponent(c.account.code)}` : '/accounting/trial-balance' });
    }
    const groups = await duplicateGroups(this.db, actor.tenantId, entity.id, period.start, period.end);
    if (!groups.length) results.push({
      area: 'Journals', label: 'Possible duplicate journals', status: 'PASS', expected: '0', actual: '0', difference: '0',
      source: 'Journals in the period', explanation: 'No two journals share the same date and exactly the same lines.', action: 'None.', link: null,
    });
    for (const g of groups) {
      results.push({
        area: 'Journals', label: `Possible duplicates on ${String(g.journal_date).slice(0, 10)}: ${g.journals.map((j) => j.number ?? 'draft').join(', ')}`, status: 'REVIEW',
        expected: '1', actual: String(g.journals.length), difference: String(g.journals.length - 1), source: 'Journals in the period',
        explanation: `${g.journals.length} journals have the same date and exactly the same lines, totalling ${g.total}. This may be a double entry, or genuinely repeated transactions.`,
        action: 'Open each journal; reverse the one entered twice, or leave them if both are real.', link: `/accounting/journals/${g.journals[0]!.id}`,
      });
    }
    const [maps] = await this.db.query(`SELECT SUM(review_status = 'PENDING_REVIEW') AS pending FROM statement_line_maps WHERE entity_id = ?`, [entity.id]);
    const [unmapped] = await this.db.query(
      `SELECT COUNT(DISTINCT l.kind_code, l.line_key) AS n FROM statement_import_lines l JOIN statement_imports i ON i.id = l.import_id
       LEFT JOIN statement_line_maps m ON m.entity_id = i.entity_id AND m.kind_code = l.kind_code AND m.line_key = l.line_key
       WHERE i.entity_id = ? AND i.status <> 'POSTED' AND m.line_key IS NULL`, [entity.id],
    );
    const pending = Number(maps?.pending ?? 0);
    const open = Number(unmapped.n);
    results.push({
      area: 'Mapping', label: 'Suggested mappings awaiting confirmation', status: pending ? 'REVIEW' : 'PASS', expected: '0', actual: String(pending), difference: String(pending),
      source: 'Account mapping', explanation: pending ? `${pending} uploaded line(s) were matched only by wording or code; uploads using them cannot post until confirmed.` : 'No suggestion waits for confirmation.',
      action: pending ? 'Confirm or change them under Account Mapping.' : 'None.', link: '/accounting/account-mapping?status=PENDING_REVIEW',
    });
    results.push({
      area: 'Mapping', label: 'Lines in open uploads with no mapping', status: open ? 'FAIL' : 'PASS', expected: '0', actual: String(open), difference: String(open),
      source: 'Uploads not yet posted', explanation: open ? `${open} line(s) in uploads not yet posted have no account; those uploads cannot post.` : 'Every line of the open uploads is mapped.',
      action: open ? 'Map them under Account Mapping (Unmapped).' : 'None.', link: '/accounting/account-mapping?status=UNMAPPED',
    });
    const failed = await this.db.query(
      `SELECT id, kind, file_name, error_count FROM import_batches WHERE tenant_id = ? AND (entity_id = ? OR entity_id IS NULL) AND error_count > 0 AND status <> 'COMMITTED' ORDER BY created_at DESC LIMIT 50`,
      [actor.tenantId, entity.id],
    );
    for (const f of failed) {
      results.push({
        area: 'Imports', label: `Import with rejected rows: ${f.file_name}`, status: 'FAIL', expected: '0', actual: String(f.error_count), difference: String(f.error_count),
        source: `Import (${f.kind})`, explanation: `${f.error_count} row(s) failed validation and were not imported; no row is skipped silently.`,
        action: 'Open the import, correct the rows in the file and import it again.', link: '/data/import-history',
      });
    }
    return { entity: entity.name, currency: entity.functional_currency, period: period.name, from: period.start, to: period.end, results };
  }

  /** Every upload, import and sync for the company, newest first, with what each one did. */
  async history(actor: Actor, q: z.infer<typeof HistoryQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [uploads, batches, syncs] = await Promise.all([
      this.db.query(
        `SELECT i.id, 'STATEMENT_UPLOAD' AS source, i.title AS name, i.status, i.created_at, i.updated_at AS finished_at, u.name AS by_name,
           (SELECT COUNT(*) FROM statement_import_lines l WHERE l.import_id = i.id) AS records,
           (SELECT COUNT(*) FROM statement_import_journals x WHERE x.import_id = i.id) AS journals, NULL AS errors
         FROM statement_imports i LEFT JOIN users u ON u.id = i.created_by WHERE i.tenant_id = ? AND i.entity_id = ? ORDER BY i.created_at DESC LIMIT ?`,
        [actor.tenantId, entity.id, q.limit],
      ),
      this.db.query(
        `SELECT b.id, CONCAT('FILE_', b.kind) AS source, b.file_name AS name, b.status, b.created_at, b.committed_at AS finished_at, u.name AS by_name,
           b.row_count AS records, NULL AS journals, b.error_count AS errors
         FROM import_batches b LEFT JOIN users u ON u.id = b.created_by WHERE b.tenant_id = ? AND (b.entity_id = ? OR b.entity_id IS NULL) ORDER BY b.created_at DESC LIMIT ?`,
        [actor.tenantId, entity.id, q.limit],
      ),
      this.db.query(
        `SELECT r.id, CONCAT('SYNC_', c.connector_code) AS source, CONCAT(c.name, ' · ', r.dataset_code) AS name, r.status, r.started_at AS created_at, r.finished_at,
           u.name AS by_name, r.records_read AS records, NULL AS journals, r.records_failed AS errors
         FROM sync_runs r JOIN connections c ON c.id = r.connection_id LEFT JOIN users u ON u.id = r.created_by
         WHERE r.tenant_id = ? AND c.entity_id = ? ORDER BY r.started_at DESC LIMIT ?`,
        [actor.tenantId, entity.id, q.limit],
      ),
    ]);
    const rows = [...uploads, ...batches, ...syncs]
      .map((r: any) => ({ ...r, records: r.records === null ? null : Number(r.records), journals: r.journals === null ? null : Number(r.journals), errors: r.errors === null ? null : Number(r.errors) }))
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, q.limit);
    return { entity: entity.name, rows };
  }
}

@Controller('data-quality')
export class DataQualityController {
  constructor(@Inject(DataQualityService) private s: DataQualityService) {}

  @Get('reconciliation') @RequirePermission('ledger.read')
  reconciliation(@CurrentActor() a: Actor, @Query() q: unknown) { return this.s.reconciliation(a, parse(Scope, q)); }

  @Get('validation') @RequirePermission('ledger.read')
  validation(@CurrentActor() a: Actor, @Query() q: unknown) { return this.s.validation(a, parse(Scope, q)); }

  @Get('imports') @RequirePermission('ledger.read')
  imports(@CurrentActor() a: Actor, @Query() q: unknown) { return this.s.history(a, parse(HistoryQuery, q)); }
}
