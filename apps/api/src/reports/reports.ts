import { Controller, Get, Inject, Injectable, NotFoundException, Query } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, getSetting } from '../db/db.js';
import { parse } from '../http.js';
import { addLedgerRows, flowMonths, ledgerBalances } from '../ledger/balances.js';
import { loadEntity } from '../ledger/entities.js';
import { nextDay, ranges as sharedRanges } from '../modules/treasury/analysis.js';

const Base = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
const Statement = Base.extend({
  view: z.enum(['period', 'ytd', 'ltm']).default('period'),
  compare: z.enum(['previous', 'year']).default('year'),
});
const Dashboard = Base.extend({ months: z.coerce.number().int().min(2).max(36).optional() });
const Overview = Base.extend({
  range: z.enum(['MTD', 'QTD', 'YTD']).default('MTD'),
  dimensionId: z.string().optional(),
  targetCurrency: z.string().optional(),
});

interface Range { from?: string; to: string }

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

function dayBefore(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/** The first day of the month `months` away from the month holding `date`. */
function monthStart(date: string, months: number): string {
  const [y, m] = date.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return d.toISOString().slice(0, 10);
}

function monthEnd(date: string): string {
  return dayBefore(monthStart(date, 1));
}

@Injectable()
export class ReportsService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient) {}

  private async scope(actor: Actor, entityId: string, periodId: string) {
    const entity = await loadEntity(this.db, actor, entityId);
    const [period] = await this.db.query(
      'SELECT * FROM accounting_periods WHERE id = ? AND tenant_id = ? AND entity_id = ?', [periodId, actor.tenantId, entityId],
    );
    if (!period) throw new NotFoundException('Period not found.');
    return { entity, period };
  }

  private async layout(statement: string): Promise<any[]> {
    const rows = await this.db.query(
      'SELECT kind, line_key, label, emphasis FROM statement_lines WHERE statement = ? ORDER BY sort_order', [statement],
    );
    return rows.map((r) => ({ ...r, emphasis: Boolean(r.emphasis) }));
  }

  /** Posted amounts per account. A REVERSED journal stays in the ledger, offset by its reversal. */
  private balances(actor: Actor, entityId: string, range: Range, dimensionId?: string) {
    return ledgerBalances(this.db, actor.tenantId, entityId, range, dimensionId);
  }

  private meta(entity: any, period: any, extra: object = {}) {
    return {
      entity: entity.name,
      currency: entity.functional_currency,
      minor_units: entity.minor_units,
      standard: entity.accounting_standard,
      period: period.name,
      period_status: period.status,
      ...extra,
    };
  }

  async trialBalance(actor: Actor, q: z.infer<typeof Base>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const fyStart = fiscalYearStart(period.start_date, entity.fiscal_year_start_month);
    const [prior, ytd, current, labels] = await Promise.all([
      this.balances(actor, q.entityId, { to: dayBefore(fyStart) }),
      this.balances(actor, q.entityId, { from: fyStart, to: dayBefore(period.start_date) }),
      this.balances(actor, q.entityId, { from: period.start_date, to: period.end_date }),
      this.layout('TB'),
    ]);
    const merged = new Map<string, any>();
    const put = (rows: any[], debitKey: string, creditKey: string) => {
      for (const r of rows) {
        const row = merged.get(r.account_id) ?? {
          account_id: r.account_id, code: r.code, name: r.name, type: r.account_type, statement: r.statement,
          prior_year_debit: '0', prior_year_credit: '0', year_to_open_debit: '0',
          year_to_open_credit: '0', period_debit: '0', period_credit: '0',
        };
        row[debitKey] = r.debit;
        row[creditKey] = r.credit;
        merged.set(r.account_id, row);
      }
    };
    put(prior, 'prior_year_debit', 'prior_year_credit');
    put(ytd, 'year_to_open_debit', 'year_to_open_credit');
    put(current, 'period_debit', 'period_credit');
    // The side each account's kind normally carries and its tags, for the engine's checks (wrong-side and suspense balances).
    const [sides, tags, contra] = await Promise.all([
      this.db.query('SELECT a.id, s.normal_side FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ?', [actor.tenantId]),
      this.db.query('SELECT account_id, view_code FROM plan_account_tags WHERE tenant_id = ?', [actor.tenantId]),
      // Contra accounts, as the company's own set-up names them: each asset class's accumulated depreciation, and the
      // expected-credit-loss allowance. Their balance sits opposite their kind by design.
      this.db.query(
        `SELECT depreciation_account_id AS account_id FROM asset_classes WHERE tenant_id = ? AND depreciation_account_id IS NOT NULL
         UNION SELECT account_id FROM control_accounts WHERE tenant_id = ? AND role_code = 'ECL_ALLOWANCE'`,
        [actor.tenantId, actor.tenantId],
      ),
    ]);
    const sideOf = new Map(sides.map((r: any) => [r.id, r.normal_side]));
    const contraIds = new Set(contra.map((r: any) => r.account_id));
    const rows = [...merged.values()].sort((a, b) => a.code.localeCompare(b.code)).map((r) => ({
      ...r, normal_side: sideOf.get(r.account_id) ?? null,
      tags: [...tags.filter((t: any) => t.account_id === r.account_id).map((t: any) => t.view_code), ...(contraIds.has(r.account_id) ? ['CONTRA'] : [])],
    }));
    return {
      ...this.meta(entity, period),
      ...(await this.calc.call('/v1/trial-balance', {
        rows, prior_result_label: labels.find((l) => l.line_key === 'prior_result')?.label,
      })),
    };
  }

  /** The same ranges as the analysis reports (period, year to date, last twelve months), so the screens agree. */
  private ranges(entity: any, period: any, view: string, compare: string) {
    return sharedRanges(entity, period, view, compare);
  }

  async incomeStatement(actor: Actor, q: z.infer<typeof Statement>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const { current, comparative } = this.ranges(entity, period, q.view, q.compare);
    const [cur, cmp, layout] = await Promise.all([
      this.balances(actor, q.entityId, current), this.balances(actor, q.entityId, comparative), this.layout('PL'),
    ]);
    const result = await this.calc.call('/v1/statements/income', { layout, current: cur, comparative: cmp });
    return { ...this.meta(entity, period, { current_range: current, comparative_range: comparative }), ...result };
  }

  async balanceSheet(actor: Actor, q: z.infer<typeof Base>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const comparativeDate = shiftYear(period.end_date, -1);
    const [cur, cmp, layout] = await Promise.all([
      this.balances(actor, q.entityId, { to: period.end_date }),
      this.balances(actor, q.entityId, { to: comparativeDate }),
      this.layout('BS'),
    ]);
    const result = await this.calc.call('/v1/statements/balance-sheet', { layout, current: cur, comparative: cmp });
    return { ...this.meta(entity, period, { as_of: period.end_date, comparative_as_of: comparativeDate }), ...result };
  }

  async cashFlow(actor: Actor, q: z.infer<typeof Statement>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const { current } = this.ranges(entity, period, q.view, q.compare);
    const [movements, opening, layout, [uploaded]] = await Promise.all([
      this.balances(actor, q.entityId, current),
      this.balances(actor, q.entityId, { to: dayBefore(current.from) }),
      this.layout('CF'),
      this.db.query(
        `SELECT COUNT(*) AS n FROM journals WHERE tenant_id = ? AND entity_id = ? AND source = 'STATEMENT_IMPORT' AND status = 'POSTED' AND journal_date BETWEEN ? AND ?`,
        [actor.tenantId, q.entityId, current.from, current.to],
      ),
    ]);
    const result = await this.calc.call('/v1/statements/cash-flow', { movements, opening });
    const labels = Object.fromEntries(layout.map((l) => [l.line_key, l.label]));
    // The same rule as the ratio report: the first uploaded balance sheet states balances, so its "movements" are the
    // whole position. The statement still reconciles, but it is not that year's cash flow, and the reader is told so.
    const notice = opening.length === 0 && Number(uploaded.n)
      ? 'This range holds the first uploaded balance sheet and nothing is recorded before it, so the figures below build the whole position from zero rather than showing the year\'s cash flow. Upload the previous year\'s balance sheet to see it.'
      : null;
    return { ...this.meta(entity, period, { range: current, labels }), ...result, notice };
  }

  /**
   * The direct method: every posted journal in the range that moved a cash account, read line by line by the engine.
   * Lines and their mapping are data (direct_cash_flow_lines, direct_cash_flow_map). Where the range holds uploaded
   * statements, the journals carry balance movements rather than transactions, so the lines are derived from them (the
   * standard derivation: receipts are revenue less the increase in receivables, and so on) and the reader is told so.
   */
  async cashFlowDirect(actor: Actor, q: z.infer<typeof Statement>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const { current } = this.ranges(entity, period, q.view, q.compare);
    const [rows, lines, map, [opening], [uploaded]] = await Promise.all([
      this.db.query(
        `SELECT j.id AS journal_id, a.subtype, a.cash_flow_tag, l.base_debit AS debit, l.base_credit AS credit
         FROM journals j JOIN journal_lines l ON l.journal_id = j.id JOIN accounts a ON a.id = l.account_id
         WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED', 'REVERSED') AND j.journal_date BETWEEN ? AND ?
           AND EXISTS (SELECT 1 FROM journal_lines c JOIN accounts ca ON ca.id = c.account_id WHERE c.journal_id = j.id AND ca.cash_flow_tag = 'CASH')
         ORDER BY j.journal_date, j.id, l.line_no`, [actor.tenantId, q.entityId, current.from, current.to],
      ),
      this.db.query('SELECT code, activity, label, sort_order FROM direct_cash_flow_lines ORDER BY sort_order'),
      this.db.query('SELECT activity, subtype_code, line_code FROM direct_cash_flow_map'),
      this.db.query(
        `SELECT SUM(l.base_debit - l.base_credit) AS cash FROM journals j JOIN journal_lines l ON l.journal_id = j.id JOIN accounts a ON a.id = l.account_id
         WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED', 'REVERSED') AND j.journal_date < ? AND a.cash_flow_tag = 'CASH'`,
        [actor.tenantId, q.entityId, current.from],
      ),
      this.db.query(
        `SELECT COUNT(*) AS n FROM journals WHERE tenant_id = ? AND entity_id = ? AND source = 'STATEMENT_IMPORT' AND status = 'POSTED' AND journal_date BETWEEN ? AND ?`,
        [actor.tenantId, q.entityId, current.from, current.to],
      ),
    ]);
    const journals = new Map<string, any[]>();
    for (const r of rows) {
      if (!journals.has(r.journal_id)) journals.set(r.journal_id, []);
      journals.get(r.journal_id)!.push({ subtype: r.subtype, cash_flow_tag: r.cash_flow_tag, debit: String(r.debit), credit: String(r.credit) });
    }
    const result = await this.calc.call('/v1/statements/cash-flow-direct', {
      journals: [...journals].map(([journal_id, ls]) => ({ journal_id, lines: ls })),
      lines, map, opening_cash: opening?.cash === null || opening?.cash === undefined ? '0' : String(opening.cash),
    });
    const notice = Number(uploaded.n)
      ? 'This range holds uploaded statements, which post balance movements rather than transactions, so these lines are derived from those movements (for example, receipts are revenue less the increase in receivables).'
      : null;
    return { ...this.meta(entity, period, { range: current }), method: 'DIRECT', ...result, notice };
  }

  /** Opening equity, the period's result and every journal that moved an equity account, closing to the balance sheet. */
  async equityChanges(actor: Actor, q: z.infer<typeof Statement>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const { current } = this.ranges(entity, period, q.view, q.compare);
    const [opening, movementsInPeriod, closing, layout, journals] = await Promise.all([
      this.balances(actor, q.entityId, { to: dayBefore(current.from) }),
      this.balances(actor, q.entityId, current),
      this.balances(actor, q.entityId, { to: current.to }),
      this.layout('SOCE'),
      this.db.query(
        `SELECT j.id AS journal_id, CONCAT(COALESCE(j.number, ''), ' ', DATE_FORMAT(j.journal_date, '%Y-%m-%d'), ' ', j.narration) AS label,
           l.account_id, SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id JOIN account_subtypes s ON s.code = a.subtype
         WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date BETWEEN ? AND ?
           AND s.statement = 'BS' AND s.section = 'EQUITY'
         GROUP BY j.id, j.number, j.journal_date, j.narration, l.account_id ORDER BY j.journal_date, j.number`,
        [actor.tenantId, q.entityId, current.from, current.to],
      ),
    ]);
    const result = await this.calc.call('/v1/statements/equity', {
      opening, period: movementsInPeriod, closing, movements: journals.map((m) => ({ ...m, label: m.label.trim() })),
    });
    const labels = Object.fromEntries(layout.map((l) => [l.line_key, l.label]));
    return { ...this.meta(entity, period, { range: current, labels }), ...result };
  }

  /**
   * The executive overview. MTD is the selected month against the one before; QTD the fiscal quarter to date against the
   * same months of the quarter before; YTD the fiscal year to date against the same months a year earlier.
   */
  async overview(actor: Actor, q: z.infer<typeof Overview>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const fy = fiscalYearStart(period.start_date, entity.fiscal_year_start_month);
    const monthsIntoYear = (Number(period.start_date.slice(0, 4)) - Number(fy.slice(0, 4))) * 12 + Number(period.start_date.slice(5, 7)) - Number(fy.slice(5, 7));
    const quarterStart = monthStart(fy, Math.floor(monthsIntoYear / 3) * 3);
    const ranges = {
      MTD: { current: { from: period.start_date, to: period.end_date }, previous: { from: monthStart(period.start_date, -1), to: dayBefore(period.start_date) } },
      QTD: { current: { from: quarterStart, to: period.end_date }, previous: { from: monthStart(quarterStart, -3), to: monthEnd(monthStart(period.start_date, -3)) } },
      YTD: { current: { from: fy, to: period.end_date }, previous: { from: shiftYear(fy, -1), to: shiftYear(period.end_date, -1) } },
    }[q.range];
    const [assumpRow] = await this.db.query(
      'SELECT days_in_year FROM entity_financial_assumptions WHERE entity_id = ?',
      [q.entityId],
    );
    const daysInYear = assumpRow?.days_in_year != null ? Number(assumpRow.days_in_year) : 365;
    const annualImportPeriods = await this.db.query(
      `SELECT DISTINCT j.period_id, j.journal_date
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
      [actor.tenantId, q.entityId],
    );
    const annualPeriodIds = new Set(annualImportPeriods.map((r: any) => String(r.period_id)));
    const annualDates = annualImportPeriods.map((r: any) => String(r.journal_date).slice(0, 10));
    const hasAnnualInRange = (r: { from: string; to: string }) => annualDates.some((d) => d >= r.from && d <= r.to);

    const load = async (r: { from: string; to: string }, label: string) => {
      const [movements, closing, opening, months] = await Promise.all([
        this.balances(actor, q.entityId, r, q.dimensionId),
        this.balances(actor, q.entityId, { to: r.to }, q.dimensionId),
        this.balances(actor, q.entityId, { to: dayBefore(r.from) }, q.dimensionId),
        flowMonths(this.db, q.entityId, r.from, r.to),
      ]);
      const dataBasis = hasAnnualInRange(r) && q.range !== 'YTD' ? 'ANNUAL_LUMP_SUM' : 'ACTUAL_MOVEMENT';
      // Nothing recorded before an uploaded statement in the range: its figures are balances, so no cash flow is derived.
      const openingUnknown = opening.length === 0 && hasAnnualInRange(r);
      return { label, start: r.from, end: r.to, days_in_year: daysInYear, flow_months: months, data_basis: dataBasis, movements, closing, opening, opening_unknown: openingUnknown };
    };
    const label = (r: { from: string; to: string }) => (r.from.slice(0, 7) === r.to.slice(0, 7) ? r.from.slice(0, 7) : `${r.from.slice(0, 7)} to ${r.to.slice(0, 7)}`);
    const count = await getSetting(this.db, 'dashboard_months');
    // Annual statements put a year in one month, so the trend groups three financial years; the monthly views still show the usual months.
    const loadCount = annualDates.length ? Math.max(count, 36) : count;
    const periods = (await this.db.query(
      `SELECT * FROM accounting_periods WHERE tenant_id = ? AND entity_id = ? AND start_date <= ? ORDER BY start_date DESC LIMIT ?`,
      [actor.tenantId, q.entityId, period.start_date, loadCount],
    )).reverse();
    // Each month's movements are read for its own dates. Its closing balances are the previous month's plus those
    // movements, so the whole ledger is summed once (to the first month's end) rather than once a month: at 100,000
    // lines and 36 months that was 36 full scans. Months that do not follow on from each other are read in full.
    const monthly = async () => {
      const movements = await Promise.all(periods.map((p: any) => this.balances(actor, q.entityId, { from: p.start_date, to: p.end_date }, q.dimensionId)));
      const consecutive = periods.every((p: any, i: number) => i === 0 || nextDay(String(periods[i - 1].end_date).slice(0, 10)) === String(p.start_date).slice(0, 10));
      let closings: any[][];
      if (consecutive && periods.length) {
        closings = [await this.balances(actor, q.entityId, { to: periods[0].end_date }, q.dimensionId)];
        for (let i = 1; i < periods.length; i++) closings.push(addLedgerRows(closings[i - 1], movements[i]));
      } else {
        closings = await Promise.all(periods.map((p: any) => this.balances(actor, q.entityId, { to: p.end_date }, q.dimensionId)));
      }
      return periods.map((p: any, i: number) => {
        const isAnnualLumpSum = annualPeriodIds.has(String(p.id)) || hasAnnualInRange({ from: p.start_date, to: p.end_date });
        return {
          label: p.name, start: p.start_date, end: p.end_date,
          period_days: isAnnualLumpSum ? daysInYear : null,
          data_basis: isAnnualLumpSum ? 'ANNUAL_LUMP_SUM' : 'ACTUAL_MONTHLY',
          movements: movements[i], closing: closings[i],
        };
      });
    };
    const [current, previous, months, rules, bands, summaryLines] = await Promise.all([
      load(ranges.current, label(ranges.current)), load(ranges.previous, label(ranges.previous)),
      monthly(),
      this.db.query('SELECT code AS `key`, label, metric, good_threshold AS good, weak_threshold AS weak, higher_is_better, weight FROM health_score_components WHERE is_active = 1 ORDER BY sort_order'),
      this.db.query('SELECT label, min_score, tone FROM health_score_bands ORDER BY min_score DESC'),
      this.db.query('SELECT measure, label, rise_is_good FROM finance_summary_lines ORDER BY sort_order'),
    ]);
    const fsm = entity.fiscal_year_start_month;
    // Observations compare the same two ranges as the cards, so the insights and the figures above them agree.
    const observationRules = await this.db.query('SELECT metric, title, kind, rise_is_bad, threshold_pct, calculation FROM observation_rules ORDER BY sort_order');
    const result = await this.calc.call('/v1/dashboard/overview', {
      current, previous, months,
      rules: observationRules.map((r: any) => ({ ...r, rise_is_bad: Boolean(r.rise_is_bad) })),
      months_shown: count,
      quarter_starts: periods.filter((p) => (Number(p.start_date.slice(5, 7)) - fsm + 12) % 3 === 0).map((p) => p.start_date),
      year_starts: periods.filter((p) => Number(p.start_date.slice(5, 7)) === fsm).map((p) => p.start_date),
      health_rules: rules.map((r) => ({ ...r, higher_is_better: Boolean(r.higher_is_better) })), health_bands: bands,
      summary_measures: summaryLines.map((l) => l.measure),
    });
    const line = new Map(summaryLines.map((l) => [l.measure as string, l]));
    // Wording, unit and direction of each ratio come from the ratio definitions kept under Formula Management.
    const ratioKeys = Object.keys(result.ratios);
    const definitions = await this.db.query(
      `SELECT r.ratio_key, r.label, u.suffix, r.lower_is_better FROM ratio_definitions r JOIN ratio_units u ON u.code = r.unit_code WHERE r.ratio_key IN (?) ORDER BY r.sort_order`,
      [ratioKeys],
    );
    const ratios = definitions.map((d) => ({ key: d.ratio_key, label: d.label, suffix: d.suffix, lower_is_better: Boolean(d.lower_is_better), ...result.ratios[d.ratio_key] }));

    let conversion: { target_currency: string; rate: string; rate_date: string; source: string } | null = null;
    if (q.targetCurrency && q.targetCurrency !== entity.functional_currency) {
      const [rateRow] = await this.db.query(
        `SELECT rate, rate_date, source FROM exchange_rates WHERE tenant_id = ? AND from_currency = ? AND to_currency = ? AND rate_date <= ? ORDER BY rate_date DESC LIMIT 1`,
        [actor.tenantId, entity.functional_currency, q.targetCurrency, period.end_date],
      );
      if (rateRow) {
        conversion = { target_currency: q.targetCurrency, rate: String(rateRow.rate), rate_date: String(rateRow.rate_date).slice(0, 10), source: String(rateRow.source) };
      }
    }

    return {
      ...this.meta(entity, period, { range: q.range, dimension_id: q.dimensionId ?? null }),
      conversion,
      ...result,
      ratios,
      summary: result.summary.map((s: any) => {
        const l = line.get(s.measure);
        return { ...s, label: l?.label ?? s.measure, rise_is_good: l?.rise_is_good === null || l?.rise_is_good === undefined ? null : Boolean(l.rise_is_good) };
      }),
    };
  }

  async dashboard(actor: Actor, q: z.infer<typeof Dashboard>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const count = q.months ?? await getSetting(this.db, 'dashboard_months');
    const periods = (await this.db.query(
      `SELECT * FROM accounting_periods WHERE tenant_id = ? AND entity_id = ? AND start_date <= ?
       ORDER BY start_date DESC LIMIT ?`,
      [actor.tenantId, q.entityId, period.start_date, count],
    )).reverse();
    const months = await Promise.all(periods.map(async (p) => {
      const [movements, closing] = await Promise.all([
        this.balances(actor, q.entityId, { from: p.start_date, to: p.end_date }),
        this.balances(actor, q.entityId, { to: p.end_date }),
      ]);
      return { label: p.name, start: p.start_date, end: p.end_date, movements, closing };
    }));
    const [kpis, rules, charts, primary] = await Promise.all([
      this.db.query('SELECT kpi_key, label, kind, formula, lower_is_better FROM kpi_definitions ORDER BY sort_order'),
      this.db.query('SELECT metric, title, kind, rise_is_bad, threshold_pct, calculation FROM observation_rules ORDER BY sort_order'),
      this.db.query('SELECT chart_key, title, source_note, mark, series FROM dashboard_charts ORDER BY sort_order'),
      actor.roles.length
        ? this.db.query(`SELECT DISTINCT kpi_key FROM role_kpis WHERE role_code IN (${actor.roles.map(() => '?').join(',')})`, actor.roles)
        : [],
    ]);
    const [pending] = await this.db.query(
      `SELECT COUNT(*) AS total FROM journals WHERE tenant_id = ? AND entity_id = ? AND status = 'PENDING_APPROVAL'`,
      [actor.tenantId, q.entityId],
    );
    const [unposted] = await this.db.query(
      `SELECT COUNT(*) AS total FROM journals WHERE tenant_id = ? AND entity_id = ? AND period_id = ?
       AND status IN ('DRAFT','PENDING_APPROVAL','APPROVED')`,
      [actor.tenantId, q.entityId, q.periodId],
    );
    const result = await this.calc.call('/v1/dashboard', {
      months,
      kpis: kpis.map(({ lower_is_better: _ignored, ...k }) => k),
      rules: rules.map((r) => ({ ...r, rise_is_bad: Boolean(r.rise_is_bad) })),
    });
    const keys = new Set(primary.map((r) => r.kpi_key));
    const lowerIsBetter = new Set(kpis.filter((k) => k.lower_is_better).map((k) => k.kpi_key));
    return {
      ...this.meta(entity, period),
      ...result,
      kpis: result.kpis.map((k: any) => ({ ...k, is_primary: keys.has(k.key), lower_is_better: lowerIsBetter.has(k.key) })),
      charts: charts.map((c) => ({ ...c, series: JSON.parse(c.series) })),
      pending_approvals: Number(pending.total),
      unposted_in_period: Number(unposted.total),
    };
  }
}

@Controller('reports')
export class ReportsController {
  constructor(@Inject(ReportsService) private reports: ReportsService) {}

  @Get('trial-balance')
  @RequirePermission('reports.read')
  trialBalance(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.trialBalance(actor, parse(Base, query));
  }

  @Get('income-statement')
  @RequirePermission('reports.read')
  incomeStatement(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.incomeStatement(actor, parse(Statement, query));
  }

  @Get('balance-sheet')
  @RequirePermission('reports.read')
  balanceSheet(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.balanceSheet(actor, parse(Base, query));
  }

  @Get('cash-flow/direct')
  @RequirePermission('reports.read')
  cashFlowDirect(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.cashFlowDirect(actor, parse(Statement, query));
  }

  @Get('cash-flow')
  @RequirePermission('reports.read')
  cashFlow(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.cashFlow(actor, parse(Statement, query));
  }

  @Get('equity-changes')
  @RequirePermission('reports.read')
  equityChanges(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.equityChanges(actor, parse(Statement, query));
  }

  @Get('overview')
  @RequirePermission('reports.read')
  overview(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.overview(actor, parse(Overview, query));
  }

  @Get('dashboard')
  @RequirePermission('reports.read')
  dashboard(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.reports.dashboard(actor, parse(Dashboard, query));
  }
}
