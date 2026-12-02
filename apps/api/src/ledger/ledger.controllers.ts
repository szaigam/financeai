import { Delete,
  Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { generatePeriods } from '../admin/provision.js';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, timestamp } from '../db/db.js';
import { parse, removeRecord } from '../http.js';
import { audit, canAccessEntity, loadEntity } from './entities.js';
import { AdjustBalanceBody, isoDate, JournalBody, JournalsService, PreviewBody, RejectBody, ReverseBody } from './journals.service.js';

export const Paging = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const AccountBody = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  subtype: z.string().min(1),
  cashFlowTag: z.string().min(1),
});
const AccountPatch = z.object({
  name: z.string().min(1).max(160).optional(),
  subtype: z.string().min(1).optional(),
  cashFlowTag: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
});

@Controller('accounts')
export class AccountsController {
  constructor(@Inject(DB) private db: Db) {}

  @Get()
  @RequirePermission('ledger.read')
  list(@CurrentActor() actor: Actor) {
    return this.db.query(
      `SELECT a.id, a.code, a.name, a.subtype, a.cash_flow_tag, a.is_active,
         s.label AS subtype_label, s.account_type, t.label AS cash_flow_label,
         EXISTS (SELECT 1 FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE l.account_id = a.id AND j.status IN ('POSTED','REVERSED')) AS has_postings
       FROM accounts a
       JOIN account_subtypes s ON s.code = a.subtype
       JOIN cash_flow_tags t ON t.code = a.cash_flow_tag
       WHERE a.tenant_id = ? ORDER BY a.code`,
      [actor.tenantId],
    );
  }

  private async assertClassification(subtype: string, tag: string) {
    const [known] = await this.db.query(
      `SELECT 1 AS ok FROM account_subtypes s JOIN cash_flow_tags t ON t.code = ? WHERE s.code = ?`, [tag, subtype],
    );
    if (!known) throw new UnprocessableEntityException('Unknown statement line or cash flow treatment.');
  }

  @Post()
  @RequirePermission('accounts.manage')
  async create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const input = parse(AccountBody, body);
    await this.assertClassification(input.subtype, input.cashFlowTag);
    const [existing] = await this.db.query('SELECT id FROM accounts WHERE tenant_id = ? AND code = ?', [actor.tenantId, input.code]);
    if (existing) throw new ConflictException(`Account ${input.code} already exists.`);
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, input.code, input.name, input.subtype, input.cashFlowTag, timestamp()],
      );
      await audit(tx, actor, 'account.created', 'account', id, input);
    });
    return { id, ...input };
  }

  @Patch(':id')
  @RequirePermission('accounts.manage')
  async update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(AccountPatch, body);
    const [account] = await this.db.query('SELECT * FROM accounts WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!account) throw new NotFoundException('Account not found.');
    const subtype = input.subtype ?? account.subtype;
    const tag = input.cashFlowTag ?? account.cash_flow_tag;
    await this.assertClassification(subtype, tag);
    if (subtype !== account.subtype || tag !== account.cash_flow_tag) {
      // Reclassifying an account with history would silently restate every past report.
      const [used] = await this.db.query(
        `SELECT COUNT(*) AS total FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE l.account_id = ? AND j.status IN ('POSTED','REVERSED')`, [id],
      );
      if (Number(used.total) > 0) throw new ConflictException('An account with posted entries cannot be reclassified.');
    }
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE accounts SET name = ?, subtype = ?, cash_flow_tag = ?, is_active = ? WHERE id = ?',
        [input.name ?? account.name, subtype, tag, input.isActive ?? Boolean(account.is_active), id],
      );
      await audit(tx, actor, 'account.updated', 'account', id, input);
    });
    return { ok: true };
  }

  @Delete(':id')
  @RequirePermission('accounts.manage')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return removeRecord(this.db, actor, { table: 'accounts', id, label: 'Account', subject: 'account' });
  }
}

const GenerateBody = z.object({ entityId: z.string().min(1), fiscalYearStart: z.coerce.number().int().min(1900).max(2200) });
const ReopenBody = z.object({ reason: z.string().min(1).max(500) });

@Controller('periods')
export class PeriodsController {
  constructor(@Inject(DB) private db: Db) {}

