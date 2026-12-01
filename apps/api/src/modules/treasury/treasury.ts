import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity } from '../../ledger/entities.js';
import { IMPORTED_SOURCES } from '../../ledger/balances.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';
import { AnalysisService, nextDay, View } from './analysis.js';
import { fixed, money } from '../statements/trial-balance.js';

const SOURCE = 'TREASURY';
const percent = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, 'Use a percentage with up to 4 decimals');
const interestRate = z.string().regex(/^\d{1,3}(\.\d{1,6})?$/, 'Use a rate with up to 6 decimals');
const signedValue = z.string().regex(/^-?\d{1,12}(\.\d{1,6})?$/, 'Use a number with up to 6 decimals');

const Scope = z.object({ entityId: z.string().min(1), asOf: isoDate.optional() });
const PeriodScope = z.object({ entityId: z.string().min(1), periodId: z.string().min(1).optional() });
const FacilityBody = z.object({
  entityId: z.string().min(1),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  lender: z.string().min(1).max(160),
  typeCode: z.string().min(1),
  limitAmount: amount,
  isCommitted: z.boolean().default(true),
  rateBasis: z.string().min(1),
  interestRate,
  dayCount: z.string().min(1),
  methodCode: z.string().min(1),
  frequencyCode: z.string().optional().nullable(),
  termPeriods: z.coerce.number().int().min(1).max(1200).optional().nullable(),
  startDate: isoDate,
  maturityDate: isoDate.optional().nullable(),
  liabilityAccountId: z.string().optional().nullable(),
  expenseAccountId: z.string().optional().nullable(),
  // The lender's own instalments, for LENDER_SCHEDULE: each line's principal and interest exactly as the lender states them.
  scheduleLines: z.array(z.object({ dueDate: isoDate, principal: amount, interest: amount.default('0') })).max(1200).optional().nullable(),
});
const RateBody = z.object({ interestRate, note: z.string().min(1).max(255) });
const DrawdownBody = z.object({ date: isoDate, amount, bankAccountId: z.string().min(1) });
const RepaymentBody = z.object({ date: isoDate, principal: amount.default('0'), interest: amount.default('0'), bankAccountId: z.string().min(1) });
const AccrualBody = z.object({ periodId: z.string().min(1) });
const CovenantBody = z.object({
  entityId: z.string().min(1),
  facilityId: z.string().optional().nullable(),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  ratioKey: z.string().min(1),
  operatorCode: z.string().min(1),
  threshold: signedValue,
  warningMarginPct: percent.default('0'),
  testView: View.default('ltm'),
});
const CovenantPatch = z.object({ isActive: z.boolean() });
const ItemBody = z.object({
  entityId: z.string().min(1),
  description: z.string().min(1).max(255),
  flow: z.enum(['IN', 'OUT']),
  amount,
  dueDate: isoDate,
  frequencyCode: z.string().optional().nullable(),
  repeatUntil: isoDate.optional().nullable(),
});
const VersionBody = z.object({
  entityId: z.string().min(1), name: z.string().trim().min(1).max(120), asOf: isoDate.optional(), scenarioCode: z.string().max(32).optional().nullable(),
});
const DecisionBody = z.object({ note: z.string().trim().max(500).optional().nullable() });
const RejectBody = z.object({ note: z.string().trim().min(1, 'Say why the forecast is rejected.').max(500) });
const CompareQuery = z.object({ base: z.string().min(1), other: z.string().min(1) });
const PolicyBody = z.object({ entityId: z.string().min(1), minimumCash: amount, note: z.string().max(255).optional().nullable() });
const ScenarioFields = z.object({
  name: z.string().min(1).max(96),
  description: z.string().min(1).max(255),
  arDelayDays: z.coerce.number().int().min(0).max(3650).default(0),
  arHaircutPct: percent.default('0'),
  apAccelerateDays: z.coerce.number().int().min(0).max(3650).default(0),
  inflowHaircutPct: percent.default('0'),
  outflowUpliftPct: percent.default('0'),
  facilityDrawablePct: percent.default('100'),
});
const ScenarioBody = ScenarioFields.extend({ code: z.string().min(1).max(24) });
const HoldingBody = z.object({
  entityId: z.string().min(1),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  typeCode: z.string().min(1),
  cost: amount,
  purchaseDate: isoDate,
  maturityDate: isoDate.optional().nullable(),
  ratePercent: interestRate.optional().nullable(),
  accountId: z.string().optional().nullable(),
  /** Credits this bank and creates a journal for approval. Omit when the holding is already on the ledger. */
  bankAccountId: z.string().optional().nullable(),
});
const ValuationBody = z.object({ marketValue: amount, valuationDate: isoDate, source: z.string().min(1).max(160) });

