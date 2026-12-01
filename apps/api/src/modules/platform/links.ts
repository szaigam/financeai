import {
  Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Req, UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, Public } from '../../auth/auth.js';
import { config } from '../../config.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import { isoDate } from '../../ledger/journals.service.js';
import { addDays, lapsed, lockedModules, moduleAccess, operatorAudit, subscription, tenantLifecycle, today } from './billing-rules.js';
import { createOperator, type Operator, OperatorArea, OperatorGuard } from './operator.js';
import { SecurityService } from './security.js';

const TicketBody = z.object({ subject: z.string().trim().min(1).max(160), categoryCode: z.string().min(1).max(24), body: z.string().trim().min(1).max(4000) });
const ReplyBody = z.object({ body: z.string().trim().min(1).max(4000) });
const OverrideBody = z.object({ enabled: z.boolean().nullable(), reason: z.string().trim().min(1).max(255) });
const InviteBody = z.object({ name: z.string().trim().min(1).max(160), email: z.string().email().max(190) });
const OperatorBody = z.object({
  name: z.string().trim().min(1).max(160), email: z.string().email().max(190), password: z.string().min(1).max(200), roleCode: z.string().min(1).max(32),
});
const RoleBody = z.object({ roleCode: z.string().min(1).max(32) });
const AnnouncementBody = z.object({
  title: z.string().trim().min(1).max(160), body: z.string().trim().min(1).max(1000), severityCode: z.string().min(1).max(16), planCode: z.string().max(32).nullable().default(null),
  startsOn: isoDate, endsOn: isoDate.nullable().default(null),
});
const AnnouncementPatch = z.object({ isActive: z.boolean() });

/** What the organisation workspace needs to know about the platform: its plan, what is locked, and what the operators have said. */
@Injectable()
export class WorkspaceLinkService {
  constructor(@Inject(DB) private db: Db) {}

  private async notice(sub: any) {
    if (!sub) return null;
    const reason = lapsed(sub);
    if (reason) return { tone: 'negative', message: `${reason} Plan limits apply until it is renewed.` };
    if (sub.status === 'PAST_DUE') return { tone: 'warning', message: `A payment failed. Update it under Subscription & Billing${sub.grace_ends_on ? ` by ${sub.grace_ends_on}` : ''}.` };
    if (sub.cancel_at) return { tone: 'warning', message: `The subscription is cancelled from ${sub.cancel_at}. Withdraw the cancellation under Subscription & Billing to keep it.` };
    if (sub.status === 'TRIAL' && sub.trial_ends_on) {
      const warnFrom = addDays(today(), await getSetting(this.db, 'trial_warning_days'));
      if (sub.trial_ends_on <= warnFrom) return { tone: 'warning', message: `Your trial ends on ${sub.trial_ends_on}. Choose a plan under Subscription & Billing.` };
    }
    return null;
  }

  async status(actor: Actor) {
    const [sub, locked, announcements, open] = await Promise.all([
      subscription(this.db, actor.tenantId),
      lockedModules(this.db, actor.tenantId),
      this.announcementsFor(actor),
      this.db.query(`SELECT COUNT(*) AS n FROM support_tickets WHERE tenant_id = ? AND opened_by = ? AND status = 'ANSWERED'`, [actor.tenantId, actor.id]),
    ]);
    const state = await tenantLifecycle(this.db, actor.tenantId, sub);
    const [label] = state ? await this.db.query(`SELECT label FROM status_labels WHERE domain = 'LIFECYCLE' AND code = ?`, [state]) : [];
    return {
      plan: sub ? {
        code: sub.plan_code, name: sub.plan_name, status: sub.status, lifecycle: state, status_label: label?.label ?? state,
        trial_ends_on: sub.trial_ends_on, renews_on: sub.renews_on, cancel_at: sub.cancel_at,
      } : null,
      notice: await this.notice(sub), locked_modules: locked.map((m) => m.code), announcements, answered_tickets: Number(open[0].n),
    };
  }

