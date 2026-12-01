import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, loadActor, RequirePermission, rolesIn } from '../../auth/auth.js';
import { AutomationService } from '../intelligence/automation.js';
import { DB, type Db, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity } from '../../ledger/entities.js';
import { amount, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';

const StepBody = z.object({
  name: z.string().trim().min(1).max(96),
  roleCode: z.string().min(1).max(32),
  minAmount: amount.default('0'),
  slaHours: z.number().int().min(1).max(24 * 90).nullable().optional(),
});
const DefinitionBody = z.object({ name: z.string().trim().min(1).max(160), steps: z.array(StepBody).min(1).max(10) });
const NoteBody = z.object({ note: z.string().trim().max(255).optional().nullable() });
const ReasonBody = z.object({ reason: z.string().trim().min(1).max(255) });
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const DelegationBody = z.object({
  delegateId: z.string().min(1), startsOn: isoDay, endsOn: isoDay, reason: z.string().trim().min(1).max(255),
  subjectType: z.string().min(1).max(32).nullable().optional(),
  /** An administrator of workflows may record a delegation on someone's behalf (an absence arranged by the team). */
  delegatorId: z.string().min(1).optional(),
});
const today = () => new Date().toISOString().slice(0, 10);

/** Whether a step's response time has passed. */
const overdue = (startedAt: string | null, slaHours: number | null) =>
  Boolean(startedAt && slaHours && Date.parse(`${String(startedAt).replace(' ', 'T')}Z`) + slaHours * 3_600_000 < Date.now());

/**
 * Multi-step approval of journals. A workflow's steps that apply to a journal's amount are copied onto an instance when
 * the journal is submitted; each step is approved by a different person holding the step's role, never the preparer.
 * Earlier steps are approved here; the last step is the journal's own approval, which the journal service refuses until
 * the earlier steps are done. A rejection at any step rejects the journal.
 */
@Injectable()
export class WorkflowsService implements JournalHooks {
  constructor(@Inject(DB) private db: Db, @Inject(JournalsService) private journals: JournalsService, @Inject(AutomationService) automation: AutomationService) {
    journals.hooks.push(this);
    automation.registerJob('ESCALATE_APPROVALS', async () => { await this.escalateOverdue(); });
  }

  // ---- definitions ----

  async definitions(actor: Actor) {
    const [types, definitions, steps, roles] = await Promise.all([
      this.db.query('SELECT code, label, description FROM workflow_subject_types ORDER BY code'),
      this.db.query('SELECT id, subject_type, name, updated_at FROM workflow_definitions WHERE tenant_id = ? AND is_active = 1', [actor.tenantId]),
      this.db.query(
        `SELECT s.definition_id, s.step_no, s.name, s.approver_code AS role_code, COALESCE(o.name, t.name) AS role_name, s.min_amount, s.sla_hours
         FROM workflow_steps s JOIN workflow_definitions d ON d.id = s.definition_id
         LEFT JOIN roles o ON o.code = s.role_code LEFT JOIN tenant_roles t ON t.code = s.tenant_role_code
         WHERE d.tenant_id = ? AND d.is_active = 1 ORDER BY s.step_no`, [actor.tenantId],
      ),
      this.db.query('SELECT code, name FROM roles UNION ALL SELECT code, name FROM tenant_roles WHERE tenant_id = ? ORDER BY name', [actor.tenantId]),
    ]);
    return {
      subject_types: types,
      definitions: definitions.map((d) => ({ ...d, steps: steps.filter((s) => s.definition_id === d.id) })),
      roles,
    };
  }

  /** Replaces the active workflow for a subject type. The old one stays for the instances already running on it. */
  async save(actor: Actor, subjectType: string, input: z.infer<typeof DefinitionBody>) {
    if (!(await this.db.query('SELECT code FROM workflow_subject_types WHERE code = ?', [subjectType])).length) throw new NotFoundException('Unknown subject type.');
    const resolved: (z.infer<typeof StepBody> & { platform: boolean })[] = [];
    for (const step of input.steps) {
      const [platform] = await this.db.query('SELECT code FROM roles WHERE code = ?', [step.roleCode]);
      const [own] = platform ? [] : await this.db.query('SELECT code FROM tenant_roles WHERE code = ? AND tenant_id = ?', [step.roleCode, actor.tenantId]);
      if (!platform && !own) throw new UnprocessableEntityException(`Unknown role ${step.roleCode}.`);
      resolved.push({ ...step, platform: Boolean(platform) });
    }
    // The last step is the journal's own approval, so its role must hold the journal.approve permission.
    const last = resolved[resolved.length - 1];
    const [can] = await this.db.query(
      `SELECT COUNT(*) AS n FROM (SELECT permission_code FROM role_permissions WHERE role_code = ?
         UNION ALL SELECT permission_code FROM tenant_role_permissions WHERE role_code = ?) p WHERE permission_code = 'journal.approve'`,
      [last.roleCode, last.roleCode],
    );
    if (!Number(can.n)) {
      throw new UnprocessableEntityException(`The last step approves the journal itself, so its role needs the journal.approve permission; ${last.roleCode} does not have it.`);
    }
    return this.db.tx(async (tx) => {
      await tx.run('UPDATE workflow_definitions SET is_active = 0, updated_at = ? WHERE tenant_id = ? AND subject_type = ? AND is_active = 1', [timestamp(), actor.tenantId, subjectType]);
      const id = crypto.randomUUID();
      await tx.run(
        'INSERT INTO workflow_definitions (id, tenant_id, subject_type, name, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
        [id, actor.tenantId, subjectType, input.name, actor.id, timestamp(), timestamp()],
      );
      for (const [i, s] of resolved.entries()) {
        await tx.run(
          'INSERT INTO workflow_steps (definition_id, step_no, name, role_code, tenant_role_code, min_amount, sla_hours) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [id, i + 1, s.name, s.platform ? s.roleCode : null, s.platform ? null : s.roleCode, s.minAmount, s.slaHours ?? null],
        );
      }
      await audit(tx, actor, 'workflow.saved', 'workflow_definition', id, { subjectType, steps: input.steps });
      return { id };
    });
  }

  async remove(actor: Actor, subjectType: string) {
    const changed = await this.db.run('UPDATE workflow_definitions SET is_active = 0, updated_at = ? WHERE tenant_id = ? AND subject_type = ? AND is_active = 1', [timestamp(), actor.tenantId, subjectType]);
    if (!changed) throw new NotFoundException('No active workflow for this subject type.');
    await audit(this.db, actor, 'workflow.removed', 'workflow_definition', subjectType);
    return { ok: true };
  }

  // ---- instances ----

  /** Starts a journal's workflow from the definition in force, with the steps its amount needs. */
  private async start(tx: Queryable, actorId: string, journal: any) {
    const [definition] = await tx.query(`SELECT id FROM workflow_definitions WHERE tenant_id = ? AND subject_type = 'JOURNAL' AND is_active = 1`, [journal.tenant_id]);
    if (!definition) return null;
    const [{ total }] = await tx.query('SELECT COALESCE(SUM(base_debit), 0) AS total FROM journal_lines WHERE journal_id = ?', [journal.id]);
    const steps = await tx.query(
      `SELECT s.step_no, s.name, s.approver_code, COALESCE(o.name, t.name) AS approver_name, s.sla_hours
       FROM workflow_steps s LEFT JOIN roles o ON o.code = s.role_code LEFT JOIN tenant_roles t ON t.code = s.tenant_role_code
       WHERE s.definition_id = ? AND s.min_amount <= CAST(? AS DECIMAL(19,4)) ORDER BY s.step_no`, [definition.id, total],
    );
    if (!steps.length) return null;
    const id = crypto.randomUUID();
    await tx.run(
      `INSERT INTO workflow_instances (id, tenant_id, entity_id, subject_type, subject_id, definition_id, amount, status, current_step, step_started_at, started_by, started_at)
       VALUES (?, ?, ?, 'JOURNAL', ?, ?, ?, 'RUNNING', ?, ?, ?, ?)`,
      [id, journal.tenant_id, journal.entity_id, journal.id, definition.id, total, steps[0].step_no, timestamp(), actorId, timestamp()],
    );
    for (const s of steps) {
      await tx.run('INSERT INTO workflow_instance_steps (instance_id, step_no, name, approver_code, approver_name, sla_hours) VALUES (?, ?, ?, ?, ?, ?)',
        [id, s.step_no, s.name, s.approver_code, s.approver_name, s.sla_hours]);
    }
    return id;
  }

  private async running(db: Queryable, journalId: string, lock = false) {
    const [row] = await db.query(
      `SELECT * FROM workflow_instances WHERE subject_type = 'JOURNAL' AND subject_id = ? AND status = 'RUNNING' ORDER BY started_at DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [journalId],
    );
    return row ?? null;
  }

  /** The running instance, started now for a journal that reached approval another way (an upload, an adjustment). */
  private async ensure(journal: any) {
    if (journal.status !== 'PENDING_APPROVAL') return null;
    return this.db.tx(async (tx) => {
      const [locked] = await tx.query('SELECT * FROM journals WHERE id = ? FOR UPDATE', [journal.id]);
      const existing = await this.running(tx, journal.id);
      if (existing) return existing;
      const id = await this.start(tx, locked.submitted_by ?? locked.created_by, locked);
      return id ? (await tx.query('SELECT * FROM workflow_instances WHERE id = ?', [id]))[0] : null;
    });
  }

  private async steps(db: Queryable, instanceId: string) {
    return db.query('SELECT step_no, name, approver_code, approver_name, sla_hours FROM workflow_instance_steps WHERE instance_id = ? ORDER BY step_no', [instanceId]);
  }

  /**
   * Whether this person may act on the instance's current step, and on whose authority: their own role, or a role
   * delegated to them today by someone who holds it. The preparer never approves their own journal, delegated or not,
   * and nobody approves two steps of one journal.
   */
  private async authority(db: Queryable, actor: Actor, instance: any, journal: any): Promise<{ refusal: string | null; onBehalfOf: { id: string; name: string } | null }> {
    if (actor.id === journal.created_by || actor.id === journal.submitted_by) return { refusal: 'The preparer cannot approve their own journal at any step.', onBehalfOf: null };
    const step = (await this.steps(db, instance.id)).find((s) => s.step_no === instance.current_step)!;
    const [acted] = await db.query('SELECT step_no FROM workflow_actions WHERE instance_id = ? AND actor_id = ? LIMIT 1', [instance.id, actor.id]);
    if (acted) return { refusal: `You approved step ${acted.step_no}; each step needs a different person.`, onBehalfOf: null };
    if (rolesIn(actor, instance.entity_id).includes(step.approver_code)) return { refusal: null, onBehalfOf: null };
    const delegations = await db.query(
      `SELECT delegator_id FROM approval_delegations WHERE tenant_id = ? AND delegate_id = ? AND revoked_at IS NULL
         AND starts_on <= ? AND ends_on >= ? AND (subject_type IS NULL OR subject_type = ?)`,
      [actor.tenantId, actor.id, today(), today(), instance.subject_type],
    );
    for (const d of delegations) {
      if (d.delegator_id === journal.created_by || d.delegator_id === journal.submitted_by) continue;
      const delegator = await loadActor(this.db, d.delegator_id);
      if (delegator && rolesIn(delegator, instance.entity_id).includes(step.approver_code)) return { refusal: null, onBehalfOf: { id: delegator.id, name: delegator.name } };
    }
    return { refusal: `Step ${step.step_no}, ${step.name}, is approved by a ${step.approver_name}.`, onBehalfOf: null };
  }

  /** Why this person may not act on the instance's current step, or null when they may. */
  private async refusal(db: Queryable, actor: Actor, instance: any, journal: any) {
    return (await this.authority(db, actor, instance, journal)).refusal;
  }

  async onSubmitted(tx: Queryable, actor: Actor, journal: any) {
    await this.start(tx, actor.id, journal);
  }

  async beforeApprove(actor: Actor, journal: any) {
    const instance = await this.ensure(journal);
    if (!instance) return;
    const steps = await this.steps(this.db, instance.id);
    const last = steps[steps.length - 1];
    if (instance.current_step !== last.step_no) {
      const current = steps.find((s) => s.step_no === instance.current_step)!;
      throw new ForbiddenException(`This journal is waiting for step ${current.step_no}, ${current.name} (${current.approver_name}), before its final approval.`);
    }
    const why = await this.refusal(this.db, actor, instance, journal);
    if (why) throw new ForbiddenException(why);
  }

  async onApproved(tx: Queryable, actor: Actor, journal: any) {
    const instance = await this.running(tx, journal.id, true);
    if (!instance) return;
    const { onBehalfOf } = await this.authority(tx, actor, instance, journal);
    await this.act(tx, actor, instance, 'APPROVE', null, onBehalfOf);
    await tx.run(`UPDATE workflow_instances SET status = 'APPROVED', current_step = NULL, finished_at = ? WHERE id = ?`, [timestamp(), instance.id]);
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const instance = await this.running(tx, journal.id, true);
    if (!instance) return;
    const [{ rejection_reason: reason }] = await tx.query('SELECT rejection_reason FROM journals WHERE id = ?', [journal.id]);
    await this.act(tx, actor, instance, 'REJECT', reason ?? null);
    await tx.run(`UPDATE workflow_instances SET status = 'REJECTED', finished_at = ? WHERE id = ?`, [timestamp(), instance.id]);
  }

  async onWithdrawn(tx: Queryable, actor: Actor, journal: any) {
    const instance = await this.running(tx, journal.id, true);
    if (!instance) return;
    await this.act(tx, actor, instance, 'WITHDRAW', 'Withdrawn by the preparer');
    await tx.run(`UPDATE workflow_instances SET status = 'WITHDRAWN', finished_at = ? WHERE id = ?`, [timestamp(), instance.id]);
  }

  private act(tx: Queryable, actor: Actor | null, instance: any, action: 'APPROVE' | 'REJECT' | 'WITHDRAW' | 'ESCALATE', note: string | null, onBehalfOf: { id: string; name: string } | null = null) {
    return tx.run(
      'INSERT INTO workflow_actions (id, instance_id, step_no, action, actor_id, actor_name, on_behalf_of_id, on_behalf_of_name, note, acted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), instance.id, instance.current_step, action, actor?.id ?? null, actor?.name ?? 'Scheduler', onBehalfOf?.id ?? null, onBehalfOf?.name ?? null, note, timestamp()],
    );
  }

  /**
   * Marks each running step that has passed its response time as escalated, once, with an action in its history, so the
   * approvers' inbox and the journal show it. Returns the instances escalated.
   */
  async escalateOverdue(now = new Date()) {
    const rows = await this.db.query(
      `SELECT i.*, s.sla_hours FROM workflow_instances i JOIN workflow_instance_steps s ON s.instance_id = i.id AND s.step_no = i.current_step
       WHERE i.status = 'RUNNING' AND s.sla_hours IS NOT NULL AND s.escalated_at IS NULL`,
    );
    const escalated: string[] = [];
    for (const r of rows) {
      const started = Date.parse(`${String(r.step_started_at).replace(' ', 'T')}Z`);
      if (!(started + Number(r.sla_hours) * 3_600_000 < now.getTime())) continue;
      await this.db.tx(async (tx) => {
        await tx.run('UPDATE workflow_instance_steps SET escalated_at = ? WHERE instance_id = ? AND step_no = ?', [timestamp(), r.id, r.current_step]);
        await this.act(tx, null, r, 'ESCALATE', `Past its ${r.sla_hours}-hour response time`);
      });
      escalated.push(r.id);
    }
    return escalated;
  }

  // ---- delegation ----

  delegations(actor: Actor) {
    return this.db.query(
      `SELECT d.id, d.delegator_id, g.name AS delegator_name, d.delegate_id, u.name AS delegate_name, d.subject_type, d.starts_on, d.ends_on, d.reason, d.revoked_at, d.created_at
       FROM approval_delegations d JOIN users g ON g.id = d.delegator_id JOIN users u ON u.id = d.delegate_id
       WHERE d.tenant_id = ? AND (? OR d.delegator_id = ? OR d.delegate_id = ?) ORDER BY d.starts_on DESC`,
      [actor.tenantId, actor.permissions.includes('workflows.manage'), actor.id, actor.id],
    );
  }

  async delegate(actor: Actor, input: z.infer<typeof DelegationBody>) {
    if (!actor.permissions.includes('journal.approve') && !actor.permissions.includes('workflows.manage')) throw new ForbiddenException('Only an approver, or an administrator of workflows, can delegate approval.');
    const delegatorId = input.delegatorId ?? actor.id;
    if (delegatorId !== actor.id && !actor.permissions.includes('workflows.manage')) throw new ForbiddenException('Only an administrator of workflows can delegate on someone else\'s behalf.');
    if (delegatorId === input.delegateId) throw new UnprocessableEntityException('A person cannot delegate to themselves.');
    if (input.endsOn < input.startsOn) throw new UnprocessableEntityException('The delegation ends before it starts.');
    const [delegator, delegate] = await Promise.all([loadActor(this.db, delegatorId), loadActor(this.db, input.delegateId)]);
    if (!delegator || delegator.tenantId !== actor.tenantId) throw new NotFoundException('Delegator not found.');
    if (!delegate || delegate.tenantId !== actor.tenantId) throw new NotFoundException('Delegate not found.');
    // Delegation hands over a step's role, not the right to approve at all: the delegate must already approve journals.
    if (!delegate.permissions.includes('journal.approve')) throw new UnprocessableEntityException(`${delegate.name} cannot approve journals, so approval cannot be delegated to them.`);
    if (input.subjectType && !(await this.db.query('SELECT code FROM workflow_subject_types WHERE code = ?', [input.subjectType])).length) throw new UnprocessableEntityException('Unknown document type.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO approval_delegations (id, tenant_id, delegator_id, delegate_id, subject_type, starts_on, ends_on, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, delegatorId, input.delegateId, input.subjectType ?? null, input.startsOn, input.endsOn, input.reason, actor.id, timestamp()],
      );
      await audit(tx, actor, 'approval.delegated', 'approval_delegation', id, { delegatorId, delegateId: input.delegateId, startsOn: input.startsOn, endsOn: input.endsOn, subjectType: input.subjectType ?? null });
    });
    return { id };
  }

  async revokeDelegation(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT * FROM approval_delegations WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Delegation not found.');
    if (row.delegator_id !== actor.id && !actor.permissions.includes('workflows.manage')) throw new ForbiddenException('Only the person who delegated, or an administrator of workflows, can revoke it.');
    if (row.revoked_at) throw new ConflictException('Already revoked.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE approval_delegations SET revoked_at = ?, revoked_by = ? WHERE id = ?', [timestamp(), actor.id, id]);
      await audit(tx, actor, 'approval.delegation_revoked', 'approval_delegation', id);
    });
    return { ok: true };
  }

  private async loadForActor(actor: Actor, instanceId: string, lock: boolean, tx: Queryable) {
    const [instance] = await tx.query(`SELECT * FROM workflow_instances WHERE id = ? AND tenant_id = ?${lock ? ' FOR UPDATE' : ''}`, [instanceId, actor.tenantId]);
    if (!instance || !canAccessEntity(actor, instance.entity_id)) throw new NotFoundException('Workflow not found.');
    if (instance.status !== 'RUNNING') throw new ConflictException(`This workflow is ${instance.status.toLowerCase()}.`);
    const [journal] = await tx.query('SELECT * FROM journals WHERE id = ?', [instance.subject_id]);
    return { instance, journal };
  }

  /** Approves an earlier step. The last step is the journal's own approval. */
  async approveStep(actor: Actor, instanceId: string, note: string | null) {
    return this.db.tx(async (tx) => {
      const { instance, journal } = await this.loadForActor(actor, instanceId, true, tx);
      const steps = await this.steps(tx, instance.id);
      const at = steps.findIndex((s) => s.step_no === instance.current_step);
      if (at === steps.length - 1) throw new ConflictException('This is the last step: approve the journal itself.');
      const { refusal: why, onBehalfOf } = await this.authority(tx, actor, instance, journal);
      if (why) throw new ForbiddenException(why);
      await this.act(tx, actor, instance, 'APPROVE', note, onBehalfOf);
      await tx.run('UPDATE workflow_instances SET current_step = ?, step_started_at = ? WHERE id = ?', [steps[at + 1].step_no, timestamp(), instance.id]);
      await audit(tx, actor, 'workflow.step_approved', 'journal', journal.id, { step: instance.current_step, note });
      return { ok: true, next_step: steps[at + 1].step_no };
    });
  }

  /** Rejects at the current step, which rejects the journal and closes the workflow. */
  async rejectStep(actor: Actor, instanceId: string, reason: string) {
    const { instance, journal } = await this.loadForActor(actor, instanceId, false, this.db);
    const why = await this.refusal(this.db, actor, instance, journal);
    if (why) throw new ForbiddenException(why);
    return this.journals.reject(actor, journal.id, reason);
  }

  private async describe(db: Queryable, instances: any[]) {
    if (!instances.length) return [];
    const ids = instances.map((i) => i.id);
    const marks = ids.map(() => '?').join(',');
    const [steps, actions] = await Promise.all([
      db.query(`SELECT instance_id, step_no, name, approver_code, approver_name, sla_hours, escalated_at FROM workflow_instance_steps WHERE instance_id IN (${marks}) ORDER BY step_no`, ids),
      db.query(`SELECT instance_id, step_no, action, actor_name, on_behalf_of_name, note, acted_at FROM workflow_actions WHERE instance_id IN (${marks}) ORDER BY acted_at`, ids),
    ]);
    return instances.map((i) => {
      const own = steps.filter((s) => s.instance_id === i.id);
      const current = own.find((s) => s.step_no === i.current_step);
      return {
        ...i, steps: own.map(({ instance_id: _i, ...s }) => s), actions: actions.filter((a) => a.instance_id === i.id).map(({ instance_id: _i, ...a }) => a),
        overdue: i.status === 'RUNNING' && overdue(i.step_started_at, current?.sla_hours ?? null), escalated: Boolean(current?.escalated_at), is_last_step: current ? own[own.length - 1].step_no === current.step_no : false,
      };
    });
  }

  /** The workflows of one journal, newest first, with their steps and what each person did. */
  async forJournal(actor: Actor, journalId: string) {
    const [journal] = await this.db.query('SELECT * FROM journals WHERE id = ? AND tenant_id = ?', [journalId, actor.tenantId]);
    if (!journal || !canAccessEntity(actor, journal.entity_id)) throw new NotFoundException('Journal not found.');
    if (journal.status === 'PENDING_APPROVAL') await this.ensure(journal);
    const rows = await this.db.query(`SELECT * FROM workflow_instances WHERE subject_type = 'JOURNAL' AND subject_id = ? ORDER BY started_at DESC`, [journalId]);
    const described = await this.describe(this.db, rows);
    const running = described.find((d) => d.status === 'RUNNING');
    const blocked = running ? await this.refusal(this.db, actor, running, journal) : null;
    return { instances: described, can_act: Boolean(running) && !blocked, blocked_reason: blocked };
  }

  /** Steps waiting for this person: their role, a company they can see, not their own journal, no earlier step of theirs. */
  async inbox(actor: Actor) {
    const rows = await this.db.query(
      `SELECT i.*, j.number AS journal_number, j.narration, j.journal_date, j.created_by AS journal_created_by, j.submitted_by AS journal_submitted_by, e.name AS entity_name,
         e.functional_currency AS currency, s.approver_code AS current_approver
       FROM workflow_instances i JOIN journals j ON j.id = i.subject_id JOIN legal_entities e ON e.id = i.entity_id
       JOIN workflow_instance_steps s ON s.instance_id = i.id AND s.step_no = i.current_step
       WHERE i.tenant_id = ? AND i.status = 'RUNNING' AND j.status = 'PENDING_APPROVAL'
         AND NOT EXISTS (SELECT 1 FROM workflow_actions a WHERE a.instance_id = i.id AND a.actor_id = ?)
       ORDER BY i.step_started_at`, [actor.tenantId, actor.id],
    );
    // Steps this person may act on by their own role or by a delegation in force today.
    const mine: any[] = [];
    for (const r of rows) {
      if (!canAccessEntity(actor, r.entity_id)) continue;
      const { refusal } = await this.authority(this.db, actor, r, { created_by: r.journal_created_by, submitted_by: r.journal_submitted_by });
      if (!refusal) mine.push(r);
    }
    return this.describe(this.db, mine);
  }
}

@Controller('workflows')
export class WorkflowsController {
  constructor(@Inject(WorkflowsService) private s: WorkflowsService) {}

  @Get() list(@CurrentActor() a: Actor) { return this.s.definitions(a); }
  @Put(':subjectType') @RequirePermission('workflows.manage') save(@CurrentActor() a: Actor, @Param('subjectType') t: string, @Body() b: unknown) { return this.s.save(a, t, parse(DefinitionBody, b)); }
  @Delete(':subjectType') @RequirePermission('workflows.manage') remove(@CurrentActor() a: Actor, @Param('subjectType') t: string) { return this.s.remove(a, t); }
  @Get('inbox') inbox(@CurrentActor() a: Actor) { return this.s.inbox(a); }
  @Get('journals/:id') journal(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.forJournal(a, id); }
  @Post('instances/:id/approve') @HttpCode(200) approve(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.approveStep(a, id, parse(NoteBody, b).note ?? null); }
  @Get('delegations') delegations(@CurrentActor() a: Actor) { return this.s.delegations(a); }
  @Post('delegations') delegate(@CurrentActor() a: Actor, @Body() b: unknown) { return this.s.delegate(a, parse(DelegationBody, b)); }
  @Post('delegations/:id/revoke') @HttpCode(200) revoke(@CurrentActor() a: Actor, @Param('id') id: string) { return this.s.revokeDelegation(a, id); }
  @Post('instances/:id/reject') @HttpCode(200) reject(@CurrentActor() a: Actor, @Param('id') id: string, @Body() b: unknown) { return this.s.rejectStep(a, id, parse(ReasonBody, b).reason); }
}