  @Get()
  @RequirePermission('ledger.read')
  async list(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    await loadEntity(this.db, actor, entityId);
    // has_postings lets the workspace open on a period with figures rather than an empty month.
    const rows = await this.db.query(
      `SELECT p.id, p.name, p.start_date, p.end_date, p.status, p.closed_at,
         EXISTS (SELECT 1 FROM journals j WHERE j.period_id = p.id AND j.status IN ('POSTED','REVERSED')) AS has_postings
       FROM accounting_periods p WHERE p.tenant_id = ? AND p.entity_id = ? ORDER BY p.start_date DESC`,
      [actor.tenantId, entityId],
    );
    return rows.map((r) => ({ ...r, has_postings: Boolean(Number(r.has_postings)) }));
  }

  @Post('generate')
  @RequirePermission('period.manage')
  async generate(@CurrentActor() actor: Actor, @Body() body: unknown) {
    const input = parse(GenerateBody, body);
    const entity = await loadEntity(this.db, actor, input.entityId);
    const created = await this.db.tx(async (tx) => {
      const count = await generatePeriods(tx, actor.tenantId, input.entityId, input.fiscalYearStart, entity.fiscal_year_start_month);
      await audit(tx, actor, 'period.generated', 'entity', input.entityId, { count, fiscalYearStart: input.fiscalYearStart });
      return count;
    });
    return { created };
  }

