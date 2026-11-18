import { Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, Optional, Param, Post, Put, UnprocessableEntityException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { z } from 'zod';
import { type Actor, CurrentActor, holdsIn, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, loadEntity } from '../../ledger/entities.js';
import { CalculationOrchestratorService } from '../formulas/formulas.service.js';

const ReasonBody = z.object({ reason: z.string().trim().max(500).optional() });
const HoldBody = z.object({ hold: z.boolean(), reason: z.string().trim().max(500).optional() });
const OptNum = (min = -1e12, max = 1e12) => z.union([z.number().min(min).max(max), z.null()]).optional();
const AssumptionsBody = z.object({
  share_price: OptNum(0),
  shares_outstanding: OptNum(0),
  diluted_shares_outstanding: OptNum(0),
  risk_free_rate: OptNum(0, 1),
  equity_beta: OptNum(0, 10),
  equity_risk_premium: OptNum(0, 1),
  terminal_growth_rate: OptNum(-0.5, 0.5),
  forecast_da_rate: OptNum(0, 1),
  scheduled_ltd_repayment: OptNum(0),
  dividend_payout_ratio: OptNum(0, 1),
  revenue_growth_y1: OptNum(-1, 5),
  growth_fade_pp: OptNum(0, 1),
  capex_pct_revenue: OptNum(0, 1),
  sti_market_yield: OptNum(0, 1),
  min_operating_cash_days: OptNum(0, 366),
  audit_materiality_pct: OptNum(0.0001, 1),
  days_in_year: z.number().int().min(360).max(366).optional(),
  ratio_basis: z.enum(['average', 'closing']).optional(),
  score_convention: z.enum(['strict', 'workbook']).optional(),
  reporting_currency: z.string().trim().length(3).toUpperCase().nullable().optional(),
  /** A code from reporting_scales (units, thousands, lakhs, millions, crores, billions); checked when saved. */
  reporting_scale: z.string().trim().toUpperCase().min(1).max(16).optional(),
  effective_period_id: z.string().uuid().nullable().optional(),
  assumption_source: z.enum(['USER', 'WORKBOOK_IMPORT', 'SYSTEM_DEFAULT', 'API']).optional(),
  validation_status: z.enum(['VALID', 'PENDING_REVIEW', 'STALE']).optional(),
});

/** One company's profile and lifecycle: what the Client Companies screens show beyond the list, and archive, restore and hold. */
@Injectable()
export class CompaniesService {
  constructor(
    @Inject(DB) private db: Db,
    @Optional() @Inject(ModuleRef) private moduleRef?: ModuleRef,
  ) {}

  async options() {
    const [statuses, types, industries] = await Promise.all([
      this.db.query('SELECT code, label, description, allows_postings, is_default_listed FROM company_statuses ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM company_types WHERE is_active = 1 ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM industries WHERE is_active = 1 ORDER BY sort_order'),
    ]);
    return {
      statuses: statuses.map((s) => ({ ...s, allows_postings: Boolean(s.allows_postings), is_default_listed: Boolean(s.is_default_listed) })),
      types, industries,
    };
  }

  async profile(actor: Actor, id: string) {
    const entity = await loadEntity(this.db, actor, id);
    const can = (p: string) => holdsIn(actor, p, id);
    const [[detail], [stats], periods, users, companyRoles, connections, imports, activity, deletions] = await Promise.all([
      this.db.query(
        `SELECT j.name AS jurisdiction, j.record_retention_years, t.label AS company_type, i.label AS industry, s.label AS status_label, s.allows_postings,
           u.name AS archived_by_name
         FROM legal_entities e JOIN jurisdictions j ON j.code = e.jurisdiction_code JOIN company_statuses s ON s.code = e.status_code
         LEFT JOIN company_types t ON t.code = e.company_type_code LEFT JOIN industries i ON i.code = e.industry_code
         LEFT JOIN users u ON u.id = e.archived_by WHERE e.id = ?`, [id],
      ),
      this.db.query(
        `SELECT
           (SELECT COUNT(*) FROM journals x WHERE x.entity_id = ? AND x.status = 'POSTED') AS posted_journals,
           (SELECT COUNT(*) FROM journals x WHERE x.entity_id = ? AND x.status = 'PENDING_APPROVAL') AS awaiting_approval,
           (SELECT COUNT(*) FROM journals x WHERE x.entity_id = ? AND x.status = 'DRAFT') AS drafts,
           (SELECT MAX(x.journal_date) FROM journals x WHERE x.entity_id = ? AND x.status = 'POSTED') AS last_posting,
           (SELECT MAX(x.posted_at) FROM journals x WHERE x.entity_id = ? AND x.status IN ('POSTED','REVERSED')) AS last_posted_at,
           (SELECT COUNT(*) FROM journals x WHERE x.entity_id = ?) AS all_journals,
           (SELECT COUNT(*) FROM tasks t JOIN task_statuses s ON s.code = t.status_code WHERE t.entity_id = ? AND s.is_closed = 0) AS open_tasks,
           (SELECT COUNT(*) FROM bank_accounts b WHERE b.entity_id = ? AND b.is_active = 1) AS bank_accounts`,
        Array(8).fill(id),
      ),
      this.db.query(
        `SELECT p.id, p.name, p.start_date, p.end_date, p.status,
           EXISTS (SELECT 1 FROM journals x WHERE x.period_id = p.id AND x.status = 'POSTED') AS has_postings
         FROM accounting_periods p WHERE p.entity_id = ? ORDER BY p.start_date`, [id],
      ),
      can('users.manage') || actor.permissions.includes('users.manage') ? this.db.query(
        `SELECT u.id, u.name, u.email, u.all_entities, u.is_active,
           (SELECT GROUP_CONCAT(r.name ORDER BY r.name SEPARATOR ', ') FROM user_roles ur JOIN roles r ON r.code = ur.role_code WHERE ur.user_id = u.id) AS platform_roles,
           (SELECT GROUP_CONCAT(r.name ORDER BY r.name SEPARATOR ', ') FROM user_tenant_roles ut JOIN tenant_roles r ON r.code = ut.role_code WHERE ut.user_id = u.id) AS own_roles
         FROM users u WHERE u.tenant_id = ?
           AND (u.all_entities = 1 OR EXISTS (SELECT 1 FROM user_entities ue WHERE ue.user_id = u.id AND ue.entity_id = ?)
                OR EXISTS (SELECT 1 FROM user_entity_roles g WHERE g.user_id = u.id AND g.entity_id = ?))
         ORDER BY u.name`, [actor.tenantId, id, id],
      ) : Promise.resolve(null),
      this.db.query(
        `SELECT g.user_id, g.role_code, COALESCE(r.name, t.name, g.role_code) AS role_name FROM user_entity_roles g
         LEFT JOIN roles r ON r.code = g.role_code LEFT JOIN tenant_roles t ON t.code = g.role_code AND t.tenant_id = ? WHERE g.entity_id = ?`, [actor.tenantId, id],
      ),
      can('integrations.read') ? this.db.query(
        `SELECT c.id, c.name, c.status, c.last_success_at, k.label AS connector, k.slug FROM connections c JOIN connector_types k ON k.code = c.connector_code
         WHERE c.entity_id = ? ORDER BY c.name`, [id],
      ) : Promise.resolve(null),
      can('ledger.read') ? this.db.query(
        `SELECT i.id, i.title, i.status, i.created_at, u.name AS created_by_name,
           (SELECT COUNT(*) FROM statement_import_columns c WHERE c.import_id = i.id) AS columns_count
         FROM statement_imports i LEFT JOIN users u ON u.id = i.created_by WHERE i.entity_id = ? ORDER BY i.created_at DESC LIMIT 25`, [id],
      ) : Promise.resolve(null),
      can('ledger.read') ? this.db.query(
        `SELECT a.id, a.action, a.actor_name, a.subject_type, a.created_at FROM audit_log a
         WHERE a.tenant_id = ? AND (a.subject_id = ? OR a.subject_id IN (SELECT j.id FROM journals j WHERE j.entity_id = ?))
         ORDER BY a.created_at DESC LIMIT 30`, [actor.tenantId, id, id],
      ) : Promise.resolve(null),
      this.db.query(
        `SELECT d.id, d.status_code, s.label AS status_label, d.created_at, d.requested_by_name FROM company_deletion_jobs d
         JOIN company_deletion_job_statuses s ON s.code = d.status_code WHERE d.deleted_company_id = ? ORDER BY d.created_at DESC LIMIT 5`, [id],
      ),
    ]);
    const roleByUser = new Map<string, string[]>();
    for (const r of companyRoles) roleByUser.set(r.user_id, [...(roleByUser.get(r.user_id) ?? []), r.role_name]);
    const today = new Date().toISOString().slice(0, 10);
    const current = periods.find((p) => p.start_date <= today && p.end_date >= today) ?? null;
    return {
      company: {
        id: entity.id, name: entity.name, legal_name: entity.legal_name, registration_number: entity.registration_number,
        company_type_code: entity.company_type_code, company_type: detail.company_type, industry_code: entity.industry_code, industry: detail.industry,
        jurisdiction_code: entity.jurisdiction_code, jurisdiction: detail.jurisdiction, functional_currency: entity.functional_currency, minor_units: entity.minor_units,
        standard_code: entity.standard_code, accounting_standard: entity.accounting_standard, fiscal_year_start_month: entity.fiscal_year_start_month,
        time_zone: entity.time_zone, address_line: entity.address_line, city: entity.city, postal_code: entity.postal_code,
        contact_email: entity.contact_email, contact_phone: entity.contact_phone,
        status_code: entity.status_code, status_label: detail.status_label, allows_postings: Boolean(detail.allows_postings),
        archived_at: entity.archived_at, archived_by_name: detail.archived_by_name,
        legal_hold: Boolean(entity.legal_hold), legal_hold_reason: entity.legal_hold_reason,
        record_retention_years: detail.record_retention_years === null ? null : Number(detail.record_retention_years),
        created_at: entity.created_at, updated_at: entity.updated_at,
      },
      stats: Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, k.startsWith('last_') ? v : Number(v)])),
      periods: {
        total: periods.length, open: periods.filter((p) => p.status === 'OPEN').length, closed: periods.filter((p) => p.status === 'CLOSED').length,
        with_postings: periods.filter((p) => Number(p.has_postings)).length, first: periods[0]?.start_date ?? null, last: periods.at(-1)?.end_date ?? null,
        current: current ? { id: current.id, name: current.name, status: current.status } : null,
      },
      users: users?.map((u) => ({
        id: u.id, name: u.name, email: u.email, is_active: Boolean(u.is_active), all_companies: Boolean(u.all_entities),
        organisation_roles: [u.platform_roles, u.own_roles].filter(Boolean).join(', '), company_roles: roleByUser.get(u.id) ?? [],
      })) ?? null,
      connections, imports: imports?.map((i) => ({ ...i, columns_count: Number(i.columns_count) })) ?? null, activity, deletions,
    };
  }

  async archive(actor: Actor, id: string, body: unknown) {
    const { reason } = parse(ReasonBody, body);
    const entity = await loadEntity(this.db, actor, id);
    if (entity.status_code === 'ARCHIVED') throw new ConflictException('The company is already archived.');
    const [active] = await this.db.query(`SELECT id FROM company_deletion_jobs WHERE deleted_company_id = ? AND status_code IN ('QUEUED','RUNNING')`, [id]);
    if (active) throw new ConflictException('The company is being deleted.');
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE legal_entities SET status_code = 'ARCHIVED', archived_at = ?, archived_by = ?, updated_at = ? WHERE id = ?`, [timestamp(), actor.id, timestamp(), id]);
      await audit(tx, actor, 'entity.archived', 'entity', id, { reason: reason ?? null });
    });
    return { ok: true };
  }

  async restore(actor: Actor, id: string) {
    const entity = await loadEntity(this.db, actor, id);
    if (entity.status_code === 'ACTIVE') throw new ConflictException('The company is not archived.');
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE legal_entities SET status_code = 'ACTIVE', archived_at = NULL, archived_by = NULL, updated_at = ? WHERE id = ?`, [timestamp(), id]);
      await audit(tx, actor, 'entity.restored', 'entity', id);
    });
    return { ok: true };
  }

  async legalHold(actor: Actor, id: string, body: unknown) {
    const { hold, reason } = parse(HoldBody, body);
    await loadEntity(this.db, actor, id);
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE legal_entities SET legal_hold = ?, legal_hold_reason = ?, updated_at = ? WHERE id = ?', [hold, hold ? reason ?? null : null, timestamp(), id]);
      await audit(tx, actor, hold ? 'entity.legal_hold_set' : 'entity.legal_hold_lifted', 'entity', id, { reason: reason ?? null });
    });
    return { ok: true };
  }

  async getAssumptions(actor: Actor, id: string) {
    const entity = await loadEntity(this.db, actor, id);
    const [row] = await this.db.query(`SELECT * FROM entity_financial_assumptions WHERE entity_id = ?`, [id]);
    if (!row) {
      return {
        configured: false, id: null, entity_id: id,
        share_price: null, shares_outstanding: null, diluted_shares_outstanding: null, risk_free_rate: null, equity_beta: null,
        equity_risk_premium: null, terminal_growth_rate: null, forecast_da_rate: null,
        scheduled_ltd_repayment: null, dividend_payout_ratio: null, revenue_growth_y1: null,
        growth_fade_pp: null, capex_pct_revenue: null, sti_market_yield: null,
        min_operating_cash_days: null, audit_materiality_pct: null,
        days_in_year: 365, ratio_basis: 'average', score_convention: 'strict',
        reporting_currency: entity.functional_currency, reporting_scale: 'UNITS',
        assumption_version: 0, effective_period_id: null, assumption_source: 'SYSTEM_DEFAULT',
        validation_status: 'PENDING_REVIEW', created_at: null, updated_at: null,
      };
    }
    const numOrNull = (v: any) => (v === null || v === undefined ? null : Number(v));
    return {
      configured: true,
      id: row.id ?? null,
      entity_id: row.entity_id,
      share_price: numOrNull(row.share_price),
      shares_outstanding: numOrNull(row.shares_outstanding),
      diluted_shares_outstanding: numOrNull(row.diluted_shares_outstanding),
      risk_free_rate: numOrNull(row.risk_free_rate),
      equity_beta: numOrNull(row.equity_beta),
      equity_risk_premium: numOrNull(row.equity_risk_premium),
      terminal_growth_rate: numOrNull(row.terminal_growth_rate),
      forecast_da_rate: numOrNull(row.forecast_da_rate),
      scheduled_ltd_repayment: numOrNull(row.scheduled_ltd_repayment),
      dividend_payout_ratio: numOrNull(row.dividend_payout_ratio),
      revenue_growth_y1: numOrNull(row.revenue_growth_y1),
      growth_fade_pp: numOrNull(row.growth_fade_pp),
      capex_pct_revenue: numOrNull(row.capex_pct_revenue),
      sti_market_yield: numOrNull(row.sti_market_yield),
      min_operating_cash_days: numOrNull(row.min_operating_cash_days),
      audit_materiality_pct: numOrNull(row.audit_materiality_pct),
      days_in_year: Number(row.days_in_year ?? 365),
      ratio_basis: row.ratio_basis ?? 'average',
      score_convention: row.score_convention ?? 'strict',
      reporting_currency: row.reporting_currency ?? entity.functional_currency,
      reporting_scale: row.reporting_scale ?? 'UNITS',
      assumption_version: Number(row.assumption_version ?? 1),
      effective_period_id: row.effective_period_id ?? null,
      assumption_source: row.assumption_source ?? 'USER',
      validation_status: row.validation_status ?? 'VALID',
      created_at: row.created_at ?? null,
      updated_at: row.updated_at,
    };
  }

  async getAssumptionsHistory(actor: Actor, id: string) {
    await loadEntity(this.db, actor, id);
    const rows = await this.db.query(
      `SELECT h.*, u.name AS changed_by_name
       FROM entity_financial_assumption_history h
       LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.tenant_id = ? AND h.entity_id = ?
       ORDER BY h.assumption_version DESC, h.changed_at DESC LIMIT 50`,
      [actor.tenantId, id],
    );
    return {
      entity_id: id,
      history: rows.map((r) => ({
        ...r,
        assumption_version: Number(r.assumption_version),
        changed_fields: typeof r.changed_fields_json === 'string' ? JSON.parse(r.changed_fields_json) : r.changed_fields_json,
        snapshot: typeof r.snapshot_json === 'string' ? JSON.parse(r.snapshot_json) : r.snapshot_json,
      })),
    };
  }

  async putAssumptions(actor: Actor, id: string, body: unknown) {
    const data = parse(AssumptionsBody, body);
    const entity = await loadEntity(this.db, actor, id);
    if (data.reporting_scale !== undefined) {
      const [scale] = await this.db.query('SELECT code FROM reporting_scales WHERE code = ?', [data.reporting_scale]);
      if (!scale) throw new UnprocessableEntityException(`Unknown reporting scale ${data.reporting_scale}.`);
    }
    const current = await this.getAssumptions(actor, id);
    const next = {
      share_price: data.share_price !== undefined ? data.share_price : current.share_price,
      shares_outstanding: data.shares_outstanding !== undefined ? data.shares_outstanding : current.shares_outstanding,
      diluted_shares_outstanding: data.diluted_shares_outstanding !== undefined ? data.diluted_shares_outstanding : current.diluted_shares_outstanding,
      risk_free_rate: data.risk_free_rate !== undefined ? data.risk_free_rate : current.risk_free_rate,
      equity_beta: data.equity_beta !== undefined ? data.equity_beta : current.equity_beta,
      equity_risk_premium: data.equity_risk_premium !== undefined ? data.equity_risk_premium : current.equity_risk_premium,
      terminal_growth_rate: data.terminal_growth_rate !== undefined ? data.terminal_growth_rate : current.terminal_growth_rate,
      forecast_da_rate: data.forecast_da_rate !== undefined ? data.forecast_da_rate : current.forecast_da_rate,
      scheduled_ltd_repayment: data.scheduled_ltd_repayment !== undefined ? data.scheduled_ltd_repayment : current.scheduled_ltd_repayment,
      dividend_payout_ratio: data.dividend_payout_ratio !== undefined ? data.dividend_payout_ratio : current.dividend_payout_ratio,
      revenue_growth_y1: data.revenue_growth_y1 !== undefined ? data.revenue_growth_y1 : current.revenue_growth_y1,
      growth_fade_pp: data.growth_fade_pp !== undefined ? data.growth_fade_pp : current.growth_fade_pp,
      capex_pct_revenue: data.capex_pct_revenue !== undefined ? data.capex_pct_revenue : current.capex_pct_revenue,
      sti_market_yield: data.sti_market_yield !== undefined ? data.sti_market_yield : current.sti_market_yield,
      min_operating_cash_days: data.min_operating_cash_days !== undefined ? data.min_operating_cash_days : current.min_operating_cash_days,
      audit_materiality_pct: data.audit_materiality_pct !== undefined ? data.audit_materiality_pct : current.audit_materiality_pct,
      days_in_year: data.days_in_year ?? current.days_in_year ?? 365,
      ratio_basis: data.ratio_basis ?? current.ratio_basis ?? 'average',
      score_convention: data.score_convention ?? current.score_convention ?? 'strict',
      reporting_currency: data.reporting_currency !== undefined ? (data.reporting_currency ?? entity.functional_currency) : (current.reporting_currency ?? entity.functional_currency),
      reporting_scale: data.reporting_scale ?? current.reporting_scale ?? 'UNITS',
      effective_period_id: data.effective_period_id !== undefined ? data.effective_period_id : current.effective_period_id,
      assumption_source: data.assumption_source ?? 'USER',
      validation_status: data.validation_status ?? 'VALID',
    };
    const nextVersion = Number(current.assumption_version || 0) + 1;
    const trackedKeys = [
      'share_price', 'shares_outstanding', 'diluted_shares_outstanding', 'risk_free_rate', 'equity_beta', 'equity_risk_premium',
      'terminal_growth_rate', 'forecast_da_rate', 'scheduled_ltd_repayment', 'dividend_payout_ratio',
      'revenue_growth_y1', 'growth_fade_pp', 'capex_pct_revenue', 'sti_market_yield', 'min_operating_cash_days',
      'audit_materiality_pct', 'days_in_year', 'ratio_basis', 'score_convention',
      'reporting_currency', 'reporting_scale', 'effective_period_id',
    ] as const;
    const changedKeys = trackedKeys.filter((k) => (current as any)[k] !== (next as any)[k]);
    const now = timestamp();
    const rowId = current.id ?? crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO entity_financial_assumptions (
          id, entity_id, share_price, shares_outstanding, diluted_shares_outstanding, risk_free_rate, equity_beta, equity_risk_premium,
          terminal_growth_rate, forecast_da_rate, scheduled_ltd_repayment, dividend_payout_ratio,
          revenue_growth_y1, growth_fade_pp, capex_pct_revenue, sti_market_yield, min_operating_cash_days,
          audit_materiality_pct, days_in_year, ratio_basis, score_convention,
          reporting_currency, reporting_scale, assumption_version, effective_period_id, assumption_source, validation_status,
          updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          id = COALESCE(id, VALUES(id)),
          share_price = VALUES(share_price), shares_outstanding = VALUES(shares_outstanding), diluted_shares_outstanding = VALUES(diluted_shares_outstanding),
          risk_free_rate = VALUES(risk_free_rate), equity_beta = VALUES(equity_beta),
          equity_risk_premium = VALUES(equity_risk_premium), terminal_growth_rate = VALUES(terminal_growth_rate),
          forecast_da_rate = VALUES(forecast_da_rate), scheduled_ltd_repayment = VALUES(scheduled_ltd_repayment),
          dividend_payout_ratio = VALUES(dividend_payout_ratio), revenue_growth_y1 = VALUES(revenue_growth_y1),
          growth_fade_pp = VALUES(growth_fade_pp), capex_pct_revenue = VALUES(capex_pct_revenue),
          sti_market_yield = VALUES(sti_market_yield), min_operating_cash_days = VALUES(min_operating_cash_days),
          audit_materiality_pct = VALUES(audit_materiality_pct), days_in_year = VALUES(days_in_year),
          ratio_basis = VALUES(ratio_basis), score_convention = VALUES(score_convention),
          reporting_currency = VALUES(reporting_currency), reporting_scale = VALUES(reporting_scale),
          assumption_version = VALUES(assumption_version), effective_period_id = VALUES(effective_period_id),
          assumption_source = VALUES(assumption_source), validation_status = VALUES(validation_status),
          updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
        [
          rowId, id, next.share_price, next.shares_outstanding, next.diluted_shares_outstanding, next.risk_free_rate, next.equity_beta, next.equity_risk_premium,
          next.terminal_growth_rate, next.forecast_da_rate, next.scheduled_ltd_repayment, next.dividend_payout_ratio,
          next.revenue_growth_y1, next.growth_fade_pp, next.capex_pct_revenue, next.sti_market_yield, next.min_operating_cash_days,
          next.audit_materiality_pct, next.days_in_year, next.ratio_basis, next.score_convention,
          next.reporting_currency, next.reporting_scale, nextVersion, next.effective_period_id, next.assumption_source, next.validation_status,
          actor.id, now, now,
        ],
      );
      await tx.run(
        `INSERT INTO entity_financial_assumption_history
         (id, tenant_id, entity_id, assumption_version, changed_fields_json, snapshot_json, assumption_source, validation_status, changed_by, changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(), actor.tenantId, id, nextVersion, JSON.stringify(changedKeys),
          JSON.stringify(next), next.assumption_source, next.validation_status, actor.id, now,
        ],
      );
      await audit(tx, actor, 'entity.assumptions_updated', 'entity', id, { version: nextVersion, changedKeys, ...next });
    });

    let recalculation: any = null;
    if (changedKeys.length) {
      try {
        const orchestrator = this.moduleRef?.get(CalculationOrchestratorService, { strict: false });
        if (orchestrator) {
          recalculation = await orchestrator.onAssumptionsChanged(actor, id, [...changedKeys]);
        }
      } catch (err) {
        recalculation = { skipped: true, reason: 'RECALC_DEFERRED', detail: err instanceof Error ? err.message : String(err) };
      }
    }

    const updated = await this.getAssumptions(actor, id);
    return { ...updated, changed_fields: changedKeys, recalculation };
  }
}

@Controller('companies')
export class CompaniesController {
  constructor(@Inject(CompaniesService) private s: CompaniesService) {}

  @Get('options') options() { return this.s.options(); }
  @Get(':id') profile(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.profile(a, id); }
  @Get(':id/assumptions') getAssumptions(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.getAssumptions(a, id); }
  @Get(':id/assumptions/history') getAssumptionsHistory(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.getAssumptionsHistory(a, id); }
  @Put(':id/assumptions') @RequirePermission('entities.manage') putAssumptions(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.putAssumptions(a, id, b); }
  @Post(':id/archive') @HttpCode(200) @RequirePermission('entities.manage') archive(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.archive(a, id, b); }
  @Post(':id/restore') @HttpCode(200) @RequirePermission('entities.manage') restore(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.restore(a, id); }
  @Put(':id/legal-hold') @RequirePermission('entities.manage') legalHold(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.legalHold(a, id, b); }
}
