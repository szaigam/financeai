import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Post, Put, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { AnalysisService } from '../treasury/analysis.js';
import { loadEntity } from '../../ledger/entities.js';
import { dayBefore, nextDay } from '../treasury/analysis.js';
import { addMonths, PlanningService } from './planning.js';

const FpaQuery = z.object({
  entityId: z.string().min(1), periodId: z.string().min(1), range: z.enum(['MTD', 'YTD']).default('MTD'),
  budgetId: z.string().optional(), forecastId: z.string().optional(),
});
/** The panels an FP&A view can show. */
const SECTIONS = ['trend', 'insights', 'plan_vs_actual', 'scenarios', 'drivers', 'shortcuts'] as const;
const ViewBody = z.object({
  viewCode: z.string().min(1).max(24),
  measures: z.array(z.string().min(1).max(48)).max(10).optional(),
  sections: z.array(z.enum(SECTIONS)).max(SECTIONS.length).optional(),
});
const FlexedBridgeBody = z.object({
  entityId: z.string().min(1),
  periodId: z.string().min(1),
  budgetGrowth: z.number().min(-1).max(10).optional(),
  revenueGrowth: z.number().min(-1).max(10).optional(),
  cogsGrowth: z.number().min(-1).max(10).optional(),
  opexGrowth: z.number().min(-1).max(10).optional(),
});
const AfnGrowthBody = z.object({
  entityId: z.string().min(1),
  periodId: z.string().min(1),
  plannedGrowth: z.number().min(-1).max(10).optional(),
  payoutRatio: z.number().min(0).max(1).optional(),
  netMarginS1: z.number().min(-5).max(5).optional(),
  targetHorizonRevenue: z.number().positive().optional(),
  horizonYears: z.number().int().min(1).max(20).optional(),
});
const ScenarioDriversBody = z.object({
  rev_growth_y1: z.number().optional(),
  growth_fade: z.number().optional(),
  gross_margin: z.number().optional(),
  sm_pct: z.number().optional(),
  rd_pct: z.number().optional(),
  ga_pct: z.number().optional(),
  capex_pct: z.number().optional(),
  dso: z.number().optional(),
  dio: z.number().optional(),
  dpo: z.number().optional(),
  interest_rate: z.number().optional(),
});
const ScenarioSuiteBody = z.object({
  entityId: z.string().min(1),
  periodId: z.string().min(1),
  activeScenario: z.string().min(1).max(24).optional(),
  // Left out, the platform setting fpa_forecast_years applies.
  horizonYears: z.number().int().min(1).max(15).optional(),
  scenarioOverrides: z.record(z.string(), ScenarioDriversBody).optional(),
});
const BootstrapForecastBody = z.object({
  entityId: z.string().min(1),
  periodId: z.string().min(1),
  name: z.string().trim().min(1).max(120).optional(),
  activeScenario: z.string().min(1).max(24).default('BASE'),
});

