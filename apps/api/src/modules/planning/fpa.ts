import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Post, Put, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { ledgerBalances } from '../../ledger/balances.js';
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
  horizonYears: z.number().int().min(1).max(15).default(5),
  scenarioOverrides: z.record(z.string(), ScenarioDriversBody).optional(),
});
const BootstrapForecastBody = z.object({
  entityId: z.string().min(1),
  periodId: z.string().min(1),
  name: z.string().trim().min(1).max(120).optional(),
  activeScenario: z.string().min(1).max(24).default('BASE'),
});

const signed = (r: any) => (r.normal_side === 'CREDIT' ? Number(r.credit) - Number(r.debit) : Number(r.debit) - Number(r.credit));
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
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient, @Inject(PlanningService) private planning: PlanningService) {}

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
    const [plCur, plCmp, bsCur, [assump]] = await Promise.all([
      ledgerBalances(this.db, actor.tenantId, entity.id, curRange),
      ledgerBalances(this.db, actor.tenantId, entity.id, cmpRange),
      ledgerBalances(this.db, actor.tenantId, entity.id, { to: curRange.to }),
      this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
    ]);
    return { entity, period, curRange, cmpRange, plCur, plCmp, bsCur, assump: assump ?? null };
  }

  /** F03: Flexed Budget & 4-Step EBITDA Variance Bridge */
  async flexedBridge(actor: Actor, input: z.infer<typeof FlexedBridgeBody>) {
    const { entity, period, curRange, plCur, plCmp, assump } = await this.statementContext(actor, input.entityId, input.periodId);
    const sumSec = (rows: any[], sec: string) => rows.filter((r) => r.statement === 'PL' && r.section === sec).reduce((s, r) => s + signed(r), 0);
    const curRev = sumSec(plCur, 'REVENUE');
    const priorRev = sumSec(plCmp, 'REVENUE');
    const curCogs = sumSec(plCur, 'COGS');
    const priorCogs = sumSec(plCmp, 'COGS');
    const curOpex = sumSec(plCur, 'OPEX');
    const priorOpex = sumSec(plCmp, 'OPEX');

    const month = `${String(period.start_date).slice(0, 7)}-01`;
    const budget = await this.version(actor, entity.id, 'BUDGET', month);
    const explicitBySection = new Map<string, number>();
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
      for (const r of planRows) explicitBySection.set(r.section, Number(r.total));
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
        key: 'revenue', label: 'Revenue', prior_actual: String(priorRev), actual: String(curRev),
        budget_growth: revGrowth !== null ? String(revGrowth) : null,
        explicit_budget: explicitBySection.has('REVENUE') ? String(explicitBySection.get('REVENUE')) : null,
        cost_behavior: 'REVENUE',
      },
      {
        key: 'cogs', label: 'Cost of goods sold', prior_actual: String(priorCogs), actual: String(curCogs),
        budget_growth: cogsGrowth !== null ? String(cogsGrowth) : null,
        explicit_budget: explicitBySection.has('COGS') ? String(explicitBySection.get('COGS')) : null,
        cost_behavior: 'VARIABLE',
      },
      {
        key: 'opex', label: 'Operating expenses', prior_actual: String(priorOpex), actual: String(curOpex),
        budget_growth: opexGrowth !== null ? String(opexGrowth) : null,
        explicit_budget: explicitBySection.has('OPEX') ? String(explicitBySection.get('OPEX')) : null,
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
    const { entity, period, plCur, bsCur, assump } = await this.statementContext(actor, input.entityId, input.periodId);
    const sumPl = (sec: string) => plCur.filter((r) => r.statement === 'PL' && r.section === sec).reduce((s, r) => s + signed(r), 0);
    const sumSub = (...subs: string[]) => bsCur.filter((r) => subs.includes(r.subtype)).reduce((s, r) => s + signed(r), 0);

    const revS0 = sumPl('REVENUE');
    const gp = revS0 - sumPl('COGS');
    const ebit = gp - sumPl('OPEX') - sumPl('DEPRECIATION') + sumPl('OTHER_INCOME');
    const netIncome = ebit - sumPl('FINANCE_COST') - sumPl('TAX');
    const totalAssets = sumSub('CASH', 'SHORT_TERM_INVESTMENT', 'RECEIVABLES', 'INVENTORY', 'OTHER_CURRENT_ASSET', 'NON_CURRENT_ASSET');
    const equity = sumSub('EQUITY');
    const sti = sumSub('SHORT_TERM_INVESTMENT');
    const payables = sumSub('PAYABLES');

    const plannedGrowth = input.plannedGrowth ?? (assump?.revenue_growth_y1 != null ? Number(assump.revenue_growth_y1) : null);
    if (plannedGrowth === null) {
      return {
        valid: false,
        status: 'INCOMPLETE',
        missing_assumptions: ['revenue_growth_y1'],
        reason: 'Set revenue_growth_y1 assumption (or pass plannedGrowth) to compute SGR/IGR/AFN.',
      };
    }
    const payout = input.payoutRatio ?? (assump?.dividend_payout_ratio != null ? Number(assump.dividend_payout_ratio) : 0);
    const revS1 = revS0 * (1 + plannedGrowth);
    const result = await this.calc.call('/v1/planning/fpa/afn-growth', {
      net_income: String(netIncome),
      equity: String(equity),
      total_assets: String(totalAssets),
      short_term_investments: String(sti),
      payables: String(payables),
      revenue_s0: String(revS0),
      revenue_s1: String(revS1),
      net_margin_s1: input.netMarginS1 !== undefined ? String(input.netMarginS1) : null,
      payout_ratio: String(payout),
      planned_growth: String(plannedGrowth),
      target_horizon_revenue: input.targetHorizonRevenue !== undefined ? String(input.targetHorizonRevenue) : null,
      horizon_years: input.horizonYears ?? 5,
    });
    return { entity: entity.name, currency: entity.functional_currency, period: period.name, ...result };
  }

  /** F05 & F11: 5-Year Integrated Forecast, Base/Best/Worst Scenarios, 2D Grid & Tornado Sensitivity */
  async scenarioSuite(actor: Actor, input: z.infer<typeof ScenarioSuiteBody>) {
    const { entity, period, plCur, bsCur, assump } = await this.statementContext(actor, input.entityId, input.periodId);
    const sumPl = (sec: string) => plCur.filter((r) => r.statement === 'PL' && r.section === sec).reduce((s, r) => s + signed(r), 0);
    const sumSub = (...subs: string[]) => bsCur.filter((r) => subs.includes(r.subtype)).reduce((s, r) => s + signed(r), 0);

    const rev = sumPl('REVENUE');
    const cogs = sumPl('COGS');
    const opexRows = plCur.filter((r) => r.statement === 'PL' && r.section === 'OPEX');
    const smTotal = opexRows.filter((r) => /(sales|marketing|s&m|selling)/i.test(r.name)).reduce((s, r) => s + signed(r), 0);
    const rdTotal = opexRows.filter((r) => /(r&d|research\s*&?\s*dev|research\s+and\s+development)/i.test(r.name)).reduce((s, r) => s + signed(r), 0);
    const opexTotal = sumPl('OPEX');
    const gaTotal = Math.max(0, opexTotal - smTotal - rdTotal);
    const da = sumPl('DEPRECIATION');
    const interest = sumPl('FINANCE_COST');
    const tax = sumPl('TAX');
    const gp = rev - cogs;
    const pbt = gp - opexTotal - da + sumPl('OTHER_INCOME') - interest;

    const ncaRows = bsCur.filter((r) => r.subtype === 'NON_CURRENT_ASSET');
    const nonPpeRe = /(software|licen|intangible|goodwill|patent|trademark|copyright|investment|deferred|loan)/i;
    const landRe = /(^|\b)land(\b|$)/i;
    const landVal = ncaRows.filter((r) => landRe.test(r.name) && !nonPpeRe.test(r.name)).reduce((s, r) => s + signed(r), 0);
    const ncaTotal = sumSub('NON_CURRENT_ASSET');
    const depPpe = Math.max(0, ncaTotal - landVal);

    const cash = sumSub('CASH');
    const sti = sumSub('SHORT_TERM_INVESTMENT');
    const ar = sumSub('RECEIVABLES');
    const inv = sumSub('INVENTORY');
    const ap = sumSub('PAYABLES');
    const debt = bsCur.filter((r) => r.is_debt).reduce((s, r) => s + signed(r), 0);
    const equity = sumSub('EQUITY');
    const scRows = bsCur.filter((r) => r.subtype === 'EQUITY' && /(capital|common\s+stock|share\s+capital|paid.?in)/i.test(r.name));
    const shareCapital = scRows.reduce((s, r) => s + signed(r), 0);
    const retainedEarnings = equity - shareCapital;

    const missing: string[] = [];
    const baseOv = input.scenarioOverrides?.BASE;
    const gY1 = baseOv?.rev_growth_y1 ?? (assump?.revenue_growth_y1 != null ? Number(assump.revenue_growth_y1) : null);
    const termG = assump?.terminal_growth_rate != null ? Number(assump.terminal_growth_rate) : null;
    const capexPct = baseOv?.capex_pct ?? (assump?.capex_pct_revenue != null ? Number(assump.capex_pct_revenue) : null);
    const depRate = assump?.forecast_da_rate != null ? Number(assump.forecast_da_rate) : (depPpe > 0 ? da / depPpe : null);

    if (gY1 === null) missing.push('revenue_growth_y1');
    if (termG === null) missing.push('terminal_growth_rate');
    if (capexPct === null) missing.push('capex_pct_revenue');
    if (depRate === null) missing.push('forecast_da_rate');
    if (missing.length || rev <= 0) {
      return {
        valid: false,
        status: 'INCOMPLETE',
        missing_assumptions: missing,
        reason: rev <= 0
          ? 'Base revenue must be positive.'
          : `Missing forecast assumptions in Company Assumptions: ${missing.join(', ')}`,
      };
    }

    const days = assump?.days_in_year != null ? Number(assump.days_in_year) : 365;
    const gmBase = rev > 0 ? gp / rev : 0;
    const smPctBase = rev > 0 ? smTotal / rev : 0;
    const rdPctBase = rev > 0 ? rdTotal / rev : 0;
    const gaPctBase = rev > 0 ? gaTotal / rev : 0;
    const dsoBase = rev > 0 ? (ar / rev) * days : 0;
    const dioBase = cogs > 0 ? (inv / cogs) * days : 0;
    const dpoBase = cogs > 0 ? (ap / cogs) * days : 0;
    const effRate = debt > 0 ? interest / debt : 0;
    const effTax = pbt > 0 ? tax / pbt : 0;
    const fade = assump?.growth_fade_pp != null ? Number(assump.growth_fade_pp) : 0;
    const payout = assump?.dividend_payout_ratio != null ? Number(assump.dividend_payout_ratio) : 0;
    const schedRepay = assump?.scheduled_ltd_repayment != null ? Number(assump.scheduled_ltd_repayment) : 0;
    const shares = assump?.shares_outstanding != null && Number(assump.shares_outstanding) > 0 ? String(assump.shares_outstanding) : null;

    const toStr = (d: any) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, String(v)]));
    const baseDrv = {
      rev_growth_y1: baseOv?.rev_growth_y1 ?? gY1!,
      growth_fade: baseOv?.growth_fade ?? fade,
      gross_margin: baseOv?.gross_margin ?? gmBase,
      sm_pct: baseOv?.sm_pct ?? smPctBase,
      rd_pct: baseOv?.rd_pct ?? rdPctBase,
      ga_pct: baseOv?.ga_pct ?? gaPctBase,
      capex_pct: baseOv?.capex_pct ?? capexPct!,
      dso: baseOv?.dso ?? dsoBase,
      dio: baseOv?.dio ?? dioBase,
      dpo: baseOv?.dpo ?? dpoBase,
      interest_rate: baseOv?.interest_rate ?? effRate,
    };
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
      base_revenue: String(rev),
      base_depreciable_ppe: String(depPpe),
      base_land: String(landVal),
      base_total_debt: String(debt),
      base_cash: String(cash),
      base_sti: String(sti),
      base_ar: String(ar),
      base_inventory: String(inv),
      base_ap: String(ap),
      base_retained_earnings: String(retainedEarnings),
      base_share_capital: String(shareCapital),
      terminal_growth: String(termG),
      depreciation_rate: String(depRate),
      tax_rate: String(effTax),
      payout_ratio: String(payout),
      scheduled_debt_repayment: String(schedRepay),
      shares_outstanding: shares,
      days_in_year: days,
      horizon_years: input.horizonYears,
      active_scenario: input.activeScenario ?? 'BASE',
      scenarios: { BASE: toStr(baseDrv) },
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
      horizonYears: 5,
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
