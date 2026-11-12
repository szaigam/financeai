import {
  Body, Controller, Delete, Get, Inject, Injectable, NotFoundException, Param, Post, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { ledgerBalances } from '../../ledger/balances.js';
import { audit, canAccessEntity, loadEntity } from '../../ledger/entities.js';
import { SubledgerService } from '../../subledger/subledger.service.js';

const Base = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
export const View = z.enum(['period', 'ytd', 'ltm']);
const Analysis = Base.extend({ view: View.default('ytd'), compare: z.enum(['previous', 'year']).default('year') });
const Scores = Base.extend({ profile: z.string().min(1).max(24).optional() });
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

function ranges(entity: any, period: any, view: string, compare: string): { current: Range; comparative: Range } {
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
    const [movements, closing, opening, repaid, uploaded] = await Promise.all([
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
    ]);
    const extras: Record<string, string> = {};
    if (Number(repaid[0].records)) extras.principal_repaid = repaid[0].total;
    if (opening.length === 0 && Number(uploaded[0].n)) extras.opening_unknown = '1';
    return { label, start: range.from, end: range.to, movements, closing, opening, has_opening: opening.length > 0, extras };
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

  /** Every ratio for one view of a period. Covenant tests read their values from here too, so a covenant can never disagree with this report. */
  async ratioReport(actor: Actor, entity: any, period: any, view: string, compare: string) {
    const { current, comparative } = ranges(entity, period, view, compare);
    const [{ definitions, compositions }, dupont, peers, cur, cmp, categories, bases, measureLabels] = await Promise.all([
      this.definitions(), this.dupontModels(),
      this.db.query('SELECT id, ratio_key, peer_name, period_label, value, source_note FROM peer_benchmarks WHERE entity_id = ? ORDER BY created_at', [entity.id]),
      this.rangeData(actor, entity.id, current), this.rangeData(actor, entity.id, comparative),
      this.db.query('SELECT code, label FROM ratio_categories ORDER BY sort_order'),
      this.db.query('SELECT code, label, description FROM figure_bases ORDER BY sort_order'),
      // Labels, order and insight thresholds for the year-on-year table; which measures appear is set in the table, not in code.
      this.db.query('SELECT measure_key, label, in_growth, notable_growth_pct, rise_is_bad FROM analysis_measures ORDER BY sort_order'),
    ]);
    const measureRules = measureLabels.map((m: any) => ({ ...m, in_growth: Boolean(m.in_growth), rise_is_bad: Boolean(m.rise_is_bad) }));
    const result = await this.calc.call('/v1/analysis/ratios', {
      definitions, compositions, dupont, current: cur, comparative: cmp, peers, measure_rules: measureRules,
    });
    return { ...this.meta(entity, period, current, comparative), ...result, categories, bases, measure_labels: measureRules };
  }

  async ratios(actor: Actor, q: z.infer<typeof Analysis>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    return this.ratioReport(actor, entity, period, q.view, q.compare);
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
  async workingCapital(actor: Actor, q: z.infer<typeof Analysis>) {
    const { entity, period } = await this.scope(actor, q.entityId, q.periodId);
    const report = await this.ratioReport(actor, entity, period, q.view, q.compare);
    const asOf = period.end_date;
    const [ar, ap, [arAcc], [apAcc]] = await Promise.all([
      this.subledger.reconciliation(actor, 'AR', q.entityId, asOf),
      this.subledger.reconciliation(actor, 'AP', q.entityId, asOf),
      this.db.query(
        `SELECT a.id, a.code, a.name FROM control_accounts c JOIN accounts a ON a.id = c.account_id WHERE c.tenant_id = ? AND c.role_code = 'RECEIVABLES' LIMIT 1`,
        [actor.tenantId],
      ),
      this.db.query(
        `SELECT a.id, a.code, a.name FROM control_accounts c JOIN accounts a ON a.id = c.account_id WHERE c.tenant_id = ? AND c.role_code = 'PAYABLES' LIMIT 1`,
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
    const [models, components, zones, profiles, [history], retained, classes] = await Promise.all([
      this.db.query('SELECT * FROM score_models WHERE is_active = 1 ORDER BY sort_order'),
      this.db.query('SELECT * FROM score_components ORDER BY model_code, sort_order'),
      this.db.query('SELECT * FROM score_zones ORDER BY model_code, sort_order'),
      this.db.query('SELECT code, label, description, model_code, is_default FROM score_profiles ORDER BY sort_order'),
      this.db.query(
        `SELECT MIN(journal_date) AS first_date FROM journals WHERE tenant_id = ? AND entity_id = ? AND status IN ('POSTED','REVERSED')`,
        [actor.tenantId, entity.id],
      ),
      this.db.query(`SELECT account_id FROM control_accounts WHERE tenant_id = ? AND role_code = 'RETAINED_EARNINGS'`, [actor.tenantId]),
      this.db.query('SELECT cost_account_id, depreciation_account_id FROM asset_classes WHERE tenant_id = ?', [actor.tenantId]),
    ]);
    const profile = q.profile ? profiles.find((p: any) => p.code === q.profile) : profiles.find((p: any) => p.is_default) ?? profiles[0];
    if (q.profile && !profile) throw new UnprocessableEntityException('This company profile is not available.');
    const years = [];
    // Only ranges the ledger reaches are read; earlier ones cannot add a full year.
    for (const range of yearRanges) {
      if (years.length >= 2 && (!history.first_date || range.to < history.first_date)) break;
      years.push(await this.rangeData(actor, entity.id, range, `${range.from} to ${range.to}`));
    }
    const ppe = [...new Set(classes.flatMap((c: any) => [c.cost_account_id, c.depreciation_account_id]))];
    const result = await this.calc.call('/v1/analysis/scores', {
      models, components, zones, years, history_start: history.first_date ?? null,
      retained_earnings_accounts: retained.map((r: any) => r.account_id), ppe_accounts: ppe, primary_model: profile?.model_code ?? null,
    });
    return {
      ...this.meta(entity, period, current, comparative), ...result,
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
}

@Controller('analysis')
export class AnalysisController {
  constructor(@Inject(AnalysisService) private analysis: AnalysisService) {}

  @Get('statements')
  @RequirePermission('reports.read')
  statements(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.analysis.statements(actor, parse(Analysis, query));
  }

  @Get('ratios')
  @RequirePermission('reports.read')
  ratios(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.analysis.ratios(actor, parse(Analysis, query));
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