const shiftYear = (date: string, years: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${y + years}-${String(m).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
};
const ltmRange = (endDate: string) => ({ from: nextDay(shiftYear(endDate, -1)), to: endDate });
/** The measures FP&A compares, as the engine names them (planning MEASURES). */
const FPA_MEASURES = ['revenue', 'gross_profit', 'operating_expenses', 'ebitda', 'net_income'];

const list = (value: string | null | undefined) => (value ? value.split(',').map((v) => v.trim()).filter(Boolean) : []);

/**
 * FP&A: actuals from posted journals beside a budget and a forecast, as profit measures by month, and actual against
 * budget for the month or the year to date. Every figure is calculated by the engine from accounts and plan lines.
 */
@Injectable()
export class FpaService {
  constructor(
    @Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient, @Inject(PlanningService) private planning: PlanningService,
    @Inject(AnalysisService) private analysis: AnalysisService,
  ) {}

  /** A version chosen by id, or else the one covering the month, preferring a final (approved or locked) one, then the latest. */
  private async version(actor: Actor, entityId: string, kind: 'BUDGET' | 'FORECAST', month: string, id?: string) {
    const rows = await this.db.query(
      `SELECT v.id, v.name, v.status, v.start_month, v.months, s.label AS status_label, s.is_final FROM plan_versions v
       JOIN plan_version_statuses s ON s.code = v.status
       WHERE v.tenant_id = ? AND v.entity_id = ? AND v.kind = ? ${id ? 'AND v.id = ?' : ''}
       ORDER BY s.is_final DESC, v.updated_at DESC`,
      [actor.tenantId, entityId, kind, ...(id ? [id] : [])],
    );
    if (id && !rows.length) throw new NotFoundException('Plan version not found.');
    const covers = (v: any) => v.start_month <= month && month < addMonths(v.start_month, v.months);
    const chosen = id ? rows[0] : rows.find(covers) ?? null;
    return chosen ? { id: chosen.id as string, name: chosen.name as string, status: chosen.status as string, status_label: chosen.status_label as string, is_final: Boolean(chosen.is_final) } : null;
  }

  private async views(actor: Actor) {
    const [views, saved, byRole] = await Promise.all([
      this.db.query('SELECT code, label, description, measures, sections, is_custom FROM fpa_views ORDER BY sort_order'),
      this.db.query('SELECT view_code, measures, sections FROM user_fpa_views WHERE user_id = ?', [actor.id]),
      actor.roles.length ? this.db.query(`SELECT view_code FROM role_fpa_views WHERE role_code IN (?)`, [actor.roles]) : [],
    ]);
    const shaped = views.map((v) => ({
      code: v.code as string, label: v.label as string, description: v.description as string,
      is_custom: Boolean(v.is_custom), measures: list(v.measures), sections: list(v.sections),
    }));
    const own = saved[0];
    const code = own?.view_code ?? byRole[0]?.view_code ?? shaped[0]?.code;
    const base = shaped.find((v) => v.code === code) ?? shaped[0];
    // A custom view keeps the person's own measures and panels; any other view shows what it defines.
    const current = base?.is_custom && own?.view_code === base.code
      ? { ...base, measures: own.measures ? list(own.measures) : base.measures, sections: own.sections ? list(own.sections) : base.sections }
      : base;
    return { views: shaped, view: current };
  }

  async summary(actor: Actor, q: z.infer<typeof FpaQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND entity_id = ?', [q.periodId, entity.id]);
    if (!period) throw new NotFoundException('Period not found.');
    const month = `${String(period.start_date).slice(0, 7)}-01`;
    const [historyMonths, forecastMonths, driverCount, budget, forecast, lines, views] = await Promise.all([
      getSetting(this.db, 'dashboard_months'), getSetting(this.db, 'fpa_forecast_months'), getSetting(this.db, 'fpa_driver_count'),
      this.version(actor, entity.id, 'BUDGET', month, q.budgetId), this.version(actor, entity.id, 'FORECAST', month, q.forecastId),
      this.db.query('SELECT measure, label FROM finance_summary_lines WHERE measure IN (?)', [FPA_MEASURES]),
      this.views(actor),
    ]);

    const history = Array.from({ length: historyMonths }, (_, i) => addMonths(month, i - historyMonths + 1));
    const ahead = forecast ? Array.from({ length: forecastMonths }, (_, i) => addMonths(month, i + 1)) : [];
    const buckets = [...history, ...ahead];
    // The fiscal year to date runs from the first month of the fiscal year containing this period.
    const fyStartMonth = Number(entity.fiscal_year_start_month);
    const back = (Number(month.slice(5, 7)) - fyStartMonth + 12) % 12;
    const compare = q.range === 'MTD' ? [month] : Array.from({ length: back + 1 }, (_, i) => addMonths(month, i - back));

    const accounts = await this.db.query(
      `SELECT a.id, a.code, a.name, s.section FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ? AND s.statement = 'PL'`,
      [actor.tenantId],
    );
    const section = new Map(accounts.map((a) => [a.id as string, a.section as string]));
    const rows: { series: string; bucket: string; section: string; amount: string; key: string }[] = [];
    const actual = await this.planning.actuals(actor, entity.id, history[0], addMonths(month, 1));
    for (const [key, amount] of actual) {
      const [accountId, bucket] = key.split('|');
      if (section.has(accountId)) rows.push({ series: 'ACTUAL', bucket, section: section.get(accountId)!, amount, key: accountId });
    }
    for (const [series, version, months] of [['BUDGET', budget, buckets], ['FORECAST', forecast, [month, ...ahead]]] as const) {
      if (!version || !months.length) continue;
      const plan = await this.db.query(
        `SELECT account_id, DATE_FORMAT(period_start, '%Y-%m-01') AS bucket, SUM(amount) AS amount FROM plan_lines
         WHERE version_id = ? AND period_start IN (?) GROUP BY account_id, DATE_FORMAT(period_start, '%Y-%m-01')`,
        [version.id, months],
      );
      for (const p of plan) if (section.has(p.account_id)) rows.push({ series, bucket: p.bucket, section: section.get(p.account_id)!, amount: p.amount, key: p.account_id });
    }

    const computed = await this.calc.call('/v1/planning/measures', {
      series: ['ACTUAL', 'BUDGET', 'FORECAST'], buckets, rows, actual: 'ACTUAL', plan: budget ? 'BUDGET' : null, compare, driver_count: driverCount,
      complete_through: { ACTUAL: month },
    });
    const label = new Map(lines.map((l) => [l.measure as string, l.label as string]));
    const byId = new Map(accounts.map((a) => [a.id as string, a]));
    return {
      entity: { id: entity.id, name: entity.name, currency: entity.functional_currency, minor_units: entity.minor_units },
      period: { id: period.id, name: period.name, month }, range: q.range, compare, budget, forecast,
      measures: FPA_MEASURES.map((m) => ({ measure: m, label: label.get(m) ?? m })),
      months: computed.buckets.map((b: any) => ({ month: b.bucket, is_future: b.bucket > month, ...b.series })),
      comparison: computed.comparison.map((c: any) => ({ ...c, label: label.get(c.measure) ?? c.measure })),
      compared_months: computed.compared_buckets,
      drivers: computed.drivers.map((d: any) => ({ ...d, code: byId.get(d.key)?.code, name: byId.get(d.key)?.name })),
      ...views,
    };
  }

  /** Remembers the person's chosen view; for the custom view, also their own measures and panels. */
  async saveView(actor: Actor, input: z.infer<typeof ViewBody>) {
    const [view] = await this.db.query('SELECT code, is_custom FROM fpa_views WHERE code = ?', [input.viewCode]);
    if (!view) throw new UnprocessableEntityException('Unknown view.');
    const unknown = (input.measures ?? []).find((m) => !FPA_MEASURES.includes(m));
    if (unknown) throw new UnprocessableEntityException(`Unknown measure ${unknown}.`);
    const custom = Boolean(view.is_custom);
    await this.db.run(
      `INSERT INTO user_fpa_views (user_id, view_code, measures, sections, updated_at) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE view_code = VALUES(view_code), measures = COALESCE(VALUES(measures), measures), sections = COALESCE(VALUES(sections), sections), updated_at = VALUES(updated_at)`,
      [actor.id, view.code, custom && input.measures ? input.measures.join(',') : null, custom && input.sections ? input.sections.join(',') : null, timestamp()],
    );
    return { ok: true };
  }

  private async statementContext(actor: Actor, entityId: string, periodId: string) {
    const entity = await loadEntity(this.db, actor, entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND tenant_id = ? AND entity_id = ?', [periodId, actor.tenantId, entity.id]);
    if (!period) throw new NotFoundException('Period not found.');
    const curRange = ltmRange(period.end_date);
    const cmpRange = { from: shiftYear(curRange.from, -1), to: shiftYear(curRange.to, -1) };
    const [[cur, cmp], [assump]] = await Promise.all([
      this.analysis.measures(actor, entity.id, [curRange, cmpRange]),
      this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
    ]);
    return { entity, period, curRange, cmpRange, cur, cmp, assump: assump ?? null };
  }

  /** F03: Flexed Budget & 4-Step EBITDA Variance Bridge */
  async flexedBridge(actor: Actor, input: z.infer<typeof FlexedBridgeBody>) {
    const { entity, period, curRange, cur, cmp, assump } = await this.statementContext(actor, input.entityId, input.periodId);
    if ([cur.revenue, cmp.revenue, cur.cogs, cmp.cogs, cur.opex, cmp.opex].some((v) => v == null)) {
      return { valid: false, status: 'INCOMPLETE', missing_assumptions: ['revenue, cost of sales and operating expenses for both years'], reason: 'The ledger does not state these figures for both years.' };
    }

    const month = `${String(period.start_date).slice(0, 7)}-01`;
    const budget = await this.version(actor, entity.id, 'BUDGET', month);
    const explicitBySection = new Map<string, string>();
    if (budget) {
      const budgetEnd = `${curRange.to.slice(0, 7)}-01`;
      const budgetStart = `${curRange.from.slice(0, 7)}-01`;
      const planRows = await this.db.query(
        `SELECT s.section, SUM(pl.amount) AS total
         FROM plan_lines pl
         JOIN accounts a ON a.id = pl.account_id
         JOIN account_subtypes s ON s.code = a.subtype
         WHERE pl.version_id = ? AND pl.period_start BETWEEN ? AND ? AND s.statement = 'PL'
         GROUP BY s.section`,
        [budget.id, budgetStart, budgetEnd],
      );
      for (const r of planRows) explicitBySection.set(r.section, String(r.total));
    }

    const revGrowth = input.revenueGrowth ?? input.budgetGrowth ?? (assump?.revenue_growth_y1 != null ? Number(assump.revenue_growth_y1) : null);
    const cogsGrowth = input.cogsGrowth ?? input.budgetGrowth ?? revGrowth;
    const opexGrowth = input.opexGrowth ?? input.budgetGrowth ?? revGrowth;
    if (!explicitBySection.has('REVENUE') && revGrowth === null) {
      return {
        valid: false,
        status: 'INCOMPLETE',
        missing_assumptions: ['revenue_growth_y1'],
        reason: 'No budget plan covers this period and revenue_growth_y1 assumption is not set.',
      };
    }

    const lines: any[] = [
      {
        key: 'revenue', label: 'Revenue', prior_actual: cmp.revenue, actual: cur.revenue,
        budget_growth: revGrowth !== null ? String(revGrowth) : null,
        explicit_budget: explicitBySection.get('REVENUE') ?? null,
        cost_behavior: 'REVENUE',
      },
      {
        key: 'cogs', label: 'Cost of goods sold', prior_actual: cmp.cogs, actual: cur.cogs,
        budget_growth: cogsGrowth !== null ? String(cogsGrowth) : null,
        explicit_budget: explicitBySection.get('COGS') ?? null,
        cost_behavior: 'VARIABLE',
      },
      {
        key: 'opex', label: 'Operating expenses', prior_actual: cmp.opex, actual: cur.opex,
        budget_growth: opexGrowth !== null ? String(opexGrowth) : null,
        explicit_budget: explicitBySection.get('OPEX') ?? null,
        cost_behavior: 'FIXED',
      },
    ];
    const result = await this.calc.call('/v1/planning/fpa/flexed-bridge', { lines });
    return {
      entity: entity.name, currency: entity.functional_currency, period: period.name,
      budget_source: budget ? `PLAN:${budget.name}` : 'PRIOR_ACTUAL_WITH_GROWTH',
      ...result,
    };
  }

  /** F10: Sustainable Growth (SGR), Internal Growth (IGR) & Additional Funds Needed */
  async afnGrowth(actor: Actor, input: z.infer<typeof AfnGrowthBody>) {
    const { entity, period, cur, assump } = await this.statementContext(actor, input.entityId, input.periodId);
    const plannedGrowth = input.plannedGrowth ?? (assump?.revenue_growth_y1 != null ? Number(assump.revenue_growth_y1) : null);
    if (plannedGrowth === null) {
      return {
        valid: false,
        status: 'INCOMPLETE',
        missing_assumptions: ['revenue_growth_y1'],
        reason: 'Set revenue_growth_y1 assumption (or pass plannedGrowth) to compute SGR/IGR/AFN.',
      };
    }
    const payout = input.payoutRatio ?? (assump?.dividend_payout_ratio != null ? Number(assump.dividend_payout_ratio) : null);
    const needed = { net_income: cur.net_income, total_equity: cur.total_equity, total_assets: cur.total_assets, revenue: cur.revenue,
      short_term_investments: cur.short_term_investments, payables: cur.payables };
    const gaps = [...Object.entries(needed).filter(([, v]) => v == null).map(([k]) => k), ...(payout === null ? ['dividend_payout_ratio'] : [])];
    if (gaps.length) return { valid: false, status: 'INCOMPLETE', missing_assumptions: gaps, reason: `Missing: ${gaps.join(', ')}` };
    const result = await this.calc.call('/v1/planning/fpa/afn-growth', {
      net_income: cur.net_income,
      equity: cur.total_equity,
      total_assets: cur.total_assets,
      short_term_investments: cur.short_term_investments,
      payables: cur.payables,
      revenue_s0: cur.revenue,
      net_margin_s1: input.netMarginS1 !== undefined ? String(input.netMarginS1) : null,
      payout_ratio: String(payout),
      planned_growth: String(plannedGrowth),
      target_horizon_revenue: input.targetHorizonRevenue !== undefined ? String(input.targetHorizonRevenue) : null,
      horizon_years: input.horizonYears ?? Math.trunc(await getSetting(this.db, 'fpa_forecast_years')),
    });
    return { entity: entity.name, currency: entity.functional_currency, period: period.name, ...result };
  }

  /** F05 & F11: 5-Year Integrated Forecast, Base/Best/Worst Scenarios, 2D Grid & Tornado Sensitivity */
  async scenarioSuite(actor: Actor, input: z.infer<typeof ScenarioSuiteBody>) {
    const { entity, period, curRange, cur, assump } = await this.statementContext(actor, input.entityId, input.periodId);
    const baseOv = input.scenarioOverrides?.BASE;
    const toStr = (d: any) => Object.fromEntries(Object.entries(d ?? {}).map(([k, v]) => [k, String(v)]));
    // The engine derives the base year and every driver from the measures and the company's assumptions, and names
    // whatever is missing; nothing here fills a gap.
    const assumptionKeys = ['revenue_growth_y1', 'growth_fade_pp', 'capex_pct_revenue', 'terminal_growth_rate', 'dividend_payout_ratio',
      'scheduled_ltd_repayment', 'forecast_da_rate', 'days_in_year'];
    const rangeDays = Math.round((Date.parse(`${curRange.to}T00:00:00Z`) - Date.parse(`${curRange.from}T00:00:00Z`)) / 86_400_000) + 1;
    const base = await this.calc.call<any>('/v1/planning/fpa/base', {
      measures: cur,
      assumptions: Object.fromEntries(assumptionKeys.map((k) => [k, assump?.[k] == null ? null : String(assump[k])])),
      range_days: rangeDays,
      overrides: toStr(baseOv),
    });
    if (!base.valid) {
      return { valid: false, status: 'INCOMPLETE', missing_assumptions: base.missing_assumptions, reason: `Missing: ${base.missing_assumptions.join(', ')}` };
    }
    const shares = assump?.shares_outstanding != null && Number(assump.shares_outstanding) > 0 ? String(assump.shares_outstanding) : null;
    // The other scenarios are built by the engine from the base case with the rules in plan_scenario_shocks, and any
    // values the user entered for a scenario; nothing about a scenario is written here.
    const [shocks, settingRows] = await Promise.all([
      this.db.query('SELECT scenario_code AS scenario, driver, method, value, floor_value AS floor, cap_value AS cap FROM plan_scenario_shocks ORDER BY scenario_code, driver'),
      this.db.query("SELECT setting_key, value FROM platform_settings WHERE setting_key IN ('fpa_tornado_shift_pct', 'fpa_grid_growth_pct', 'fpa_grid_margin_steps_pp')"),
    ]);
    const settingOf = (key: string) => String(settingRows.find((r: any) => r.setting_key === key)?.value ?? '');
    const overrides = Object.fromEntries(Object.entries(input.scenarioOverrides ?? {}).filter(([code]) => code !== 'BASE').map(([code, v]) => [code, toStr(v)]));

    const result = await this.calc.call('/v1/planning/fpa/scenario-suite', {
      base_year_label: period.name,
      ...base.base,
      shares_outstanding: shares,
      days_in_year: base.days_in_year,
      horizon_years: input.horizonYears ?? Math.trunc(await getSetting(this.db, 'fpa_forecast_years')),
      active_scenario: input.activeScenario ?? 'BASE',
      scenarios: { BASE: base.drivers },
      shocks: shocks.map((s: any) => ({ ...s, value: String(s.value), floor: s.floor === null ? null : String(s.floor), cap: s.cap === null ? null : String(s.cap) })),
      overrides,
      tornado_shift_pct: settingOf('fpa_tornado_shift_pct'),
      grid_growth_pct: settingOf('fpa_grid_growth_pct').split(','),
      grid_margin_steps_pp: settingOf('fpa_grid_margin_steps_pp').split(','),
    });
    return { entity: entity.name, currency: entity.functional_currency, period: period.name, ...result };
  }

  /** Persists a 12-month derived FORECAST version from Scenario Year-1 projection into plan_versions & plan_lines. */
  async bootstrapForecast(actor: Actor, input: z.infer<typeof BootstrapForecastBody>) {
    const suite = await this.scenarioSuite(actor, {
      entityId: input.entityId,
      periodId: input.periodId,
      activeScenario: input.activeScenario,
    });
    if (!suite.valid || !suite.projection?.length) {
      throw new UnprocessableEntityException(suite.reason ?? 'Cannot generate forecast without baseline actuals and assumptions.');
    }
    const [period] = await this.db.query('SELECT ap.start_date, ap.end_date, le.fiscal_year_start_month FROM accounting_periods ap JOIN legal_entities le ON le.id = ap.entity_id WHERE ap.id = ?', [input.periodId]);
    const nextStart = addMonths(`${String(period.end_date).slice(0, 7)}-01`, 1);
    const planYear = Number(nextStart.slice(0, 4));
    const baseName = input.name ?? `Forecast FY${planYear} (${input.activeScenario})`;
    const y1 = suite.projection[0];

    const plAccounts = await this.db.query(
      `SELECT a.id, s.section FROM accounts a JOIN account_subtypes s ON s.code = a.subtype
       WHERE a.tenant_id = ? AND a.is_active = 1 AND s.statement = 'PL' ORDER BY a.code`,
      [actor.tenantId],
    );
    const firstBySection = new Map<string, string>();
    for (const a of plAccounts) {
      if (!firstBySection.has(a.section)) firstBySection.set(a.section, a.id);
    }
    const sectionTotals: [string, number][] = [
      ['REVENUE', Number(y1.revenue)],
      ['COGS', Number(y1.cogs)],
      ['OPEX', Number(y1.opex)],
      ['DEPRECIATION', Number(y1.depreciation)],
      ['FINANCE_COST', Number(y1.interest)],
      ['TAX', Number(y1.tax)],
    ];
    const monthlyRows: { accountId: string; periodStart: string; amount: string }[] = [];
    for (const [section, annualVal] of sectionTotals) {
      const accountId = firstBySection.get(section);
      if (!accountId || !Number.isFinite(annualVal) || annualVal === 0) continue;
      const monthly = (annualVal / 12).toFixed(4);
      for (let m = 0; m < 12; m += 1) {
        monthlyRows.push({ accountId, periodStart: addMonths(nextStart, m), amount: monthly });
      }
    }

    const versionId = crypto.randomUUID();
    const now = timestamp();
    let versionName = baseName;
    await this.db.tx(async (tx) => {
      const [{ last }] = await tx.query(
        'SELECT COALESCE(MAX(version_no), 0) AS last FROM plan_versions WHERE entity_id = ? AND kind = ? AND plan_year = ?',
        [input.entityId, 'FORECAST', planYear],
      );
      const nextNo = Number(last) + 1;
      const [taken] = await tx.query('SELECT id FROM plan_versions WHERE entity_id = ? AND kind = ? AND name = ?', [input.entityId, 'FORECAST', baseName]);
      if (taken) versionName = `${baseName} v${nextNo}`;
      await tx.run(
        `INSERT INTO plan_versions (id, tenant_id, entity_id, kind, plan_year, version_no, name, notes, start_month, months, is_rolling, based_on_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, 'FORECAST', ?, ?, ?, ?, ?, 12, 0, NULL, ?, ?, ?)`,
        [versionId, actor.tenantId, input.entityId, planYear, nextNo, versionName, `Derived 1/12 monthly allocation from ${input.activeScenario} 5-year forecast model`, nextStart, actor.id, now, now],
      );
      const trace = `Derived 1/12 monthly allocation from ${input.activeScenario} scenario`;
      for (const line of monthlyRows) {
        await tx.run(
          `INSERT INTO plan_lines (id, tenant_id, version_id, account_id, dimension_id, period_start, amount, source_code, trace)
           VALUES (?, ?, ?, ?, NULL, ?, ?, 'MANUAL', ?)`,
          [crypto.randomUUID(), actor.tenantId, versionId, line.accountId, line.periodStart, line.amount, trace],
        );
      }
    });
    return { ok: true, id: versionId, name: versionName, start_month: nextStart, months: 12, line_count: monthlyRows.length };
  }
}

@Controller('planning/fpa')
export class FpaController {
  constructor(@Inject(FpaService) private fpa: FpaService) {}

  @Get()
  @RequirePermission('planning.read')
  summary(@CurrentActor() actor: Actor, @Query() q: unknown) { return this.fpa.summary(actor, parse(FpaQuery, q)); }

  @Put('view')
  @RequirePermission('planning.read')
  saveView(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.fpa.saveView(actor, parse(ViewBody, body)); }

  @Post('flexed-bridge')
  @HttpCode(200)
  @RequirePermission('planning.read')
  flexedBridge(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.fpa.flexedBridge(actor, parse(FlexedBridgeBody, body));
  }

  @Post('afn-growth')
  @HttpCode(200)
  @RequirePermission('planning.read')
  afnGrowth(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.fpa.afnGrowth(actor, parse(AfnGrowthBody, body));
  }

  @Post('scenario-suite')
  @HttpCode(200)
  @RequirePermission('planning.read')
  scenarioSuite(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.fpa.scenarioSuite(actor, parse(ScenarioSuiteBody, body));
  }

  @Post('bootstrap-forecast')
  @RequirePermission('planning.edit')
  bootstrapForecast(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.fpa.bootstrapForecast(actor, parse(BootstrapForecastBody, body));
  }
}
