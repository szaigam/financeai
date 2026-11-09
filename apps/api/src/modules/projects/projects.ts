import {
  Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity, nextSequence } from '../../ledger/entities.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';

const percent = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/);
const Budget = z.object({ classCode: z.string().min(1), amount });
const ProjectBody = z.object({
  entityId: z.string().min(1),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  customerId: z.string().optional().nullable(),
  status: z.string().default('PLANNED'),
  startDate: isoDate,
  endDate: isoDate.optional().nullable(),
  budgetRevenue: amount.default('0'),
  budgets: z.array(Budget).max(32).default([]),
});
const ProjectPatch = patchOf(ProjectBody.omit({ entityId: true, code: true }));
const ContractBody = z.object({
  reference: z.string().min(1).max(64),
  contractValue: amount,
  methodCode: z.string().min(1),
  estimatedTotalCost: amount.optional().nullable(),
  revenueAccountId: z.string().optional().nullable(),
});
const RecognitionBody = z.object({ periodId: z.string().min(1), surveyedPercent: percent.optional().nullable() });
const AllocationBody = z.object({
  entityId: z.string().min(1),
  typeCode: z.string().min(1),
  date: isoDate,
  narration: z.string().min(1).max(255),
  pool: amount.optional().nullable(),
  lines: z.array(z.object({
    projectId: z.string().min(1),
    resource: z.string().max(120).optional().nullable(),
    quantity: amount.optional().nullable(),
    unitRate: amount.optional().nullable(),
    weight: amount.optional().nullable(),
  })).min(1).max(200),
});
const ClassMapBody = z.object({ accountId: z.string().min(1), classCode: z.string().min(1) });
const AsOf = z.object({ entityId: z.string().min(1), asOf: isoDate });

const LEDGER_LIVE = `j.status IN ('POSTED','REVERSED')`;

