import { UnprocessableEntityException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { z } from 'zod';
import type { Actor } from '../../auth/auth.js';
import type { Db } from '../../db/db.js';
import { loadEntity } from '../../ledger/entities.js';
import { fixed, money } from '../statements/trial-balance.js';

/**
 * The report builder's pipeline. A source gives rows for one company and period from the service that owns the figures
 * (nothing is recalculated here); the definition then adds calculated fields, a comparative period, other companies,
 * filters, grouping and sorting, in that order. Amount arithmetic is exact to four decimals (bigint), never floating.
 */

export const ReportConfig = z.object({
  calculated: z.array(z.object({
    key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'A calculated field key is lower case letters, digits and underscores.'),
    label: z.string().min(1).max(80),
    expression: z.string().min(1).max(300),
  })).max(10).default([]),
  filters: z.array(z.object({
    column: z.string().min(1).max(64),
    op: z.enum(['eq', 'ne', 'contains', 'gt', 'gte', 'lt', 'lte', 'blank', 'not_blank']),
    value: z.string().max(120).optional().nullable(),
  })).max(10).default([]),
  groupBy: z.string().max(64).optional().nullable(),
  sort: z.array(z.object({ column: z.string().min(1).max(64), direction: z.enum(['asc', 'desc']).default('asc') })).max(3).default([]),
  comparative: z.enum(['PREVIOUS_PERIOD', 'PREVIOUS_YEAR']).optional().nullable(),
  /** Other companies to add in, line by line, for a combined view in one currency (no eliminations: see Consolidation). */
  entityIds: z.array(z.string().min(1)).max(20).default([]),
}).default({ calculated: [], filters: [], sort: [], entityIds: [] });
export type ReportConfig = z.infer<typeof ReportConfig>;

export interface SourceSpec { code: string; label: string; columns: string[]; numeric: string[]; key: string | null; drill: string | null }
type Row = Record<string, any>;
interface Scope { entityId: string; periodId: string; start: string; end: string }

// ------------------------------------------------------------------------------------------ calculated fields

type Node = { n: bigint } | { v: string } | { op: string; a: Node; b?: Node };

/** Parses + - * / and parentheses over numbers and column names. Anything else is refused. */
export function parseExpression(text: string, known: Set<string>): Node {
  const tokens = text.match(/\d+(?:\.\d+)?|[a-z][a-z0-9_]*|[-+*/()]|\S/g) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const fail = (why: string): never => { throw new UnprocessableEntityException(`Calculated field "${text}": ${why}`); };
  const primary = (): Node => {
    const t = tokens[i++];
    if (t === undefined) return fail('it ends too early.');
    if (t === '(') { const e = sum(); if (tokens[i++] !== ')') fail('a bracket is not closed.'); return e; }
    if (t === '-') return { op: 'neg', a: primary() };
    if (/^\d/.test(t)) return { n: fixed(t) };
    if (/^[a-z]/.test(t)) { if (!known.has(t)) fail(`"${t}" is not a column of this report.`); return { v: t }; }
    return fail(`"${t}" is not allowed.`);
  };
  const product = (): Node => { let a = primary(); while (peek() === '*' || peek() === '/') { const op = tokens[i++]; a = { op, a, b: primary() }; } return a; };
  const sum = (): Node => { let a = product(); while (peek() === '+' || peek() === '-') { const op = tokens[i++]; a = { op, a, b: product() }; } return a; };
  const tree = sum();
  if (i !== tokens.length) fail(`unexpected "${tokens[i]}".`);
  return tree;
}

const SCALE = 10_000n;
const divide = (a: bigint, b: bigint) => {
  const q = (a * SCALE * 2n) / b; // half away from zero
  return q >= 0n ? (q + 1n) / 2n : (q - 1n) / 2n;
};

