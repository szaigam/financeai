import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, type OnModuleDestroy, type OnModuleInit, Param, Post, Put, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, holdsAnywhere, holdsIn, RequirePermission, rolesIn } from '../../auth/auth.js';

/** An approval rule's role name, platform or the organisation's own, for queries over approval_rules r. */
const APPROVER_JOINS = 'LEFT JOIN roles o ON o.code = r.role_code LEFT JOIN tenant_roles t ON t.code = r.tenant_role_code AND t.tenant_id = r.tenant_id';
const APPROVER_NAME = 'COALESCE(o.name, t.name)';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { effectiveLimits, limitKinds, usageCounts } from '../platform/billing-rules.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity } from '../../ledger/entities.js';
import { amount, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';

const SCHEDULER_TICK_MS = 60_000;
const RuleBody = z.object({ checkCode: z.string().min(1).max(32), threshold: z.coerce.number().int().min(0).max(3650), severityCode: z.string().min(1).max(16), isActive: z.boolean().default(true) });
const ApprovalBody = z.object({ minAmount: amount, roleCode: z.string().min(1).max(32) });
const ResolveBody = z.object({ note: z.string().trim().min(1).max(255) });
const ActivityQuery = z.object({
  type: z.string().max(48).optional(), actorId: z.string().max(36).optional(), before: z.coerce.number().int().positive().optional(), q: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100), facets: z.enum(['1', '0', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true'),
});
const SearchQuery = z.object({ q: z.string().trim().min(2).max(96) });

type Hit = { entity_id: string; fingerprint: string; title: string; link: string | null };
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** Each check reads real records for one tenant. Its threshold comes from that tenant's rule. */
const CHECKS: Record<string, (db: Queryable, tenantId: string, threshold: number) => Promise<Hit[]>> = {
  OVERDUE_RECEIVABLE: async (db, tenantId, threshold) => (await db.query(
    `SELECT d.id, d.entity_id, d.number, d.due_date, x.name FROM documents d JOIN document_types t ON t.code = d.type_code JOIN parties x ON x.id = d.party_id
     LEFT JOIN (SELECT pa.document_id, SUM(pa.base_amount) AS paid FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id WHERE p.status = 'POSTED' GROUP BY pa.document_id) a ON a.document_id = d.id
     WHERE d.tenant_id = ? AND t.ledger_code = 'AR' AND t.direction = 1 AND d.status = 'POSTED' AND d.due_date < ? AND d.base_total > COALESCE(a.paid, 0) ORDER BY d.due_date LIMIT 200`,
    [tenantId, daysAgo(threshold)],
  )).map((r) => ({ entity_id: r.entity_id, fingerprint: `AR:${r.id}`, title: `Invoice ${r.number} from ${r.name} was due ${r.due_date}`, link: '/ledgers/ar' })),
  STALE_APPROVAL: async (db, tenantId, threshold) => (await db.query(
    `SELECT id, entity_id, narration, journal_date FROM journals WHERE tenant_id = ? AND status = 'PENDING_APPROVAL' AND updated_at < ? LIMIT 200`, [tenantId, `${daysAgo(threshold)} 00:00:00`],
  )).map((r) => ({ entity_id: r.entity_id, fingerprint: `JNL:${r.id}`, title: `Journal waiting for approval: ${String(r.narration).slice(0, 120)}`, link: `/accounts/journals/${r.id}` })),
  UNMATCHED_BANK: async (db, tenantId, threshold) => (await db.query(
    `SELECT b.id, b.entity_id, b.name, COUNT(*) AS n FROM bank_statement_lines s JOIN bank_accounts b ON b.id = s.bank_account_id
     WHERE s.tenant_id = ? AND s.matched_line_id IS NULL AND s.journal_id IS NULL AND s.line_date < ? GROUP BY b.id, b.entity_id, b.name`, [tenantId, daysAgo(threshold)],
  )).map((r) => ({ entity_id: r.entity_id, fingerprint: `BANK:${r.id}`, title: `${r.n} statement lines unmatched on ${r.name}`, link: '/banking' })),
  COMPLIANCE_OVERDUE: async (db, tenantId, threshold) => (await db.query(
    `SELECT id, entity_id, title, next_due_on FROM compliance_obligations WHERE tenant_id = ? AND is_active = 1 AND next_due_on < ? LIMIT 200`, [tenantId, daysAgo(threshold)],
  )).map((r) => ({ entity_id: r.entity_id, fingerprint: `CMP:${r.id}:${r.next_due_on}`, title: `${r.title} was due ${r.next_due_on}`, link: '/compliance' })),
  UNCLOSED_PERIOD: async (db, tenantId, threshold) => (await db.query(
    `SELECT id, entity_id, name FROM accounting_periods WHERE tenant_id = ? AND status = 'OPEN' AND end_date < ? ORDER BY end_date LIMIT 60`, [tenantId, daysAgo(threshold)],
  )).map((r) => ({ entity_id: r.entity_id, fingerprint: `PRD:${r.id}`, title: `Period ${r.name} is still open`, link: '/accounts/close' })),
};

@Injectable()
export class AutomationService implements JournalHooks, OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  /** Work behind each row of scheduled_jobs. Other modules add theirs, so there is one scheduler. */
  private readonly jobs = new Map<string, () => Promise<void>>();

  constructor(@Inject(DB) private db: Db, @Inject(JournalsService) journals: JournalsService) {
    journals.hooks.push(this);
    this.registerJob('RUN_CHECKS', async () => {
      for (const tenant of await this.db.query('SELECT id FROM tenants')) await this.runChecks(tenant.id);
    });
  }

  registerJob(code: string, run: () => Promise<void>) {
    this.jobs.set(code, run);
  }

  /** In-process, so safe on one API instance only. More than one would need a shared lock such as Redis. */
  onModuleInit() {
    if (process.env.SCHEDULER_DISABLED) return;
    this.timer = setInterval(() => { this.tick().catch((e) => console.error('Scheduler', e)); }, SCHEDULER_TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      for (const job of await this.db.query('SELECT * FROM scheduled_jobs WHERE is_active = 1 ORDER BY code')) {
        const run = this.jobs.get(job.code);
        if (!run) continue;
        const last = job.last_run_at ? Date.parse(`${String(job.last_run_at).replace(' ', 'T')}Z`) : 0;
        if (Date.now() - last < Number(job.interval_minutes) * 60_000) continue;
        await this.db.run('UPDATE scheduled_jobs SET last_run_at = ? WHERE code = ?', [timestamp(), job.code]);
        // One failing job must not stop the others.
        await run().catch((e) => console.error(`Scheduled job ${job.code}`, e));
      }
    } finally {
      this.running = false;
    }
  }

  /** New hits open exceptions; ones no longer found clear themselves, so the queue reflects the books as they stand. */
  async runChecks(tenantId: string) {
    const runId = crypto.randomUUID();
    await this.db.run(`INSERT INTO job_runs (id, job_code, tenant_id, started_at, status) VALUES (?, 'RUN_CHECKS', ?, ?, 'RUNNING')`, [runId, tenantId, timestamp()]);
    try {
      const definitions = await this.db.query('SELECT d.code, d.default_threshold, r.threshold, r.severity_code, r.is_active, r.tenant_id FROM check_definitions d LEFT JOIN automation_rules r ON r.check_code = d.code AND r.tenant_id = ?', [tenantId]);
      let found = 0;
      const now = timestamp();
      const seen = new Set<string>();
      const active = definitions.filter((d) => d.tenant_id && d.is_active && CHECKS[d.code]);
      for (const definition of active) {
        const hits = await CHECKS[definition.code](this.db, tenantId, Number(definition.threshold));
        for (const hit of hits) {
          found += 1;
          seen.add(hit.fingerprint);
          await this.db.run(
            `INSERT INTO automation_exceptions (id, tenant_id, entity_id, check_code, fingerprint, title, link, severity_code, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE title = VALUES(title), severity_code = VALUES(severity_code), last_seen_at = VALUES(last_seen_at),
               status = IF(status = 'CLEARED', 'OPEN', status), resolved_at = IF(status = 'OPEN', NULL, resolved_at)`,
            [crypto.randomUUID(), tenantId, hit.entity_id, definition.code, hit.fingerprint, hit.title.slice(0, 255), hit.link, definition.severity_code, now, now],
          );
        }
      }
      const open = await this.db.query(`SELECT id, fingerprint, check_code FROM automation_exceptions WHERE tenant_id = ? AND status = 'OPEN'`, [tenantId]);
      for (const row of open.filter((e) => !seen.has(e.fingerprint) && active.some((d) => d.code === e.check_code))) {
        await this.db.run(`UPDATE automation_exceptions SET status = 'CLEARED', resolved_at = ?, resolution_note = 'Cleared automatically: the condition no longer applies.' WHERE id = ?`, [now, row.id]);
      }
      await this.db.run(`UPDATE job_runs SET finished_at = ?, status = 'DONE', summary = ? WHERE id = ?`, [timestamp(), `${active.length} checks found ${found} items`, runId]);
      return { checks: active.length, found };
    } catch (error) {
      await this.db.run(`UPDATE job_runs SET finished_at = ?, status = 'FAILED', summary = ? WHERE id = ?`, [timestamp(), (error as Error).message.slice(0, 255), runId]);
      throw error;
    }
  }

  /**
   * Adds to maker-checker and never replaces it: the preparer is still refused first, inside approve.
   *
   * Rules form a delegation of authority. The tier that applies is the highest threshold the journal reaches; its roles
   * may approve, and so may the roles of any higher tier, whose authority covers smaller amounts too. Roles of lower
   * tiers may not. The approver must hold one of those roles in the journal's company, from an organisation role or a
   * company role there.
   */
  async beforeApprove(actor: Actor, journal: any) {
    const rules = await this.db.query(
      `SELECT r.approver_code, r.min_amount, ${APPROVER_NAME} AS name FROM approval_rules r ${APPROVER_JOINS}
       WHERE r.tenant_id = ? AND r.is_active = 1 AND r.min_amount >= (
         SELECT MAX(x.min_amount) FROM approval_rules x WHERE x.tenant_id = r.tenant_id AND x.is_active = 1
           AND x.min_amount <= (SELECT COALESCE(SUM(l.base_debit), 0) FROM journal_lines l WHERE l.journal_id = ?))
       ORDER BY r.min_amount, name`,
      [actor.tenantId, journal.id],
    );
    if (!rules.length) return;
    const held = rolesIn(actor, journal.entity_id);
    if (rules.some((r) => held.includes(r.approver_code))) return;
    const tier = rules.filter((r) => r.min_amount === rules[0].min_amount);
    throw new ForbiddenException(`A journal of this size needs approval from ${tier.map((r) => `a ${r.name}`).join(' or ')}, or a role with a higher approval limit.`);
  }

  async overview(actor: Actor) {
    const [checks, severities, rules, exceptions, approvals, roles, runs, jobs] = await Promise.all([
      this.db.query('SELECT code, label, description, threshold_label, default_threshold FROM check_definitions ORDER BY sort_order'),
      this.db.query('SELECT code, label, tone FROM finding_severities ORDER BY sort_order'),
      this.db.query('SELECT check_code, threshold, severity_code, is_active FROM automation_rules WHERE tenant_id = ?', [actor.tenantId]),
      this.db.query(
        `SELECT e.id, e.entity_id, e.title, e.link, e.status, e.first_seen_at, e.last_seen_at, e.resolution_note, e.resolved_by_name, s.label AS severity, s.tone, c.label AS check_label
         FROM automation_exceptions e JOIN finding_severities s ON s.code = e.severity_code JOIN check_definitions c ON c.code = e.check_code
         WHERE e.tenant_id = ? ORDER BY e.status = 'OPEN' DESC, s.sort_order DESC, e.last_seen_at DESC LIMIT 300`, [actor.tenantId],
      ),
      this.db.query(
        `SELECT r.id, r.min_amount, r.approver_code AS role_code, ${APPROVER_NAME} AS role_name FROM approval_rules r ${APPROVER_JOINS}
         WHERE r.tenant_id = ? AND r.is_active = 1 ORDER BY r.min_amount`, [actor.tenantId],
      ),
      this.db.query('SELECT code, name FROM roles UNION ALL SELECT code, name FROM tenant_roles WHERE tenant_id = ? ORDER BY name', [actor.tenantId]),
      this.db.query('SELECT id, job_code, started_at, finished_at, status, summary FROM job_runs WHERE tenant_id = ? ORDER BY started_at DESC LIMIT 50', [actor.tenantId]),
      this.db.query('SELECT code, label, interval_minutes, is_active, last_run_at FROM scheduled_jobs ORDER BY code'),
    ]);
    return {
      checks, severities, rules: rules.map((r) => ({ ...r, is_active: Boolean(r.is_active) })), exceptions: exceptions.filter((e) => canAccessEntity(actor, e.entity_id)),
      approvals, roles, runs, jobs: jobs.map((j) => ({ ...j, is_active: Boolean(j.is_active) })),
    };
  }

  async setRule(actor: Actor, input: z.infer<typeof RuleBody>) {
    if (!CHECKS[input.checkCode] || !(await this.db.query('SELECT code FROM check_definitions WHERE code = ?', [input.checkCode])).length) throw new UnprocessableEntityException('Unknown check.');
    if (!(await this.db.query('SELECT code FROM finding_severities WHERE code = ?', [input.severityCode])).length) throw new UnprocessableEntityException('Unknown severity.');
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO automation_rules (id, tenant_id, check_code, threshold, severity_code, is_active, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE threshold = VALUES(threshold), severity_code = VALUES(severity_code), is_active = VALUES(is_active)`,
        [crypto.randomUUID(), actor.tenantId, input.checkCode, input.threshold, input.severityCode, input.isActive, actor.id, timestamp()],
      );
      await audit(tx, actor, 'automation.rule_set', 'automation_rule', actor.tenantId, input);
    });
    return { ok: true };
  }

  async addApproval(actor: Actor, input: z.infer<typeof ApprovalBody>) {
    const [platform] = await this.db.query('SELECT code FROM roles WHERE code = ?', [input.roleCode]);
    const [own] = platform ? [] : await this.db.query('SELECT code FROM tenant_roles WHERE code = ? AND tenant_id = ?', [input.roleCode, actor.tenantId]);
    if (!platform && !own) throw new UnprocessableEntityException('Unknown role.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO approval_rules (id, tenant_id, min_amount, role_code, tenant_role_code, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.minAmount, platform ? input.roleCode : null, own ? input.roleCode : null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'automation.approval_rule_added', 'approval_rule', id, input);
    });
    return { id };
  }

  async removeApproval(actor: Actor, id: string) {
    if (!(await this.db.tx(async (tx) => {
      const changed = await tx.run('UPDATE approval_rules SET is_active = 0 WHERE id = ? AND tenant_id = ? AND is_active = 1', [id, actor.tenantId]);
      if (changed) await audit(tx, actor, 'automation.approval_rule_removed', 'approval_rule', id);
      return changed;
    }))) throw new NotFoundException('Rule not found.');
    return { ok: true };
  }

  async dismiss(actor: Actor, id: string, note: string) {
    const [row] = await this.db.query('SELECT * FROM automation_exceptions WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Exception not found.');
    if (row.status !== 'OPEN') throw new ConflictException('This exception is already closed.');
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE automation_exceptions SET status = 'DISMISSED', resolved_at = ?, resolved_by_name = ?, resolution_note = ? WHERE id = ?`, [timestamp(), actor.name, note, id]);
      await audit(tx, actor, 'automation.exception_dismissed', 'automation_exception', id, { note });
    });
    return { ok: true };
  }

  // ---- Notifications, activity and search ----

  async notifications(actor: Actor) {
    const can = (p: string) => holdsAnywhere(actor, p);
    const [pending, exceptions, tickets, reads, tasks, syncs] = await Promise.all([
      can('journal.approve') ? this.db.query(
        `SELECT j.id, j.entity_id, j.narration, j.updated_at FROM journals j WHERE j.tenant_id = ? AND j.status = 'PENDING_APPROVAL' AND j.created_by <> ? AND COALESCE(j.submitted_by, '') <> ? ORDER BY j.updated_at DESC LIMIT 50`,
        [actor.tenantId, actor.id, actor.id],
      ) : [],
      can('automation.read') ? this.db.query(`SELECT id, entity_id, title, link, last_seen_at FROM automation_exceptions WHERE tenant_id = ? AND status = 'OPEN' ORDER BY last_seen_at DESC LIMIT 50`, [actor.tenantId]) : [],
      this.db.query(`SELECT id, subject, updated_at FROM support_tickets WHERE tenant_id = ? AND opened_by = ? AND status = 'ANSWERED' ORDER BY updated_at DESC LIMIT 20`, [actor.tenantId, actor.id]),
      this.db.query('SELECT item_key FROM notification_reads WHERE user_id = ?', [actor.id]),
      this.db.query(
        `SELECT t.id, t.title, t.due_date, t.updated_at, t.created_by, u.name AS by_name FROM tasks t JOIN task_statuses s ON s.code = t.status_code JOIN users u ON u.id = t.created_by
         WHERE t.tenant_id = ? AND t.assignee_id = ? AND s.is_closed = 0 ORDER BY t.updated_at DESC LIMIT 50`, [actor.tenantId, actor.id],
      ),
      can('integrations.read') ? this.db.query(
        `SELECT r.id, r.connection_id, r.dataset_code, r.error, r.started_at, c.name, c.entity_id, t.slug FROM sync_runs r JOIN connections c ON c.id = r.connection_id JOIN connector_types t ON t.code = c.connector_code
         WHERE r.tenant_id = ? AND r.status = 'FAILED' AND r.trigger_code <> 'TEST' AND r.next_retry_at IS NULL AND r.started_at > NOW() - INTERVAL 14 DAY
           AND NOT EXISTS (SELECT 1 FROM sync_runs x WHERE x.connection_id = r.connection_id AND x.dataset_code <=> r.dataset_code AND x.status IN ('SUCCEEDED','PARTIAL') AND x.started_at > r.started_at)
         ORDER BY r.started_at DESC LIMIT 20`, [actor.tenantId],
      ) : [],
    ]);
    // A journal under an approval workflow notifies only the people whose step it is, whatever their role, and says when
    // the step is past its response time; other pending journals notify everyone who may approve them, as before.
    const steps = await this.db.query(
      `SELECT i.id, i.subject_id, i.entity_id, i.current_step, i.step_started_at, s.name AS step_name, s.approver_code, s.sla_hours, j.narration,
         j.created_by, j.submitted_by,
         EXISTS (SELECT 1 FROM workflow_actions a WHERE a.instance_id = i.id AND a.actor_id = ?) AS acted
       FROM workflow_instances i JOIN workflow_instance_steps s ON s.instance_id = i.id AND s.step_no = i.current_step JOIN journals j ON j.id = i.subject_id
       WHERE i.tenant_id = ? AND i.status = 'RUNNING' AND j.status = 'PENDING_APPROVAL'`, [actor.id, actor.tenantId],
    );
    const governed = new Set(steps.map((s) => s.subject_id));
    const myTurn = steps.filter((s) => !Number(s.acted) && s.created_by !== actor.id && s.submitted_by !== actor.id
      && canAccessEntity(actor, s.entity_id) && rolesIn(actor, s.entity_id).includes(s.approver_code));
    const read = new Set(reads.map((r) => r.item_key));
    // Limits close to or at their allowance, for the people who manage the subscription. The key changes each month and state.
    const limits = actor.permissions.includes('billing.manage') ? await this.usageWarnings(actor.tenantId) : [];
    const items = [
      ...limits,
      // Each item only where the user holds its permission, which a company role may give in some companies only.
      ...myTurn.map((s) => {
        const late = s.sla_hours && Date.parse(`${String(s.step_started_at).replace(' ', 'T')}Z`) + Number(s.sla_hours) * 3_600_000 < Date.now();
        return {
          key: `workflow:${s.id}:${s.current_step}${late ? ':late' : ''}`, category: 'APPROVAL', topic: `${late ? 'Approval overdue' : 'Approval needed'}: step ${s.current_step}, ${s.step_name}`,
          title: String(s.narration).slice(0, 160), link: `/accounts/journals/${s.subject_id}`, at: s.step_started_at,
        };
      }),
      ...pending.filter((j) => !governed.has(j.id) && holdsIn(actor, 'journal.approve', j.entity_id)).map((j) => ({ key: `journal:${j.id}:${j.updated_at}`, category: 'APPROVAL', topic: 'Approval needed', title: String(j.narration).slice(0, 160), link: `/accounts/journals/${j.id}`, at: j.updated_at })),
      ...exceptions.filter((e) => holdsIn(actor, 'automation.read', e.entity_id)).map((e) => ({ key: `exception:${e.id}`, category: 'AUTOMATION', topic: 'Exception', title: e.title, link: e.link ?? '/automation', at: e.last_seen_at })),
      ...tickets.map((t) => ({ key: `support:${t.id}:${t.updated_at}`, category: 'SYSTEM', topic: 'Support replied', title: t.subject, link: '/support', at: t.updated_at })),
      ...tasks.filter((t) => t.created_by !== actor.id).map((t) => ({
        key: `task:${t.id}:${t.updated_at}`, category: 'TASK', topic: t.due_date && String(t.due_date).slice(0, 10) < new Date().toISOString().slice(0, 10) ? 'Task overdue' : `Task from ${t.by_name}`,
        title: t.title, link: `/tasks?task=${t.id}`, at: t.updated_at,
      })),
      ...syncs.filter((r) => (r.entity_id ? holdsIn(actor, 'integrations.read', r.entity_id) : actor.permissions.includes('integrations.read'))).map((r) => ({
        key: `sync:${r.id}`, category: 'INTEGRATION', topic: `${r.name} sync failed`, title: `${r.dataset_code ?? ''} ${String(r.error ?? '').slice(0, 140)}`.trim(), link: `/integrations/${r.slug}?connection=${r.connection_id}`, at: r.started_at,
      })),
    ].map((i) => ({ ...i, key: i.key.slice(0, 96), read: read.has(i.key.slice(0, 96)) })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return { items, unread: items.filter((i) => !i.read).length };
  }

  private async usageWarnings(tenantId: string) {
    const [limits, counts, kinds, warnPercent] = await Promise.all([
      effectiveLimits(this.db, tenantId), usageCounts(this.db, tenantId), limitKinds(this.db), getSetting(this.db, 'plan_warn_percent'),
    ]);
    const month = new Date().toISOString().slice(0, 7);
    return kinds.flatMap((k: any) => {
      const limit = (limits as any)[k.code]?.effective;
      const used = (counts as any)[k.code] ?? 0;
      if (limit === null || limit === undefined || used * 100 < limit * warnPercent) return [];
      const at = used >= limit;
      return [{
        key: `usage:${k.code}:${month}:${at ? 'at' : 'near'}`, category: 'BILLING', topic: at ? 'Usage limit reached' : 'Usage limit approaching',
        title: `${k.label}: ${used.toLocaleString('en')} of ${limit.toLocaleString('en')}${at ? '. New ones are refused until the limit rises.' : ''}`, link: '/administration/billing', at: new Date().toISOString().slice(0, 19).replace('T', ' '),
      }];
    });
  }

  async markRead(actor: Actor, keys: string[]) {
    for (const key of keys) await this.db.run('INSERT IGNORE INTO notification_reads (user_id, item_key, read_at) VALUES (?, ?, ?)', [actor.id, key.slice(0, 96), timestamp()]);
    return { ok: true };
  }

  /**
   * Someone with the audit permission sees the organisation's trail; anyone else sees their own actions.
   * Optional filters narrow the list; with none it is the latest 100, as before. Paged by passing the last seq seen.
   */
  async activity(actor: Actor, q: z.infer<typeof ActivityQuery> = { limit: 100, facets: false }) {
    const all = actor.permissions.includes('audit.read');
    const where = ['tenant_id = ?'];
    const args: unknown[] = [actor.tenantId];
    if (!all) { where.push('actor_id = ?'); args.push(actor.id); }
    if (q.type) { where.push('subject_type = ?'); args.push(q.type); }
    if (q.actorId && all) { where.push('actor_id = ?'); args.push(q.actorId); }
    if (q.before) { where.push('seq < ?'); args.push(q.before); }
    if (q.q) { where.push('(action LIKE ? OR detail LIKE ?)'); const like = `%${q.q.replace(/[%_\\]/g, '\\$&')}%`; args.push(like, like); }
    const [rows, types, people] = await Promise.all([
      this.db.query(`SELECT seq, id, actor_id, actor_name, action, subject_type, subject_id, detail, created_at FROM audit_log WHERE ${where.join(' AND ')} ORDER BY seq DESC LIMIT ?`, [...args, q.limit]),
      q.facets ? this.db.query(`SELECT DISTINCT subject_type FROM audit_log WHERE tenant_id = ? ${all ? '' : 'AND actor_id = ?'} ORDER BY subject_type`, [actor.tenantId, ...(all ? [] : [actor.id])]) : [],
      // One entry per person: an action recorded under a different name (a job acting for them) is still theirs.
      q.facets && all ? this.db.query(
        `SELECT a.actor_id, COALESCE(MAX(u.name), MAX(a.actor_name)) AS actor_name FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.tenant_id = ? GROUP BY a.actor_id ORDER BY actor_name`, [actor.tenantId],
      ) : [],
    ]);
    if (!q.facets) return rows;
    return { rows, types: types.map((t) => t.subject_type), people, scope: all ? 'organisation' : 'mine' };
  }

  async search(actor: Actor, q: string) {
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
    if (!holdsAnywhere(actor, 'ledger.read')) return { results: [] };
    const [journals, parties, documents, accounts] = await Promise.all([
      this.db.query(`SELECT id, entity_id, number, narration, journal_date FROM journals WHERE tenant_id = ? AND (narration LIKE ? OR number LIKE ? OR reference LIKE ?) ORDER BY journal_date DESC LIMIT 15`, [actor.tenantId, like, like, like]),
      this.db.query(`SELECT id, code, name, ledger_code FROM parties WHERE tenant_id = ? AND (name LIKE ? OR code LIKE ?) ORDER BY name LIMIT 15`, [actor.tenantId, like, like]),
      this.db.query(
        `SELECT d.id, d.entity_id, d.number, t.ledger_code, x.name FROM documents d JOIN document_types t ON t.code = d.type_code JOIN parties x ON x.id = d.party_id
         WHERE d.tenant_id = ? AND (d.number LIKE ? OR d.narration LIKE ?) ORDER BY d.document_date DESC LIMIT 15`, [actor.tenantId, like, like],
      ),
      this.db.query(`SELECT id, code, name FROM accounts WHERE tenant_id = ? AND (name LIKE ? OR code LIKE ?) ORDER BY code LIMIT 15`, [actor.tenantId, like, like]),
    ]);
    const ledger = (code: string) => `/ledgers/${String(code).toLowerCase()}`;
    return {
      results: [
        ...journals.filter((j) => holdsIn(actor, 'ledger.read', j.entity_id)).map((j) => ({ kind: 'Journal', title: j.number ?? 'Draft journal', detail: j.narration, link: `/accounts/journals/${j.id}` })),
        ...documents.filter((d) => holdsIn(actor, 'ledger.read', d.entity_id)).map((d) => ({ kind: 'Document', title: d.number ?? 'Draft document', detail: d.name, link: ledger(d.ledger_code) })),
        ...parties.map((p) => ({ kind: 'Party', title: p.name, detail: p.code, link: ledger(p.ledger_code) })),
        ...accounts.map((a) => ({ kind: 'Account', title: `${a.code} ${a.name}`, detail: '', link: `/accounts/ledger?account=${a.id}` })),
      ],
    };
  }
}

