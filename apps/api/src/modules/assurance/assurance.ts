import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity } from '../../ledger/entities.js';
import { ledgerBalances } from '../../ledger/balances.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';
import { SubledgerService } from '../../subledger/subledger.service.js';

const SOURCE = 'ASSURANCE';
const score = z.coerce.number().int().min(1).max(5);
const RiskBody = z.object({
  entityId: z.string().min(1), code: z.string().trim().min(1).max(32), title: z.string().trim().min(1).max(160), categoryCode: z.string().min(1).max(24), likelihood: score, impact: score,
  ownerName: z.string().trim().max(160).optional().nullable(), mitigation: z.string().max(1000).optional().nullable(),
});
const RiskPatch = patchOf(RiskBody.omit({ entityId: true, code: true })).extend({ isOpen: z.boolean().optional() });
const EventBody = z.object({
  entityId: z.string().min(1), title: z.string().trim().min(1).max(160), occurredOn: isoDate, estimatedLoss: amount.optional().nullable(), actionTaken: z.string().max(1000).optional().nullable(),
});
const RatesBody = z.object({ entityId: z.string().min(1), rates: z.array(z.object({ bucketOrder: z.number().int(), ratePercent: z.string().regex(/^\d{1,3}(\.\d{1,4})?$/) })).min(1).max(50) });
const EclBody = z.object({ entityId: z.string().min(1), asOf: isoDate });
const PeriodQuery = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
const TaskBody = z.object({ evidenceReference: z.string().trim().min(1).max(255) });
const SubstantiationBody = z.object({ periodId: z.string().min(1), entityId: z.string().min(1), accountId: z.string().min(1), supportedBalance: z.string().regex(/^-?\d{1,15}(\.\d{1,4})?$/), evidenceReference: z.string().trim().min(1).max(255) });
const EngagementBody = z.object({
  entityId: z.string().min(1), code: z.string().trim().min(1).max(32), name: z.string().trim().min(1).max(160), typeCode: z.string().min(1).max(24), periodFrom: isoDate, periodTo: isoDate, leadName: z.string().trim().max(160).optional().nullable(),
});
const SampleBody = z.object({ size: z.coerce.number().int().min(1).max(500), seed: z.string().trim().min(1).max(64) });
const FindingBody = z.object({
  title: z.string().trim().min(1).max(160), detail: z.string().trim().min(1).max(2000), severityCode: z.string().min(1).max(16), correctiveAction: z.string().max(1000).optional().nullable(),
  actionOwner: z.string().max(160).optional().nullable(), dueOn: isoDate.optional().nullable(),
});
const WorkpaperBody = z.object({ title: z.string().trim().min(1).max(160), evidenceReference: z.string().trim().min(1).max(255) });
const ObligationBody = z.object({
  entityId: z.string().min(1), title: z.string().trim().min(1).max(160), jurisdictionCode: z.string().length(2), authority: z.string().max(160).optional().nullable(), isRegulatoryReport: z.boolean().default(false),
  frequencyCode: z.string().min(1).max(16), nextDueOn: isoDate, ownerName: z.string().max(160).optional().nullable(),
});
const CompleteBody = z.object({ completedOn: isoDate, evidenceReference: z.string().trim().min(1).max(255) });
const TemplateBody = z.object({
  entityId: z.string().min(1), name: z.string().trim().min(1).max(160), narration: z.string().trim().min(1).max(255), frequencyCode: z.string().min(1).max(16), nextRunOn: isoDate, endsOn: isoDate.optional().nullable(),
  lines: z.array(z.object({ accountId: z.string().min(1), debit: amount.optional(), credit: amount.optional() })).min(2).max(100),
});

const addMonths = (date: string, months: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
};

