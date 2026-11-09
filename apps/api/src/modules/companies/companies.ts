import { Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, holdsIn, RequirePermission } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, loadEntity } from '../../ledger/entities.js';

const ReasonBody = z.object({ reason: z.string().trim().max(500).optional() });
const HoldBody = z.object({ hold: z.boolean(), reason: z.string().trim().max(500).optional() });

/** One company's profile and lifecycle: what the Client Companies screens show beyond the list, and archive, restore and hold. */
@Injectable()
export class CompaniesService {
  constructor(@Inject(DB) private db: Db) {}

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
}

@Controller('companies')
export class CompaniesController {
  constructor(@Inject(CompaniesService) private s: CompaniesService) {}

  @Get('options') options() { return this.s.options(); }
  @Get(':id') profile(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.profile(a, id); }
  @Post(':id/archive') @HttpCode(200) @RequirePermission('entities.manage') archive(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.archive(a, id, b); }
  @Post(':id/restore') @HttpCode(200) @RequirePermission('entities.manage') restore(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.restore(a, id); }
  @Put(':id/legal-hold') @RequirePermission('entities.manage') legalHold(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.legalHold(a, id, b); }
}
