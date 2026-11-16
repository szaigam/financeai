import { createHash } from 'node:crypto';
import {
  Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../db/db.js';
import { parse, providerNotConfigured } from '../http.js';
import { audit, canAccessEntity, loadEntity } from '../ledger/entities.js';
import { isoDate, JournalBody, type JournalHooks, JournalsService, rate } from '../ledger/journals.service.js';

const signedAmount = z.string().regex(/^-?\d{1,15}(\.\d{1,4})?$/, 'Use a signed amount with up to 4 decimals');
const BankBody = z.object({
  entityId: z.string().min(1),
  accountId: z.string().min(1),
  name: z.string().min(1).max(160),
  accountNumber: z.string().max(64).optional().nullable(),
  currency: z.string().length(3),
  openingBalance: signedAmount.default('0'),
});
const BankPatch = z.object({ name: z.string().min(1).max(160).optional(), accountNumber: z.string().max(64).optional().nullable(), isActive: z.boolean().optional() });
const ImportBody = z.object({
  lines: z.array(z.object({
    date: isoDate, description: z.string().min(1).max(255), reference: z.string().max(64).optional().nullable(), amount: signedAmount,
  })).min(1).max(5000),
});
const MatchBody = z.object({ journalLineId: z.string().min(1) });
const LineJournalBody = z.object({ accountId: z.string().min(1), narration: z.string().min(1).max(500), exchangeRate: rate.default('1') });

@Injectable()
export class BankingService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  async list(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT b.id, b.name, b.account_number, b.currency, b.opening_balance, b.is_active, b.account_id, a.code AS account_code, a.name AS account_name
       FROM bank_accounts b JOIN accounts a ON a.id = b.account_id JOIN legal_entities e ON e.id = b.entity_id
       WHERE b.tenant_id = ? AND b.entity_id = ? ORDER BY b.currency = e.functional_currency DESC, b.name`,
      [actor.tenantId, entityId],
    );
  }

  private async load(actor: Actor, id: string) {
    const [bank] = await this.db.query(
      `SELECT b.*, e.functional_currency FROM bank_accounts b JOIN legal_entities e ON e.id = b.entity_id WHERE b.id = ? AND b.tenant_id = ?`,
      [id, actor.tenantId],
    );
    if (!bank || !canAccessEntity(actor, bank.entity_id)) throw new NotFoundException('Bank account not found.');
    return bank;
  }

  async create(actor: Actor, input: z.infer<typeof BankBody>) {
    await loadEntity(this.db, actor, input.entityId);
    const [account] = await this.db.query('SELECT cash_flow_tag FROM accounts WHERE id = ? AND tenant_id = ? AND is_active = 1', [input.accountId, actor.tenantId]);
    if (!account) throw new UnprocessableEntityException('This account is not available.');
    if (account.cash_flow_tag !== 'CASH') throw new UnprocessableEntityException('Link a bank account to a cash account.');
    const [known] = await this.db.query('SELECT code FROM currencies WHERE code = ?', [input.currency]);
    if (!known) throw new UnprocessableEntityException('Unknown currency.');
    const [taken] = await this.db.query('SELECT id FROM bank_accounts WHERE entity_id = ? AND account_id = ?', [input.entityId, input.accountId]);
    if (taken) throw new ConflictException('That ledger account already has a bank account in this entity.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO bank_accounts (id, tenant_id, entity_id, account_id, name, account_number, currency, opening_balance, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.accountId, input.name, input.accountNumber ?? null, input.currency, input.openingBalance, timestamp()],
      );
      await audit(tx, actor, 'bank.created', 'bank_account', id, input);
    });
    return { id };
  }

  async update(actor: Actor, id: string, input: z.infer<typeof BankPatch>) {
    const bank = await this.load(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE bank_accounts SET name = ?, account_number = ?, is_active = ? WHERE id = ?', [
        input.name ?? bank.name, input.accountNumber === undefined ? bank.account_number : input.accountNumber, input.isActive ?? Boolean(bank.is_active), id,
      ]);
      await audit(tx, actor, 'bank.updated', 'bank_account', id, input);
    });
    return { ok: true };
  }

  /** Re-importing a file is safe: each line hashes on its content and its position among identical lines. */
  async importStatement(actor: Actor, id: string, input: z.infer<typeof ImportBody>) {
    await this.load(actor, id);
    const seen = new Map<string, number>();
    let imported = 0;
    await this.db.tx(async (tx) => {
      for (const line of input.lines) {
        const key = [line.date, Number(line.amount).toFixed(4), line.description.trim(), line.reference ?? ''].join('|');
        const occurrence = (seen.get(key) ?? 0) + 1;
        seen.set(key, occurrence);
        const hash = createHash('sha256').update(`${key}|${occurrence}`).digest('hex');
        imported += await tx.run(
          `INSERT IGNORE INTO bank_statement_lines (id, tenant_id, bank_account_id, line_date, description, reference, amount, import_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), actor.tenantId, id, line.date, line.description.trim(), line.reference ?? null, line.amount, hash, timestamp()],
        );
      }
      await audit(tx, actor, 'bank.statement_imported', 'bank_account', id, { imported, lines: input.lines.length });
    });
    return { imported, skipped: input.lines.length - imported };
  }

  /** In a foreign-currency bank account the comparison is in that currency; otherwise functional amounts apply. */
  private bookAmounts(bank: any) {
    return bank.currency === bank.functional_currency
      ? { debit: 'l.base_debit', credit: 'l.base_credit', filter: '', args: [] as string[] }
      : { debit: 'l.txn_debit', credit: 'l.txn_credit', filter: 'AND l.txn_currency = ?', args: [bank.currency as string] };
  }

  private async unmatchedBook(bank: any, asOf: string) {
    const cols = this.bookAmounts(bank);
    return this.db.query(
      `SELECT l.id, j.journal_date, j.number, j.narration, ${cols.debit} AS txn_debit, ${cols.credit} AS txn_credit
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id
       LEFT JOIN bank_statement_lines s ON s.matched_line_id = l.id
       WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ? AND s.id IS NULL ${cols.filter}
       ORDER BY j.journal_date, j.number`,
      [bank.entity_id, bank.account_id, asOf, ...cols.args],
    );
  }

  async reconciliation(actor: Actor, id: string, asOf: string) {
    const bank = await this.load(actor, id);
    const cols = this.bookAmounts(bank);
    const [lines, book, unmatchedBook, totals] = await Promise.all([
      this.db.query(
        `SELECT s.id, s.line_date, s.description, s.reference, s.amount, s.matched_line_id, s.journal_id, j.status AS journal_status
         FROM bank_statement_lines s LEFT JOIN journals j ON j.id = s.journal_id
         WHERE s.bank_account_id = ? AND s.line_date <= ? ORDER BY (s.matched_line_id IS NULL) DESC, s.line_date DESC LIMIT 500`,
        [id, asOf],
      ),
      this.db.query(
        `SELECT COALESCE(SUM(${cols.debit}), 0) AS debit, COALESCE(SUM(${cols.credit}), 0) AS credit
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ? ${cols.filter}`,
        [bank.entity_id, bank.account_id, asOf, ...cols.args],
      ),
      this.unmatchedBook(bank, asOf),
      this.db.query(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM bank_statement_lines WHERE bank_account_id = ? AND line_date <= ?`, [id, asOf],
      ),
    ]);
    const unmatchedStatement = await this.db.query(
      'SELECT amount FROM bank_statement_lines WHERE bank_account_id = ? AND line_date <= ? AND matched_line_id IS NULL', [id, asOf],
    );
    const summary = await this.calc.call('/v1/bank/summary', {
      opening_balance: bank.opening_balance, statement_total: totals[0].total,
      book_debit: book[0].debit, book_credit: book[0].credit,
      unmatched_statement: unmatchedStatement.map((s) => s.amount), unmatched_book: unmatchedBook,
    });
    const signed = new Map<string, string>(summary.unmatched_book.map((b: any) => [b.id, b.amount]));
    return {
      bank: { id: bank.id, name: bank.name, currency: bank.currency }, summary,
      statement_lines: lines,
      book_lines: unmatchedBook.map((b) => ({ id: b.id, journal_date: b.journal_date, number: b.number, narration: b.narration, amount: signed.get(b.id) })),
    };
  }

  async autoMatch(actor: Actor, id: string, asOf: string) {
    const bank = await this.load(actor, id);
    const lines = await this.db.query(
      'SELECT id, line_date, description, amount FROM bank_statement_lines WHERE bank_account_id = ? AND matched_line_id IS NULL AND line_date <= ?', [id, asOf],
    );
    const { pairs } = await this.calc.call('/v1/bank/match', {
      statement_lines: lines, book_lines: await this.unmatchedBook(bank, asOf), tolerance_days: await getSetting(this.db, 'bank_match_days'),
    });
    await this.db.tx(async (tx) => {
      for (const pair of pairs) await this.setMatch(tx, actor, pair.statement_line_id, pair.journal_line_id);
      await audit(tx, actor, 'bank.auto_matched', 'bank_account', id, { matched: pairs.length });
    });
    return { matched: pairs.length };
  }

  private setMatch(tx: Queryable, actor: Actor, statementLineId: string, journalLineId: string) {
    return tx.run(
      'UPDATE bank_statement_lines SET matched_line_id = ?, matched_by = ?, matched_at = ? WHERE id = ? AND matched_line_id IS NULL',
      [journalLineId, actor.id, timestamp(), statementLineId],
    );
  }

  private async loadLine(actor: Actor, id: string) {
    const [line] = await this.db.query('SELECT * FROM bank_statement_lines WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!line) throw new NotFoundException('Statement line not found.');
    return { line, bank: await this.load(actor, line.bank_account_id) };
  }

  async match(actor: Actor, id: string, journalLineId: string) {
    const { line, bank } = await this.loadLine(actor, id);
    if (line.matched_line_id) throw new ConflictException('This line is already matched.');
    const book = (await this.unmatchedBook(bank, '9999-12-31')).find((b) => b.id === journalLineId);
    if (!book) throw new UnprocessableEntityException('That ledger entry is not available to match.');
    // CAST keeps this a decimal comparison; bare parameters would be compared as floating point.
    const [same] = await this.db.query(
      'SELECT CAST(? AS DECIMAL(19,4)) - CAST(? AS DECIMAL(19,4)) = CAST(? AS DECIMAL(19,4)) AS same_amount',
      [book.txn_debit, book.txn_credit, line.amount],
    );
    if (!Number(same.same_amount)) throw new UnprocessableEntityException('The amounts differ.');
    await this.db.tx(async (tx) => {
      await this.setMatch(tx, actor, id, journalLineId);
      await audit(tx, actor, 'bank.matched', 'bank_statement_line', id, { journalLineId });
    });
    return { ok: true };
  }

  async unmatch(actor: Actor, id: string) {
    await this.loadLine(actor, id);
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE bank_statement_lines SET matched_line_id = NULL, matched_by = NULL, matched_at = NULL WHERE id = ?', [id]);
      await audit(tx, actor, 'bank.unmatched', 'bank_statement_line', id);
    });
    return { ok: true };
  }

  /** Books an item the ledger does not have yet, such as a bank charge. It still needs approval. */
  async createJournal(actor: Actor, id: string, input: z.infer<typeof LineJournalBody>) {
    const { line, bank } = await this.loadLine(actor, id);
    if (line.matched_line_id || line.journal_id) throw new ConflictException('This line already has a ledger entry.');
    const value = line.amount.replace('-', '');
    const moneyIn = !line.amount.startsWith('-');
    const common = { currency: bank.currency, exchangeRate: bank.currency === bank.functional_currency ? '1' : input.exchangeRate };
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: bank.entity_id, journalDate: line.line_date, reference: line.reference, narration: input.narration,
      lines: [
        { ...common, accountId: bank.account_id, [moneyIn ? 'debit' : 'credit']: value },
        { ...common, accountId: input.accountId, [moneyIn ? 'credit' : 'debit']: value },
      ],
    }), 'BANK');
    await this.db.run('UPDATE bank_statement_lines SET journal_id = ? WHERE id = ?', [journal.id, id]);
    return this.journals.submit(actor, journal.id);
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    const [line] = await tx.query('SELECT s.id, b.account_id FROM bank_statement_lines s JOIN bank_accounts b ON b.id = s.bank_account_id WHERE s.journal_id = ?', [journal.id]);
    if (!line) return;
    const [bookLine] = await tx.query('SELECT id FROM journal_lines WHERE journal_id = ? AND account_id = ?', [journal.id, line.account_id]);
    await this.setMatch(tx, actor, line.id, bookLine.id);
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const changed = await tx.run('UPDATE bank_statement_lines SET journal_id = NULL WHERE journal_id = ?', [journal.id]);
    if (changed) await this.journals.discard(tx, actor, journal.id);
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [matched] = await this.db.query(
      `SELECT COUNT(*) AS total FROM bank_statement_lines s JOIN journal_lines l ON l.id = s.matched_line_id WHERE l.journal_id = ?`, [journal.id],
    );
    if (Number(matched.total) > 0) throw new ConflictException('Unmatch this entry from the bank statement before reversing it.');
  }

  /**
   * Bank feeds (Plaid, Salt Edge, Tink, Yodlee) need a licensed provider and its keys; none is configured. Nothing is
   * imported or marked linked until one is. Statements are loaded through importStatement (CSV/Excel upload).
   */
  async syncFeed(actor: Actor, bankAccountId: string): Promise<never> {
    await this.load(actor, bankAccountId);
    providerNotConfigured('The bank feed', 'Import the bank statement file for this account instead.');
  }

  async connectFeed(actor: Actor, bankAccountId: string): Promise<never> {
    await this.load(actor, bankAccountId);
    providerNotConfigured('The bank feed', 'Import the bank statement file for this account instead.');
  }
}

const AsOf = z.object({ asOf: isoDate });

@Controller()
export class BankingController {
  constructor(@Inject(BankingService) private banking: BankingService) {}

  @Get('bank-accounts')
  @RequirePermission('ledger.read')
  list(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.banking.list(actor, entityId);
  }

  @Post('bank-accounts')
  @RequirePermission('bank.manage')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.banking.create(actor, parse(BankBody, body));
  }

  @Patch('bank-accounts/:id')
  @RequirePermission('bank.manage')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.banking.update(actor, id, parse(BankPatch, body));
  }

  @Post('bank-accounts/:id/statement')
  @RequirePermission('bank.manage')
  importStatement(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.banking.importStatement(actor, id, parse(ImportBody, body));
  }

  @Get('bank-accounts/:id/reconciliation')
  @RequirePermission('ledger.read')
  reconciliation(@CurrentActor() actor: Actor, @Param('id') id: string, @Query() query: unknown) {
    return this.banking.reconciliation(actor, id, parse(AsOf, query).asOf);
  }

  @Post('bank-accounts/:id/auto-match')
  @HttpCode(200)
  @RequirePermission('bank.manage')
  autoMatch(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.banking.autoMatch(actor, id, parse(AsOf, body).asOf);
  }

  @Post('bank-lines/:id/match')
  @HttpCode(200)
  @RequirePermission('bank.manage')
  match(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.banking.match(actor, id, parse(MatchBody, body).journalLineId);
  }

  @Post('bank-lines/:id/unmatch')
  @HttpCode(200)
  @RequirePermission('bank.manage')
  unmatch(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.banking.unmatch(actor, id);
  }

  @Post('bank-lines/:id/journal')
  @HttpCode(200)
  @RequirePermission('bank.manage')
  createJournal(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.banking.createJournal(actor, id, parse(LineJournalBody, body));
  }

  @Post('bank-accounts/:id/feed/sync')
  @HttpCode(200)
  @RequirePermission('bank.manage')
  syncFeed(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.banking.syncFeed(actor, id);
  }

  @Post('bank-accounts/:id/feed/connect')
  @HttpCode(200)
  @RequirePermission('bank.manage')
  connectFeed(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.banking.connectFeed(actor, id);
  }
}
