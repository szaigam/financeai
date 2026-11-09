import {
  Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity, nextSequence } from '../../ledger/entities.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';

const Component = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(120),
  typeCode: z.string().min(1),
  expenseAccountId: z.string().optional().nullable(),
  liabilityAccountId: z.string().optional().nullable(),
});
const StructureBody = z.object({
  entityId: z.string().min(1), code: z.string().min(1).max(32), name: z.string().min(1).max(120), components: z.array(Component).min(1).max(64),
});
const SalaryItem = z.object({ componentId: z.string().min(1), amount });
const EmployeeBody = z.object({
  entityId: z.string().min(1),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  email: z.string().email().max(190).optional().nullable(),
  structureId: z.string().min(1),
  hireDate: isoDate,
  salary: z.array(SalaryItem).max(64).default([]),
});
const EmployeePatch = patchOf(EmployeeBody.pick({ name: true, email: true, structureId: true, salary: true }));
const RunBody = z.object({ entityId: z.string().min(1), periodId: z.string().min(1), runDate: isoDate });
const SettlementBody = z.object({
  employeeId: z.string().min(1), periodId: z.string().min(1), runDate: isoDate, lastWorkingDate: isoDate, reason: z.string().min(1).max(255),
});
const LinesBody = z.object({ lines: z.array(z.object({ id: z.string().min(1), amount: amount.nullable() })).min(1).max(5000) });
const ImportBody = z.object({ csv: z.string().min(1).max(1_000_000) });
const PayBody = z.object({ bankAccountId: z.string().min(1), date: isoDate });
const AsOf = z.object({ entityId: z.string().min(1), asOf: isoDate });

const EDITABLE = ['DRAFT', 'REJECTED'];
const OPEN_RUN = `('DRAFT','REJECTED','SUBMITTED','APPROVED','PAYING')`;