  private async announcementsFor(actor: Actor) {
    const on = today();
    return this.db.query(
      `SELECT a.id, a.title, a.body, s.label AS severity, s.tone FROM platform_announcements a
       JOIN announcement_severities s ON s.code = a.severity_code
       LEFT JOIN tenant_subscriptions sub ON sub.tenant_id = ?
       LEFT JOIN user_announcement_dismissals d ON d.announcement_id = a.id AND d.user_id = ?
       WHERE a.is_active = 1 AND a.starts_on <= ? AND (a.ends_on IS NULL OR a.ends_on >= ?) AND (a.plan_code IS NULL OR a.plan_code = sub.plan_code) AND d.user_id IS NULL
       ORDER BY s.sort_order DESC, a.starts_on DESC LIMIT 5`,
      [actor.tenantId, actor.id, on, on],
    );
  }

  async dismiss(actor: Actor, id: string) {
    if (!(await this.db.query('SELECT id FROM platform_announcements WHERE id = ?', [id])).length) throw new NotFoundException('Announcement not found.');
    await this.db.run('INSERT IGNORE INTO user_announcement_dismissals (user_id, announcement_id, dismissed_at) VALUES (?, ?, ?)', [actor.id, id, timestamp()]);
    return { ok: true };
  }

  /** Anyone can ask for help. Only someone who manages the organisation sees what colleagues raised. */
  private allTickets = (actor: Actor) => actor.permissions.includes('org.manage');

  async tickets(actor: Actor) {
    const [tickets, categories] = await Promise.all([
      this.db.query(
        `SELECT t.id, t.subject, t.status, t.created_at, t.updated_at, c.label AS category, l.label AS status_label, u.name AS opened_by_name FROM support_tickets t
         JOIN support_categories c ON c.code = t.category_code JOIN users u ON u.id = t.opened_by
         LEFT JOIN status_labels l ON l.domain = 'SUPPORT' AND l.code = t.status
         WHERE t.tenant_id = ? AND (? OR t.opened_by = ?) ORDER BY t.updated_at DESC LIMIT 100`,
        [actor.tenantId, this.allTickets(actor), actor.id],
      ),
      this.db.query('SELECT code, label FROM support_categories ORDER BY sort_order'),
    ]);
    return { tickets, categories };
  }

  private async ticketFor(actor: Actor, id: string) {
    const [ticket] = await this.db.query(
      `SELECT t.*, c.label AS category, l.label AS status_label FROM support_tickets t JOIN support_categories c ON c.code = t.category_code
       LEFT JOIN status_labels l ON l.domain = 'SUPPORT' AND l.code = t.status WHERE t.id = ? AND t.tenant_id = ?`, [id, actor.tenantId],
    );
    if (!ticket || !(this.allTickets(actor) || ticket.opened_by === actor.id)) throw new NotFoundException('Request not found.');
    return ticket;
  }

  async ticket(actor: Actor, id: string) {
    const ticket = await this.ticketFor(actor, id);
    return { ...ticket, messages: await this.db.query('SELECT id, author_kind, author_name, body, created_at FROM support_messages WHERE ticket_id = ? ORDER BY created_at', [id]) };
  }

