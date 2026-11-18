import { Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, loadEntity } from '../../ledger/entities.js';
import { JournalsService } from '../../ledger/journals.service.js';
import { CalculationOrchestratorService } from '../formulas/formulas.service.js';

const Scope = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
const ResolveBody = Scope.extend({ authoritativeSource: z.string().min(1).max(160), reason: z.string().trim().min(1).max(500) });

/** Journal sources that bring figures in from outside: a statement upload, or a file import or connector sync. */
const IMPORTED = ['STATEMENT_IMPORT', 'IMPORT'];

interface Source { key: string; label: string; kind: 'STATEMENT_UPLOAD' | 'FILE_IMPORT' | 'SYNC'; journals: string[]; accounts: number; posted: string }

/**
 * Figures for the same company and period brought in from more than one source. Two sources posting the same account
 * claim the same balance twice: that is a conflict. Sources posting different accounts complement each other
 * (supplemental). Nothing is combined or removed automatically: an authorised person names the authoritative source, and
 * the other sources' journals in the period are reversed (the originals stay, so the previous version is preserved).
 */
@Injectable()
export class SourceConflictService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(JournalsService) private journals: JournalsService,
    @Inject(CalculationOrchestratorService) private calculations: CalculationOrchestratorService,
  ) {}

  private async scope(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT id, name, start_date, end_date FROM accounting_periods WHERE id = ? AND tenant_id = ? AND entity_id = ?', [q.periodId, actor.tenantId, entity.id]);
    if (!period) throw new NotFoundException('Period not found.');
    return { entity, period };
  }

  async analyse(actor: Actor, q: z.infer<typeof Scope>) {
    const { entity, period } = await this.scope(actor, q);
    // Posted journals from outside sources in the period, with where each came from. Reversed journals and their
    // reversals cancel out and are left out.
    const journals = await this.db.query(
      `SELECT j.id, j.number, j.source,
         si.id AS upload_id, si.title AS upload_title,
         ib.id AS batch_id, ib.file_name, c.id AS connection_id, c.name AS connection_name
       FROM journals j
       LEFT JOIN statement_import_journals sij ON sij.journal_id = j.id LEFT JOIN statement_imports si ON si.id = sij.import_id
       LEFT JOIN import_journals ij ON ij.journal_id = j.id LEFT JOIN import_batches ib ON ib.id = ij.batch_id
       LEFT JOIN sync_runs sr ON sr.import_batch_id = ib.id LEFT JOIN connections c ON c.id = sr.connection_id
       WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status = 'POSTED' AND j.reversal_of_id IS NULL
         AND j.source IN (${IMPORTED.map(() => '?').join(',')}) AND j.journal_date BETWEEN ? AND ?`,
      [actor.tenantId, entity.id, ...IMPORTED, period.start_date, period.end_date],
    );
    const keyOf = (j: any): { key: string; label: string; kind: Source['kind'] } => j.upload_id ? { key: `UPLOAD:${j.upload_id}`, label: `Statement upload "${j.upload_title}"`, kind: 'STATEMENT_UPLOAD' }
      : j.connection_id ? { key: `SYNC:${j.connection_id}`, label: `Sync from ${j.connection_name}`, kind: 'SYNC' }
        : j.batch_id ? { key: `FILE:${j.batch_id}`, label: `File import ${j.file_name}`, kind: 'FILE_IMPORT' }
          : { key: `JOURNAL:${j.id}`, label: `Imported journal ${j.number}`, kind: 'FILE_IMPORT' };
    const sources = new Map<string, Source>();
    const journalSource = new Map<string, string>();
    for (const j of journals) {
      const k = keyOf(j);
      const s = sources.get(k.key) ?? { ...k, journals: [], accounts: 0, posted: '0' };
      if (!s.journals.includes(j.id)) s.journals.push(j.id);
      sources.set(k.key, s);
      journalSource.set(j.id, k.key);
    }
    // Per account, what each source posted, summed by the database (the source key is worked out in SQL the same way).
    const SOURCE_KEY = `COALESCE(CONCAT('UPLOAD:', sij.import_id), CONCAT('SYNC:', sr.connection_id), CONCAT('FILE:', ij.batch_id), CONCAT('JOURNAL:', j.id))`;
    const ids = [...journalSource.keys()];
    const lines = ids.length ? await this.db.query(
      `SELECT ${SOURCE_KEY} AS source_key, a.id AS account_id, a.code, a.name, SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
       LEFT JOIN statement_import_journals sij ON sij.journal_id = j.id
       LEFT JOIN import_journals ij ON ij.journal_id = j.id LEFT JOIN sync_runs sr ON sr.import_batch_id = ij.batch_id
       WHERE l.journal_id IN (${ids.map(() => '?').join(',')})
       GROUP BY source_key, a.id, a.code, a.name`, ids,
    ) : [];
    const byAccount = new Map<string, { account_id: string; code: string; name: string; sources: Map<string, { debit: string; credit: string }> }>();
    const accountsBySource = new Map<string, Set<string>>();
    for (const l of lines) {
      const entry = byAccount.get(l.account_id) ?? { account_id: l.account_id, code: l.code, name: l.name, sources: new Map() };
      entry.sources.set(l.source_key, { debit: String(l.debit), credit: String(l.credit) });
      byAccount.set(l.account_id, entry);
      accountsBySource.set(l.source_key, (accountsBySource.get(l.source_key) ?? new Set()).add(l.account_id));
    }
    for (const [key, set] of accountsBySource) if (sources.has(key)) sources.get(key)!.accounts = set.size;
    const conflicts = [...byAccount.values()].filter((a) => a.sources.size > 1).sort((a, b) => a.code.localeCompare(b.code)).map((a) => ({
      account_id: a.account_id, code: a.code, name: a.name,
      by_source: [...a.sources.entries()].map(([key, v]) => ({ source: key, label: sources.get(key)?.label ?? key, debit: v.debit, credit: v.credit })),
    }));
    const supplemental = [...byAccount.values()].filter((a) => a.sources.size === 1).length;
    const decisions = await this.db.query(
      `SELECT d.id, d.authoritative_source, d.superseded_sources_json, d.reversed_journals_json, d.reason, d.decided_at, u.name AS decided_by_name
       FROM source_conflict_decisions d LEFT JOIN users u ON u.id = d.decided_by WHERE d.tenant_id = ? AND d.entity_id = ? AND d.period_id = ? ORDER BY d.decided_at DESC`,
      [actor.tenantId, entity.id, period.id],
    );
    return {
      entityId: entity.id, currency: entity.functional_currency, period: { id: period.id, name: period.name },
      status: sources.size < 2 ? 'SINGLE_SOURCE' : conflicts.length ? 'CONFLICTING' : 'SUPPLEMENTAL',
      sources: [...sources.values()].map(({ posted: _p, ...s }) => s),
      conflicts, supplemental_accounts: supplemental,
      decisions: decisions.map((d: any) => ({ ...d, superseded_sources: JSON.parse(d.superseded_sources_json), reversed_journals: JSON.parse(d.reversed_journals_json) })),
    };
  }

  /** Names the authoritative source for the period; every other source's journals in it are reversed, and recalculated. */
  async resolve(actor: Actor, input: z.infer<typeof ResolveBody>) {
    const before = await this.analyse(actor, input);
    if (before.status !== 'CONFLICTING') throw new ConflictException('There is no conflict to resolve for this period.');
    if (!before.sources.some((s) => s.key === input.authoritativeSource)) throw new UnprocessableEntityException('That source has no figures in this period.');
    const superseded = before.sources.filter((s) => s.key !== input.authoritativeSource);
    const reversed: string[] = [];
    const [period] = await this.db.query('SELECT end_date FROM accounting_periods WHERE id = ?', [input.periodId]);
    for (const s of superseded) {
      for (const id of s.journals) {
        const [j] = await this.db.query('SELECT journal_date FROM journals WHERE id = ?', [id]);
        const date = (j.journal_date instanceof Date ? j.journal_date.toISOString() : String(j.journal_date)).slice(0, 10);
        const r = await this.journals.reverse(actor, id, { journalDate: date, reason: `Superseded by ${before.sources.find((x) => x.key === input.authoritativeSource)!.label}: ${input.reason}`.slice(0, 500) });
        reversed.push(r.id ?? r.reversal_id ?? id);
      }
    }
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO source_conflict_decisions (id, tenant_id, entity_id, period_id, authoritative_source, superseded_sources_json, reversed_journals_json, reason, decided_by, decided_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.periodId, input.authoritativeSource, JSON.stringify(superseded.map((s) => ({ key: s.key, label: s.label, journals: s.journals }))),
          JSON.stringify(reversed), input.reason, actor.id, timestamp()],
      );
      await audit(tx, actor, 'data.source_conflict_resolved', 'entity', input.entityId, { period: input.periodId, authoritative: input.authoritativeSource, reversed: reversed.length, period_end: period?.end_date });
    });
    // The affected results are worked out again from the corrected ledger; the earlier run stays in the history.
    const recalculation = await this.calculations.execute(actor, { entityId: input.entityId, periodId: input.periodId, triggerEvent: 'SOURCE_CONFLICT_RESOLVED', triggerTarget: input.authoritativeSource } as any)
      .then((r: any) => ({ run_id: r.run_id, status: r.status }))
      .catch((e: Error) => ({ run_id: null, status: 'FAILED', message: e.message }));
    return { decision: id, reversed_journals: reversed, recalculation, after: await this.analyse(actor, input) };
  }
}

@Controller('data-quality/source-conflicts')
export class SourceConflictsController {
  constructor(@Inject(SourceConflictService) private s: SourceConflictService) {}

  @Get() @RequirePermission('ledger.read')
  analyse(@CurrentActor() a: Actor, @Query() q: unknown) { return this.s.analyse(a, parse(Scope, q)); }

  @Post('resolve') @HttpCode(200) @RequirePermission('journal.reverse')
  resolve(@CurrentActor() a: Actor, @Body() b: unknown) { return this.s.resolve(a, parse(ResolveBody, b)); }
}