const today = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class TreasuryService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
    @Inject(AnalysisService) private analysis: AnalysisService,
  ) {
    journals.hooks.push(this);
  }

  async options() {
    const list = (sql: string) => this.db.query(sql);
    const [bases, facilityTypes, methods, frequencies, dayCounts, rateBases, kinds, operators, statuses, sources, investmentTypes, ratios] = await Promise.all([
      list('SELECT code, label, description FROM figure_bases ORDER BY sort_order'),
      list('SELECT code, label FROM facility_types ORDER BY sort_order'),
      list('SELECT code, label, has_schedule FROM repayment_methods ORDER BY sort_order'),
      list('SELECT code, label, months FROM payment_frequencies ORDER BY sort_order'),
      list('SELECT code, label FROM day_count_conventions ORDER BY sort_order'),
      list('SELECT code, label FROM rate_bases ORDER BY sort_order'),
      list('SELECT code, label FROM debt_transaction_kinds ORDER BY sort_order'),
      list('SELECT code, label, symbol FROM covenant_operators'),
      list('SELECT code, label, severity FROM covenant_statuses ORDER BY sort_order'),
      list('SELECT code, label, flow, basis_code, note FROM forecast_sources ORDER BY sort_order'),
      list('SELECT code, label FROM investment_types ORDER BY sort_order'),
      list(`SELECT d.ratio_key, d.label, d.category_code, u.suffix FROM ratio_definitions d JOIN ratio_units u ON u.code = d.unit_code WHERE d.is_active = 1 ORDER BY d.sort_order`),
    ]);
    return { bases, facilityTypes, methods, frequencies, dayCounts, rateBases, kinds, operators, statuses, sources, investmentTypes, ratios };
  }

  private async ledgerCash(entityId: string, asOf: string) {
    const [row] = await this.db.query(
      `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit, COALESCE(SUM(l.base_debit - l.base_credit), 0) AS net
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
       WHERE j.entity_id = ? AND a.cash_flow_tag = 'CASH' AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`,
      [entityId, asOf],
    );
    return row.net as string;
  }

  /** Book balances are measured from posted journals; the statement balance is what the bank last sent. */
  async position(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const asOf = q.asOf ?? today();
    const banks = await this.db.query(
      `SELECT b.id, b.name, b.account_number, b.currency, a.code AS account_code,
         COALESCE((SELECT SUM(l.txn_debit - l.txn_credit) FROM journal_lines l JOIN journals j ON j.id = l.journal_id
           WHERE l.account_id = b.account_id AND j.entity_id = b.entity_id AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?), 0) AS book_txn,
         COALESCE((SELECT SUM(l.base_debit - l.base_credit) FROM journal_lines l JOIN journals j ON j.id = l.journal_id
           WHERE l.account_id = b.account_id AND j.entity_id = b.entity_id AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?), 0) AS book_base,
         (SELECT b.opening_balance + SUM(s.amount) FROM bank_statement_lines s WHERE s.bank_account_id = b.id AND s.line_date <= ?) AS statement_balance
       FROM bank_accounts b JOIN accounts a ON a.id = b.account_id WHERE b.entity_id = ? AND b.is_active = 1 ORDER BY b.name`,
      [asOf, asOf, asOf, q.entityId],
    );
    // The period's movements: from the start of the accounting period holding the as-of date (its month when none does).
    // Summing every cash debit to date made "period inflows" equal the whole cash balance.
    const [periodRow] = await this.db.query('SELECT start_date FROM accounting_periods WHERE entity_id = ? AND start_date <= ? AND end_date >= ?', [q.entityId, asOf, asOf]);
    const from = periodRow?.start_date ? String(periodRow.start_date).slice(0, 10) : `${asOf.slice(0, 7)}-01`;
    const imported = IMPORTED_SOURCES.map(() => '?').join(',');
    const [movementRows, [policy], recentTransactions] = await Promise.all([
      this.db.query(
        `SELECT COALESCE(SUM(l.base_debit), 0) AS total_inflows, COALESCE(SUM(l.base_credit), 0) AS total_outflows,
           COUNT(*) AS line_count, COALESCE(SUM(j.source IN (${imported})), 0) AS imported_lines
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
         WHERE j.entity_id = ? AND a.cash_flow_tag = 'CASH' AND j.status IN ('POSTED','REVERSED') AND j.journal_date BETWEEN ? AND ?`,
        [...IMPORTED_SOURCES, q.entityId, from, asOf],
      ),
      this.db.query('SELECT minimum_cash, note FROM treasury_policies WHERE entity_id = ?', [q.entityId]),
      this.db.query(
        `SELECT l.id, j.journal_date AS date, j.number AS journal_no, j.narration, a.code AS account_code,
           (SELECT b.name FROM bank_accounts b WHERE b.account_id = a.id AND b.entity_id = j.entity_id LIMIT 1) AS bank_name,
           l.txn_debit, l.txn_credit, l.base_debit, l.base_credit, l.txn_currency AS currency
         FROM journal_lines l
         JOIN journals j ON j.id = l.journal_id
         JOIN accounts a ON a.id = l.account_id
         WHERE j.entity_id = ? AND a.cash_flow_tag = 'CASH' AND j.status = 'POSTED' AND j.journal_date <= ?
         ORDER BY j.journal_date DESC, j.created_at DESC LIMIT 50`,
        [q.entityId, asOf],
      ),
    ]);
    // The engine gives the totals, cash above the policy minimum (none without a policy) and the net movement.
    const result = await this.calc.call('/v1/treasury/position', {
      ledger_cash: await this.ledgerCash(q.entityId, asOf),
      banks: banks.map((b) => ({ id: b.id, currency: b.currency, book_txn: b.book_txn, book_base: b.book_base, statement_balance: b.statement_balance })),
      minimum_cash: policy?.minimum_cash ?? null,
      inflows: movementRows[0]?.total_inflows ?? '0',
      outflows: movementRows[0]?.total_outflows ?? '0',
    });
    const lines = Number(movementRows[0]?.line_count ?? 0);
    return {
      as_of: asOf, currency: entity.functional_currency, ...result,
      movements_from: from,
      // Uploaded statements post each month's cash change as one net line, so gross receipts and payments are not known
      // for them: the screen shows the net movement instead of a gross split that reads as "no payments".
      movements_basis: lines > 0 && Number(movementRows[0]?.imported_lines ?? 0) === lines ? 'NET_FROM_STATEMENTS' : 'GROSS',
      transactions: recentTransactions,
      rows: result.rows.map((r: any) => {
        const bank = banks.find((b) => b.id === r.id)!;
        return { ...r, name: bank.name, account_number: bank.account_number, currency: bank.currency, account_code: bank.account_code };
      }),
    };
  }

  private async facilityInputs(entityId: string, asOf: string) {
    const facilities = await this.db.query(
      `SELECT f.*, m.has_schedule, t.label AS type_label, r.label AS rate_label,
         COALESCE((SELECT SUM(x.principal) FROM debt_transactions x WHERE x.facility_id = f.id AND x.kind = 'DRAWDOWN' AND x.status = 'POSTED' AND x.txn_date <= ?), 0) AS drawn,
         COALESCE((SELECT SUM(x.principal) FROM debt_transactions x WHERE x.facility_id = f.id AND x.kind = 'REPAYMENT' AND x.status = 'POSTED' AND x.txn_date <= ?), 0) AS repaid,
         COALESCE((SELECT SUM(x.interest) FROM debt_transactions x WHERE x.facility_id = f.id AND x.kind = 'ACCRUAL' AND x.status = 'POSTED' AND x.txn_date <= ?), 0) AS accrued,
         COALESCE((SELECT SUM(x.interest) FROM debt_transactions x WHERE x.facility_id = f.id AND x.kind = 'REPAYMENT' AND x.status = 'POSTED' AND x.txn_date <= ?), 0) AS interest_paid
       FROM debt_facilities f JOIN repayment_methods m ON m.code = f.method_code JOIN facility_types t ON t.code = f.type_code JOIN rate_bases r ON r.code = f.rate_basis
       WHERE f.entity_id = ? AND f.is_active = 1 ORDER BY f.code`,
      [asOf, asOf, asOf, asOf, entityId],
    );
    const lines = await this.db.query(
      `SELECT l.facility_id, l.due_date, l.principal, l.interest FROM loan_schedule_lines l JOIN debt_facilities f ON f.id = l.facility_id
       WHERE f.entity_id = ? ORDER BY l.line_no`,
      [entityId],
    );
    return { facilities, lines };
  }

  async facilities(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const asOf = q.asOf ?? today();
    const { facilities, lines } = await this.facilityInputs(q.entityId, asOf);
    const buckets = await this.db.query('SELECT sort_order, label, from_days, to_days FROM maturity_buckets ORDER BY sort_order');
    const result = await this.calc.call('/v1/treasury/facilities', {
      as_of: asOf, buckets,
      facilities: facilities.map((f) => ({
        id: f.id, limit_amount: f.limit_amount, is_committed: Boolean(f.is_committed), revolving: !f.has_schedule, maturity_date: f.maturity_date,
        drawn: f.drawn, repaid: f.repaid, accrued: f.accrued, interest_paid: f.interest_paid,
        lines: lines.filter((l) => l.facility_id === f.id).map((l) => ({ due_date: l.due_date, principal: l.principal, interest: l.interest })),
      })),
    });
    return {
      as_of: asOf, currency: entity.functional_currency, ...result,
      rows: result.rows.map((r: any) => {
        const f = facilities.find((x) => x.id === r.id)!;
        return {
          ...r, code: f.code, name: f.name, lender: f.lender, type_label: f.type_label, rate_basis: f.rate_basis, rate_label: f.rate_label, interest_rate: f.interest_rate,
          limit_amount: f.limit_amount, maturity_date: f.maturity_date, is_committed: Boolean(f.is_committed), has_schedule: Boolean(f.has_schedule),
        };
      }),
    };
  }

  private async load(actor: Actor, id: string) {
    const [facility] = await this.db.query(
      `SELECT f.*, m.has_schedule FROM debt_facilities f JOIN repayment_methods m ON m.code = f.method_code WHERE f.id = ? AND f.tenant_id = ?`, [id, actor.tenantId],
    );
    if (!facility || !canAccessEntity(actor, facility.entity_id)) throw new NotFoundException('Facility not found.');
    return facility;
  }

  async facility(actor: Actor, id: string) {
    const facility = await this.load(actor, id);
    const [schedule, transactions, report] = await Promise.all([
      this.db.query('SELECT line_no, due_date, opening_balance, principal, interest, payment, closing_balance FROM loan_schedule_lines WHERE facility_id = ? ORDER BY line_no', [id]),
      this.db.query(
        `SELECT x.id, x.kind, k.label AS kind_label, x.txn_date, x.principal, x.interest, x.accrual_from, x.accrual_to, x.status, x.journal_id
         FROM debt_transactions x JOIN debt_transaction_kinds k ON k.code = x.kind WHERE x.facility_id = ? ORDER BY x.created_at DESC`, [id],
      ),
      this.facilities(actor, { entityId: facility.entity_id }),
    ]);
    return { facility, schedule, transactions, position: report.rows.find((r: any) => r.id === id) ?? null };
  }

  private async schedule(input: z.infer<typeof FacilityBody>, entity: any) {
    const [method] = await this.db.query('SELECT * FROM repayment_methods WHERE code = ?', [input.methodCode]);
    if (!method) throw new UnprocessableEntityException('Unknown repayment method.');
    if (!method.has_schedule) {
      if (!input.maturityDate) throw new UnprocessableEntityException('A revolving facility needs a maturity date.');
      return { method, lines: [], maturity: input.maturityDate, computed: null };
    }
    if (method.code === 'LENDER_SCHEDULE') return { method, ...lenderSchedule(input, entity.minor_units), computed: null };
    const [frequency] = await this.db.query('SELECT * FROM payment_frequencies WHERE code = ?', [input.frequencyCode ?? '']);
    if (!frequency || !input.termPeriods) throw new UnprocessableEntityException('Choose a repayment frequency and the number of repayments.');
    const computed = await this.calc.call('/v1/treasury/amortisation', {
      principal: input.limitAmount, annual_rate_percent: input.interestRate, start_date: input.startDate, periods: input.termPeriods,
      months_per_period: frequency.months, method: input.methodCode, day_count: input.dayCount, functional_minor_units: entity.minor_units,
    });
    if (!computed.valid) throw new UnprocessableEntityException(computed.errors[0].message);
    return { method, lines: computed.lines as any[], maturity: computed.maturity_date as string, computed };
  }

  async previewSchedule(actor: Actor, input: z.infer<typeof FacilityBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const { computed, maturity, lines } = await this.schedule(input, entity);
    return { maturity_date: maturity, schedule: computed ?? { valid: true, lines, maturity_date: maturity } };
  }

  async createFacility(actor: Actor, input: z.infer<typeof FacilityBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const [taken] = await this.db.query('SELECT id FROM debt_facilities WHERE entity_id = ? AND code = ?', [input.entityId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const { lines, maturity } = await this.schedule(input, entity);
    if (maturity <= input.startDate) throw new UnprocessableEntityException('Maturity must be after the start date.');
    const liability = input.liabilityAccountId || await controlAccount(this.db, actor.tenantId, 'DEBT_PRINCIPAL');
    const expense = input.expenseAccountId || await controlAccount(this.db, actor.tenantId, 'INTEREST_EXPENSE');
    const [debt] = await this.db.query(
      'SELECT a.id FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.id = ? AND a.tenant_id = ? AND s.is_debt = 1 AND a.is_active = 1', [liability, actor.tenantId],
    );
    if (!debt) throw new UnprocessableEntityException('The liability account must be an active debt account.');
    const [cost] = await this.db.query('SELECT id FROM accounts WHERE id = ? AND tenant_id = ? AND is_active = 1', [expense, actor.tenantId]);
    if (!cost) throw new UnprocessableEntityException('The interest account is not available.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO debt_facilities (id, tenant_id, entity_id, code, name, lender, type_code, currency, limit_amount, is_committed, rate_basis, interest_rate, day_count,
           method_code, frequency_code, term_periods, start_date, maturity_date, liability_account_id, expense_account_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.code, input.name, input.lender, input.typeCode, entity.functional_currency, input.limitAmount, input.isCommitted,
          input.rateBasis, input.interestRate, input.dayCount, input.methodCode, input.frequencyCode ?? null, input.termPeriods ?? null, input.startDate, maturity,
          liability, expense, actor.id, timestamp()],
      );
      for (const l of lines) {
        await tx.run(
          `INSERT INTO loan_schedule_lines (facility_id, line_no, due_date, opening_balance, principal, interest, payment, closing_balance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, l.line_no, l.due_date, l.opening_balance, l.principal, l.interest, l.payment, l.closing_balance],
        );
      }
      await audit(tx, actor, 'treasury.facility_created', 'debt_facility', id, { code: input.code, limit: input.limitAmount });
    });
    return { id };
  }

  /** The schedule stays as agreed; a new rate applies to accruals from now on and to the sensitivity. */
  async changeRate(actor: Actor, id: string, input: z.infer<typeof RateBody>) {
    const facility = await this.load(actor, id);
    if (facility.rate_basis !== 'FLOATING') throw new ConflictException('Only a floating rate can be changed.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE debt_facilities SET interest_rate = ? WHERE id = ?', [input.interestRate, id]);
      await tx.run(
        'INSERT INTO facility_rate_changes (id, facility_id, old_rate, new_rate, effective_note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), id, facility.interest_rate, input.interestRate, input.note, actor.id, timestamp()],
      );
      await audit(tx, actor, 'treasury.rate_changed', 'debt_facility', id, { from: facility.interest_rate, to: input.interestRate });
    });
    return { ok: true };
  }

  private async bank(facility: any, bankAccountId: string) {
    const [bank] = await this.db.query('SELECT account_id, currency FROM bank_accounts WHERE id = ? AND entity_id = ? AND is_active = 1', [bankAccountId, facility.entity_id]);
    if (!bank) throw new UnprocessableEntityException('This bank account is not available.');
    if (bank.currency !== facility.currency) throw new UnprocessableEntityException(`Use a ${facility.currency} bank account.`);
    return bank.account_id as string;
  }

  private async assertNothingPending(id: string, db: Queryable = this.db) {
    const [pending] = await db.query(`SELECT id FROM debt_transactions WHERE facility_id = ? AND status = 'SUBMITTED' LIMIT 1`, [id]);
    if (pending) throw new ConflictException('Another movement on this facility is awaiting approval.');
  }

  /** Interest already accrued assumed the balance stayed put, so a balance cannot change inside an accrued range. */
  private async assertAfterAccrual(id: string, date: string) {
    const [last] = await this.db.query(`SELECT MAX(accrual_to) AS accrual_to FROM debt_transactions WHERE facility_id = ? AND kind = 'ACCRUAL' AND status IN ('SUBMITTED','POSTED')`, [id]);
    if (last.accrual_to && date <= last.accrual_to) throw new ConflictException(`Interest is accrued to ${last.accrual_to}; date this movement after that.`);
  }

  private async figures(facility: any) {
    const { facilities } = await this.facilityInputs(facility.entity_id, '9999-12-31');
    return facilities.find((f) => f.id === facility.id)!;
  }

  private async outstanding(figures: any): Promise<string> {
    const check = await this.calc.call('/v1/treasury/facilities', {
      as_of: '9999-12-30', buckets: [], facilities: [{ id: figures.id, limit_amount: figures.limit_amount, maturity_date: figures.maturity_date, drawn: figures.drawn, repaid: figures.repaid, accrued: figures.accrued, interest_paid: figures.interest_paid }],
    });
    return check.rows[0].outstanding;
  }

  private async record(actor: Actor, facility: any, kind: string, date: string, journal: any, values: { principal?: string; interest?: string; from?: string; to?: string; bankAccountId?: string }) {
    const id = crypto.randomUUID();
    try {
      await this.db.tx(async (tx) => {
        await tx.query('SELECT id FROM debt_facilities WHERE id = ? FOR UPDATE', [facility.id]);
        await this.assertNothingPending(facility.id, tx);
        await tx.run(
          `INSERT INTO debt_transactions (id, tenant_id, entity_id, facility_id, kind, txn_date, principal, interest, accrual_from, accrual_to, bank_account_id, journal_id, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, actor.tenantId, facility.entity_id, facility.id, kind, date, values.principal ?? '0', values.interest ?? '0', values.from ?? null, values.to ?? null,
            values.bankAccountId ?? null, journal.id, actor.id, timestamp()],
        );
        await audit(tx, actor, `treasury.${kind.toLowerCase()}_submitted`, 'debt_facility', facility.id, { principal: values.principal, interest: values.interest });
      });
    } catch (error) {
      await this.db.tx((tx) => this.journals.discard(tx, actor, journal.id));
      throw error;
    }
    await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal.id };
  }

  private journal(facility: any, date: string, narration: string, entries: any[], accounts: Record<string, string>) {
    return JournalBody.parse({
      entityId: facility.entity_id, journalDate: date, reference: facility.code, narration: narration.slice(0, 500),
      lines: entries.map((e) => ({ accountId: accounts[e.role], currency: facility.currency, debit: e.debit, credit: e.credit })),
    });
  }

  async drawdown(actor: Actor, id: string, input: z.infer<typeof DrawdownBody>) {
    const facility = await this.load(actor, id);
    if (input.date < facility.start_date || input.date >= facility.maturity_date) throw new UnprocessableEntityException('The date must fall within the life of the facility.');
    await this.assertNothingPending(id);
    await this.assertAfterAccrual(id, input.date);
    const figures = await this.figures(facility);
    const check = await this.calc.call('/v1/treasury/movement', {
      kind: 'DRAWDOWN', limit_amount: facility.limit_amount, outstanding: await this.outstanding(figures), drawn: figures.drawn, revolving: !facility.has_schedule, principal: input.amount,
    });
    if (!check.valid) throw new UnprocessableEntityException(check.errors[0].message);
    const accounts = { BANK: await this.bank(facility, input.bankAccountId), LIABILITY: facility.liability_account_id };
    const journal = await this.journals.create(actor, this.journal(facility, input.date, `Drawdown ${facility.code}`, check.entries, accounts), SOURCE);
    return this.record(actor, facility, 'DRAWDOWN', input.date, journal, { principal: input.amount, bankAccountId: input.bankAccountId });
  }

  async repay(actor: Actor, id: string, input: z.infer<typeof RepaymentBody>) {
    const facility = await this.load(actor, id);
    if (!Number(input.principal) && !Number(input.interest)) throw new UnprocessableEntityException('Enter principal or interest.');
    if (input.date < facility.start_date) throw new UnprocessableEntityException('The date is before the facility starts.');
    await this.assertNothingPending(id);
    await this.assertAfterAccrual(id, input.date);
    const figures = await this.figures(facility);
    const outstanding = await this.outstanding(figures);
    const report = await this.calc.call('/v1/treasury/facilities', {
      as_of: input.date, buckets: [], facilities: [{ id, limit_amount: facility.limit_amount, maturity_date: facility.maturity_date, accrued: figures.accrued, interest_paid: figures.interest_paid }],
    });
    const check = await this.calc.call('/v1/treasury/movement', {
      kind: 'REPAYMENT', limit_amount: facility.limit_amount, outstanding, accrued_interest: report.rows[0].accrued_interest, principal: input.principal, interest: input.interest,
    });
    if (!check.valid) throw new UnprocessableEntityException(check.errors[0].message);
    const accounts = {
      BANK: await this.bank(facility, input.bankAccountId), LIABILITY: facility.liability_account_id, ACCRUED: await controlAccount(this.db, actor.tenantId, 'ACCRUED_INTEREST'),
    };
    const journal = await this.journals.create(actor, this.journal(facility, input.date, `Repayment ${facility.code}`, check.entries, accounts), SOURCE);
    return this.record(actor, facility, 'REPAYMENT', input.date, journal, { principal: input.principal, interest: input.interest, bankAccountId: input.bankAccountId });
  }

  private async accrualScope(actor: Actor, id: string, periodId: string) {
    const facility = await this.load(actor, id);
    const entity = await loadEntity(this.db, actor, facility.entity_id);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND entity_id = ?', [periodId, facility.entity_id]);
    if (!period) throw new NotFoundException('Period not found.');
    const [last] = await this.db.query(`SELECT MAX(accrual_to) AS accrual_to FROM debt_transactions WHERE facility_id = ? AND kind = 'ACCRUAL' AND status IN ('SUBMITTED','POSTED')`, [id]);
    const moves = await this.db.query(
      `SELECT kind, txn_date, principal FROM debt_transactions WHERE facility_id = ? AND kind IN ('DRAWDOWN','REPAYMENT') AND status = 'POSTED' ORDER BY txn_date`, [id],
    );
    const first = moves.find((m) => m.kind === 'DRAWDOWN');
    if (!first) throw new ConflictException('Nothing has been drawn on this facility.');
    const from = last.accrual_to ? nextDay(last.accrual_to) : first.txn_date;
    if (period.end_date < from) throw new ConflictException(`Interest is already accrued to ${last.accrual_to}.`);
    const computed = await this.calc.call('/v1/treasury/accrual', {
      opening_balance: '0', date_from: from, date_to: period.end_date, annual_rate_percent: facility.interest_rate, day_count: facility.day_count,
      functional_minor_units: entity.minor_units,
      movements: moves.map((m) => ({ date: m.txn_date, amount: `${m.kind === 'REPAYMENT' ? '-' : ''}${m.principal}` })),
    });
    return { facility, period, from, to: period.end_date, computed };
  }

  async previewAccrual(actor: Actor, id: string, periodId: string) {
    const { from, to, computed } = await this.accrualScope(actor, id, periodId);
    return { from, to, ...computed };
  }

  async accrue(actor: Actor, id: string, input: z.infer<typeof AccrualBody>) {
    const { facility, period, from, to, computed } = await this.accrualScope(actor, id, input.periodId);
    await this.assertNothingPending(id);
    if (!Number(computed.interest)) throw new UnprocessableEntityException('There is no interest to accrue for this period.');
    const check = await this.calc.call('/v1/treasury/movement', { kind: 'ACCRUAL', limit_amount: '0', outstanding: '0', interest: computed.interest });
    const accounts = { EXPENSE: facility.expense_account_id, ACCRUED: await controlAccount(this.db, actor.tenantId, 'ACCRUED_INTEREST') };
    const journal = await this.journals.create(actor, this.journal(facility, to, `Interest ${facility.code} ${from} to ${to}`, check.entries, accounts), SOURCE);
    const result = await this.record(actor, facility, 'ACCRUAL', to, journal, { interest: computed.interest, from, to });
    return { ...result, interest: computed.interest, from, to, period: period.name };
  }

  /** Measured: open items. The facility and accrued interest figures here must agree with the ledger. */
  async reconciliation(actor: Actor, entityId: string, asOf: string) {
    await loadEntity(this.db, actor, entityId);
    const report = await this.facilities(actor, { entityId, asOf });
    const gl = async (where: string, args: unknown[]) => {
      const [row] = await this.db.query(
        `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ? AND ${where}`,
        [entityId, asOf, ...args],
      );
      return row;
    };
    const check = (total: string, row: any) => this.calc.call('/v1/subledger/reconcile', {
      subledger_total: total, control_debit: row.debit, control_credit: row.credit, control_side: 'CREDIT',
    });
    const accrued = await controlAccount(this.db, actor.tenantId, 'ACCRUED_INTEREST');
    return {
      accrued_interest: await check(report.accrued_interest, await gl('l.account_id = ?', [accrued])),
      debt: await check(report.outstanding, await gl('l.account_id IN (SELECT liability_account_id FROM debt_facilities WHERE entity_id = ?)', [entityId])),
    };
  }

  private async cashInputs(actor: Actor, entityId: string, asOf: string) {
    const open = await this.db.query(
      `SELECT t.ledger_code, d.due_date, t.direction * (d.base_total - COALESCE(SUM(a.base_amount), 0)) AS amount
       FROM documents d JOIN document_types t ON t.code = d.type_code
       LEFT JOIN (SELECT pa.document_id, pa.base_amount FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id WHERE p.status = 'POSTED') a ON a.document_id = d.id
       WHERE d.tenant_id = ? AND d.entity_id = ? AND d.status = 'POSTED'
       GROUP BY d.id, t.ledger_code, d.due_date, t.direction, d.base_total HAVING amount <> 0`,
      [actor.tenantId, entityId],
    );
    const items: any[] = open.map((o) => ({ source: o.ledger_code === 'AR' ? 'AR_OPEN' : 'AP_OPEN', flow: o.ledger_code === 'AR' ? 'IN' : 'OUT', date: o.due_date, amount: o.amount }));
    const debt = await this.facilities(actor, { entityId, asOf });
    for (const row of debt.rows) {
      for (const u of row.unpaid) {
        if (Number(u.principal)) items.push({ source: 'DEBT_SERVICE', flow: 'OUT', date: u.due_date, amount: u.principal });
        if (Number(u.interest)) items.push({ source: 'DEBT_SERVICE', flow: 'OUT', date: u.due_date, amount: u.interest });
      }
    }
    const scheduled = await this.scheduledItems(actor, entityId);
    for (const s of scheduled) {
      items.push({ source: s.flow === 'IN' ? 'SCHEDULED_IN' : 'SCHEDULED_OUT', flow: s.flow, date: s.due_date, amount: s.amount, months_step: s.months ?? null, repeat_until: s.repeat_until });
    }
    const [policy] = await this.db.query('SELECT minimum_cash, note FROM treasury_policies WHERE entity_id = ?', [entityId]);
    const weeks = await getSetting(this.db, 'treasury_forecast_weeks');
    const openingCash = await this.ledgerCash(entityId, asOf);
    // No open invoices or bills to forecast from (books kept from uploaded statements): carry the ledger's own cash
    // run-rate instead, the average monthly net change in cash spread evenly by week. Dropped once open items exist.
    if (!open.length) {
      const rate = await this.runway(actor, entityId, asOf, openingCash);
      const monthly = rate?.average_change == null ? 0 : Number(rate.average_change);
      if (monthly) {
        const weekly = (Math.abs(monthly) * 12 / 52).toFixed(2);
        const start = Date.parse(`${asOf}T00:00:00Z`);
        for (let w = 1; w <= weeks; w += 1) {
          items.push({
            source: monthly > 0 ? 'RUN_RATE_IN' : 'RUN_RATE_OUT', flow: monthly > 0 ? 'IN' : 'OUT',
            // The last day of forecast week w (week 1 runs from the as-of date for seven days).
            date: new Date(start + ((w - 1) * 7 + 6) * 86_400_000).toISOString().slice(0, 10), amount: weekly,
          });
        }
      }
    }
    return {
      as_of: asOf, weeks, opening_cash: openingCash,
      committed_undrawn: debt.committed_undrawn, minimum_cash: policy?.minimum_cash ?? null, items,
    };
  }

  async runway(actor: Actor, entityId: string, asOf: string, cash: string) {
    const count = await getSetting(this.db, 'treasury_runway_months');
    const periods = (await this.db.query(
      'SELECT name, start_date, end_date FROM accounting_periods WHERE tenant_id = ? AND entity_id = ? AND end_date < ? ORDER BY start_date DESC LIMIT ?', [actor.tenantId, entityId, asOf, count],
    )).reverse();
    const months = [];
    for (const p of periods) {
      const [row] = await this.db.query(
        `SELECT COUNT(*) AS line_count, COALESCE(SUM(l.base_debit - l.base_credit), 0) AS net FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
         WHERE j.entity_id = ? AND a.cash_flow_tag = 'CASH' AND j.status IN ('POSTED','REVERSED') AND j.journal_date BETWEEN ? AND ?`,
        [entityId, p.start_date, p.end_date],
      );
      months.push({ label: p.name, cash_change: row.net, lines: Number(row.line_count) });
    }
    // Months before the first cash movement say nothing about burn.
    const firstActive = months.findIndex((m) => m.lines > 0);
    const active = firstActive < 0 ? [] : months.slice(firstActive);
    return this.calc.call('/v1/treasury/runway', { cash, months: active.map(({ label, cash_change }) => ({ label, cash_change })) });
  }

  async forecast(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const asOf = q.asOf ?? today();
    const inputs = await this.cashInputs(actor, q.entityId, asOf);
    const [result, runway, sources, [policy]] = await Promise.all([
      this.calc.call('/v1/treasury/forecast', inputs),
      this.runway(actor, q.entityId, asOf, inputs.opening_cash),
      this.db.query("SELECT code, label, flow, basis_code, note FROM forecast_sources WHERE basis_code <> 'MEASURED' ORDER BY sort_order"),
      this.db.query('SELECT minimum_cash, note FROM treasury_policies WHERE entity_id = ?', [q.entityId]),
    ]);
    return { as_of: asOf, currency: entity.functional_currency, ...result, runway, sources, policy: policy ?? null };
  }

  // ---------------------------------------------------------------------------------------------- forecast versions

  /** Saves the forecast as it stands now (or under a liquidity scenario) as a named version with its exact inputs. */
  async createVersion(actor: Actor, input: z.infer<typeof VersionBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const asOf = input.asOf ?? today();
    const [taken] = await this.db.query('SELECT id FROM cash_forecast_versions WHERE entity_id = ? AND name = ?', [entity.id, input.name]);
    if (taken) throw new ConflictException(`A forecast named ${input.name} already exists.`);
    let scenario: Record<string, unknown> | null = null;
    if (input.scenarioCode) {
      const [row] = await this.db.query('SELECT * FROM liquidity_scenarios WHERE tenant_id = ? AND code = ?', [actor.tenantId, input.scenarioCode]);
      if (!row) throw new NotFoundException('Scenario not found.');
      scenario = {
        ar_delay_days: row.ar_delay_days, ar_haircut_pct: row.ar_haircut_pct, ap_accelerate_days: row.ap_accelerate_days, inflow_haircut_pct: row.inflow_haircut_pct,
        outflow_uplift_pct: row.outflow_uplift_pct, facility_drawable_pct: row.facility_drawable_pct,
      };
    }
    const inputs = await this.cashInputs(actor, entity.id, asOf);
    const result = await this.calc.call<any>('/v1/treasury/forecast', { ...inputs, scenario });
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO cash_forecast_versions (id, tenant_id, entity_id, name, as_of, weeks, scenario_code, scenario_json, opening_cash, closing_cash, items_json, result_json,
           status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?)`,
        [id, actor.tenantId, entity.id, input.name, asOf, inputs.weeks, input.scenarioCode ?? null, scenario ? JSON.stringify(scenario) : null,
          result.opening_cash, result.closing_cash, JSON.stringify(inputs), JSON.stringify(result), actor.id, timestamp()],
      );
      await audit(tx, actor, 'treasury.forecast_saved', 'cash_forecast_version', id, { name: input.name, as_of: asOf, scenario: input.scenarioCode ?? null });
    });
    return { id };
  }

  async versions(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT v.id, v.name, v.as_of, v.weeks, v.scenario_code, v.opening_cash, v.closing_cash, v.status, v.created_at, v.submitted_at, v.decided_at, v.decision_note,
              c.name AS created_by_name, d.name AS decided_by_name
       FROM cash_forecast_versions v JOIN users c ON c.id = v.created_by LEFT JOIN users d ON d.id = v.decided_by
       WHERE v.tenant_id = ? AND v.entity_id = ? ORDER BY v.as_of DESC, v.created_at DESC`,
      [actor.tenantId, entityId],
    );
  }

  private async loadVersion(actor: Actor, id: string): Promise<any> {
    const [v] = await this.db.query('SELECT * FROM cash_forecast_versions WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!v || !canAccessEntity(actor, v.entity_id)) throw new NotFoundException('Forecast not found.');
    const json = (x: unknown) => (typeof x === 'string' ? JSON.parse(x) : x);
    return { ...v, items_json: json(v.items_json), result_json: json(v.result_json), scenario_json: json(v.scenario_json) };
  }

  /** How much of the forecast rests on documents and contracts, on figures typed in, or on the ledger's run-rate. */
  private evidence(items: any[]) {
    const basis: Record<string, string> = { AR_OPEN: 'CONTRACTUAL', AP_OPEN: 'CONTRACTUAL', DEBT_SERVICE: 'CONTRACTUAL', SCHEDULED_IN: 'ENTERED', SCHEDULED_OUT: 'ENTERED', RUN_RATE_IN: 'RUN_RATE', RUN_RATE_OUT: 'RUN_RATE' };
    const totals: Record<string, bigint> = { CONTRACTUAL: 0n, ENTERED: 0n, RUN_RATE: 0n };
    for (const i of items) totals[basis[i.source] ?? 'ENTERED'] += fixed(String(i.amount)) < 0n ? -fixed(String(i.amount)) : fixed(String(i.amount));
    const all = totals.CONTRACTUAL + totals.ENTERED + totals.RUN_RATE;
    const pct = (n: bigint) => (all === 0n ? null : (Number((n * 10000n) / all) / 100).toFixed(2));
    return { gross: money(all), contractual_pct: pct(totals.CONTRACTUAL), entered_pct: pct(totals.ENTERED), run_rate_pct: pct(totals.RUN_RATE) };
  }

  async version(actor: Actor, id: string) {
    const v = await this.loadVersion(actor, id);
    const [creator] = await this.db.query('SELECT name FROM users WHERE id = ?', [v.created_by]);
    const [decider] = v.decided_by ? await this.db.query('SELECT name FROM users WHERE id = ?', [v.decided_by]) : [null];
    return {
      id: v.id, entity_id: v.entity_id, name: v.name, as_of: v.as_of, weeks: v.weeks, status: v.status, scenario_code: v.scenario_code, scenario: v.scenario_json,
      created_by: v.created_by, created_by_name: creator?.name ?? null, created_at: v.created_at, submitted_at: v.submitted_at,
      decided_by_name: decider?.name ?? null, decided_at: v.decided_at, decision_note: v.decision_note, superseded_at: v.superseded_at,
      evidence: this.evidence(v.items_json.items ?? []), forecast: v.result_json,
    };
  }

  async submitVersion(actor: Actor, id: string) {
    const v = await this.loadVersion(actor, id);
    if (v.status !== 'DRAFT') throw new ConflictException('Only a draft forecast can be submitted.');
    if (v.created_by !== actor.id) throw new ForbiddenException('Only the person who saved the forecast can submit it.');
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE cash_forecast_versions SET status = 'SUBMITTED', submitted_by = ?, submitted_at = ? WHERE id = ? AND status = 'DRAFT'`, [actor.id, timestamp(), id]);
      await audit(tx, actor, 'treasury.forecast_submitted', 'cash_forecast_version', id, {});
    });
    return { ok: true };
  }

  async withdrawVersion(actor: Actor, id: string) {
    const v = await this.loadVersion(actor, id);
    if (v.status !== 'SUBMITTED') throw new ConflictException('Only a submitted forecast can be withdrawn.');
    if (v.created_by !== actor.id) throw new ForbiddenException('Only the person who submitted the forecast can withdraw it.');
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE cash_forecast_versions SET status = 'DRAFT', submitted_by = NULL, submitted_at = NULL WHERE id = ? AND status = 'SUBMITTED'`, [id]);
      await audit(tx, actor, 'treasury.forecast_withdrawn', 'cash_forecast_version', id, {});
    });
    return { ok: true };
  }

  async decideVersion(actor: Actor, id: string, approve: boolean, note: string | null) {
    const v = await this.loadVersion(actor, id);
    if (v.status !== 'SUBMITTED') throw new ConflictException('Only a submitted forecast can be approved or rejected.');
    if (v.created_by === actor.id) throw new ForbiddenException('The person who prepared a forecast cannot approve or reject it.');
    const now = timestamp();
    await this.db.tx(async (tx) => {
      if (approve) {
        await tx.run(`UPDATE cash_forecast_versions SET status = 'SUPERSEDED', superseded_at = ? WHERE entity_id = ? AND status = 'APPROVED'`, [now, v.entity_id]);
      }
      await tx.run(
        `UPDATE cash_forecast_versions SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'SUBMITTED'`,
        [approve ? 'APPROVED' : 'REJECTED', actor.id, now, note, id],
      );
      await audit(tx, actor, approve ? 'treasury.forecast_approved' : 'treasury.forecast_rejected', 'cash_forecast_version', id, { note });
    });
    return { ok: true };
  }

  /** Cash that actually moved in each forecast week that has ended, by the same headings the forecast uses. */
  async versionActuals(actor: Actor, id: string) {
    const v = await this.loadVersion(actor, id);
    const entity = await loadEntity(this.db, actor, v.entity_id);
    const weeks: any[] = v.result_json.weeks ?? [];
    const now = today();
    const ended = weeks.filter((w) => w.end < now);
    const actuals = [];
    if (ended.length) {
      const rows = await this.db.query(
        `SELECT j.id, j.journal_date, SUM(l.base_debit - l.base_credit) AS net,
                MAX(p.ledger_code) AS ledger_code, MAX(dt.kind) AS debt_kind
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
         LEFT JOIN payments p ON p.journal_id = j.id AND p.status = 'POSTED'
         LEFT JOIN debt_transactions dt ON dt.journal_id = j.id AND dt.status = 'POSTED'
         WHERE j.entity_id = ? AND a.cash_flow_tag = 'CASH' AND j.status IN ('POSTED','REVERSED') AND j.journal_date BETWEEN ? AND ?
         GROUP BY j.id, j.journal_date`,
        [entity.id, ended[0].start, ended[ended.length - 1].end],
      );
      const category = (r: any) => (r.ledger_code === 'AR' ? 'AR_OPEN' : r.ledger_code === 'AP' ? 'AP_OPEN'
        : r.debt_kind === 'REPAYMENT' ? 'DEBT_SERVICE' : r.debt_kind === 'DRAWDOWN' ? 'DEBT_DRAWDOWN' : 'OTHER');
      for (const w of ended) {
        const inflows: Record<string, bigint> = {};
        const outflows: Record<string, bigint> = {};
        for (const r of rows) {
          const d = String(r.journal_date instanceof Date ? r.journal_date.toISOString() : r.journal_date).slice(0, 10);
          if (d < w.start || d > w.end) continue;
          const n = fixed(String(r.net));
          const side = n >= 0n ? inflows : outflows;
          side[category(r)] = (side[category(r)] ?? 0n) + (n >= 0n ? n : -n);
        }
        const asText = (o: Record<string, bigint>) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== 0n).map(([k, x]) => [k, money(x)]));
        actuals.push({ week: w.week, closing: await this.ledgerCash(entity.id, w.end), inflows: asText(inflows), outflows: asText(outflows) });
      }
    }
    const labels = Object.fromEntries((await this.db.query('SELECT code, label FROM forecast_sources')).map((r: any) => [r.code, r.label]));
    const result = await this.calc.call<any>('/v1/treasury/forecast/actuals', { forecast: ended, actuals, labels });
    return { id: v.id, name: v.name, as_of: v.as_of, currency: entity.functional_currency, weeks_remaining: weeks.length - ended.length, ...result };
  }

  async compareVersions(actor: Actor, q: z.infer<typeof CompareQuery>) {
    const [base, other] = await Promise.all([this.loadVersion(actor, q.base), this.loadVersion(actor, q.other)]);
    if (base.entity_id !== other.entity_id) throw new UnprocessableEntityException('Compare forecasts of the same company.');
    const result = await this.calc.call<any>('/v1/treasury/forecast/compare', { base: base.result_json.weeks, other: other.result_json.weeks });
    const summary = (v: any) => ({ id: v.id, name: v.name, as_of: v.as_of, status: v.status, scenario_code: v.scenario_code, opening_cash: v.opening_cash, closing_cash: v.closing_cash });
    return { base: summary(base), other: summary(other), ...result };
  }

  async stress(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const asOf = q.asOf ?? today();
    const [base, scenarios] = await Promise.all([this.cashInputs(actor, q.entityId, asOf), this.scenarios(actor)]);
    const result = await this.calc.call('/v1/treasury/stress', {
      base,
      cases: scenarios.filter((s) => s.is_active).map((s) => ({
        code: s.code, name: s.name, description: s.description,
        scenario: {
          ar_delay_days: s.ar_delay_days, ar_haircut_pct: s.ar_haircut_pct, ap_accelerate_days: s.ap_accelerate_days, inflow_haircut_pct: s.inflow_haircut_pct,
          outflow_uplift_pct: s.outflow_uplift_pct, facility_drawable_pct: s.facility_drawable_pct,
        },
      })),
    });
    return { as_of: asOf, currency: entity.functional_currency, ...result };
  }

  scenarios(actor: Actor) {
    return this.db.query('SELECT * FROM liquidity_scenarios WHERE tenant_id = ? ORDER BY created_at, code', [actor.tenantId]);
  }

  async createScenario(actor: Actor, input: z.infer<typeof ScenarioBody>) {
    const [taken] = await this.db.query('SELECT id FROM liquidity_scenarios WHERE tenant_id = ? AND code = ?', [actor.tenantId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO liquidity_scenarios (id, tenant_id, code, name, description, ar_delay_days, ar_haircut_pct, ap_accelerate_days, inflow_haircut_pct, outflow_uplift_pct, facility_drawable_pct, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.code, input.name, input.description, input.arDelayDays, input.arHaircutPct, input.apAccelerateDays, input.inflowHaircutPct, input.outflowUpliftPct, input.facilityDrawablePct, timestamp()],
      );
      await audit(tx, actor, 'treasury.scenario_created', 'liquidity_scenario', id, input);
    });
    return { id };
  }

  async updateScenario(actor: Actor, id: string, input: z.infer<typeof ScenarioFields>) {
    const [row] = await this.db.query('SELECT id FROM liquidity_scenarios WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Scenario not found.');
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE liquidity_scenarios SET name = ?, description = ?, ar_delay_days = ?, ar_haircut_pct = ?, ap_accelerate_days = ?, inflow_haircut_pct = ?, outflow_uplift_pct = ?, facility_drawable_pct = ? WHERE id = ?`,
        [input.name, input.description, input.arDelayDays, input.arHaircutPct, input.apAccelerateDays, input.inflowHaircutPct, input.outflowUpliftPct, input.facilityDrawablePct, id],
      );
      await audit(tx, actor, 'treasury.scenario_updated', 'liquidity_scenario', id, input);
    });
    return { ok: true };
  }

  async setPolicy(actor: Actor, input: z.infer<typeof PolicyBody>) {
    await loadEntity(this.db, actor, input.entityId);
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO treasury_policies (entity_id, tenant_id, minimum_cash, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE minimum_cash = VALUES(minimum_cash), note = VALUES(note), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
        [input.entityId, actor.tenantId, input.minimumCash, input.note ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'treasury.policy_set', 'legal_entity', input.entityId, input);
    });
    return { ok: true };
  }

  async scheduledItems(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT s.id, s.description, s.flow, s.amount, s.due_date, s.frequency_code, s.repeat_until, f.months, f.label AS frequency_label
       FROM scheduled_cash_items s LEFT JOIN payment_frequencies f ON f.code = s.frequency_code WHERE s.entity_id = ? AND s.is_active = 1 ORDER BY s.due_date`,
      [entityId],
    );
  }

  async createItem(actor: Actor, input: z.infer<typeof ItemBody>) {
    await loadEntity(this.db, actor, input.entityId);
    if (!Number(input.amount)) throw new UnprocessableEntityException('Enter an amount.');
    if (input.frequencyCode) {
      const [frequency] = await this.db.query('SELECT code FROM payment_frequencies WHERE code = ?', [input.frequencyCode]);
      if (!frequency) throw new UnprocessableEntityException('Unknown frequency.');
    }
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO scheduled_cash_items (id, tenant_id, entity_id, description, flow, amount, due_date, frequency_code, repeat_until, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.description, input.flow, input.amount, input.dueDate, input.frequencyCode || null, input.repeatUntil || null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'treasury.item_created', 'scheduled_cash_item', id, input);
    });
    return { id };
  }

  async removeItem(actor: Actor, id: string) {
    const [item] = await this.db.query('SELECT entity_id FROM scheduled_cash_items WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!item || !canAccessEntity(actor, item.entity_id)) throw new NotFoundException('Item not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE scheduled_cash_items SET is_active = 0 WHERE id = ?', [id]);
      await audit(tx, actor, 'treasury.item_removed', 'scheduled_cash_item', id);
    });
    return { ok: true };
  }

  private async covenantValues(actor: Actor, entity: any, period: any) {
    const rows = await this.db.query(
      `SELECT c.*, r.label AS ratio_label, r.formula, u.suffix, o.symbol, o.label AS operator_label, f.code AS facility_code
       FROM covenants c JOIN ratio_definitions r ON r.ratio_key = c.ratio_key JOIN ratio_units u ON u.code = r.unit_code JOIN covenant_operators o ON o.code = c.operator_code
       LEFT JOIN debt_facilities f ON f.id = c.facility_id WHERE c.entity_id = ? AND c.is_active = 1 ORDER BY c.code`,
      [entity.id],
    );
    const views = [...new Set(rows.map((r) => r.test_view as string))];
    const reports = new Map(await Promise.all(views.map(async (view) => [view, await this.analysis.ratioReport(actor, entity, period, view, 'year')] as const)));
    const valued = rows.map((c): any => {
      const ratio = reports.get(c.test_view).ratios.find((r: any) => r.ratio_key === c.ratio_key);
      return { ...c, value: ratio?.value ?? null, reason: ratio?.reason ?? null };
    });
    const tested = await this.calc.call('/v1/treasury/covenants', {
      rows: valued.map((c) => ({ id: c.id, value: c.value, operator_code: c.operator_code, threshold: c.threshold, warning_margin_pct: c.warning_margin_pct })),
    });
    return { rows: valued.map((c) => ({ ...c, ...tested.rows.find((t: any) => t.id === c.id) })), breaches: tested.breaches };
  }

  async covenants(actor: Actor, q: z.infer<typeof PeriodScope>) {
    const { entity, period } = await this.analysis.scope(actor, q.entityId, q.periodId);
    const [report, history] = await Promise.all([
      this.covenantValues(actor, entity, period),
      this.db.query(
        `SELECT t.id, t.covenant_id, t.ratio_value, t.threshold, t.status_code, t.tested_at, p.name AS period, c.code, u.name AS tested_by
         FROM covenant_tests t JOIN covenants c ON c.id = t.covenant_id JOIN accounting_periods p ON p.id = t.period_id JOIN users u ON u.id = t.tested_by
         WHERE c.entity_id = ? ORDER BY t.tested_at DESC LIMIT 50`, [q.entityId],
      ),
    ]);
    return { ...report, history, period: period.name };
  }

  async createCovenant(actor: Actor, input: z.infer<typeof CovenantBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [taken] = await this.db.query('SELECT id FROM covenants WHERE entity_id = ? AND code = ?', [input.entityId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const [ratio] = await this.db.query('SELECT ratio_key FROM ratio_definitions WHERE ratio_key = ? AND is_active = 1', [input.ratioKey]);
    if (!ratio) throw new UnprocessableEntityException('This ratio is not available.');
    const [operator] = await this.db.query('SELECT code FROM covenant_operators WHERE code = ?', [input.operatorCode]);
    if (!operator) throw new UnprocessableEntityException('Unknown test.');
    if (input.facilityId) {
      const [facility] = await this.db.query('SELECT id FROM debt_facilities WHERE id = ? AND entity_id = ?', [input.facilityId, input.entityId]);
      if (!facility) throw new UnprocessableEntityException('This facility is not available.');
    }
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO covenants (id, tenant_id, entity_id, facility_id, code, name, ratio_key, operator_code, threshold, warning_margin_pct, test_view, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.facilityId || null, input.code, input.name, input.ratioKey, input.operatorCode, input.threshold, input.warningMarginPct, input.testView, actor.id, timestamp()],
      );
      await audit(tx, actor, 'treasury.covenant_created', 'covenant', id, input);
    });
    return { id };
  }

  async updateCovenant(actor: Actor, id: string, input: z.infer<typeof CovenantPatch>) {
    const [row] = await this.db.query('SELECT entity_id FROM covenants WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Covenant not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE covenants SET is_active = ? WHERE id = ?', [input.isActive, id]);
      await audit(tx, actor, 'treasury.covenant_updated', 'covenant', id, input);
    });
    return { ok: true };
  }

  async testCovenants(actor: Actor, q: z.infer<typeof PeriodScope>) {
    const { entity, period } = await this.analysis.scope(actor, q.entityId, q.periodId);
    const report = await this.covenantValues(actor, entity, period);
    await this.db.tx(async (tx) => {
      for (const c of report.rows) {
        await tx.run(
          `INSERT INTO covenant_tests (id, tenant_id, covenant_id, period_id, ratio_value, threshold, operator_code, status_code, tested_by, tested_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), actor.tenantId, c.id, period.id, c.value, c.threshold, c.operator_code, c.status_code, actor.id, timestamp()],
        );
      }
      await audit(tx, actor, 'treasury.covenants_tested', 'legal_entity', q.entityId, { period: period.name, breaches: report.breaches });
    });
    return report;
  }

  async fxExposure(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const asOf = q.asOf ?? today();
    const documents = await this.db.query(
      `SELECT d.currency, t.ledger_code, t.direction * (d.total - COALESCE(SUM(a.amount), 0)) AS amount, t.direction * (d.base_total - COALESCE(SUM(a.base_amount), 0)) AS base
       FROM documents d JOIN document_types t ON t.code = d.type_code
       LEFT JOIN (SELECT pa.document_id, pa.amount, pa.base_amount FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id WHERE p.status = 'POSTED' AND p.payment_date <= ?) a ON a.document_id = d.id
       WHERE d.tenant_id = ? AND d.entity_id = ? AND d.status = 'POSTED' AND d.document_date <= ? AND d.currency <> ?
       GROUP BY d.id, d.currency, t.ledger_code, t.direction, d.total, d.base_total HAVING amount <> 0`,
      [asOf, actor.tenantId, q.entityId, asOf, entity.functional_currency],
    );
    const banks = (await this.position(actor, { entityId: q.entityId, asOf })).rows.filter((b: any) => b.currency !== entity.functional_currency);
    const balances = [
      ...documents.map((d) => ({ currency: d.currency, kind: d.ledger_code === 'AR' ? 'RECEIVABLE' : 'PAYABLE', amount: d.amount, base: d.base })),
      ...banks.map((b: any) => ({ currency: b.currency, kind: 'CASH', amount: b.book_txn, base: b.book_base })),
    ];
    const currencies = [...new Set(balances.map((b) => b.currency as string))];
    const rates = [];
    for (const currency of currencies) {
      const [row] = await this.db.query(
        `SELECT from_currency, rate, rate_date, source FROM exchange_rates WHERE tenant_id = ? AND rate_date <= ?
           AND ((from_currency = ? AND to_currency = ?) OR (from_currency = ? AND to_currency = ?)) ORDER BY rate_date DESC LIMIT 1`,
        [actor.tenantId, asOf, currency, entity.functional_currency, entity.functional_currency, currency],
      );
      if (row) rates.push({ currency, rate: row.rate, inverted: row.from_currency !== currency, rate_date: row.rate_date, source: row.source });
    }
    const shock = await getSetting(this.db, 'treasury_fx_shock_percent');
    const result = await this.calc.call('/v1/treasury/fx-exposure', { balances, rates, shock_percent: String(shock), functional_minor_units: entity.minor_units });
    return { as_of: asOf, currency: entity.functional_currency, ...result };
  }

  async rateSensitivity(actor: Actor, q: z.infer<typeof Scope>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const asOf = q.asOf ?? today();
    const report = await this.facilities(actor, { entityId: q.entityId, asOf });
    const [shocks, months] = await Promise.all([
      this.db.query('SELECT label, basis_points FROM rate_shocks ORDER BY sort_order'), getSetting(this.db, 'treasury_rate_horizon_months'),
    ]);
    const result = await this.calc.call('/v1/treasury/rate-sensitivity', {
      rows: report.rows.map((r: any) => ({ id: r.id, outstanding: r.outstanding, floating: r.rate_basis === 'FLOATING' })), shocks, months, functional_minor_units: entity.minor_units,
    });
    return { as_of: asOf, currency: entity.functional_currency, ...result };
  }

  async holdings(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const rows = await this.db.query(
      `SELECT h.*, t.label AS type_label, a.code AS account_code FROM investment_holdings h JOIN investment_types t ON t.code = h.type_code JOIN accounts a ON a.id = h.account_id
       WHERE h.entity_id = ? AND h.status IN ('PENDING','ACTIVE') ORDER BY h.code`, [entityId],
    );
    const result = await this.calc.call('/v1/treasury/holdings', { rows: rows.filter((r) => r.status === 'ACTIVE').map((r) => ({ id: r.id, cost: r.cost, market_value: r.market_value })) });
    return { ...result, rows: rows.map((r) => ({ ...r, unrealised: result.rows.find((x: any) => x.id === r.id)?.unrealised ?? null })) };
  }

  async createHolding(actor: Actor, input: z.infer<typeof HoldingBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const [taken] = await this.db.query('SELECT id FROM investment_holdings WHERE entity_id = ? AND code = ?', [input.entityId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const [type] = await this.db.query('SELECT code FROM investment_types WHERE code = ?', [input.typeCode]);
    if (!type) throw new UnprocessableEntityException('Unknown investment type.');
    const accountId = input.accountId || await controlAccount(this.db, actor.tenantId, 'INVESTMENTS');
    const [account] = await this.db.query('SELECT id FROM accounts WHERE id = ? AND tenant_id = ? AND is_active = 1', [accountId, actor.tenantId]);
    if (!account) throw new UnprocessableEntityException('This account is not available.');
    let journal: any = null;
    if (input.bankAccountId) {
      const bank = await this.bank({ entity_id: input.entityId, currency: entity.functional_currency }, input.bankAccountId);
      journal = await this.journals.create(actor, JournalBody.parse({
        entityId: input.entityId, journalDate: input.purchaseDate, reference: input.code, narration: `Purchase ${input.code} ${input.name}`.slice(0, 500),
        lines: [
          { accountId, currency: entity.functional_currency, debit: input.cost },
          { accountId: bank, currency: entity.functional_currency, credit: input.cost },
        ],
      }), SOURCE);
    }
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO investment_holdings (id, tenant_id, entity_id, code, name, type_code, cost, purchase_date, maturity_date, rate_percent, account_id, bank_account_id, journal_id, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.code, input.name, input.typeCode, input.cost, input.purchaseDate, input.maturityDate ?? null, input.ratePercent ?? null,
          accountId, input.bankAccountId || null, journal?.id ?? null, journal ? 'PENDING' : 'ACTIVE', actor.id, timestamp()],
      );
      await audit(tx, actor, 'treasury.holding_created', 'investment_holding', id, { code: input.code, cost: input.cost });
    });
    if (journal) await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal?.id ?? null };
  }

  async valueHolding(actor: Actor, id: string, input: z.infer<typeof ValuationBody>) {
    const [row] = await this.db.query('SELECT entity_id FROM investment_holdings WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row || !canAccessEntity(actor, row.entity_id)) throw new NotFoundException('Holding not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE investment_holdings SET market_value = ?, market_value_date = ?, market_value_source = ? WHERE id = ?', [input.marketValue, input.valuationDate, input.source, id]);
      await audit(tx, actor, 'treasury.holding_valued', 'investment_holding', id, input);
    });
    return { ok: true };
  }

  async surplusAnalysis(actor: Actor, q: z.infer<typeof PeriodScope>) {
    const { entity, period } = await this.analysis.scope(actor, q.entityId, q.periodId);
    const [report, [assump]] = await Promise.all([
      this.analysis.ratioReport(actor, entity, period, 'ltm', 'year'),
      this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
    ]);
    const m = report.measures ?? {};
    const cmp = report.comparative_measures ?? {};
    const cogs = m.cogs ?? '0';
    const opex = m.opex ?? '0';
    const interest = m.finance_cost ?? '0';
    const tax = m.tax ?? '0';
    const pbt = m.profit_before_tax != null ? Number(m.profit_before_tax) : 0;
    const curDebt = m.total_debt != null ? Number(m.total_debt) : 0;
    const prevDebt = cmp.total_debt != null ? Number(cmp.total_debt) : null;
    const avgDebt = prevDebt != null ? (curDebt + prevDebt) / 2 : curDebt;
    const taxRate = pbt > 0 ? String(Number(tax) / pbt) : null;
    const effectiveInterestRate = avgDebt > 0 ? String(Number(interest) / avgDebt) : null;
    const daysInYear = assump?.days_in_year != null ? Number(assump.days_in_year) : 365;
    const result = await this.calc.call('/v1/treasury/surplus-analysis', {
      cogs,
      opex,
      interest_expense: interest,
      tax_expense: tax,
      cash: m.cash ?? '0',
      short_term_investments: m.short_term_investments ?? '0',
      total_debt: m.total_debt ?? '0',
      days_in_year: daysInYear,
      min_cash_days: assump?.min_operating_cash_days != null ? String(assump.min_operating_cash_days) : null,
      effective_interest_rate: effectiveInterestRate,
      sti_market_yield: assump?.sti_market_yield != null ? String(assump.sti_market_yield) : null,
      tax_rate: taxRate,
    });
    return {
      entity: entity.name,
      currency: entity.functional_currency,
      period: period.name,
      period_end: period.end_date,
      days_in_year: daysInYear,
      ...result,
    };
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    await tx.run(`UPDATE debt_transactions SET status = 'POSTED' WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    await tx.run(`UPDATE investment_holdings SET status = 'ACTIVE' WHERE journal_id = ? AND status = 'PENDING'`, [journal.id]);
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const changed = (await tx.run(`UPDATE debt_transactions SET status = 'REJECTED', journal_id = NULL WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]))
      + (await tx.run(`UPDATE investment_holdings SET status = 'REJECTED', journal_id = NULL WHERE journal_id = ? AND status = 'PENDING'`, [journal.id]));
    if (changed) await this.journals.discard(tx, actor, journal.id);
  }

  /** Facility figures build on each other, so only the latest movement can be reversed. */
  async beforeReverse(_actor: Actor, journal: any) {
    const [txn] = await this.db.query('SELECT facility_id, created_at FROM debt_transactions WHERE journal_id = ?', [journal.id]);
    if (!txn) return;
    const [later] = await this.db.query(
      `SELECT id FROM debt_transactions WHERE facility_id = ? AND status IN ('SUBMITTED','POSTED') AND created_at > ? LIMIT 1`, [txn.facility_id, txn.created_at],
    );
    if (later) throw new ConflictException('Reverse the later movements on this facility first.');
  }

  async onReversed(tx: Queryable, _actor: Actor, journal: any) {
    await tx.run(`UPDATE debt_transactions SET status = 'VOID' WHERE journal_id = ? AND status = 'POSTED'`, [journal.id]);
    await tx.run(`UPDATE investment_holdings SET status = 'VOID' WHERE journal_id = ? AND status = 'ACTIVE'`, [journal.id]);
  }
}

@Controller('treasury')
export class TreasuryController {
  constructor(@Inject(TreasuryService) private treasury: TreasuryService) {}

  @Get('options')
  @RequirePermission('reports.read')
  options() {
    return this.treasury.options();
  }

  @Get('position')
  @RequirePermission('reports.read')
  position(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.position(actor, parse(Scope, query));
  }

  @Get('forecast')
  @RequirePermission('reports.read')
  forecast(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.forecast(actor, parse(Scope, query));
  }

  @Get('forecast/versions')
  @RequirePermission('reports.read')
  versions(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.versions(actor, parse(Scope, query).entityId);
  }

  @Post('forecast/versions')
  @RequirePermission('treasury.manage')
  createVersion(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.createVersion(actor, parse(VersionBody, body));
  }

  @Get('forecast/compare')
  @RequirePermission('reports.read')
  compareVersions(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.compareVersions(actor, parse(CompareQuery, query));
  }

  @Get('forecast/versions/:id')
  @RequirePermission('reports.read')
  version(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.treasury.version(actor, id);
  }

  @Get('forecast/versions/:id/actuals')
  @RequirePermission('reports.read')
  versionActuals(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.treasury.versionActuals(actor, id);
  }

  @Post('forecast/versions/:id/submit')
  @HttpCode(200)
  @RequirePermission('treasury.manage')
  submitVersion(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.treasury.submitVersion(actor, id);
  }

  @Post('forecast/versions/:id/withdraw')
  @HttpCode(200)
  @RequirePermission('treasury.manage')
  withdrawVersion(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.treasury.withdrawVersion(actor, id);
  }

  @Post('forecast/versions/:id/approve')
  @HttpCode(200)
  @RequirePermission('treasury.approve')
  approveVersion(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.decideVersion(actor, id, true, parse(DecisionBody, body ?? {}).note ?? null);
  }

  @Post('forecast/versions/:id/reject')
  @HttpCode(200)
  @RequirePermission('treasury.approve')
  rejectVersion(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.decideVersion(actor, id, false, parse(RejectBody, body).note);
  }

  @Get('stress')
  @RequirePermission('reports.read')
  stress(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.stress(actor, parse(Scope, query));
  }

  @Get('fx-exposure')
  @RequirePermission('reports.read')
  fxExposure(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.fxExposure(actor, parse(Scope, query));
  }

  @Get('rate-sensitivity')
  @RequirePermission('reports.read')
  rateSensitivity(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.rateSensitivity(actor, parse(Scope, query));
  }

  @Get('reconciliation')
  @RequirePermission('reports.read')
  reconciliation(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(Scope, query);
    return this.treasury.reconciliation(actor, q.entityId, q.asOf ?? today());
  }

  @Post('policy')
  @HttpCode(200)
  @RequirePermission('treasury.manage')
  setPolicy(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.setPolicy(actor, parse(PolicyBody, body));
  }

  @Get('scenarios')
  @RequirePermission('reports.read')
  scenarios(@CurrentActor() actor: Actor) {
    return this.treasury.scenarios(actor);
  }

  @Post('scenarios')
  @RequirePermission('treasury.manage')
  createScenario(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.createScenario(actor, parse(ScenarioBody, body));
  }

  @Patch('scenarios/:id')
  @RequirePermission('treasury.manage')
  updateScenario(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.updateScenario(actor, id, parse(ScenarioFields, body));
  }

  @Get('items')
  @RequirePermission('reports.read')
  items(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.treasury.scheduledItems(actor, entityId);
  }

  @Post('items')
  @RequirePermission('treasury.manage')
  createItem(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.createItem(actor, parse(ItemBody, body));
  }

  @Delete('items/:id')
  @RequirePermission('treasury.manage')
  removeItem(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.treasury.removeItem(actor, id);
  }

  @Get('covenants')
  @RequirePermission('reports.read')
  covenants(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.covenants(actor, parse(PeriodScope, query));
  }

  @Post('covenants/test')
  @HttpCode(200)
  @RequirePermission('treasury.manage')
  testCovenants(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.testCovenants(actor, parse(PeriodScope, body));
  }

  @Post('covenants')
  @RequirePermission('treasury.manage')
  createCovenant(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.createCovenant(actor, parse(CovenantBody, body));
  }

  @Patch('covenants/:id')
  @RequirePermission('treasury.manage')
  updateCovenant(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.updateCovenant(actor, id, parse(CovenantPatch, body));
  }

  @Get('holdings')
  @RequirePermission('reports.read')
  holdings(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.treasury.holdings(actor, entityId);
  }

  @Post('holdings')
  @RequirePermission('treasury.manage')
  createHolding(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.createHolding(actor, parse(HoldingBody, body));
  }

  @Post('holdings/:id/valuation')
  @HttpCode(200)
  @RequirePermission('treasury.manage')
  valueHolding(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.valueHolding(actor, id, parse(ValuationBody, body));
  }

  @Get('facilities')
  @RequirePermission('reports.read')
  facilities(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.facilities(actor, parse(Scope, query));
  }

  @Post('facilities/preview')
  @HttpCode(200)
  @RequirePermission('treasury.manage')
  previewSchedule(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.previewSchedule(actor, parse(FacilityBody, body));
  }

  @Post('facilities')
  @RequirePermission('treasury.manage')
  createFacility(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.treasury.createFacility(actor, parse(FacilityBody, body));
  }

  @Get('facilities/:id')
  @RequirePermission('reports.read')
  facility(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.treasury.facility(actor, id);
  }

  @Get('facilities/:id/accrual')
  @RequirePermission('reports.read')
  previewAccrual(@CurrentActor() actor: Actor, @Param('id') id: string, @Query('periodId') periodId: string) {
    return this.treasury.previewAccrual(actor, id, periodId);
  }

  @Get('surplus-analysis')
  @RequirePermission('reports.read')
  surplusAnalysis(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.treasury.surplusAnalysis(actor, parse(PeriodScope, query));
  }

  @Post('facilities/:id/rate')
  @HttpCode(200)
  @RequirePermission('treasury.manage')
  changeRate(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.changeRate(actor, id, parse(RateBody, body));
  }

  @Post('facilities/:id/drawdown')
  @RequirePermission('treasury.manage')
  drawdown(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.drawdown(actor, id, parse(DrawdownBody, body));
  }

  @Post('facilities/:id/repayment')
  @RequirePermission('treasury.manage')
  repay(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.repay(actor, id, parse(RepaymentBody, body));
  }

  @Post('facilities/:id/accrual')
  @RequirePermission('treasury.manage')
  accrue(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.treasury.accrue(actor, id, parse(AccrualBody, body));
  }
}

/**
 * The lender's schedule as stated: dates strictly ascending after the start date, and principal that repays exactly the
 * facility amount (in the company's minor units), so the schedule and the ledger cannot drift apart. Opening and closing
 * balances and payments are worked out from the lines; nothing is assumed about rates or timing.
 */
export function lenderSchedule(input: { limitAmount: string; startDate: string; scheduleLines?: { dueDate: string; principal: string; interest: string }[] | null }, minorUnits: number) {
  const rows = input.scheduleLines ?? [];
  if (!rows.length) throw new UnprocessableEntityException("Enter the lender's instalments: a due date, principal and interest for each.");
  const step = 10n ** BigInt(4 - Math.min(4, Math.max(0, Number(minorUnits ?? 2))));
  const lines: { line_no: number; due_date: string; opening_balance: string; principal: string; interest: string; payment: string; closing_balance: string }[] = [];
  let balance = fixed(input.limitAmount);
  let previous = input.startDate;
  for (const [i, r] of rows.entries()) {
    if (r.dueDate <= previous) throw new UnprocessableEntityException(`Instalment ${i + 1} is due on ${r.dueDate}; each due date must be after the previous one and after the start date.`);
    const principal = fixed(r.principal);
    const interest = fixed(r.interest);
    if (principal % step || interest % step) throw new UnprocessableEntityException(`Instalment ${i + 1} has more decimals than the currency allows.`);
    if (principal > balance) throw new UnprocessableEntityException(`Instalment ${i + 1} repays ${r.principal}, more than the ${money(balance)} still outstanding.`);
    lines.push({ line_no: i + 1, due_date: r.dueDate, opening_balance: money(balance), principal: money(principal), interest: money(interest), payment: money(principal + interest), closing_balance: money(balance - principal) });
    balance -= principal;
    previous = r.dueDate;
  }
  if (balance !== 0n) throw new UnprocessableEntityException(`The instalments repay ${money(fixed(input.limitAmount) - balance)} of ${money(fixed(input.limitAmount))}; the schedule must repay the facility in full.`);
  return { lines, maturity: previous };
}
