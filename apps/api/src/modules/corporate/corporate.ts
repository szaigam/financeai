import {
  Body, ConflictException, Controller, ForbiddenException, HttpException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse, patchOf, providerNotConfigured } from '../../http.js';
import { audit, canAccessEntity, loadEntity } from '../../ledger/entities.js';
import { amount, isoDate } from '../../ledger/journals.service.js';
import { featureProblem, moduleAccess } from '../platform/billing-rules.js';
import { recordUsage } from '../platform/metering.js';
import { AnalysisService } from '../treasury/analysis.js';

/** Amounts stay strings on the way to the engine, so a browser number can never become a float in a model. */
const assumption = z.union([z.string().max(4000), z.array(z.record(z.string(), z.string().max(255))).max(200)]);
const Assumptions = z.record(z.string().max(64), assumption);
const CalcBody = z.object({ kind: z.string().min(1).max(32), assumptions: Assumptions });
const ModelBody = CalcBody.extend({ entityId: z.string().min(1), name: z.string().trim().min(1).max(160), dealId: z.string().min(1).optional().nullable() });
const VersionBody = z.object({ assumptions: Assumptions, note: z.string().trim().max(255).optional().nullable() });
const ListQuery = z.object({
  entityId: z.string().min(1),
  kind: z.string().max(32).optional(),
  dealId: z.string().min(1).optional(),
  includeUnassigned: z.union([z.boolean(), z.enum(['true', 'false'])]).transform((v) => v === true || v === 'true').optional(),
});
const StructureQuery = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
const BootstrapModelsBody = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
const PrefillBody = z.object({ entityId: z.string().min(1), periodId: z.string().min(1), kind: z.string().min(1) });
const SummaryQuery = z.object({ entityId: z.string().min(1), dealId: z.string().min(1).optional() });
const weight = z.string().regex(/^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/, 'A weight from 0 to 100');
const WeightsBody = z.object({
  entityId: z.string().min(1), dealId: z.string().min(1).optional().nullable(),
  weights: z.array(z.object({ modelId: z.string().min(1), weight: weight.nullable() })).max(50),
});

const DealBody = z.object({
  entityId: z.string().min(1), code: z.string().trim().min(1).max(32), name: z.string().trim().min(1).max(160), typeCode: z.string().min(1).max(24), counterparty: z.string().trim().min(1).max(160),
  counterpartyProfile: z.string().max(1000).optional().nullable(), indicativeValue: amount.optional().nullable(), targetCloseOn: isoDate.optional().nullable(),
  /** Overrides the stage's win probability for this deal; null follows the stage. */
  probability: z.string().regex(/^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/, 'A probability from 0 to 100').optional().nullable(),
});
const DealPatch = patchOf(DealBody.omit({ entityId: true, code: true }));
const PipelineQuery = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });

/** Records when a deal entered a stage; the pipeline is read as at any date from these. */
const stageEvent = (tx: Queryable, dealId: string, from: string | null, to: string, actorId: string) => tx.run(
  'INSERT INTO deal_stage_events (id, deal_id, from_stage, to_stage, happened_at, actor_id) VALUES (?, ?, ?, ?, ?, ?)',
  [crypto.randomUUID(), dealId, from, to, timestamp(), actorId],
);
const StageBody = z.object({ stageCode: z.string().min(1).max(24), note: z.string().trim().max(255).optional().nullable() });
const DecisionBody = z.object({ approve: z.boolean(), note: z.string().trim().max(255).optional().nullable() });
const TaskBody = z.object({ areaCode: z.string().min(1).max(24), title: z.string().trim().min(1).max(255), ownerName: z.string().trim().max(160).optional().nullable(), dueOn: isoDate.optional().nullable() });
const TaskPatch = z.object({ isDone: z.boolean().optional(), started: z.boolean().optional(), evidenceReference: z.string().trim().max(255).optional().nullable() });

const readJson = (value: unknown) => (typeof value === 'string' ? JSON.parse(value) : value);