@Injectable()
export class AssuranceService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService, @Inject(SubledgerService) private subledger: SubledgerService,
  ) {
    journals.hooks.push(this);
  }

  // ---- Risk ----

  async risks(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const [rows, categories, ratings] = await Promise.all([
      this.db.query(
        `SELECT r.id, r.code, r.title, r.category_code, c.label AS category, r.likelihood, r.impact, r.likelihood * r.impact AS score, x.label AS rating, x.tone, r.owner_name, r.mitigation, r.is_open
         FROM risks r JOIN risk_categories c ON c.code = r.category_code LEFT JOIN risk_ratings x ON r.likelihood * r.impact BETWEEN x.from_score AND x.to_score
         WHERE r.tenant_id = ? AND r.entity_id = ? ORDER BY r.is_open DESC, score DESC, r.code`, [actor.tenantId, entityId],
      ),
      this.db.query('SELECT code, label FROM risk_categories ORDER BY sort_order'),
      this.db.query('SELECT from_score, to_score, label, tone FROM risk_ratings ORDER BY from_score'),
    ]);
    return { rows: rows.map((r) => ({ ...r, score: Number(r.score), is_open: Boolean(r.is_open) })), categories, ratings };
  }

  async createRisk(actor: Actor, input: z.infer<typeof RiskBody>) {
    await loadEntity(this.db, actor, input.entityId);
    if ((await this.db.query('SELECT id FROM risks WHERE entity_id = ? AND code = ?', [input.entityId, input.code])).length) throw new ConflictException(`${input.code} already exists.`);
    if (!(await this.db.query('SELECT code FROM risk_categories WHERE code = ?', [input.categoryCode])).length) throw new UnprocessableEntityException('Unknown category.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO risks (id, tenant_id, entity_id, code, title, category_code, likelihood, impact, owner_name, mitigation, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.code, input.title, input.categoryCode, input.likelihood, input.impact, input.ownerName ?? null, input.mitigation ?? null, actor.id, timestamp(), timestamp()],
      );
      await audit(tx, actor, 'risk.created', 'risk', id, input);
    });
    return { id };
  }

  async updateRisk(actor: Actor, id: string, input: z.infer<typeof RiskPatch>) {
    const [risk] = await this.db.query('SELECT * FROM risks WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!risk || !canAccessEntity(actor, risk.entity_id)) throw new NotFoundException('Risk not found.');
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE risks SET title = ?, category_code = ?, likelihood = ?, impact = ?, owner_name = ?, mitigation = ?, is_open = ?, updated_at = ? WHERE id = ?',
        [input.title ?? risk.title, input.categoryCode ?? risk.category_code, input.likelihood ?? risk.likelihood, input.impact ?? risk.impact,
          input.ownerName === undefined ? risk.owner_name : input.ownerName, input.mitigation === undefined ? risk.mitigation : input.mitigation, input.isOpen ?? risk.is_open, timestamp(), id],
      );
      await audit(tx, actor, 'risk.updated', 'risk', id, input);
    });
    return { ok: true };
  }

  async events(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return (await this.db.query('SELECT * FROM operational_events WHERE tenant_id = ? AND entity_id = ? ORDER BY occurred_on DESC LIMIT 200', [actor.tenantId, entityId])).map((e) => ({ ...e, is_open: Boolean(e.is_open) }));
  }

  async createEvent(actor: Actor, input: z.infer<typeof EventBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO operational_events (id, tenant_id, entity_id, title, occurred_on, estimated_loss, action_taken, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.title, input.occurredOn, input.estimatedLoss ?? null, input.actionTaken ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'risk.event_recorded', 'operational_event', id, input);
    });
    return { id };
  }

  async closeEvent(actor: Actor, id: string) {
    const [event] = await this.db.query('SELECT entity_id FROM operational_events WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!event || !canAccessEntity(actor, event.entity_id)) throw new NotFoundException('Event not found.');
    await this.db.run('UPDATE operational_events SET is_open = 0 WHERE id = ?', [id]);
    await audit(this.db, actor, 'risk.event_closed', 'operational_event', id);
    return { ok: true };
  }

  private async allowanceBalance(tenantId: string, entityId: string, asOf: string) {
    const account = await controlAccount(this.db, tenantId, 'ECL_ALLOWANCE');
    const [row] = await this.db.query(
      `SELECT COALESCE(SUM(l.base_credit - l.base_debit), 0) AS balance FROM journal_lines l JOIN journals j ON j.id = l.journal_id
       WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`, [entityId, account, asOf],
    );
    return row.balance as string;
  }

  private async eclReport(actor: Actor, entityId: string, asOf: string) {
    const entity = await loadEntity(this.db, actor, entityId);
    const [aging, buckets, rates, existing] = await Promise.all([
      this.subledger.aging(actor, 'AR', entityId, asOf),
      this.db.query('SELECT sort_order, label FROM aging_buckets ORDER BY sort_order'),
      this.db.query('SELECT bucket_order, rate_percent FROM ecl_rates WHERE entity_id = ?', [entityId]),
      this.allowanceBalance(actor.tenantId, entityId, asOf),
    ]);
    const lines = buckets.map((b) => ({ label: b.label, exposure: aging.totals[b.label] ?? '0', rate_percent: rates.find((r) => Number(r.bucket_order) === Number(b.sort_order))?.rate_percent ?? '0' }));
    const result = await this.calc.call('/v1/assurance/ecl', { buckets: lines, existing_allowance: existing, minor_units: entity.minor_units });
    return { entity, aging, buckets, rates, ...result };
  }

  /** Measured from open receivables; the loss rates are the user's estimate and are labelled so. */
  async credit(actor: Actor, entityId: string, asOf: string) {
    const report = await this.eclReport(actor, entityId, asOf);
    const top = await getSetting(this.db, 'credit_concentration_top');
    const concentration = await this.calc.call('/v1/assurance/concentration', { rows: report.aging.rows.map((r: any) => ({ name: r.name, amount: r.total })), top });
    const runs = await this.db.query(
      `SELECT r.id, r.as_of, r.required, r.existing, r.adjustment, r.status, r.journal_id, u.name AS created_by_name FROM ecl_runs r JOIN users u ON u.id = r.created_by WHERE r.tenant_id = ? AND r.entity_id = ? ORDER BY r.created_at DESC LIMIT 24`,
      [actor.tenantId, entityId],
    );
    return {
      as_of: asOf, currency: report.entity.functional_currency, buckets: report.buckets.map((b: any) => ({ ...b, rate_percent: report.rates.find((r: any) => Number(r.bucket_order) === Number(b.sort_order))?.rate_percent ?? '0.0000' })),
      lines: report.lines, required: report.required, existing: report.existing, adjustment: report.adjustment, concentration, runs,
      rates_basis: 'Loss rates are your estimate, maintained here.', exposure_basis: 'Measured from posted, open receivables.',
    };
  }

  async setRates(actor: Actor, input: z.infer<typeof RatesBody>) {
    await loadEntity(this.db, actor, input.entityId);
    await this.db.tx(async (tx) => {
      for (const r of input.rates) {
        await tx.run(
          `INSERT INTO ecl_rates (entity_id, bucket_order, rate_percent, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE rate_percent = VALUES(rate_percent), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
          [input.entityId, r.bucketOrder, r.ratePercent, actor.id, timestamp()],
        );
      }
      await audit(tx, actor, 'risk.ecl_rates_set', 'legal_entity', input.entityId, input.rates);
    });
    return { ok: true };
  }

  /** The change in allowance goes through a journal, so a second person approves it like any other posting. */
  async runEcl(actor: Actor, input: z.infer<typeof EclBody>) {
    const report = await this.eclReport(actor, input.entityId, input.asOf);
    if ((await this.db.query(`SELECT id FROM ecl_runs WHERE entity_id = ? AND status = 'SUBMITTED'`, [input.entityId])).length) throw new ConflictException('An allowance run is already waiting for approval.');
    if (Number(report.adjustment) === 0) throw new ConflictException('The allowance already matches what is required.');
    const [allowance, expense] = await Promise.all([controlAccount(this.db, actor.tenantId, 'ECL_ALLOWANCE'), controlAccount(this.db, actor.tenantId, 'ECL_EXPENSE')]);
    const currency = report.entity.functional_currency;
    const increase = !report.adjustment.startsWith('-');
    const value = increase ? report.adjustment : report.adjustment.slice(1);
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: input.entityId, journalDate: input.asOf, reference: 'ECL', narration: `Expected credit loss allowance at ${input.asOf}`,
      lines: [
        { accountId: expense, currency, ...(increase ? { debit: value } : { credit: value }) },
        { accountId: allowance, currency, ...(increase ? { credit: value } : { debit: value }) },
      ],
    }), SOURCE);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO ecl_runs (id, tenant_id, entity_id, as_of, required, existing, adjustment, detail, journal_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.asOf, report.required, report.existing, report.adjustment, JSON.stringify(report.lines), journal.id, actor.id, timestamp()],
      );
      await audit(tx, actor, 'risk.ecl_run', 'ecl_run', id, { adjustment: report.adjustment });
    });
    await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal.id, adjustment: report.adjustment };
  }

  async onPosted(tx: Queryable, _actor: Actor, journal: any) {
    await tx.run(`UPDATE ecl_runs SET status = 'POSTED' WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    if (await tx.run(`UPDATE ecl_runs SET status = 'REJECTED', journal_id = NULL WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id])) await this.journals.discard(tx, actor, journal.id);
  }

  async onReversed(tx: Queryable, _actor: Actor, journal: any) {
    await tx.run(`UPDATE ecl_runs SET status = 'VOID' WHERE journal_id = ? AND status = 'POSTED'`, [journal.id]);
  }

  // ---- Close ----

  private async period(actor: Actor, q: z.infer<typeof PeriodQuery>) {
    await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND tenant_id = ? AND entity_id = ?', [q.periodId, actor.tenantId, q.entityId]);
    if (!period) throw new NotFoundException('Period not found.');
    return period;
  }

  async closeChecklist(actor: Actor, q: z.infer<typeof PeriodQuery>) {
    const period = await this.period(actor, q);
    const rows = await this.db.query(
      `SELECT t.code, t.title, t.area, c.id, c.evidence_reference, c.prepared_at, c.reviewed_at, c.prepared_by, c.reviewed_by, p.name AS prepared_by_name, r.name AS reviewed_by_name
       FROM close_task_templates t LEFT JOIN close_tasks c ON c.template_code = t.code AND c.period_id = ?
       LEFT JOIN users p ON p.id = c.prepared_by LEFT JOIN users r ON r.id = c.reviewed_by ORDER BY t.sort_order`, [q.periodId],
    );
    const balances = await this.db.query(
      `SELECT a.id, a.code, a.name, COALESCE(SUM(l.base_debit - l.base_credit), 0) AS ledger_balance, s.supported_balance, s.evidence_reference, s.id AS substantiation_id, s.prepared_by, s.reviewed_by, u.name AS prepared_by_name, v.name AS reviewed_by_name
       FROM accounts a JOIN account_subtypes t ON t.code = a.subtype AND t.statement = 'BS'
       LEFT JOIN journal_lines l ON l.account_id = a.id AND l.journal_id IN (SELECT j.id FROM journals j WHERE j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?)
       LEFT JOIN account_substantiations s ON s.account_id = a.id AND s.period_id = ?
       LEFT JOIN users u ON u.id = s.prepared_by LEFT JOIN users v ON v.id = s.reviewed_by
       WHERE a.tenant_id = ? GROUP BY a.id, a.code, a.name, s.supported_balance, s.evidence_reference, s.id, s.prepared_by, s.reviewed_by, u.name, v.name
       HAVING ledger_balance <> 0 OR substantiation_id IS NOT NULL ORDER BY a.code LIMIT 500`,
      [q.entityId, period.end_date, q.periodId, actor.tenantId],
    );
    const checked = await this.calc.call('/v1/assurance/substantiation', { rows: balances.map((b) => ({ id: b.id, ledger_balance: b.ledger_balance, supported_balance: b.supported_balance })) });
    return {
      period: period.name, as_of: period.end_date, tasks: rows, accounts: balances.map((b) => ({ ...b, ...checked.rows.find((c: any) => c.id === b.id) })), unsupported: checked.unsupported,
    };
  }

  async prepareTask(actor: Actor, code: string, q: z.infer<typeof PeriodQuery>, input: z.infer<typeof TaskBody>) {
    await this.period(actor, q);
    if (!(await this.db.query('SELECT code FROM close_task_templates WHERE code = ?', [code])).length) throw new NotFoundException('Task not found.');
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO close_tasks (id, tenant_id, entity_id, period_id, template_code, evidence_reference, prepared_by, prepared_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE evidence_reference = VALUES(evidence_reference), prepared_by = VALUES(prepared_by), prepared_at = VALUES(prepared_at), reviewed_by = NULL, reviewed_at = NULL`,
        [crypto.randomUUID(), actor.tenantId, q.entityId, q.periodId, code, input.evidenceReference, actor.id, timestamp()],
      );
      await audit(tx, actor, 'close.task_prepared', 'close_task', code, { periodId: q.periodId, evidence: input.evidenceReference });
    });
    return { ok: true };
  }

  async reviewTask(actor: Actor, code: string, q: z.infer<typeof PeriodQuery>) {
    await this.period(actor, q);
    const [task] = await this.db.query('SELECT * FROM close_tasks WHERE period_id = ? AND template_code = ?', [q.periodId, code]);
    if (!task?.prepared_by) throw new ConflictException('This task has not been prepared.');
    if (task.prepared_by === actor.id) throw new ForbiddenException('Sign-off needs a second person.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE close_tasks SET reviewed_by = ?, reviewed_at = ? WHERE id = ?', [actor.id, timestamp(), task.id]);
      await audit(tx, actor, 'close.task_reviewed', 'close_task', code, { periodId: q.periodId });
    });
    return { ok: true };
  }

  async substantiate(actor: Actor, input: z.infer<typeof SubstantiationBody>) {
    await this.period(actor, input);
    if (!(await this.db.query('SELECT id FROM accounts WHERE id = ? AND tenant_id = ?', [input.accountId, actor.tenantId])).length) throw new NotFoundException('Account not found.');
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO account_substantiations (id, tenant_id, entity_id, period_id, account_id, supported_balance, evidence_reference, prepared_by, prepared_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE supported_balance = VALUES(supported_balance), evidence_reference = VALUES(evidence_reference), prepared_by = VALUES(prepared_by), prepared_at = VALUES(prepared_at), reviewed_by = NULL, reviewed_at = NULL`,
        [crypto.randomUUID(), actor.tenantId, input.entityId, input.periodId, input.accountId, input.supportedBalance, input.evidenceReference, actor.id, timestamp()],
      );
      await audit(tx, actor, 'close.account_substantiated', 'account', input.accountId, input);
    });
    return { ok: true };
  }

  async reviewSubstantiation(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT * FROM account_substantiations WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Substantiation not found.');
    if (row.prepared_by === actor.id) throw new ForbiddenException('Sign-off needs a second person.');
    await this.db.run('UPDATE account_substantiations SET reviewed_by = ?, reviewed_at = ? WHERE id = ?', [actor.id, timestamp(), id]);
    await audit(this.db, actor, 'close.substantiation_reviewed', 'account', row.account_id);
    return { ok: true };
  }

  // ---- Audit ----

  async engagementOptions() {
    const [types, severities] = await Promise.all([this.db.query('SELECT code, label FROM audit_engagement_types ORDER BY sort_order'), this.db.query('SELECT code, label, tone FROM finding_severities ORDER BY sort_order')]);
    return { types, severities };
  }

  async engagements(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT e.*, t.label AS type_label, (SELECT COUNT(*) FROM audit_findings f WHERE f.engagement_id = e.id AND f.closed_at IS NULL) AS open_findings
       FROM audit_engagements e JOIN audit_engagement_types t ON t.code = e.type_code WHERE e.tenant_id = ? AND e.entity_id = ? ORDER BY e.is_open DESC, e.period_to DESC`, [actor.tenantId, entityId],
    );
    return rows.map((r) => ({ ...r, is_open: Boolean(r.is_open), open_findings: Number(r.open_findings) }));
  }

  private async engagement(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT * FROM audit_engagements WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Engagement not found.');
    return row;
  }

  async createEngagement(actor: Actor, input: z.infer<typeof EngagementBody>) {
    await loadEntity(this.db, actor, input.entityId);
    if (input.periodTo < input.periodFrom) throw new UnprocessableEntityException('The period ends before it starts.');
    if ((await this.db.query('SELECT id FROM audit_engagements WHERE entity_id = ? AND code = ?', [input.entityId, input.code])).length) throw new ConflictException(`${input.code} already exists.`);
    if (!(await this.db.query('SELECT code FROM audit_engagement_types WHERE code = ?', [input.typeCode])).length) throw new UnprocessableEntityException('Unknown engagement type.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO audit_engagements (id, tenant_id, entity_id, code, name, type_code, period_from, period_to, lead_name, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.code, input.name, input.typeCode, input.periodFrom, input.periodTo, input.leadName ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'audit.engagement_created', 'audit_engagement', id, input);
    });
    return { id };
  }

  async engagementDetail(actor: Actor, id: string) {
    const engagement = await this.engagement(actor, id);
    const [findings, papers, samples] = await Promise.all([
      this.db.query(`SELECT f.*, s.label AS severity, s.tone FROM audit_findings f JOIN finding_severities s ON s.code = f.severity_code WHERE f.engagement_id = ? ORDER BY f.closed_at IS NULL DESC, s.sort_order DESC`, [id]),
      this.db.query('SELECT w.id, w.title, w.evidence_reference, w.created_at, u.name AS created_by_name FROM audit_workpapers w JOIN users u ON u.id = w.created_by WHERE w.engagement_id = ? ORDER BY w.created_at', [id]),
      this.db.query('SELECT s.id, s.seed, s.method, s.population_size, s.journal_ids, s.created_at, u.name AS created_by_name FROM audit_samples s JOIN users u ON u.id = s.created_by WHERE s.engagement_id = ? ORDER BY s.created_at DESC', [id]),
    ]);
    const sampled = await Promise.all(samples.map(async (s) => {
      const ids: string[] = JSON.parse(s.journal_ids);
      const journals = ids.length ? await this.db.query('SELECT id, number, journal_date, narration, status FROM journals WHERE id IN (?) AND tenant_id = ?', [ids, actor.tenantId]) : [];
      return { ...s, journal_ids: undefined, journals };
    }));
    return { ...engagement, is_open: Boolean(engagement.is_open), findings, workpapers: papers, samples: sampled };
  }

  /** Draws from real posted journals in the engagement period. The seed and method are stored, so the selection can be repeated. */
  async sample(actor: Actor, id: string, input: z.infer<typeof SampleBody>) {
    const engagement = await this.engagement(actor, id);
    const population = await this.db.query(
      `SELECT id FROM journals WHERE tenant_id = ? AND entity_id = ? AND status = 'POSTED' AND journal_date BETWEEN ? AND ?`, [actor.tenantId, engagement.entity_id, engagement.period_from, engagement.period_to],
    );
    if (!population.length) throw new UnprocessableEntityException('No posted journals fall in this period.');
    const drawn = await this.calc.call('/v1/assurance/sample', { population: population.map((p) => p.id), size: input.size, seed: input.seed });
    const sampleId = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO audit_samples (id, engagement_id, seed, method, population_size, journal_ids, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [sampleId, id, input.seed, drawn.method, drawn.population_size, JSON.stringify(drawn.selected), actor.id, timestamp()],
      );
      await audit(tx, actor, 'audit.sample_drawn', 'audit_engagement', id, { seed: input.seed, size: input.size, population: drawn.population_size });
    });
    return { id: sampleId, selected: drawn.selected };
  }

  async addFinding(actor: Actor, id: string, input: z.infer<typeof FindingBody>) {
    await this.engagement(actor, id);
    if (!(await this.db.query('SELECT code FROM finding_severities WHERE code = ?', [input.severityCode])).length) throw new UnprocessableEntityException('Unknown severity.');
    const findingId = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO audit_findings (id, engagement_id, title, detail, severity_code, corrective_action, action_owner, due_on, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [findingId, id, input.title, input.detail, input.severityCode, input.correctiveAction ?? null, input.actionOwner ?? null, input.dueOn ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'audit.finding_recorded', 'audit_engagement', id, { title: input.title, severity: input.severityCode });
    });
    return { id: findingId };
  }

  async closeFinding(actor: Actor, findingId: string) {
    const [finding] = await this.db.query('SELECT * FROM audit_findings WHERE id = ?', [findingId]);
    if (!finding) throw new NotFoundException('Finding not found.');
    await this.engagement(actor, finding.engagement_id).catch(() => { throw new NotFoundException('Finding not found.'); });
    if (finding.created_by === actor.id) throw new ForbiddenException('Closing a finding needs a second person.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE audit_findings SET closed_at = ?, closed_by = ? WHERE id = ? AND closed_at IS NULL', [timestamp(), actor.id, findingId]);
      await audit(tx, actor, 'audit.finding_closed', 'audit_engagement', finding.engagement_id, { title: finding.title });
    });
    return { ok: true };
  }

  async addWorkpaper(actor: Actor, id: string, input: z.infer<typeof WorkpaperBody>) {
    await this.engagement(actor, id);
    const paperId = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO audit_workpapers (id, engagement_id, title, evidence_reference, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', [paperId, id, input.title, input.evidenceReference, actor.id, timestamp()]);
      await audit(tx, actor, 'audit.workpaper_added', 'audit_engagement', id, input);
    });
    return { id: paperId };
  }

  /** One period's evidence in one read: what was signed off, what remains open, and what the auditors found. */
  async evidence(actor: Actor, q: z.infer<typeof PeriodQuery>) {
    const period = await this.period(actor, q);
    const [close, journals, findings] = await Promise.all([
      this.closeChecklist(actor, q),
      this.db.query(`SELECT status, COUNT(*) AS n FROM journals WHERE tenant_id = ? AND entity_id = ? AND period_id = ? GROUP BY status`, [actor.tenantId, q.entityId, q.periodId]),
      this.db.query(
        `SELECT f.title, s.label AS severity, f.closed_at FROM audit_findings f JOIN finding_severities s ON s.code = f.severity_code JOIN audit_engagements e ON e.id = f.engagement_id
         WHERE e.entity_id = ? AND e.period_from <= ? AND e.period_to >= ?`, [q.entityId, period.end_date, period.start_date],
      ),
    ]);
    return {
      period: period.name, status: period.status, tasks_total: close.tasks.length, tasks_prepared: close.tasks.filter((t: any) => t.prepared_by).length, tasks_reviewed: close.tasks.filter((t: any) => t.reviewed_by).length,
      accounts_unsupported: close.unsupported, journals: journals.map((j) => ({ status: j.status, count: Number(j.n) })), findings,
    };
  }

  // ---- Compliance ----

  async obligations(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    let [rows, history, frequencies] = await Promise.all([
      this.db.query(
        `SELECT o.*, j.name AS jurisdiction, f.label AS frequency FROM compliance_obligations o JOIN jurisdictions j ON j.code = o.jurisdiction_code JOIN payment_frequencies f ON f.code = o.frequency_code
         WHERE o.tenant_id = ? AND o.entity_id = ? AND o.is_active = 1 ORDER BY o.next_due_on`, [actor.tenantId, entityId],
      ),
      this.db.query(
        `SELECT c.id, c.obligation_id, o.title, c.due_on, c.completed_on, c.evidence_reference, u.name AS completed_by_name FROM compliance_completions c JOIN compliance_obligations o ON o.id = c.obligation_id
         JOIN users u ON u.id = c.completed_by WHERE o.tenant_id = ? AND o.entity_id = ? ORDER BY c.created_at DESC LIMIT 50`, [actor.tenantId, entityId],
      ),
      this.db.query('SELECT code, label FROM payment_frequencies ORDER BY sort_order'),
    ]);
    return { rows: rows.map((r) => ({ ...r, is_regulatory_report: Boolean(r.is_regulatory_report) })), history, frequencies };
  }

  async createObligation(actor: Actor, input: z.infer<typeof ObligationBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const id = crypto.randomUUID();
    try {
      await this.db.tx(async (tx) => {
        await tx.run(
          `INSERT INTO compliance_obligations (id, tenant_id, entity_id, title, jurisdiction_code, authority, is_regulatory_report, frequency_code, next_due_on, owner_name, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, actor.tenantId, input.entityId, input.title, input.jurisdictionCode, input.authority ?? null, input.isRegulatoryReport, input.frequencyCode, input.nextDueOn, input.ownerName ?? null, actor.id, timestamp()],
        );
        await audit(tx, actor, 'compliance.obligation_created', 'compliance_obligation', id, input);
      });
    } catch (error: any) {
      if (error?.code === 'ER_NO_REFERENCED_ROW_2') throw new UnprocessableEntityException('Unknown jurisdiction or frequency.');
      throw error;
    }
    return { id };
  }

  async completeObligation(actor: Actor, id: string, input: z.infer<typeof CompleteBody>) {
    const [row] = await this.db.query(`SELECT o.*, f.months FROM compliance_obligations o JOIN payment_frequencies f ON f.code = o.frequency_code WHERE o.id = ? AND o.tenant_id = ?`, [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Obligation not found.');
    const next = addMonths(row.next_due_on, Number(row.months));
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO compliance_completions (id, obligation_id, due_on, completed_on, evidence_reference, completed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [crypto.randomUUID(), id, row.next_due_on, input.completedOn, input.evidenceReference, actor.id, timestamp()]);
      await tx.run('UPDATE compliance_obligations SET next_due_on = ? WHERE id = ?', [next, id]);
      await audit(tx, actor, 'compliance.completed', 'compliance_obligation', id, { due: row.next_due_on, next });
    });
    return { next_due_on: next };
  }

  // ---- Recurring journals ----

  async templates(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT t.id, t.name, t.narration, t.frequency_code, f.label AS frequency, t.next_run_on, t.ends_on, t.lines_json, t.is_active FROM journal_templates t JOIN payment_frequencies f ON f.code = t.frequency_code
       WHERE t.tenant_id = ? AND t.entity_id = ? ORDER BY t.next_run_on`, [actor.tenantId, entityId],
    );
    return rows.map(({ lines_json: lines, ...r }) => ({ ...r, is_active: Boolean(r.is_active), lines: JSON.parse(lines) }));
  }

  async createTemplate(actor: Actor, input: z.infer<typeof TemplateBody>) {
    await loadEntity(this.db, actor, input.entityId);
    if ((await this.db.query('SELECT id FROM journal_templates WHERE entity_id = ? AND name = ?', [input.entityId, input.name])).length) throw new ConflictException(`${input.name} already exists.`);
    if (!(await this.db.query('SELECT code FROM payment_frequencies WHERE code = ?', [input.frequencyCode])).length) throw new UnprocessableEntityException('Unknown frequency.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO journal_templates (id, tenant_id, entity_id, name, narration, frequency_code, next_run_on, ends_on, lines_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.name, input.narration, input.frequencyCode, input.nextRunOn, input.endsOn ?? null, JSON.stringify(input.lines), actor.id, timestamp()],
      );
      await audit(tx, actor, 'journal_template.created', 'journal_template', id, { name: input.name });
    });
    return { id };
  }

  /** Runs through the normal journal path, so the same balance, control-account and maker-checker rules apply. */
  async runTemplate(actor: Actor, id: string) {
    const [row] = await this.db.query(`SELECT t.*, f.months FROM journal_templates t JOIN payment_frequencies f ON f.code = t.frequency_code WHERE t.id = ? AND t.tenant_id = ?`, [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Recurring journal not found.');
    if (!row.is_active) throw new ConflictException('This recurring journal has been stopped.');
    const entity = await loadEntity(this.db, actor, row.entity_id);
    const lines = JSON.parse(row.lines_json).map((l: any) => ({ ...l, currency: entity.functional_currency }));
    const journal = await this.journals.create(actor, JournalBody.parse({ entityId: row.entity_id, journalDate: row.next_run_on, reference: 'RECURRING', narration: row.narration, lines }));
    await this.journals.submit(actor, journal.id);
    const next = addMonths(row.next_run_on, Number(row.months));
    const finished = row.ends_on && next > row.ends_on;
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE journal_templates SET next_run_on = ?, is_active = ? WHERE id = ?', [next, !finished, id]);
      await audit(tx, actor, 'journal_template.run', 'journal_template', id, { journalId: journal.id, date: row.next_run_on });
    });
    return { journal_id: journal.id, next_run_on: next };
  }

  async stopTemplate(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT entity_id FROM journal_templates WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Recurring journal not found.');
    await this.db.run('UPDATE journal_templates SET is_active = 0 WHERE id = ?', [id]);
    await audit(this.db, actor, 'journal_template.stopped', 'journal_template', id);
    return { ok: true };
  }

  private async statementMetrics(actor: Actor, entityId: string, range: { from: string; to: string }, label: string, scheduledRepay: number | null) {
    const signed = (r: any) => (r.normal_side === 'CREDIT' ? Number(r.credit) - Number(r.debit) : Number(r.debit) - Number(r.credit));
    const [plRows, bsRows, [repaid]] = await Promise.all([
      ledgerBalances(this.db, actor.tenantId, entityId, range),
      ledgerBalances(this.db, actor.tenantId, entityId, { to: range.to }),
      this.db.query(
        `SELECT COALESCE(SUM(CASE WHEN kind = 'REPAYMENT' AND status = 'POSTED' AND txn_date BETWEEN ? AND ? THEN principal END), 0) AS total, COUNT(*) AS records
         FROM debt_transactions WHERE entity_id = ?`,
        [range.from, range.to, entityId],
      ),
    ]);
    const sumPl = (sec: string) => plRows.filter((r) => r.statement === 'PL' && r.section === sec).reduce((s, r) => s + signed(r), 0);
    const sumSub = (...subs: string[]) => bsRows.filter((r) => subs.includes(r.subtype)).reduce((s, r) => s + signed(r), 0);
    const rev = sumPl('REVENUE');
    const cogs = sumPl('COGS');
    const opex = sumPl('OPEX');
    const dep = sumPl('DEPRECIATION');
    const otherInc = sumPl('OTHER_INCOME');
    const fin = sumPl('FINANCE_COST');
    const tax = sumPl('TAX');
    const ebit = rev - cogs - opex - dep + otherInc;
    const pbt = ebit - fin;
    const ni = pbt - tax;
    const cash = sumSub('CASH');
    const sti = sumSub('SHORT_TERM_INVESTMENT');
    const ar = sumSub('RECEIVABLES');
    const inv = sumSub('INVENTORY');
    const oca = sumSub('OTHER_CURRENT_ASSET');
    const nca = sumSub('NON_CURRENT_ASSET');
    const ca = cash + sti + ar + inv + oca;
    const ta = ca + nca;
    const ap = sumSub('PAYABLES');
    const cl = ap + sumSub('SHORT_TERM_DEBT', 'OTHER_CURRENT_LIABILITY');
    const ncl = sumSub('LONG_TERM_DEBT', 'OTHER_NON_CURRENT_LIABILITY');
    const debt = bsRows.filter((r) => r.is_debt).reduce((s, r) => s + signed(r), 0);
    const eq = sumSub('EQUITY');
    const principalRepaid = Number(repaid?.records ?? 0) > 0
      ? Number(repaid.total)
      : (scheduledRepay !== null && scheduledRepay > 0 ? scheduledRepay : null);
    return {
      label,
      pbt,
      tax,
      payload: {
        label,
        current_assets: String(ca),
        current_liabilities: String(cl),
        non_current_liabilities: String(ncl),
        total_debt: String(debt),
        total_equity: String(eq),
        total_assets: String(ta),
        revenue: String(rev),
        cogs: String(cogs),
        net_income: String(ni),
        depreciation: String(dep),
        interest_expense: String(fin),
        ebit: String(ebit),
        inventory: String(inv),
        receivables: String(ar),
        payables: String(ap),
        short_term_investments: String(sti),
        investment_income: String(otherInc),
        principal_repaid: principalRepaid !== null ? String(principalRepaid) : null,
        pp_and_e: String(nca),
        cash_and_equivalents: String(cash),
      },
    };
  }

  /** R08: Schedule III Statutory 11 Ratios + >25% Explain Flag & Balance Sheet Abstract */
  async scheduleIii(actor: Actor, q: z.infer<typeof PeriodQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND tenant_id = ? AND entity_id = ?', [q.periodId, actor.tenantId, entity.id]);
    if (!period) throw new NotFoundException('Period not found.');
    const shiftYr = (d: string, yrs: number) => {
      const [y, m, day] = d.split('-').map(Number);
      const last = new Date(Date.UTC(y + yrs, m, 0)).getUTCDate();
      return `${y + yrs}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
    };
    const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const curEnd = String(period.end_date).slice(0, 10);
    const curRange = { from: nextDay(shiftYr(curEnd, -1)), to: curEnd };
    const cmpEnd = shiftYr(curEnd, -1);
    const cmpRange = { from: nextDay(shiftYr(cmpEnd, -1)), to: cmpEnd };
    const preEnd = shiftYr(cmpEnd, -1);
    const preRange = { from: nextDay(shiftYr(preEnd, -1)), to: preEnd };

    const [assump] = await this.db.query('SELECT scheduled_ltd_repayment FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]);
    const schedRepay = assump?.scheduled_ltd_repayment != null ? Number(assump.scheduled_ltd_repayment) : null;

    const [cur, cmp, pre] = await Promise.all([
      this.statementMetrics(actor, entity.id, curRange, period.name, schedRepay),
      this.statementMetrics(actor, entity.id, cmpRange, `Prior (${cmpEnd.slice(0, 4)})`, schedRepay),
      this.statementMetrics(actor, entity.id, preRange, `Opening (${preEnd.slice(0, 4)})`, schedRepay),
    ]);
    const hasPre = Number(pre.payload.total_assets) > 0 || Number(pre.payload.total_equity) > 0;
    const result = await this.calc.call('/v1/assurance/schedule-iii', {
      current: cur.payload,
      comparative: cmp.payload,
      opening_for_comparative: hasPre ? pre.payload : null,
    });
    return { entity: entity.name, currency: entity.functional_currency, period: period.name, ...result };
  }

  /** R07: ISA 320 Audit Materiality & Automated Analytical Findings */
  async auditMateriality(actor: Actor, q: z.infer<typeof PeriodQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND tenant_id = ? AND entity_id = ?', [q.periodId, actor.tenantId, entity.id]);
    if (!period) throw new NotFoundException('Period not found.');
    const shiftYr = (d: string, yrs: number) => {
      const [y, m, day] = d.split('-').map(Number);
      const last = new Date(Date.UTC(y + yrs, m, 0)).getUTCDate();
      return `${y + yrs}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
    };
    const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const curEnd = String(period.end_date).slice(0, 10);
    const curRange = { from: nextDay(shiftYr(curEnd, -1)), to: curEnd };
    const cmpEnd = shiftYr(curEnd, -1);
    const cmpRange = { from: nextDay(shiftYr(cmpEnd, -1)), to: cmpEnd };

    const [[assump], facilities, eclRows] = await Promise.all([
      this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
      this.db.query(`SELECT interest_rate FROM debt_facilities WHERE entity_id = ? AND is_active = 1`, [entity.id]),
      this.db.query(`SELECT required AS ecl FROM ecl_runs WHERE entity_id = ? AND status = 'POSTED' ORDER BY created_at DESC LIMIT 1`, [entity.id]),
    ]);
    const schedRepay = assump?.scheduled_ltd_repayment != null ? Number(assump.scheduled_ltd_repayment) : null;
    const [cur, cmp] = await Promise.all([
      this.statementMetrics(actor, entity.id, curRange, period.name, schedRepay),
      this.statementMetrics(actor, entity.id, cmpRange, `Prior (${cmpEnd.slice(0, 4)})`, schedRepay),
    ]);

    // Benchmarks: the company's own materiality when set, otherwise the platform settings. The engine works out the
    // effective tax rate; without a positive profit before tax the after-tax totals are not stated.
    const setting = async (key: string) => String(await getSetting(this.db, key));
    const eclAmt = eclRows?.[0]?.ecl ?? '0';

    const result = await this.calc.call('/v1/assurance/audit-materiality', {
      profit_before_tax: String(cur.pbt),
      net_income: cur.payload.net_income,
      materiality_pct: assump?.audit_materiality_pct != null ? String(assump.audit_materiality_pct) : await setting('audit_materiality_pct'),
      pm_pct: await setting('audit_performance_materiality_pct'),
      trivial_pct: await setting('audit_trivial_pct'),
      tax_expense: String(cur.tax),
      current_ppe: cur.payload.pp_and_e,
      prior_ppe: cmp.payload.pp_and_e,
      current_debt: cur.payload.total_debt,
      prior_debt: cmp.payload.total_debt,
      facility_rates: facilities.map((f: any) => String(f.interest_rate)),
      prior_depreciation: cmp.payload.depreciation,
      current_depreciation: cur.payload.depreciation,
      depreciation_rate: assump?.forecast_da_rate != null ? String(assump.forecast_da_rate) : null,
      ar_balance: cur.payload.receivables,
      ar_prior: cmp.payload.receivables,
      ar_ecl_provision: String(eclAmt),
      interest_expense: cur.payload.interest_expense,
      sti_balance: cur.payload.short_term_investments,
      sti_income: cur.payload.investment_income,
      sti_yield: assump?.sti_market_yield != null ? String(assump.sti_market_yield) : null,
      minor_units: entity.minor_units,
    });
    return { entity: entity.name, currency: entity.functional_currency, period: period.name, ...result };
  }
}