@Injectable()
export class PayrollService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  async options() {
    const [componentTypes, runTypes, employeeStatuses] = await Promise.all([
      this.db.query('SELECT code, label, needs_expense_account, needs_liability_account, prefilled_from_employee FROM payroll_component_types ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM payroll_run_types ORDER BY sort_order'),
      this.db.query('SELECT code, label FROM employee_statuses ORDER BY sort_order'),
    ]);
    return { componentTypes, runTypes, employeeStatuses };
  }

  /** Salaries payable moves only through a run, or the payable would stop agreeing with its runs. */
  private async checkComponent(actor: Actor, component: z.infer<typeof Component>) {
    const [type] = await this.db.query('SELECT * FROM payroll_component_types WHERE code = ?', [component.typeCode]);
    if (!type) throw new UnprocessableEntityException('Unknown component type.');
    if (type.needs_expense_account && !component.expenseAccountId) throw new UnprocessableEntityException(`${component.code} needs an expense account.`);
    if (type.needs_liability_account && !component.liabilityAccountId) throw new UnprocessableEntityException(`${component.code} needs a liability account.`);
    const ids = [
      ...(type.needs_expense_account ? [component.expenseAccountId!] : []),
      ...(type.needs_liability_account ? [component.liabilityAccountId!] : []),
    ];
    const found = await this.db.query(`SELECT id FROM accounts WHERE tenant_id = ? AND is_active = 1 AND id IN (${ids.map(() => '?').join(',')})`, [actor.tenantId, ...ids]);
    if (found.length !== new Set(ids).size) throw new UnprocessableEntityException('One or more accounts are not available.');
    const [control] = await this.db.query(
      `SELECT 1 AS found FROM control_accounts c JOIN control_account_roles r ON r.code = c.role_code
       WHERE c.tenant_id = ? AND r.subledger_only = 1 AND c.account_id IN (${ids.map(() => '?').join(',')}) LIMIT 1`,
      [actor.tenantId, ...ids],
    );
    if (control) throw new UnprocessableEntityException('A component cannot post to a subledger control account.');
    return {
      expense: type.needs_expense_account ? component.expenseAccountId! : null,
      liability: type.needs_liability_account ? component.liabilityAccountId! : null,
    };
  }

  private async insertComponent(tx: Queryable, structureId: string, lineNo: number, component: z.infer<typeof Component>, accounts: { expense: string | null; liability: string | null }) {
    await tx.run(
      `INSERT INTO salary_components (id, structure_id, line_no, code, name, type_code, expense_account_id, liability_account_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), structureId, lineNo, component.code, component.name, component.typeCode, accounts.expense, accounts.liability],
    );
  }

  async structures(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const structures = await this.db.query('SELECT id, code, name, is_active FROM salary_structures WHERE entity_id = ? ORDER BY code', [entityId]);
    const components = await this.db.query(
      `SELECT c.id, c.structure_id, c.line_no, c.code, c.name, c.type_code, c.is_active, t.label AS type_label, c.expense_account_id, c.liability_account_id,
         e.code AS expense_code, e.name AS expense_name, l.code AS liability_code, l.name AS liability_name
       FROM salary_components c JOIN salary_structures s ON s.id = c.structure_id JOIN payroll_component_types t ON t.code = c.type_code
       LEFT JOIN accounts e ON e.id = c.expense_account_id LEFT JOIN accounts l ON l.id = c.liability_account_id
       WHERE s.entity_id = ? ORDER BY c.line_no`,
      [entityId],
    );
    return structures.map((s) => ({ ...s, components: components.filter((c) => c.structure_id === s.id) }));
  }

  async createStructure(actor: Actor, input: z.infer<typeof StructureBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [taken] = await this.db.query('SELECT id FROM salary_structures WHERE entity_id = ? AND code = ?', [input.entityId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    if (new Set(input.components.map((c) => c.code)).size !== input.components.length) throw new UnprocessableEntityException('Component codes must be different.');
    const accounts: { expense: string | null; liability: string | null }[] = [];
    for (const component of input.components) accounts.push(await this.checkComponent(actor, component));
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO salary_structures (id, tenant_id, entity_id, code, name, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, actor.tenantId, input.entityId, input.code, input.name, timestamp()]);
      for (const [index, component] of input.components.entries()) await this.insertComponent(tx, id, index + 1, component, accounts[index]);
      await audit(tx, actor, 'payroll.structure_created', 'salary_structure', id, input);
    });
    return { id };
  }

  async addComponent(actor: Actor, structureId: string, input: z.infer<typeof Component>) {
    const [structure] = await this.db.query('SELECT * FROM salary_structures WHERE id = ? AND tenant_id = ?', [structureId, actor.tenantId]);
    if (!structure || !canAccessEntity(actor, structure.entity_id)) throw new NotFoundException('Salary structure not found.');
    const [taken] = await this.db.query('SELECT id FROM salary_components WHERE structure_id = ? AND code = ?', [structureId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const accounts = await this.checkComponent(actor, input);
    const [last] = await this.db.query('SELECT COALESCE(MAX(line_no), 0) AS line_no FROM salary_components WHERE structure_id = ?', [structureId]);
    await this.db.tx(async (tx) => {
      await this.insertComponent(tx, structureId, Number(last.line_no) + 1, input, accounts);
      await audit(tx, actor, 'payroll.component_added', 'salary_structure', structureId, input);
    });
    return { ok: true };
  }

  async employees(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT e.id, e.code, e.name, e.email, e.structure_id, e.hire_date, e.termination_date, e.status, s.label AS status_label, t.name AS structure_name
       FROM employees e JOIN employee_statuses s ON s.code = e.status JOIN salary_structures t ON t.id = e.structure_id
       WHERE e.entity_id = ? ORDER BY e.code`,
      [entityId],
    );
  }

  private async loadEmployee(actor: Actor, id: string) {
    const [employee] = await this.db.query('SELECT * FROM employees WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!employee || !canAccessEntity(actor, employee.entity_id)) throw new NotFoundException('Employee not found.');
    return employee;
  }

  async employee(actor: Actor, id: string) {
    const employee = await this.loadEmployee(actor, id);
    const salary = await this.db.query(
      `SELECT c.id AS component_id, c.code, c.name, i.amount FROM salary_components c JOIN payroll_component_types t ON t.code = c.type_code
       LEFT JOIN employee_salary_items i ON i.component_id = c.id AND i.employee_id = ?
       WHERE c.structure_id = ? AND c.is_active = 1 AND t.prefilled_from_employee = 1 ORDER BY c.line_no`,
      [id, employee.structure_id],
    );
    return { ...employee, salary };
  }

  /** Only earnings are stored per employee. Deductions and contributions stay blank until someone enters them for a run. */
  private async checkSalary(structureId: string, salary: z.infer<typeof SalaryItem>[]) {
    for (const item of salary) {
      const [component] = await this.db.query(
        `SELECT c.id FROM salary_components c JOIN payroll_component_types t ON t.code = c.type_code WHERE c.id = ? AND c.structure_id = ? AND t.prefilled_from_employee = 1`,
        [item.componentId, structureId],
      );
      if (!component) throw new UnprocessableEntityException('A salary amount can only be set for an earning in this structure.');
    }
  }

  private async saveSalary(tx: Queryable, id: string, salary: z.infer<typeof SalaryItem>[]) {
    await tx.run('DELETE FROM employee_salary_items WHERE employee_id = ?', [id]);
    for (const item of salary) await tx.run('INSERT INTO employee_salary_items (employee_id, component_id, amount) VALUES (?, ?, ?)', [id, item.componentId, item.amount]);
  }

  async createEmployee(actor: Actor, input: z.infer<typeof EmployeeBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [structure] = await this.db.query('SELECT id FROM salary_structures WHERE id = ? AND entity_id = ? AND is_active = 1', [input.structureId, input.entityId]);
    if (!structure) throw new UnprocessableEntityException('This salary structure is not available.');
    const [taken] = await this.db.query('SELECT id FROM employees WHERE entity_id = ? AND code = ?', [input.entityId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    await this.checkSalary(input.structureId, input.salary);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO employees (id, tenant_id, entity_id, code, name, email, structure_id, hire_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.entityId, input.code, input.name, input.email ?? null, input.structureId, input.hireDate, timestamp()],
      );
      await this.saveSalary(tx, id, input.salary);
      // Amounts are left out of the audit detail so pay does not spread beyond the people who can see payroll.
      await audit(tx, actor, 'payroll.employee_created', 'employee', id, { code: input.code });
    });
    return { id };
  }

  async updateEmployee(actor: Actor, id: string, input: z.infer<typeof EmployeePatch>) {
    const employee = await this.loadEmployee(actor, id);
    const structureId = input.structureId ?? employee.structure_id;
    if (input.structureId) {
      const [structure] = await this.db.query('SELECT id FROM salary_structures WHERE id = ? AND entity_id = ? AND is_active = 1', [structureId, employee.entity_id]);
      if (!structure) throw new UnprocessableEntityException('This salary structure is not available.');
    }
    if (input.salary) await this.checkSalary(structureId, input.salary);
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE employees SET name = ?, email = ?, structure_id = ? WHERE id = ?', [input.name ?? employee.name, input.email === undefined ? employee.email : input.email, structureId, id]);
      if (input.salary) await this.saveSalary(tx, id, input.salary);
      await audit(tx, actor, 'payroll.employee_updated', 'employee', id, { fields: Object.keys(input) });
    });
    return { ok: true };
  }

  private async loadRun(actor: Actor, id: string) {
    const [run] = await this.db.query('SELECT * FROM payroll_runs WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!run || !canAccessEntity(actor, run.entity_id)) throw new NotFoundException('Payroll run not found.');
    return run;
  }

  private async period(entityId: string, periodId: string) {
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND entity_id = ?', [periodId, entityId]);
    if (!period) throw new NotFoundException('Period not found.');
    return period;
  }

  async runs(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT r.id, r.number, r.run_type, t.label AS type_label, r.run_date, r.gross, r.deductions, r.contributions, r.net_pay, r.status, r.journal_id, r.payment_journal_id,
         p.name AS period, e.name AS employee_name, e.code AS employee_code
       FROM payroll_runs r JOIN accounting_periods p ON p.id = r.period_id JOIN payroll_run_types t ON t.code = r.run_type
       LEFT JOIN employees e ON e.id = r.employee_id WHERE r.entity_id = ? ORDER BY p.start_date DESC, r.created_at DESC LIMIT 200`,
      [entityId],
    );
  }

  private async lines(runId: string) {
    return this.db.query(
      `SELECT l.id, l.employee_id, l.component_id, l.amount, c.code AS component_code, c.name AS component_name, c.type_code, c.line_no,
         c.expense_account_id, c.liability_account_id, e.code AS employee_code, e.name AS employee_name
       FROM payroll_run_lines l JOIN salary_components c ON c.id = l.component_id JOIN employees e ON e.id = l.employee_id
       WHERE l.run_id = ? ORDER BY e.code, c.line_no`,
      [runId],
    );
  }

  private compute(lines: any[]) {
    return this.calc.call('/v1/payroll/run', {
      lines: lines.map((l) => ({
        employee_id: l.employee_id, type: l.type_code, amount: l.amount, expense_account_id: l.expense_account_id, liability_account_id: l.liability_account_id,
      })),
    });
  }

  async run(actor: Actor, id: string): Promise<any> {
    const run = await this.loadRun(actor, id);
    const lines = await this.lines(id);
    const computed = await this.compute(lines);
    const [period] = await this.db.query('SELECT name FROM accounting_periods WHERE id = ?', [run.period_id]);
    return { ...run, period: period.name, lines, computed };
  }

  private async addLines(tx: Queryable, runId: string, employees: any[], prefill: boolean) {
    for (const employee of employees) {
      const components = await tx.query(
        `SELECT c.id, t.prefilled_from_employee, i.amount FROM salary_components c JOIN payroll_component_types t ON t.code = c.type_code
         LEFT JOIN employee_salary_items i ON i.component_id = c.id AND i.employee_id = ?
         WHERE c.structure_id = ? AND c.is_active = 1 ORDER BY c.line_no`,
        [employee.id, employee.structure_id],
      );
      for (const c of components) {
        await tx.run(
          'INSERT INTO payroll_run_lines (id, run_id, employee_id, component_id, amount) VALUES (?, ?, ?, ?, ?)',
          [crypto.randomUUID(), runId, employee.id, c.id, prefill && c.prefilled_from_employee ? c.amount : null],
        );
      }
    }
  }

  async createRun(actor: Actor, input: z.infer<typeof RunBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const period = await this.period(input.entityId, input.periodId);
    const employees = await this.db.query(
      `SELECT e.id, e.structure_id FROM employees e JOIN employee_statuses s ON s.code = e.status
       WHERE e.entity_id = ? AND s.in_regular_runs = 1 AND e.hire_date <= ? ORDER BY e.code`,
      [input.entityId, period.end_date],
    );
    if (!employees.length) throw new UnprocessableEntityException('No employees are due to be paid in this period.');
    const [live] = await this.db.query(`SELECT id FROM payroll_runs WHERE entity_id = ? AND period_id = ? AND live_key = 'REGULAR'`, [input.entityId, input.periodId]);
    if (live) throw new ConflictException(`A payroll run for ${period.name} already exists.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO payroll_runs (id, tenant_id, entity_id, run_type, period_id, live_key, run_date, created_by, created_at) VALUES (?, ?, ?, 'REGULAR', ?, 'REGULAR', ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.periodId, input.runDate, actor.id, timestamp()],
      );
      await this.addLines(tx, id, employees, true);
      await audit(tx, actor, 'payroll.run_created', 'payroll_run', id, { period: period.name });
    });
    return this.run(actor, id);
  }

  async createSettlement(actor: Actor, input: z.infer<typeof SettlementBody>) {
    const employee = await this.loadEmployee(actor, input.employeeId);
    await this.period(employee.entity_id, input.periodId);
    if (employee.status !== 'ACTIVE') throw new ConflictException('This employee already has a final settlement.');
    if (input.lastWorkingDate < employee.hire_date) throw new UnprocessableEntityException('The last working date cannot be before the hire date.');
    const [open] = await this.db.query(
      `SELECT r.id FROM payroll_runs r JOIN payroll_run_lines l ON l.run_id = r.id WHERE l.employee_id = ? AND r.status IN ${OPEN_RUN} LIMIT 1`, [employee.id],
    );
    if (open) throw new ConflictException('Finish this employee\'s open payroll run first.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO payroll_runs (id, tenant_id, entity_id, run_type, period_id, employee_id, run_date, reason, created_by, created_at) VALUES (?, ?, ?, 'FINAL_SETTLEMENT', ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, employee.entity_id, input.periodId, employee.id, input.runDate, input.reason, actor.id, timestamp()],
      );
      await this.addLines(tx, id, [employee], false);
      await tx.run(`UPDATE employees SET status = 'LEAVING', termination_date = ? WHERE id = ?`, [input.lastWorkingDate, employee.id]);
      await audit(tx, actor, 'payroll.settlement_created', 'payroll_run', id, { employee: employee.code, reason: input.reason });
    });
    return this.run(actor, id);
  }

  /** A rejected run keeps its figures for correction; its journal goes as soon as the correction starts, so it cannot block close. */
  private async reopen(tx: Queryable, actor: Actor, run: any) {
    if (run.status !== 'REJECTED') return;
    await tx.run(`UPDATE payroll_runs SET status = 'DRAFT', journal_id = NULL WHERE id = ? AND status = 'REJECTED'`, [run.id]);
    if (run.journal_id) await this.journals.discard(tx, actor, run.journal_id);
  }

  private requireEditable(run: any) {
    if (!EDITABLE.includes(run.status)) throw new ConflictException(`A ${run.status} payroll run cannot be edited.`);
  }

  async updateLines(actor: Actor, id: string, input: z.infer<typeof LinesBody>) {
    const run = await this.loadRun(actor, id);
    this.requireEditable(run);
    await this.db.tx(async (tx) => {
      await this.reopen(tx, actor, run);
      for (const line of input.lines) {
        const changed = await tx.run('UPDATE payroll_run_lines SET amount = ? WHERE id = ? AND run_id = ?', [line.amount, line.id, id]);
        if (!changed) {
          const [exists] = await tx.query('SELECT id FROM payroll_run_lines WHERE id = ? AND run_id = ?', [line.id, id]);
          if (!exists) throw new UnprocessableEntityException('A line does not belong to this run.');
        }
      }
      await audit(tx, actor, 'payroll.lines_entered', 'payroll_run', id, { count: input.lines.length });
    });
    return this.run(actor, id);
  }

  /** Accepts employee_code,component_code,amount with a header row. One bad row refuses the whole file. */
  async importLines(actor: Actor, id: string, input: z.infer<typeof ImportBody>) {
    const run = await this.loadRun(actor, id);
    this.requireEditable(run);
    const rows = input.csv.replace(/^﻿/, '').split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
    const header = (rows.shift() ?? '').toLowerCase().split(',').map((c) => c.trim());
    if (header.join(',') !== 'employee_code,component_code,amount') {
      throw new UnprocessableEntityException('The first row must be employee_code,component_code,amount.');
    }
    const lines = await this.lines(id);
    const seen = new Set<string>();
    const updates: { id: string; amount: string }[] = [];
    const errors: string[] = [];
    for (const [index, row] of rows.entries()) {
      const [employeeCode, componentCode, value, ...extra] = row.split(',').map((c) => c.trim());
      const label = `Row ${index + 2}`;
      const line = lines.find((l) => l.employee_code === employeeCode && l.component_code === componentCode);
      if (extra.length || !amount.safeParse(value).success) errors.push(`${label}: the amount is not valid.`);
      else if (!line) errors.push(`${label}: ${employeeCode} ${componentCode} is not in this run.`);
      else if (seen.has(line.id)) errors.push(`${label}: ${employeeCode} ${componentCode} appears twice.`);
      else {
        seen.add(line.id);
        updates.push({ id: line.id, amount: value });
      }
    }
    if (errors.length) throw new UnprocessableEntityException({ message: errors[0], errors });
    if (!updates.length) throw new UnprocessableEntityException('The file has no rows.');
    await this.db.tx(async (tx) => {
      await this.reopen(tx, actor, run);
      for (const update of updates) await tx.run('UPDATE payroll_run_lines SET amount = ? WHERE id = ?', [update.amount, update.id]);
      await audit(tx, actor, 'payroll.lines_imported', 'payroll_run', id, { count: updates.length });
    });
    return this.run(actor, id);
  }

  async remove(actor: Actor, id: string) {
    const run = await this.loadRun(actor, id);
    this.requireEditable(run);
    await this.db.tx(async (tx) => {
      await this.reopen(tx, actor, run);
      await tx.run('DELETE FROM payroll_run_lines WHERE run_id = ?', [id]);
      await tx.run('DELETE FROM payroll_runs WHERE id = ?', [id]);
      if (run.employee_id) await tx.run(`UPDATE employees SET status = 'ACTIVE', termination_date = NULL WHERE id = ?`, [run.employee_id]);
      await audit(tx, actor, 'payroll.run_deleted', 'payroll_run', id);
    });
    return { ok: true };
  }

  async submit(actor: Actor, id: string) {
    const run = await this.loadRun(actor, id);
    this.requireEditable(run);
    const entity = await loadEntity(this.db, actor, run.entity_id);
    const lines = await this.lines(id);
    const computed = await this.compute(lines);
    if (!computed.valid) throw new UnprocessableEntityException({ message: computed.errors[0].message, errors: computed.errors });
    const [period] = await this.db.query('SELECT name FROM accounting_periods WHERE id = ?', [run.period_id]);
    const payable = await controlAccount(this.db, actor.tenantId, 'SALARIES_PAYABLE');
    const currency = entity.functional_currency;
    // Lines are by account, so the journal shows no one's individual pay.
    const entries = [
      ...computed.entries.map((e: any) => ({ accountId: e.account_id, currency, debit: e.debit, credit: e.credit })),
      ...(Number(computed.net_pay) > 0 ? [{ accountId: payable, currency, credit: computed.net_pay }] : []),
    ];
    if (run.status === 'REJECTED') await this.db.tx((tx) => this.reopen(tx, actor, run));
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: run.entity_id, journalDate: run.run_date, narration: `Payroll ${period.name}${run.run_type === 'REGULAR' ? '' : ': final settlement'}`, lines: entries,
    }), 'PAYROLL');
    await this.db.tx(async (tx) => {
      const changed = await tx.run(
        `UPDATE payroll_runs SET status = 'SUBMITTED', journal_id = ?, gross = ?, deductions = ?, contributions = ?, net_pay = ? WHERE id = ? AND status = 'DRAFT'`,
        [journal.id, computed.gross, computed.deductions, computed.contributions, computed.net_pay, id],
      );
      if (!changed) throw new ConflictException('The run changed. Reload and try again.');
      await audit(tx, actor, 'payroll.run_submitted', 'payroll_run', id, { journal: journal.id, gross: computed.gross, net: computed.net_pay });
    });
    await this.journals.submit(actor, journal.id);
    return this.run(actor, id);
  }

  async pay(actor: Actor, id: string, input: z.infer<typeof PayBody>) {
    const run = await this.loadRun(actor, id);
    if (run.status !== 'APPROVED') throw new ConflictException(`A ${run.status} payroll run cannot be paid.`);
    if (input.date < run.run_date) throw new UnprocessableEntityException('Payment cannot be dated before the payroll.');
    const entity = await loadEntity(this.db, actor, run.entity_id);
    const [bank] = await this.db.query('SELECT account_id, currency FROM bank_accounts WHERE id = ? AND entity_id = ? AND is_active = 1', [input.bankAccountId, run.entity_id]);
    if (!bank) throw new UnprocessableEntityException('This bank account is not available.');
    if (bank.currency !== entity.functional_currency) throw new UnprocessableEntityException(`Use a ${entity.functional_currency} bank account.`);
    const payable = await controlAccount(this.db, actor.tenantId, 'SALARIES_PAYABLE');
    const currency = entity.functional_currency;
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: run.entity_id, journalDate: input.date, reference: run.number, narration: `Pay ${run.number}`,
      lines: [{ accountId: payable, currency, debit: run.net_pay }, { accountId: bank.account_id, currency, credit: run.net_pay }],
    }), 'PAYROLL');
    await this.db.tx(async (tx) => {
      const changed = await tx.run(
        `UPDATE payroll_runs SET status = 'PAYING', payment_journal_id = ?, bank_account_id = ? WHERE id = ? AND status = 'APPROVED'`, [journal.id, input.bankAccountId, id],
      );
      if (!changed) throw new ConflictException('The run changed. Reload and try again.');
      await audit(tx, actor, 'payroll.payment_submitted', 'payroll_run', id, { journal: journal.id });
    });
    await this.journals.submit(actor, journal.id);
    return this.run(actor, id);
  }

  async reconciliation(actor: Actor, entityId: string, asOf: string) {
    await loadEntity(this.db, actor, entityId);
    const [open] = await this.db.query(
      `SELECT COALESCE(SUM(net_pay), 0) AS total FROM payroll_runs WHERE entity_id = ? AND run_date <= ?
         AND (status IN ('APPROVED','PAYING') OR (status = 'PAID' AND paid_on > ?))`,
      [entityId, asOf, asOf],
    );
    const account = await controlAccount(this.db, actor.tenantId, 'SALARIES_PAYABLE');
    const [gl] = await this.db.query(
      `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id
       WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`,
      [entityId, account, asOf],
    );
    return this.calc.call('/v1/subledger/reconcile', { subledger_total: open.total, control_debit: gl.debit, control_credit: gl.credit, control_side: 'CREDIT' });
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    const [run] = await tx.query(`SELECT id, entity_id, net_pay, employee_id FROM payroll_runs WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    if (run) {
      const number = await nextSequence(tx, run.entity_id, 'PAYROLL', 'PR');
      // A settlement can net to nothing, and then there is nothing to pay.
      const settled = Number(run.net_pay) === 0;
      await tx.run('UPDATE payroll_runs SET status = ?, number = ?, paid_on = ? WHERE id = ?', [settled ? 'PAID' : 'APPROVED', number, settled ? journal.journal_date : null, run.id]);
      if (settled && run.employee_id) await tx.run(`UPDATE employees SET status = 'SETTLED' WHERE id = ?`, [run.employee_id]);
      await audit(tx, actor, 'payroll.run_posted', 'payroll_run', run.id, { number });
    }
    const [paying] = await tx.query(`SELECT id, employee_id FROM payroll_runs WHERE payment_journal_id = ? AND status = 'PAYING'`, [journal.id]);
    if (paying) {
      await tx.run(`UPDATE payroll_runs SET status = 'PAID', paid_on = ? WHERE id = ?`, [journal.journal_date, paying.id]);
      if (paying.employee_id) await tx.run(`UPDATE employees SET status = 'SETTLED' WHERE id = ?`, [paying.employee_id]);
      await audit(tx, actor, 'payroll.run_paid', 'payroll_run', paying.id);
    }
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    await tx.run(`UPDATE payroll_runs SET status = 'REJECTED' WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    const paying = await tx.run(`UPDATE payroll_runs SET status = 'APPROVED', payment_journal_id = NULL, bank_account_id = NULL WHERE payment_journal_id = ? AND status = 'PAYING'`, [journal.id]);
    if (paying) await this.journals.discard(tx, actor, journal.id);
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [paid] = await this.db.query(`SELECT id FROM payroll_runs WHERE journal_id = ? AND (status = 'PAYING' OR (status = 'PAID' AND payment_journal_id IS NOT NULL))`, [journal.id]);
    if (paid) throw new ConflictException('Reverse the payment first.');
  }

  async onReversed(tx: Queryable, actor: Actor, journal: any) {
    const [run] = await tx.query(`SELECT id, employee_id FROM payroll_runs WHERE journal_id = ? AND status IN ('APPROVED','PAID')`, [journal.id]);
    if (run) {
      await tx.run(`UPDATE payroll_runs SET status = 'VOID', live_key = NULL, paid_on = NULL WHERE id = ?`, [run.id]);
      if (run.employee_id) await tx.run(`UPDATE employees SET status = 'ACTIVE', termination_date = NULL WHERE id = ?`, [run.employee_id]);
      await audit(tx, actor, 'payroll.run_void', 'payroll_run', run.id);
    }
    const [paid] = await tx.query(`SELECT id, employee_id FROM payroll_runs WHERE payment_journal_id = ? AND status = 'PAID'`, [journal.id]);
    if (paid) {
      await tx.run(`UPDATE payroll_runs SET status = 'APPROVED', payment_journal_id = NULL, bank_account_id = NULL, paid_on = NULL WHERE id = ?`, [paid.id]);
      if (paid.employee_id) await tx.run(`UPDATE employees SET status = 'LEAVING' WHERE id = ?`, [paid.employee_id]);
    }
  }
}