@Injectable()
export class CorporateService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient, @Inject(AnalysisService) private analysis: AnalysisService) {}

  async kinds(actor: Actor) {
    const [rows, access] = await Promise.all([
      this.db.query('SELECT code, label, description, is_valuation, fields_json, module_code FROM model_kinds ORDER BY sort_order'),
      moduleAccess(this.db, actor.tenantId),
    ]);
    return rows.map(({ fields_json: fields, ...k }) => ({
      ...k, is_valuation: Boolean(k.is_valuation), fields: readJson(fields), in_plan: k.module_code ? access.get(k.module_code)?.open ?? true : true,
    }));
  }

  private normalizeAssumptions(engine: string, raw: unknown): Record<string, any> {
    const a: Record<string, any> = typeof raw === 'object' && raw !== null ? { ...(raw as Record<string, any>) } : {};
    if (engine === 'CAPITAL_STRUCTURE') {
      if (a.total_debt === undefined && a.debt_value !== undefined) a.total_debt = a.debt_value;
      if (a.market_equity === undefined && a.equity_value !== undefined) a.market_equity = a.equity_value;
      if (a.book_equity === undefined && a.equity_value !== undefined) a.book_equity = a.equity_value;
      if (a.levered_beta === undefined && a.equity_beta !== undefined) a.levered_beta = a.equity_beta;
    } else if (engine === 'DEBT_FINANCING') {
      if (a.new_capital_needed === undefined && a.new_financing !== undefined) a.new_capital_needed = a.new_financing;
      if (a.new_debt_rate === undefined && a.debt_interest_rate !== undefined) a.new_debt_rate = a.debt_interest_rate;
      if (a.equity_issue_price === undefined && a.issue_price !== undefined) a.equity_issue_price = a.issue_price;
      if (a.existing_ebit === undefined && a.expected_ebit !== undefined) a.existing_ebit = a.expected_ebit;
    }
    // EVA takes nopat and invested_capital as they are; the engine reads them directly.
    return a;
  }

  /** Each model type belongs to a plan feature, so the plan is checked here as well as at the gate. */
  private async run(actor: Actor, kindCode: string, assumptions: unknown) {
    const [kind] = await this.db.query('SELECT engine_code, module_code, result_status, result_note FROM model_kinds WHERE code = ?', [kindCode]);
    if (!kind) throw new UnprocessableEntityException('Unknown model type.');
    const problem = await featureProblem(this.db, actor.tenantId, kind.module_code);
    if (problem) throw new HttpException(problem, 403);
    const engine = kind.engine_code === 'CAP_STRUCTURE' ? 'CAPITAL_STRUCTURE' : kind.engine_code;
    const normalized = this.normalizeAssumptions(engine, assumptions);
    // Valuation sensitivity steps are a platform setting (percent moves of the median multiple), never built into the engine.
    const [shifts] = await this.db.query("SELECT value FROM platform_settings WHERE setting_key = 'valuation_sensitivity_shifts'");
    if (shifts?.value) normalized.sensitivity_shifts = String(shifts.value).split(',');
    const [grid] = await this.db.query("SELECT value FROM platform_settings WHERE setting_key = 'ebit_eps_grid_steps'");
    if (grid?.value) normalized.ebit_grid_steps = String(grid.value).split(',');
    const result = await this.calc.call('/v1/corporate/model', { engine, assumptions: normalized });
    await recordUsage(this.db, actor.tenantId, 'MODEL_CALCULATIONS', 1, { userId: actor.id, subjectType: 'model_kind', subjectId: kindCode });
    if (!result.valid) throw new UnprocessableEntityException(result.message);
    // The result carries the calculation status of its model kind (model_kinds), and any scenario rows are SCENARIO, so a
    // model output is never mistaken for an actual.
    const stamped: any = { ...result, calculation_status: kind.result_status, calculation_note: kind.result_note };
    if (Array.isArray(result.scenarios)) stamped.scenarios = result.scenarios.map((x: any) => ({ ...x, calculation_status: 'SCENARIO' }));
    return stamped;
  }

  calculate(actor: Actor, input: z.infer<typeof CalcBody>) {
    return this.run(actor, input.kind, input.assumptions);
  }

  async list(actor: Actor, q: z.infer<typeof ListQuery>) {
    await loadEntity(this.db, actor, q.entityId);
    if (q.dealId) {
      await this.checkDeal(actor, q.entityId, q.dealId);
    }
    const dealFilter = q.dealId
      ? (q.includeUnassigned ? 'AND (m.deal_id = ? OR m.deal_id IS NULL)' : 'AND m.deal_id = ?')
      : '';
    const dealOrder = q.dealId && q.includeUnassigned ? '(m.deal_id = ?) DESC, ' : '';
    const dealParams = q.dealId
      ? (q.includeUnassigned ? [q.dealId, q.dealId] : [q.dealId])
      : [];

    const rows = await this.db.query(
      `SELECT m.id, m.kind_code, k.label AS kind_label, m.name, m.deal_id, d.name AS deal_name, m.updated_at, u.name AS created_by_name,
         (SELECT MAX(v.version_no) FROM finance_model_versions v WHERE v.model_id = m.id) AS latest_version
       FROM finance_models m JOIN model_kinds k ON k.code = m.kind_code JOIN users u ON u.id = m.created_by LEFT JOIN deals d ON d.id = m.deal_id
       WHERE m.tenant_id = ? AND m.entity_id = ? ${q.kind ? 'AND m.kind_code = ?' : ''} ${dealFilter} ORDER BY ${dealOrder}m.updated_at DESC LIMIT 200`,
      [actor.tenantId, q.entityId, ...(q.kind ? [q.kind] : []), ...dealParams],
    );
    return rows;
  }

  /** A model may only belong to a deal of the same organisation and company. */
  private async checkDeal(actor: Actor, entityId: string, dealId: string | null | undefined) {
    if (!dealId) return;
    const [deal] = await this.db.query('SELECT id FROM deals WHERE id = ? AND tenant_id = ? AND entity_id = ?', [dealId, actor.tenantId, entityId]);
    if (!deal) throw new UnprocessableEntityException('That deal is not in this company.');
  }

  private async load(actor: Actor, id: string) {
    const [model] = await this.db.query('SELECT * FROM finance_models WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!model || !canAccessEntity(actor, model.entity_id)) throw new NotFoundException('Model not found.');
    return model;
  }

  async get(actor: Actor, id: string) {
    const model = await this.load(actor, id);
    const versions = await this.db.query(
      `SELECT v.version_no, v.assumptions, v.result, v.note, v.created_at, u.name AS created_by_name FROM finance_model_versions v JOIN users u ON u.id = v.created_by WHERE v.model_id = ? ORDER BY v.version_no DESC`, [id],
    );
    return { ...model, versions: versions.map((v) => ({ ...v, assumptions: readJson(v.assumptions), result: readJson(v.result) })) };
  }

  async create(actor: Actor, input: z.infer<typeof ModelBody>) {
    await loadEntity(this.db, actor, input.entityId);
    await this.checkDeal(actor, input.entityId, input.dealId);
    const result = await this.run(actor, input.kind, input.assumptions);
    if ((await this.db.query('SELECT id FROM finance_models WHERE entity_id = ? AND kind_code = ? AND name = ?', [input.entityId, input.kind, input.name])).length) {
      throw new ConflictException('A model with this name exists. Save a new version of it instead.');
    }
    const id = crypto.randomUUID();
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO finance_models (id, tenant_id, entity_id, deal_id, kind_code, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.dealId ?? null, input.kind, input.name, actor.id, now, now],
      );
      await tx.run(
        'INSERT INTO finance_model_versions (model_id, version_no, assumptions, result, note, created_by, created_at) VALUES (?, 1, ?, ?, NULL, ?, ?)',
        [id, JSON.stringify(input.assumptions), JSON.stringify(result), actor.id, now],
      );
      await audit(tx, actor, 'corporate.model_created', 'finance_model', id, { kind: input.kind, name: input.name, dealId: input.dealId ?? null });
    });
    return { id, result };
  }

  async addVersion(actor: Actor, id: string, input: z.infer<typeof VersionBody>) {
    const model = await this.load(actor, id);
    const result = await this.run(actor, model.kind_code, input.assumptions);
    const now = timestamp();
    const version = await this.db.tx(async (tx) => {
      await tx.query('SELECT id FROM finance_models WHERE id = ? FOR UPDATE', [id]);
      const [{ last }] = await tx.query('SELECT MAX(version_no) AS last FROM finance_model_versions WHERE model_id = ?', [id]);
      const next = Number(last) + 1;
      await tx.run(
        'INSERT INTO finance_model_versions (model_id, version_no, assumptions, result, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, next, JSON.stringify(input.assumptions), JSON.stringify(result), input.note ?? null, actor.id, now],
      );
      await tx.run('UPDATE finance_models SET updated_at = ? WHERE id = ?', [now, id]);
      await audit(tx, actor, 'corporate.model_versioned', 'finance_model', id, { version: next, note: input.note ?? null });
      return next;
    });
    return { version, result };
  }

  /** Each saved valuation's stored range, latest version only. Nothing is recalculated, so this always matches what was saved. */
  async footballField(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT m.id, m.name, k.label AS method, v.result, v.version_no FROM finance_models m JOIN model_kinds k ON k.code = m.kind_code
       JOIN finance_model_versions v ON v.model_id = m.id AND v.version_no = (SELECT MAX(x.version_no) FROM finance_model_versions x WHERE x.model_id = m.id)
       WHERE m.tenant_id = ? AND m.entity_id = ? AND k.is_valuation = 1 ORDER BY k.sort_order, m.name`,
      [actor.tenantId, entityId],
    );
    return rows.flatMap((r) => {
      const range = readJson(r.result)?.range;
      return range ? [{ id: r.id, name: r.name, method: r.method, version: r.version_no, low: range.low, high: range.high }] : [];
    });
  }

  /** The latest saved version of each valuation model, for a deal or for the whole company. */
  private async valuations(actor: Actor, entityId: string, dealId: string | null) {
    const rows = await this.db.query(
      `SELECT m.id, m.name, m.kind_code, k.label AS method, m.blend_weight, v.result, v.assumptions, v.version_no, v.created_at
       FROM finance_models m JOIN model_kinds k ON k.code = m.kind_code
       JOIN finance_model_versions v ON v.model_id = m.id AND v.version_no = (SELECT MAX(x.version_no) FROM finance_model_versions x WHERE x.model_id = m.id)
       WHERE m.tenant_id = ? AND m.entity_id = ? AND k.is_valuation = 1 ${dealId ? 'AND m.deal_id = ?' : ''} ORDER BY k.sort_order, m.updated_at DESC`,
      [actor.tenantId, entityId, ...(dealId ? [dealId] : [])],
    );
    return rows.map((r): Record<string, any> => ({ ...r, result: readJson(r.result), assumptions: readJson(r.assumptions) }));
  }

  /**
   * Every whole-company valuation side by side, blended by the weights set on them. Methods that value a single share
   * rather than the company are listed apart, since they cannot be averaged with company values.
   */
  async valuationSummary(actor: Actor, q: z.infer<typeof SummaryQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const dealId = q.dealId ?? null;
    if (dealId) await this.checkDeal(actor, q.entityId, dealId);
    const [rows, deals] = await Promise.all([
      this.valuations(actor, q.entityId, dealId),
      dealId ? this.db.query('SELECT id, name, counterparty, indicative_value FROM deals WHERE id = ?', [dealId]) : Promise.resolve([]),
    ]);
    const deal = deals[0] ?? null;
    const methods = rows.filter((r) => r.result?.valuation);
    const peers = (kind: string) => methods.find((m) => m.kind_code === kind)?.result.detail ?? null;
    const comps = peers('comps');
    const precedents = peers('precedents');
    const target = comps?.target ?? precedents?.target ?? null;
    const stat = (detail: any, code: string) => detail?.stats.find((s: any) => s.code === code) ?? null;
    const blend = methods.length ? await this.calc.call('/v1/corporate/blend', {
      methods: methods.map((m) => ({ key: m.id, ...m.result.valuation, weight: m.blend_weight })),
      offer: deal?.indicative_value ?? null,
      metrics: Object.fromEntries(['ebitda', 'revenue'].filter((k) => target?.[k]).map((k) => [k, target[k]])),
      shares: methods.map((m) => m.assumptions.shares_outstanding).find((v) => v && Number(v) > 0) ?? null,
      peer_ebitda_median: stat(comps, 'ev_ebitda')?.median ?? null,
    }) : null;
    const dcf = methods.find((m) => m.kind_code === 'dcf');
    return {
      entity: entity.name, currency: entity.functional_currency, deal,
      methods: methods.map((m, i) => ({
        id: m.id, name: m.name, kind_code: m.kind_code, method: m.method, version: m.version_no, saved_at: m.created_at, weight_set: m.blend_weight !== null,
        valuation: m.result.valuation, ...(blend?.valid ? blend.methods[i] : {}),
      })),
      blend: blend?.valid ? { blended: blend.blended, spread: blend.spread, offer: blend.offer, equal_weights: blend.equal_weights, implied_multiples: blend.implied_multiples, per_share: blend.per_share, vs_peer_ebitda_median: blend.vs_peer_ebitda_median } : null,
      blend_problem: blend && !blend.valid ? blend.message : null,
      per_share: rows.filter((r) => !r.result?.valuation).map((r) => ({ id: r.id, name: r.name, method: r.method, range: r.result?.range ?? null })),
      target,
      multiples: {
        peer_median: stat(comps, 'ev_ebitda')?.median ?? null, peer_mean: stat(comps, 'ev_ebitda')?.mean ?? null,
        transaction_median: stat(precedents, 'ev_ebitda')?.median ?? null, peer_revenue_median: stat(comps, 'ev_revenue')?.median ?? null,
      },
      dcf: dcf ? {
        id: dcf.id, sensitivity: dcf.result.tables.find((t: any) => /sensitivity/i.test(t.title)) ?? null,
        drivers: { wacc: dcf.assumptions.wacc ?? null, terminal_method: dcf.assumptions.terminal_method ?? null, terminal_growth: dcf.assumptions.terminal_growth ?? null, exit_multiple: dcf.assumptions.exit_multiple ?? null },
        terminal_share: dcf.result.summary.find((f: any) => f.label === 'Terminal value share of total')?.value ?? null, bridge: dcf.result.valuation.bridge,
      } : null,
    };
  }

  /** Weights for a deal's valuations: every one cleared for equal weighting, or all set and adding to 100. */
  async setWeights(actor: Actor, input: z.infer<typeof WeightsBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const dealId = input.dealId ?? null;
    if (dealId) await this.checkDeal(actor, input.entityId, dealId);
    const rows = (await this.valuations(actor, input.entityId, dealId)).filter((r) => r.result?.valuation);
    const given = new Map(input.weights.map((w) => [w.modelId, w.weight]));
    if ([...given.keys()].some((id) => !rows.some((r) => r.id === id))) throw new UnprocessableEntityException('A weight is for a model that is not among these valuations.');
    const values = rows.map((r) => given.get(r.id) ?? null);
    const set = values.filter((v) => v !== null) as string[];
    if (set.length && (set.length !== values.length || set.reduce((n, v) => n + Math.round(Number(v) * 10000), 0) !== 1_000_000)) {
      throw new UnprocessableEntityException('Give every valuation a weight, adding to 100, or clear them all for equal weights.');
    }
    await this.db.tx(async (tx) => {
      for (const [k, r] of rows.entries()) await tx.run('UPDATE finance_models SET blend_weight = ? WHERE id = ?', [values[k], r.id]);
      await audit(tx, actor, 'corporate.valuation_weights_set', 'legal_entity', input.entityId, { dealId, weights: Object.fromEntries(rows.map((r, k) => [r.id, values[k]])) });
    });
    return { ok: true };
  }

  /** Measured from the posted balance sheet, unlike the models beside it. */
  async capitalStructure(actor: Actor, q: z.infer<typeof StructureQuery>) {
    const { entity, period } = await this.analysis.scope(actor, q.entityId, q.periodId);
    const report = await this.analysis.ratioReport(actor, entity, period, 'ytd', 'year');
    const m = report.measures;
    return {
      entity: entity.name, currency: entity.functional_currency, as_of: period.end_date, basis: 'Measured from posted journals.',
      total_debt: m.total_debt, cash: m.cash, net_debt: m.net_debt, equity: m.total_equity ?? m.equity, total_assets: m.total_assets,
      ratios: report.ratios.filter((r: any) => r.category_code === 'LEVERAGE' || r.category_code === 'SOLVENCY'),
    };
  }

  /** Generates/updates live corporate models (WACC, Capital Structure, EVA, and 5Y DCF) from statement actuals & entity assumptions. */
  /**
   * Values for a model's form from the company's own figures: the fields that name a source in model_kinds.fields_json
   * (a ledger measure over the last twelve months to the period, a company assumption, or a rate the engine derives).
   * Fields without a source, or whose figure is missing, are left for the user; the reason is returned for each.
   */
  async prefill(actor: Actor, input: z.infer<typeof PrefillBody>) {
    const [kind] = await this.db.query('SELECT code, fields_json FROM model_kinds WHERE code = ?', [input.kind]);
    if (!kind) throw new NotFoundException('No such model type.');
    const fields: { key: string; label: string; type: string; source?: string }[] = readJson(kind.fields_json);
    const sourced = fields.filter((f) => f.source);
    if (!sourced.length) return { values: {}, missing: [], basis: null };
    const { entity, period } = await this.analysis.scope(actor, input.entityId, input.periodId);
    const assumptionKeys = [...new Set(sourced.flatMap((f) => (f.source!.startsWith('assumption:') ? [f.source!.slice(11)] : [])))];
    for (const f of sourced) if (f.source === 'derived:market_capitalisation') assumptionKeys.push('share_price', 'shares_outstanding');
    const [report, [assump]] = await Promise.all([
      this.analysis.ratioReport(actor, entity, period, 'ltm', 'year'),
      this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
    ]);
    const decimal = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));
    const out = await this.calc.call<{ values: Record<string, string>; missing: { key: string; label: string; reason: string }[] }>('/v1/corporate/prefill', {
      measures: Object.fromEntries(Object.entries(report.measures ?? {}).map(([k, v]) => [k, decimal(v)])),
      assumptions: Object.fromEntries(assumptionKeys.map((k) => [k, decimal(assump?.[k])])),
      fields: sourced,
    });
    return { ...out, basis: { entity: entity.name, period: period.name, measures: 'Twelve months to the end of the period' } };
  }

  async bootstrapModels(actor: Actor, input: z.infer<typeof BootstrapModelsBody>) {
    const { entity, period } = await this.analysis.scope(actor, input.entityId, input.periodId);
    const [report, [assump]] = await Promise.all([
      this.analysis.ratioReport(actor, entity, period, 'ltm', 'year'),
      this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
    ]);

    const missing: string[] = [];
    for (const k of ['share_price', 'shares_outstanding', 'risk_free_rate', 'equity_beta', 'equity_risk_premium', 'terminal_growth_rate'] as const) {
      if (assump?.[k] === null || assump?.[k] === undefined) missing.push(k);
    }
    if (missing.length) {
      return {
        status: 'INCOMPLETE',
        missing_assumptions: missing,
        reason: `Set required capital-market assumptions in Company Settings first: ${missing.join(', ')}`,
      };
    }

    // The engine draws every model's assumptions from the ledger measures and these assumptions; a model whose inputs
    // are missing comes back skipped with the reason. Nothing is calculated here.
    const decimal = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));
    const keys = ['share_price', 'shares_outstanding', 'risk_free_rate', 'equity_beta', 'equity_risk_premium', 'terminal_growth_rate',
      'revenue_growth_y1', 'capex_pct_revenue', 'growth_fade_pp'];
    const plan = await this.calc.call('/v1/corporate/bootstrap', {
      measures: Object.fromEntries(Object.entries(report.measures ?? {}).map(([k, v]) => [k, decimal(v)])),
      assumptions: Object.fromEntries(keys.map((k) => [k, decimal(assump?.[k])])),
      forecast_years: Math.trunc(await getSetting(this.db, 'dcf_bootstrap_years')),
    });

    const kindNames = new Map((await this.db.query('SELECT code, label FROM model_kinds')).map((k: any) => [k.code, k.label]));
    const modelsOut: any[] = [];
    for (const model of plan.models) {
      modelsOut.push(await this.saveOrVersion(actor, entity, period, model.kind, `${kindNames.get(model.kind) ?? model.kind} — ${period.name}`, model.assumptions));
    }
    return { status: plan.skipped.length ? 'PARTIAL' : 'COMPLETE', entity: entity.name, period: period.name, currency: entity.functional_currency, models: modelsOut, skipped: plan.skipped };
  }

  /** A model built from actuals: a new version of the one built for the same kind and period before, or a new model. */
  private async saveOrVersion(actor: Actor, entity: any, period: any, kind: string, name: string, assumptions: Record<string, any>) {
    const [existing] = await this.db.query(
      // Matched by kind and period, so a model refreshed before keeps its name and gains a version.
      "SELECT id FROM finance_models WHERE tenant_id = ? AND entity_id = ? AND kind_code = ? AND deal_id IS NULL AND name LIKE CONCAT('% — ', ?) ORDER BY created_at LIMIT 1",
      [actor.tenantId, entity.id, kind, period.name],
    );
    if (existing) {
      const res = await this.addVersion(actor, existing.id, { assumptions, note: `Refreshed from ${period.name} actuals` });
      return { id: existing.id, kind, name, version: res.version, summary: res.result.summary };
    }
    const res = await this.create(actor, { entityId: entity.id, kind, name, assumptions });
    return { id: res.id, kind, name, version: 1, summary: res.result.summary };
  }

  /**
   * The company's completed financial years read from the ledger, and the projection drivers the engine derives from
   * them, with the method behind each and a walk-forward accuracy test. Each year is the twelve months ending in the same
   * month as the selected period; a year is used only when every one of its months falls after the first posting, so a
   * part year never passes for a full one. Live on every call: nothing here is stored.
   */
  async projectionHistory(actor: Actor, input: z.infer<typeof BootstrapModelsBody>) {
    const { entity, period } = await this.analysis.scope(actor, input.entityId, input.periodId);
    const [historyYears, forecastYears, rateWindow, [first], [assump]] = await Promise.all([
      getSetting(this.db, 'forecast_history_years'), getSetting(this.db, 'fpa_forecast_years'), getSetting(this.db, 'forecast_rate_window_years'),
      this.db.query("SELECT DATE_FORMAT(MIN(journal_date), '%Y-%m-01') AS first_month FROM journals WHERE tenant_id = ? AND entity_id = ? AND status = 'POSTED'", [actor.tenantId, entity.id]),
      this.db.query('SELECT dividend_payout_ratio, shares_outstanding FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
    ]);
    if (!first?.first_month) return { status: 'INCOMPLETE', reason: 'Nothing is posted to the ledger yet.', entity: entity.name, period: period.name };
    const ymd = (d: unknown) => String(d).slice(0, 10);
    const end = ymd(period.end_date);
    // Year-ends in the selected period's month, newest first, as far back as the setting allows.
    const ends = await this.db.query(
      `SELECT * FROM accounting_periods WHERE entity_id = ? AND end_date <= ? AND MONTH(end_date) = MONTH(?) ORDER BY end_date DESC LIMIT ?`,
      [entity.id, end, end, Math.trunc(historyYears)],
    );
    const fyEndMonth = ((Number(entity.fiscal_year_start_month) + 10) % 12) + 1;
    const isYearEnd = Number(end.slice(5, 7)) === fyEndMonth;
    const label = (p: any) => (isYearEnd ? `FY${ymd(p.end_date).slice(0, 4)}` : `12m to ${p.name}`);
    const full = ends.filter((p: any) => {
      const to = ymd(p.end_date);
      const from = `${Number(to.slice(0, 4)) - 1}-${to.slice(5, 7)}-01`;
      // The twelve months start the month after the same month a year earlier.
      const start = new Date(`${from}T00:00:00Z`);
      start.setUTCMonth(start.getUTCMonth() + 1);
      return start.toISOString().slice(0, 10) >= first.first_month;
    }).reverse();
    const reports = await Promise.all(full.map((p: any) => this.analysis.ratioReport(actor, entity, p, 'ltm', 'year')));
    const decimal = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));
    const out = await this.calc.call<any>('/v1/corporate/projection-from-history', {
      years: full.map((p: any, k: number) => ({ label: label(p), measures: Object.fromEntries(Object.entries(reports[k].measures ?? {}).map(([key, v]) => [key, decimal(v)])) })),
      assumptions: { dividend_payout_ratio: decimal(assump?.dividend_payout_ratio), shares_outstanding: decimal(assump?.shares_outstanding) },
      forecast_years: Math.trunc(forecastYears),
      rate_window: Math.trunc(rateWindow),
      first_year: isYearEnd ? Number(end.slice(0, 4)) + 1 : null,
    });
    return { ...out, entity: entity.name, period: period.name, currency: entity.functional_currency, first_posting: first.first_month, history_years_setting: historyYears };
  }

  /** Builds (or refreshes, as a new version) the company's forecast with every driver read from its ledger history. */
  async projectionFromActuals(actor: Actor, input: z.infer<typeof BootstrapModelsBody>) {
    const { entity, period } = await this.analysis.scope(actor, input.entityId, input.periodId);
    const built = await this.projectionHistory(actor, input);
    if (built.status !== 'COMPLETE') return built;
    const [kind] = await this.db.query("SELECT label FROM model_kinds WHERE code = 'projection'");
    const model = await this.saveOrVersion(actor, entity, period, 'projection', `${kind?.label ?? 'Forecast'} from actuals — ${period.name}`, built.assumptions);
    return { ...built, model };
  }

  // ---- Deals ----

  async options() {
    const [types, stages, areas] = await Promise.all([
      this.db.query('SELECT code, label FROM deal_types ORDER BY sort_order'),
      this.db.query('SELECT code, label, needs_approval, is_closed, is_won, win_probability FROM deal_stages ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM deal_task_areas ORDER BY sort_order'),
    ]);
    return { types, stages: stages.map((s) => ({ ...s, needs_approval: Boolean(s.needs_approval), is_closed: Boolean(s.is_closed), is_won: Boolean(s.is_won) })), areas };
  }

  /**
   * The pipeline as at the end of the period, against the end of the period before, with a month-end trend. Every
   * count and amount comes from the engine, reading each deal's stage history.
   */
  async pipeline(actor: Actor, q: z.infer<typeof PipelineQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND entity_id = ?', [q.periodId, entity.id]);
    if (!period) throw new NotFoundException('Period not found.');
    const count = await getSetting(this.db, 'dashboard_months');
    const [stages, deals, events, months] = await Promise.all([
      this.db.query('SELECT code, label, is_closed, is_won, win_probability FROM deal_stages ORDER BY sort_order'),
      this.db.query(`SELECT d.id, d.type_code, t.label AS type_label, d.indicative_value, d.probability, DATE_FORMAT(d.created_at, '%Y-%m-%d %H:%i:%s.%f') AS created_at
        FROM deals d JOIN deal_types t ON t.code = d.type_code WHERE d.tenant_id = ? AND d.entity_id = ?`, [actor.tenantId, entity.id]),
      this.db.query(`SELECT e.deal_id, e.to_stage, DATE_FORMAT(e.happened_at, '%Y-%m-%d %H:%i:%s.%f') AS happened_at FROM deal_stage_events e
        JOIN deals d ON d.id = e.deal_id WHERE d.tenant_id = ? AND d.entity_id = ? ORDER BY e.happened_at`, [actor.tenantId, entity.id]),
      this.db.query('SELECT name, end_date FROM accounting_periods WHERE entity_id = ? AND end_date <= ? ORDER BY end_date DESC LIMIT ?', [entity.id, period.end_date, count]),
    ]);
    const endOf = (date: string) => `${String(date).slice(0, 10)} 23:59:59.999999`;
    const [previous] = await this.db.query('SELECT end_date FROM accounting_periods WHERE entity_id = ? AND end_date < ? ORDER BY end_date DESC LIMIT 1', [entity.id, period.start_date]);
    const result = await this.calc.call('/v1/deals/pipeline', {
      stages: stages.map((s) => ({ code: s.code, is_closed: Boolean(s.is_closed), is_won: Boolean(s.is_won), probability: s.win_probability })),
      deals: deals.map((d) => ({
        id: d.id, type: d.type_code, value: d.indicative_value, probability: d.probability, created_at: d.created_at,
        events: events.filter((e) => e.deal_id === d.id).map((e) => ({ to: e.to_stage, at: e.happened_at })),
      })),
      as_of: endOf(period.end_date),
      // With no earlier period, compare with the day before this one began.
      previous_as_of: previous ? endOf(previous.end_date) : `${String(period.start_date).slice(0, 10)} 00:00:00.000000`,
      months: [...months].reverse().map((m) => ({ label: m.name, end: endOf(m.end_date) })),
    });
    const stageLabel = new Map(stages.map((s) => [s.code, s.label]));
    const typeLabel = new Map(deals.map((d) => [d.type_code, d.type_label]));
    return {
      as_of: String(period.end_date).slice(0, 10), period: period.name, currency: entity.functional_currency, ...result,
      stages: result.stages.map((s: any) => ({ ...s, label: stageLabel.get(s.code), probability: stages.find((x) => x.code === s.code)?.win_probability ?? null })),
      by_type: result.by_type.map((t: any) => ({ ...t, label: typeLabel.get(t.type) ?? t.type })),
    };
  }

  async deals(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT d.id, d.code, d.name, d.counterparty, d.indicative_value, d.currency, d.target_close_on, d.stage_code, s.label AS stage_label, s.is_closed, s.is_won,
         d.type_code, t.label AS type_label, d.owner_id, u.name AS owner_name, d.probability AS probability_override, COALESCE(d.probability, s.win_probability) AS probability, d.updated_at,
         (SELECT COUNT(*) FROM deal_tasks x WHERE x.deal_id = d.id) AS tasks, (SELECT COUNT(*) FROM deal_tasks x WHERE x.deal_id = d.id AND x.is_done = 1) AS tasks_done,
         (SELECT COUNT(*) FROM deal_stage_requests r WHERE r.deal_id = d.id AND r.status = 'PENDING') AS pending
       FROM deals d JOIN deal_stages s ON s.code = d.stage_code JOIN deal_types t ON t.code = d.type_code JOIN users u ON u.id = d.owner_id
       WHERE d.tenant_id = ? AND d.entity_id = ? ORDER BY s.sort_order, d.updated_at DESC LIMIT 500`,
      [actor.tenantId, entityId],
    );
    return rows.map((r) => ({ ...r, is_closed: Boolean(r.is_closed), is_won: Boolean(r.is_won), tasks: Number(r.tasks), tasks_done: Number(r.tasks_done), pending: Number(r.pending) }));
  }

  async loadDeal(actor: Actor, id: string) {
    const [deal] = await this.db.query('SELECT * FROM deals WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!deal || !canAccessEntity(actor, deal.entity_id)) throw new NotFoundException('Deal not found.');
    return deal;
  }

  async deal(actor: Actor, id: string) {
    const deal = await this.loadDeal(actor, id);
    const [tasks, requests, timeline] = await Promise.all([
      this.db.query(`SELECT t.*, a.label AS area_label FROM deal_tasks t JOIN deal_task_areas a ON a.code = t.area_code WHERE t.deal_id = ? ORDER BY a.sort_order, t.created_at`, [id]),
      this.db.query(
        `SELECT r.*, s.label AS to_label, u.name AS requested_by_name, d.name AS decided_by_name FROM deal_stage_requests r JOIN deal_stages s ON s.code = r.to_stage
         JOIN users u ON u.id = r.requested_by LEFT JOIN users d ON d.id = r.decided_by WHERE r.deal_id = ? ORDER BY r.requested_at DESC`, [id],
      ),
      this.db.query(`SELECT action, actor_name, detail, created_at FROM audit_log WHERE tenant_id = ? AND subject_type = 'deal' AND subject_id = ? ORDER BY created_at DESC LIMIT 50`, [actor.tenantId, id]),
    ]);
    return { ...deal, tasks: tasks.map((t) => ({ ...t, is_done: Boolean(t.is_done) })), requests, timeline };
  }

  async createDeal(actor: Actor, input: z.infer<typeof DealBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    if ((await this.db.query('SELECT id FROM deals WHERE entity_id = ? AND code = ?', [input.entityId, input.code])).length) throw new ConflictException(`${input.code} already exists.`);
    if (!(await this.db.query('SELECT code FROM deal_types WHERE code = ?', [input.typeCode])).length) throw new UnprocessableEntityException('Unknown deal type.');
    const [first] = await this.db.query('SELECT code FROM deal_stages ORDER BY sort_order LIMIT 1');
    const id = crypto.randomUUID();
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO deals (id, tenant_id, entity_id, code, name, type_code, stage_code, counterparty, counterparty_profile, indicative_value, currency, target_close_on, probability, owner_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.code, input.name, input.typeCode, first.code, input.counterparty, input.counterpartyProfile ?? null, input.indicativeValue ?? null,
          entity.functional_currency, input.targetCloseOn ?? null, input.probability ?? null, actor.id, now, now],
      );
      await stageEvent(tx, id, null, first.code, actor.id);
      await audit(tx, actor, 'deal.created', 'deal', id, { code: input.code, name: input.name });
    });
    return { id };
  }

  async updateDeal(actor: Actor, id: string, input: z.infer<typeof DealPatch>) {
    const deal = await this.loadDeal(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE deals SET name = ?, type_code = ?, counterparty = ?, counterparty_profile = ?, indicative_value = ?, target_close_on = ?, probability = ?, updated_at = ? WHERE id = ?`,
        [input.name ?? deal.name, input.typeCode ?? deal.type_code, input.counterparty ?? deal.counterparty, input.counterpartyProfile === undefined ? deal.counterparty_profile : input.counterpartyProfile,
          input.indicativeValue === undefined ? deal.indicative_value : input.indicativeValue, input.targetCloseOn === undefined ? deal.target_close_on : input.targetCloseOn,
          input.probability === undefined ? deal.probability : input.probability, timestamp(), id],
      );
      await audit(tx, actor, 'deal.updated', 'deal', id, input);
    });
    return { ok: true };
  }

  async moveStage(actor: Actor, id: string, input: z.infer<typeof StageBody>) {
    const deal = await this.loadDeal(actor, id);
    const [stage] = await this.db.query('SELECT * FROM deal_stages WHERE code = ?', [input.stageCode]);
    if (!stage) throw new UnprocessableEntityException('Unknown stage.');
    if (stage.code === deal.stage_code) throw new ConflictException('The deal is already at this stage.');
    if (!stage.needs_approval) {
      await this.db.tx(async (tx) => {
        await tx.run('UPDATE deals SET stage_code = ?, updated_at = ? WHERE id = ?', [stage.code, timestamp(), id]);
        await stageEvent(tx, id, deal.stage_code, stage.code, actor.id);
        await audit(tx, actor, 'deal.stage_changed', 'deal', id, { from: deal.stage_code, to: stage.code, note: input.note ?? null });
      });
      return { moved: true };
    }
    if ((await this.db.query(`SELECT id FROM deal_stage_requests WHERE deal_id = ? AND status = 'PENDING'`, [id])).length) throw new ConflictException('A stage change is already waiting for approval.');
    const requestId = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO deal_stage_requests (id, deal_id, from_stage, to_stage, note, requested_by, requested_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [requestId, id, deal.stage_code, stage.code, input.note ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'deal.stage_requested', 'deal', id, { to: stage.code, note: input.note ?? null });
    });
    return { moved: false, requestId };
  }

  async decide(actor: Actor, requestId: string, input: z.infer<typeof DecisionBody>) {
    const [request] = await this.db.query(`SELECT r.*, d.tenant_id, d.entity_id FROM deal_stage_requests r JOIN deals d ON d.id = r.deal_id WHERE r.id = ? AND r.status = 'PENDING'`, [requestId]);
    if (!request || request.tenant_id !== actor.tenantId || !canAccessEntity(actor, request.entity_id)) throw new NotFoundException('Request not found.');
    if (request.requested_by === actor.id) throw new ForbiddenException('Maker-checker: the person who asked cannot approve.');
    await this.db.tx(async (tx) => {
      const changed = await tx.run(
        `UPDATE deal_stage_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'PENDING'`,
        [input.approve ? 'APPROVED' : 'REJECTED', actor.id, timestamp(), input.note ?? null, requestId],
      );
      if (!changed) throw new ConflictException('This request has already been decided.');
      if (input.approve) {
        await tx.run('UPDATE deals SET stage_code = ?, updated_at = ? WHERE id = ?', [request.to_stage, timestamp(), request.deal_id]);
        await stageEvent(tx, request.deal_id, request.from_stage, request.to_stage, actor.id);
      }
      await audit(tx, actor, input.approve ? 'deal.stage_approved' : 'deal.stage_rejected', 'deal', request.deal_id, { to: request.to_stage, note: input.note ?? null });
    });
    return { ok: true };
  }

  async addTask(actor: Actor, id: string, input: z.infer<typeof TaskBody>) {
    await this.loadDeal(actor, id);
    if (!(await this.db.query('SELECT code FROM deal_task_areas WHERE code = ?', [input.areaCode])).length) throw new UnprocessableEntityException('Unknown area.');
    const taskId = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO deal_tasks (id, deal_id, area_code, title, owner_name, due_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [taskId, id, input.areaCode, input.title, input.ownerName ?? null, input.dueOn ?? null, timestamp()],
      );
      await audit(tx, actor, 'deal.task_added', 'deal', id, { title: input.title });
    });
    return { id: taskId };
  }

  async updateTask(actor: Actor, taskId: string, input: z.infer<typeof TaskPatch>) {
    const [task] = await this.db.query('SELECT * FROM deal_tasks WHERE id = ?', [taskId]);
    if (!task) throw new NotFoundException('Task not found.');
    await this.loadDeal(actor, task.deal_id).catch(() => { throw new NotFoundException('Task not found.'); });
    await this.db.tx(async (tx) => {
      // Started marks work in progress; finishing a task that was never marked started counts it started now.
      const done = input.isDone ?? Boolean(task.is_done);
      const started = input.started === false && !done ? null : input.started || done ? task.started_at ?? timestamp() : task.started_at;
      await tx.run('UPDATE deal_tasks SET is_done = ?, started_at = ?, evidence_reference = ? WHERE id = ?',
        [done, started, input.evidenceReference === undefined ? task.evidence_reference : input.evidenceReference, taskId]);
      await audit(tx, actor, 'deal.task_updated', 'deal', task.deal_id, { task: task.title, ...input });
    });
    return { ok: true };
  }

  /**
   * Risk-free rates, betas, equity risk premiums and peer multiples must come from a licensed provider with source,
   * effective date and currency recorded. None is configured, so nothing is returned: models use their approved assumptions.
   */
  async marketRates(): Promise<never> {
    providerNotConfigured('Market data (risk-free rates)', 'Enter the risk-free rate as an approved assumption on the model, with its source.');
  }

  async marketPeers(): Promise<never> {
    providerNotConfigured('Market data (peer multiples)', 'Enter peer companies and multiples on the comparable-company analysis, with their source.');
  }
}

@Controller('corporate')
export class CorporateController {
  constructor(@Inject(CorporateService) private corporate: CorporateService) {}

  @Get('kinds') @RequirePermission('corporate.read') kinds(@CurrentActor() a: Actor) { return this.corporate.kinds(a); }
  @Get('market/rates') @RequirePermission('corporate.read') marketRates() { return this.corporate.marketRates(); }
  @Get('market/peers') @RequirePermission('corporate.read') marketPeers() { return this.corporate.marketPeers(); }
  @Post('calculate') @HttpCode(200) @RequirePermission('corporate.read') calculate(@CurrentActor() a: Actor, @Body() b: unknown) { return this.corporate.calculate(a, parse(CalcBody, b)); }
  @Get('capital-structure') @RequirePermission('corporate.read') structure(@CurrentActor() a: Actor, @Query() q: unknown) { return this.corporate.capitalStructure(a, parse(StructureQuery, q)); }
  @Get('football-field') @RequirePermission('corporate.read') football(@CurrentActor() a: Actor, @Query('entityId') e: string) { return this.corporate.footballField(a, e); }
  @Get('valuation-summary') @RequirePermission('corporate.read') summary(@CurrentActor() a: Actor, @Query() q: unknown) { return this.corporate.valuationSummary(a, parse(SummaryQuery, q)); }
  @Put('valuation-weights') @RequirePermission('corporate.edit') weights(@CurrentActor() a: Actor, @Body() b: unknown) { return this.corporate.setWeights(a, parse(WeightsBody, b)); }
  @Get('models') @RequirePermission('corporate.read') list(@CurrentActor() a: Actor, @Query() q: unknown) { return this.corporate.list(a, parse(ListQuery, q)); }
  @Post('models/prefill') @HttpCode(200) @RequirePermission('corporate.read') prefill(@CurrentActor() a: Actor, @Body() b: unknown) { return this.corporate.prefill(a, parse(PrefillBody, b)); }
  @Post('models/bootstrap') @HttpCode(200) @RequirePermission('corporate.edit') bootstrap(@CurrentActor() a: Actor, @Body() b: unknown) { return this.corporate.bootstrapModels(a, parse(BootstrapModelsBody, b)); }
  @Get('projection/history') @RequirePermission('corporate.read') projectionHistory(@CurrentActor() a: Actor, @Query() q: unknown) { return this.corporate.projectionHistory(a, parse(BootstrapModelsBody, q)); }
  @Post('projection/from-actuals') @HttpCode(200) @RequirePermission('corporate.edit') projectionFromActuals(@CurrentActor() a: Actor, @Body() b: unknown) { return this.corporate.projectionFromActuals(a, parse(BootstrapModelsBody, b)); }
  @Post('models') @RequirePermission('corporate.edit') create(@CurrentActor() a: Actor, @Body() b: unknown) { return this.corporate.create(a, parse(ModelBody, b)); }
  @Get('models/:id') @RequirePermission('corporate.read') get(@CurrentActor() a: Actor, @Param('id') id: string) { return this.corporate.get(a, id); }
  @Post('models/:id/versions') @RequirePermission('corporate.edit') version(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.corporate.addVersion(a, id, parse(VersionBody, b)); }
}

@Controller('deals')
export class DealsController {
  constructor(@Inject(CorporateService) private corporate: CorporateService) {}

  @Get('options') @RequirePermission('deals.read') options() { return this.corporate.options(); }
  @Get('pipeline') @RequirePermission('deals.read') pipeline(@CurrentActor() a: Actor, @Query() q: unknown) { return this.corporate.pipeline(a, parse(PipelineQuery, q)); }
  @Get() @RequirePermission('deals.read') list(@CurrentActor() a: Actor, @Query('entityId') e: string) { return this.corporate.deals(a, e); }
  @Post() @RequirePermission('deals.manage') create(@CurrentActor() a: Actor, @Body() b: unknown) { return this.corporate.createDeal(a, parse(DealBody, b)); }
  @Post('requests/:id/decide') @HttpCode(200) @RequirePermission('deals.approve') decide(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.corporate.decide(a, id, parse(DecisionBody, b)); }
  @Patch('tasks/:id') @RequirePermission('deals.manage') updateTask(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.corporate.updateTask(a, id, parse(TaskPatch, b)); }
  @Get(':id') @RequirePermission('deals.read') get(@CurrentActor() a: Actor, @Param('id') id: string) { return this.corporate.deal(a, id); }
  @Patch(':id') @RequirePermission('deals.manage') update(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.corporate.updateDeal(a, id, parse(DealPatch, b)); }
  @Post(':id/stage') @HttpCode(200) @RequirePermission('deals.manage') stage(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.corporate.moveStage(a, id, parse(StageBody, b)); }
  @Post(':id/tasks') @RequirePermission('deals.manage') task(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.corporate.addTask(a, id, parse(TaskBody, b)); }
}
