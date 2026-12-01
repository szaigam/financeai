import {
  Body, Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { flowMonths, ledgerBalances } from '../../ledger/balances.js';
import { audit, canAccessEntity, loadEntity } from '../../ledger/entities.js';
import { SubledgerService } from '../../subledger/subledger.service.js';

const Base = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
export const View = z.enum(['period', 'ytd', 'ltm']);
const Analysis = Base.extend({
  view: View.default('ytd'),
  compare: z.enum(['previous', 'year']).default('year'),
  basis: z.enum(['default', 'closing', 'average']).optional(),
  includeAssumedDebtService: z.enum(['true', 'false']).optional(),
});
const Scores = Base.extend({
  profile: z.string().min(1).max(24).optional(),
  convention: z.enum(['strict', 'workbook']).optional(),
  assetBasis: z.enum(['strict', 'closing_fallback']).optional(),
});
const KpiTargetItem = z.object({
  kpi_key: z.string().min(1).max(48),
  label: z.string().min(1).max(96),
  target_value: z.number(),
  tolerance_pct: z.number().min(0).max(500).default(10),
  direction: z.enum(['HIGHER', 'LOWER']),
  unit_code: z.enum(['PERCENT', 'TIMES', 'DAYS', 'AMOUNT', 'RATIO']).default('PERCENT'),
  is_active: z.boolean().default(true),
  sort_order: z.number().int().min(0).default(1),
});
const KpiScorecardBody = z.object({
  entityId: z.string().min(1),
  targets: z.array(KpiTargetItem).min(1),
});
const PeerBody = z.object({
  entityId: z.string().min(1),
  ratioKey: z.string().min(1),
  peerName: z.string().min(1).max(120),
  periodLabel: z.string().min(1).max(48),
  value: z.string().regex(/^-?\d{1,12}(\.\d{1,6})?$/, 'Use a number with up to 6 decimals'),
  sourceNote: z.string().min(1).max(255),
});

interface Range { from: string; to: string }

export const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
export const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function shiftYear(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${y + years}-${String(m).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

function fiscalYearStart(date: string, startMonth: number): string {
  const [y, m] = date.split('-').map(Number);
  const year = m >= startMonth ? y : y - 1;
  return `${year}-${String(startMonth).padStart(2, '0')}-01`;
}

/** The current and comparative ranges for a period: the period, its financial year to date, or the twelve months to its end. Shared by the analysis and statement reports. */
export function ranges(entity: any, period: any, view: string, compare: string): { current: Range; comparative: Range } {
  const to = period.end_date;
  const from = view === 'ytd' ? fiscalYearStart(period.start_date, entity.fiscal_year_start_month)
    : view === 'ltm' ? nextDay(shiftYear(to, -1)) : period.start_date;
  if (compare === 'previous' && view === 'period') {
    const end = dayBefore(from);
    return { current: { from, to }, comparative: { from: `${end.slice(0, 7)}-01`, to: end } };
  }
  return { current: { from, to }, comparative: { from: shiftYear(from, -1), to: shiftYear(to, -1) } };
}

@Injectable()
export class AnalysisService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(SubledgerService) private subledger: SubledgerService,
  ) {}

  async scope(actor: Actor, entityId: string, periodId?: string) {
    const entity = await loadEntity(this.db, actor, entityId);
    let period: any;
    if (periodId) {
      [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND tenant_id = ? AND entity_id = ?', [periodId, actor.tenantId, entityId]);
    } else {
      [period] = await this.db.query(
        `SELECT p.* FROM accounting_periods p 
         WHERE p.tenant_id = ? AND p.entity_id = ?
         ORDER BY (SELECT COUNT(*) FROM journals j WHERE j.period_id = p.id AND j.status = 'POSTED') DESC, p.end_date DESC LIMIT 1`,
        [actor.tenantId, entityId],
      );
    }
    if (!period) throw new NotFoundException('Period not found.');
    return { entity, period };
  }

  private balances(actor: Actor, entityId: string, to: string, from?: string) {
    return ledgerBalances(this.db, actor.tenantId, entityId, { from, to });
  }

  private async rangeData(actor: Actor, entityId: string, range: Range, label = '') {
    const [movements, closing, opening, repaid, uploaded, months] = await Promise.all([
      this.balances(actor, entityId, range.to, range.from),
      this.balances(actor, entityId, range.to),
      this.balances(actor, entityId, dayBefore(range.from)),
      this.db.query(
        // Whether the company keeps debt records at all: without them, repayments are unknown rather than zero.
        `SELECT COALESCE(SUM(CASE WHEN kind = 'REPAYMENT' AND status = 'POSTED' AND txn_date BETWEEN ? AND ? THEN principal END), 0) AS total, COUNT(*) AS records
         FROM debt_transactions WHERE entity_id = ?`,
        [range.from, range.to, entityId],
      ),
      // Uploaded statements in the range. With nothing recorded before it, the first uploaded balance sheet states
      // balances rather than movements, so a cash flow for the range cannot be derived from it.
      this.db.query(
        `SELECT COUNT(*) AS n FROM journals WHERE entity_id = ? AND source = 'STATEMENT_IMPORT' AND status = 'POSTED' AND journal_date BETWEEN ? AND ?`,
        [entityId, range.from, range.to],
      ),
      flowMonths(this.db, entityId, range.from, range.to),
    ]);
    const extras: Record<string, string> = {};
    if (Number(repaid[0].records)) extras.principal_repaid = repaid[0].total;
    if (opening.length === 0 && Number(uploaded[0].n)) extras.opening_unknown = '1';
    return { label, start: range.from, end: range.to, flow_months: months, movements, closing, opening, has_opening: opening.length > 0, extras };
  }

  /**
   * The engine's measures for explicit ranges, for modules that need statement figures (assurance, anomalies, FP&A).
   * One path for every module: the same rows, the same engine, nothing summed in TypeScript.
   */
  async measures(actor: Actor, entityId: string, list: Range[], scheduledRepayment: string | null = null) {
    const data = await Promise.all(list.map((r) => this.rangeData(actor, entityId, r)));
    if (scheduledRepayment !== null) for (const d of data) if (d.extras.principal_repaid === undefined) d.extras.scheduled_principal_repayment = scheduledRepayment;
    const assumptions = await this.loadAssumptions(entityId);
    const result = await this.calc.call<{ measures: Record<string, string | null>[] }>('/v1/analysis/measures', {
      ranges: data, days_in_year: assumptions?.days_in_year != null ? Number(assumptions.days_in_year) : null,
    });
    return result.measures;
  }

  private async definitions() {
    const [definitions, compositions] = await Promise.all([
      this.db.query(
        `SELECT d.*, u.suffix FROM ratio_definitions d JOIN ratio_units u ON u.code = d.unit_code WHERE d.is_active = 1 ORDER BY d.sort_order`,
      ),
      this.db.query('SELECT ratio_key, component_key, sign FROM ratio_compositions'),
    ]);
    return { definitions, compositions };
  }

  private async dupontModels() {
    const [models, steps] = await Promise.all([
      this.db.query('SELECT code, label, result_ratio_key FROM dupont_models ORDER BY sort_order'),
      this.db.query('SELECT * FROM dupont_steps ORDER BY step_no'),
    ]);
    return models.map((m) => ({ ...m, steps: steps.filter((s) => s.model_code === m.code) }));
  }

  private meta(entity: any, period: any, current: Range, comparative: Range) {
    return { entity: entity.name, currency: entity.functional_currency, minor_units: entity.minor_units, period: period.name, current_range: current, comparative_range: comparative };
  }

  private async loadAssumptions(entityId: string) {
    const [row] = await this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entityId]);
    return row ?? null;
  }

  /** Every ratio for one view of a period. Covenant tests read their values from here too, so a covenant can never disagree with this report. */
  async ratioReport(
    actor: Actor,
    entity: any,
    period: any,
    view: string,
    compare: string,
    opts?: { basis?: string; includeAssumedDebtService?: string },
  ) {
    const { current, comparative } = ranges(entity, period, view, compare);
    const [{ definitions, compositions }, dupont, peers, cur, cmp, categories, bases, measureLabels, assumptions, kpiTargets] = await Promise.all([
      this.definitions(), this.dupontModels(),
      this.db.query('SELECT id, ratio_key, peer_name, period_label, value, source_note FROM peer_benchmarks WHERE entity_id = ? ORDER BY created_at', [entity.id]),
      this.rangeData(actor, entity.id, current), this.rangeData(actor, entity.id, comparative),
      this.db.query('SELECT code, label FROM ratio_categories ORDER BY sort_order'),
      this.db.query('SELECT code, label, description FROM figure_bases ORDER BY sort_order'),
      // Labels, order and insight thresholds for the year-on-year table; which measures appear is set in the table, not in code.
      this.db.query('SELECT measure_key, label, in_growth, notable_growth_pct, rise_is_bad FROM analysis_measures ORDER BY sort_order'),
      this.loadAssumptions(entity.id),
      // The company's own targets, so a ratio shows a benchmark only where one was set, never an invented one.
      this.db.query('SELECT kpi_key, label, target_value, tolerance_pct, direction, unit_code FROM entity_kpi_targets WHERE entity_id = ? AND is_active = 1 ORDER BY sort_order', [entity.id]),
    ]);
    const includeAssumed = opts?.includeAssumedDebtService !== 'false';
    if (
      includeAssumed
      && assumptions?.scheduled_ltd_repayment !== null
      && assumptions?.scheduled_ltd_repayment !== undefined
      && Number(assumptions.scheduled_ltd_repayment) > 0
    ) {
      const sched = String(assumptions.scheduled_ltd_repayment);
      if (cur.extras.principal_repaid === undefined) cur.extras.scheduled_principal_repayment = sched;
      if (cmp.extras.principal_repaid === undefined) cmp.extras.scheduled_principal_repayment = sched;
    }
    const basis = opts?.basis ?? (assumptions?.ratio_basis ?? 'default');
    const measureRules = measureLabels.map((m: any) => ({ ...m, in_growth: Boolean(m.in_growth), rise_is_bad: Boolean(m.rise_is_bad) }));
    const result = await this.calc.call('/v1/analysis/ratios', {
      definitions, compositions, dupont, current: cur, comparative: cmp, peers, measure_rules: measureRules,
      basis,
      days_in_year: assumptions?.days_in_year != null ? Number(assumptions.days_in_year) : null,
      share_price: assumptions?.share_price != null ? String(assumptions.share_price) : null,
      shares_outstanding: assumptions?.shares_outstanding != null ? String(assumptions.shares_outstanding) : null,
    });
    return {
      ...this.meta(entity, period, current, comparative),
      ...result,
      categories,
      bases,
      measure_labels: measureRules,
      assumptions_configured: Boolean(assumptions),
      kpi_targets: kpiTargets.map((t: any) => ({
        ...t, target_value: t.target_value === null ? null : String(t.target_value), tolerance_pct: t.tolerance_pct === null ? null : String(t.tolerance_pct),
      })),
    };
  }

  /**
   * What the general ledger alone says for each accounting area (payables, receivables, inventory, fixed assets,
   * expenses, tax, cash), for companies with balances but no transaction-level records, such as uploaded statements.
   */
  async ledgerSections(actor: Actor, q: z.infer<typeof Analysis>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const { current, comparative } = ranges(entity, period, q.view, q.compare);
    // The range before the comparative one, stepped back the same way, so the comparative column's growth can be read.
    const earlier = q.compare === 'previous' && q.view === 'period'
      ? { from: `${dayBefore(comparative.from).slice(0, 7)}-01`, to: dayBefore(comparative.from) }
      : { from: shiftYear(comparative.from, -1), to: shiftYear(comparative.to, -1) };
    const [cur, cmp, before, assumptions, [first]] = await Promise.all([
      this.rangeData(actor, entity.id, current), this.rangeData(actor, entity.id, comparative), this.rangeData(actor, entity.id, earlier),
      this.loadAssumptions(entity.id),
      this.db.query("SELECT MIN(journal_date) AS d FROM journals WHERE entity_id = ? AND status = 'POSTED'", [entity.id]),
    ]);
    // Only when the earlier range lies wholly inside the posted history; a part range would give a false growth rate.
    const earlierKnown = Boolean(first?.d) && String(first.d).slice(0, 7) <= earlier.from.slice(0, 7);
    const result = await this.calc.call('/v1/analysis/ledger-sections', {
      current: cur, comparative: cmp, earlier: earlierKnown ? before : null,
      days_in_year: assumptions?.days_in_year != null ? Number(assumptions.days_in_year) : null,
    });
    return { ...this.meta(entity, period, current, comparative), ...result };
  }

  async ratios(actor: Actor, q: z.infer<typeof Analysis>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    return this.ratioReport(actor, entity, period, q.view, q.compare, {
      basis: q.basis,
      includeAssumedDebtService: q.includeAssumedDebtService,
    });
  }

  async statements(actor: Actor, q: z.infer<typeof Analysis>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const { current, comparative } = ranges(entity, period, q.view, q.compare);
    const layout = (statement: string) => this.db.query('SELECT kind, line_key, label, emphasis FROM statement_lines WHERE statement = ? ORDER BY sort_order', [statement]);
    const [incomeLayout, balanceLayout, incomeCurrent, incomeComparative, balanceCurrent, balanceComparative] = await Promise.all([
      layout('PL'), layout('BS'),
      this.balances(actor, q.entityId, current.to, current.from), this.balances(actor, q.entityId, comparative.to, comparative.from),
      this.balances(actor, q.entityId, current.to), this.balances(actor, q.entityId, comparative.to),
    ]);
    const result = await this.calc.call('/v1/analysis/statements', {
      income_layout: incomeLayout, balance_layout: balanceLayout, income_current: incomeCurrent, income_comparative: incomeComparative,
      balance_current: balanceCurrent, balance_comparative: balanceComparative,
    });
    return { ...this.meta(entity, period, current, comparative), ...result };
  }

  /** The cycle reads ledger balances; these checks show those balances agree to the open items behind them. */
  async compare(input: { pairs: { key: string; current: string | null; previous: string | null }[] }) {
    return this.calc.call('/v1/analysis/compare', input);
  }

  async workingCapital(actor: Actor, q: z.infer<typeof Analysis>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const report = await this.ratioReport(actor, entity, period, q.view, q.compare, {
      basis: q.basis,
      includeAssumedDebtService: q.includeAssumedDebtService,
    });
    const asOf = period.end_date;
    const [ar, ap, [arAcc], [apAcc]] = await Promise.all([
      this.subledger.reconciliation(actor, 'AR', q.entityId, asOf),
      this.subledger.reconciliation(actor, 'AP', q.entityId, asOf),
      this.db.query(
        `SELECT a.id, a.code, a.name FROM control_accounts c JOIN accounts a ON a.id = c.account_id WHERE c.tenant_id = ? AND c.role_code = 'AR_CONTROL' LIMIT 1`,
        [actor.tenantId],
      ),
      this.db.query(
        `SELECT a.id, a.code, a.name FROM control_accounts c JOIN accounts a ON a.id = c.account_id WHERE c.tenant_id = ? AND c.role_code = 'AP_CONTROL' LIMIT 1`,
        [actor.tenantId],
      ),
    ]);
    return {
      ...report,
      all_ratios: report.ratios,
      ratios: report.ratios.filter((r: any) => r.category_code === 'WORKING_CAPITAL'),
      receivables_check: { ...ar, control_account: arAcc ?? null },
      payables_check: { ...ap, control_account: apAcc ?? null },
      as_of: asOf,
    };
  }

  /**
   * Altman, Piotroski, Beneish, earnings quality and growth. The models are annual, so they always read the twelve months to
   * the period end against the twelve months before, whatever view the other tabs use. Older twelve-month ranges feed growth.
   */
  async scores(actor: Actor, q: z.infer<typeof Scores>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const { current, comparative } = ranges(entity, period, 'ltm', 'year');
    const lookback = Math.max(2, Math.trunc(await getSetting(this.db, 'analysis_score_years')));
    const yearRanges: Range[] = [current, comparative];
    while (yearRanges.length < lookback) {
      const last = yearRanges[yearRanges.length - 1];
      yearRanges.push({ from: shiftYear(last.from, -1), to: shiftYear(last.to, -1) });
    }
    const [models, components, zones, profiles, [history], [importFirst], retained, classes, ppeNamed, rdNamed, assumptions] = await Promise.all([
      this.db.query('SELECT * FROM score_models WHERE is_active = 1 ORDER BY sort_order'),
      this.db.query('SELECT * FROM score_components ORDER BY model_code, sort_order'),
      this.db.query('SELECT * FROM score_zones ORDER BY model_code, sort_order'),
      this.db.query('SELECT code, label, description, model_code, is_default FROM score_profiles ORDER BY sort_order'),
      this.db.query(
        `SELECT MIN(journal_date) AS first_date FROM journals WHERE tenant_id = ? AND entity_id = ? AND status IN ('POSTED','REVERSED')`,
        [actor.tenantId, entity.id],
      ),
      this.db.query(
        `SELECT MIN(j.journal_date) AS first_date
         FROM journals j
         JOIN statement_import_journals sj ON sj.journal_id = j.id
         JOIN statement_imports si ON si.id = sj.import_id
         WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED')
           AND j.source = 'STATEMENT_IMPORT' AND si.frequency_code = 'ANNUAL'
           AND EXISTS (
             SELECT 1 FROM journal_lines jl
             JOIN accounts a ON a.id = jl.account_id
             JOIN account_subtypes s ON s.code = a.subtype
             WHERE jl.journal_id = j.id AND s.statement = 'PL'
           )`,
        [actor.tenantId, entity.id],
      ),
      this.db.query(`SELECT account_id FROM control_accounts WHERE tenant_id = ? AND role_code = 'RETAINED_EARNINGS'`, [actor.tenantId]),
      this.db.query('SELECT cost_account_id, depreciation_account_id FROM asset_classes WHERE tenant_id = ?', [actor.tenantId]),
      this.db.query(`SELECT id, name FROM accounts WHERE tenant_id = ? AND subtype = 'NON_CURRENT_ASSET' AND is_active = 1`, [actor.tenantId]),
      this.db.query(`SELECT id, name FROM accounts WHERE tenant_id = ? AND subtype = 'OPEX' AND is_active = 1`, [actor.tenantId]),
      this.loadAssumptions(entity.id),
    ]);
    const rawFirst = history.first_date ? String(history.first_date).slice(0, 10) : null;
    const importStart = importFirst?.first_date
      ? fiscalYearStart(String(importFirst.first_date).slice(0, 10), entity.fiscal_year_start_month)
      : null;
    const historyStart = rawFirst && importStart ? (importStart < rawFirst ? importStart : rawFirst) : (rawFirst ?? importStart);
    const profile = q.profile ? profiles.find((p: any) => p.code === q.profile) : profiles.find((p: any) => p.is_default) ?? profiles[0];
    if (q.profile && !profile) throw new UnprocessableEntityException('This company profile is not available.');
    const years = [];
    // Only ranges the ledger reaches are read; earlier ones cannot add a full year.
    for (const range of yearRanges) {
      if (years.length >= 2 && (!historyStart || range.to < historyStart)) break;
      years.push(await this.rangeData(actor, entity.id, range, `${range.from} to ${range.to}`));
    }
    const ppeNameRe = /(property|plant|equipment|building|land|machine|machinery|vehicle|furniture|fixture|leasehold|fixed asset|pp&e|accumulated dep)/i;
    const nonPpeRe = /(software|licen|intangible|goodwill|patent|trademark|copyright|investment|deferred|loan)/i;
    const landRe = /(^|\b)land(\b|$)/i;
    const rdRe = /(r&d|research\s*&?\s*dev|research\s+and\s+development)/i;
    const extraPpe = ppeNamed.filter((a: any) => ppeNameRe.test(a.name) && !nonPpeRe.test(a.name)).map((a: any) => a.id);
    const ppe = [...new Set([...classes.flatMap((c: any) => [c.cost_account_id, c.depreciation_account_id]), ...extraPpe])];
    const landAccounts = ppeNamed.filter((a: any) => landRe.test(a.name) && !nonPpeRe.test(a.name)).map((a: any) => a.id);
    const rdAccounts = rdNamed.filter((a: any) => rdRe.test(a.name)).map((a: any) => a.id);
    const convention = q.convention ?? assumptions?.score_convention ?? 'strict';
    const allowClosingFallback = q.assetBasis ? q.assetBasis === 'closing_fallback' : convention === 'workbook';
    const sharePrice = assumptions?.share_price != null && Number(assumptions.share_price) > 0 ? String(assumptions.share_price) : null;
    const sharesOutstanding = assumptions?.shares_outstanding != null && Number(assumptions.shares_outstanding) > 0 ? String(assumptions.shares_outstanding) : null;
    const result = await this.calc.call('/v1/analysis/scores', {
      models, components, zones, years, history_start: historyStart,
      retained_earnings_accounts: retained.map((r: any) => r.account_id),
      ppe_accounts: ppe,
      land_accounts: landAccounts,
      rd_accounts: rdAccounts,
      share_price: sharePrice,
      shares_outstanding: sharesOutstanding,
      convention,
      allow_closing_assets_fallback: allowClosingFallback,
      primary_model: profile?.model_code ?? null,
    });
    return {
      ...this.meta(entity, period, current, comparative), ...result,
      convention,
      asset_basis: allowClosingFallback ? 'closing_fallback' : 'strict',
      assumptions_configured: Boolean(assumptions),
      profiles: profiles.map((p: any) => ({ code: p.code, label: p.label, description: p.description, model_code: p.model_code })),
      profile: profile ? { code: profile.code, label: profile.label, description: profile.description, model_code: profile.model_code } : null,
    };
  }

  async addPeer(actor: Actor, input: z.infer<typeof PeerBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [ratio] = await this.db.query('SELECT ratio_key FROM ratio_definitions WHERE ratio_key = ? AND is_active = 1', [input.ratioKey]);
    if (!ratio) throw new UnprocessableEntityException('This ratio is not available.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO peer_benchmarks (id, tenant_id, entity_id, ratio_key, peer_name, period_label, value, source_note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.ratioKey, input.peerName, input.periodLabel, input.value, input.sourceNote, actor.id, timestamp()],
      );
      await audit(tx, actor, 'analysis.peer_added', 'peer_benchmark', id, input);
    });
    return { id };
  }

  async removePeer(actor: Actor, id: string) {
    const [peer] = await this.db.query('SELECT entity_id FROM peer_benchmarks WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!peer || !canAccessEntity(actor, peer.entity_id)) throw new NotFoundException('Peer figure not found.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM peer_benchmarks WHERE id = ?', [id]);
      await audit(tx, actor, 'analysis.peer_removed', 'peer_benchmark', id);
    });
    return { ok: true };
  }

  /** X03 KPI Monitoring Scorecard: compares configured entity targets against live ratio/measure actuals. */
  async kpiScorecard(actor: Actor, q: z.infer<typeof Analysis>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const [report, targets] = await Promise.all([
      this.ratioReport(actor, entity, period, q.view, q.compare, {
        basis: q.basis,
        includeAssumedDebtService: q.includeAssumedDebtService,
      }),
      this.db.query(
        `SELECT id, kpi_key, label, target_value, tolerance_pct, direction, unit_code, is_active, sort_order, updated_at
         FROM entity_kpi_targets
         WHERE tenant_id = ? AND entity_id = ? AND is_active = 1
         ORDER BY sort_order, kpi_key`,
        [actor.tenantId, entity.id],
      ),
    ]);

    const ratioMap = new Map<string, any>((report.ratios ?? []).map((r: any) => [r.ratio_key, r]));
    const growthMap: Record<string, any> = report.growth ?? {};
    const measuresMap: Record<string, any> = report.measures ?? {};
    const cmpMeasuresMap: Record<string, any> = report.comparative_measures ?? {};

    const resolveActual = (key: string): { actual: number | null; comparative: number | null; unit: string } => {
      const r = ratioMap.get(key);
      if (r) {
        return {
          actual: r.value !== null && r.value !== undefined ? Number(r.value) : null,
          comparative: r.comparative !== null && r.comparative !== undefined ? Number(r.comparative) : null,
          unit: r.unit_code ?? 'PERCENT',
        };
      }
      if (key.endsWith('_growth')) {
        const mk = key.slice(0, -'_growth'.length);
        const g = growthMap[mk];
        return {
          actual: g?.change_pct != null ? Number(g.change_pct) : null,
          comparative: null,
          unit: 'PERCENT',
        };
      }
      if (measuresMap[key] !== undefined) {
        return {
          actual: measuresMap[key] != null ? Number(measuresMap[key]) : null,
          comparative: cmpMeasuresMap[key] != null ? Number(cmpMeasuresMap[key]) : null,
          unit: 'AMOUNT',
        };
      }
      return { actual: null, comparative: null, unit: 'PERCENT' };
    };

    const items = targets.map((t: any) => {
      const targetVal = Number(t.target_value);
      const tolPct = Number(t.tolerance_pct ?? 10);
      const { actual, comparative } = resolveActual(t.kpi_key);
      let variance: number | null = null;
      let variancePct: number | null = null;
      let status: 'ON_TRACK' | 'WATCH' | 'OFF_TRACK' | 'NOT_AVAILABLE' = 'NOT_AVAILABLE';
      if (actual !== null && Number.isFinite(actual)) {
        variance = Number((actual - targetVal).toFixed(4));
        variancePct = targetVal !== 0 ? Number((((actual - targetVal) / Math.abs(targetVal)) * 100).toFixed(2)) : null;
        const band = Math.max(Math.abs(targetVal) * (tolPct / 100), tolPct / 100);
        if (t.direction === 'LOWER') {
          status = actual <= targetVal ? 'ON_TRACK' : (actual - targetVal) <= band ? 'WATCH' : 'OFF_TRACK';
        } else {
          status = actual >= targetVal ? 'ON_TRACK' : (targetVal - actual) <= band ? 'WATCH' : 'OFF_TRACK';
        }
      }
      return {
        id: t.id,
        kpi_key: t.kpi_key,
        label: t.label,
        target_value: targetVal,
        tolerance_pct: tolPct,
        direction: t.direction,
        unit_code: t.unit_code,
        actual_value: actual,
        comparative_value: comparative,
        variance,
        variance_pct: variancePct,
        status,
      };
    });

    return {
      ...this.meta(entity, period, report.current_range, report.comparative_range),
      configured: targets.length > 0,
      basis_applied: report.basis_applied,
      summary: {
        total: items.length,
        on_track: items.filter((i: any) => i.status === 'ON_TRACK').length,
        watch: items.filter((i: any) => i.status === 'WATCH').length,
        off_track: items.filter((i: any) => i.status === 'OFF_TRACK').length,
        not_available: items.filter((i: any) => i.status === 'NOT_AVAILABLE').length,
      },
      items,
      available_kpis: (report.ratios ?? []).map((r: any) => ({
        kpi_key: r.ratio_key,
        label: r.label,
        unit_code: r.unit_code,
        direction: r.lower_is_better ? 'LOWER' : 'HIGHER',
        current_value: r.value !== null ? Number(r.value) : null,
      })),
    };
  }

  async saveKpiScorecard(actor: Actor, body: unknown) {
    const data = parse(KpiScorecardBody, body);
    await loadEntity(this.db, actor, data.entityId);
    const now = timestamp();
    await this.db.tx(async (tx) => {
      for (const item of data.targets) {
        const [existing] = await tx.query(
          'SELECT id FROM entity_kpi_targets WHERE entity_id = ? AND kpi_key = ?',
          [data.entityId, item.kpi_key],
        );
        if (existing) {
          await tx.run(
            `UPDATE entity_kpi_targets
             SET label = ?, target_value = ?, tolerance_pct = ?, direction = ?, unit_code = ?, is_active = ?, sort_order = ?, updated_by = ?, updated_at = ?
             WHERE id = ?`,
            [item.label, item.target_value, item.tolerance_pct, item.direction, item.unit_code, item.is_active ? 1 : 0, item.sort_order, actor.id, now, existing.id],
          );
        } else {
          await tx.run(
            `INSERT INTO entity_kpi_targets
             (id, tenant_id, entity_id, kpi_key, label, target_value, tolerance_pct, direction, unit_code, is_active, sort_order, updated_by, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [crypto.randomUUID(), actor.tenantId, data.entityId, item.kpi_key, item.label, item.target_value, item.tolerance_pct, item.direction, item.unit_code, item.is_active ? 1 : 0, item.sort_order, actor.id, now],
          );
        }
      }
      await audit(tx, actor, 'analysis.kpi_targets_updated', 'entity_kpi_targets', data.entityId, { count: data.targets.length });
    });
    return { ok: true, count: data.targets.length };
  }
}

const CompareBody = z.object({
  pairs: z.array(z.object({ key: z.string().min(1).max(64), current: z.string().regex(/^-?\d+(\.\d+)?$/).nullable(), previous: z.string().regex(/^-?\d+(\.\d+)?$/).nullable() })).min(1).max(200),
});

@Controller('analysis')
export class AnalysisController {
  constructor(@Inject(AnalysisService) private analysis: AnalysisService) {}

  @Get('statements')
  @RequirePermission('reports.read')
  statements(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.analysis.statements(actor, parse(Analysis, query));
  }

  @Get('ledger-sections')
  @RequirePermission('reports.read')
  ledgerSections(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.analysis.ledgerSections(actor, parse(Analysis, query));
  }

  @Get('ratios')
  @RequirePermission('reports.read')
  ratios(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.analysis.ratios(actor, parse(Analysis, query));
  }

  /** Change between two values for each pair, worked out by the engine: no percentage from a zero base or across a change of sign. */
  @Post('compare')
  @HttpCode(200)
  @RequirePermission('reports.read')
  compare(@Body() body: unknown) {
    return this.analysis.compare(parse(CompareBody, body));
  }

  @Get('working-capital')
  @RequirePermission('reports.read')
  workingCapital(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.analysis.workingCapital(actor, parse(Analysis, query));
  }

  @Get('scores')
  @RequirePermission('reports.read')
  scores(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.analysis.scores(actor, parse(Scores, query));
  }

  @Get('kpi-scorecard')
  @RequirePermission('reports.read')
  kpiScorecard(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.analysis.kpiScorecard(actor, parse(Analysis, query));
  }

  @Put('kpi-scorecard')
  @RequirePermission('treasury.manage')
  saveKpiScorecard(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.analysis.saveKpiScorecard(actor, body);
  }

  @Post('peers')
  @RequirePermission('treasury.manage')
  addPeer(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.analysis.addPeer(actor, parse(PeerBody, body));
  }

  @Delete('peers/:id')
  @RequirePermission('treasury.manage')
  removePeer(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.analysis.removePeer(actor, id);
  }
}