@Controller('risk')
export class RiskController {
  constructor(@Inject(AssuranceService) private a: AssuranceService) {}

  @Get('register') @RequirePermission('risk.read') risks(@CurrentActor() u: Actor, @Query('entityId') e: string) { return this.a.risks(u, e); }
  @Post('register') @RequirePermission('risk.manage') create(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.createRisk(u, parse(RiskBody, b)); }
  @Patch('register/:id') @RequirePermission('risk.manage') update(@CurrentActor() u: Actor, @Param('id') id: string, @Body() b: unknown) { return this.a.updateRisk(u, id, parse(RiskPatch, b)); }
  @Get('events') @RequirePermission('risk.read') events(@CurrentActor() u: Actor, @Query('entityId') e: string) { return this.a.events(u, e); }
  @Post('events') @RequirePermission('risk.manage') addEvent(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.createEvent(u, parse(EventBody, b)); }
  @Post('events/:id/close') @HttpCode(200) @RequirePermission('risk.manage') closeEvent(@CurrentActor() u: Actor, @Param('id') id: string) { return this.a.closeEvent(u, id); }
  @Get('credit') @RequirePermission('risk.read') credit(@CurrentActor() u: Actor, @Query('entityId') e: string, @Query('asOf') d: string) { return this.a.credit(u, e, parse(isoDate, d)); }
  @Put('credit/rates') @RequirePermission('risk.manage') rates(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.setRates(u, parse(RatesBody, b)); }
  @Post('credit/allowance') @RequirePermission('risk.manage') allowance(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.runEcl(u, parse(EclBody, b)); }
}

