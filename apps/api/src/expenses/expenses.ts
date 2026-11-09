import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../db/db.js';
import { parse, patchOf } from '../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity, nextSequence } from '../ledger/entities.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService, rate } from '../ledger/journals.service.js';

const CategoryBody = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(96),
  accountId: z.string().min(1),
});
const PolicyBody = z.object({
  entityId: z.string().min(1),
  limitAmount: amount.nullable().or(z.literal('').transform(() => null)),
  receiptRequiredAbove: amount.nullable().or(z.literal('').transform(() => null)),
});
const CategoryPatch = patchOf(CategoryBody.omit({ code: true })).extend({ isActive: z.boolean().optional() });
const ClaimBody = z.object({
  entityId: z.string().min(1),
  claimDate: isoDate,
  purpose: z.string().min(1).max(255),
  currency: z.string().length(3),
  exchangeRate: rate.default('1'),
  lines: z.array(z.object({
    categoryId: z.string().min(1),
    expenseDate: isoDate,
    merchant: z.string().min(1).max(120),
    description: z.string().max(255).optional().nullable(),
    amount,
    receiptReference: z.string().max(96).optional().nullable(),
    justification: z.string().max(255).optional().nullable(),
    dimensionIds: z.array(z.string()).max(16).default([]),
  })).min(1).max(100),
});
const ReimburseBody = z.object({ bankAccountId: z.string().min(1), date: isoDate });

type ClaimInput = z.infer<typeof ClaimBody>;