  async openTicket(actor: Actor, input: z.infer<typeof TicketBody>) {
    if (!(await this.db.query('SELECT code FROM support_categories WHERE code = ?', [input.categoryCode])).length) throw new UnprocessableEntityException('Unknown category.');
    const id = crypto.randomUUID();
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO support_tickets (id, tenant_id, subject, category_code, opened_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.subject, input.categoryCode, actor.id, now, now],
      );
      await tx.run('INSERT INTO support_messages (id, ticket_id, author_kind, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)', [crypto.randomUUID(), id, 'USER', actor.name, input.body, now]);
      await audit(tx, actor, 'support.opened', 'support_ticket', id, { subject: input.subject });
    });
    return { id };
  }

  async reply(actor: Actor, id: string, body: string) {
    const ticket = await this.ticketFor(actor, id);
    if (ticket.status === 'CLOSED') throw new ConflictException('This request is closed. Raise a new one.');
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO support_messages (id, ticket_id, author_kind, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)', [crypto.randomUUID(), id, 'USER', actor.name, body, now]);
      await tx.run(`UPDATE support_tickets SET status = 'OPEN', updated_at = ? WHERE id = ?`, [now, id]);
    });
    return { ok: true };
  }

  async close(actor: Actor, id: string) {
    await this.ticketFor(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE support_tickets SET status = 'CLOSED', updated_at = ? WHERE id = ?`, [timestamp(), id]);
      await audit(tx, actor, 'support.closed', 'support_ticket', id);
    });
    return { ok: true };
  }
}

/** The operator's side of the same links. Nothing here selects journal, document or balance content. */
@Injectable()
export class OperatorLinkService {
  constructor(@Inject(DB) private db: Db, @Inject(SecurityService) private security: SecurityService) {}

  private async tenantOr404(id: string) {
    const [tenant] = await this.db.query('SELECT id, name FROM tenants WHERE id = ?', [id]);
    if (!tenant) throw new NotFoundException('Tenant not found.');
    return tenant;
  }

  async workspace(id: string) {
    await this.tenantOr404(id);
    const [users, modules, tickets, activity] = await Promise.all([
      this.db.query(
        `SELECT u.id, u.name, u.email, u.is_active, u.created_at, m.confirmed_at IS NOT NULL AS mfa_enabled,
           (SELECT GROUP_CONCAT(r.role_code ORDER BY r.role_code SEPARATOR ', ') FROM user_roles r WHERE r.user_id = u.id) AS roles,
           (SELECT MAX(s.last_seen_at) FROM user_sessions s WHERE s.user_id = u.id) AS last_seen_at
         FROM users u LEFT JOIN user_mfa m ON m.user_id = u.id WHERE u.tenant_id = ? ORDER BY u.name LIMIT 500`, [id],
      ),
      this.db.query(
        `SELECT m.code, m.parent_code, m.label, m.always_included OR COALESCE(g.always_included, 0) AS always_included, pm.module_code IS NOT NULL AS in_plan,
           o.is_enabled AS override_enabled, o.reason AS override_reason
         FROM modules m JOIN tenant_subscriptions s ON s.tenant_id = ? LEFT JOIN modules g ON g.code = m.parent_code
         LEFT JOIN plan_modules pm ON pm.plan_code = s.plan_code AND pm.module_code = m.code
         LEFT JOIN tenant_module_overrides o ON o.tenant_id = s.tenant_id AND o.module_code = m.code
         ORDER BY COALESCE(g.sort_order, m.sort_order), m.parent_code IS NOT NULL, m.sort_order`, [id],
      ),
      this.db.query(`SELECT t.id, t.subject, t.status, t.updated_at FROM support_tickets t WHERE t.tenant_id = ? ORDER BY t.updated_at DESC LIMIT 20`, [id]),
      this.db.query(`SELECT action, subject_type, operator_name, created_at FROM platform_audit_log WHERE subject_type = 'tenant' AND subject_id = ? ORDER BY seq DESC LIMIT 20`, [id]),
    ]);
    const access = await moduleAccess(this.db, id);
    return {
      users: users.map((u) => ({ ...u, is_active: Boolean(u.is_active), mfa_enabled: Boolean(u.mfa_enabled) })),
      modules: modules.map((m) => ({
        code: m.code, parent_code: m.parent_code, label: m.label, always_included: Boolean(m.always_included), in_plan: Boolean(m.always_included || m.in_plan),
        override: m.override_enabled === null ? null : Boolean(m.override_enabled), override_reason: m.override_reason, enabled: access.get(m.code)?.open ?? true,
      })),
      tickets, activity,
    };
  }

  async setOverride(operator: Operator, id: string, moduleCode: string, input: z.infer<typeof OverrideBody>) {
    await this.tenantOr404(id);
    const [module] = await this.db.query(
      'SELECT m.code, m.always_included OR COALESCE(g.always_included, 0) AS always_included FROM modules m LEFT JOIN modules g ON g.code = m.parent_code WHERE m.code = ?', [moduleCode],
    );
    if (!module) throw new NotFoundException('Module not found.');
    if (module.always_included) throw new UnprocessableEntityException('Every organisation has this module.');
    await this.db.tx(async (tx) => {
      if (input.enabled === null) await tx.run('DELETE FROM tenant_module_overrides WHERE tenant_id = ? AND module_code = ?', [id, moduleCode]);
      else {
        await tx.run(
          `INSERT INTO tenant_module_overrides (tenant_id, module_code, is_enabled, reason, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled), reason = VALUES(reason), changed_by = VALUES(changed_by), changed_at = VALUES(changed_at)`,
          [id, moduleCode, input.enabled, input.reason, operator.id, timestamp()],
        );
      }
      await operatorAudit(tx, operator, 'tenant.module_override', 'tenant', id, { moduleCode, ...input });
      await audit(tx, { id: operator.id, tenantId: id, name: `Platform operator ${operator.name}` }, 'tenant.module_override', 'module', moduleCode, input);
    });
    return { ok: true };
  }

  async inviteAdministrator(operator: Operator, id: string, input: z.infer<typeof InviteBody>) {
    await this.tenantOr404(id);
    const email = input.email.toLowerCase();
    if ((await this.db.query('SELECT id FROM users WHERE email = ?', [email])).length) throw new ConflictException('An account with this email already exists.');
    return this.db.tx(async (tx) => {
      const invitation = await this.security.createInvitation(tx, id, operator.id, { email, name: input.name, roles: ['ADMIN'], allEntities: true, entityIds: [] }, async () => undefined);
      await operatorAudit(tx, operator, 'tenant.administrator_invited', 'tenant', id, { email });
      return { invitation };
    });
  }

  async monitoring() {
    const started = Date.now();
    let engine: { ok: boolean; detail: string };
    try {
      const res = await fetch(`${config.calcUrl}/health`, { signal: AbortSignal.timeout(3000) });
      engine = { ok: res.ok, detail: res.ok ? `Responded in ${Date.now() - started} ms` : `Responded with ${res.status}` };
    } catch (error) {
      engine = { ok: false, detail: `Not reachable: ${(error as Error).message}` };
    }
    const now = timestamp();
    const [[version], migrations, [sessions], [lockouts], [events], [operators], tables] = await Promise.all([
      this.db.query('SELECT VERSION() AS version'),
      this.db.query('SELECT name, applied_at FROM schema_migrations ORDER BY name DESC'),
      this.db.query('SELECT COUNT(*) AS n FROM user_sessions WHERE revoked_at IS NULL AND expires_at > ?', [now]),
      this.db.query('SELECT COUNT(*) AS n FROM login_failures WHERE locked_until > ?', [now]),
      this.db.query('SELECT COUNT(*) AS n FROM payment_events'),
      this.db.query('SELECT COUNT(*) AS n FROM operator_sessions WHERE revoked_at IS NULL AND expires_at > ?', [now]),
      this.db.query('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()'),
    ]);
    return {
      api: { ok: true, uptime_seconds: Math.floor(process.uptime()), node: process.version, memory_mb: Math.round(process.memoryUsage().rss / 1_048_576) },
      engine, database: { ok: true, version: version.version, tables: Number(tables[0]?.n ?? 0), migrations_applied: migrations.length, latest_migration: migrations[0]?.name ?? null },
      activity: { active_sessions: Number(sessions.n), locked_sign_ins: Number(lockouts.n), payment_events: Number(events.n), operator_sessions: Number(operators.n) },
    };
  }

  async securityView() {
    const [adoption, operators] = await Promise.all([
      this.db.query(
        `SELECT t.id, t.name, COUNT(u.id) AS users, SUM(m.confirmed_at IS NOT NULL) AS mfa_users, o.mfa_required, s.status
         FROM tenants t LEFT JOIN users u ON u.tenant_id = t.id AND u.is_active = 1 LEFT JOIN user_mfa m ON m.user_id = u.id
         LEFT JOIN organisation_settings o ON o.tenant_id = t.id LEFT JOIN tenant_status s ON s.tenant_id = t.id
         GROUP BY t.id, t.name, o.mfa_required, s.status ORDER BY t.name LIMIT 500`,
      ),
      this.operators(),
    ]);
    return { adoption: adoption.map((a) => ({ ...a, users: Number(a.users), mfa_users: Number(a.mfa_users ?? 0), mfa_required: Boolean(a.mfa_required) })), operators };
  }

  async operators() {
    const rows = await this.db.query(
      `SELECT o.id, o.name, o.email, o.is_active, o.created_at, o.role_code, r.label AS role FROM platform_operators o
       JOIN operator_roles r ON r.code = o.role_code ORDER BY o.name`,
    );
    return rows.map((o) => ({ ...o, is_active: Boolean(o.is_active) }));
  }

  /** The roles, and what each may view or change, so the console can explain a role before it is given. */
  async operatorRoles() {
    const [roles, grants] = await Promise.all([
      this.db.query('SELECT code, label, description FROM operator_roles ORDER BY sort_order'),
      this.db.query(
        `SELECT g.role_code, a.label, g.can_manage FROM operator_role_areas g JOIN operator_areas a ON a.code = g.area_code ORDER BY a.sort_order`,
      ),
    ]);
    return roles.map((r) => ({
      ...r,
      manages: grants.filter((g) => g.role_code === r.code && g.can_manage).map((g) => g.label as string),
      views: grants.filter((g) => g.role_code === r.code && !g.can_manage).map((g) => g.label as string),
    }));
  }

  async setOperatorRole(operator: Operator, id: string, roleCode: string) {
    if (id === operator.id) throw new ForbiddenException('You cannot change your own role.');
    if (!(await this.db.query('SELECT code FROM operator_roles WHERE code = ?', [roleCode])).length) throw new UnprocessableEntityException('Choose one of the Super Admin roles.');
    await this.db.tx(async (tx) => {
      const [before] = await tx.query('SELECT role_code FROM platform_operators WHERE id = ? FOR UPDATE', [id]);
      if (!before) throw new NotFoundException('Operator not found.');
      await tx.run('UPDATE platform_operators SET role_code = ? WHERE id = ?', [roleCode, id]);
      await operatorAudit(tx, operator, 'operator.role_changed', 'operator', id, { from: before.role_code, to: roleCode });
    });
    return { ok: true };
  }

  async addOperator(operator: Operator, input: z.infer<typeof OperatorBody>) {
    if ((await this.db.query('SELECT id FROM platform_operators WHERE email = ?', [input.email.toLowerCase()])).length) throw new ConflictException('This operator already exists.');
    let created: Awaited<ReturnType<typeof createOperator>>;
    try {
      created = await createOperator(this.db, input);
    } catch (error) {
      throw new UnprocessableEntityException((error as Error).message);
    }
    await operatorAudit(this.db, operator, 'operator.added', 'operator', created.id, { email: input.email, role: input.roleCode });
    return { id: created.id, secret: created.secret, uri: created.uri };
  }

  async setOperatorActive(operator: Operator, id: string, active: boolean) {
    if (id === operator.id) throw new ForbiddenException('You cannot switch off your own access.');
    await this.db.tx(async (tx) => {
      if (!(await tx.run('UPDATE platform_operators SET is_active = ? WHERE id = ?', [active, id]))) throw new NotFoundException('Operator not found.');
      if (!active) await tx.run('UPDATE operator_sessions SET revoked_at = ? WHERE operator_id = ? AND revoked_at IS NULL', [timestamp(), id]);
      await operatorAudit(tx, operator, active ? 'operator.reactivated' : 'operator.deactivated', 'operator', id);
    });
    return { ok: true };
  }

  async announcements() {
    const [rows, severities] = await Promise.all([
      this.db.query(
        `SELECT a.*, s.label AS severity, p.name AS plan_name, (SELECT COUNT(*) FROM user_announcement_dismissals d WHERE d.announcement_id = a.id) AS dismissed
         FROM platform_announcements a JOIN announcement_severities s ON s.code = a.severity_code LEFT JOIN plans p ON p.code = a.plan_code ORDER BY a.created_at DESC LIMIT 100`,
      ),
      this.db.query('SELECT code, label FROM announcement_severities ORDER BY sort_order'),
    ]);
    return { announcements: rows.map((a) => ({ ...a, is_active: Boolean(a.is_active), dismissed: Number(a.dismissed) })), severities };
  }

  async createAnnouncement(operator: Operator, input: z.infer<typeof AnnouncementBody>) {
    const id = crypto.randomUUID();
    if (input.endsOn && input.endsOn < input.startsOn) throw new UnprocessableEntityException('The end date is before the start date.');
    try {
      await this.db.tx(async (tx) => {
        await tx.run(
          `INSERT INTO platform_announcements (id, title, body, severity_code, plan_code, starts_on, ends_on, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, input.title, input.body, input.severityCode, input.planCode, input.startsOn, input.endsOn, operator.id, timestamp()],
        );
        await operatorAudit(tx, operator, 'announcement.created', 'announcement', id, { title: input.title, planCode: input.planCode });
      });
    } catch (error: any) {
      if (error?.code === 'ER_NO_REFERENCED_ROW_2') throw new UnprocessableEntityException('Unknown severity or plan.');
      throw error;
    }
    return { id };
  }

  async updateAnnouncement(operator: Operator, id: string, isActive: boolean) {
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE platform_announcements SET is_active = ? WHERE id = ?', [isActive, id]);
      await operatorAudit(tx, operator, isActive ? 'announcement.published' : 'announcement.withdrawn', 'announcement', id);
    });
    return { ok: true };
  }

  tickets() {
    return this.db.query(
      `SELECT t.id, t.subject, t.status, t.created_at, t.updated_at, c.label AS category, l.label AS status_label, n.name AS tenant_name, u.name AS opened_by_name
       FROM support_tickets t JOIN support_categories c ON c.code = t.category_code JOIN tenants n ON n.id = t.tenant_id JOIN users u ON u.id = t.opened_by
       LEFT JOIN status_labels l ON l.domain = 'SUPPORT' AND l.code = t.status ORDER BY t.status = 'OPEN' DESC, t.updated_at DESC LIMIT 200`,
    );
  }

  async ticket(id: string): Promise<any> {
    const [ticket] = await this.db.query(
      `SELECT t.*, n.name AS tenant_name, c.label AS category FROM support_tickets t JOIN tenants n ON n.id = t.tenant_id JOIN support_categories c ON c.code = t.category_code WHERE t.id = ?`, [id],
    );
    if (!ticket) throw new NotFoundException('Request not found.');
    return { ...ticket, messages: await this.db.query('SELECT id, author_kind, author_name, body, created_at FROM support_messages WHERE ticket_id = ? ORDER BY created_at', [id]) };
  }

  async replyToTicket(operator: Operator, id: string, body: string, close: boolean) {
    const ticket = await this.ticket(id);
    if (ticket.status === 'CLOSED') throw new ConflictException('This request is closed.');
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO support_messages (id, ticket_id, author_kind, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)', [crypto.randomUUID(), id, 'OPERATOR', operator.name, body, now]);
      await tx.run('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?', [close ? 'CLOSED' : 'ANSWERED', now, id]);
      await operatorAudit(tx, operator, 'support.replied', 'support_ticket', id, { tenantId: ticket.tenant_id, closed: close });
    });
    return { ok: true };
  }
}