/** A blank operand or a division by zero gives a blank result: a missing figure is never read as zero. */
export function evaluate(node: Node, row: Row): bigint | null {
  if ('n' in node) return node.n;
  if ('v' in node) { const x = row[node.v]; return x === null || x === undefined || x === '' ? null : fixed(String(x)); }
  const a = evaluate(node.a, row);
  if (node.op === 'neg') return a === null ? null : -a;
  const b = evaluate(node.b!, row);
  if (a === null || b === null) return null;
  if (node.op === '+') return a + b;
  if (node.op === '-') return a - b;
  if (node.op === '*') { const p = a * b; return p >= 0n ? (p + SCALE / 2n) / SCALE : (p - SCALE / 2n) / SCALE; }
  return b === 0n ? null : divide(a, b);
}

// ------------------------------------------------------------------------------------------ pipeline steps

const isBlank = (x: unknown) => x === null || x === undefined || x === '';
const numericCompare = (a: unknown, b: unknown) => { const x = fixed(String(a)); const y = fixed(String(b)); return x < y ? -1 : x > y ? 1 : 0; };

export function applyFilters(rows: Row[], filters: ReportConfig['filters'], numeric: Set<string>) {
  return rows.filter((r) => filters.every((f) => {
    const x = r[f.column];
    const v = f.value ?? '';
    if (f.op === 'blank') return isBlank(x);
    if (f.op === 'not_blank') return !isBlank(x);
    if (f.op === 'contains') return String(x ?? '').toLowerCase().includes(v.toLowerCase());
    if (isBlank(x)) return false;
    const c = numeric.has(f.column) && /^-?\d+(\.\d+)?$/.test(v) ? numericCompare(x, v) : String(x).localeCompare(v, undefined, { sensitivity: 'base' });
    return f.op === 'eq' ? c === 0 : f.op === 'ne' ? c !== 0 : f.op === 'gt' ? c > 0 : f.op === 'gte' ? c >= 0 : f.op === 'lt' ? c < 0 : c <= 0;
  }));
}

/** One row per value of the column: amounts added up exactly, and how many lines went in. */
export function groupRows(rows: Row[], column: string, numeric: string[]) {
  const groups = new Map<string, Row>();
  for (const r of rows) {
    const k = String(r[column] ?? '');
    const g = groups.get(k) ?? { [column]: r[column] ?? null, line_count: 0, ...Object.fromEntries(numeric.map((n) => [n, null])) };
    g.line_count += 1;
    for (const n of numeric) if (!isBlank(r[n])) g[n] = money((g[n] === null ? 0n : fixed(g[n])) + fixed(String(r[n])));
    groups.set(k, g);
  }
  return [...groups.values()];
}

export function sortRows(rows: Row[], sort: ReportConfig['sort'], numeric: Set<string>) {
  if (!sort.length) return rows;
  return [...rows].sort((a, b) => {
    for (const s of sort) {
      const x = a[s.column]; const y = b[s.column];
      // Blanks last whichever the direction.
      if (isBlank(x) || isBlank(y)) { if (isBlank(x) && isBlank(y)) continue; return isBlank(x) ? 1 : -1; }
      const c = numeric.has(s.column) ? numericCompare(x, y) : String(x).localeCompare(String(y), undefined, { numeric: true });
      if (c) return s.direction === 'desc' ? -c : c;
    }
    return 0;
  });
}

/** Lines of several companies added together where they share the source's key (an account code, a ratio, a label). */
export function combine(perEntity: Row[][], key: string, numeric: string[]) {
  const out = new Map<string, Row>();
  for (const rows of perEntity) {
    for (const r of rows) {
      const k = String(r[key] ?? '');
      const seen = out.get(k);
      if (!seen) { out.set(k, { ...r }); continue; }
      for (const n of numeric) {
        if (isBlank(r[n])) continue;
        seen[n] = money((isBlank(seen[n]) ? 0n : fixed(String(seen[n]))) + fixed(String(r[n])));
      }
    }
  }
  return [...out.values()];
}

