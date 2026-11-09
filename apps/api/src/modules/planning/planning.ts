import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, type Queryable, type Row, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit, canAccessEntity, loadEntity } from '../../ledger/entities.js';

const signedAmount = z.string().regex(/^-?\d{1,15}(\.\d{1,4})?$/, 'Use an amount with up to 4 decimals');
const assumptionValue = z.string().regex(/^-?\d{1,15}(\.\d{1,8})?$/, 'Use a number with up to 8 decimals');
const month = z.string().regex(/^\d{4}-\d{2}-01$/, 'Use the first day of a month');
const percent = z.string().regex(/^-?\d{1,4}(\.\d{1,4})?$/, 'Use a percentage with up to 4 decimals');
const code = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,31}$/, 'Use letters, digits and underscores').transform((v) => v.toUpperCase());

const VersionBody = z.object({
  entityId: z.string().min(1),
  kind: z.string().min(1).max(16),
  name: z.string().trim().min(1).max(120),
  notes: z.string().max(500).optional().nullable(),
  fiscalYear: z.coerce.number().int().min(1900).max(2999).optional(),
  startMonth: month.optional(),
  months: z.coerce.number().int().min(1).max(60).optional(),
  isRolling: z.boolean().default(false),
});
const VersionPatch = z.object({ name: z.string().trim().min(1).max(120).optional(), notes: z.string().max(500).optional().nullable() });
const CopyBody = z.object({ name: z.string().trim().min(1).max(120) });
const ReasonBody = z.object({ reason: z.string().trim().min(1).max(500) });
const LinesBody = z.object({
  lines: z.array(z.object({
    accountId: z.string().min(1),
    periodStart: month,
    dimensionId: z.string().optional().nullable(),
    /** Null removes the cell. */
    amount: signedAmount.nullable(),
  })).min(1).max(5000),
});
const AssumptionBody = z.object({
  code,
  name: z.string().trim().min(1).max(120),
  unit: z.string().max(24).optional().nullable(),
  value: assumptionValue,
  basis: z.string().max(255).optional().nullable(),
  byPeriod: z.record(month, assumptionValue).default({}),
});
const AssumptionPatch = patchOf(AssumptionBody.omit({ code: true, byPeriod: true })).extend({ byPeriod: z.record(month, assumptionValue).optional() });
const DriverBody = z.object({
  name: z.string().trim().min(1).max(120),
  accountId: z.string().min(1),
  dimensionId: z.string().optional().nullable(),
  formula: z.string().trim().min(1).max(255),
});
const MethodFields = {
  method: z.string().min(1).max(24),
  window: z.coerce.number().int().min(1).max(120).optional().nullable(),
  confidence: z.coerce.number().int().optional().nullable(),
};
const StatisticalBody = z.object({
  ...MethodFields,
  view: z.string().max(16).optional().nullable(),
  accountIds: z.array(z.string().min(1)).max(500).optional(),
  onlyEmpty: z.boolean().default(false),
});
const PreviewBody = z.object({
  ...MethodFields, entityId: z.string().min(1), accountId: z.string().min(1), startMonth: month, horizon: z.coerce.number().int().min(1).max(60),
});
const RollBody = z.object({
  name: z.string().trim().min(1).max(120),
  step: z.coerce.number().int().min(1).max(12).default(1),
  method: z.string().min(1).max(24).optional().nullable(),
  window: MethodFields.window,
  confidence: MethodFields.confidence,
});
const ScenarioBody = z.object({
  entityId: z.string().min(1),
  baseVersionId: z.string().min(1),
  typeCode: z.string().min(1).max(16),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).optional().nullable(),
  adjustments: z.array(z.object({
    viewCode: z.string().max(16).optional().nullable(),
    accountId: z.string().optional().nullable(),
    percent,
    note: z.string().max(255).optional().nullable(),
  }).refine((a) => Boolean(a.viewCode) !== Boolean(a.accountId), 'Name a view or an account, not both.')).max(100).default([]),
  assumptions: z.array(z.object({ code, value: assumptionValue })).max(100).default([]),
});
const TagBody = z.object({ accountId: z.string().min(1), tagged: z.boolean() });
const BUCKETS = ['MONTH', 'QUARTER', 'YEAR'] as const;
const GridQuery = z.object({
  view: z.string().max(16).optional(),
  bucket: z.enum(BUCKETS).default('MONTH'),
  /** "all" adds every dimension together, "none" is the untagged lines, anything else is a dimension id. */
  dimensionId: z.string().default('all'),
});
const AnalysisQuery = GridQuery.extend({ through: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/).optional() });

type Bucket = (typeof BUCKETS)[number];
type Version = Record<string, any>;