@Controller('payroll')
export class PayrollController {
  constructor(@Inject(PayrollService) private payroll: PayrollService) {}

  @Get('options')
  @RequirePermission('payroll.read')
  options() {
    return this.payroll.options();
  }

  @Get('structures')
  @RequirePermission('payroll.read')
  structures(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.payroll.structures(actor, entityId);
  }

  @Post('structures')
  @RequirePermission('payroll.manage')
  createStructure(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.payroll.createStructure(actor, parse(StructureBody, body));
  }

  @Post('structures/:id/components')
  @RequirePermission('payroll.manage')
  addComponent(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.payroll.addComponent(actor, id, parse(Component, body));
  }

  @Get('employees')
  @RequirePermission('payroll.read')
  employees(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.payroll.employees(actor, entityId);
  }

  @Post('employees')
  @RequirePermission('payroll.manage')
  createEmployee(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.payroll.createEmployee(actor, parse(EmployeeBody, body));
  }

  @Get('employees/:id')
  @RequirePermission('payroll.read')
  employee(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.payroll.employee(actor, id);
  }

  @Patch('employees/:id')
  @RequirePermission('payroll.manage')
  updateEmployee(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.payroll.updateEmployee(actor, id, parse(EmployeePatch, body));
  }

  @Post('final-settlements')
  @RequirePermission('payroll.manage')
  createSettlement(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.payroll.createSettlement(actor, parse(SettlementBody, body));
  }