/** Each amount beside its comparative figure and the change; lines only in one period still show. */
export function compareRows(current: Row[], comparative: Row[], key: string, numeric: string[]) {
  const before = new Map(comparative.map((r) => [String(r[key] ?? ''), r]));
  const seen = new Set<string>();
  const out = current.map((r) => {
    const k = String(r[key] ?? '');
    seen.add(k);
    const p = before.get(k);
    const extra: Row = {};
    for (const n of numeric) {
      const prior = p?.[n];
      extra[`${n}_cmp`] = isBlank(prior) ? null : prior;
      extra[`${n}_change`] = isBlank(r[n]) || isBlank(prior) ? null : money(fixed(String(r[n])) - fixed(String(prior)));
    }
    return { ...r, ...extra };
  });
  for (const p of comparative) {
    const k = String(p[key] ?? '');
    if (seen.has(k)) continue;
    const row: Row = { ...p };
    for (const n of numeric) { row[`${n}_cmp`] = p[n] ?? null; row[n] = null; row[`${n}_change`] = null; }
    out.push(row);
  }
  return out;
}

export function drillLink(template: string | null, row: Row): string | null {
  if (!template) return null;
  let missing = false;
  const link = template.replace(/\{(\w+)\}/g, (_m, k: string) => { const v = row[k]; if (isBlank(v)) missing = true; return encodeURIComponent(String(v ?? '')); });
  return missing ? null : link;
}

// ------------------------------------------------------------------------------------------ sources

const flatten = (rows: any[]) => rows.flatMap((row) => (row.kind === 'section'
  ? [{ label: row.label, current: null, comparative: null }, ...row.lines.map((l: any) => ({ label: `  ${l.code ? `${l.code} ` : ''}${l.name}`, account_id: l.account_id ?? l.id ?? null, current: l.current, comparative: l.comparative }))]
  : [{ label: row.label, current: row.current, comparative: row.comparative }]));

const day = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d ?? '')).slice(0, 10);

/**
 * Loads one source's rows for one company and period. Services are looked up when first needed, so the report builder
 * does not have to import every module (and the modules do not import it).
 */
export class SourceLoader {
  constructor(private db: Db, private refs: ModuleRef) {}

  private async service<T = any>(path: string, name: string): Promise<T> {
    const mod = await import(path);
    return this.refs.get(mod[name], { strict: false });
  }

