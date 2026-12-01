import {
  Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../auth/auth.js';
import { CalcClient } from '../calc.js';
import { DB, type Db, type Queryable, timestamp } from '../db/db.js';
import { parse } from '../http.js';
import { audit, canAccessEntity, controlAccount, loadEntity } from '../ledger/entities.js';
import { amount, isoDate, JournalBody, type JournalHooks, JournalsService } from '../ledger/journals.service.js';
import { uncoveredBalances } from '../ledger/balances.js';

const ClassBody = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(96),
  method: z.string().min(1),
  lifeMonths: z.coerce.number().int().min(1).max(1200),
  costAccountId: z.string().min(1),
  depreciationAccountId: z.string().min(1),
  expenseAccountId: z.string().min(1),
});
const AssetBody = z.object({
  entityId: z.string().min(1),
  classId: z.string().min(1),
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(160),
  inServiceDate: isoDate,
  cost: amount,
  residualValue: amount.default('0'),
  method: z.string().optional().nullable(),
  lifeMonths: z.coerce.number().int().min(1).max(1200).optional().nullable(),
  ratePercent: z.string().regex(/^\d{1,3}(\.\d{1,4})?$/).optional().nullable(),
  totalUnits: amount.optional().nullable(),
  /** Credits this account and creates a journal for approval. Omit when the cost is already on the ledger. */
  offsetAccountId: z.string().optional().nullable(),
  openingAccumulated: amount.default('0'),
  openingMonths: z.coerce.number().int().min(0).default(0),
});
const RunBody = z.object({ entityId: z.string().min(1), periodId: z.string().min(1), units: z.record(z.string(), amount).default({}) });
const DisposalBody = z.object({
  date: isoDate, proceeds: amount.default('0'), bankAccountId: z.string().optional().nullable(), reason: z.string().min(1).max(255),
});
const AsOf = z.object({ entityId: z.string().min(1), asOf: isoDate });

const ASSET_COLUMNS = `a.*, c.name AS class_name,
  c.cost_account_id, c.depreciation_account_id, c.expense_account_id,
  a.opening_accumulated + COALESCE((SELECT SUM(l.amount) FROM depreciation_lines l JOIN depreciation_runs r ON r.id = l.run_id
    WHERE l.asset_id = a.id AND r.status = 'POSTED'), 0) AS accumulated,
  a.opening_months + (SELECT COUNT(*) FROM depreciation_lines l JOIN depreciation_runs r ON r.id = l.run_id
    WHERE l.asset_id = a.id AND r.status = 'POSTED') AS months_charged`;

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