const pad = (n: number) => String(n).padStart(2, '0');
export const addMonths = (start: string, count: number) => {
  const total = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7)) - 1 + count;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}-01`;
};
const monthList = (start: string, months: number) => Array.from({ length: months }, (_, i) => addMonths(start, i));
const keyOf = (accountId: string, period: string) => `${accountId}|${period}`;

/** Fiscal year of a month, numbered by the calendar year it starts in, matching how periods are generated. */
function fiscalPosition(period: string, startMonth: number) {
  const year = Number(period.slice(0, 4));
  const calendar = Number(period.slice(5, 7));
  return { year: calendar >= startMonth ? year : year - 1, index: (calendar - startMonth + 12) % 12 };
}

function bucketLabel(period: string, kind: Bucket, startMonth: number) {
  if (kind === 'MONTH') return period.slice(0, 7);
  const { year, index } = fiscalPosition(period, startMonth);
  return kind === 'YEAR' ? `FY${year}` : `FY${year} Q${Math.floor(index / 3) + 1}`;
}

const ACCOUNT_CLASS = `
  SELECT a.id, a.code, a.name, a.is_active, s.account_type, s.section, s.normal_side, s.statement, s.label AS subtype_label, s.sort_order,
    COALESCE(ds.higher_is_favourable, dt.higher_is_favourable) AS higher_is_favourable
  FROM accounts a JOIN account_subtypes s ON s.code = a.subtype
  JOIN plan_variance_directions dt ON dt.account_type = s.account_type AND dt.subtype = '*'
  LEFT JOIN plan_variance_directions ds ON ds.account_type = s.account_type AND ds.subtype = a.subtype
  WHERE a.tenant_id = ?`;
const IN_VIEW = `AND EXISTS (SELECT 1 FROM plan_view_rules r WHERE r.view_code = ? AND (
    (r.match_kind = 'ACCOUNT_TYPE' AND r.match_value = s.account_type)
    OR (r.match_kind = 'SECTION' AND r.match_value = s.section)
    OR (r.match_kind = 'SUBTYPE' AND r.match_value = a.subtype)
    OR (r.match_kind = 'CASH_FLOW_TAG' AND r.match_value = a.cash_flow_tag)
    OR (r.match_kind = 'TAGGED' AND EXISTS (SELECT 1 FROM plan_account_tags t WHERE t.tenant_id = a.tenant_id AND t.account_id = a.id AND t.view_code = r.view_code))))`;

@Injectable()
export class PlanningService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient) {}

  async reference() {
    const [kinds, statuses, sources, methods, confidence, scenarioTypes, views] = await Promise.all([
      this.db.query('SELECT code, label, plan_label FROM plan_version_kinds ORDER BY sort_order'),
      this.db.query('SELECT code, label, is_editable, is_final FROM plan_version_statuses ORDER BY sort_order'),
      this.db.query('SELECT code, label, is_assumption FROM plan_line_sources ORDER BY sort_order'),
      this.db.query('SELECT code, label, description, formula, supports_interval, uses_window, window_label, default_window, min_history FROM plan_forecast_methods ORDER BY sort_order'),
      this.db.query('SELECT percent, is_default FROM plan_confidence_levels ORDER BY percent'),
      this.db.query('SELECT code, label FROM plan_scenario_types ORDER BY sort_order'),
      this.db.query(`SELECT v.code, v.label, v.description,
          EXISTS (SELECT 1 FROM plan_view_rules r WHERE r.view_code = v.code AND r.match_kind = 'TAGGED') AS uses_tags
        FROM plan_views v ORDER BY v.sort_order`),
    ]);
    return { kinds, statuses, sources, methods, confidence, scenarioTypes, views };
  }

  // ---- Versions ----

  async list(actor: Actor, entityId: string, kind?: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT v.id, v.kind, v.plan_year, v.version_no, v.name, v.notes, v.start_month, v.months, v.is_rolling, v.status, v.rejection_reason, v.based_on_id,
         v.created_at, v.updated_at, k.plan_label, s.label AS status_label, s.is_editable, u.name AS created_by_name, a.name AS approved_by_name,
         (SELECT COUNT(*) FROM plan_lines l WHERE l.version_id = v.id) AS line_count
       FROM plan_versions v JOIN plan_version_kinds k ON k.code = v.kind JOIN plan_version_statuses s ON s.code = v.status
       JOIN users u ON u.id = v.created_by LEFT JOIN users a ON a.id = v.approved_by
       WHERE v.tenant_id = ? AND v.entity_id = ? ${kind ? 'AND v.kind = ?' : ''}
       ORDER BY v.plan_year DESC, v.kind, v.version_no DESC LIMIT 500`,
      [actor.tenantId, entityId, ...(kind ? [kind] : [])],
    );
  }

  private async load(actor: Actor, id: string): Promise<Version> {
    const [version] = await this.db.query(
      `SELECT v.*, k.plan_label, k.label AS kind_label, s.label AS status_label, s.is_editable
       FROM plan_versions v JOIN plan_version_kinds k ON k.code = v.kind JOIN plan_version_statuses s ON s.code = v.status
       WHERE v.id = ? AND v.tenant_id = ?`,
      [id, actor.tenantId],
    );
    if (!version || !canAccessEntity(actor, version.entity_id)) throw new NotFoundException('Plan version not found.');
    return version;
  }

  /** Holds the row until commit, so a submit cannot slip past an edit in progress. */
  private async lockDraft(tx: Queryable, id: string) {
    const [row] = await tx.query('SELECT status FROM plan_versions WHERE id = ? FOR UPDATE', [id]);
    if (row.status !== 'DRAFT') throw new ConflictException(`This version is ${row.status}. Only a draft can be changed.`);
    await tx.run('UPDATE plan_versions SET updated_at = ? WHERE id = ?', [timestamp(), id]);
  }

  async get(actor: Actor, id: string): Promise<any> {
    const version = await this.load(actor, id);
    const [assumptions, drivers, runs, people] = await Promise.all([
      this.assumptions(id),
      this.db.query(
        `SELECT d.id, d.name, d.formula, d.account_id, d.dimension_id, a.code AS account_code, a.name AS account_name, x.name AS dimension_name
         FROM plan_drivers d JOIN accounts a ON a.id = d.account_id LEFT JOIN dimensions x ON x.id = d.dimension_id WHERE d.version_id = ? ORDER BY a.code`,
        [id],
      ),
      this.db.query(
        `SELECT r.id, r.method_code, m.label AS method_label, m.formula, r.window_months, r.confidence, r.history_from, r.history_to, r.created_at
         FROM plan_forecast_runs r JOIN plan_forecast_methods m ON m.code = r.method_code WHERE r.version_id = ? ORDER BY r.created_at DESC`,
        [id],
      ),
      this.db.query('SELECT id, name FROM users WHERE id IN (?)', [[version.created_by, version.submitted_by, version.approved_by, version.locked_by].filter(Boolean)]),
    ]);
    const name = (user: string | null) => people.find((p) => p.id === user)?.name ?? null;
    return {
      ...version, assumptions, drivers, runs, created_by_name: name(version.created_by), submitted_by_name: name(version.submitted_by),
      approved_by_name: name(version.approved_by), locked_by_name: name(version.locked_by), periods: monthList(version.start_month, version.months),
    };
  }

  private async assumptions(versionId: string): Promise<Row[]> {
    const rows = await this.db.query('SELECT id, code, name, unit, value, basis FROM plan_assumptions WHERE version_id = ? ORDER BY code', [versionId]);
    const values = await this.db.query(
      'SELECT v.assumption_id, v.period_start, v.value FROM plan_assumption_values v JOIN plan_assumptions a ON a.id = v.assumption_id WHERE a.version_id = ? ORDER BY v.period_start',
      [versionId],
    );
    return rows.map((r) => ({ ...r, by_period: Object.fromEntries(values.filter((v) => v.assumption_id === r.id).map((v) => [v.period_start, v.value])) }));
  }

  private async insertVersion(tx: Queryable, actor: Actor, row: {
    entityId: string; kind: string; planYear: number; name: string; notes: string | null; start: string; months: number; rolling: boolean; basedOn: string | null;
  }) {
    const [taken] = await tx.query('SELECT id FROM plan_versions WHERE entity_id = ? AND kind = ? AND name = ?', [row.entityId, row.kind, row.name]);
    if (taken) throw new ConflictException(`${row.name} already exists.`);
    const [{ last }] = await tx.query(
      'SELECT COALESCE(MAX(version_no), 0) AS last FROM plan_versions WHERE entity_id = ? AND kind = ? AND plan_year = ?', [row.entityId, row.kind, row.planYear],
    );
    const id = crypto.randomUUID();
    const now = timestamp();
    await tx.run(
      `INSERT INTO plan_versions (id, tenant_id, entity_id, kind, plan_year, version_no, name, notes, start_month, months, is_rolling, based_on_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, actor.tenantId, row.entityId, row.kind, row.planYear, Number(last) + 1, row.name, row.notes, row.start, row.months, row.rolling, row.basedOn, actor.id, now, now],
    );
    return id;
  }

  async create(actor: Actor, input: z.infer<typeof VersionBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const [kind] = await this.db.query('SELECT code FROM plan_version_kinds WHERE code = ?', [input.kind]);
    if (!kind) throw new UnprocessableEntityException('Unknown plan kind.');
    let start: string;
    let months: number;
    let planYear: number;
    if (input.kind === 'BUDGET') {
      if (!input.fiscalYear) throw new UnprocessableEntityException('Choose the fiscal year of this budget.');
      planYear = input.fiscalYear;
      start = `${planYear}-${pad(entity.fiscal_year_start_month)}-01`;
      months = 12;
      const [found] = await this.db.query(
        'SELECT COUNT(*) AS total FROM accounting_periods WHERE entity_id = ? AND start_date >= ? AND start_date < ?', [input.entityId, start, addMonths(start, months)],
      );
      if (Number(found.total) !== months) throw new UnprocessableEntityException(`Generate the periods of fiscal ${planYear} before budgeting it.`);
    } else {
      if (!input.startMonth || !input.months) throw new UnprocessableEntityException('Choose the first month and length of this forecast.');
      start = input.startMonth;
      months = input.months;
      planYear = fiscalPosition(start, entity.fiscal_year_start_month).year;
    }
    const id = await this.db.tx(async (tx) => {
      const created = await this.insertVersion(tx, actor, {
        entityId: input.entityId, kind: input.kind, planYear, name: input.name, notes: input.notes ?? null, start, months, rolling: input.isRolling, basedOn: null,
      });
      await audit(tx, actor, 'planning.version_created', 'plan_version', created, { kind: input.kind, name: input.name, planYear });
      return created;
    });
    return { id };
  }

  async update(actor: Actor, id: string, input: z.infer<typeof VersionPatch>) {
    const version = await this.load(actor, id);
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, id);
      await tx.run('UPDATE plan_versions SET name = ?, notes = ? WHERE id = ?', [input.name ?? version.name, input.notes === undefined ? version.notes : input.notes, id]);
      await audit(tx, actor, 'planning.version_updated', 'plan_version', id, input);
    });
    return { ok: true };
  }

  async remove(actor: Actor, id: string) {
    await this.load(actor, id);
    const [used] = await this.db.query('SELECT name FROM plan_scenarios WHERE base_version_id = ? LIMIT 1', [id]);
    if (used) throw new ConflictException(`Scenario ${used.name} is built on this version.`);
    const [child] = await this.db.query('SELECT name FROM plan_versions WHERE based_on_id = ? LIMIT 1', [id]);
    if (child) throw new ConflictException(`${child.name} was built from this version.`);
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, id);
      await tx.run('DELETE FROM plan_lines WHERE version_id = ?', [id]);
      await tx.run('DELETE FROM plan_forecast_runs WHERE version_id = ?', [id]);
      await tx.run('DELETE FROM plan_drivers WHERE version_id = ?', [id]);
      await tx.run('DELETE v FROM plan_assumption_values v JOIN plan_assumptions a ON a.id = v.assumption_id WHERE a.version_id = ?', [id]);
      await tx.run('DELETE FROM plan_assumptions WHERE version_id = ?', [id]);
      await tx.run('DELETE FROM plan_versions WHERE id = ?', [id]);
      await audit(tx, actor, 'planning.version_deleted', 'plan_version', id);
    });
    return { ok: true };
  }

  /** Copies assumptions, drivers and the lines that fall inside the new version's months. */
  private async copyContent(tx: Queryable, fromId: string, toId: string, months: string[]) {
    const assumptions = await tx.query('SELECT * FROM plan_assumptions WHERE version_id = ?', [fromId]);
    for (const a of assumptions) {
      const id = crypto.randomUUID();
      await tx.run('INSERT INTO plan_assumptions (id, version_id, code, name, unit, value, basis) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, toId, a.code, a.name, a.unit, a.value, a.basis]);
      await tx.run('INSERT INTO plan_assumption_values (assumption_id, period_start, value) SELECT ?, period_start, value FROM plan_assumption_values WHERE assumption_id = ?', [id, a.id]);
    }
    const drivers = new Map<string, string>();
    for (const d of await tx.query('SELECT * FROM plan_drivers WHERE version_id = ?', [fromId])) {
      const id = crypto.randomUUID();
      drivers.set(d.id, id);
      await tx.run('INSERT INTO plan_drivers (id, version_id, name, account_id, dimension_id, formula) VALUES (?, ?, ?, ?, ?, ?)', [id, toId, d.name, d.account_id, d.dimension_id, d.formula]);
    }
    const lines = await tx.query('SELECT * FROM plan_lines WHERE version_id = ? AND period_start IN (?)', [fromId, months]);
    for (const l of lines) {
      await tx.run(
        `INSERT INTO plan_lines (id, tenant_id, version_id, account_id, dimension_id, period_start, amount, lower_bound, upper_bound, source_code, driver_id, trace)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), l.tenant_id, toId, l.account_id, l.dimension_id, l.period_start, l.amount, l.lower_bound, l.upper_bound, l.source_code,
          l.driver_id ? drivers.get(l.driver_id) ?? null : null, l.trace],
      );
    }
    return lines.length;
  }

  async copy(actor: Actor, id: string, input: z.infer<typeof CopyBody>) {
    const from = await this.load(actor, id);
    const created = await this.db.tx(async (tx) => {
      const newId = await this.insertVersion(tx, actor, {
        entityId: from.entity_id, kind: from.kind, planYear: from.plan_year, name: input.name, notes: from.notes, start: from.start_month, months: from.months,
        rolling: Boolean(from.is_rolling), basedOn: id,
      });
      await this.copyContent(tx, id, newId, monthList(from.start_month, from.months));
      await audit(tx, actor, 'planning.version_copied', 'plan_version', newId, { from: id });
      return newId;
    });
    return { id: created };
  }

  /** The next rolling forecast keeps the horizon and moves on. Overlapping months carry over; new months stay empty unless a method fills them. */
  async roll(actor: Actor, id: string, input: z.infer<typeof RollBody>) {
    const from = await this.load(actor, id);
    if (from.kind !== 'FORECAST') throw new UnprocessableEntityException('Only a forecast can be rolled forward.');
    const entity = await loadEntity(this.db, actor, from.entity_id);
    const start = addMonths(from.start_month, input.step);
    const months = monthList(start, from.months);
    const created = await this.db.tx(async (tx) => {
      const newId = await this.insertVersion(tx, actor, {
        entityId: from.entity_id, kind: 'FORECAST', planYear: fiscalPosition(start, entity.fiscal_year_start_month).year, name: input.name, notes: from.notes,
        start, months: from.months, rolling: true, basedOn: id,
      });
      await this.copyContent(tx, id, newId, months);
      await audit(tx, actor, 'planning.version_rolled', 'plan_version', newId, { from: id, step: input.step });
      return newId;
    });
    if (!input.method) return { id: created, statistical: null };
    const accounts = await this.db.query('SELECT DISTINCT account_id FROM plan_lines WHERE version_id = ?', [id]);
    const statistical = await this.statistical(actor, created, {
      method: input.method, window: input.window, confidence: input.confidence, accountIds: accounts.map((a) => a.account_id), onlyEmpty: true, view: null,
    });
    return { id: created, statistical };
  }

  async submit(actor: Actor, id: string) {
    const version = await this.load(actor, id);
    if (version.status !== 'DRAFT') throw new ConflictException(`This version is ${version.status}, not DRAFT.`);
    const [lines] = await this.db.query('SELECT COUNT(*) AS total FROM plan_lines WHERE version_id = ?', [id]);
    if (Number(lines.total) === 0) throw new UnprocessableEntityException('Add figures before submitting this version.');
    await this.db.tx(async (tx) => {
      const changed = await tx.run(
        `UPDATE plan_versions SET status = 'SUBMITTED', submitted_by = ?, submitted_at = ?, rejection_reason = NULL, updated_at = ? WHERE id = ? AND status = 'DRAFT'`,
        [actor.id, timestamp(), timestamp(), id],
      );
      if (!changed) throw new ConflictException('The version changed. Reload and try again.');
      await audit(tx, actor, 'planning.version_submitted', 'plan_version', id);
    });
    return this.get(actor, id);
  }

  async approve(actor: Actor, id: string) {
    const version = await this.load(actor, id);
    if (version.status !== 'SUBMITTED') throw new ConflictException(`This version is ${version.status}, not SUBMITTED.`);
    if (version.created_by === actor.id || version.submitted_by === actor.id) throw new ForbiddenException('A second person must approve this version.');
    await this.db.tx(async (tx) => {
      const changed = await tx.run(
        `UPDATE plan_versions SET status = 'APPROVED', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ? AND status = 'SUBMITTED'`,
        [actor.id, timestamp(), timestamp(), id],
      );
      if (!changed) throw new ConflictException('The version changed. Reload and try again.');
      await audit(tx, actor, 'planning.version_approved', 'plan_version', id);
    });
    return this.get(actor, id);
  }

  async reject(actor: Actor, id: string, input: z.infer<typeof ReasonBody>) {
    const version = await this.load(actor, id);
    if (version.status !== 'SUBMITTED') throw new ConflictException(`This version is ${version.status}, not SUBMITTED.`);
    await this.db.tx(async (tx) => {
      const changed = await tx.run(
        `UPDATE plan_versions SET status = 'DRAFT', submitted_by = NULL, submitted_at = NULL, rejection_reason = ?, updated_at = ? WHERE id = ? AND status = 'SUBMITTED'`,
        [input.reason, timestamp(), id],
      );
      if (!changed) throw new ConflictException('The version changed. Reload and try again.');
      await audit(tx, actor, 'planning.version_rejected', 'plan_version', id, input);
    });
    return this.get(actor, id);
  }

  async lock(actor: Actor, id: string) {
    const version = await this.load(actor, id);
    if (version.status !== 'APPROVED') throw new ConflictException(`This version is ${version.status}, not APPROVED.`);
    await this.db.tx(async (tx) => {
      const changed = await tx.run(`UPDATE plan_versions SET status = 'LOCKED', locked_by = ?, locked_at = ?, updated_at = ? WHERE id = ? AND status = 'APPROVED'`, [actor.id, timestamp(), timestamp(), id]);
      if (!changed) throw new ConflictException('The version changed. Reload and try again.');
      await audit(tx, actor, 'planning.version_locked', 'plan_version', id);
    });
    return this.get(actor, id);
  }

  // ---- Views and grid ----

  private async accounts(actor: Actor, view?: string | null) {
    if (view) {
      const [known] = await this.db.query('SELECT code FROM plan_views WHERE code = ?', [view]);
      if (!known) throw new UnprocessableEntityException('Unknown budget view.');
    }
    return this.db.query(`${ACCOUNT_CLASS} ${view ? IN_VIEW : ''} ORDER BY a.code`, [actor.tenantId, ...(view ? [view] : [])]);
  }

  private dimensionClause(dimensionId: string, column = 'l.dimension_id') {
    if (dimensionId === 'all') return { sql: '', args: [] as string[] };
    if (dimensionId === 'none') return { sql: `AND ${column} IS NULL`, args: [] as string[] };
    return { sql: `AND ${column} = ?`, args: [dimensionId] };
  }

  private async checkDimension(actor: Actor, dimensionId: string | null | undefined) {
    if (!dimensionId || dimensionId === 'all' || dimensionId === 'none') return;
    const [row] = await this.db.query('SELECT id FROM dimensions WHERE id = ? AND tenant_id = ?', [dimensionId, actor.tenantId]);
    if (!row) throw new UnprocessableEntityException('This dimension is not available.');
  }

  async grid(actor: Actor, id: string, query: z.infer<typeof GridQuery>) {
    const version = await this.load(actor, id);
    const entity = await loadEntity(this.db, actor, version.entity_id);
    await this.checkDimension(actor, query.dimensionId);
    const dimension = this.dimensionClause(query.dimensionId);
    const lines = await this.db.query(
      `SELECT l.account_id, l.dimension_id, l.period_start, l.amount, l.lower_bound, l.upper_bound, l.source_code, l.trace, s.label AS source_label, s.is_assumption
       FROM plan_lines l JOIN plan_line_sources s ON s.code = l.source_code WHERE l.version_id = ? ${dimension.sql}`,
      [id, ...dimension.args],
    );
    const all = await this.accounts(actor, query.view);
    const used = new Set(lines.map((l) => l.account_id));
    const rows = query.view ? all : all.filter((a) => used.has(a.id));
    const inScope = new Set(rows.map((a) => a.id));
    const periods = monthList(version.start_month, version.months);
    const label = (period: string) => bucketLabel(period, query.bucket, entity.fiscal_year_start_month);
    const buckets = [...new Set(periods.map(label))];
    const computed = await this.calc.call('/v1/planning/grid', {
      buckets, keys: rows.map((a) => a.id),
      cells: lines.filter((l) => inScope.has(l.account_id)).map((l) => ({ key: l.account_id, bucket: label(l.period_start), amount: l.amount })),
    });
    const detail: Record<string, any> = {};
    if (query.dimensionId !== 'all') {
      for (const l of lines) {
        detail[keyOf(l.account_id, l.period_start)] = {
          source: l.source_code, source_label: l.source_label, is_assumption: Boolean(l.is_assumption), trace: l.trace, lower: l.lower_bound, upper: l.upper_bound,
        };
      }
    }
    const byId = new Map(rows.map((a) => [a.id, a]));
    return {
      version: this.summary(version), bucket: query.bucket, buckets, periods, editable: query.bucket === 'MONTH' && query.dimensionId !== 'all' && Boolean(version.is_editable),
      rows: computed.rows.map((r: any) => {
        const account = byId.get(r.key)!;
        return { account_id: r.key, code: account.code, name: account.name, cells: r.cells, total: r.total };
      }),
      totals: computed.totals, total: computed.total, detail,
    };
  }

  private summary(version: Version) {
    return {
      id: version.id, name: version.name, kind: version.kind, status: version.status, status_label: version.status_label, plan_label: version.plan_label,
      plan_year: version.plan_year, start_month: version.start_month, months: version.months,
    };
  }

  private async checkAccounts(actor: Actor, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const found = await this.db.query('SELECT id FROM accounts WHERE tenant_id = ? AND is_active = 1 AND id IN (?)', [actor.tenantId, unique]);
    if (found.length !== unique.length) throw new UnprocessableEntityException('One or more accounts are not available.');
  }

  private async upsert(tx: Queryable, tenantId: string, versionId: string, line: {
    accountId: string; dimensionId: string | null; period: string; amount: string; source: string; driverId?: string | null; runId?: string | null;
    trace?: string | null; lower?: string | null; upper?: string | null;
  }) {
    await tx.run(
      `INSERT INTO plan_lines (id, tenant_id, version_id, account_id, dimension_id, period_start, amount, lower_bound, upper_bound, source_code, driver_id, run_id, trace)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE amount = VALUES(amount), lower_bound = VALUES(lower_bound), upper_bound = VALUES(upper_bound), source_code = VALUES(source_code),
         driver_id = VALUES(driver_id), run_id = VALUES(run_id), trace = VALUES(trace)`,
      [crypto.randomUUID(), tenantId, versionId, line.accountId, line.dimensionId, line.period, line.amount, line.lower ?? null, line.upper ?? null, line.source,
        line.driverId ?? null, line.runId ?? null, line.trace?.slice(0, 600) ?? null],
    );
  }

  async saveLines(actor: Actor, id: string, input: z.infer<typeof LinesBody>) {
    const version = await this.load(actor, id);
    const periods = new Set(monthList(version.start_month, version.months));
    if (input.lines.some((l) => !periods.has(l.periodStart))) throw new UnprocessableEntityException('A line falls outside the months of this version.');
    await this.checkAccounts(actor, input.lines.map((l) => l.accountId));
    for (const dimension of new Set(input.lines.map((l) => l.dimensionId ?? null))) await this.checkDimension(actor, dimension);
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, id);
      for (const line of input.lines) {
        if (line.amount === null) {
          await tx.run(
            `DELETE FROM plan_lines WHERE version_id = ? AND account_id = ? AND period_start = ? AND dimension_key = ?`,
            [id, line.accountId, line.periodStart, line.dimensionId ?? ''],
          );
        } else {
          await this.upsert(tx, actor.tenantId, id, { accountId: line.accountId, dimensionId: line.dimensionId ?? null, period: line.periodStart, amount: line.amount, source: 'MANUAL' });
        }
      }
      await audit(tx, actor, 'planning.lines_saved', 'plan_version', id, { lines: input.lines.length });
    });
    return { saved: input.lines.length };
  }

  // ---- Assumptions and drivers ----

  private async loadAssumption(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT * FROM plan_assumptions WHERE id = ?', [id]);
    if (!row) throw new NotFoundException('Assumption not found.');
    await this.load(actor, row.version_id).catch(() => { throw new NotFoundException('Assumption not found.'); });
    return row;
  }

  private async saveValues(tx: Queryable, id: string, values: Record<string, string>) {
    await tx.run('DELETE FROM plan_assumption_values WHERE assumption_id = ?', [id]);
    for (const [period, value] of Object.entries(values)) {
      await tx.run('INSERT INTO plan_assumption_values (assumption_id, period_start, value) VALUES (?, ?, ?)', [id, period, value]);
    }
  }

  private checkPeriods(version: Version, values: Record<string, string> | undefined) {
    const periods = new Set(monthList(version.start_month, version.months));
    if (Object.keys(values ?? {}).some((p) => !periods.has(p))) throw new UnprocessableEntityException('A monthly value falls outside the months of this version.');
  }

  async addAssumption(actor: Actor, versionId: string, input: z.infer<typeof AssumptionBody>) {
    const version = await this.load(actor, versionId);
    this.checkPeriods(version, input.byPeriod);
    const [taken] = await this.db.query('SELECT id FROM plan_assumptions WHERE version_id = ? AND code = ?', [versionId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists in this version.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, versionId);
      await tx.run('INSERT INTO plan_assumptions (id, version_id, code, name, unit, value, basis) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, versionId, input.code, input.name, input.unit ?? null, input.value, input.basis ?? null]);
      await this.saveValues(tx, id, input.byPeriod);
      await audit(tx, actor, 'planning.assumption_added', 'plan_version', versionId, { code: input.code, value: input.value });
    });
    return { id };
  }

  async updateAssumption(actor: Actor, id: string, input: z.infer<typeof AssumptionPatch>) {
    const row = await this.loadAssumption(actor, id);
    const version = await this.load(actor, row.version_id);
    this.checkPeriods(version, input.byPeriod);
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, row.version_id);
      await tx.run('UPDATE plan_assumptions SET name = ?, unit = ?, value = ?, basis = ? WHERE id = ?', [
        input.name ?? row.name, input.unit === undefined ? row.unit : input.unit, input.value ?? row.value, input.basis === undefined ? row.basis : input.basis, id,
      ]);
      if (input.byPeriod) await this.saveValues(tx, id, input.byPeriod);
      await audit(tx, actor, 'planning.assumption_updated', 'plan_version', row.version_id, { code: row.code, value: input.value });
    });
    return { ok: true };
  }

  async removeAssumption(actor: Actor, id: string) {
    const row = await this.loadAssumption(actor, id);
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, row.version_id);
      await tx.run('DELETE FROM plan_assumption_values WHERE assumption_id = ?', [id]);
      await tx.run('DELETE FROM plan_assumptions WHERE id = ?', [id]);
      await audit(tx, actor, 'planning.assumption_removed', 'plan_version', row.version_id, { code: row.code });
    });
    return { ok: true };
  }

  async addDriver(actor: Actor, versionId: string, input: z.infer<typeof DriverBody>) {
    await this.load(actor, versionId);
    await this.checkAccounts(actor, [input.accountId]);
    await this.checkDimension(actor, input.dimensionId);
    const check = await this.calc.call('/v1/planning/formula', { formula: input.formula });
    if (!check.valid) throw new UnprocessableEntityException(check.error);
    const known = await this.db.query('SELECT code FROM plan_assumptions WHERE version_id = ?', [versionId]);
    const missing = check.names.find((name: string) => !known.some((k) => k.code === name));
    if (missing) throw new UnprocessableEntityException(`${missing} is not an assumption in this version.`);
    const [taken] = await this.db.query(
      'SELECT id FROM plan_drivers WHERE version_id = ? AND account_id = ? AND dimension_id <=> ?', [versionId, input.accountId, input.dimensionId ?? null],
    );
    if (taken) throw new ConflictException('This account already has a driver in this version.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, versionId);
      await tx.run('INSERT INTO plan_drivers (id, version_id, name, account_id, dimension_id, formula) VALUES (?, ?, ?, ?, ?, ?)', [id, versionId, input.name, input.accountId, input.dimensionId ?? null, input.formula]);
      await audit(tx, actor, 'planning.driver_added', 'plan_version', versionId, { name: input.name, formula: input.formula });
    });
    return { id };
  }

  async removeDriver(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT * FROM plan_drivers WHERE id = ?', [id]);
    if (!row) throw new NotFoundException('Driver not found.');
    await this.load(actor, row.version_id).catch(() => { throw new NotFoundException('Driver not found.'); });
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, row.version_id);
      await tx.run('DELETE FROM plan_lines WHERE driver_id = ?', [id]);
      await tx.run('DELETE FROM plan_drivers WHERE id = ?', [id]);
      await audit(tx, actor, 'planning.driver_removed', 'plan_version', row.version_id, { name: row.name });
    });
    return { ok: true };
  }

  private async evaluate(version: Version, minorUnits: number, overrides: { code: string; value: string }[] = []) {
    const assumptions = await this.assumptions(version.id);
    const drivers = await this.db.query('SELECT * FROM plan_drivers WHERE version_id = ?', [version.id]);
    const override = new Map(overrides.map((o) => [o.code, o.value]));
    const computed = await this.calc.call('/v1/planning/drivers', {
      periods: monthList(version.start_month, version.months), minor_units: minorUnits,
      assumptions: assumptions.map((a) => (override.has(a.code)
        ? { code: a.code, value: override.get(a.code), by_period: {} }
        : { code: a.code, value: a.value, by_period: a.by_period })),
      drivers: drivers.map((d) => ({ id: d.id, formula: d.formula })),
    });
    return { drivers, computed };
  }

  async applyDrivers(actor: Actor, id: string) {
    const version = await this.load(actor, id);
    if (!version.is_editable) throw new ConflictException(`This version is ${version.status}. Only a draft can be changed.`);
    const entity = await loadEntity(this.db, actor, version.entity_id);
    const { drivers, computed } = await this.evaluate(version, entity.minor_units);
    if (!computed.valid) throw new UnprocessableEntityException({ message: computed.errors[0].message, errors: computed.errors });
    const byId = new Map(drivers.map((d) => [d.id, d]));
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, id);
      for (const line of computed.lines) {
        const driver = byId.get(line.driver_id)!;
        await this.upsert(tx, actor.tenantId, id, {
          accountId: driver.account_id, dimensionId: driver.dimension_id, period: line.period, amount: line.amount, source: 'DRIVER', driverId: driver.id,
          trace: `${driver.name}: ${line.trace}`,
        });
      }
      await audit(tx, actor, 'planning.drivers_applied', 'plan_version', id, { lines: computed.lines.length });
    });
    return { lines: computed.lines.length };
  }

  // ---- Actuals, always and only from posted journals ----

  /** Reversed journals stay in the ledger with their reversal, so both count and net to zero. Used by FP&A as well. */
  async actuals(actor: Actor, entityId: string, from: string, before: string, dimensionId = 'all', accountId?: string) {
    const dimension = dimensionId === 'all' ? null : dimensionId;
    const join = dimension === 'none'
      ? 'LEFT JOIN journal_line_dimensions d ON d.line_id = l.id'
      : dimension ? 'JOIN journal_line_dimensions d ON d.line_id = l.id AND d.dimension_id = ?' : '';
    const rows = await this.db.query(
      `SELECT l.account_id, DATE_FORMAT(j.journal_date, '%Y-%m-01') AS period_start, SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit, s.normal_side
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id
       JOIN accounts a ON a.id = l.account_id JOIN account_subtypes s ON s.code = a.subtype ${join}
       WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date >= ? AND j.journal_date < ?
         ${dimension === 'none' ? 'AND d.line_id IS NULL' : ''} ${accountId ? 'AND l.account_id = ?' : ''}
       GROUP BY l.account_id, DATE_FORMAT(j.journal_date, '%Y-%m-01'), s.normal_side`,
      [...(dimension && dimension !== 'none' ? [dimension] : []), actor.tenantId, entityId, from, before, ...(accountId ? [accountId] : [])],
    );
    if (!rows.length) return new Map<string, string>();
    const computed = await this.calc.call('/v1/planning/natural', {
      rows: rows.map((r) => ({ key: r.account_id, bucket: r.period_start, debit: r.debit, credit: r.credit, normal_side: r.normal_side })),
    });
    return new Map<string, string>(computed.rows.map((r: any) => [keyOf(r.key, r.bucket), r.amount]));
  }

  /** Full-year figures against a part year would read as a saving, so only months through the cut-off are compared. */
  private cutoff(version: Version, through?: string) {
    const last = addMonths(new Date().toISOString().slice(0, 7) + '-01', -1);
    const chosen = through ? `${through.slice(0, 7)}-01` : last;
    return { through: chosen, months: monthList(version.start_month, version.months).filter((m) => m <= chosen) };
  }

  async variance(actor: Actor, id: string, query: z.infer<typeof AnalysisQuery>) {
    const version = await this.load(actor, id);
    const entity = await loadEntity(this.db, actor, version.entity_id);
    await this.checkDimension(actor, query.dimensionId);
    const { through, months } = this.cutoff(version, query.through);
    const label = (period: string) => bucketLabel(period, query.bucket, entity.fiscal_year_start_month);
    const buckets = [...new Set(months.map(label))];
    const head = {
      version: this.summary(version), plan_label: version.plan_label, actual_label: 'Actuals (posted journals)', through, bucket: query.bucket, buckets,
    };
    if (!months.length) return { ...head, rows: [], groups: [], net_impact: '0.0000', net_direction: 'ON_PLAN' };
    const dimension = this.dimensionClause(query.dimensionId);
    const plan = await this.db.query(
      `SELECT l.account_id, l.period_start, SUM(l.amount) AS amount FROM plan_lines l
       WHERE l.version_id = ? AND l.period_start IN (?) ${dimension.sql} GROUP BY l.account_id, l.period_start`,
      [id, months, ...dimension.args],
    );
    const before = addMonths(months[months.length - 1], 1);
    const actual = await this.actuals(actor, version.entity_id, months[0], before, query.dimensionId);
    const accounts = await this.accounts(actor, query.view);
    const planned = new Set(plan.map((p) => p.account_id));
    // Unbudgeted spend is a real variance, so P&L accounts show even with no plan line. Other balance movements show only when planned or asked for by view.
    const scope = accounts.filter((a) => query.view || planned.has(a.id) || a.statement === 'PL');
    const planMap = new Map(plan.map((p) => [keyOf(p.account_id, p.period_start), p.amount as string]));
    const cells = scope.flatMap((a) => months
      .filter((m) => planMap.has(keyOf(a.id, m)) || actual.has(keyOf(a.id, m)))
      .map((m) => ({
        key: a.id, group: a.account_type, bucket: label(m), plan: planMap.get(keyOf(a.id, m)) ?? '0', actual: actual.get(keyOf(a.id, m)) ?? '0',
        higher_is_favourable: Boolean(a.higher_is_favourable),
      })));
    const computed = await this.calc.call('/v1/planning/variance', { buckets, cells });
    const byId = new Map(accounts.map((a) => [a.id, a]));
    return {
      ...head, ...computed,
      rows: computed.rows.map((r: any) => ({ ...r, code: byId.get(r.key)!.code, name: byId.get(r.key)!.name, classification: byId.get(r.key)!.subtype_label })),
    };
  }

  async accuracy(actor: Actor, id: string, query: z.infer<typeof AnalysisQuery>) {
    const version = await this.load(actor, id);
    const { through, months } = this.cutoff(version, query.through);
    const head = { version: this.summary(version), plan_label: version.plan_label, actual_label: 'Actuals (posted journals)', through };
    if (!months.length) return { ...head, overall: null, rows: [] };
    const lines = await this.db.query(
      'SELECT account_id, period_start, SUM(amount) AS amount FROM plan_lines WHERE version_id = ? AND period_start IN (?) GROUP BY account_id, period_start', [id, months],
    );
    if (!lines.length) return { ...head, overall: null, rows: [] };
    const actual = await this.actuals(actor, version.entity_id, months[0], addMonths(months[months.length - 1], 1));
    const computed = await this.calc.call('/v1/planning/accuracy', {
      rows: lines.map((l) => ({ key: l.account_id, bucket: l.period_start, forecast: l.amount, actual: actual.get(keyOf(l.account_id, l.period_start)) ?? '0' })),
    });
    const accounts = new Map((await this.accounts(actor)).map((a) => [a.id, a]));
    return { ...head, ...computed, rows: computed.rows.map((r: any) => ({ ...r, code: accounts.get(r.key)?.code, name: accounts.get(r.key)?.name })) };
  }

  // ---- Statistical forecasting ----

  private async method(input: { method: string; window?: number | null; confidence?: number | null }) {
    const [method] = await this.db.query('SELECT * FROM plan_forecast_methods WHERE code = ?', [input.method]);
    if (!method) throw new UnprocessableEntityException('Unknown forecasting method.');
    const window = method.uses_window ? input.window ?? method.default_window : null;
    let confidence: number | null = null;
    if (method.supports_interval) {
      const levels = await this.db.query('SELECT percent, is_default FROM plan_confidence_levels');
      if (input.confidence != null && !levels.some((l) => Number(l.percent) === input.confidence)) throw new UnprocessableEntityException('This confidence level is not available.');
      confidence = input.confidence ?? levels.find((l) => l.is_default)?.percent ?? null;
    }
    return { method, window: window === null || window === undefined ? null : Number(window), confidence };
  }

  /** Continuous monthly history for each account, from its first posted month through the month before the forecast. */
  private async history(actor: Actor, entityId: string, before: string, accountIds: string[]) {
    const [first] = await this.db.query(
      `SELECT MIN(j.journal_date) AS first FROM journals j WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED')`, [actor.tenantId, entityId],
    );
    const series = new Map<string, { month: string; amount: string }[]>();
    if (!first?.first) return series;
    const actual = await this.actuals(actor, entityId, first.first, before);
    for (const account of accountIds) {
      const months = [...actual.keys()].filter((k) => k.startsWith(`${account}|`)).map((k) => k.split('|')[1]).sort();
      if (!months.length) {
        series.set(account, []);
        continue;
      }
      const list: { month: string; amount: string }[] = [];
      for (let m = months[0]; m < before; m = addMonths(m, 1)) list.push({ month: m, amount: actual.get(keyOf(account, m)) ?? '0' });
      series.set(account, list);
    }
    return series;
  }

  async preview(actor: Actor, input: z.infer<typeof PreviewBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    await this.checkAccounts(actor, [input.accountId]);
    const { method, window, confidence } = await this.method(input);
    const history = (await this.history(actor, input.entityId, input.startMonth, [input.accountId])).get(input.accountId) ?? [];
    const computed = await this.calc.call('/v1/planning/forecast', {
      method: method.code, horizon: input.horizon, window, min_history: method.min_history, confidence, minor_units: entity.minor_units,
      series: [{ key: input.accountId, history: history.map((h) => h.amount) }],
    });
    const result = computed.series[0];
    const months = monthList(input.startMonth, input.horizon);
    return {
      actual_label: 'Actuals (posted journals)', forecast_label: 'Forecast (not actuals)', history,
      method: { code: method.code, label: method.label, formula: method.formula, description: method.description, supports_interval: Boolean(method.supports_interval), window, confidence: computed.confidence },
      ok: result.ok, error: result.error ?? null, basis: result.basis ?? null,
      forecast: result.ok ? months.map((m, i) => ({ month: m, amount: result.values[i], lower: result.lower?.[i] ?? null, upper: result.upper?.[i] ?? null })) : [],
    };
  }

  async statistical(actor: Actor, id: string, input: z.infer<typeof StatisticalBody>) {
    const version = await this.load(actor, id);
    if (version.kind !== 'FORECAST') throw new UnprocessableEntityException('Statistical methods fill forecasts, not budgets.');
    if (!version.is_editable) throw new ConflictException(`This version is ${version.status}. Only a draft can be changed.`);
    const entity = await loadEntity(this.db, actor, version.entity_id);
    const { method, window, confidence } = await this.method(input);
    const accounts = input.view ? await this.accounts(actor, input.view) : (await this.accounts(actor)).filter((a) => input.accountIds?.includes(a.id));
    if (!input.view && accounts.length !== new Set(input.accountIds ?? []).size) throw new UnprocessableEntityException('One or more accounts are not available.');
    if (!accounts.length) throw new UnprocessableEntityException('Choose a view or accounts to forecast.');
    const histories = await this.history(actor, version.entity_id, version.start_month, accounts.map((a) => a.id));
    const computed = await this.calc.call('/v1/planning/forecast', {
      method: method.code, horizon: version.months, window, min_history: method.min_history, confidence, minor_units: entity.minor_units,
      series: accounts.map((a) => ({ key: a.id, history: (histories.get(a.id) ?? []).map((h) => h.amount) })),
    });
    const months = monthList(version.start_month, version.months);
    const allMonths = [...histories.values()].flat().map((h) => h.month).sort();
    const skipped: { code: string; name: string; reason: string }[] = [];
    const runId = crypto.randomUUID();
    let written = 0;
    await this.db.tx(async (tx) => {
      await this.lockDraft(tx, id);
      await tx.run(
        'INSERT INTO plan_forecast_runs (id, version_id, method_code, window_months, confidence, history_from, history_to, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [runId, id, method.code, window, computed.confidence, allMonths[0] ?? null, allMonths[allMonths.length - 1] ?? null, actor.id, timestamp()],
      );
      const existing = input.onlyEmpty
        ? new Set((await tx.query('SELECT account_id, period_start FROM plan_lines WHERE version_id = ? AND dimension_id IS NULL', [id])).map((l) => keyOf(l.account_id, l.period_start)))
        : new Set<string>();
      for (const result of computed.series) {
        const account = accounts.find((a) => a.id === result.key)!;
        if (!result.ok) {
          skipped.push({ code: account.code, name: account.name, reason: result.error });
          continue;
        }
        for (const [i, period] of months.entries()) {
          if (existing.has(keyOf(account.id, period))) continue;
          await this.upsert(tx, actor.tenantId, id, {
            accountId: account.id, dimensionId: null, period, amount: result.values[i], source: 'STATISTICAL', runId,
            lower: result.lower?.[i] ?? null, upper: result.upper?.[i] ?? null,
            trace: `${method.label}: ${result.basis}. ${method.formula}`,
          });
          written += 1;
        }
      }
      await audit(tx, actor, 'planning.statistical_run', 'plan_version', id, { method: method.code, window, confidence: computed.confidence, written, skipped: skipped.length });
    });
    return {
      run_id: runId, written, skipped,
      method: { code: method.code, label: method.label, formula: method.formula, supports_interval: Boolean(method.supports_interval), window, confidence: computed.confidence },
    };
  }

  // ---- Scenarios ----

  async scenarios(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT s.id, s.name, s.type_code, t.label AS type_label, s.description, s.base_version_id, v.name AS base_version_name, k.plan_label, st.label AS base_status_label,
         s.updated_at
       FROM plan_scenarios s JOIN plan_scenario_types t ON t.code = s.type_code JOIN plan_versions v ON v.id = s.base_version_id
       JOIN plan_version_kinds k ON k.code = v.kind JOIN plan_version_statuses st ON st.code = v.status
       WHERE s.tenant_id = ? AND s.entity_id = ? ORDER BY t.sort_order, s.name`,
      [actor.tenantId, entityId],
    );
    return Promise.all(rows.map(async (r) => ({ ...r, ...(await this.scenarioDetail(r.id)) })));
  }

  private async scenarioDetail(id: string) {
    const [adjustments, assumptions] = await Promise.all([
      this.db.query(
        `SELECT j.id, j.view_code, v.label AS view_label, j.account_id, a.code AS account_code, a.name AS account_name, j.percent, j.note
         FROM plan_scenario_adjustments j LEFT JOIN plan_views v ON v.code = j.view_code LEFT JOIN accounts a ON a.id = j.account_id WHERE j.scenario_id = ?`,
        [id],
      ),
      this.db.query('SELECT code, value FROM plan_scenario_assumptions WHERE scenario_id = ? ORDER BY code', [id]),
    ]);
    return { adjustments, assumptions };
  }

  private async loadScenario(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT * FROM plan_scenarios WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Scenario not found.');
    return row;
  }

  private async checkScenario(actor: Actor, input: z.infer<typeof ScenarioBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const base = await this.load(actor, input.baseVersionId);
    if (base.entity_id !== input.entityId) throw new UnprocessableEntityException('The base version belongs to another entity.');
    const [type] = await this.db.query('SELECT code FROM plan_scenario_types WHERE code = ?', [input.typeCode]);
    if (!type) throw new UnprocessableEntityException('Unknown scenario type.');
    await this.checkAccounts(actor, input.adjustments.flatMap((a) => (a.accountId ? [a.accountId] : [])));
    const views = await this.db.query('SELECT code FROM plan_views');
    if (input.adjustments.some((a) => a.viewCode && !views.some((v) => v.code === a.viewCode))) throw new UnprocessableEntityException('Unknown budget view.');
    const known = await this.db.query('SELECT code FROM plan_assumptions WHERE version_id = ?', [input.baseVersionId]);
    const missing = input.assumptions.find((a) => !known.some((k) => k.code === a.code));
    if (missing) throw new UnprocessableEntityException(`${missing.code} is not an assumption in the base version.`);
  }

  private async saveScenarioDetail(tx: Queryable, id: string, input: z.infer<typeof ScenarioBody>) {
    await tx.run('DELETE FROM plan_scenario_adjustments WHERE scenario_id = ?', [id]);
    await tx.run('DELETE FROM plan_scenario_assumptions WHERE scenario_id = ?', [id]);
    for (const a of input.adjustments) {
      await tx.run('INSERT INTO plan_scenario_adjustments (id, scenario_id, view_code, account_id, percent, note) VALUES (?, ?, ?, ?, ?, ?)', [
        crypto.randomUUID(), id, a.viewCode || null, a.accountId || null, a.percent, a.note ?? null,
      ]);
    }
    for (const a of input.assumptions) await tx.run('INSERT INTO plan_scenario_assumptions (scenario_id, code, value) VALUES (?, ?, ?)', [id, a.code, a.value]);
  }

  async createScenario(actor: Actor, input: z.infer<typeof ScenarioBody>) {
    await this.checkScenario(actor, input);
    const [taken] = await this.db.query('SELECT id FROM plan_scenarios WHERE entity_id = ? AND name = ?', [input.entityId, input.name]);
    if (taken) throw new ConflictException(`${input.name} already exists.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO plan_scenarios (id, tenant_id, entity_id, base_version_id, type_code, name, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.baseVersionId, input.typeCode, input.name, input.description ?? null, actor.id, timestamp(), timestamp()],
      );
      await this.saveScenarioDetail(tx, id, input);
      await audit(tx, actor, 'planning.scenario_created', 'plan_scenario', id, { name: input.name, type: input.typeCode });
    });
    return { id };
  }

  async updateScenario(actor: Actor, id: string, input: z.infer<typeof ScenarioBody>) {
    const row = await this.loadScenario(actor, id);
    if (input.entityId !== row.entity_id) throw new UnprocessableEntityException('The entity of a scenario cannot change.');
    await this.checkScenario(actor, input);
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE plan_scenarios SET base_version_id = ?, type_code = ?, name = ?, description = ?, updated_at = ? WHERE id = ?', [
        input.baseVersionId, input.typeCode, input.name, input.description ?? null, timestamp(), id,
      ]);
      await this.saveScenarioDetail(tx, id, input);
      await audit(tx, actor, 'planning.scenario_updated', 'plan_scenario', id, { name: input.name });
    });
    return { ok: true };
  }

  async removeScenario(actor: Actor, id: string) {
    await this.loadScenario(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM plan_scenario_adjustments WHERE scenario_id = ?', [id]);
      await tx.run('DELETE FROM plan_scenario_assumptions WHERE scenario_id = ?', [id]);
      await tx.run('DELETE FROM plan_scenarios WHERE id = ?', [id]);
      await audit(tx, actor, 'planning.scenario_deleted', 'plan_scenario', id);
    });
    return { ok: true };
  }

  async compare(actor: Actor, ids: string[]) {
    if (!ids.length) throw new UnprocessableEntityException('Choose at least one scenario.');
    const rows = await Promise.all(ids.map((id) => this.loadScenario(actor, id)));
    const baseId = rows[0].base_version_id;
    if (rows.some((r) => r.base_version_id !== baseId)) throw new UnprocessableEntityException('Scenarios can only be compared on the same base version.');
    const base = await this.load(actor, baseId);
    const entity = await loadEntity(this.db, actor, base.entity_id);
    const lines = await this.db.query('SELECT account_id, period_start, amount, driver_id FROM plan_lines WHERE version_id = ?', [baseId]);
    const accounts = new Map((await this.accounts(actor)).map((a) => [a.id, a]));
    const groupOf = (accountId: string) => accounts.get(accountId)!.subtype_label as string;
    const netSign = (accountId: string) => {
      const a = accounts.get(accountId)!;
      if (a.statement !== 'PL') return 0;
      return a.normal_side === 'CREDIT' ? 1 : -1;
    };
    const present = [...new Set(lines.map((l) => l.account_id))].sort((a, b) => Number(accounts.get(a)!.sort_order) - Number(accounts.get(b)!.sort_order));
    const groups = [...new Set(present.map(groupOf))];
    const types = await this.db.query('SELECT code, label FROM plan_scenario_types');
    const columns: unknown[] = [];
    const heads: Row[] = [];
    for (const scenario of rows) {
      const detail = await this.scenarioDetail(scenario.id);
      const viewCodes = [...new Set(detail.adjustments.flatMap((a) => (a.view_code ? [a.view_code as string] : [])))];
      const members = new Map<string, Set<string>>();
      for (const view of viewCodes) members.set(view, new Set((await this.accounts(actor, view)).map((a) => a.id)));
      const driven = new Map<string, string>();
      if (detail.assumptions.length) {
        const { computed } = await this.evaluate(base, entity.minor_units, detail.assumptions as { code: string; value: string }[]);
        if (!computed.valid) throw new UnprocessableEntityException(computed.errors[0].message);
        for (const line of computed.lines) driven.set(keyOf(line.driver_id, line.period), line.amount);
      }
      columns.push({
        id: scenario.id,
        cells: lines.map((l) => ({
          group: groupOf(l.account_id), net_sign: netSign(l.account_id),
          amount: (l.driver_id && driven.get(keyOf(l.driver_id, l.period_start))) || l.amount,
          adjustments: detail.adjustments
            .filter((a) => a.account_id === l.account_id || (a.view_code && members.get(a.view_code)?.has(l.account_id)))
            .map((a) => a.percent),
        })),
      });
      heads.push({ ...scenario, type_label: types.find((t) => t.code === scenario.type_code)?.label, ...detail });
    }
    const computed = await this.calc.call('/v1/planning/scenario-compare', {
      minor_units: entity.minor_units, groups,
      base: { id: baseId, cells: lines.map((l) => ({ group: groupOf(l.account_id), net_sign: netSign(l.account_id), amount: l.amount, adjustments: [] })) },
      scenarios: columns,
    });
    return {
      label: 'Scenario figures are assumptions, not actuals.', version: this.summary(base), groups, base: computed.base,
      scenarios: computed.scenarios.map((c: any) => {
        const head = heads.find((h) => h.id === c.id)!;
        return { ...c, name: head.name, type_code: head.type_code, type_label: head.type_label, adjustments: head.adjustments, assumptions: head.assumptions };
      }),
    };
  }

  // ---- Account tags ----

  async taggedAccounts(actor: Actor, view: string) {
    const accounts = await this.accounts(actor, view);
    const candidates = await this.db.query(
      `SELECT a.id, a.code, a.name, EXISTS (SELECT 1 FROM plan_account_tags t WHERE t.tenant_id = a.tenant_id AND t.account_id = a.id AND t.view_code = ?) AS tagged
       FROM accounts a WHERE a.tenant_id = ? AND a.is_active = 1 ORDER BY a.code`,
      [view, actor.tenantId],
    );
    return { accounts: accounts.map((a) => ({ id: a.id, code: a.code, name: a.name })), candidates };
  }

  async tagAccount(actor: Actor, view: string, input: z.infer<typeof TagBody>) {
    const [rule] = await this.db.query(`SELECT view_code FROM plan_view_rules WHERE view_code = ? AND match_kind = 'TAGGED'`, [view]);
    if (!rule) throw new UnprocessableEntityException('This view is read from the account classification, not from tags.');
    await this.checkAccounts(actor, [input.accountId]);
    await this.db.tx(async (tx) => {
      if (input.tagged) await tx.run('INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code) VALUES (?, ?, ?)', [actor.tenantId, input.accountId, view]);
      else await tx.run('DELETE FROM plan_account_tags WHERE tenant_id = ? AND account_id = ? AND view_code = ?', [actor.tenantId, input.accountId, view]);
      await audit(tx, actor, 'planning.account_tagged', 'account', input.accountId, { view, tagged: input.tagged });
    });
    return { ok: true };
  }
}