  async rows(actor: Actor, code: string, s: Scope): Promise<Row[]> {
    const q = { entityId: s.entityId, periodId: s.periodId };
    switch (code) {
      case 'TRIAL_BALANCE': return (await (await this.service('../../reports/reports.js', 'ReportsService')).trialBalance(actor, q)).rows
        .map((r: any) => ({ ...r, account_id: r.account_id ?? r.id ?? null }));
      case 'INCOME_STATEMENT': return flatten((await (await this.service('../../reports/reports.js', 'ReportsService')).incomeStatement(actor, { ...q, view: 'ytd', compare: 'year' })).rows);
      case 'BALANCE_SHEET': return flatten((await (await this.service('../../reports/reports.js', 'ReportsService')).balanceSheet(actor, q)).rows);
      case 'CASH_FLOW': {
        // The indirect statement as the engine lays it out; the comparative column comes from the definition's comparative period.
        const cf = await (await this.service('../../reports/reports.js', 'ReportsService')).cashFlow(actor, { ...q, view: 'ytd', compare: 'year' });
        const line = (l: any) => ({ label: `  ${l.code ? `${l.code} ` : ''}${l.name}`, account_id: l.account_id ?? null, current: l.amount, comparative: null });
        const total = (label: string, current: unknown) => ({ label, account_id: null, current: current ?? null, comparative: null });
        return [
          total('Net income', cf.net_income), ...(cf.non_cash_adjustments ?? []).map(line), ...(cf.operating_lines ?? []).map(line),
          total('Net cash from operating activities', cf.operating), ...(cf.investing_lines ?? []).map(line),
          total('Net cash from investing activities', cf.investing), ...(cf.financing_lines ?? []).map(line),
          total('Net cash from financing activities', cf.financing), total('Net change in cash', cf.net_change),
          total('Opening cash', cf.opening_cash), total('Closing cash', cf.closing_cash),
        ];
      }
      case 'GENERAL_LEDGER': {
        const rows = await this.db.query(
          `SELECT j.id AS journal_id, j.journal_date, j.number, j.reference, j.narration, j.source, a.id AS account_id, a.code, a.name, s.account_type AS type,
                  l.base_debit AS debit, l.base_credit AS credit, l.txn_currency AS currency
           FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id JOIN account_subtypes s ON s.code = a.subtype
           WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date BETWEEN ? AND ?
           ORDER BY j.journal_date, j.number, l.line_no LIMIT 50001`,
          [actor.tenantId, s.entityId, s.start, s.end],
        );
        if (rows.length > 50000) throw new UnprocessableEntityException('More than 50,000 ledger lines in this period: filter the report by account, or use a shorter period.');
        return rows.map((r: any) => ({ ...r, journal_date: day(r.journal_date), net: money(fixed(String(r.debit)) - fixed(String(r.credit))) }));
      }
      case 'AR_AGING': case 'AP_AGING': {
        const ledger = code === 'AR_AGING' ? 'AR' : 'AP';
        const out = await (await this.service('../../subledger/subledger.service.js', 'SubledgerService')).aging(actor, ledger, s.entityId, s.end);
        return out.items.map((i: any) => ({
          document_id: i.document_id, number: i.number, party: i.party_name, type: i.type_label, document_date: i.document_date, due_date: i.due_date,
          days_overdue: i.days_overdue, bucket: i.bucket, outstanding: i.base_outstanding, ledger: ledger.toLowerCase(),
        }));
      }
      case 'FIXED_ASSETS': return (await (await this.service('../../assets/assets.js', 'AssetsService')).register(actor, s.entityId)).rows.map((a: any) => ({
        asset_id: a.id, code: a.code, name: a.name, class: a.class_name ?? a.class_label ?? a.class_code ?? null, in_service_date: day(a.in_service_date),
        status: a.status, cost: a.cost, accumulated_depreciation: a.accumulated ?? null, net_book_value: a.net_book_value,
      }));
      case 'INVENTORY': return (await (await this.service('../../inventory/inventory.js', 'InventoryService')).valuation(actor, s.entityId)).rows.map((r: any) => ({
        item_id: r.item_id, sku: r.sku, name: r.name, warehouse: r.warehouse, unit: r.unit, quantity: r.quantity, unit_cost: r.unit_cost, value: r.value, nrv_shortfall: r.nrv_shortfall,
      }));
      case 'BANK_BALANCES': return (await (await this.service('../treasury/treasury.js', 'TreasuryService')).position(actor, { entityId: s.entityId, asOf: s.end })).rows.map((b: any) => ({
        bank_account_id: b.id, name: b.name, account_number: b.account_number, account_code: b.account_code, currency: b.currency,
        book_balance: b.book_txn, book_balance_base: b.book_base, statement_balance: b.statement_balance ?? null,
      }));
      case 'DEBT_FACILITIES': return (await (await this.service('../treasury/treasury.js', 'TreasuryService')).facilities(actor, { entityId: s.entityId, asOf: s.end })).rows.map((f: any) => ({
        facility_id: f.id, code: f.code, name: f.name, lender: f.lender, limit_amount: f.limit_amount, outstanding: f.outstanding ?? null,
        undrawn: f.undrawn ?? null, accrued_interest: f.accrued_interest ?? null, maturity_date: day(f.maturity_date),
      }));
      case 'CASH_FORECAST': return (await (await this.service('../treasury/treasury.js', 'TreasuryService')).forecast(actor, { entityId: s.entityId, asOf: s.end })).weeks.map((w: any) => ({
        week: w.week, start: w.start, end: w.end, opening: w.opening, inflows: w.total_in, outflows: w.total_out, net: w.net, closing: w.closing, status: w.status,
      }));
      case 'RATIOS': return (await (await this.service('../treasury/analysis.js', 'AnalysisService')).ratios(actor, { ...q, view: 'ytd', compare: 'year' })).ratios.map((r: any) => ({
        ratio_key: r.ratio_key, label: r.label ?? r.name ?? r.ratio_key, category: r.category_code ?? null, value: r.value ?? null, comparative: r.comparative ?? null, unit: r.unit ?? r.unit_code ?? null, status: r.status ?? null,
      }));
      case 'BUDGET_VARIANCE': {
        const [version] = await this.db.query(
          `SELECT id FROM plan_versions WHERE tenant_id = ? AND entity_id = ? AND kind = 'BUDGET' AND status IN ('APPROVED','LOCKED') ORDER BY plan_year DESC, version_no DESC LIMIT 1`,
          [actor.tenantId, s.entityId],
        );
        if (!version) throw new UnprocessableEntityException('This company has no approved budget to compare with.');
        const out = await (await this.service('../planning/planning.js', 'PlanningService')).variance(actor, version.id, { bucket: 'MONTH', dimensionId: 'all', through: s.end.slice(0, 7) });
        return out.rows.map((r: any) => ({ account_id: r.key, code: r.code, name: r.name, group: r.group, plan: r.plan, actual: r.actual, variance: r.variance, variance_percent: r.variance_percent, direction: r.direction }));
      }
      case 'RISK_REGISTER': return (await (await this.service('../assurance/assurance.js', 'AssuranceService')).risks(actor, s.entityId)).rows.map((r: any) => ({
        risk_id: r.id, code: r.code, title: r.title, category: r.category_code, likelihood: r.likelihood, impact: r.impact, score: r.score, owner: r.owner_name, open: r.is_open ? 'Open' : 'Closed',
      }));
      case 'VALUATION': {
        const out = await (await this.service('../corporate/corporate.js', 'CorporateService')).valuationSummary(actor, { entityId: s.entityId });
        return out.methods.map((m: any) => ({
          model_id: m.id, name: m.name, method: m.method, kind: m.kind_code, version: m.version,
          enterprise_value: m.valuation?.enterprise_value ?? null, equity_value: m.valuation?.equity_value ?? null, weight: m.weight ?? null,
        }));
      }
      default: throw new UnprocessableEntityException('Unknown report source.');
    }
  }
}

