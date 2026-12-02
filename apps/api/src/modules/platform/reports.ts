import {
  Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Query, Res, UnprocessableEntityException,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { z } from 'zod';
import { type Actor, CurrentActor, loadActor, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { money } from '../statements/trial-balance.js';
import { AutomationService } from '../intelligence/automation.js';
import { sendEmail } from './mailer.js';
import { parse } from '../../http.js';
import { audit, loadEntity } from '../../ledger/entities.js';
import { isoDate } from '../../ledger/journals.service.js';
import { assertWithinLimit } from './billing-rules.js';
import { type Sheet, toCsv, toXlsx } from './files.js';
import { recordUsage } from './metering.js';
import { toPdf } from './pdf.js';
import { toPptx } from './pptx.js';
import {
  applyFilters, combine, comparativeScope, compareRows, drillLink, evaluate, groupRows, matchingScope, parseExpression, ReportConfig, type SourceSpec, SourceLoader, sortRows,
} from './report-engine.js';

const FORMATS = ['csv', 'xlsx', 'pdf', 'pptx'] as const;
type Format = typeof FORMATS[number];

const DefinitionBody = z.object({
  name: z.string().min(1).max(120), sourceCode: z.string().min(1), columns: z.array(z.string().min(1)).min(1).max(30),
  filterText: z.string().max(96).optional().nullable(), isTemplate: z.boolean().default(false),
  config: ReportConfig.optional(),
});
const RunQuery = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
const ExportQuery = RunQuery.extend({ format: z.enum(FORMATS).default('xlsx') });
const CloneBody = z.object({ name: z.string().min(1).max(120) });
const PackBody = RunQuery.extend({
  title: z.string().min(1).max(160),
  sections: z.array(z.object({ sourceCode: z.string().min(1), commentary: z.string().max(5000).optional().nullable() })).min(1).max(20),
});
const CommentaryBody = z.object({ commentary: z.string().max(5000).nullable() });
const ScheduleBody = z.object({
  definitionId: z.string().min(1), entityId: z.string().min(1), frequencyCode: z.string().min(1), recipients: z.string().min(1).max(500), nextRunOn: isoDate,
});
const SchedulePatch = z.object({ isActive: z.boolean() });

@Injectable()
export class ReportBuilderService {
  private loader: SourceLoader;

  constructor(
    @Inject(DB) private db: Db,
    @Inject(AutomationService) automation: AutomationService,
    @Inject(ModuleRef) refs: ModuleRef,
  ) {
    this.loader = new SourceLoader(db, refs);
    automation.registerJob('RUN_REPORT_SCHEDULES', async () => { await this.runDueSchedules(); });
  }

  /**
   * Sends every schedule that is due: its report for the latest period that has ended, as an Excel file, to its
   * recipients. It runs as the person who set the schedule, with their current permissions, so a schedule cannot show
   * someone what its author may no longer see. The next run date moves on only when the provider accepted the email;
   * a failure is recorded on the schedule and retried a day later, never shown as sent.
   */
  async runDueSchedules(today = new Date().toISOString().slice(0, 10)) {
    const due = await this.db.query(
      `SELECT s.*, f.months, f.days FROM report_schedules s JOIN report_schedule_frequencies f ON f.code = s.frequency_code
       WHERE s.is_active = 1 AND s.next_run_on <= ?
         AND (s.last_status IS NULL OR s.last_status = 'SENT' OR s.last_run_at < DATE_SUB(NOW(3), INTERVAL 1 DAY))`,
      [today],
    );
    const results: { id: string; status: string; detail: string | null }[] = [];
    for (const s of due) {
      let status = 'FAILED';
      let detail: string | null = null;
      try {
        const actor = await loadActor(this.db, s.created_by);
        if (!actor || !actor.permissions.includes('reports.read')) throw new Error('The person who set this schedule can no longer read reports.');
        const [period] = await this.db.query(
          'SELECT id, name FROM accounting_periods WHERE entity_id = ? AND end_date < ? ORDER BY end_date DESC LIMIT 1', [s.entity_id, today],
        );
        if (!period) throw new Error('The company has no period that has ended.');
        const q = { entityId: s.entity_id, periodId: period.id };
        const report = await this.run(actor, s.definition_id, q);
        const file = toXlsx([await this.about(actor, report.name, q), { name: report.name, rows: this.asTable(report.columns, report.rows) }]);
        const recipients = String(s.recipients).split(/[,;\s]+/).map((r) => r.trim()).filter(Boolean);
        if (!recipients.length) throw new Error('The schedule has no recipients.');
        const sent = await sendEmail(this.db, {
          to: recipients, tenantId: s.tenant_id, templateCode: 'REPORT_SCHEDULE',
          subject: `${report.name}: ${period.name}`,
          html: `<p>${report.name} for ${period.name} is attached.</p><p>Sent by a schedule in FinAI Suite; figures are as posted when it ran.</p>`,
          attachments: [{ filename: `${report.name.replace(/[^\w.-]+/g, '-').slice(0, 80) || 'report'}-${period.name.replace(/\s+/g, '-')}.xlsx`, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', content: Buffer.from(file) }],
        });
        status = sent.status;
        detail = sent.detail;
      } catch (e: any) {
        detail = String(e?.message ?? e).slice(0, 500);
      }
      await this.db.tx(async (tx) => {
        await tx.run(
          `UPDATE report_schedules SET last_run_at = NOW(3), last_status = ?, last_detail = ?,
             next_run_on = CASE WHEN ? = 'SENT' THEN DATE_ADD(DATE_ADD(next_run_on, INTERVAL ? MONTH), INTERVAL ? DAY) ELSE next_run_on END WHERE id = ?`,
          [status, detail, status, Number(s.months), Number(s.days), s.id],
        );
        await audit(tx, { id: s.created_by, tenantId: s.tenant_id, name: 'Report scheduler' }, `report_schedule.${status.toLowerCase()}`, 'report_schedule', s.id, { detail });
      });
      results.push({ id: s.id, status, detail });
    }
    return results;
  }

  async sources() {
    const [sources, frequencies] = await Promise.all([
      this.db.query('SELECT code FROM report_sources ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM report_schedule_frequencies ORDER BY sort_order'),
    ]);
    return { sources: await Promise.all(sources.map((s) => this.spec(s.code))), frequencies };
  }

  private async spec(code: string): Promise<SourceSpec> {
    const [s] = await this.db.query('SELECT code, label, columns_spec, numeric_spec, key_column, drill_route FROM report_sources WHERE code = ?', [code]);
    if (!s) throw new UnprocessableEntityException('Unknown report source.');
    const list = (x: string | null) => (x ? x.split(',').map((c) => c.trim()).filter(Boolean) : []);
    return { code: s.code, label: s.label, columns: list(s.columns_spec), numeric: list(s.numeric_spec), key: s.key_column ?? null, drill: s.drill_route ?? null };
  }

  /** Figures come from the services that own them (statements from the engine, sub-ledgers, treasury, planning); nothing is recalculated here. */
  private async rows(actor: Actor, sourceCode: string, q: z.infer<typeof RunQuery>) {
    return this.loader.rows(actor, sourceCode, await this.scoped(q));
  }

  private async scoped(q: z.infer<typeof RunQuery>) {
    const [p] = await this.db.query('SELECT id, start_date, end_date FROM accounting_periods WHERE id = ? AND entity_id = ?', [q.periodId, q.entityId]);
    if (!p) throw new NotFoundException('Period not found.');
    const day = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
    return { entityId: q.entityId, periodId: p.id as string, start: day(p.start_date), end: day(p.end_date) };
  }

  /** Columns, calculated fields and every column a filter, sort or grouping names must exist; expressions must parse. */
  private async assertSource(input: { sourceCode: string; columns?: string[]; config?: z.infer<typeof ReportConfig> }) {
    const spec = await this.spec(input.sourceCode);
    const config = input.config;
    const calculated = config?.calculated ?? [];
    const clash = calculated.filter((c) => spec.columns.includes(c.key));
    if (clash.length) throw new UnprocessableEntityException(`${clash.map((c) => c.key).join(', ')} is already a column of this source.`);
    const base = new Set([...spec.columns, ...calculated.map((c) => c.key)]);
    const numeric = new Set([...spec.numeric, ...calculated.map((c) => c.key)]);
    for (const c of calculated) parseExpression(c.expression, new Set(spec.numeric));
    const allowed = new Set([...base, ...(config?.comparative ? [...numeric].flatMap((n) => [`${n}_cmp`, `${n}_change`]) : []), ...(config?.groupBy ? ['line_count'] : [])]);
    const bad = input.columns?.filter((c) => !allowed.has(c)) ?? [];
    if (bad.length) throw new UnprocessableEntityException(`Unknown columns: ${bad.join(', ')}.`);
    const named = [...(config?.filters ?? []).map((f) => f.column), ...(config?.sort ?? []).map((x) => x.column), ...(config?.groupBy ? [config.groupBy] : [])];
    const unknown = named.filter((c) => !allowed.has(c));
    if (unknown.length) throw new UnprocessableEntityException(`Unknown columns in filters, sorting or grouping: ${[...new Set(unknown)].join(', ')}.`);
    if (config?.comparative && !spec.key) throw new UnprocessableEntityException(`${spec.label} has no line key to compare periods by.`);
    if (config?.entityIds?.length && !spec.key) throw new UnprocessableEntityException(`${spec.label} cannot be combined across companies.`);
  }

  async definitions(actor: Actor) {
    const rows = await this.db.query('SELECT * FROM report_definitions WHERE tenant_id = ? ORDER BY is_template DESC, name', [actor.tenantId]);
    return rows.map(({ columns_json, config_json, ...d }) => ({ ...d, is_template: Boolean(d.is_template), columns: JSON.parse(columns_json), config: this.config(config_json) }));
  }

  private async definition(actor: Actor, id: string): Promise<any> {
    const [row] = await this.db.query('SELECT * FROM report_definitions WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Report not found.');
    return { ...row, columns: JSON.parse(row.columns_json) as string[], config: this.config(row.config_json) };
  }

  private config(raw: unknown): z.infer<typeof ReportConfig> {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return ReportConfig.parse(value ?? {});
  }

  async create(actor: Actor, input: z.infer<typeof DefinitionBody>) {
    await this.assertSource(input);
    if ((await this.db.query('SELECT id FROM report_definitions WHERE tenant_id = ? AND name = ?', [actor.tenantId, input.name])).length) {
      throw new ConflictException('A report with this name exists.');
    }
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO report_definitions (id, tenant_id, name, source_code, columns_json, filter_text, is_template, config_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.name, input.sourceCode, JSON.stringify(input.columns), input.filterText ?? null, input.isTemplate, JSON.stringify(input.config ?? {}), actor.id, timestamp(), timestamp()],
      );
      await audit(tx, actor, 'report.created', 'report_definition', id, input);
    });
    return { id };
  }

  async update(actor: Actor, id: string, input: z.infer<typeof DefinitionBody>) {
    await this.definition(actor, id);
    await this.assertSource(input);
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE report_definitions SET name = ?, source_code = ?, columns_json = ?, filter_text = ?, is_template = ?, config_json = ?, updated_at = ? WHERE id = ?',
        [input.name, input.sourceCode, JSON.stringify(input.columns), input.filterText ?? null, input.isTemplate, JSON.stringify(input.config ?? {}), timestamp(), id],
      );
      await audit(tx, actor, 'report.updated', 'report_definition', id, input);
    });
    return { ok: true };
  }

  async remove(actor: Actor, id: string) {
    await this.definition(actor, id);
    if ((await this.db.query('SELECT id FROM report_schedules WHERE definition_id = ?', [id])).length) throw new ConflictException('Remove its schedules first.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM report_definitions WHERE id = ?', [id]);
      await audit(tx, actor, 'report.deleted', 'report_definition', id);
    });
    return { ok: true };
  }

  async clone(actor: Actor, id: string, name: string) {
    const source = await this.definition(actor, id);
    return this.create(actor, { name, sourceCode: source.source_code, columns: source.columns, filterText: source.filter_text, isTemplate: false, config: source.config });
  }

  async run(actor: Actor, id: string, q: z.infer<typeof RunQuery>) {
    const definition = await this.definition(actor, id);
    const entity = await loadEntity(this.db, actor, q.entityId);
    const spec = await this.spec(definition.source_code);
    const config: z.infer<typeof ReportConfig> = definition.config;
    const calculated = config.calculated.map((c) => ({ ...c, tree: parseExpression(c.expression, new Set(spec.numeric)) }));
    const numeric = [...spec.numeric, ...calculated.map((c) => c.key)];
    const scope = await this.scoped(q);

    // Companies: the one asked for, plus any the definition adds in for the same dates and currency.
    const others = [...new Set(config.entityIds.filter((e) => e !== q.entityId))];
    const scopes = [{ ...scope, name: entity.name as string }, ...await Promise.all(others.map((e) => matchingScope(this.db, actor, e, scope, entity.functional_currency)))];
    const load = async (list: { entityId: string; periodId: string; start: string; end: string }[]) => {
      const per = await Promise.all(list.map((s) => this.loader.rows(actor, definition.source_code, s)));
      const rows = per.length > 1 ? combine(per, spec.key!, spec.numeric) : per[0];
      return rows.map((r) => {
        const out: Record<string, any> = { ...r };
        for (const c of calculated) { const v = evaluate(c.tree, out); out[c.key] = v === null ? null : money(v); }
        return out;
      });
    };
    let rows = await load(scopes);
    let comparativeLabel: string | null = null;
    if (config.comparative) {
      const prior = await Promise.all(scopes.map((s) => comparativeScope(this.db, s.entityId, s, config.comparative!)));
      if (prior.some((p) => !p)) throw new UnprocessableEntityException('There is no comparative period for every company in this report.');
      comparativeLabel = `${prior[0]!.start} to ${prior[0]!.end}`;
      rows = compareRows(rows, await load(prior as any[]), spec.key!, numeric);
    }
    const numericAll = new Set([...numeric, ...numeric.flatMap((n) => [`${n}_cmp`, `${n}_change`]), 'line_count']);
    const needle = definition.filter_text?.toLowerCase();
    if (needle) rows = rows.filter((r) => definition.columns.some((c: string) => String(r[c] ?? '').toLowerCase().includes(needle)));
    rows = applyFilters(rows, config.filters, numericAll);
    if (config.groupBy) rows = groupRows(rows, config.groupBy, [...numericAll].filter((n) => n !== 'line_count' && definition.columns.includes(n)));
    rows = sortRows(rows, config.sort, numericAll);
    return {
      id, name: definition.name, source: spec.code, columns: definition.columns, labels: Object.fromEntries(calculated.map((c) => [c.key, c.label])),
      companies: scopes.map((s) => s.name), period: { start: scope.start, end: scope.end }, comparative_period: comparativeLabel, grouped_by: config.groupBy ?? null,
      rows: rows.map((r) => Object.fromEntries(definition.columns.map((c: string) => [c, r[c] ?? null]))),
      // Where each line opens (same order as rows); none for grouped lines, which have no single source.
      drill: rows.map((r) => (config.groupBy ? null : drillLink(spec.drill, r))),
    };
  }

  private asTable(columns: string[], rows: Record<string, any>[]) {
    // Drill-down links are for the screen; files carry the report's own columns only.
    return [columns, ...rows.map((r) => columns.map((c) => r[c]))];
  }

  /**
   * "About this report": the first sheet of every export, so a file read away from the app still says whose figures they
   * are, for which period and currency, when and by whom it was produced, and how complete the data behind it was. Each
   * line is read from the ledger and the mapping and calculation records; nothing here is a judgement made in the code.
   */
  private async about(actor: Actor, title: string, q: z.infer<typeof RunQuery>): Promise<Sheet> {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT name, start_date, end_date, status FROM accounting_periods WHERE id = ? AND entity_id = ?', [q.periodId, q.entityId]);
    if (!period) throw new NotFoundException('Period not found.');
    const stamp = (d: any) => (d instanceof Date ? d.toISOString() : String(d));
    const day = (d: any) => stamp(d).slice(0, 10);
    const [ledger] = await this.db.query(
      `SELECT COUNT(DISTINCT j.id) AS journals, COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit
       FROM journals j JOIN journal_lines l ON l.journal_id = j.id
       WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status = 'POSTED' AND j.journal_date <= ?`, [actor.tenantId, q.entityId, period.end_date],
    );
    const [waiting] = await this.db.query(
      `SELECT COUNT(*) AS n FROM journals WHERE tenant_id = ? AND entity_id = ? AND period_id = ? AND status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED')`,
      [actor.tenantId, q.entityId, q.periodId],
    );
    const [maps] = await this.db.query(`SELECT COUNT(*) AS n FROM statement_line_maps WHERE entity_id = ? AND review_status = 'PENDING_REVIEW'`, [q.entityId]);
    const [run] = await this.db.query(
      `SELECT status, basis, completed_at, started_at FROM financial_calculation_runs WHERE tenant_id = ? AND entity_id = ? AND period_id = ? ORDER BY started_at DESC LIMIT 1`,
      [actor.tenantId, q.entityId, q.periodId],
    );
    const debit = String(ledger.debit);
    const credit = String(ledger.credit);
    // Compared as the decimal strings MariaDB returns, so no rounding is introduced.
    const balanced = Number(ledger.journals) === 0 ? 'No posted journals up to the period end' : debit === credit ? `Balanced (debits ${debit} = credits ${credit})` : `NOT balanced (debits ${debit}, credits ${credit})`;
    const rows: unknown[][] = [
      ['About this report', ''],
      ['Report', title],
      ['Company', entity.name],
      ['Period', `${period.name} (${day(period.start_date)} to ${day(period.end_date)}), ${period.status === 'CLOSED' ? 'closed' : 'open'}`],
      ['Currency', `${entity.functional_currency} (all amounts; nothing is converted)`],
      ['Accounting standard', entity.accounting_standard],
      ['Generated at (UTC)', new Date().toISOString()],
      ['Generated by', actor.name],
      ['Source', 'Posted journals in the FinAI ledger; statement figures from the calculation engine'],
      ['Posted ledger', balanced],
      ['Journals in the period not yet posted (excluded)', String(waiting.n)],
      ['Uploaded lines with a suggested mapping awaiting confirmation', String(maps.n)],
      ['Latest calculation run for the period', run ? `${run.status}, ${run.basis} basis, ${stamp(run.completed_at ?? run.started_at)}` : 'None'],
      ['Disclosures', 'Figures are as recorded in the ledger at the time of export. A blank amount means no figure, not zero. This file is not an audit opinion.'],
    ];
    return { name: 'About this report', rows };
  }

  async export(actor: Actor, id: string, q: z.infer<typeof ExportQuery>, res: any) {
    await assertWithinLimit(this.db, actor.tenantId, 'exports');
    const report = await this.run(actor, id, q);
    await audit(this.db, actor, 'report.exported', 'report_definition', id, { format: q.format });
    await recordUsage(this.db, actor.tenantId, 'REPORT_EXPORTS', 1, { userId: actor.id, subjectType: 'report_definition', subjectId: id });
    this.send(res, report.name, [await this.about(actor, report.name, q), { name: report.name, rows: this.asTable(report.columns, report.rows) }], q.format);
  }

  private send(res: any, name: string, sheets: Sheet[], format: Format) {
    const file = name.replace(/[^\w.-]+/g, '-').slice(0, 80) || 'report';
    if (format === 'pptx') {
      res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
      res.setHeader('content-disposition', `attachment; filename="${file}.pptx"`);
      res.end(toPptx(name, sheets));
    } else if (format === 'pdf') {
      res.setHeader('content-type', 'application/pdf');
      res.setHeader('content-disposition', `attachment; filename="${file}.pdf"`);
      res.end(toPdf(name, sheets));
    } else if (format === 'xlsx') {
      res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('content-disposition', `attachment; filename="${file}.xlsx"`);
      res.end(toXlsx(sheets));
    } else {
      res.setHeader('content-type', 'text/csv; charset=utf-8');
      res.setHeader('content-disposition', `attachment; filename="${file}.csv"`);
      res.end(toCsv(sheets.flatMap((s) => [[s.name], ...s.rows, []])));
    }
  }

  packs(actor: Actor, entityId: string) {
    return loadEntity(this.db, actor, entityId).then(() => this.db.query(
      `SELECT p.id, p.title, p.status, p.created_at, p.finalised_at, ap.name AS period_name FROM report_packs p JOIN accounting_periods ap ON ap.id = p.period_id
       WHERE p.tenant_id = ? AND p.entity_id = ? ORDER BY p.created_at DESC LIMIT 100`, [actor.tenantId, entityId],
    ));
  }

  async createPack(actor: Actor, input: z.infer<typeof PackBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [period] = await this.db.query('SELECT id FROM accounting_periods WHERE id = ? AND entity_id = ?', [input.periodId, input.entityId]);
    if (!period) throw new NotFoundException('Period not found.');
    for (const s of input.sections) await this.assertSource(s);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO report_packs (id, tenant_id, entity_id, period_id, title, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.periodId, input.title, actor.id, timestamp()],
      );
      for (const [i, s] of input.sections.entries()) {
        await tx.run('INSERT INTO report_pack_sections (id, pack_id, sort_order, source_code, commentary) VALUES (?, ?, ?, ?, ?)', [crypto.randomUUID(), id, i + 1, s.sourceCode, s.commentary ?? null]);
      }
      await audit(tx, actor, 'report_pack.created', 'report_pack', id, { title: input.title });
    });
    return { id };
  }

  private async packRow(actor: Actor, id: string) {
    const [pack] = await this.db.query('SELECT * FROM report_packs WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!pack) throw new NotFoundException('Pack not found.');
    await loadEntity(this.db, actor, pack.entity_id);
    return pack;
  }

  async pack(actor: Actor, id: string): Promise<any> {
    const pack = await this.packRow(actor, id);
    const sections = await this.db.query(
      `SELECT s.id, s.source_code, s.commentary, r.label, r.columns_spec FROM report_pack_sections s JOIN report_sources r ON r.code = s.source_code WHERE s.pack_id = ? ORDER BY s.sort_order`, [id],
    );
    const q = { entityId: pack.entity_id, periodId: pack.period_id };
    return {
      ...pack,
      sections: await Promise.all(sections.map(async ({ columns_spec, ...s }) => {
        const columns = (columns_spec as string).split(',');
        return { ...s, columns, rows: (await this.rows(actor, s.source_code, q)).map((r) => Object.fromEntries(columns.map((c) => [c, r[c] ?? null]))) };
      })),
    };
  }

  async setCommentary(actor: Actor, packId: string, sectionId: string, commentary: string | null) {
    const pack = await this.packRow(actor, packId);
    if (pack.status === 'FINAL') throw new ConflictException('A final pack cannot change.');
    const changed = await this.db.run('UPDATE report_pack_sections SET commentary = ? WHERE id = ? AND pack_id = ?', [commentary, sectionId, packId]);
    if (!changed) throw new NotFoundException('Section not found.');
    await audit(this.db, actor, 'report_pack.commentary', 'report_pack', packId, { sectionId });
    return { ok: true };
  }

  async finalise(actor: Actor, id: string) {
    await this.packRow(actor, id);
    const changed = await this.db.run(`UPDATE report_packs SET status = 'FINAL', finalised_at = ? WHERE id = ? AND status = 'DRAFT'`, [timestamp(), id]);
    if (!changed) throw new ConflictException('This pack is already final.');
    await audit(this.db, actor, 'report_pack.finalised', 'report_pack', id);
    return { ok: true };
  }

  async exportPack(actor: Actor, id: string, format: Format, res: any) {
    await assertWithinLimit(this.db, actor.tenantId, 'exports');
    const pack = await this.pack(actor, id);
    await audit(this.db, actor, 'report_pack.exported', 'report_pack', id, { format });
    await recordUsage(this.db, actor.tenantId, 'REPORT_EXPORTS', 1, { userId: actor.id, subjectType: 'report_pack', subjectId: id });
    const about = await this.about(actor, pack.title, { entityId: pack.entity_id, periodId: pack.period_id });
    if (pack.status !== 'FINAL') about.rows.splice(2, 0, ['Pack status', 'DRAFT: not finalised']);
    this.send(res, pack.title, [about, ...pack.sections.map((s: any) => ({
      name: s.label,
      rows: [...(s.commentary ? [[s.commentary], []] : []), ...this.asTable(s.columns, s.rows)],
    }))], format);
  }

  schedules(actor: Actor) {
    return this.db.query(
      `SELECT s.id, s.frequency_code, s.recipients, s.next_run_on, s.is_active, s.created_at, s.last_run_at, s.last_status, s.last_detail, d.name AS report_name, e.name AS entity_name, f.label AS frequency_label
       FROM report_schedules s JOIN report_definitions d ON d.id = s.definition_id JOIN legal_entities e ON e.id = s.entity_id
       JOIN report_schedule_frequencies f ON f.code = s.frequency_code WHERE s.tenant_id = ? ORDER BY s.next_run_on`, [actor.tenantId],
    );
  }

  async createSchedule(actor: Actor, input: z.infer<typeof ScheduleBody>) {
    await this.definition(actor, input.definitionId);
    await loadEntity(this.db, actor, input.entityId);
    if (!(await this.db.query('SELECT code FROM report_schedule_frequencies WHERE code = ?', [input.frequencyCode])).length) throw new UnprocessableEntityException('Unknown frequency.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO report_schedules (id, tenant_id, definition_id, entity_id, frequency_code, recipients, next_run_on, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.definitionId, input.entityId, input.frequencyCode, input.recipients, input.nextRunOn, actor.id, timestamp()],
      );
      await audit(tx, actor, 'report_schedule.created', 'report_schedule', id, input);
    });
    return { id };
  }

  async updateSchedule(actor: Actor, id: string, isActive: boolean) {
    const changed = await this.db.query('SELECT id FROM report_schedules WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!changed.length) throw new NotFoundException('Schedule not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE report_schedules SET is_active = ? WHERE id = ?', [isActive, id]);
      await audit(tx, actor, 'report_schedule.updated', 'report_schedule', id, { isActive });
    });
    return { ok: true };
  }
}