@Controller('assurance')
export class AssuranceController {
  constructor(@Inject(AssuranceService) private a: AssuranceService) {}

  @Get('close') @RequirePermission('assurance.read') close(@CurrentActor() u: Actor, @Query() q: unknown) { return this.a.closeChecklist(u, parse(PeriodQuery, q)); }
  @Post('close/tasks/:code/prepare') @HttpCode(200) @RequirePermission('close.manage') prepare(@CurrentActor() u: Actor, @Param('code') c: string, @Query() q: unknown, @Body() b: unknown) { return this.a.prepareTask(u, c, parse(PeriodQuery, q), parse(TaskBody, b)); }
  @Post('close/tasks/:code/review') @HttpCode(200) @RequirePermission('close.manage') review(@CurrentActor() u: Actor, @Param('code') c: string, @Query() q: unknown) { return this.a.reviewTask(u, c, parse(PeriodQuery, q)); }
  @Post('close/substantiation') @HttpCode(200) @RequirePermission('close.manage') substantiate(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.substantiate(u, parse(SubstantiationBody, b)); }
  @Post('close/substantiation/:id/review') @HttpCode(200) @RequirePermission('close.manage') reviewSub(@CurrentActor() u: Actor, @Param('id') id: string) { return this.a.reviewSubstantiation(u, id); }
  @Get('evidence') @RequirePermission('assurance.read') evidence(@CurrentActor() u: Actor, @Query() q: unknown) { return this.a.evidence(u, parse(PeriodQuery, q)); }