@Controller('planning')
export class PlanningController {
  constructor(@Inject(PlanningService) private planning: PlanningService) {}

  @Get('reference')
  @RequirePermission('planning.read')
  reference() {
    return this.planning.reference();
  }

  @Post('statistical/preview')
  @HttpCode(200)
  @RequirePermission('planning.read')
  preview(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.planning.preview(actor, parse(PreviewBody, body));
  }

  @Get('views/:code/accounts')
  @RequirePermission('planning.read')
  taggedAccounts(@CurrentActor() actor: Actor, @Param('code') view: string) {
    return this.planning.taggedAccounts(actor, view);
  }

  @Post('views/:code/accounts')
  @HttpCode(200)
  @RequirePermission('accounts.manage')
  tagAccount(@CurrentActor() actor: Actor, @Param('code') view: string, @Body() body: unknown) {
    return this.planning.tagAccount(actor, view, parse(TagBody, body));
  }

  @Get('scenarios/compare')
  @RequirePermission('planning.read')
  compare(@CurrentActor() actor: Actor, @Query('ids') ids: string) {
    return this.planning.compare(actor, (ids ?? '').split(',').filter(Boolean));
  }

  @Get('scenarios')
  @RequirePermission('planning.read')
  scenarios(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.planning.scenarios(actor, entityId);
  }

