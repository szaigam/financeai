import {
  Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity, nextSequence } from '../../ledger/entities.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService } from '../../ledger/journals.service.js';

const SOURCE_IC = 'IC';
const SOURCE_FX = 'FX';
const POSTED = `('POSTED','REVERSED')`;
const percent = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/, 'Use a percentage with up to 4 decimals');

export const GroupBody = z.object({ code: z.string().min(1).max(32), name: z.string().min(1).max(160), presentationCurrency: z.string().length(3) });
export const MemberBody = z.object({
  entityId: z.string().min(1),
  holderEntityId: z.string().optional().nullable(),
  ownershipPercent: percent,
  investmentCost: amount.default('0'),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.optional().nullable(),
});
const EndBody = z.object({ effectiveTo: isoDate });
export const TransactionBody = z.object({
  groupId: z.string().min(1),
  typeCode: z.string().min(1),
  fromEntityId: z.string().min(1),
  toEntityId: z.string().min(1),
  date: isoDate,
  currency: z.string().length(3),
  amount,
  fromAccountId: z.string().optional().nullable(),
  toAccountId: z.string().optional().nullable(),
  reference: z.string().max(64).optional().nullable(),
  narration: z.string().min(1).max(500),
});
const ReportQuery = z.object({ groupId: z.string().min(1), asOf: isoDate, from: isoDate.optional() });
export const RevaluationBody = z.object({ entityId: z.string().min(1), periodId: z.string().min(1) });
export const AdjustmentBody = z.object({
  groupId: z.string().min(1),
  date: isoDate,
  narration: z.string().min(1).max(500),
  lines: z.array(z.object({
    accountId: z.string().min(1), entityId: z.string().optional().nullable(), description: z.string().max(255).optional().nullable(),
    debit: amount.default('0'), credit: amount.default('0'),
  })).min(2).max(200),
});
const ReasonBody = z.object({ reason: z.string().min(1).max(500) });

const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const inClause = (values: unknown[]) => values.map(() => '?').join(',');