@Injectable()
export class AssetsService implements JournalHooks {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(CalcClient) private calc: CalcClient,
    @Inject(JournalsService) private journals: JournalsService,
  ) {
    journals.hooks.push(this);
  }

  classes(actor: Actor) {
    return this.db.query(
      `SELECT c.id, c.code, c.name, c.method, c.life_months, c.is_active, m.label AS method_label
       FROM asset_classes c JOIN depreciation_methods m ON m.code = c.method WHERE c.tenant_id = ? ORDER BY c.code`,
      [actor.tenantId],
    );
  }

  async createClass(actor: Actor, input: z.infer<typeof ClassBody>) {
    const [taken] = await this.db.query('SELECT id FROM asset_classes WHERE tenant_id = ? AND code = ?', [actor.tenantId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    const ids = [...new Set([input.costAccountId, input.depreciationAccountId, input.expenseAccountId])];
    const found = await this.db.query(`SELECT id FROM accounts WHERE tenant_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [actor.tenantId, ...ids]);
    if (found.length !== ids.length) throw new UnprocessableEntityException('One or more accounts are not available.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO asset_classes (id, tenant_id, code, name, method, life_months, cost_account_id, depreciation_account_id, expense_account_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.code, input.name, input.method, input.lifeMonths, input.costAccountId, input.depreciationAccountId, input.expenseAccountId, timestamp()],
      );
      await audit(tx, actor, 'asset.class_created', 'asset_class', id, input);
    });
    return { id };
  }

  private rows(where: string, args: unknown[]) {
    return this.db.query(`SELECT ${ASSET_COLUMNS} FROM fixed_assets a JOIN asset_classes c ON c.id = a.class_id WHERE ${where}`, args);
  }

  async register(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    const assets = await this.rows('a.entity_id = ? ORDER BY a.code', [entityId]);
    const live = assets.filter((a) => ['ACTIVE', 'DISPOSAL_PENDING'].includes(a.status));
    const totals = await this.calc.call('/v1/assets/register', { rows: live.map((a) => ({ id: a.id, cost: a.cost, accumulated: a.accumulated })) });
    const nbv = new Map<string, string>(totals.rows.map((r: any) => [r.id, r.net_book_value]));
    return {
      rows: assets.map(({ detail: _detail, ...a }) => ({ ...a, net_book_value: nbv.get(a.id) ?? null })),
      cost: totals.cost, accumulated: totals.accumulated, net_book_value: totals.net_book_value,
    };
  }

  private async load(actor: Actor, id: string) {
    const [asset] = await this.rows('a.id = ? AND a.tenant_id = ?', [id, actor.tenantId]);
    if (!asset || !canAccessEntity(actor, asset.entity_id)) throw new NotFoundException('Asset not found.');
    return asset;
  }

  async history(actor: Actor, id: string) {
    const asset = await this.load(actor, id);
    const lines = await this.db.query(
      `SELECT l.amount, l.units, p.name AS period FROM depreciation_lines l JOIN depreciation_runs r ON r.id = l.run_id
       JOIN accounting_periods p ON p.id = r.period_id WHERE l.asset_id = ? AND r.status = 'POSTED' ORDER BY p.start_date DESC`,
      [id],
    );
    return { asset, lines };
  }

  async create(actor: Actor, input: z.infer<typeof AssetBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const [cls] = await this.db.query('SELECT * FROM asset_classes WHERE id = ? AND tenant_id = ? AND is_active = 1', [input.classId, actor.tenantId]);
    if (!cls) throw new UnprocessableEntityException('This asset class is not available.');
    const method = input.method || cls.method;
    const [info] = await this.db.query('SELECT * FROM depreciation_methods WHERE code = ?', [method]);
    if (!info) throw new UnprocessableEntityException('Unknown depreciation method.');
    if (info.needs_rate && !input.ratePercent) throw new UnprocessableEntityException('This method needs a rate.');
    if (info.needs_units && !input.totalUnits) throw new UnprocessableEntityException('This method needs total expected units.');
    const [taken] = await this.db.query('SELECT id FROM fixed_assets WHERE entity_id = ? AND code = ?', [input.entityId, input.code]);
    if (taken) throw new ConflictException(`${input.code} already exists.`);
    if (Number(input.residualValue) > Number(input.cost)) throw new UnprocessableEntityException('Residual value cannot exceed cost.');
    if (input.offsetAccountId && (Number(input.openingAccumulated) > 0 || input.openingMonths > 0)) {
      throw new UnprocessableEntityException('Opening depreciation applies only to assets already on the ledger.');
    }

    const journal = input.offsetAccountId ? await this.journals.create(actor, JournalBody.parse({
      entityId: input.entityId, journalDate: input.inServiceDate, narration: `Capitalise ${input.code} ${input.name}`.slice(0, 500),
      lines: [
        { accountId: cls.cost_account_id, currency: entity.functional_currency, debit: input.cost },
        { accountId: input.offsetAccountId, currency: entity.functional_currency, credit: input.cost },
      ],
    }), 'FA') : null;

    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO fixed_assets (id, tenant_id, entity_id, class_id, code, name, in_service_date, cost, residual_value, method, life_months, rate_percent,
           total_units, opening_accumulated, opening_months, status, journal_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.classId, input.code, input.name, input.inServiceDate, input.cost, input.residualValue, method,
          input.lifeMonths || cls.life_months, input.ratePercent ?? null, input.totalUnits ?? null, input.openingAccumulated, input.openingMonths,
          journal ? 'PENDING' : 'ACTIVE', journal?.id ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'asset.created', 'fixed_asset', id, { code: input.code, cost: input.cost });
    });
    if (journal) await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal?.id ?? null };
  }

  private async runScope(actor: Actor, input: z.infer<typeof RunBody>) {
    const entity = await loadEntity(this.db, actor, input.entityId);
    const [period] = await this.db.query('SELECT * FROM accounting_periods WHERE id = ? AND entity_id = ?', [input.periodId, input.entityId]);
    if (!period) throw new NotFoundException('Period not found.');
    const assets = await this.rows(`a.entity_id = ? AND a.status = 'ACTIVE' AND a.in_service_date <= ?`, [input.entityId, period.end_date]);
    const computed = await this.calc.call('/v1/assets/depreciation', {
      functional_minor_units: entity.minor_units,
      assets: assets.map((a) => ({
        id: a.id, method: a.method, cost: a.cost, residual_value: a.residual_value, life_months: a.life_months, accumulated: a.accumulated,
        months_charged: Number(a.months_charged), rate_percent: a.rate_percent, total_units: a.total_units, units: input.units[a.id] ?? null,
        group: `${a.expense_account_id}|${a.depreciation_account_id}`,
      })),
    });
    return { entity, period, assets, computed };
  }

  async preview(actor: Actor, input: z.infer<typeof RunBody>) {
    const { assets, computed } = await this.runScope(actor, input);
    const unitAssets = assets.filter((a) => a.method === 'UNITS_OF_PRODUCTION').map((a) => ({ id: a.id, code: a.code, name: a.name }));
    return {
      ...computed, unit_assets: unitAssets,
      lines: computed.lines.map((l: any) => ({ ...l, code: assets.find((a) => a.id === l.asset_id)?.code, name: assets.find((a) => a.id === l.asset_id)?.name })),
    };
  }

  async runs(actor: Actor, entityId: string) {
    await loadEntity(this.db, actor, entityId);
    return this.db.query(
      `SELECT r.id, r.status, r.total, r.journal_id, r.created_at, p.name AS period FROM depreciation_runs r
       JOIN accounting_periods p ON p.id = r.period_id WHERE r.entity_id = ? ORDER BY p.start_date DESC`,
      [entityId],
    );
  }

  /** Runs must be consecutive, so accumulated depreciation is never out of period order. */
  private async assertNextPeriod(entityId: string, period: any) {
    const [latest] = await this.db.query(
      `SELECT r.status, p.end_date FROM depreciation_runs r JOIN accounting_periods p ON p.id = r.period_id
       WHERE r.entity_id = ? AND r.status IN ('SUBMITTED','POSTED') ORDER BY p.start_date DESC LIMIT 1`,
      [entityId],
    );
    if (latest?.status === 'SUBMITTED') throw new ConflictException('A depreciation run is awaiting approval.');
    if (latest && nextDay(latest.end_date) !== period.start_date) {
      throw new ConflictException(`The next depreciation run must start on ${nextDay(latest.end_date)}.`);
    }
  }

  async createRun(actor: Actor, input: z.infer<typeof RunBody>) {
    const { entity, period, computed } = await this.runScope(actor, input);
    await this.assertNextPeriod(input.entityId, period);
    if (!computed.valid) throw new UnprocessableEntityException({ message: computed.errors[0].message, errors: computed.errors });
    if (!computed.lines.length) throw new UnprocessableEntityException('Nothing to depreciate in this period.');
    const lines = computed.groups.flatMap((g: any) => {
      const [expense, accumulated] = g.group.split('|');
      return [
        { accountId: expense, currency: entity.functional_currency, debit: g.amount },
        { accountId: accumulated, currency: entity.functional_currency, credit: g.amount },
      ];
    });
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: input.entityId, journalDate: period.end_date, narration: `Depreciation for ${period.name}`, lines,
    }), 'FA');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO depreciation_runs (id, tenant_id, entity_id, period_id, total, journal_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.entityId, input.periodId, computed.total, journal.id, actor.id, timestamp()],
      );
      for (const line of computed.lines) {
        await tx.run('INSERT INTO depreciation_lines (run_id, asset_id, amount, units) VALUES (?, ?, ?, ?)', [id, line.asset_id, line.amount, input.units[line.asset_id] ?? null]);
      }
      await audit(tx, actor, 'asset.depreciation_run', 'depreciation_run', id, { period: period.name, total: computed.total });
    });
    await this.journals.submit(actor, journal.id);
    return { id, journal_id: journal.id, total: computed.total };
  }

  async dispose(actor: Actor, id: string, input: z.infer<typeof DisposalBody>) {
    const asset = await this.load(actor, id);
    if (asset.status !== 'ACTIVE') throw new ConflictException(`A ${asset.status} asset cannot be disposed.`);
    if (input.date < asset.in_service_date) throw new UnprocessableEntityException('Disposal cannot be before the in-service date.');
    const [pending] = await this.db.query(`SELECT id FROM depreciation_runs WHERE entity_id = ? AND status = 'SUBMITTED'`, [asset.entity_id]);
    if (pending) throw new ConflictException('A depreciation run is awaiting approval.');
    const entity = await loadEntity(this.db, actor, asset.entity_id);
    const result = await this.calc.call('/v1/assets/disposal', { cost: asset.cost, accumulated: asset.accumulated, proceeds: input.proceeds });
    let bankGl: string | null = null;
    if (Number(input.proceeds) > 0) {
      if (!input.bankAccountId) throw new UnprocessableEntityException('Choose the bank account that received the proceeds.');
      const [bank] = await this.db.query('SELECT account_id, currency FROM bank_accounts WHERE id = ? AND entity_id = ?', [input.bankAccountId, asset.entity_id]);
      if (!bank) throw new UnprocessableEntityException('This bank account is not available.');
      if (bank.currency !== entity.functional_currency) throw new UnprocessableEntityException(`Use a ${entity.functional_currency} bank account.`);
      bankGl = bank.account_id;
    }
    const accounts: Record<string, string | null> = {
      BANK: bankGl, ACCUMULATED: asset.depreciation_account_id, COST: asset.cost_account_id,
      GAIN_LOSS: await controlAccount(this.db, actor.tenantId, 'ASSET_DISPOSAL'),
    };
    const journal = await this.journals.create(actor, JournalBody.parse({
      entityId: asset.entity_id, journalDate: input.date, narration: `Dispose ${asset.code}: ${input.reason}`.slice(0, 500),
      lines: result.entries.map((e: any) => ({ accountId: accounts[e.role], currency: entity.functional_currency, debit: e.debit, credit: e.credit })),
    }), 'FA');
    await this.db.tx(async (tx) => {
      await tx.run(`UPDATE fixed_assets SET status = 'DISPOSAL_PENDING', disposal_journal_id = ?, disposed_on = ? WHERE id = ? AND status = 'ACTIVE'`, [journal.id, input.date, id]);
      await audit(tx, actor, 'asset.disposal_submitted', 'fixed_asset', id, { proceeds: input.proceeds, gain: result.gain, reason: input.reason });
    });
    await this.journals.submit(actor, journal.id);
    return { ...result, journal_id: journal.id };
  }

  async reconciliation(actor: Actor, entityId: string, asOf: string) {
    await loadEntity(this.db, actor, entityId);
    const assets = await this.db.query(
      `SELECT a.id, a.cost, a.opening_accumulated + COALESCE((SELECT SUM(l.amount) FROM depreciation_lines l JOIN depreciation_runs r ON r.id = l.run_id
         JOIN accounting_periods p ON p.id = r.period_id WHERE l.asset_id = a.id AND r.status = 'POSTED' AND p.end_date <= ?), 0) AS accumulated
       FROM fixed_assets a WHERE a.entity_id = ? AND a.in_service_date <= ?
         AND (a.status IN ('ACTIVE','DISPOSAL_PENDING') OR (a.status = 'DISPOSED' AND a.disposed_on > ?))`,
      [asOf, entityId, asOf, asOf],
    );
    const totals = await this.calc.call('/v1/assets/register', { rows: assets });
    const gl = async (column: string) => {
      const [row] = await this.db.query(
        `SELECT COALESCE(SUM(l.base_debit), 0) AS debit, COALESCE(SUM(l.base_credit), 0) AS credit
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?
           AND l.account_id IN (SELECT ${column} FROM asset_classes WHERE tenant_id = ?)`,
        [entityId, asOf, actor.tenantId],
      );
      return row;
    };
    // Non-current asset balances in accounts no asset class covers: the register cannot speak for them, so the screen
    // must not say the register agrees to the ledger while they exist (statements uploaded without a register, say).
    const classes = await this.db.query('SELECT cost_account_id, depreciation_account_id FROM asset_classes WHERE tenant_id = ?', [actor.tenantId]);
    const [cost, accumulated, uncovered] = await Promise.all([
      gl('cost_account_id'), gl('depreciation_account_id'),
      uncoveredBalances(this.db, entityId, asOf, ['NON_CURRENT_ASSET'], classes.flatMap((c: any) => [c.cost_account_id, c.depreciation_account_id])),
    ]);
    const check = (total: string, row: any, side: string) => this.calc.call('/v1/subledger/reconcile', {
      subledger_total: total, control_debit: row.debit, control_credit: row.credit, control_side: side,
    });
    // No asset has ever been registered for the company: the ledger's asset balances came from elsewhere (an uploaded
    // statement, say), and a difference against an empty register is not a reconciling item.
    const [registered] = await this.db.query('SELECT COUNT(*) AS n FROM fixed_assets WHERE entity_id = ?', [entityId]);
    const inUse = Number(registered?.n ?? 0) > 0;
    return {
      cost: { ...(await check(totals.cost, cost, 'DEBIT')), in_use: inUse },
      accumulated: { ...(await check(totals.accumulated, accumulated, 'CREDIT')), in_use: inUse },
      uncovered,
    };
  }

  async onPosted(tx: Queryable, actor: Actor, journal: any) {
    const [asset] = await tx.query(`SELECT id FROM fixed_assets WHERE journal_id = ? AND status = 'PENDING'`, [journal.id]);
    if (asset) {
      await tx.run(`UPDATE fixed_assets SET status = 'ACTIVE' WHERE id = ?`, [asset.id]);
      await audit(tx, actor, 'asset.capitalised', 'fixed_asset', asset.id);
    }
    await tx.run(`UPDATE depreciation_runs SET status = 'POSTED' WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    await tx.run(`UPDATE fixed_assets SET status = 'DISPOSED' WHERE disposal_journal_id = ? AND status = 'DISPOSAL_PENDING'`, [journal.id]);
  }

  async onRejected(tx: Queryable, actor: Actor, journal: any) {
    const [run] = await tx.query(`SELECT id FROM depreciation_runs WHERE journal_id = ? AND status = 'SUBMITTED'`, [journal.id]);
    const changed = (await tx.run(`UPDATE fixed_assets SET status = 'REJECTED', journal_id = NULL WHERE journal_id = ? AND status = 'PENDING'`, [journal.id]))
      + (await tx.run(`UPDATE fixed_assets SET status = 'ACTIVE', disposal_journal_id = NULL, disposed_on = NULL WHERE disposal_journal_id = ? AND status = 'DISPOSAL_PENDING'`, [journal.id]));
    if (run) {
      await tx.run('DELETE FROM depreciation_lines WHERE run_id = ?', [run.id]);
      await tx.run('DELETE FROM depreciation_runs WHERE id = ?', [run.id]);
    }
    if (run || changed) await this.journals.discard(tx, actor, journal.id);
  }

  async beforeReverse(_actor: Actor, journal: any) {
    const [asset] = await this.db.query(`SELECT id FROM fixed_assets WHERE journal_id = ?`, [journal.id]);
    if (asset) {
      const [charged] = await this.db.query(
        `SELECT COUNT(*) AS total FROM depreciation_lines l JOIN depreciation_runs r ON r.id = l.run_id WHERE l.asset_id = ? AND r.status IN ('SUBMITTED','POSTED')`, [asset.id],
      );
      if (Number(charged.total) > 0) throw new ConflictException('This asset has depreciation. Dispose of it instead.');
    }
    const [run] = await this.db.query(`SELECT r.entity_id, p.start_date FROM depreciation_runs r JOIN accounting_periods p ON p.id = r.period_id WHERE r.journal_id = ?`, [journal.id]);
    if (run) {
      const [later] = await this.db.query(
        `SELECT COUNT(*) AS total FROM depreciation_runs r JOIN accounting_periods p ON p.id = r.period_id
         WHERE r.entity_id = ? AND r.status IN ('SUBMITTED','POSTED') AND p.start_date > ?`,
        [run.entity_id, run.start_date],
      );
      if (Number(later.total) > 0) throw new ConflictException('Reverse the later depreciation runs first.');
    }
  }

  async onReversed(tx: Queryable, _actor: Actor, journal: any) {
    await tx.run(`UPDATE fixed_assets SET status = 'REJECTED' WHERE journal_id = ? AND status = 'ACTIVE'`, [journal.id]);
    await tx.run(`UPDATE depreciation_runs SET status = 'VOID' WHERE journal_id = ? AND status = 'POSTED'`, [journal.id]);
    await tx.run(`UPDATE fixed_assets SET status = 'ACTIVE', disposal_journal_id = NULL, disposed_on = NULL WHERE disposal_journal_id = ? AND status = 'DISPOSED'`, [journal.id]);
  }
}

@Controller('assets')
export class AssetsController {
  constructor(@Inject(AssetsService) private assets: AssetsService) {}

  @Get('classes')
  @RequirePermission('ledger.read')
  classes(@CurrentActor() actor: Actor) {
    return this.assets.classes(actor);
  }

  @Post('classes')
  @RequirePermission('assets.manage')
  createClass(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.assets.createClass(actor, parse(ClassBody, body));
  }

  @Get('runs')
  @RequirePermission('ledger.read')
  runs(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.assets.runs(actor, entityId);
  }

  @Post('runs/preview')
  @HttpCode(200)
  @RequirePermission('assets.manage')
  preview(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.assets.preview(actor, parse(RunBody, body));
  }

  @Post('runs')
  @RequirePermission('assets.manage')
  createRun(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.assets.createRun(actor, parse(RunBody, body));
  }

  @Get('reconciliation')
  @RequirePermission('reports.read')
  reconciliation(@CurrentActor() actor: Actor, @Query() query: unknown) {
    const q = parse(AsOf, query);
    return this.assets.reconciliation(actor, q.entityId, q.asOf);
  }

  @Get()
  @RequirePermission('ledger.read')
  register(@CurrentActor() actor: Actor, @Query('entityId') entityId: string) {
    return this.assets.register(actor, entityId);
  }

  @Post()
  @RequirePermission('assets.manage')
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.assets.create(actor, parse(AssetBody, body));
  }

  @Get(':id')
  @RequirePermission('ledger.read')
  history(@CurrentActor() actor: Actor, @Param('id') id: string) {
    return this.assets.history(actor, id);
  }

  @Post(':id/dispose')
  @HttpCode(200)
  @RequirePermission('assets.manage')
  dispose(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.assets.dispose(actor, id, parse(DisposalBody, body));
  }
}
