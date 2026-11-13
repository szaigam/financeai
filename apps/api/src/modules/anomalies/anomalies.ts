import { Body, Controller, Get, Inject, Injectable, NotFoundException, Param, Patch, Query, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit, canAccessEntity, loadEntity } from '../../ledger/entities.js';
import { ledgerBalances } from '../../ledger/balances.js';
import { isoDate } from '../../ledger/journals.service.js';

const RangeQuery = z.object({ entityId: z.string().min(1), from: isoDate, to: isoDate }).refine((q) => q.from <= q.to, 'The start date must be on or before the end date.');
const StatementMovementsQuery = z.object({
  entityId: z.string().min(1),
  periodId: z.string().min(1),
  pctThreshold: z.coerce.number().min(0).max(5).default(0.25),
  amountThreshold: z.coerce.number().min(0).default(0),
});
const ReviewBody = z.object({ statusCode: z.string().min(1).max(16), note: z.string().trim().max(1000).optional().nullable() });
/** Journals that are on the ledger: posted, or posted and later reversed. */
const ON_LEDGER = `j.status IN ('POSTED','REVERSED')`;
const dateOf = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
const stamp = (v: unknown) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString().replace('T', ' ') : String(v));
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

@Injectable()
export class AnomaliesService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient) {}

  /** Benford first-digit and first-two-digit tests on the absolute amount of every posted line in the range. */
  async benford(actor: Actor, q: z.infer<typeof RangeQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [minAmount, minRecords, zCritical, tests, bands, lines] = await Promise.all([
      this.db.query(`SELECT value FROM platform_settings WHERE setting_key = 'benford_min_amount'`),
      getSetting(this.db, 'benford_min_records'),
      this.db.query(`SELECT value FROM platform_settings WHERE setting_key = 'benford_z_critical'`),
      this.db.query('SELECT code, label, digits, chi_square_critical FROM benford_tests ORDER BY sort_order'),
      this.db.query('SELECT test_code, code, label, max_mad FROM benford_bands ORDER BY test_code, sort_order'),
      // Reversal journals mirror the amounts they reverse, so they are left out rather than counted twice.
      this.db.query(
        `SELECT CASE WHEN l.base_debit <> 0 THEN l.base_debit ELSE l.base_credit END AS amount
         FROM journal_lines l JOIN journals j ON j.id = l.journal_id
         WHERE j.tenant_id = ? AND j.entity_id = ? AND ${ON_LEDGER} AND j.source <> 'REVERSAL' AND j.journal_date BETWEEN ? AND ?
           AND (l.base_debit <> 0 OR l.base_credit <> 0)`,
        [actor.tenantId, entity.id, q.from, q.to],
      ),
    ]);
    if (!minAmount.length || !zCritical.length) throw new Error('Missing Benford platform settings');
    const result = await this.calc.call('/v1/anomalies/benford', {
      amounts: lines.map((l) => String(l.amount)), min_amount: String(minAmount[0].value), min_records: minRecords, z_critical: String(zCritical[0].value),
      tests: tests.map((t) => ({
        code: t.code, label: t.label, digits: Number(t.digits), chi_square_critical: String(t.chi_square_critical),
        bands: bands.filter((b) => b.test_code === t.code).map((b) => ({ code: b.code, label: b.label, max_mad: b.max_mad === null ? null : String(b.max_mad) })),
      })),
    });
    return { entity: { id: entity.id, currency: entity.functional_currency }, from: q.from, to: q.to, ...result };
  }

  /** Runs every active rule over the posted journals in the range and merges each flagged journal's review. */
  async journals(actor: Actor, q: z.infer<typeof RangeQuery>) {
    const entity = await loadEntity(this.db, actor, q.entityId);
    const [rules, params, statuses, thresholds] = await Promise.all([
      this.db.query('SELECT code, name, description, weight FROM anomaly_rules WHERE is_active = 1 ORDER BY sort_order'),
      this.db.query('SELECT rule_code, param_key, value, description FROM anomaly_rule_params ORDER BY rule_code, param_key'),
      this.db.query('SELECT code, label, is_closed, requires_note FROM anomaly_review_statuses ORDER BY sort_order'),
      this.db.query(
        `SELECT r.min_amount, COALESCE(o.name, t.name) AS approver FROM approval_rules r
         LEFT JOIN roles o ON o.code = r.role_code LEFT JOIN tenant_roles t ON t.code = r.tenant_role_code AND t.tenant_id = r.tenant_id
         WHERE r.tenant_id = ? AND r.is_active = 1 ORDER BY r.min_amount`, [actor.tenantId],
      ),
    ]);
    const paramsOf = (code: string) => Object.fromEntries(params.filter((p) => p.rule_code === code).map((p) => [p.param_key, String(p.value)]));
    const lookback = Math.max(0, ...params.filter((p) => p.param_key === 'lookback_days').map((p) => Number(p.value)));

    const journals = await this.db.query(
      `SELECT j.id, j.number, j.journal_date, j.narration, j.source, j.status, j.created_by, j.submitted_by, j.approved_by, j.posted_at,
              p.id AS period_id, p.name AS period_name, p.start_date, p.end_date, u.name AS created_by_name
       FROM journals j JOIN accounting_periods p ON p.id = j.period_id LEFT JOIN users u ON u.id = j.created_by
       WHERE j.tenant_id = ? AND j.entity_id = ? AND ${ON_LEDGER} AND j.journal_date BETWEEN ? AND ?
       ORDER BY j.journal_date, j.number`,
      [actor.tenantId, entity.id, q.from, q.to],
    );
    // History reaches back the longest lookback any rule uses, so each journal can be compared with what came before it.
    const lines = await this.db.query(
      `SELECT l.journal_id, l.account_id, j.journal_date, CASE WHEN l.base_debit <> 0 THEN l.base_debit ELSE l.base_credit END AS amount,
              l.base_debit, a.code, a.name, (j.journal_date >= ?) AS in_range
       FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
       WHERE j.tenant_id = ? AND j.entity_id = ? AND ${ON_LEDGER} AND j.journal_date BETWEEN ? AND ?
         AND (l.base_debit <> 0 OR l.base_credit <> 0)`,
      [q.from, actor.tenantId, entity.id, addDays(q.from, -lookback), q.to],
    );
    const byJournal = new Map<string, any[]>();
    for (const l of lines) if (Number(l.in_range)) byJournal.set(l.journal_id, [...(byJournal.get(l.journal_id) ?? []), l]);

    const result = journals.length ? await this.calc.call('/v1/anomalies/journals', {
      rules: rules.map((r) => ({ code: r.code, name: r.name, weight: Number(r.weight), params: paramsOf(r.code) })),
      journals: journals.map((j) => {
        const own = byJournal.get(j.id) ?? [];
        return {
          id: j.id, date: dateOf(j.journal_date), source: j.source, created_by: j.created_by, submitted_by: j.submitted_by, approved_by: j.approved_by,
          posted_at: stamp(j.posted_at), period_id: j.period_id, period_name: j.period_name, period_start: dateOf(j.start_date), period_end: dateOf(j.end_date),
          total: sumDebits(own), lines: own.map((l) => ({ account_id: l.account_id, account: `${l.code} ${l.name}`, amount: String(l.amount) })),
        };
      }),
      history: lines.map((l) => ({ journal_id: l.journal_id, account_id: l.account_id, date: dateOf(l.journal_date), amount: String(l.amount) })),
      approval_thresholds: thresholds.map((t) => ({ amount: String(t.min_amount), approver: t.approver })),
      minor_units: Number(entity.minor_units),
    }) : { tested: 0, max_score: rules.reduce((s, r) => s + Number(r.weight), 0), rules: rules.map((r) => ({ code: r.code, hits: 0, ran: true, note: null })), journals: [] };

    const flaggedIds = result.journals.map((f: any) => f.id);
    const reviews = flaggedIds.length ? await this.db.query(
      `SELECT r.journal_id, r.rule_codes, r.status_code, r.note, r.reviewed_at, u.name AS reviewed_by_name
       FROM anomaly_reviews r JOIN users u ON u.id = r.reviewed_by
       WHERE r.tenant_id = ? AND r.entity_id = ? AND r.journal_id IN (${flaggedIds.map(() => '?').join(',')})`,
      [actor.tenantId, entity.id, ...flaggedIds],
    ) : [];
    const reviewOf = new Map(reviews.map((r) => [r.journal_id, r]));
    const closed = new Set(statuses.filter((s) => s.is_closed).map((s) => s.code));
    const first = statuses[0]?.code ?? 'OPEN';
    const info = new Map(journals.map((j) => [j.id, j]));
    const flagged = result.journals.map((f: any) => {
      const j = info.get(f.id)!;
      const review = reviewOf.get(f.id);
      const reviewed = new Set(review ? String(review.rule_codes).split(',') : []);
      // A rule that flags the journal after its review reopens it, so a closed review never hides a new indicator.
      const newSince = review ? f.flags.filter((x: any) => !reviewed.has(x.rule)).map((x: any) => x.rule) : [];
      const status = review ? (newSince.length && closed.has(review.status_code) ? first : review.status_code) : first;
      return {
        ...f, number: j.number, journal_date: dateOf(j.journal_date), narration: j.narration, source: j.source, status: j.status,
        created_by_name: j.created_by_name, total: sumDebits(byJournal.get(f.id) ?? []),
        review: {
          status_code: status, stored_status_code: review?.status_code ?? null, note: review?.note ?? null,
          reviewed_at: review?.reviewed_at ?? null, reviewed_by_name: review?.reviewed_by_name ?? null, new_rules_since_review: newSince,
        },
      };
    });
    const ruleSummary = new Map(result.rules.map((r: any) => [r.code, r]));
    return {
      entity: { id: entity.id, currency: entity.functional_currency }, from: q.from, to: q.to,
      totals: {
        tested: result.tested, flagged: flagged.length, max_score: result.max_score,
        open_reviews: flagged.filter((f: any) => !closed.has(f.review.status_code)).length,
      },
      rules: rules.map((r) => ({
        code: r.code, name: r.name, description: r.description, weight: Number(r.weight),
        params: params.filter((p) => p.rule_code === r.code).map((p) => ({ key: p.param_key, value: p.value, description: p.description })),
        ...(ruleSummary.get(r.code) as object ?? {}),
      })),
      approval_thresholds: thresholds.map((t) => ({ amount: String(t.min_amount), approver: t.approver })),
      statuses: statuses.map((s) => ({ ...s, is_closed: Boolean(s.is_closed), requires_note: Boolean(s.requires_note) })),
      journals: flagged,
    };
  }

  /** Records the review of a flagged journal. The rules flagging it now are stored, so a later new indicator reopens it. */
  async review(actor: Actor, journalId: string, input: z.infer<typeof ReviewBody>) {
    const [journal] = await this.db.query(
      `SELECT j.id, j.entity_id, j.number, p.start_date, p.end_date FROM journals j JOIN accounting_periods p ON p.id = j.period_id
       WHERE j.id = ? AND j.tenant_id = ? AND ${ON_LEDGER}`, [journalId, actor.tenantId],
    );
    if (!journal || !canAccessEntity(actor, journal.entity_id)) throw new NotFoundException('Journal not found.');
    const [status] = await this.db.query('SELECT code, requires_note FROM anomaly_review_statuses WHERE code = ?', [input.statusCode]);
    if (!status) throw new UnprocessableEntityException('Unknown review status.');
    const note = input.note || null;
    if (status.requires_note && !note) throw new UnprocessableEntityException('Add a note saying what was found.');
    // The rules are re-run over the journal's whole period, so the stored rule list is what flags it now.
    const flagged = await this.journals(actor, { entityId: journal.entity_id, from: dateOf(journal.start_date), to: dateOf(journal.end_date) });
    const flags = flagged.journals.find((f: any) => f.id === journalId);
    if (!flags) throw new UnprocessableEntityException('This journal is not flagged by any active rule.');
    const ruleCodes = flags.flags.map((f: any) => f.rule).join(',');
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO anomaly_reviews (id, tenant_id, entity_id, journal_id, rule_codes, status_code, note, reviewed_by, reviewed_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE rule_codes = VALUES(rule_codes), status_code = VALUES(status_code), note = VALUES(note), reviewed_by = VALUES(reviewed_by), reviewed_at = VALUES(reviewed_at)`,
        [crypto.randomUUID(), actor.tenantId, journal.entity_id, journalId, ruleCodes, status.code, note, actor.id, now, now],
      );
      await audit(tx, actor, 'anomaly.reviewed', 'journal', journalId, { number: journal.number, status: status.code, note, rules: ruleCodes });
    });
    return { ok: true, status_code: status.code, rule_codes: ruleCodes.split(',') };
  }

  /** R09: Material YoY Statement Line Fluctuations & Cross-Statement Consistency Checks */
  async statementMovements(actor: Actor, q: z.infer<typeof StatementMovementsQuery>) {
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

    const [plCur, plCmp, bsCur, bsCmp, [assump], facilities] = await Promise.all([
      ledgerBalances(this.db, actor.tenantId, entity.id, curRange),
      ledgerBalances(this.db, actor.tenantId, entity.id, cmpRange),
      ledgerBalances(this.db, actor.tenantId, entity.id, { to: curEnd }),
      ledgerBalances(this.db, actor.tenantId, entity.id, { to: cmpEnd }),
      this.db.query('SELECT * FROM entity_financial_assumptions WHERE entity_id = ?', [entity.id]),
      this.db.query(`SELECT interest_rate FROM debt_facilities WHERE entity_id = ? AND is_active = 1`, [entity.id]),
    ]);

    const signed = (r: any) => (r.normal_side === 'CREDIT' ? Number(r.credit) - Number(r.debit) : Number(r.debit) - Number(r.credit));
    const plSec = (rows: any[], sec: string) => rows.filter((r) => r.statement === 'PL' && r.section === sec).reduce((s, r) => s + signed(r), 0);
    const bsSub = (rows: any[], ...subs: string[]) => rows.filter((r) => subs.includes(r.subtype)).reduce((s, r) => s + signed(r), 0);

    const curRev = plSec(plCur, 'REVENUE');
    const cmpRev = plSec(plCmp, 'REVENUE');
    const curCogs = plSec(plCur, 'COGS');
    const cmpCogs = plSec(plCmp, 'COGS');
    const curOpex = plSec(plCur, 'OPEX');
    const cmpOpex = plSec(plCmp, 'OPEX');
    const curDep = plSec(plCur, 'DEPRECIATION');
    const cmpDep = plSec(plCmp, 'DEPRECIATION');
    const curEbit = curRev - curCogs - curOpex - curDep + plSec(plCur, 'OTHER_INCOME');
    const cmpEbit = cmpRev - cmpCogs - cmpOpex - cmpDep + plSec(plCmp, 'OTHER_INCOME');
    const curFin = plSec(plCur, 'FINANCE_COST');
    const cmpFin = plSec(plCmp, 'FINANCE_COST');
    const curPbt = curEbit - curFin;
    const curTax = plSec(plCur, 'TAX');
    const cmpTax = plSec(plCmp, 'TAX');
    const curNi = curPbt - curTax;
    const cmpNi = (cmpEbit - cmpFin) - cmpTax;

    const curAssets = bsSub(bsCur, 'CASH', 'SHORT_TERM_INVESTMENT', 'RECEIVABLES', 'INVENTORY', 'OTHER_CURRENT_ASSET', 'NON_CURRENT_ASSET');
    const cmpAssets = bsSub(bsCmp, 'CASH', 'SHORT_TERM_INVESTMENT', 'RECEIVABLES', 'INVENTORY', 'OTHER_CURRENT_ASSET', 'NON_CURRENT_ASSET');
    const curDebt = bsCur.filter((r) => r.is_debt).reduce((s, r) => s + signed(r), 0);
    const cmpDebt = bsCmp.filter((r) => r.is_debt).reduce((s, r) => s + signed(r), 0);
    const nonPpeRe = /(software|licen|intangible|goodwill|patent|trademark|copyright|investment|deferred|loan)/i;
    const landRe = /(^|\b)land(\b|$)/i;
    const cmpLand = bsCmp.filter((r) => r.subtype === 'NON_CURRENT_ASSET' && landRe.test(r.name) && !nonPpeRe.test(r.name)).reduce((s, r) => s + signed(r), 0);
    const openingDepPpe = Math.max(0, bsSub(bsCmp, 'NON_CURRENT_ASSET') - cmpLand);
    const statedIntRate = facilities.length
      ? facilities.reduce((s: number, f: any) => s + Number(f.interest_rate), 0) / (facilities.length * 100)
      : null;

    const lines = [
      { key: 'revenue', label: 'Revenue', statement: 'PL', prior: String(cmpRev), current: String(curRev) },
      { key: 'cogs', label: 'Cost of goods sold', statement: 'PL', prior: String(cmpCogs), current: String(curCogs) },
      { key: 'gross_profit', label: 'Gross profit', statement: 'PL', prior: String(cmpRev - cmpCogs), current: String(curRev - curCogs) },
      { key: 'opex', label: 'Operating expenses', statement: 'PL', prior: String(cmpOpex), current: String(curOpex) },
      { key: 'depreciation', label: 'Depreciation & amortisation', statement: 'PL', prior: String(cmpDep), current: String(curDep) },
      { key: 'ebit', label: 'Operating profit (EBIT)', statement: 'PL', prior: String(cmpEbit), current: String(curEbit) },
      { key: 'finance_cost', label: 'Finance cost', statement: 'PL', prior: String(cmpFin), current: String(curFin) },
      { key: 'tax', label: 'Income tax', statement: 'PL', prior: String(cmpTax), current: String(curTax) },
      { key: 'net_income', label: 'Net income', statement: 'PL', prior: String(cmpNi), current: String(curNi) },
      { key: 'cash', label: 'Cash and equivalents', statement: 'BS', prior: String(bsSub(bsCmp, 'CASH')), current: String(bsSub(bsCur, 'CASH')) },
      { key: 'short_term_investments', label: 'Short-term investments', statement: 'BS', prior: String(bsSub(bsCmp, 'SHORT_TERM_INVESTMENT')), current: String(bsSub(bsCur, 'SHORT_TERM_INVESTMENT')) },
      { key: 'receivables', label: 'Trade receivables', statement: 'BS', prior: String(bsSub(bsCmp, 'RECEIVABLES')), current: String(bsSub(bsCur, 'RECEIVABLES')) },
      { key: 'inventory', label: 'Inventory', statement: 'BS', prior: String(bsSub(bsCmp, 'INVENTORY')), current: String(bsSub(bsCur, 'INVENTORY')) },
      { key: 'pp_and_e', label: 'Non-current / fixed assets', statement: 'BS', prior: String(bsSub(bsCmp, 'NON_CURRENT_ASSET')), current: String(bsSub(bsCur, 'NON_CURRENT_ASSET')) },
      { key: 'total_assets', label: 'Total assets', statement: 'BS', prior: String(cmpAssets), current: String(curAssets) },
      { key: 'payables', label: 'Trade payables', statement: 'BS', prior: String(bsSub(bsCmp, 'PAYABLES')), current: String(bsSub(bsCur, 'PAYABLES')) },
      { key: 'total_debt', label: 'Total borrowings', statement: 'BS', prior: String(cmpDebt), current: String(curDebt) },
      { key: 'total_equity', label: 'Total equity', statement: 'BS', prior: String(bsSub(bsCmp, 'EQUITY')), current: String(bsSub(bsCur, 'EQUITY')) },
    ];

    const result = await this.calc.call('/v1/anomalies/statement-movements', {
      lines,
      pct_threshold: String(q.pctThreshold),
      amount_threshold: String(q.amountThreshold),
      interest_expense: String(curFin),
      opening_debt: String(cmpDebt),
      closing_debt: String(curDebt),
      stated_interest_rate: statedIntRate !== null ? String(statedIntRate) : null,
      tax_expense: String(curTax),
      profit_before_tax: String(curPbt),
      depreciation: String(curDep),
      opening_depreciable_ppe: String(openingDepPpe),
      stated_depreciation_rate: assump?.forecast_da_rate != null ? String(assump.forecast_da_rate) : null,
    });
    return { entity: entity.name, currency: entity.functional_currency, period: period.name, ...result };
  }
}

/** Sum of a journal's base debits as an exact decimal string, worked in integer ten-thousandths (DECIMAL(19,4)). */
function sumDebits(lines: any[]) {
  const units = lines.reduce((sum, l) => {
    const [whole, frac = ''] = String(l.base_debit).split('.');
    return sum + BigInt(whole) * 10_000n + BigInt((frac + '0000').slice(0, 4));
  }, 0n);
  return `${units / 10_000n}.${String(units % 10_000n).padStart(4, '0')}`;
}

@Controller('anomalies')
export class AnomaliesController {
  constructor(@Inject(AnomaliesService) private anomalies: AnomaliesService) {}

  @Get('benford') @RequirePermission('risk.read') benford(@CurrentActor() a: Actor, @Query() q: unknown) { return this.anomalies.benford(a, parse(RangeQuery, q)); }
  @Get('journals') @RequirePermission('risk.read') journals(@CurrentActor() a: Actor, @Query() q: unknown) { return this.anomalies.journals(a, parse(RangeQuery, q)); }
  @Get('statement-movements') @RequirePermission('risk.read') statementMovements(@CurrentActor() a: Actor, @Query() q: unknown) { return this.anomalies.statementMovements(a, parse(StatementMovementsQuery, q)); }
  @Patch('reviews/:journalId') @RequirePermission('risk.manage') review(@CurrentActor() a: Actor, @Param('journalId') id: string, @Body() b: unknown) {
    return this.anomalies.review(a, id, parse(ReviewBody, b));
  }
}