@Controller('report-builder')
export class ReportBuilderController {
  constructor(@Inject(ReportBuilderService) private builder: ReportBuilderService) {}

  @Get('sources') @RequirePermission('reports.read')
  sources() { return this.builder.sources(); }

  @Get('definitions') @RequirePermission('reports.read')
  definitions(@CurrentActor() actor: Actor) { return this.builder.definitions(actor); }

  @Post('definitions') @RequirePermission('reports.build')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.builder.create(actor, parse(DefinitionBody, body)); }

  @Patch('definitions/:id') @RequirePermission('reports.build')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) { return this.builder.update(actor, id, parse(DefinitionBody, body)); }

  @Delete('definitions/:id') @RequirePermission('reports.build')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.builder.remove(actor, id); }

  @Post('definitions/:id/clone') @RequirePermission('reports.build')
  clone(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) { return this.builder.clone(actor, id, parse(CloneBody, body).name); }

  @Get('definitions/:id/run') @RequirePermission('reports.read')
  run(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: unknown) { return this.builder.run(actor, id, parse(RunQuery, query)); }

  @Get('definitions/:id/export') @RequirePermission('reports.read')
  export(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: unknown, @Res() res: any) { return this.builder.export(actor, id, parse(ExportQuery, query), res); }

  @Get('packs') @RequirePermission('reports.read')
  packs(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) { return this.builder.packs(actor, entityId); }

  @Post('packs') @RequirePermission('reports.build')
  createPack(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.builder.createPack(actor, parse(PackBody, body)); }

  @Get('packs/:id') @RequirePermission('reports.read')
  pack(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.builder.pack(actor, id); }

  @Patch('packs/:id/sections/:sectionId') @RequirePermission('reports.build')
  commentary(@CurrentActor() actor: Actor, @Param('id') id: string, @Param('sectionId') sectionId: string, @Body() body: unknown) {
    return this.builder.setCommentary(actor, id, sectionId, parse(CommentaryBody, body).commentary);
  }

  @Post('packs/:id/finalise') @HttpCode(200) @RequirePermission('reports.build')
  finalise(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.builder.finalise(actor, id); }

  @Get('packs/:id/export') @RequirePermission('reports.read')
  exportPack(@CurrentActor() actor: Actor, @Param('id') id: string, @Query('format') format: string, @Res() res: any) {
    return this.builder.exportPack(actor, id, (FORMATS as readonly string[]).includes(format) ? format as Format : 'xlsx', res);
  }

  @Get('schedules') @RequirePermission('reports.read')
  schedules(@CurrentActor() actor: Actor) { return this.builder.schedules(actor); }

  @Post('schedules') @RequirePermission('reports.build')
  createSchedule(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.builder.createSchedule(actor, parse(ScheduleBody, body)); }

  @Patch('schedules/:id') @RequirePermission('reports.build')
  updateSchedule(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) { return this.builder.updateSchedule(actor, id, parse(SchedulePatch, body).isActive); }
}
