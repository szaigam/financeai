import { Body, Controller, Get, Inject, Injectable, NotFoundException, Put, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { loadEntity } from '../../ledger/entities.js';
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
}