@Injectable()
export class ExpensesService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  /** Categories are shared; a policy amount belongs to an entity, in its functional currency. */
  categories(actor: Actor, entityId?: string) {
    return this.db.query(
      `SELECT c.id, c.code, c.name, c.account_id, c.is_active, a.code AS account_code, a.name AS account_name, p.limit_amount, p.receipt_required_above
       FROM expense_categories c JOIN accounts a ON a.id = c.account_id
       LEFT JOIN expense_policies p ON p.category_id = c.id AND p.entity_id = ?
       WHERE c.tenant_id = ? ORDER BY c.code`,
      [entityId ?? '', actor.tenantId],
    );
  }

  async setPolicy(actor: Actor, id: string, input: z.infer<typeof PolicyBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [row] = await this.db.query('SELECT id FROM expense_categories WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Category not found.');
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO expense_policies (category_id, entity_id, limit_amount, receipt_required_above) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE limit_amount = VALUES(limit_amount), receipt_required_above = VALUES(receipt_required_above)`,
        [id, input.entityId, input.limitAmount, input.receiptRequiredAbove],
      );
      await audit(tx, actor, 'expense.policy_set', 'expense_category', id, input);
    });
    return { ok: true };
  }

  async createCategory(actor: Actor, input: z.infer<typeof CategoryBody>) {
    const [taken] = await this.db.query('SELECT id FROM expense_categories WHERE tenant_id = ? AND code = ?', [actor.tenantId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const [account] = await this.db.query('SELECT id FROM accounts WHERE id = ? AND tenant_id = ?', [input.accountId, actor.tenantId]);
    if (!account) throw new UnprocessableEntityException('This account is not available.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO expense_categories (id, tenant_id, code, name, account_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.code, input.name, input.accountId, timestamp()],
      );
      await audit(tx, actor, 'expense.category_created', 'expense_category', id, input);
    });
    return { id };
  }

  async updateCategory(actor: Actor, id: string, input: z.infer<typeof CategoryPatch>) {
    const [row] = await this.db.query('SELECT * FROM expense_categories WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Category not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE expense_categories SET name = ?, account_id = ?, is_active = ? WHERE id = ?', [
        input.name ?? row.name, input.accountId ?? row.account_id, input.isActive ?? Boolean(row.is_active), id,
      ]);
      await audit(tx, actor, 'expense.category_updated', 'expense_category', id, input);
    });
    return { ok: true };
  }

  private async load(actor: Actor, id: string) {
    const [claim] = await this.db.query('SELECT * FROM expense_claims WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    const visible = claim && canAccessEntity(actor, claim.entity_id) && (claim.employee_id === actor.id || actor.permissions.includes('expenses.manage'));
    if (!visible) throw new NotFoundException('Claim not found.');
    return claim;
  }

  private async compute(actor: Actor, input: ClaimInput, entity: any) {
    const categories = await this.categories(actor, input.entityId);
    const lines = input.lines.map((l) => {
      const category = categories.find((c) => c.id === l.categoryId && c.is_active);
      if (!category) throw new UnprocessableEntityException('This expense category is not available.');
      return {
        amount: l.amount, limit_amount: category.limit_amount, receipt_required_above: category.receipt_required_above,
        has_receipt: Boolean(l.receiptReference), has_justification: Boolean(l.justification),
      };
    });
    if (input.currency === entity.functional_currency && Number(input.exchangeRate) !== 1) {
      throw new UnprocessableEntityException(`A ${entity.functional_currency} claim must use an exchange rate of 1.`);
    }
    return this.calc.call('/v1/expenses/claim', { lines, exchange_rate: input.exchangeRate, functional_minor_units: entity.minor_units });
  }

  private async insertLines(tx: Queryable, claimId: string, input: ClaimInput) {
    for (const [index, line] of input.lines.entries()) {
      const id = crypto.randomUUID();
      await tx.run(
        `INSERT INTO expense_lines (id, claim_id, line_no, category_id, expense_date, merchant, description, amount, receipt_reference, justification)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, claimId, index + 1, line.categoryId, line.expenseDate, line.merchant.trim(), line.description ?? null, line.amount, line.receiptReference ?? null, line.justification ?? null],
      );
      for (const dimensionId of line.dimensionIds) await tx.run('INSERT INTO expense_line_dimensions (line_id, dimension_id) VALUES (?, ?)', [id, dimensionId]);
    }
  }

  private async clearLines(tx: Queryable, claimId: string) {
    await tx.run('DELETE d FROM expense_line_dimensions d JOIN expense_lines l ON l.id = d.line_id WHERE l.claim_id = ?', [claimId]);
    await tx.run('DELETE FROM expense_lines WHERE claim_id = ?', [claimId]);
  }

  async create(actor: Actor, input: ClaimInput) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const computed = await this.compute(actor, input, entity);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO expense_claims (id, tenant_id, entity_id, employee_id, claim_date, purpose, currency, exchange_rate, total, base_total, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, actor.id, input.claimDate, input.purpose, input.currency, input.exchangeRate, computed.total, computed.base_total, timestamp()],
      );
      await this.insertLines(tx, id, input);
      await audit(tx, actor, 'expense.created', 'expense_claim', id, { total: computed.total });
    });
    return this.get(actor, id);
  }

  async update(actor: Actor, id: string, input: ClaimInput) {
    const claim = await this.load(actor, id);
    if (claim.employee_id !== actor.id) throw new ForbiddenException('Only the claimant can edit a claim.');
    if (!['DRAFT', 'REJECTED'].includes(claim.status)) throw new ConflictException(`A ${claim.status} claim cannot be edited.`);
    if (input.entityId !== claim.entity_id) throw new UnprocessableEntityException('The entity of a claim cannot change.');
    const entity = await loadEntity(this.db, actor, input.entityId);
    const computed = await this.compute(actor, input, entity);
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE expense_claims SET status = 'DRAFT', journal_id = NULL, claim_date = ?, purpose = ?, currency = ?, exchange_rate = ?, total = ?, base_total = ? WHERE id = ?`,
        [input.claimDate, input.purpose, input.currency, input.exchangeRate, computed.total, computed.base_total, id],
      );
      if (claim.journal_id) await this.journals.discard(tx, actor, claim.journal_id);
      await this.clearLines(tx, id);
      await this.insertLines(tx, id, input);
      await audit(tx, actor, 'expense.updated', 'expense_claim', id, { total: computed.total });
    });
    return this.get(actor, id);
  }

  async remove(actor: Actor, id: string) {
    const claim = await this.load(actor, id);
    if (claim.employee_id !== actor.id || claim.status !== 'DRAFT') throw new ConflictException('Only your own draft can be deleted.');
    await this.db.tx(async (tx) => {
      await this.clearLines(tx, id);
      await tx.run('DELETE FROM expense_claims WHERE id = ?', [id]);
      await audit(tx, actor, 'expense.deleted', 'expense_claim', id);
    });
    return { ok: true };
  }

  async get(actor: Actor, id: string): Promise<any> {
    const claim = await this.load(actor, id);
    const lines = await this.db.query(
      `SELECT l.*, c.name AS category_name, c.account_id FROM expense_lines l JOIN expense_categories c ON c.id = l.category_id
       WHERE l.claim_id = ? ORDER BY l.line_no`,
      [id],
    );
    const tags = await this.db.query('SELECT d.line_id, d.dimension_id FROM expense_line_dimensions d JOIN expense_lines l ON l.id = d.line_id WHERE l.claim_id = ?', [id]);
    const [employee] = await this.db.query('SELECT name FROM users WHERE id = ?', [claim.employee_id]);
    return { ...claim, employee_name: employee.name, lines: lines.map((l) => ({ ...l, dimension_ids: tags.filter((t) => t.line_id === l.id).map((t) => t.dimension_id) })) };
  }

  async list(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const all = actor.permissions.includes('expenses.manage');
    return this.db.query(
      `SELECT c.id, c.number, c.claim_date, c.purpose, c.currency, c.total, c.base_total, c.status, c.journal_id, u.name AS employee_name, c.employee_id
       FROM expense_claims c JOIN users u ON u.id = c.employee_id
       WHERE c.entity_id = ? ${all ? '' : 'AND c.employee_id = ?'} ORDER BY c.claim_date DESC, c.created_at DESC LIMIT 200`,
      [entityId, ...(all ? [] : [actor.id])],
    );
  }

  /** Same merchant, date and amount on another live claim is treated as a duplicate unless the line explains itself. */
  private async duplicates(actor: Actor, claimId: string, lines: any[]) {
    for (const line of lines) {
      if (line.justification) continue;
      const [other] = await this.db.query(
        `SELECT c.number, c.id FROM expense_lines l JOIN expense_claims c ON c.id = l.claim_id
         WHERE c.tenant_id = ? AND c.id <> ? AND c.status IN ('SUBMITTED','APPROVED','PAYING','PAID')
           AND l.merchant = ? AND l.expense_date = ? AND l.amount = CAST(? AS DECIMAL(19,4)) LIMIT 1`,
        [actor.tenantId, claimId, line.merchant, line.expense_date, line.amount],
      );
      if (other) {
        throw new UnprocessableEntityException(`Line ${line.line_no} looks like a duplicate of ${other.number ?? 'a pending claim'}. Add a justification if it is genuine.`);
      }
    }
  }

  async submit(actor: Actor, id: string) {
    const claim = await this.get(actor, id);
    if (claim.employee_id !== actor.id) throw new ForbiddenException('Only the claimant can submit a claim.');
    if (claim.status !== 'DRAFT') throw new ConflictException(`This claim is ${claim.status}, not DRAFT.`);
    const entity = await loadEntity(this.db, actor, claim.entity_id);
    const input: ClaimInput = {
      entityId: claim.entity_id, claimDate: claim.claim_date, purpose: claim.purpose, currency: claim.currency, exchangeRate: String(claim.exchange_rate),
      lines: claim.lines.map((l: any) => ({
        categoryId: l.category_id, expenseDate: l.expense_date, merchant: l.merchant, amount: l.amount,
        receiptReference: l.receipt_reference, justification: l.justification, dimensionIds: [],
      })),
    };
    const computed = await this.compute(actor, input, entity);
    if (!computed.compliant) throw new UnprocessableEntityException(computed.problems[0].message);
    await this.duplicates(actor, id, claim.lines);

    const payable = await controlAccount(this.db, actor.tenantId, 'EXPENSE_PAYABLE');
    const common = { currency: claim.currency, exchangeRate: String(claim.exchange_rate) };
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: claim.entity_id, journalDate: claim.claim_date, narration: `Expenses: ${claim.employee_name} - ${claim.purpose}`.slice(0, 500),
      lines: claim.lines.flatMap((l: any) => [
        { ...common, accountId: l.account_id, debit: l.amount, description: `${l.merchant}${l.description ? `: ${l.description}` : ''}`.slice(0, 255), dimensionIds: l.dimension_ids },
        { ...common, accountId: payable, credit: l.amount },
      ]),
    }), 'EXPENSE');
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE expense_claims SET status = 'SUBMITTED', journal_id = ? WHERE id = ? AND status = 'DRAFT'`, [journal.id, id]);
      await audit(tx, actor, 'expense.submitted', 'expense_claim', id, { journal: journal.id });
    });
    await this.journals.submit(actor, journal.id);
    return this.get(actor, id);
  }

  async reimburse(actor: Actor, id: string, input: z.infer<typeof ReimburseBody>) {
    const claim = await this.load(actor, id);
    if (claim.status !== 'APPROVED') throw new ConflictException(`A ${claim.status} claim cannot be reimbursed.`);
    const [bank] = await this.db.query('SELECT account_id, currency FROM bank_accounts WHERE id = ? AND entity_id = ? AND is_active = 1', [input.bankAccountId, claim.entity_id]);
    if (!bank) throw new UnprocessableEntityException('This bank account is not available.');
    if (bank.currency !== claim.currency) throw new UnprocessableEntityException(`This claim is in ${claim.currency}; use a ${claim.currency} bank account.`);
    const payable = await controlAccount(this.db, actor.tenantId, 'EXPENSE_PAYABLE');
    const common = { currency: claim.currency, exchangeRate: String(claim.exchange_rate) };
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: claim.entity_id, journalDate: input.date, reference: claim.number, narration: `Reimburse ${claim.number}`,
      lines: [{ ...common, accountId: payable, debit: claim.total }, { ...common, accountId: bank.account_id, credit: claim.total }],
    }), 'EXPENSE');
    await this.db.tx(async (tx) => {
      const changed = await tx.run(
        `UPDATE expense_claims SET status = 'PAYING', payment_journal_id = ?, bank_account_id = ? WHERE id = ? AND status = 'APPROVED'`, [journal.id, input.bankAccountId, id],
      );
      if (!changed) throw new ConflictException('The claim changed. Reload and try again.');
      await audit(tx, actor, 'expense.reimbursement_submitted', 'expense_claim', id, { journal: journal.id });
    });
    await this.journals.submit(actor, journal.id);
    return this.get(actor, id);
  }

  async reconciliation(actor: Actor, entityId: string, asOf: string) {
    await loadEntity(this.db, actor, entityId);
    const [open] = await this.db.query(
      `SELECT COALESCE(SUM(base_total), 0) AS total FROM expense_claims WHERE entity_id = ? AND status IN ('APPROVED','PAYING') AND claim_date <= ?`, [entityId, asOf],
    );
    const account = await controlAccount(this.db, actor.tenantId, 'EXPENSE_PAYABLE');
    const [gl] = await this.db.query(
      `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id
       WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`,
      [entityId, account, asOf],
    );
    return this.calc.call('/v1/subledger/reconcile', { subledger_total: open.total, control_debit: gl.debit, control_credit: gl.credit, control_side: 'CREDIT' });
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    const [claim] = await tx.query(`SELECT id, entity_id FROM expense_claims WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    if (claim) {
      const number = await nextSequence(tx, claim.entity_id, 'EXPENSE', 'EXP');
      await tx.run(`UPDATE expense_claims SET status = 'APPROVED', number = ? WHERE id = ?`, [number, claim.id]);
      await audit(tx, actor, 'expense.approved', 'expense_claim', claim.id, { number });
    }
    await tx.run(`UPDATE expense_claims SET status = 'PAID' WHERE payment_journal_id = ? AND status = 'PAYING'`, [journal.id]);
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    await tx.run(`UPDATE expense_claims SET status = 'REJECTED' WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    const paying = await tx.run(
      `UPDATE expense_claims SET status = 'APPROVED', payment_journal_id = NULL, bank_account_id = NULL WHERE payment_journal_id = ? AND status = 'PAYING'`, [journal.id],
    );
    if (paying) await this.journals.discard(tx, actor, journal.id);
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [paid] = await this.db.query(`SELECT id FROM expense_claims WHERE journal_id = ? AND status IN ('PAYING','PAID')`, [journal.id]);
    if (paid) throw new ConflictException('Reverse the reimbursement first.');
  }

  async onReversed(tx: Queryable, _actor: Actor, journal: any) {
    await tx.run(`UPDATE expense_claims SET status = 'VOID' WHERE journal_id = ? AND status = 'APPROVED'`, [journal.id]);
    await tx.run(`UPDATE expense_claims SET status = 'APPROVED', payment_journal_id = NULL, bank_account_id = NULL WHERE payment_journal_id = ? AND status = 'PAID'`, [journal.id]);
  }
}