@Controller('org')
export class WorkspaceLinkController {
  constructor(@Inject(WorkspaceLinkService) private link: WorkspaceLinkService) {}

  @Get('status') status(@CurrentActor() a: Actor) { return this.link.status(a); }
  @Post('announcements/:id/dismiss') @HttpCode(200) dismiss(@CurrentActor() a: Actor, @Param('id') id: string) { return this.link.dismiss(a, id); }
  @Get('support') tickets(@CurrentActor() a: Actor) { return this.link.tickets(a); }
  @Post('support') open(@CurrentActor() a: Actor, @Body() b: unknown) { return this.link.openTicket(a, parse(TicketBody, b)); }
  @Get('support/:id') ticket(@CurrentActor() a: Actor, @Param('id') id: string) { return this.link.ticket(a, id); }
  @Post('support/:id/reply') @HttpCode(200) reply(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.link.reply(a, id, parse(ReplyBody, b).body); }
  @Post('support/:id/close') @HttpCode(200) close(@CurrentActor() a: Actor, @Param('id') id: string) { return this.link.close(a, id); }
}

const OperatorReply = ReplyBody.extend({ close: z.boolean().default(false) });

@Public()
@UseGuards(OperatorGuard)
@Controller('platform')
export class OperatorLinkController {
  constructor(@Inject(OperatorLinkService) private link: OperatorLinkService) {}