  private async load(actor: Actor, id: string) {
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!period || !canAccessEntity(actor, period.entity_id)) throw new NotFoundException('Period not found.');
    return period;
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission('period.manage')
  async close(@CurrentActor() actor: Actor, @Param('id') id: string) {
    const period = await this.load(actor, id);
    if (period.status !== 'OPEN') throw new ConflictException('The period is already closed.');
    await this.db.tx(async (tx) => {
      // Locking the period first stops a journal posting in while the unposted check runs.
      await tx.query('SELECT id FROM accounting_periods WHERE id = ? FOR UPDATE', [id]);
      const [open] = await tx.query(
        `SELECT COUNT(*) AS total FROM journals WHERE tenant_id = ? AND period_id = ?
         AND status IN ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED')`,
        [actor.tenantId, id],
      );
      if (Number(open.total) > 0) {
        throw new UnprocessableEntityException(`${open.total} journal(s) in ${period.name} are not posted.`);
      }
      await tx.run(
        `UPDATE accounting_periods SET status = 'CLOSED', closed_by = ?, closed_at = ? WHERE id = ? AND status = 'OPEN'`,
        [actor.id, timestamp(), id],
      );
      await audit(tx, actor, 'period.closed', 'period', id, { name: period.name });
    });
    return { ok: true };
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @RequirePermission('period.manage')
  async reopen(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    const { reason } = parse(ReopenBody, body);
    const period = await this.load(actor, id);
    if (period.status !== 'CLOSED') throw new ConflictException('The period is not closed.');
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE accounting_periods SET status = 'OPEN', closed_by = NULL, closed_at = NULL WHERE id = ?`, [id]);
      await audit(tx, actor, 'period.reopened', 'period', id, { name: period.name, reason });
    });
    return { ok: true };
  }
}

@Controller('journals')
export class JournalsController {
  constructor(@Inject(JournalsService) private journals: JournalsService) {}

  @Get()
  @RequirePermission('ledger.read')
  list(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(Paging.extend({ entityId: z.string().min(1), status: z.string().optional() }), query);
    return this.journals.list(actor, q);
  }

  @Post('preview')
  @HttpCode(200)
  @RequirePermission('journal.create')
  preview(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.journals.preview(actor, parse(PreviewBody, body));
  }

  @Post('adjust-balance')
  @HttpCode(200)
  @RequirePermission('journal.create')
  adjustBalance(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.journals.adjustBalance(actor, parse(AdjustBalanceBody, body));
  }

  @Post()
  @RequirePermission('journal.create')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.journals.create(actor, parse(JournalBody, body));
  }

  @Get(':id')
  @RequirePermission('ledger.read')
  get(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.journals.get(actor, id);
  }

  @Patch(':id')
  @RequirePermission('journal.create')
  update(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.journals.update(actor, id, parse(JournalBody, body));
  }

  @Delete(':id')
  @RequirePermission('journal.create')
  remove(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.journals.remove(actor, id);
  }

  @Post(':id/submit')
  @HttpCode(200)
  @RequirePermission('journal.submit')
  submit(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.journals.submit(actor, id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission('journal.approve')
  approve(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.journals.approve(actor, id);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @RequirePermission('journal.submit')
  withdraw(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.journals.withdraw(actor, id);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission('journal.approve')
  reject(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.journals.reject(actor, id, parse(RejectBody, body).reason);
  }

  @Post(':id/post')
  @HttpCode(200)
  @RequirePermission('journal.post')
  post(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.journals.post(actor, id);
  }

  @Post(':id/reverse')
  @HttpCode(200)
  @RequirePermission('journal.reverse')
  reverse(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.journals.reverse(actor, id, parse(ReverseBody, body));
  }
}

const LedgerQuery = Paging.extend({
  entityId: z.string().min(1),
  accountId: z.string().min(1),
  from: isoDate,
  to: isoDate,
  dimensionId: z.string().optional(),
});

@Controller('ledger')
export class LedgerController {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {}

  @Post('adjust-balance')
  @HttpCode(200)
  @RequirePermission('journal.create')
  adjustBalance(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.journals.adjustBalance(actor, parse(AdjustBalanceBody, body));
  }

  @Get()
  @RequirePermission('ledger.read')
  async ledger(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(LedgerQuery, query);
    await loadEntity(this.db, actor, q.entityId);
    const [account] = await this.db.query(
      'SELECT id, code, name FROM accounts WHERE id = ? AND tenant_id = ?', [q.accountId, actor.tenantId],
    );
    if (!account) throw new NotFoundException('Account not found.');

    const dimensionJoin = q.dimensionId ? 'JOIN journal_line_dimensions ld ON ld.line_id = l.id AND ld.dimension_id = ?' : '';
    const scope = `FROM journal_lines l JOIN journals j ON j.id = l.journal_id ${dimensionJoin}
      WHERE l.tenant_id = ? AND j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED')`;
    const args = [...(q.dimensionId ? [q.dimensionId] : []), actor.tenantId, q.entityId, q.accountId];
    const order = 'ORDER BY j.journal_date, j.number, l.line_no';

    // One pass gives the opening balance and the count; the lines before this page are summed only past page one; the
    // passes run together. At 1,000,000 lines the four separate scans took 106 s for the first page.
    const [[summary], preceding, rows] = await Promise.all([
      this.db.query(
        `SELECT SUM(IF(j.journal_date < ?, l.base_debit, 0)) AS debit, SUM(IF(j.journal_date < ?, l.base_credit, 0)) AS credit,
                SUM(j.journal_date BETWEEN ? AND ?) AS total
         ${scope} AND j.journal_date <= ?`,
        [q.from, q.from, q.from, q.to, ...args, q.to],
      ),
      q.offset > 0
        ? this.db.query(
          `SELECT SUM(t.base_debit) AS debit, SUM(t.base_credit) AS credit FROM (
             SELECT l.base_debit, l.base_credit ${scope} AND j.journal_date BETWEEN ? AND ? ${order} LIMIT ?
           ) t`,
          [...args, q.from, q.to, q.offset],
        ).then((r) => r[0])
        : Promise.resolve({ debit: '0', credit: '0' }),
      this.db.query(
        `SELECT l.id, l.description, l.txn_currency, l.txn_debit, l.txn_credit, l.exchange_rate, l.base_debit, l.base_credit,
           j.id AS journal_id, j.number, j.journal_date, j.posted_at, j.reference, j.narration, j.status
         ${scope} AND j.journal_date BETWEEN ? AND ? ${order} LIMIT ? OFFSET ?`,
        [...args, q.from, q.to, q.limit, q.offset],
      ),
    ]);
    const opening = { debit: summary?.debit ?? '0', credit: summary?.credit ?? '0' };
    const count = { total: summary?.total ?? 0 };
    const running = await this.calc.call('/v1/ledger/running-balance', {
      opening_debit: opening.debit ?? '0', opening_credit: opening.credit ?? '0',
      page_offset_debit: preceding.debit ?? '0', page_offset_credit: preceding.credit ?? '0',
      entries: rows.map((r) => ({ id: r.id, debit: r.base_debit, credit: r.base_credit })),
    });
    const balances = new Map<string, string>(running.entries.map((e: any) => [e.id, e.balance]));
    return {
      account,
      opening_balance: running.opening_balance,
      total: Number(count.total),
      rows: rows.map((r) => ({ ...r, balance: balances.get(r.id) })),
    };
  }
}

@Controller('audit')
export class AuditController {
  constructor(@Inject(DB) private db: Db) {}

  @Get()
  @RequirePermission('audit.read')
  async list(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(Paging, query);
    const rows = await this.db.query(
      `SELECT id, actor_name, action, subject_type, subject_id, detail, created_at FROM audit_log
       WHERE tenant_id = ? ORDER BY seq DESC LIMIT ? OFFSET ?`,
      [actor.tenantId, q.limit, q.offset],
    );
    const [count] = await this.db.query('SELECT COUNT(*) AS total FROM audit_log WHERE tenant_id = ?', [actor.tenantId]);
    return { rows, total: Number(count.total) };
  }
}