  @Get('engagements/options') @RequirePermission('assurance.read') options() { return this.a.engagementOptions(); }
  @Get('engagements') @RequirePermission('assurance.read') engagements(@CurrentActor() u: Actor, @Query('entityId') e: string) { return this.a.engagements(u, e); }
  @Post('engagements') @RequirePermission('audit.record') createEngagement(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.createEngagement(u, parse(EngagementBody, b)); }
  @Get('engagements/:id') @RequirePermission('assurance.read') engagement(@CurrentActor() u: Actor, @Param('id') id: string) { return this.a.engagementDetail(u, id); }
  @Post('engagements/:id/samples') @RequirePermission('audit.record') sample(@CurrentActor() u: Actor, @Param('id') id: string, @Body() b: unknown) { return this.a.sample(u, id, parse(SampleBody, b)); }
  @Post('engagements/:id/findings') @RequirePermission('audit.record') finding(@CurrentActor() u: Actor, @Param('id') id: string, @Body() b: unknown) { return this.a.addFinding(u, id, parse(FindingBody, b)); }
  @Post('engagements/:id/workpapers') @RequirePermission('audit.record') workpaper(@CurrentActor() u: Actor, @Param('id') id: string, @Body() b: unknown) { return this.a.addWorkpaper(u, id, parse(WorkpaperBody, b)); }
  @Post('findings/:id/close') @HttpCode(200) @RequirePermission('audit.record') closeFinding(@CurrentActor() u: Actor, @Param('id') id: string) { return this.a.closeFinding(u, id); }