  @Post('scenarios')
  @RequirePermission('planning.edit')
  createScenario(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.planning.createScenario(actor, parse(ScenarioBody, body));
  }

  @Patch('scenarios/:id')
  @RequirePermission('planning.edit')
  updateScenario(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.updateScenario(actor, id, parse(ScenarioBody, body));
  }

  @Delete('scenarios/:id')
  @RequirePermission('planning.edit')
  removeScenario(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.removeScenario(actor, id);
  }

  @Patch('assumptions/:id')
  @RequirePermission('planning.edit')
  updateAssumption(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.updateAssumption(actor, id, parse(AssumptionPatch, body));
  }

  @Delete('assumptions/:id')
  @RequirePermission('planning.edit')
  removeAssumption(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.removeAssumption(actor, id);
  }

  @Delete('drivers/:id')
  @RequirePermission('planning.edit')
  removeDriver(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.removeDriver(actor, id);
  }

  @Get('versions')
  @RequirePermission('planning.read')
  list(@CurrentActor() actor: Actor, @Query('entityId') entityId: string, @Query('kind') kind?: string) {
    return this.planning.list(actor, entityId, kind);
  }

  @Post('versions')
  @RequirePermission('planning.edit')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.planning.create(actor, parse(VersionBody, body));
  }

  @Get('versions/:id')
  @RequirePermission('planning.read')
  get(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.get(actor, id);
  }

  @Patch('versions/:id')
  @RequirePermission('planning.edit')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.update(actor, id, parse(VersionPatch, body));
  }

  @Delete('versions/:id')
  @RequirePermission('planning.edit')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.remove(actor, id);
  }

  @Post('versions/:id/copy')
  @RequirePermission('planning.edit')
  copy(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.copy(actor, id, parse(CopyBody, body));
  }

  @Post('versions/:id/roll')
  @RequirePermission('planning.edit')
  roll(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.roll(actor, id, parse(RollBody, body));
  }

  @Post('versions/:id/submit')
  @HttpCode(200)
  @RequirePermission('planning.edit')
  submit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.submit(actor, id);
  }

  @Post('versions/:id/approve')
  @HttpCode(200)
  @RequirePermission('planning.approve')
  approve(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.approve(actor, id);
  }

  @Post('versions/:id/reject')
  @HttpCode(200)
  @RequirePermission('planning.approve')
  reject(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.reject(actor, id, parse(ReasonBody, body));
  }

  @Post('versions/:id/lock')
  @HttpCode(200)
  @RequirePermission('planning.approve')
  lock(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.lock(actor, id);
  }

  @Get('versions/:id/grid')
  @RequirePermission('planning.read')
  grid(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: unknown) {
    return this.planning.grid(actor, id, parse(GridQuery, query));
  }

  @Patch('versions/:id/lines')
  @RequirePermission('planning.edit')
  saveLines(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.saveLines(actor, id, parse(LinesBody, body));
  }

  @Post('versions/:id/assumptions')
  @RequirePermission('planning.edit')
  addAssumption(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.addAssumption(actor, id, parse(AssumptionBody, body));
  }

  @Post('versions/:id/drivers')
  @RequirePermission('planning.edit')
  addDriver(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.addDriver(actor, id, parse(DriverBody, body));
  }

  @Post('versions/:id/drivers/apply')
  @HttpCode(200)
  @RequirePermission('planning.edit')
  applyDrivers(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.planning.applyDrivers(actor, id);
  }

  @Post('versions/:id/statistical')
  @HttpCode(200)
  @RequirePermission('planning.edit')
  statistical(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.planning.statistical(actor, id, parse(StatisticalBody, body));
  }

  @Get('versions/:id/variance')
  @RequirePermission('planning.read')
  variance(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: unknown) {
    return this.planning.variance(actor, id, parse(AnalysisQuery, query));
  }

  @Get('versions/:id/accuracy')
  @RequirePermission('planning.read')
  accuracy(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: unknown) {
    return this.planning.accuracy(actor, id, parse(AnalysisQuery, query));
  }
}