@Injectable()
export class ProjectsService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  async options() {
    const [statuses, classes, methods, allocationTypes, warningPercent] = await Promise.all([
      this.db.query('SELECT code, label, accepts_postings FROM project_statuses ORDER BY sort_order'),
      this.db.query('SELECT code, label, is_direct, is_default FROM project_cost_classes ORDER BY sort_order'),
      this.db.query('SELECT code, label, needs_estimate, needs_percent FROM completion_methods ORDER BY sort_order'),
      this.db.query('SELECT code, label, basis FROM project_allocation_types ORDER BY sort_order'),
      getSetting(this.db, 'project_overrun_warning_percent'),
    ]);
    return { statuses, classes, methods, allocationTypes, warningPercent: String(warningPercent) };
  }

  /** Everything below reads tagged ledger lines, so job cost cannot drift from the ledger. */
  private async actuals(entityId: string, asOf?: string, projectId?: string) {
    return this.db.query(
      `SELECT p.id AS project_id, s.account_type, COALESCE(pc.class_code, (SELECT code FROM project_cost_classes WHERE is_default = 1 LIMIT 1)) AS class_code,
         SUM(l.base_debit - l.base_credit) AS net_debit
       FROM projects p
       JOIN journal_line_dimensions ld ON ld.dimension_id = p.dimension_id
       JOIN journal_lines l ON l.id = ld.line_id
       JOIN journals j ON j.id = l.journal_id AND j.entity_id = p.entity_id AND ${LEDGER_LIVE}
       JOIN accounts a ON a.id = l.account_id
       JOIN account_subtypes s ON s.code = a.subtype AND s.account_type IN ('REVENUE','EXPENSE')
       LEFT JOIN project_account_classes pc ON pc.tenant_id = p.tenant_id AND pc.account_id = a.id
       WHERE p.entity_id = ? ${asOf ? 'AND j.journal_date <= ?' : ''} ${projectId ? 'AND p.id = ?' : ''}
       GROUP BY p.id, s.account_type, class_code`,
      [entityId, ...(asOf ? [asOf] : []), ...(projectId ? [projectId] : [])],
    );
  }

  private async profitability(entityId: string, projects: any[], asOf?: string, projectId?: string) {
    const [classes, actuals, warning] = await Promise.all([
      this.db.query('SELECT code, label, is_direct FROM project_cost_classes ORDER BY sort_order'),
      this.actuals(entityId, asOf, projectId),
      getSetting(this.db, 'project_overrun_warning_percent'),
    ]);
    const ids = projects.map((p) => p.id);
    const budgets = ids.length
      ? await this.db.query(`SELECT project_id, class_code, amount FROM project_budgets WHERE project_id IN (${ids.map(() => '?').join(',')})`, ids)
      : [];
    const figures = await this.calc.call('/v1/projects/profitability', {
      warning_percent: String(warning),
      rows: await Promise.all(projects.map(async (p) => {
        const revenue = actuals.filter((a) => a.project_id === p.id && a.account_type === 'REVENUE').map((a) => a.net_debit);
        return {
          id: p.id, budget_revenue: p.budget_revenue,
          revenue: await this.negatedSum(revenue),
          classes: classes.map((c) => ({
            code: c.code, label: c.label, is_direct: Boolean(c.is_direct),
            budget: budgets.find((b) => b.project_id === p.id && b.class_code === c.code)?.amount ?? '0',
            actual: actuals.find((a) => a.project_id === p.id && a.account_type === 'EXPENSE' && a.class_code === c.code)?.net_debit ?? '0',
          })),
        };
      })),
    });
    return figures;
  }

  /** Revenue arrives split by class; its credit balance is summed in SQL rather than here. */
  private async negatedSum(values: string[]) {
    if (!values.length) return '0';
    const [row] = await this.db.query(`SELECT 0 - (${values.map(() => 'CAST(? AS DECIMAL(19,4))').join(' + ')}) AS total`, values);
    return String(row.total);
  }

  async list(actor: Actor, entityId: string, asOf?: string) {
    await loadEntity(this.db, actor, entityId);
    const projects = await this.db.query(
      `SELECT p.*, c.name AS customer_name, s.label AS status_label, k.id AS contract_id, k.contract_value
       FROM projects p JOIN project_statuses s ON s.code = p.status
       LEFT JOIN parties c ON c.id = p.customer_id LEFT JOIN project_contracts k ON k.project_id = p.id
       WHERE p.entity_id = ? ORDER BY p.code`,
      [entityId],
    );
    const figures = await this.profitability(entityId, projects, asOf);
    return { ...figures, rows: projects.map((p) => ({ ...p, ...figures.rows.find((r: any) => r.id === p.id) })) };
  }

  private async load(actor: Actor, id: string) {
    const [project] = await this.db.query(
      `SELECT p.*, c.name AS customer_name, s.label AS status_label, s.accepts_postings, d.code AS dimension_code
       FROM projects p JOIN project_statuses s ON s.code = p.status JOIN dimensions d ON d.id = p.dimension_id
       LEFT JOIN parties c ON c.id = p.customer_id WHERE p.id = ? AND p.tenant_id = ?`,
      [id, actor.tenantId],
    );
    if (!project || !canAccessEntity(actor, project.entity_id)) throw new NotFoundException('Project not found.');
    return project;
  }

  private async checkReferences(actor: Actor, input: { customerId?: string | null; status?: string; budgets?: { classCode: string }[] }) {
    if (input.customerId) {
      const [party] = await this.db.query(`SELECT id FROM parties WHERE id = ? AND tenant_id = ? AND ledger_code = 'AR' AND is_active = 1`, [input.customerId, actor.tenantId]);
      if (!party) throw new UnprocessableEntityException('This customer is not available.');
    }
    if (input.status) {
      const [status] = await this.db.query('SELECT code FROM project_statuses WHERE code = ?', [input.status]);
      if (!status) throw new UnprocessableEntityException('Unknown project status.');
    }
    const classes = await this.db.query('SELECT code FROM project_cost_classes');
    for (const budget of input.budgets ?? []) {
      if (!classes.some((c) => c.code === budget.classCode)) throw new UnprocessableEntityException('Unknown cost class.');
    }
  }

  private async saveBudgets(tx: Queryable, id: string, budgets: z.infer<typeof Budget>[]) {
    await tx.run('DELETE FROM project_budgets WHERE project_id = ?', [id]);
    for (const b of budgets) await tx.run('INSERT INTO project_budgets (project_id, class_code, amount) VALUES (?, ?, ?)', [id, b.classCode, b.amount]);
  }

  /** The project is one value of the PROJECT dimension, so documents, expenses and journals tag it with no extra field. */
  async create(actor: Actor, input: z.infer<typeof ProjectBody>) {
    await loadEntity(this.db, actor, input.entityId);
    await this.checkReferences(actor, input);
    const [taken] = await this.db.query('SELECT id FROM projects WHERE tenant_id = ? AND code = ?', [actor.tenantId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      const [dimension] = await tx.query(`SELECT id FROM dimensions WHERE tenant_id = ? AND type_code = 'PROJECT' AND code = ?`, [actor.tenantId, input.code]);
      const dimensionId = dimension?.id ?? crypto.randomUUID();
      if (!dimension) {
        await tx.run(`INSERT INTO dimensions (id, tenant_id, type_code, code, name, created_at) VALUES (?, ?, 'PROJECT', ?, ?, ?)`, [dimensionId, actor.tenantId, input.code, input.name, timestamp()]);
      }
      await tx.run(
        `INSERT INTO projects (id, tenant_id, entity_id, code, name, customer_id, dimension_id, status, start_date, end_date, budget_revenue, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.code, input.name, input.customerId ?? null, dimensionId, input.status, input.startDate, input.endDate ?? null, input.budgetRevenue, actor.id, timestamp()],
      );
      await this.saveBudgets(tx, id, input.budgets);
      await audit(tx, actor, 'project.created', 'project', id, { code: input.code, budgets: input.budgets });
    });
    return { id };
  }

  async update(actor: Actor, id: string, input: z.infer<typeof ProjectPatch>) {
    const project = await this.load(actor, id);
    await this.checkReferences(actor, input);
    const status = input.status ?? project.status;
    const [next] = await this.db.query('SELECT accepts_postings FROM project_statuses WHERE code = ?', [status]);
    if (!next.accepts_postings) {
      const [pending] = await this.db.query(
        `SELECT 1 AS found FROM revenue_recognitions r JOIN project_contracts c ON c.id = r.contract_id WHERE c.project_id = ? AND r.status = 'SUBMITTED'
         UNION ALL SELECT 1 FROM project_allocation_lines l JOIN project_allocations a ON a.id = l.allocation_id WHERE l.project_id = ? AND a.status = 'SUBMITTED' LIMIT 1`,
        [id, id],
      );
      if (pending) throw new ConflictException('This project has entries awaiting approval.');
    }
    const endDate = input.endDate === undefined ? project.end_date : input.endDate;
    const startDate = input.startDate ?? project.start_date;
    if (endDate && endDate < startDate) throw new UnprocessableEntityException('The end date cannot be before the start date.');
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE projects SET name = ?, customer_id = ?, status = ?, start_date = ?, end_date = ?, budget_revenue = ? WHERE id = ?',
        [input.name ?? project.name, input.customerId === undefined ? project.customer_id : input.customerId, status, startDate, endDate, input.budgetRevenue ?? project.budget_revenue, id],
      );
      if (input.budgets) await this.saveBudgets(tx, id, input.budgets);
      // A closed project's tag stops being offered and is refused on new journals.
      await tx.run('UPDATE dimensions SET is_active = ?, name = ? WHERE id = ?', [next.accepts_postings, input.name ?? project.name, project.dimension_id]);
      await audit(tx, actor, 'project.updated', 'project', id, input);
    });
    return { ok: true };
  }

  private async contractOf(projectId: string) {
    const [contract] = await this.db.query(
      `SELECT c.*, m.label AS method_label, m.needs_estimate, m.needs_percent, a.code AS revenue_account_code, a.name AS revenue_account_name
       FROM project_contracts c JOIN completion_methods m ON m.code = c.method_code JOIN accounts a ON a.id = c.revenue_account_id WHERE c.project_id = ?`,
      [projectId],
    );
    return contract ?? null;
  }

  private async cashFlow(project: any) {
    const documents = await this.db.query(
      `SELECT DATE_FORMAT(p.payment_date, '%Y-%m') AS month, p.ledger_code AS source, IF(p.ledger_code = 'AR', 1, -1) AS direction, a.base_amount AS amount,
         (SELECT SUM(l.amount) FROM document_lines l JOIN document_line_dimensions t ON t.line_id = l.id WHERE l.document_id = d.id AND t.dimension_id = ?) AS tagged,
         (SELECT SUM(l.amount) FROM document_lines l WHERE l.document_id = d.id) AS whole
       FROM payment_allocations a JOIN payments p ON p.id = a.payment_id JOIN documents d ON d.id = a.document_id
       WHERE p.entity_id = ? AND p.status = 'POSTED'
         AND EXISTS (SELECT 1 FROM document_lines l JOIN document_line_dimensions t ON t.line_id = l.id WHERE l.document_id = d.id AND t.dimension_id = ?)`,
      [project.dimension_id, project.entity_id, project.dimension_id],
    );
    const expenses = await this.db.query(
      `SELECT DATE_FORMAT(j.journal_date, '%Y-%m') AS month, 'EXPENSE' AS source, -1 AS direction, c.base_total AS amount,
         SUM(l.amount) AS tagged, c.total AS whole
       FROM expense_claims c JOIN journals j ON j.id = c.payment_journal_id
       JOIN expense_lines l ON l.claim_id = c.id JOIN expense_line_dimensions t ON t.line_id = l.id
       WHERE c.entity_id = ? AND c.status = 'PAID' AND t.dimension_id = ?
       GROUP BY c.id, j.journal_date, c.base_total, c.total`,
      [project.entity_id, project.dimension_id],
    );
    const direct = await this.db.query(
      `SELECT DATE_FORMAT(j.journal_date, '%Y-%m') AS month, 'JOURNAL' AS source, 1 AS direction, SUM(l.base_credit - l.base_debit) AS amount
       FROM journals j JOIN journal_lines l ON l.journal_id = j.id
       JOIN journal_line_dimensions t ON t.line_id = l.id AND t.dimension_id = ?
       JOIN accounts a ON a.id = l.account_id
       WHERE j.entity_id = ? AND ${LEDGER_LIVE} AND j.source NOT IN ('AR','AP','EXPENSE') AND a.subtype <> 'CASH'
         AND EXISTS (SELECT 1 FROM journal_lines x JOIN accounts y ON y.id = x.account_id WHERE x.journal_id = j.id AND y.subtype = 'CASH')
       GROUP BY month`,
      [project.dimension_id, project.entity_id],
    );
    return this.calc.call('/v1/projects/cash-flow', { rows: [...documents, ...expenses, ...direct].map((r) => ({ ...r, direction: Number(r.direction) })) });
  }

  async get(actor: Actor, id: string, asOf?: string) {
    const project = await this.load(actor, id);
    const figures = await this.profitability(project.entity_id, [project], asOf, id);
    const [budgets, recognitions, allocations, ledger, contract, cashFlow] = await Promise.all([
      this.db.query('SELECT class_code, amount FROM project_budgets WHERE project_id = ?', [id]),
      this.db.query(
        `SELECT r.*, p.name AS period FROM revenue_recognitions r JOIN project_contracts c ON c.id = r.contract_id JOIN accounting_periods p ON p.id = r.period_id
         WHERE c.project_id = ? ORDER BY p.start_date DESC, r.created_at DESC`, [id],
      ),
      this.db.query(
        `SELECT l.id, l.resource, l.quantity, l.unit_rate, l.weight, l.amount, a.number, a.allocation_date, a.status, a.narration, a.type_code, t.label AS type_label
         FROM project_allocation_lines l JOIN project_allocations a ON a.id = l.allocation_id JOIN project_allocation_types t ON t.code = a.type_code
         WHERE l.project_id = ? ORDER BY a.allocation_date DESC, a.created_at DESC LIMIT 200`, [id],
      ),
      this.db.query(
        `SELECT j.id AS journal_id, j.number, j.journal_date, j.source, j.status, a.code AS account_code, a.name AS account_name, l.description, l.base_debit, l.base_credit
         FROM journal_line_dimensions t JOIN journal_lines l ON l.id = t.line_id JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
         WHERE t.dimension_id = ? AND j.entity_id = ? AND ${LEDGER_LIVE} ORDER BY j.journal_date DESC, j.number DESC LIMIT 200`,
        [project.dimension_id, project.entity_id],
      ),
      this.contractOf(id),
      this.cashFlow(project),
    ]);
    return { ...project, ...figures.rows[0], budgets, contract, recognitions, allocations, ledger, cash_flow: cashFlow };
  }

  async saveContract(actor: Actor, projectId: string, input: z.infer<typeof ContractBody>) {
    const project = await this.load(actor, projectId);
    if (!project.customer_id) throw new UnprocessableEntityException('Set the customer on the project first.');
    const [method] = await this.db.query('SELECT * FROM completion_methods WHERE code = ?', [input.methodCode]);
    if (!method) throw new UnprocessableEntityException('Unknown completion method.');
    if (method.needs_estimate && !(Number(input.estimatedTotalCost) > 0)) throw new UnprocessableEntityException('This method needs an estimated total cost above zero.');
    if (!(Number(input.contractValue) > 0)) throw new UnprocessableEntityException('The contract value must be above zero.');
    const revenueAccount = input.revenueAccountId || await controlAccount(this.db, actor.tenantId, 'CONTRACT_REVENUE');
    const [account] = await this.db.query(
      `SELECT a.id FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.id = ? AND a.tenant_id = ? AND a.is_active = 1 AND s.account_type = 'REVENUE'`,
      [revenueAccount, actor.tenantId],
    );
    if (!account) throw new UnprocessableEntityException('Choose an active revenue account.');
    const current = await this.contractOf(projectId);
    if (current && current.method_code !== input.methodCode) {
      const [used] = await this.db.query(`SELECT id FROM revenue_recognitions WHERE contract_id = ? AND status IN ('SUBMITTED','POSTED') LIMIT 1`, [current.id]);
      if (used) throw new ConflictException('The completion method cannot change once revenue has been recognised.');
    }
    const id = current?.id ?? crypto.randomUUID();
    await this.db.tx(async (tx) => {
      if (current) {
        await tx.run(
          'UPDATE project_contracts SET reference = ?, contract_value = ?, method_code = ?, estimated_total_cost = ?, revenue_account_id = ? WHERE id = ?',
          [input.reference, input.contractValue, input.methodCode, input.estimatedTotalCost ?? null, revenueAccount, id],
        );
      } else {
        await tx.run(
          `INSERT INTO project_contracts (id, tenant_id, entity_id, project_id, reference, contract_value, method_code, estimated_total_cost, revenue_account_id, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, actor.tenantId, project.entity_id, projectId, input.reference, input.contractValue, input.methodCode, input.estimatedTotalCost ?? null, revenueAccount, actor.id, timestamp()],
        );
      }
      await audit(tx, actor, current ? 'project.contract_updated' : 'project.contract_created', 'project_contract', id, input);
    });
    return { id };
  }

  private async recognitionScope(actor: Actor, projectId: string, input: z.infer<typeof RecognitionBody>) {
    const project = await this.load(actor, projectId);
    const contract = await this.contractOf(projectId);
    if (!contract) throw new UnprocessableEntityException('This project has no contract.');
    const entity = await loadEntity(this.db, actor, project.entity_id);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND entity_id = ?', [input.periodId, project.entity_id]);
    if (!period) throw new NotFoundException('Period not found.');
    const actuals = await this.actuals(project.entity_id, period.end_date, projectId);
    const [balances] = await this.db.query(
      `SELECT COALESCE(SUM(l.base_debit - l.base_credit), 0) AS balance FROM journal_line_dimensions t JOIN journal_lines l ON l.id = t.line_id
       JOIN journals j ON j.id = l.journal_id
       WHERE t.dimension_id = ? AND j.entity_id = ? AND ${LEDGER_LIVE} AND j.journal_date <= ? AND l.account_id = ?`,
      [project.dimension_id, project.entity_id, period.end_date, await controlAccount(this.db, actor.tenantId, 'CONTRACT_ASSET')],
    );
    const [liability] = await this.db.query(
      `SELECT COALESCE(SUM(l.base_credit - l.base_debit), 0) AS balance FROM journal_line_dimensions t JOIN journal_lines l ON l.id = t.line_id
       JOIN journals j ON j.id = l.journal_id
       WHERE t.dimension_id = ? AND j.entity_id = ? AND ${LEDGER_LIVE} AND j.journal_date <= ? AND l.account_id = ?`,
      [project.dimension_id, project.entity_id, period.end_date, await controlAccount(this.db, actor.tenantId, 'CONTRACT_LIABILITY')],
    );
    const [cost] = await this.db.query(
      `SELECT 0 + ${['0', ...actuals.filter((a) => a.account_type === 'EXPENSE').map(() => 'CAST(? AS DECIMAL(19,4))')].join(' + ')} AS total`,
      actuals.filter((a) => a.account_type === 'EXPENSE').map((a) => a.net_debit),
    );
    const revenue = await this.negatedSum(actuals.filter((a) => a.account_type === 'REVENUE').map((a) => a.net_debit));
    const computed = await this.calc.call('/v1/projects/recognition', {
      functional_minor_units: entity.minor_units, method: contract.method_code, contract_value: contract.contract_value,
      cumulative_cost: String(cost.total), estimated_total_cost: contract.estimated_total_cost, surveyed_percent: input.surveyedPercent ?? null,
      revenue_in_ledger: revenue, contract_asset_in_ledger: balances.balance, contract_liability_in_ledger: liability.balance,
    });
    return { project, contract, entity, period, cost: String(cost.total), computed };
  }

  async previewRecognition(actor: Actor, projectId: string, input: z.infer<typeof RecognitionBody>) {
    const { computed, cost } = await this.recognitionScope(actor, projectId, input);
    return { ...computed, cumulative_cost: cost };
  }

  /** Recognitions are cumulative, so they run in period order and only the latest can be reversed. */
  private async assertNext(contractId: string, period: any) {
    const [latest] = await this.db.query(
      `SELECT r.status, p.start_date FROM revenue_recognitions r JOIN accounting_periods p ON p.id = r.period_id
       WHERE r.contract_id = ? AND r.status IN ('SUBMITTED','POSTED') ORDER BY p.start_date DESC LIMIT 1`, [contractId],
    );
    if (latest?.status === 'SUBMITTED') throw new ConflictException('A recognition is awaiting approval.');
    if (latest && latest.start_date >= period.start_date) throw new ConflictException('Revenue has already been recognised for this period or a later one.');
  }

  async recognise(actor: Actor, projectId: string, input: z.infer<typeof RecognitionBody>) {
    const { project, contract, entity, period, cost, computed } = await this.recognitionScope(actor, projectId, input);
    if (!computed.valid) throw new UnprocessableEntityException(computed.errors[0]);
    if (!project.accepts_postings) throw new ConflictException('This project is closed.');
    await this.assertNext(contract.id, period);
    if (!computed.entries.length) throw new UnprocessableEntityException('Nothing to recognise: earned revenue already matches the ledger.');
    const accounts: Record<string, string> = {
      CONTRACT_ASSET: await controlAccount(this.db, actor.tenantId, 'CONTRACT_ASSET'),
      CONTRACT_LIABILITY: await controlAccount(this.db, actor.tenantId, 'CONTRACT_LIABILITY'),
      REVENUE: contract.revenue_account_id,
    };
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: project.entity_id, journalDate: period.end_date, reference: contract.reference,
      narration: `Contract revenue ${project.code} ${period.name}: ${computed.percent_complete}% complete`.slice(0, 500),
      lines: computed.entries.map((e: any) => ({
        accountId: accounts[e.role], currency: entity.functional_currency, debit: e.debit, credit: e.credit, dimensionIds: [project.dimension_id],
      })),
    }), 'PROJECT');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO revenue_recognitions (id, tenant_id, entity_id, contract_id, period_id, live_period_id, recognised_on, percent_complete, contract_value, cumulative_cost,
           estimated_total_cost, cumulative_revenue, billed_to_date, revenue_adjustment, contract_asset, contract_liability, journal_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, project.entity_id, contract.id, period.id, period.id, period.end_date, computed.percent_complete, contract.contract_value, cost,
          contract.estimated_total_cost, computed.cumulative_revenue, computed.billed_to_date, computed.revenue_adjustment, computed.contract_asset, computed.contract_liability,
          journal.id, actor.id, timestamp()],
      );
      await audit(tx, actor, 'project.revenue_recognised', 'revenue_recognition', id, { period: period.name, adjustment: computed.revenue_adjustment });
    });
    await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal.id, ...computed };
  }

  async allocations(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT a.id, a.number, a.allocation_date, a.narration, a.total, a.status, a.journal_id, t.label AS type_label
       FROM project_allocations a JOIN project_allocation_types t ON t.code = a.type_code
       WHERE a.entity_id = ? ORDER BY a.allocation_date DESC, a.created_at DESC LIMIT 200`, [entityId],
    );
  }

  async allocate(actor: Actor, input: z.infer<typeof AllocationBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const [type] = await this.db.query('SELECT * FROM project_allocation_types WHERE code = ?', [input.typeCode]);
    if (!type) throw new UnprocessableEntityException('Unknown allocation type.');
    const ids = [...new Set(input.lines.map((l) => l.projectId))];
    const projects = await this.db.query(
      `SELECT p.id, p.code, p.dimension_id FROM projects p JOIN project_statuses s ON s.code = p.status
       WHERE p.entity_id = ? AND s.accepts_postings = 1 AND p.id IN (${ids.map(() => '?').join(',')})`,
      [input.entityId, ...ids],
    );
    if (projects.length !== ids.length) throw new UnprocessableEntityException('One or more projects are not available.');
    const keyed = input.lines.map((l, index) => ({ ...l, key: String(index) }));
    if (type.basis === 'WEIGHT' && (!input.pool || keyed.some((l) => !l.weight))) throw new UnprocessableEntityException('Enter the cost pool and a weight for each project.');
    if (type.basis === 'QUANTITY_RATE' && keyed.some((l) => !l.quantity || !l.unitRate)) throw new UnprocessableEntityException('Enter a quantity and a rate on each line.');
    const computed = await this.calc.call('/v1/projects/allocation', type.basis === 'WEIGHT'
      ? { functional_minor_units: entity.minor_units, pool: input.pool, weight_lines: keyed.map((l) => ({ key: l.key, weight: l.weight })) }
      : { functional_minor_units: entity.minor_units, quantity_lines: keyed.map((l) => ({ key: l.key, quantity: l.quantity, unit_rate: l.unitRate })) });
    if (!computed.valid) throw new UnprocessableEntityException(computed.errors[0]);
    const amountOf = (key: string) => computed.lines.find((l: any) => l.key === key).amount as string;
    const currency = entity.functional_currency;
    const debit = await controlAccount(this.db, actor.tenantId, type.debit_role);
    const credit = await controlAccount(this.db, actor.tenantId, type.credit_role);
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: input.entityId, journalDate: input.date, narration: `${type.label}: ${input.narration}`.slice(0, 500),
      lines: [
        ...keyed.filter((l) => Number(amountOf(l.key)) > 0).map((l) => ({
          accountId: debit, currency, debit: amountOf(l.key), description: l.resource ?? null,
          dimensionIds: [projects.find((p) => p.id === l.projectId)!.dimension_id],
        })),
        { accountId: credit, currency, credit: computed.total },
      ],
    }), 'PROJECT');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO project_allocations (id, tenant_id, entity_id, type_code, allocation_date, narration, total, journal_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.typeCode, input.date, input.narration, computed.total, journal.id, actor.id, timestamp()],
      );
      for (const [index, line] of keyed.entries()) {
        await tx.run(
          `INSERT INTO project_allocation_lines (id, allocation_id, line_no, project_id, resource, quantity, unit_rate, weight, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), id, index + 1, line.projectId, line.resource ?? null, line.quantity ?? null, line.unitRate ?? null, line.weight ?? null, amountOf(line.key)],
        );
      }
      await audit(tx, actor, 'project.allocation_submitted', 'project_allocation', id, { type: input.typeCode, total: computed.total });
    });
    await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal.id, total: computed.total, lines: computed.lines };
  }

  async costClasses(actor: Actor) {
    return this.db.query(
      `SELECT a.id AS account_id, a.code, a.name, m.class_code FROM accounts a JOIN account_subtypes s ON s.code = a.subtype AND s.account_type = 'EXPENSE'
       LEFT JOIN project_account_classes m ON m.tenant_id = a.tenant_id AND m.account_id = a.id WHERE a.tenant_id = ? ORDER BY a.code`,
      [actor.tenantId],
    );
  }

  async mapCostClass(actor: Actor, input: z.infer<typeof ClassMapBody>) {
    const [account] = await this.db.query('SELECT id FROM accounts WHERE id = ? AND tenant_id = ?', [input.accountId, actor.tenantId]);
    if (!account) throw new UnprocessableEntityException('This account is not available.');
    const [cls] = await this.db.query('SELECT code FROM project_cost_classes WHERE code = ?', [input.classCode]);
    if (!cls) throw new UnprocessableEntityException('Unknown cost class.');
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO project_account_classes (tenant_id, account_id, class_code) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE class_code = VALUES(class_code)`,
        [actor.tenantId, input.accountId, input.classCode],
      );
      await audit(tx, actor, 'project.cost_class_mapped', 'account', input.accountId, input);
    });
    return { ok: true };
  }

  async reconciliation(actor: Actor, entityId: string, asOf: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT r.contract_asset AS asset, r.contract_liability AS liability FROM revenue_recognitions r
       WHERE r.entity_id = ? AND r.status = 'POSTED' AND r.recognised_on = (
         SELECT MAX(x.recognised_on) FROM revenue_recognitions x WHERE x.contract_id = r.contract_id AND x.status = 'POSTED' AND x.recognised_on <= ?)`,
      [entityId, asOf],
    );
    const totals = await this.calc.call('/v1/projects/positions', { rows });
    const gl = async (role: string) => {
      const [row] = await this.db.query(
        `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE j.entity_id = ? AND l.account_id = ? AND ${LEDGER_LIVE} AND j.journal_date <= ?`,
        [entityId, await controlAccount(this.db, actor.tenantId, role), asOf],
      );
      return row;
    };
    const check = async (total: string, role: string, side: string) => {
      const row = await gl(role);
      return this.calc.call('/v1/subledger/reconcile', { subledger_total: total, control_debit: row.debit, control_credit: row.credit, control_side: side });
    };
    return { contract_asset: await check(totals.contract_asset, 'CONTRACT_ASSET', 'DEBIT'), contract_liability: await check(totals.contract_liability, 'CONTRACT_LIABILITY', 'CREDIT') };
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    await tx.run(`UPDATE revenue_recognitions SET status = 'POSTED' WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    const [allocation] = await tx.query(
      `SELECT a.id, a.entity_id, t.number_prefix FROM project_allocations a JOIN project_allocation_types t ON t.code = a.type_code WHERE a.journal_id = ? AND a.status = 'SUBMITTED'`, [journal.id],
    );
    if (allocation) {
      const number = await nextSequence(tx, allocation.entity_id, 'PROJECT_ALLOCATION', allocation.number_prefix);
      await tx.run(`UPDATE project_allocations SET status = 'POSTED', number = ? WHERE id = ?`, [number, allocation.id]);
      await audit(tx, actor, 'project.allocation_posted', 'project_allocation', allocation.id, { number });
    }
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const changed = (await tx.run(`UPDATE revenue_recognitions SET status = 'REJECTED', live_period_id = NULL, journal_id = NULL WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]))
      + (await tx.run(`UPDATE project_allocations SET status = 'REJECTED', journal_id = NULL WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]));
    if (changed) await this.journals.discard(tx, actor, journal.id);
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [recognition] = await this.db.query(
      `SELECT r.contract_id, p.start_date FROM revenue_recognitions r JOIN accounting_periods p ON p.id = r.period_id WHERE r.journal_id = ?`, [journal.id],
    );
    if (!recognition) return;
    const [later] = await this.db.query(
      `SELECT COUNT(*) AS total FROM revenue_recognitions r JOIN accounting_periods p ON p.id = r.period_id
       WHERE r.contract_id = ? AND r.status IN ('SUBMITTED','POSTED') AND p.start_date > ?`,
      [recognition.contract_id, recognition.start_date],
    );
    if (Number(later.total) > 0) throw new ConflictException('Reverse the later revenue recognitions first.');
  }

  async onReversed(tx: Queryable, _actor: Actor, journal: any) {
    await tx.run(`UPDATE revenue_recognitions SET status = 'VOID', live_period_id = NULL WHERE journal_id = ? AND status = 'POSTED'`, [journal.id]);
    await tx.run(`UPDATE project_allocations SET status = 'VOID' WHERE journal_id = ? AND status = 'POSTED'`, [journal.id]);
  }
}

@Controller('projects')
export class ProjectsController {
  constructor(@Inject(ProjectsService) private projects: ProjectsService) {}

  @Get('options')
  @RequirePermission('ledger.read')
  options() {
    return this.projects.options();
  }

  @Get('cost-classes')
  @RequirePermission('ledger.read')
  costClasses(@CurrentActor() actor: Actor) {
    return this.projects.costClasses(actor);
  }

  @Put('cost-classes')
  @RequirePermission('projects.manage')
  mapCostClass(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.projects.mapCostClass(actor, parse(ClassMapBody, body));
  }

  @Get('allocations')
  @RequirePermission('ledger.read')
  allocations(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.projects.allocations(actor, entityId);
  }

  @Post('allocations')
  @RequirePermission('projects.manage')
  allocate(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.projects.allocate(actor, parse(AllocationBody, body));
  }

  @Get('reconciliation')
  @RequirePermission('reports.read')
  reconciliation(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(AsOf, query);
    return this.projects.reconciliation(actor, q.entityId, q.asOf);
  }

  @Get()
  @RequirePermission('ledger.read')
  list(@CurrentActor() actor: Actor, @Query('entityId') entityId: string, @Query('asOf') asOf?: string) {
    return this.projects.list(actor, entityId, asOf ? parse(isoDate, asOf) : undefined);
  }

  @Post()
  @RequirePermission('projects.manage')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.projects.create(actor, parse(ProjectBody, body));
  }

  @Get(':id')
  @RequirePermission('ledger.read')
  get(@CurrentActor() actor: Actor, @Param('id') id: string, @Query('asOf') asOf?: string) {
    return this.projects.get(actor, id, asOf ? parse(isoDate, asOf) : undefined);
  }

  @Patch(':id')
  @RequirePermission('projects.manage')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.projects.update(actor, id, parse(ProjectPatch, body));
  }

  @Put(':id/contract')
  @RequirePermission('projects.manage')
  saveContract(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.projects.saveContract(actor, id, parse(ContractBody, body));
  }

  @Post(':id/recognition/preview')
  @HttpCode(200)
  @RequirePermission('projects.manage')
  previewRecognition(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.projects.previewRecognition(actor, id, parse(RecognitionBody, body));
  }

  @Post(':id/recognition')
  @RequirePermission('projects.manage')
  recognise(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.projects.recognise(actor, id, parse(RecognitionBody, body));
  }
}
