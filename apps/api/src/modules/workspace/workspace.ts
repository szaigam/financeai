import { Body, Controller, Delete, ForbiddenException, Get, Inject, Injectable, NotFoundException, Param, Patch, Post, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, holdsIn } from '../../auth/auth.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit, canAccessEntity, loadEntity } from '../../ledger/entities.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TaskBody = z.object({
  title: z.string().trim().min(1).max(200), description: z.string().trim().max(5000).optional().nullable(), priorityCode: z.string().min(1).max(16).default('NORMAL'),
  assigneeId: z.string().optional().nullable(), dueDate: isoDate.optional().nullable(), entityId: z.string().optional().nullable(),
  link: z.string().trim().max(255).regex(/^\/[^/]/, 'A link is a page in FinanceAI, starting with /').optional().nullable(),
});
const UpdateBody = patchOf(TaskBody).extend({ statusCode: z.string().min(1).max(16).optional() });
const ListQuery = z.object({
  view: z.enum(['assigned', 'created', 'all']).default('assigned'),
  due: z.enum(['today', 'overdue', 'upcoming', 'completed', 'open']).default('open'),
  q: z.string().max(100).optional(),
});
const CommentBody = z.object({ body: z.string().trim().min(1).max(5000) });
const AttachmentBody = z.object({ label: z.string().trim().min(1).max(160), location: z.string().trim().min(1).max(500) });
const OverviewQuery = z.object({ entityId: z.string().min(1) });