  @OperatorArea('tenants') @Get('tenants/:id/workspace') workspace(@Param('id') id: string) { return this.link.workspace(id); }
  @OperatorArea('plans') @Put('tenants/:id/modules/:code') override(@Req() r: any, @Param('id') id: string, @Param('code') c: string, @Body() b: unknown) { return this.link.setOverride(r.operator, id, c, parse(OverrideBody, b)); }
  @OperatorArea('tenants') @Post('tenants/:id/administrators') invite(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.link.inviteAdministrator(r.operator, id, parse(InviteBody, b)); }

  @OperatorArea('overview') @Get('monitoring') monitoring() { return this.link.monitoring(); }
  @OperatorArea('security') @Get('security') security() { return this.link.securityView(); }
  @OperatorArea('self') @Get('operator-roles') operatorRoles() { return this.link.operatorRoles(); }
  @OperatorArea('operators') @Post('operators') addOperator(@Req() r: any, @Body() b: unknown) { return this.link.addOperator(r.operator, parse(OperatorBody, b)); }
  @OperatorArea('operators') @Put('operators/:id/role') setRole(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.link.setOperatorRole(r.operator, id, parse(RoleBody, b).roleCode); }
  @OperatorArea('operators') @Post('operators/:id/deactivate') @HttpCode(200) deactivate(@Req() r: any, @Param('id') id: string) { return this.link.setOperatorActive(r.operator, id, false); }
  @OperatorArea('operators') @Post('operators/:id/reactivate') @HttpCode(200) reactivate(@Req() r: any, @Param('id') id: string) { return this.link.setOperatorActive(r.operator, id, true); }

  @OperatorArea('support') @Get('announcements') announcements() { return this.link.announcements(); }
  @OperatorArea('support') @Post('announcements') create(@Req() r: any, @Body() b: unknown) { return this.link.createAnnouncement(r.operator, parse(AnnouncementBody, b)); }
  @OperatorArea('support') @Patch('announcements/:id') update(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.link.updateAnnouncement(r.operator, id, parse(AnnouncementPatch, b).isActive); }

  @OperatorArea('support') @Get('support') tickets() { return this.link.tickets(); }
  @OperatorArea('support') @Get('support/:id') ticket(@Param('id') id: string) { return this.link.ticket(id); }
  @OperatorArea('support') @Post('support/:id/reply') @HttpCode(200) reply(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { const { body, close } = parse(OperatorReply, b); return this.link.replyToTicket(r.operator, id, body, close); }
}