  @Get('reconciliation')
  @RequirePermission('reports.read')
  reconciliation(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(AsOf, query);
    return this.payroll.reconciliation(actor, q.entityId, q.asOf);
  }

  @Get('runs')
  @RequirePermission('payroll.read')
  runs(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.payroll.runs(actor, entityId);
  }

  @Post('runs')
  @RequirePermission('payroll.manage')
  createRun(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.payroll.createRun(actor, parse(RunBody, body));
  }

  @Get('runs/:id')
  @RequirePermission('payroll.read')
  run(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.payroll.run(actor, id);
  }

  @Delete('runs/:id')
  @RequirePermission('payroll.manage')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.payroll.remove(actor, id);
  }

  @Patch('runs/:id/lines')
  @RequirePermission('payroll.manage')
  updateLines(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.payroll.updateLines(actor, id, parse(LinesBody, body));
  }

  @Post('runs/:id/import')
  @HttpCode(200)
  @RequirePermission('payroll.manage')
  importLines(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.payroll.importLines(actor, id, parse(ImportBody, body));
  }

  @Post('runs/:id/submit')
  @HttpCode(200)
  @RequirePermission('payroll.manage')
  submit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.payroll.submit(actor, id);
  }

  @Post('runs/:id/pay')
  @HttpCode(200)
  @RequirePermission('payroll.manage')
  pay(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.payroll.pay(actor, id, parse(PayBody, body));
  }
}