const today = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class WorkspaceService {
  constructor(@Inject(DB) private db: Db) {}

  /** People in the organisation who can be given a task, and the reference lists the task screens need. */
  async options(actor: Actor) {
    const [people, priorities, statuses] = await Promise.all([
      this.db.query(
        `SELECT u.id, u.name, u.all_entities, (SELECT GROUP_CONCAT(ue.entity_id) FROM user_entities ue WHERE ue.user_id = u.id) AS entity_ids
         FROM users u WHERE u.tenant_id = ? AND u.is_active = 1 ORDER BY u.name`, [actor.tenantId],
      ),
      this.db.query('SELECT code, label FROM task_priorities ORDER BY sort_order'),
      this.db.query('SELECT code, label, is_closed FROM task_statuses ORDER BY sort_order'),
    ]);
    return {
      people: people.map((p) => ({ id: p.id, name: p.name, all_entities: Boolean(p.all_entities), entity_ids: p.entity_ids ? String(p.entity_ids).split(',') : [] })),
      priorities, statuses: statuses.map((s) => ({ ...s, is_closed: Boolean(s.is_closed) })),
    };
  }

  private async checkAssignee(actor: Actor, assigneeId: string | null | undefined, entityId: string | null) {
    if (!assigneeId) return;
    const [user] = await this.db.query('SELECT id, all_entities FROM users WHERE id = ? AND tenant_id = ? AND is_active = 1', [assigneeId, actor.tenantId]);
    if (!user) throw new UnprocessableEntityException('Choose someone in your organisation.');
    if (entityId && !user.all_entities && !(await this.db.query('SELECT 1 FROM user_entities WHERE user_id = ? AND entity_id = ?', [assigneeId, entityId])).length) {
      throw new UnprocessableEntityException('That person cannot open this company, so the task cannot be theirs.');
    }
  }

  private async checkCodes(priority?: string, status?: string) {
    if (priority && !(await this.db.query('SELECT 1 FROM task_priorities WHERE code = ?', [priority])).length) throw new UnprocessableEntityException('Unknown priority.');
    if (status && !(await this.db.query('SELECT 1 FROM task_statuses WHERE code = ?', [status])).length) throw new UnprocessableEntityException('Unknown status.');
  }

  /** A task is visible to its creator, its assignee, and anyone who can open its company. */
  private visible(actor: Actor, t: any) {
    return t.created_by === actor.id || t.assignee_id === actor.id || (t.entity_id ? canAccessEntity(actor, t.entity_id) : true);
  }

  async summary(actor: Actor) {
    const [row] = await this.db.query(
      `SELECT
         SUM(t.assignee_id = ? AND s.is_closed = 0) AS assigned_open,
         SUM(t.assignee_id = ? AND s.is_closed = 0 AND t.due_date = ?) AS due_today,
         SUM(t.assignee_id = ? AND s.is_closed = 0 AND t.due_date < ?) AS overdue,
         SUM(t.created_by = ? AND s.is_closed = 0) AS created_open
       FROM tasks t JOIN task_statuses s ON s.code = t.status_code WHERE t.tenant_id = ?`,
      [actor.id, actor.id, today(), actor.id, today(), actor.id, actor.tenantId],
    );
    return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v ?? 0)]));
  }

  async list(actor: Actor, q: z.infer<typeof ListQuery>) {
    const where = ['t.tenant_id = ?'];
    const args: unknown[] = [actor.tenantId];
    if (q.view === 'assigned') { where.push('t.assignee_id = ?'); args.push(actor.id); }
    if (q.view === 'created') { where.push('t.created_by = ?'); args.push(actor.id); }
    if (q.due === 'completed') where.push('s.is_closed = 1');
    else {
      where.push('s.is_closed = 0');
      if (q.due === 'today') { where.push('t.due_date = ?'); args.push(today()); }
      if (q.due === 'overdue') { where.push('t.due_date < ?'); args.push(today()); }
      if (q.due === 'upcoming') { where.push('t.due_date > ?'); args.push(today()); }
    }
    if (q.q) { where.push('(t.title LIKE ? OR t.description LIKE ?)'); const like = `%${q.q.replace(/[%_\\]/g, '\\$&')}%`; args.push(like, like); }
    const rows = await this.db.query(
      `SELECT t.id, t.title, t.priority_code, p.label AS priority_label, t.status_code, s.label AS status_label, s.is_closed, t.due_date, t.entity_id, e.name AS entity_name,
         t.assignee_id, a.name AS assignee_name, t.created_by, c.name AS created_by_name, t.link, t.updated_at, t.completed_at,
         (SELECT COUNT(*) FROM task_comments m WHERE m.task_id = t.id) AS comments
       FROM tasks t JOIN task_statuses s ON s.code = t.status_code JOIN task_priorities p ON p.code = t.priority_code JOIN users c ON c.id = t.created_by
       LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN legal_entities e ON e.id = t.entity_id
       WHERE ${where.join(' AND ')} ORDER BY s.is_closed, t.due_date IS NULL, t.due_date, p.sort_order, t.updated_at DESC LIMIT 300`, args,
    );
    return rows.filter((t) => this.visible(actor, t)).map((t) => ({ ...t, is_closed: Boolean(t.is_closed), overdue: !t.is_closed && t.due_date && String(t.due_date).slice(0, 10) < today() }));
  }

  private async load(actor: Actor, id: string) {
    const [t] = await this.db.query('SELECT * FROM tasks WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!t || !this.visible(actor, t)) throw new NotFoundException('Task not found.');
    return t;
  }

  async create(actor: Actor, input: z.infer<typeof TaskBody>) {
    if (input.entityId) await loadEntity(this.db, actor, input.entityId);
    await this.checkCodes(input.priorityCode);
    await this.checkAssignee(actor, input.assigneeId, input.entityId ?? null);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO tasks (id, tenant_id, entity_id, title, description, priority_code, assignee_id, due_date, link, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId ?? null, input.title, input.description ?? null, input.priorityCode, input.assigneeId ?? null, input.dueDate ?? null, input.link ?? null, actor.id, timestamp(), timestamp()],
      );
      await audit(tx, actor, 'task.created', 'task', id, { title: input.title, assignee: input.assigneeId ?? null, due: input.dueDate ?? null });
    });
    return this.get(actor, id);
  }

  async get(actor: Actor, id: string) {
    const t = await this.load(actor, id);
    const [[detail], comments, attachments, history] = await Promise.all([
      this.db.query(
        `SELECT t.*, p.label AS priority_label, s.label AS status_label, s.is_closed, a.name AS assignee_name, c.name AS created_by_name, e.name AS entity_name
         FROM tasks t JOIN task_statuses s ON s.code = t.status_code JOIN task_priorities p ON p.code = t.priority_code JOIN users c ON c.id = t.created_by
         LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN legal_entities e ON e.id = t.entity_id WHERE t.id = ?`, [id],
      ),
      this.db.query('SELECT m.id, m.body, m.created_at, u.name AS author_name, m.author_id FROM task_comments m JOIN users u ON u.id = m.author_id WHERE m.task_id = ? ORDER BY m.created_at', [id]),
      this.db.query('SELECT a.id, a.label, a.location, a.created_at, u.name AS added_by_name FROM task_attachments a JOIN users u ON u.id = a.added_by WHERE a.task_id = ? ORDER BY a.created_at', [id]),
      this.db.query(`SELECT action, actor_name, detail, created_at FROM audit_log WHERE tenant_id = ? AND subject_type = 'task' AND subject_id = ? ORDER BY seq`, [actor.tenantId, t.id]),
    ]);
    return { ...detail, is_closed: Boolean(detail.is_closed), comments, attachments, history: history.map((h) => ({ ...h, detail: h.detail ? JSON.parse(h.detail) : null })) };
  }

  async update(actor: Actor, id: string, input: z.infer<typeof UpdateBody>) {
    const t = await this.load(actor, id);
    // Anyone who can see a task can move it along; only its creator or assignee can rewrite or reassign it.
    const rewriting = ['title', 'description', 'priorityCode', 'assigneeId', 'dueDate', 'entityId', 'link'].some((k) => (input as any)[k] !== undefined);
    if (rewriting && t.created_by !== actor.id && t.assignee_id !== actor.id) throw new ForbiddenException('Only the person who created or holds this task can change it.');
    const entityId = input.entityId === undefined ? t.entity_id : input.entityId;
    if (input.entityId) await loadEntity(this.db, actor, input.entityId);
    await this.checkCodes(input.priorityCode, input.statusCode);
    await this.checkAssignee(actor, input.assigneeId === undefined ? t.assignee_id : input.assigneeId, entityId);
    const [status] = input.statusCode ? await this.db.query('SELECT is_closed FROM task_statuses WHERE code = ?', [input.statusCode]) : [null];
    const changes: Record<string, unknown> = {};
    const set = (column: string, value: unknown, key: string) => {
      if (value !== undefined && String(value ?? '') !== String(t[column] instanceof Date ? t[column].toISOString().slice(0, 10) : t[column] ?? '')) changes[key] = { from: t[column] ?? null, to: value ?? null };
    };
    set('title', input.title, 'title');
    set('description', input.description, 'description');
    set('priority_code', input.priorityCode, 'priority');
    set('status_code', input.statusCode, 'status');
    set('assignee_id', input.assigneeId, 'assignee');
    set('due_date', input.dueDate, 'due');
    set('entity_id', input.entityId, 'company');
    set('link', input.link, 'link');
    if (!Object.keys(changes).length) return this.get(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE tasks SET title = ?, description = ?, priority_code = ?, status_code = ?, assignee_id = ?, due_date = ?, entity_id = ?, link = ?, updated_at = ?,
           completed_at = ? WHERE id = ?`,
        [
          input.title ?? t.title, input.description === undefined ? t.description : input.description, input.priorityCode ?? t.priority_code, input.statusCode ?? t.status_code,
          input.assigneeId === undefined ? t.assignee_id : input.assigneeId, input.dueDate === undefined ? t.due_date : input.dueDate, entityId,
          input.link === undefined ? t.link : input.link, timestamp(), status ? (status.is_closed ? timestamp() : null) : t.completed_at, id,
        ],
      );
      await audit(tx, actor, 'task.updated', 'task', id, changes);
    });
    return this.get(actor, id);
  }

  async comment(actor: Actor, id: string, input: z.infer<typeof CommentBody>) {
    await this.load(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO task_comments (id, task_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)', [crypto.randomUUID(), id, actor.id, input.body, timestamp()]);
      await tx.run('UPDATE tasks SET updated_at = ? WHERE id = ?', [timestamp(), id]);
      await audit(tx, actor, 'task.commented', 'task', id);
    });
    return this.get(actor, id);
  }

  async attach(actor: Actor, id: string, input: z.infer<typeof AttachmentBody>) {
    await this.load(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO task_attachments (id, task_id, label, location, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', [crypto.randomUUID(), id, input.label, input.location, actor.id, timestamp()]);
      await audit(tx, actor, 'task.attachment_added', 'task', id, { label: input.label });
    });
    return this.get(actor, id);
  }

  async detach(actor: Actor, id: string, attachmentId: string) {
    await this.load(actor, id);
    const [a] = await this.db.query('SELECT label, added_by FROM task_attachments WHERE id = ? AND task_id = ?', [attachmentId, id]);
    if (!a) throw new NotFoundException('Attachment not found.');
    if (a.added_by !== actor.id) throw new ForbiddenException('Only the person who added a reference can remove it.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM task_attachments WHERE id = ?', [attachmentId]);
      await audit(tx, actor, 'task.attachment_removed', 'task', id, { label: a.label });
    });
    return this.get(actor, id);
  }

  /** The operational half of the executive overview: approvals, recent postings, banks, connections, deadlines. Each part follows the reader's permissions. */
  async overview(actor: Actor, q: z.infer<typeof OverviewQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const can = (p: string) => holdsIn(actor, p, entity.id);
    const horizon = new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10);
    const [approvals, journals, banks, connections, deadlines, updated, tasks, clients] = await Promise.all([
      this.db.query(
        `SELECT 'journal' AS kind, COUNT(*) AS n FROM journals WHERE tenant_id = ? AND entity_id = ? AND status = 'PENDING_APPROVAL' AND created_by <> ? AND COALESCE(submitted_by, '') <> ?
         UNION ALL SELECT 'purchase_order', COUNT(*) FROM purchase_orders WHERE tenant_id = ? AND entity_id = ? AND status = 'PENDING_APPROVAL' AND created_by <> ?
         UNION ALL SELECT 'statement_upload', COUNT(*) FROM statement_imports WHERE tenant_id = ? AND entity_id = ? AND status = 'SUBMITTED' AND created_by <> ?`,
        [actor.tenantId, entity.id, actor.id, actor.id, actor.tenantId, entity.id, actor.id, actor.tenantId, entity.id, actor.id],
      ),
      can('ledger.read') ? this.db.query(
        `SELECT j.id, j.number, j.journal_date, j.narration, j.source, j.posted_at, (SELECT SUM(l.base_debit) FROM journal_lines l WHERE l.journal_id = j.id) AS amount
         FROM journals j WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status = 'POSTED' ORDER BY j.posted_at DESC LIMIT 8`, [actor.tenantId, entity.id],
      ) : [],
      can('ledger.read') ? this.db.query(
        `SELECT b.id, b.name, b.currency, COUNT(s.id) AS unmatched, MIN(s.line_date) AS oldest_unmatched, (SELECT MAX(x.line_date) FROM bank_statement_lines x WHERE x.bank_account_id = b.id) AS last_statement_line
         FROM bank_accounts b LEFT JOIN bank_statement_lines s ON s.bank_account_id = b.id AND s.matched_line_id IS NULL AND s.journal_id IS NULL
         WHERE b.tenant_id = ? AND b.entity_id = ? AND b.is_active = 1 GROUP BY b.id, b.name, b.currency ORDER BY b.name`, [actor.tenantId, entity.id],
      ) : [],
      can('integrations.read') ? this.db.query(
        `SELECT c.id, c.name, c.status, c.last_success_at, t.label AS connector, t.slug,
           (SELECT r.error FROM sync_runs r WHERE r.connection_id = c.id AND r.status = 'FAILED' AND r.started_at > COALESCE(c.last_success_at, '1970-01-01') ORDER BY r.started_at DESC LIMIT 1) AS last_error
         FROM connections c JOIN connector_types t ON t.code = c.connector_code WHERE c.tenant_id = ? AND c.status <> 'DISCONNECTED' ORDER BY t.sort_order, c.name`, [actor.tenantId],
      ) : [],
      this.db.query(
        `SELECT id, title, next_due_on, authority, is_regulatory_report FROM compliance_obligations
         WHERE tenant_id = ? AND (entity_id = ? OR entity_id IS NULL) AND is_active = 1 AND next_due_on <= ? ORDER BY next_due_on LIMIT 8`, [actor.tenantId, entity.id, horizon],
      ),
      this.db.query(`SELECT MAX(posted_at) AS at FROM journals WHERE tenant_id = ? AND entity_id = ? AND status IN ('POSTED','REVERSED')`, [actor.tenantId, entity.id]),
      this.summary(actor),
      this.db.query('SELECT COUNT(*) AS n FROM legal_entities WHERE tenant_id = ?', [actor.tenantId]),
    ]);
    return {
      approvals: Object.fromEntries(approvals.map((a) => [a.kind, Number(a.n)])),
      recent_journals: journals, banks: banks.map((b) => ({ ...b, unmatched: Number(b.unmatched) })),
      connections: connections.filter((c) => !c.entity_id || canAccessEntity(actor, c.entity_id)),
      deadlines, last_posted_at: updated[0]?.at ?? null, tasks,
      companies: actor.entityIds ? actor.entityIds.length : Number(clients[0].n),
    };
  }
}

@Controller('tasks')
export class TasksController {
  constructor(@Inject(WorkspaceService) private s: WorkspaceService) {}

  @Get('options') options(@CurrentActor() a: Actor) { return this.s.options(a); }
  @Get('summary') summary(@CurrentActor() a: Actor) { return this.s.summary(a); }
  @Get() list(@CurrentActor() a: Actor, @Query() q: unknown) { return this.s.list(a, parse(ListQuery, q)); }
  @Post() create(@CurrentActor() a: Actor, @Body() b: unknown) { return this.s.create(a, parse(TaskBody, b)); }
  @Get(':id') get(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.get(a, id); }
  @Patch(':id') update(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.update(a, id, parse(UpdateBody, b)); }
  @Post(':id/comments') comment(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.comment(a, id, parse(CommentBody, b)); }
  @Post(':id/attachments') attach(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.attach(a, id, parse(AttachmentBody, b)); }
  @Delete(':id/attachments/:attachmentId') detach(@CurrentActor() a: Actor, @Param('id') id: string, @Param('attachmentId') at: string) { return this.s.detach(a, id, at); }
}

@Controller('workspace')
export class WorkspaceOverviewController {
  constructor(@Inject(WorkspaceService) private s: WorkspaceService) {}

  @Get('overview') overview(@CurrentActor() a: Actor, @Query() q: unknown) { return this.s.overview(a, parse(OverviewQuery, q)); }
}