@Injectable()
export class ConsolidationService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  private membersOf(groupId: string) {
    return this.db.query(
      `SELECT m.*, e.name AS entity_name, e.functional_currency, h.name AS holder_name
       FROM group_members m JOIN legal_entities e ON e.id = m.entity_id LEFT JOIN legal_entities h ON h.id = m.holder_entity_id
       WHERE m.group_id = ? ORDER BY m.holder_entity_id IS NOT NULL, e.name, m.effective_from`,
      [groupId],
    );
  }

  /** A group is reachable only by someone who can reach every entity in it, because its figures disclose them all. */
  private async loadGroup(actor: Actor, id: string) {
    const [group] = await this.db.query(
      `SELECT g.*, c.minor_units FROM consolidation_groups g JOIN currencies c ON c.code = g.presentation_currency WHERE g.id = ? AND g.tenant_id = ?`,
      [id, actor.tenantId],
    );
    if (!group) throw new NotFoundException('Group not found.');
    const members = await this.membersOf(id);
    if (members.some((m) => !canAccessEntity(actor, m.entity_id))) throw new NotFoundException('Group not found.');
    return { group, members };
  }

  async groups(actor: Actor) {
    const rows = await this.db.query('SELECT id, code, name, presentation_currency, created_at FROM consolidation_groups WHERE tenant_id = ? ORDER BY code', [actor.tenantId]);
    const out = [];
    for (const row of rows) {
      const members = await this.membersOf(row.id);
      if (members.every((m) => canAccessEntity(actor, m.entity_id))) out.push({ ...row, members });
    }
    return out;
  }

  async createGroup(actor: Actor, input: z.infer<typeof GroupBody>) {
    const [taken] = await this.db.query('SELECT id FROM consolidation_groups WHERE tenant_id = ? AND code = ?', [actor.tenantId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const [currency] = await this.db.query('SELECT code FROM currencies WHERE code = ?', [input.presentationCurrency]);
    if (!currency) throw new UnprocessableEntityException('Unknown currency.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO consolidation_groups (id, tenant_id, code, name, presentation_currency, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.code, input.name, input.presentationCurrency, actor.id, timestamp()],
      );
      await audit(tx, actor, 'consolidation.group_created', 'consolidation_group', id, input);
    });
    return { id };
  }

  private overlaps(a: any, from: string, to: string | null) {
    return a.effective_from <= (to ?? '9999-12-31') && (a.effective_to ?? '9999-12-31') >= from;
  }

  async addMember(actor: Actor, groupId: string, input: z.infer<typeof MemberBody>) {
    const { members } = await this.loadGroup(actor, groupId);
    await loadEntity(this.db, actor, input.entityId);
    const holder = input.holderEntityId ?? null;
    const to = input.effectiveTo ?? null;
    if (to && to < input.effectiveFrom) throw new UnprocessableEntityException('The end date is before the start date.');
    if (Number(input.ownershipPercent) <= 0 || Number(input.ownershipPercent) > 100) {
      throw new UnprocessableEntityException('Ownership must be above 0 and at most 100 percent.');
    }
    const own = members.filter((m) => m.entity_id === input.entityId);
    if (holder) {
      if (holder === input.entityId) throw new UnprocessableEntityException('An entity cannot hold itself.');
      if (!members.some((m) => m.entity_id === holder)) throw new UnprocessableEntityException('The holder must be a member of this group.');
      // Walking up from the holder must never reach this entity, or ownership would be circular.
      const seen = new Set<string>();
      for (let at: string | null | undefined = holder; at; at = members.find((m) => m.entity_id === at)?.holder_entity_id) {
        if (at === input.entityId) throw new UnprocessableEntityException('This ownership would be circular.');
        if (seen.has(at)) break;
        seen.add(at);
      }
    } else {
      if (Number(input.ownershipPercent) !== 100) throw new UnprocessableEntityException('The holding company is the group: record it at 100 percent.');
      if (members.some((m) => !m.holder_entity_id && m.entity_id !== input.entityId)) throw new ConflictException('This group already has a holding company.');
    }
    if (own.some((m) => this.overlaps(m, input.effectiveFrom, to))) throw new ConflictException('This entity already has a stake in those dates. End it first.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO group_members (id, tenant_id, group_id, entity_id, holder_entity_id, ownership_percent, investment_cost, effective_from, effective_to, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, groupId, input.entityId, holder, input.ownershipPercent, input.investmentCost, input.effectiveFrom, to, actor.id, timestamp()],
      );
      await audit(tx, actor, 'consolidation.member_added', 'consolidation_group', groupId, input);
    });
    return { id };
  }

  async endMember(actor: Actor, id: string, effectiveTo: string) {
    const [member] = await this.db.query('SELECT * FROM group_members WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!member) throw new NotFoundException('Member not found.');
    await this.loadGroup(actor, member.group_id);
    if (effectiveTo < member.effective_from) throw new UnprocessableEntityException('The end date is before the start date.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE group_members SET effective_to = ? WHERE id = ?', [effectiveTo, id]);
      await audit(tx, actor, 'consolidation.member_ended', 'consolidation_group', member.group_id, { entityId: member.entity_id, effectiveTo });
    });
    return { id };
  }

  types() {
    return this.db.query('SELECT * FROM intercompany_types ORDER BY sort_order');
  }

  private ratesFor(tenantId: string, currencies: string[], target: string) {
    return this.db.query(
      `SELECT from_currency, to_currency, rate_date, rate FROM exchange_rates
       WHERE tenant_id = ? AND ((to_currency = ? AND from_currency IN (${inClause(currencies)})) OR (from_currency = ? AND to_currency IN (${inClause(currencies)})))`,
      [tenantId, target, ...currencies, target, ...currencies],
    );
  }

  private async maintainedRate(tenantId: string, from: string, to: string, on: string): Promise<string> {
    if (from === to) return '1';
    const rates = await this.ratesFor(tenantId, [from], to);
    const result = await this.calc.call('/v1/consolidation/rate', { from_currency: from, to_currency: to, on, rates });
    if (!result.rate) throw new UnprocessableEntityException({ message: result.missing[0].message, missing: result.missing });
    return result.rate;
  }

  private stakeOn(members: any[], entityId: string, on: string) {
    return members.find((m) => m.entity_id === entityId && m.effective_from <= on && (!m.effective_to || m.effective_to >= on));
  }

  private async chosenAccount(actor: Actor, id: string | null | undefined, hint: string) {
    if (!id) throw new UnprocessableEntityException(`Choose the ${hint.toLowerCase()}.`);
    const [control] = await this.db.query(
      `SELECT 1 AS found FROM control_accounts c JOIN control_account_roles r ON r.code = c.role_code WHERE c.tenant_id = ? AND r.subledger_only = 1 AND c.account_id = ?`,
      [actor.tenantId, id],
    );
    if (control) throw new UnprocessableEntityException('A control account cannot be chosen here.');
    return id;
  }

  private async side(actor: Actor, debitRole: string | null, creditRole: string | null, chosen: string | null | undefined, hint: string) {
    return {
      debit: debitRole ? await controlAccount(this.db, actor.tenantId, debitRole) : await this.chosenAccount(actor, chosen, hint),
      credit: creditRole ? await controlAccount(this.db, actor.tenantId, creditRole) : await this.chosenAccount(actor, chosen, hint),
    };
  }

  async transactions(actor: Actor, groupId: string) {
    await this.loadGroup(actor, groupId);
    return this.db.query(
      `SELECT t.*, y.label AS type_label, a.name AS from_name, b.name AS to_name, ja.status AS from_journal_status, jb.status AS to_journal_status
       FROM intercompany_transactions t JOIN intercompany_types y ON y.code = t.type_code
       JOIN legal_entities a ON a.id = t.from_entity_id JOIN legal_entities b ON b.id = t.to_entity_id
       LEFT JOIN journals ja ON ja.id = t.from_journal_id LEFT JOIN journals jb ON jb.id = t.to_journal_id
       WHERE t.group_id = ? ORDER BY t.transaction_date DESC, t.number DESC`,
      [groupId],
    );
  }

  async createTransaction(actor: Actor, input: z.infer<typeof TransactionBody>) {
    const { group, members } = await this.loadGroup(actor, input.groupId);
    const [from, to] = [await loadEntity(this.db, actor, input.fromEntityId), await loadEntity(this.db, actor, input.toEntityId)];
    if (from.id === to.id) throw new UnprocessableEntityException('Choose two different entities.');
    if (!this.stakeOn(members, from.id, input.date) || !this.stakeOn(members, to.id, input.date)) {
      throw new UnprocessableEntityException(`Both entities must be in ${group.name} on ${input.date}.`);
    }
    const [type] = await this.db.query('SELECT * FROM intercompany_types WHERE code = ?', [input.typeCode]);
    if (!type) throw new UnprocessableEntityException('Unknown transaction type.');
    if (Number(input.amount) <= 0) throw new UnprocessableEntityException('Enter an amount.');
    const fromRate = await this.maintainedRate(actor.tenantId, input.currency, from.functional_currency, input.date);
    const toRate = await this.maintainedRate(actor.tenantId, input.currency, to.functional_currency, input.date);
    const fromSide = await this.side(actor, type.from_debit_role, type.from_credit_role, input.fromAccountId, type.from_account_hint);
    const toSide = await this.side(actor, type.to_debit_role, type.to_credit_role, input.toAccountId, type.to_account_hint);

    const body = (entityId: string, accounts: { debit: string; credit: string }, exchangeRate: string, other: string) => JournalBody.parse({
      entityId, journalDate: input.date, reference: input.reference, narration: `${input.narration} (${other})`.slice(0, 500),
      lines: [
        { accountId: accounts.debit, currency: input.currency, debit: input.amount, exchangeRate },
        { accountId: accounts.credit, currency: input.currency, credit: input.amount, exchangeRate },
      ],
    });
    const fromJournal = await this.journals.create(actor, body(from.id, fromSide, fromRate, to.name), SOURCE_IC);
    let toJournal: any;
    try {
      toJournal = await this.journals.create(actor, body(to.id, toSide, toRate, from.name), SOURCE_IC);
    } catch (error) {
      await this.db.tx((tx) => this.journals.discard(tx, actor, fromJournal.id));
      throw error;
    }
    const holding = members.find((m) => !m.holder_entity_id)!;
    const id = crypto.randomUUID();
    const number = await this.db.tx(async (tx) => {
      const issued = await nextSequence(tx, holding.entity_id, 'INTERCOMPANY', 'IC');
      await tx.run(
        `INSERT INTO intercompany_transactions (id, tenant_id, group_id, number, type_code, from_entity_id, to_entity_id, transaction_date, currency, amount,
           from_rate, to_rate, reference, narration, from_journal_id, to_journal_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.groupId, issued, input.typeCode, from.id, to.id, input.date, input.currency, input.amount, fromRate, toRate,
          input.reference ?? null, input.narration, fromJournal.id, toJournal.id, actor.id, timestamp()],
      );
      await audit(tx, actor, 'intercompany.raised', 'intercompany_transaction', id, { number: issued, amount: input.amount, currency: input.currency });
      return issued;
    });
    await this.journals.submit(actor, fromJournal.id);
    await this.journals.submit(actor, toJournal.id);
    return { id, number, from_journal_id: fromJournal.id, to_journal_id: toJournal.id, from_rate: fromRate, to_rate: toRate };
  }

  private async revaluationScope(actor: Actor, input: z.infer<typeof RevaluationBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND entity_id = ?', [input.periodId, input.entityId]);
    if (!period) throw new NotFoundException('Period not found.');
    const asOf = period.end_date;
    const role = (code: string) => controlAccount(this.db, actor.tenantId, code);
    const [ar, ap, assetContra, liabilityContra] = await Promise.all([role('AR_CONTROL'), role('AP_CONTROL'), role('FX_REVALUATION_ASSET'), role('FX_REVALUATION_LIABILITY')]);
    const icRoles = ['IC_RECEIVABLE', 'IC_PAYABLE', 'IC_LOAN_RECEIVABLE', 'IC_LOAN_PAYABLE'];
    const prior = `SELECT x.account_id, x.currency, x.counterparty_entity_id AS counterparty, 0 AS f, x.adjustment AS c
       FROM fx_revaluation_lines x JOIN fx_revaluation_runs r ON r.id = x.run_id WHERE r.entity_id = ? AND r.status = 'POSTED' AND r.as_of <= ?`;
    // Ledger lines, then intercompany lines by counterparty, then AR and AP from open documents, which is the only place their
    // foreign balance exists because settlements clear at functional currency. Other subledger accounts stay with their subledger.
    const documents = (control: string, ledger: string, sign: number) => ({
      sql: `SELECT ? AS account_id, d.currency, NULL AS counterparty,
              ${sign} * t.direction * (d.total - COALESCE(a.amount, 0)) AS f, ${sign} * t.direction * (d.base_total - COALESCE(a.base_amount, 0)) AS c
            FROM documents d JOIN document_types t ON t.code = d.type_code
            LEFT JOIN (SELECT pa.document_id, SUM(pa.amount) AS amount, SUM(pa.base_amount) AS base_amount FROM payment_allocations pa
              JOIN payments p ON p.id = pa.payment_id WHERE p.status = 'POSTED' AND p.payment_date <= ? GROUP BY pa.document_id) a ON a.document_id = d.id
            WHERE d.entity_id = ? AND t.ledger_code = ? AND d.status = 'POSTED' AND d.document_date <= ? AND d.currency <> ?`,
      args: [control, asOf, input.entityId, ledger, asOf, entity.functional_currency],
    });
    const receivables = documents(ar, 'AR', 1);
    const payables = documents(ap, 'AP', -1);
    const items = await this.db.query(
      `SELECT account_id, currency, counterparty, SUM(f) AS foreign_balance, SUM(c) AS carrying FROM (
         SELECT l.account_id, l.txn_currency AS currency, NULL AS counterparty, l.txn_debit - l.txn_credit AS f, l.base_debit - l.base_credit AS c
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
         WHERE j.entity_id = ? AND j.status IN ${POSTED} AND j.journal_date <= ? AND l.txn_currency <> ?
           AND (a.subtype IN (SELECT code FROM fx_monetary_classes WHERE class_type = 'SUBTYPE')
             OR a.id IN (SELECT c.account_id FROM control_accounts c JOIN fx_monetary_classes m ON m.class_type = 'ROLE' AND m.code = c.role_code WHERE c.tenant_id = ?))
           AND a.id NOT IN (SELECT c.account_id FROM control_accounts c JOIN control_account_roles r ON r.code = c.role_code WHERE c.tenant_id = ? AND r.subledger_only = 1)
         UNION ALL
         SELECT l.account_id, l.txn_currency, IF(t.from_entity_id = j.entity_id, t.to_entity_id, t.from_entity_id), l.txn_debit - l.txn_credit, l.base_debit - l.base_credit
         FROM intercompany_transactions t
         JOIN journals j ON j.id IN (t.from_journal_id, t.to_journal_id) OR j.reversal_of_id IN (t.from_journal_id, t.to_journal_id)
         JOIN journal_lines l ON l.journal_id = j.id
         JOIN control_accounts c ON c.account_id = l.account_id AND c.tenant_id = t.tenant_id AND c.role_code IN (${inClause(icRoles)})
         WHERE j.entity_id = ? AND j.status IN ${POSTED} AND j.journal_date <= ? AND l.txn_currency <> ?
         UNION ALL ${receivables.sql}
         UNION ALL ${payables.sql}
         UNION ALL ${prior}
       ) x GROUP BY account_id, currency, counterparty`,
      [input.entityId, asOf, entity.functional_currency, actor.tenantId, actor.tenantId,
        ...icRoles, input.entityId, asOf, entity.functional_currency,
        ...receivables.args, ...payables.args, input.entityId, asOf],
    );
    const open = items.filter((i) => Number(i.foreign_balance) !== 0 || Number(i.carrying) !== 0).map((i) => ({
      account_id: i.account_id, currency: i.currency, counterparty_entity_id: i.counterparty, foreign_balance: i.foreign_balance, carrying: i.carrying,
      posted_account_id: i.account_id === ar ? assetContra : i.account_id === ap ? liabilityContra : i.account_id,
    }));
    const currencies = [...new Set(open.map((i) => i.currency))];
    const rates = currencies.length ? await this.ratesFor(actor.tenantId, currencies, entity.functional_currency) : [];
    const computed = await this.calc.call('/v1/consolidation/revaluation', {
      functional_currency: entity.functional_currency, functional_minor_units: entity.minor_units, as_of: asOf, items: open, rates,
    });
    return { entity, period, computed };
  }

  async previewRevaluation(actor: Actor, input: z.infer<typeof RevaluationBody>) {
    const { entity, period, computed } = await this.revaluationScope(actor, input);
    const ids = [...new Set(computed.lines.map((l: any) => l.account_id))];
    const names = ids.length ? await this.db.query(`SELECT id, code, name FROM accounts WHERE id IN (${inClause(ids)})`, ids) : [];
    return {
      ...computed, as_of: period.end_date, functional_currency: entity.functional_currency, minor_units: entity.minor_units,
      lines: computed.lines.map((l: any) => {
        const account = names.find((a) => a.id === l.account_id);
        return { ...l, code: account?.code, name: account?.name };
      }),
    };
  }

  async revaluations(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT r.id, r.status, r.as_of, r.net_gain, r.journal_id, r.created_at, p.name AS period FROM fx_revaluation_runs r
       JOIN accounting_periods p ON p.id = r.period_id WHERE r.entity_id = ? ORDER BY r.as_of DESC, r.created_at DESC`,
      [entityId],
    );
  }

  async createRevaluation(actor: Actor, input: z.infer<typeof RevaluationBody>) {
    const { entity, period, computed } = await this.revaluationScope(actor, input);
    if (!computed.valid) throw new UnprocessableEntityException({ message: computed.missing[0].message, missing: computed.missing });
    const [active] = await this.db.query(`SELECT id, status FROM fx_revaluation_runs WHERE entity_id = ? AND period_id = ? AND status IN ('SUBMITTED','POSTED')`, [input.entityId, input.periodId]);
    if (active) throw new ConflictException(`This period already has a ${active.status === 'POSTED' ? 'posted' : 'pending'} revaluation.`);
    const [awaiting] = await this.db.query(`SELECT id FROM fx_revaluation_runs WHERE entity_id = ? AND status = 'SUBMITTED'`, [input.entityId]);
    if (awaiting) throw new ConflictException('A revaluation is awaiting approval.');
    const [later] = await this.db.query(`SELECT id FROM fx_revaluation_runs WHERE entity_id = ? AND status = 'POSTED' AND as_of > ?`, [input.entityId, period.end_date]);
    if (later) throw new ConflictException('A later period has already been revalued.');
    if (!computed.entries.length) throw new UnprocessableEntityException('Nothing to revalue: every open balance is already at the closing rate.');
    const gainLoss = await controlAccount(this.db, actor.tenantId, 'FX_GAIN_LOSS');
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: input.entityId, journalDate: period.end_date, narration: `Currency revaluation at ${period.end_date}`,
      lines: computed.entries.map((e: any) => ({ accountId: e.account_id ?? gainLoss, currency: entity.functional_currency, debit: e.debit, credit: e.credit })),
    }), SOURCE_FX);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO fx_revaluation_runs (id, tenant_id, entity_id, period_id, as_of, net_gain, journal_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.periodId, period.end_date, computed.net_gain, journal.id, actor.id, timestamp()],
      );
      const changed = computed.lines.filter((l: any) => Number(l.adjustment) !== 0);
      for (const [index, l] of changed.entries()) {
        await tx.run(
          `INSERT INTO fx_revaluation_lines (run_id, line_no, account_id, posted_account_id, currency, counterparty_entity_id, foreign_balance, carrying, rate, revalued, adjustment)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, index + 1, l.account_id, l.posted_account_id, l.currency, l.counterparty_entity_id, l.foreign_balance, l.carrying, l.rate, l.revalued, l.adjustment],
        );
      }
      await audit(tx, actor, 'revaluation.submitted', 'fx_revaluation_run', id, { asOf: period.end_date, netGain: computed.net_gain });
    });
    await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal.id, net_gain: computed.net_gain };
  }

  async adjustments(actor: Actor, groupId: string) {
    await this.loadGroup(actor, groupId);
    const rows = await this.db.query(
      `SELECT c.*, u.name AS prepared_by FROM consolidation_adjustments c JOIN users u ON u.id = c.created_by WHERE c.group_id = ? ORDER BY c.adjustment_date DESC, c.number DESC`,
      [groupId],
    );
    const lines = rows.length ? await this.db.query(
      `SELECT l.*, a.code, a.name, e.name AS entity_name FROM consolidation_adjustment_lines l JOIN accounts a ON a.id = l.account_id
       LEFT JOIN legal_entities e ON e.id = l.entity_id WHERE l.adjustment_id IN (${inClause(rows)}) ORDER BY l.line_no`,
      rows.map((r) => r.id),
    ) : [];
    return rows.map((r) => ({ ...r, lines: lines.filter((l) => l.adjustment_id === r.id) }));
  }

  async createAdjustment(actor: Actor, input: z.infer<typeof AdjustmentBody>) {
    const { members } = await this.loadGroup(actor, input.groupId);
    const check = await this.calc.call('/v1/consolidation/adjustment', { lines: input.lines.map((l) => ({ debit: l.debit, credit: l.credit })) });
    if (!check.valid) throw new UnprocessableEntityException('An adjustment needs balanced lines, each either a debit or a credit.');
    const accounts = [...new Set(input.lines.map((l) => l.accountId))];
    const found = await this.db.query(`SELECT id FROM accounts WHERE tenant_id = ? AND id IN (${inClause(accounts)})`, [actor.tenantId, ...accounts]);
    if (found.length !== accounts.length) throw new UnprocessableEntityException('One or more accounts are not available.');
    if (input.lines.some((l) => l.entityId && !members.some((m) => m.entity_id === l.entityId))) {
      throw new UnprocessableEntityException('An adjustment line can only name an entity in this group.');
    }
    const holding = members.find((m) => !m.holder_entity_id);
    if (!holding) throw new UnprocessableEntityException('Add the holding company first.');
    const id = crypto.randomUUID();
    const number = await this.db.tx(async (tx) => {
      const issued = await nextSequence(tx, holding.entity_id, 'CONSOLIDATION', 'CA');
      await tx.run(
        `INSERT INTO consolidation_adjustments (id, tenant_id, group_id, number, adjustment_date, narration, total, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.groupId, issued, input.date, input.narration, check.total, actor.id, timestamp()],
      );
      for (const [index, l] of input.lines.entries()) {
        await tx.run(
          `INSERT INTO consolidation_adjustment_lines (adjustment_id, line_no, account_id, entity_id, description, debit, credit) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, index + 1, l.accountId, l.entityId ?? null, l.description ?? null, l.debit, l.credit],
        );
      }
      await audit(tx, actor, 'consolidation.adjustment_created', 'consolidation_adjustment', id, { number: issued, total: check.total });
      return issued;
    });
    return { id, number, total: check.total };
  }

  private async loadAdjustment(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT * FROM consolidation_adjustments WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Adjustment not found.');
    await this.loadGroup(actor, row.group_id);
    return row;
  }

  private async decide(actor: Actor, id: string, from: string, to: string, action: string, reason: string | null) {
    await this.db.tx(async (tx) => {
      const changed = await tx.run(
        `UPDATE consolidation_adjustments SET status = ?, reason = ?, approved_by = IF(? = 'APPROVED', ?, approved_by) WHERE id = ? AND status = ?`,
        [to, reason, to, actor.id, id, from],
      );
      if (!changed) throw new ConflictException('The adjustment changed. Reload and try again.');
      await audit(tx, actor, action, 'consolidation_adjustment', id, reason ? { reason } : undefined);
    });
    return { id, status: to };
  }

  async approveAdjustment(actor: Actor, id: string) {
    const row = await this.loadAdjustment(actor, id);
    if (row.status !== 'PENDING_APPROVAL') throw new ConflictException(`This adjustment is ${row.status}.`);
    if (row.created_by === actor.id) throw new ForbiddenException('Maker-checker: the preparer cannot approve their own adjustment.');
    return this.decide(actor, id, 'PENDING_APPROVAL', 'APPROVED', 'consolidation.adjustment_approved', null);
  }

  async rejectAdjustment(actor: Actor, id: string, reason: string) {
    const row = await this.loadAdjustment(actor, id);
    if (row.status !== 'PENDING_APPROVAL') throw new ConflictException(`This adjustment is ${row.status}.`);
    return this.decide(actor, id, 'PENDING_APPROVAL', 'REJECTED', 'consolidation.adjustment_rejected', reason);
  }

  async voidAdjustment(actor: Actor, id: string, reason: string) {
    const row = await this.loadAdjustment(actor, id);
    if (row.status !== 'APPROVED') throw new ConflictException('Only an approved adjustment can be voided.');
    return this.decide(actor, id, 'APPROVED', 'VOID', 'consolidation.adjustment_voided', reason);
  }

  private async buckets(tenantId: string, entityId: string, acquired: string | null, asOf: string) {
    return this.db.query(
      `SELECT l.account_id,
         CASE WHEN ? IS NOT NULL AND j.journal_date <= ? THEN ? WHEN s.account_type = 'EQUITY' THEN j.journal_date ELSE LAST_DAY(j.journal_date) END AS bucket,
         CASE WHEN ? IS NOT NULL AND j.journal_date <= ? THEN 1 ELSE 0 END AS pre_acquisition,
         SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id JOIN account_subtypes s ON s.code = a.subtype
       WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ${POSTED} AND j.journal_date <= ?
       GROUP BY l.account_id, bucket, pre_acquisition`,
      [acquired, acquired, acquired, acquired, acquired, tenantId, entityId, asOf],
    );
  }

  private async intercompany(actor: Actor, groupId: string, memberIds: string[], asOf: string, accounts: any[]) {
    const role = async (code: string) => controlAccount(this.db, actor.tenantId, code);
    const [rec, pay, loanRec, loanPay] = await Promise.all([role('IC_RECEIVABLE'), role('IC_PAYABLE'), role('IC_LOAN_RECEIVABLE'), role('IC_LOAN_PAYABLE')]);
    const sideOf = (id: string) => ([rec, loanRec].includes(id) ? 'RECEIVABLE' : [pay, loanPay].includes(id) ? 'PAYABLE' : null);
    const kindOf = (id: string) => ([loanRec, loanPay].includes(id) ? 'LOAN' : 'TRADE');
    const lines = await this.db.query(
      `SELECT t.from_entity_id, t.to_entity_id, t.currency, y.balance_kind, l.account_id, j.journal_date, j.entity_id,
         l.txn_debit, l.txn_credit, l.base_debit, l.base_credit
       FROM intercompany_transactions t JOIN intercompany_types y ON y.code = t.type_code
       JOIN journals j ON j.id IN (t.from_journal_id, t.to_journal_id) OR j.reversal_of_id IN (t.from_journal_id, t.to_journal_id)
       JOIN journal_lines l ON l.journal_id = j.id
       WHERE t.group_id = ? AND j.status IN ${POSTED} AND j.journal_date <= ?`,
      [groupId, asOf],
    );
    const accountOf = new Map(accounts.map((a) => [a.account_id, a]));
    const icLines: any[] = [];
    const icFlows: any[] = [];
    for (const l of lines) {
      const side = sideOf(l.account_id);
      if (side) {
        icLines.push({
          from_entity_id: l.from_entity_id, to_entity_id: l.to_entity_id, kind: l.balance_kind, currency: l.currency, side, account_id: l.account_id,
          date: l.journal_date, txn_debit: l.txn_debit, txn_credit: l.txn_credit, debit: l.base_debit, credit: l.base_credit,
        });
      } else {
        const account = accountOf.get(l.account_id);
        if (account?.statement === 'PL' || account?.type === 'EQUITY') {
          icFlows.push({
            from_entity_id: l.from_entity_id, to_entity_id: l.to_entity_id, entity_id: l.entity_id, account_id: l.account_id,
            date: l.journal_date, debit: l.base_debit, credit: l.base_credit,
          });
        }
      }
    }
    const adjustments = await this.db.query(
      `SELECT r.entity_id, r.as_of, x.account_id, x.currency, x.counterparty_entity_id, x.adjustment FROM fx_revaluation_lines x
       JOIN fx_revaluation_runs r ON r.id = x.run_id
       WHERE r.status = 'POSTED' AND r.as_of <= ? AND x.counterparty_entity_id IS NOT NULL AND r.entity_id IN (${inClause(memberIds)})`,
      [asOf, ...memberIds],
    );
    for (const a of adjustments) {
      const side = sideOf(a.account_id);
      if (!side) continue;
      const negative = String(a.adjustment).startsWith('-');
      const size = negative ? String(a.adjustment).slice(1) : String(a.adjustment);
      icLines.push({
        from_entity_id: side === 'RECEIVABLE' ? a.entity_id : a.counterparty_entity_id,
        to_entity_id: side === 'RECEIVABLE' ? a.counterparty_entity_id : a.entity_id,
        kind: kindOf(a.account_id), currency: a.currency, side, account_id: a.account_id, date: a.as_of,
        debit: negative ? '0' : size, credit: negative ? size : '0',
      });
    }
    return { icLines, icFlows };
  }

  async report(actor: Actor, q: z.infer<typeof ReportQuery>) {
    const { group, members } = await this.loadGroup(actor, q.groupId);
    const holding = members.find((m) => !m.holder_entity_id);
    if (!holding) throw new UnprocessableEntityException('Add the holding company to this group first.');
    const [y, m] = q.asOf.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (q.asOf !== lastDay) throw new UnprocessableEntityException('Consolidate at a month end.');
    const entity = await loadEntity(this.db, actor, holding.entity_id);
    const startMonth = Number(entity.fiscal_year_start_month);
    const from = q.from ?? `${m >= startMonth ? y : y - 1}-${String(startMonth).padStart(2, '0')}-01`;
    if (!from.endsWith('-01') || from > q.asOf) throw new UnprocessableEntityException('The range must start on the first of a month, on or before the end date.');

    const accounts = await this.db.query(
      `SELECT a.id AS account_id, a.code, a.name, s.account_type AS type, s.statement, s.section, s.normal_side, s.is_debt, a.cash_flow_tag
       FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ?`,
      [actor.tenantId],
    );
    const role = (code: string) => controlAccount(this.db, actor.tenantId, code);
    const ids = [...new Set(members.map((x) => x.entity_id as string))];
    const memberRows = [];
    for (const id of ids) {
      const stakes = members.filter((x) => x.entity_id === id);
      const acquired = stakes[0].holder_entity_id ? stakes[0].effective_from : null;
      const buckets = await this.buckets(actor.tenantId, id, acquired, q.asOf);
      memberRows.push({
        entity_id: id, name: stakes[0].entity_name, functional_currency: stakes[0].functional_currency,
        stakes: stakes.map((s) => ({
          holder_entity_id: s.holder_entity_id, percent: s.ownership_percent, cost: s.investment_cost, effective_from: s.effective_from, effective_to: s.effective_to,
        })),
        buckets: buckets.map((b) => ({ account_id: b.account_id, date: b.bucket, pre_acquisition: Boolean(Number(b.pre_acquisition)), debit: b.debit, credit: b.credit })),
      });
    }
    const currencies = [...new Set(members.map((x) => x.functional_currency as string))];
    const { icLines, icFlows } = await this.intercompany(actor, q.groupId, ids, q.asOf, accounts);
    const adjustments = await this.db.query(
      `SELECT c.number, c.narration, c.adjustment_date AS date, l.account_id, l.entity_id, l.debit, l.credit
       FROM consolidation_adjustment_lines l JOIN consolidation_adjustments c ON c.id = l.adjustment_id
       WHERE c.group_id = ? AND c.status = 'APPROVED' AND c.adjustment_date <= ? ORDER BY c.adjustment_date, c.number, l.line_no`,
      [q.groupId, q.asOf],
    );
    const lines = await this.db.query(
      `SELECT statement, kind, line_key, label, emphasis FROM statement_lines WHERE statement IN ('PL','BS','CONS','SOCE') ORDER BY statement, sort_order`,
    );
    const layout = (statement: string) => lines.filter((l) => l.statement === statement)
      .map((l) => ({ kind: l.kind, line_key: l.line_key, label: l.label, emphasis: Boolean(l.emphasis) }));
    const labels = Object.fromEntries(lines.filter((l) => l.statement === 'CONS').map((l) => [l.line_key, l.label]));
    const result = await this.calc.call('/v1/consolidation/consolidate', {
      presentation_currency: group.presentation_currency, presentation_minor_units: group.minor_units,
      as_of: q.asOf, from_date: from, opening_as_of: dayBefore(from),
      roles: {
        translation_reserve: await role('CONS_TRANSLATION_RESERVE'), nci: await role('CONS_NCI'), goodwill: await role('CONS_GOODWILL'),
        investment: await role('INVESTMENT_IN_SUBSIDIARY'), ic_difference: await role('CONS_IC_DIFFERENCE'), fx_gain_loss: await role('FX_GAIN_LOSS'),
      },
      accounts: accounts.map((a) => ({ ...a, is_debt: Boolean(a.is_debt) })),
      members: memberRows,
      rates: await this.ratesFor(actor.tenantId, currencies.length ? currencies : [group.presentation_currency], group.presentation_currency),
      ic_lines: icLines, ic_flows: icFlows, adjustments,
      pl_layout: layout('PL'), bs_layout: layout('BS'), labels,
    });
    if (!result.valid) throw new UnprocessableEntityException({ message: result.missing[0].message, missing: result.missing });
    const pending = await this.db.query(
      `SELECT t.number, t.status, t.from_entity_id, t.to_entity_id FROM intercompany_transactions t
       WHERE t.group_id = ? AND t.transaction_date <= ? AND t.status IN ('PENDING','PART_POSTED','ONE_SIDED','PART_REVERSED')`,
      [q.groupId, q.asOf],
    );
    return {
      ...result, group: { id: group.id, code: group.code, name: group.name }, labels,
      changes_labels: Object.fromEntries(layout('SOCE').map((l) => [l.line_key, l.label])), pending,
    };
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    await tx.run(`UPDATE fx_revaluation_runs SET status = 'POSTED' WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    const [txn] = await tx.query('SELECT * FROM intercompany_transactions WHERE from_journal_id = ? OR to_journal_id = ?', [journal.id, journal.id]);
    if (!txn) return;
    if (['REJECTED', 'ONE_SIDED'].includes(txn.status)) {
      throw new ConflictException('The other side of this intercompany transaction was rejected. Reject this journal too.');
    }
    const isFrom = txn.from_journal_id === journal.id;
    const bothPosted = isFrom ? txn.to_posted : txn.from_posted;
    await tx.run(
      `UPDATE intercompany_transactions SET ${isFrom ? 'from_posted' : 'to_posted'} = 1, status = ? WHERE id = ?`,
      [bothPosted ? 'POSTED' : 'PART_POSTED', txn.id],
    );
    await audit(tx, actor, 'intercompany.side_posted', 'intercompany_transaction', txn.id, { journal: journal.id });
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const [run] = await tx.query(`SELECT id FROM fx_revaluation_runs WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    if (run) {
      await tx.run('DELETE FROM fx_revaluation_lines WHERE run_id = ?', [run.id]);
      await tx.run('DELETE FROM fx_revaluation_runs WHERE id = ?', [run.id]);
      await this.journals.discard(tx, actor, journal.id);
    }
    const [txn] = await tx.query('SELECT * FROM intercompany_transactions WHERE from_journal_id = ? OR to_journal_id = ?', [journal.id, journal.id]);
    if (!txn) return;
    const isFrom = txn.from_journal_id === journal.id;
    const otherId = isFrom ? txn.to_journal_id : txn.from_journal_id;
    const otherPosted = isFrom ? txn.to_posted : txn.from_posted;
    await tx.run(
      `UPDATE intercompany_transactions SET ${isFrom ? 'from_journal_id' : 'to_journal_id'} = NULL, status = ? WHERE id = ?`,
      [otherPosted ? 'ONE_SIDED' : 'REJECTED', txn.id],
    );
    await audit(tx, actor, 'intercompany.side_rejected', 'intercompany_transaction', txn.id, { journal: journal.id });
    await this.journals.discard(tx, actor, journal.id);
    if (otherPosted || !otherId) return;
    // Neither side can stand alone, so the unposted partner falls with it instead of waiting in a queue it can never leave.
    const changed = await tx.run(
      `UPDATE journals SET status = 'REJECTED', rejected_by = ?, rejection_reason = ?, updated_at = ? WHERE id = ? AND status IN ('DRAFT','PENDING_APPROVAL','APPROVED')`,
      [actor.id, 'The other side of this intercompany transaction was rejected.', timestamp(), otherId],
    );
    if (changed) {
      await tx.run(`UPDATE intercompany_transactions SET ${isFrom ? 'to_journal_id' : 'from_journal_id'} = NULL WHERE id = ?`, [txn.id]);
      await audit(tx, actor, 'journal.rejected', 'journal', otherId, { reason: 'Partner journal rejected' });
      await this.journals.discard(tx, actor, otherId);
    }
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [run] = await this.db.query(`SELECT entity_id, as_of FROM fx_revaluation_runs WHERE journal_id = ?`, [journal.id]);
    if (!run) return;
    const [later] = await this.db.query(
      `SELECT COUNT(*) AS total FROM fx_revaluation_runs WHERE entity_id = ? AND status IN ('SUBMITTED','POSTED') AND as_of > ?`, [run.entity_id, run.as_of],
    );
    if (Number(later.total) > 0) throw new ConflictException('Reverse the later revaluations first.');
  }

  async onReversed(tx: Queryable, actor: Actor, journal: any) {
    await tx.run(`UPDATE fx_revaluation_runs SET status = 'VOID' WHERE journal_id = ? AND status = 'POSTED'`, [journal.id]);
    const [txn] = await tx.query('SELECT * FROM intercompany_transactions WHERE from_journal_id = ? OR to_journal_id = ?', [journal.id, journal.id]);
    if (!txn) return;
    const isFrom = txn.from_journal_id === journal.id;
    const otherPosted = isFrom ? txn.to_posted : txn.from_posted;
    await tx.run(
      `UPDATE intercompany_transactions SET ${isFrom ? 'from_posted' : 'to_posted'} = 0, status = ? WHERE id = ?`,
      [otherPosted ? 'PART_REVERSED' : 'REVERSED', txn.id],
    );
    await audit(tx, actor, 'intercompany.side_reversed', 'intercompany_transaction', txn.id, { journal: journal.id });
  }
}

@Controller('consolidation')
export class ConsolidationController {
  constructor(@Inject(ConsolidationService) private service: ConsolidationService) {}

  @Get('groups')
  @RequirePermission('ledger.read')
  groups(@CurrentActor() actor: Actor) {
    return this.service.groups(actor);
  }

  @Post('groups')
  @RequirePermission('consolidation.manage')
  createGroup(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.createGroup(actor, parse(GroupBody, body));
  }

  @Post('groups/:id/members')
  @RequirePermission('consolidation.manage')
  addMember(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.service.addMember(actor, id, parse(MemberBody, body));
  }

  @Post('members/:id/end')
  @HttpCode(200)
  @RequirePermission('consolidation.manage')
  endMember(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.service.endMember(actor, id, parse(EndBody, body).effectiveTo);
  }

  @Get('types')
  @RequirePermission('ledger.read')
  types() {
    return this.service.types();
  }

  @Get('transactions')
  @RequirePermission('ledger.read')
  transactions(@CurrentActor() actor: Actor, @Query('groupId') groupId: string) {
    return this.service.transactions(actor, groupId);
  }

  @Post('transactions')
  @RequirePermission('consolidation.manage')
  createTransaction(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.createTransaction(actor, parse(TransactionBody, body));
  }

  @Get('report')
  @RequirePermission('reports.read')
  report(@CurrentActor() actor: Actor, @Query() query: unknown) {
    return this.service.report(actor, parse(ReportQuery, query));
  }

  @Get('revaluations')
  @RequirePermission('ledger.read')
  revaluations(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.service.revaluations(actor, entityId);
  }

  @Post('revaluations/preview')
  @HttpCode(200)
  @RequirePermission('consolidation.manage')
  previewRevaluation(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.previewRevaluation(actor, parse(RevaluationBody, body));
  }

  @Post('revaluations')
  @RequirePermission('consolidation.manage')
  createRevaluation(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.createRevaluation(actor, parse(RevaluationBody, body));
  }

  @Get('adjustments')
  @RequirePermission('reports.read')
  adjustments(@CurrentActor() actor: Actor, @Query('groupId') groupId: string) {
    return this.service.adjustments(actor, groupId);
  }

  @Post('adjustments')
  @RequirePermission('consolidation.manage')
  createAdjustment(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.service.createAdjustment(actor, parse(AdjustmentBody, body));
  }

  @Post('adjustments/:id/approve')
  @HttpCode(200)
  @RequirePermission('consolidation.approve')
  approve(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.service.approveAdjustment(actor, id);
  }

  @Post('adjustments/:id/reject')
  @HttpCode(200)
  @RequirePermission('consolidation.approve')
  reject(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.service.rejectAdjustment(actor, id, parse(ReasonBody, body).reason);
  }

  @Post('adjustments/:id/void')
  @HttpCode(200)
  @RequirePermission('consolidation.approve')
  void(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.service.voidAdjustment(actor, id, parse(ReasonBody, body).reason);
  }
}