const ReadBody = z.object({ keys: z.array(z.string().max(160)).min(1).max(200) });

@Controller('automation')
export class AutomationController {
  constructor(@Inject(AutomationService) private a: AutomationService) {}

  @Get() @RequirePermission('automation.read') overview(@CurrentActor() u: Actor) { return this.a.overview(u); }
  @Put('rules') @RequirePermission('automation.manage') rule(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.setRule(u, parse(RuleBody, b)); }
  @Post('run') @HttpCode(200) @RequirePermission('automation.manage') run(@CurrentActor() u: Actor) { return this.a.runChecks(u.tenantId); }
  @Post('approval-rules') @RequirePermission('automation.manage') addApproval(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.addApproval(u, parse(ApprovalBody, b)); }
  @Delete('approval-rules/:id') @RequirePermission('automation.manage') removeApproval(@CurrentActor() u: Actor, @Param('id') id: string) { return this.a.removeApproval(u, id); }
  @Post('exceptions/:id/dismiss') @HttpCode(200) @RequirePermission('automation.manage') dismiss(@CurrentActor() u: Actor, @Param('id') id: string, @Body() b: unknown) { return this.a.dismiss(u, id, parse(ResolveBody, b).note); }
}

@Controller('workspace')
export class WorkspaceController {
  constructor(@Inject(AutomationService) private a: AutomationService) {}

  @Get('notifications') notifications(@CurrentActor() u: Actor) { return this.a.notifications(u); }
  @Post('notifications/read') @HttpCode(200) read(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.markRead(u, parse(ReadBody, b).keys); }
  @Get('activity') activity(@CurrentActor() u: Actor, @Query() q: unknown) { return this.a.activity(u, parse(ActivityQuery, q)); }
  @Get('search') search(@CurrentActor() u: Actor, @Query() q: unknown) { return this.a.search(u, parse(SearchQuery, q).q); }
}