  @Get('obligations') @RequirePermission('assurance.read') obligations(@CurrentActor() u: Actor, @Query('entityId') e: string) { return this.a.obligations(u, e); }
  @Post('obligations') @RequirePermission('compliance.manage') addObligation(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.createObligation(u, parse(ObligationBody, b)); }
  @Post('obligations/:id/complete') @HttpCode(200) @RequirePermission('compliance.manage') complete(@CurrentActor() u: Actor, @Param('id') id: string, @Body() b: unknown) { return this.a.completeObligation(u, id, parse(CompleteBody, b)); }

  @Get('recurring') @RequirePermission('assurance.read') templates(@CurrentActor() u: Actor, @Query('entityId') e: string) { return this.a.templates(u, e); }
  @Post('recurring') @RequirePermission('compliance.manage') addTemplate(@CurrentActor() u: Actor, @Body() b: unknown) { return this.a.createTemplate(u, parse(TemplateBody, b)); }
  @Get('schedule-iii') @RequirePermission('assurance.read') scheduleIii(@CurrentActor() u: Actor, @Query() q: unknown) { return this.a.scheduleIii(u, parse(PeriodQuery, q)); }
  @Get('audit-materiality') @RequirePermission('assurance.read') auditMateriality(@CurrentActor() u: Actor, @Query() q: unknown) { return this.a.auditMateriality(u, parse(PeriodQuery, q)); }
  @Post('recurring/:id/run') @HttpCode(200) @RequirePermission('compliance.manage') run(@CurrentActor() u: Actor, @Param('id') id: string) { return this.a.runTemplate(u, id); }
  @Delete('recurring/:id') @RequirePermission('compliance.manage') stop(@CurrentActor() u: Actor, @Param('id') id: string) { return this.a.stopTemplate(u, id); }
}