@Controller('expenses')
export class ExpensesController {
  constructor(@Inject(ExpensesService) private expenses: ExpensesService) {}

  @Get('categories')
  @RequirePermission('expenses.submit')
  categories(@CurrentActor() actor: Actor, @Query('entityId') entityId?: string) {
    return this.expenses.categories(actor, entityId);
  }

  @Post('categories/:id/policy')
  @HttpCode(200)
  @RequirePermission('expenses.manage')
  setPolicy(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.expenses.setPolicy(actor, id, parse(PolicyBody, body));
  }

  @Post('categories')
  @RequirePermission('expenses.manage')
  createCategory(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.expenses.createCategory(actor, parse(CategoryBody, body));
  }

  @Patch('categories/:id')
  @RequirePermission('expenses.manage')
  updateCategory(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.expenses.updateCategory(actor, id, parse(CategoryPatch, body));
  }

  @Get('reconciliation')
  @RequirePermission('reports.read')
  reconciliation(@CurrentActor() actor: Actor, @Query('entityId') entityId: string, @Query('asOf') asOf: string) {
    return this.expenses.reconciliation(actor, entityId, parse(isoDate, asOf));
  }

  @Get()
  @RequirePermission('expenses.submit')
  list(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.expenses.list(actor, entityId);
  }

  @Post()
  @RequirePermission('expenses.submit')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.expenses.create(actor, parse(ClaimBody, body));
  }

  @Get(':id')
  @RequirePermission('expenses.submit')
  get(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.expenses.get(actor, id);
  }

  @Patch(':id')
  @RequirePermission('expenses.submit')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.expenses.update(actor, id, parse(ClaimBody, body));
  }

  @Delete(':id')
  @RequirePermission('expenses.submit')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.expenses.remove(actor, id);
  }

  @Post(':id/submit')
  @HttpCode(200)
  @RequirePermission('expenses.submit')
  submit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.expenses.submit(actor, id);
  }

  @Post(':id/reimburse')
  @HttpCode(200)
  @RequirePermission('expenses.manage')
  reimburse(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.expenses.reimburse(actor, id, parse(ReimburseBody, body));
  }
}