/** The period a comparative is read from, for each company: the one before, or the same dates a year earlier. */
export async function comparativeScope(db: Db, entityId: string, s: { start: string; end: string }, mode: 'PREVIOUS_PERIOD' | 'PREVIOUS_YEAR') {
  const [p] = mode === 'PREVIOUS_PERIOD'
    ? await db.query('SELECT id, start_date, end_date FROM accounting_periods WHERE entity_id = ? AND end_date < ? ORDER BY end_date DESC LIMIT 1', [entityId, s.start])
    : await db.query(
      'SELECT id, start_date, end_date FROM accounting_periods WHERE entity_id = ? AND start_date = DATE_SUB(?, INTERVAL 1 YEAR) AND end_date = DATE_SUB(?, INTERVAL 1 YEAR)',
      [entityId, s.start, s.end],
    );
  return p ? { entityId, periodId: p.id, start: day(p.start_date), end: day(p.end_date) } : null;
}

/** The same dates in another company's calendar; companies with different calendars cannot be added together line by line. */
export async function matchingScope(db: Db, actor: Actor, entityId: string, s: { start: string; end: string }, currency: string) {
  const entity = await loadEntity(db, actor, entityId);
  if (entity.functional_currency !== currency) {
    throw new UnprocessableEntityException(`${entity.name} reports in ${entity.functional_currency}, not ${currency}: combine companies in different currencies in Consolidation, which translates them.`);
  }
  const [p] = await db.query('SELECT id FROM accounting_periods WHERE entity_id = ? AND start_date = ? AND end_date = ?', [entityId, s.start, s.end]);
  if (!p) throw new UnprocessableEntityException(`${entity.name} has no period from ${s.start} to ${s.end}.`);
  return { entityId, periodId: p.id, start: s.start, end: s.end, name: entity.name as string };
}
