import type { Queryable } from '../db/db.js';

/** Journal sources that bring figures in from outside: a statement upload, or a file import or connector sync. */
export const IMPORTED_SOURCES = ['STATEMENT_IMPORT', 'IMPORT'];

/**
 * The months of trading a range's income and expense movements cover, for putting flows on a yearly footing. Normally
 * the range's calendar months; but an annual statement upload posts a whole year's income statement into the year's last
 * month, so a range holding such a posting covers twelve months for each one. Without this a December holding a year's
 * revenue was multiplied by twelve again (payables turnover 240x instead of 20x).
 */
export async function flowMonths(db: Queryable, entityId: string, from: string, to: string): Promise<number> {
  const [y1, m1] = from.slice(0, 7).split('-').map(Number);
  const [y2, m2] = to.slice(0, 7).split('-').map(Number);
  const calendar = Math.max(1, (y2 - y1) * 12 + (m2 - m1) + 1);
  const [row] = await db.query(
    `SELECT COUNT(DISTINCT j.id) AS n FROM journals j
     JOIN statement_import_journals sj ON sj.journal_id = j.id JOIN statement_imports si ON si.id = sj.import_id
     WHERE j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.source = 'STATEMENT_IMPORT' AND si.frequency_code = 'ANNUAL'
       AND j.journal_date BETWEEN ? AND ?
       AND EXISTS (SELECT 1 FROM journal_lines jl JOIN accounts a ON a.id = jl.account_id JOIN account_subtypes s ON s.code = a.subtype
                   WHERE jl.journal_id = j.id AND s.statement = 'PL')`,
    [entityId, from.slice(0, 10), to.slice(0, 10)],
  );
  return Math.max(calendar, 12 * Number(row?.n ?? 0));
}

/**
 * Posted amounts per account between two dates, as the calculation engine reads them. A REVERSED journal stays in
 * the ledger, offset by its reversal.
 *
 * non_cash_debit / non_cash_credit are the part of each amount that came from journals moving no cash at all: a
 * journal with a profit-and-loss line on an account tagged NON_CASH (depreciation, impairment, a provision), no line
 * on a CASH account and no other profit-and-loss line. The cash flow statement adds the expense back once, so the
 * same amount must not count again in the operating, investing or financing movement of the account that received
 * it, such as a fixed asset carried net of depreciation.
 */
function toScaled(value: unknown): bigint {
  const s = String(value ?? '0').trim();
  const neg = s.startsWith('-');
  const [i = '0', f = ''] = (neg ? s.slice(1) : s).split('.');
  const scaled = BigInt(i || '0') * 10000n + BigInt((f + '0000').slice(0, 4));
  return neg ? -scaled : scaled;
}

function fromScaled(n: bigint): string {
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const whole = abs / 10000n;
  const frac = String(abs % 10000n).padStart(4, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

export async function ledgerBalances(
  db: Queryable, tenantId: string, entityId: string, range: { from?: string; to: string }, dimensionId?: string,
) {
  const { from, to } = range;
  // Two passes, merged exactly below. Joining every line to a derived table of non-cash journals made MariaDB scan
  // that table once per line: seconds at 100,000 lines and more than sixteen hours at 1,000,000. The second pass starts
  // from the (usually few) non-cash journals and reaches their lines through the journal_id index.
  const dims = dimensionId ? 'AND EXISTS (SELECT 1 FROM journal_line_dimensions ld WHERE ld.line_id = l.id AND ld.dimension_id = ?)' : '';
  const scope = [tenantId, entityId, to, ...(from ? [from] : [])];
  const [totals, nonCash] = await Promise.all([
    db.query(
      `SELECT a.id AS account_id, a.code, a.name, a.cash_flow_tag, a.subtype,
         s.account_type, s.statement, s.section, s.normal_side, s.is_debt,
         SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit
       FROM journal_lines l
       JOIN journals j ON j.id = l.journal_id
       JOIN accounts a ON a.id = l.account_id
       JOIN account_subtypes s ON s.code = a.subtype
       WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED')
         AND j.journal_date <= ? ${from ? 'AND j.journal_date >= ?' : ''}
         ${dims}
       GROUP BY a.id, a.code, a.name, a.cash_flow_tag, a.subtype, s.account_type, s.statement, s.section, s.normal_side, s.is_debt
       ORDER BY a.code`,
      [...scope, ...(dimensionId ? [dimensionId] : [])],
    ),
    db.query(
      `SELECT STRAIGHT_JOIN l.account_id, SUM(l.base_debit) AS non_cash_debit, SUM(l.base_credit) AS non_cash_credit
       FROM (
         SELECT l2.journal_id FROM journal_lines l2
         JOIN journals j2 ON j2.id = l2.journal_id
         JOIN accounts a2 ON a2.id = l2.account_id
         JOIN account_subtypes s2 ON s2.code = a2.subtype
         WHERE j2.tenant_id = ? AND j2.entity_id = ? AND j2.status IN ('POSTED','REVERSED') AND j2.journal_date <= ? ${from ? 'AND j2.journal_date >= ?' : ''}
         GROUP BY l2.journal_id
         HAVING SUM(s2.statement = 'PL' AND a2.cash_flow_tag = 'NON_CASH') > 0
            AND SUM(a2.cash_flow_tag = 'CASH') = 0
            AND SUM(s2.statement = 'PL' AND a2.cash_flow_tag <> 'NON_CASH') = 0
       ) nc
       JOIN journal_lines l ON l.journal_id = nc.journal_id
       WHERE 1 = 1 ${dims}
       GROUP BY l.account_id`,
      [...scope, ...(dimensionId ? [dimensionId] : [])],
    ),
  ]);
  const nonCashBy = new Map<string, any>(nonCash.map((r: any) => [String(r.account_id), r]));
  const rows = totals.map((r: any) => {
    const n = nonCashBy.get(String(r.account_id));
    return { ...r, non_cash_debit: n ? fromScaled(toScaled(n.non_cash_debit)) : '0.0000', non_cash_credit: n ? fromScaled(toScaled(n.non_cash_credit)) : '0.0000' };
  });
  const tagRows = rows.length
    ? await db.query(`SELECT account_id, view_code FROM plan_account_tags WHERE tenant_id = ? AND account_id IN (${rows.map(() => '?').join(',')})`, [tenantId, ...rows.map((r: any) => r.account_id)])
    : [];
  const tags = new Map<string, string[]>();
  for (const t of tagRows) tags.set(t.account_id, [...(tags.get(t.account_id) ?? []), t.view_code]);
  const mapped: any[] = rows.map((r: any) => ({ ...r, is_debt: Boolean(r.is_debt), tags: tags.get(r.account_id) ?? [] }));

  // Imported financial statements combine P&L depreciation and net PP&E movements in one journal. When fixed assets are
  // reported net of depreciation without a separate NON_CASH accumulated-depreciation account, that non-cash expense
  // already reduced Net PP&E, so attribute the un-offset NON_CASH P&L addback to non_cash_credit on NON_CURRENT_ASSET
  // (INVESTING) accounts so investing cash flow equals gross Capex and cash reconciles.
  if (
    from
    && mapped.some((r) => r.statement === 'PL' && r.cash_flow_tag === 'NON_CASH')
    && mapped.some((r) => r.subtype === 'NON_CURRENT_ASSET' && r.cash_flow_tag === 'INVESTING')
  ) {
    const importLines = await db.query(
      `SELECT j.id AS journal_id, a.id AS account_id, a.subtype, a.cash_flow_tag, s.statement,
         SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit
       FROM journal_lines l
       JOIN journals j ON j.id = l.journal_id
       JOIN accounts a ON a.id = l.account_id
       JOIN account_subtypes s ON s.code = a.subtype
       WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status = 'POSTED' AND j.source = 'STATEMENT_IMPORT'
         AND j.journal_date BETWEEN ? AND ?
         ${dimensionId ? 'AND EXISTS (SELECT 1 FROM journal_line_dimensions ld WHERE ld.line_id = l.id AND ld.dimension_id = ?)' : ''}
       GROUP BY j.id, a.id, a.subtype, a.cash_flow_tag, s.statement
       ORDER BY a.code`,
      [tenantId, entityId, from, to, ...(dimensionId ? [dimensionId] : [])],
    );
    const byJournal = new Map<string, any[]>();
    for (const row of importLines) {
      const list = byJournal.get(row.journal_id) ?? [];
      list.push(row);
      byJournal.set(row.journal_id, list);
    }
    const extraCredit = new Map<string, bigint>();
    for (const list of byJournal.values()) {
      const plNonCash: bigint = list
        .filter((r) => r.statement === 'PL' && r.cash_flow_tag === 'NON_CASH')
        .reduce((s: bigint, r: any) => s + (toScaled(r.debit) - toScaled(r.credit)), 0n);
      const bsNonCash: bigint = list
        .filter((r) => r.statement === 'BS' && r.cash_flow_tag === 'NON_CASH')
        .reduce((s: bigint, r: any) => s + (toScaled(r.credit) - toScaled(r.debit)), 0n);
      let gap: bigint = plNonCash - bsNonCash;
      if (gap <= 0n) continue;
      const assets = list.filter((r) => r.subtype === 'NON_CURRENT_ASSET' && r.cash_flow_tag === 'INVESTING');
      if (!assets.length) continue;
      for (const a of assets) {
        const netCredit = toScaled(a.credit) - toScaled(a.debit);
        if (netCredit <= 0n || gap <= 0n) continue;
        const take: bigint = netCredit < gap ? netCredit : gap;
        extraCredit.set(a.account_id, (extraCredit.get(a.account_id) ?? 0n) + take);
        gap -= take;
      }
      if (gap > 0n) {
        const first = assets[0];
        extraCredit.set(first.account_id, (extraCredit.get(first.account_id) ?? 0n) + gap);
      }
    }
    if (extraCredit.size) {
      for (const r of mapped) {
        const add = extraCredit.get(r.account_id);
        if (add) r.non_cash_credit = fromScaled(toScaled(r.non_cash_credit) + add);
      }
    }
  }

  return mapped;
}

/**
 * Adds one range's ledgerBalances rows to another's, account by account, in exact decimals: a closing balance is the
 * previous closing plus the movements since. Lets a run of months be rolled forward from one full-history query instead
 * of summing the whole ledger again for every month. The non-cash parts are added too; tags and kinds are the account's.
 */
export function addLedgerRows(base: any[], add: any[]): any[] {
  const out = new Map<string, any>(base.map((r) => [r.account_id, { ...r }]));
  for (const r of add) {
    const cur = out.get(r.account_id);
    if (!cur) { out.set(r.account_id, { ...r }); continue; }
    for (const k of ['debit', 'credit', 'non_cash_debit', 'non_cash_credit']) cur[k] = fromScaled(toScaled(cur[k]) + toScaled(r[k]));
  }
  return [...out.values()].sort((a, b) => String(a.code).localeCompare(String(b.code)));
}

/**
 * Balances of the given account kinds held in accounts a register does not cover. A register (assets, stock, a
 * sub-ledger) can only agree to the accounts it posts to; balances elsewhere, such as those from uploaded statements,
 * are outside it, and a screen must say so rather than report the register as agreeing to the ledger.
 */
export async function uncoveredBalances(
  db: Queryable, entityId: string, asOf: string, subtypes: string[], covered: (string | null | undefined)[],
): Promise<{ code: string; name: string; balance: string }[]> {
  const ids = covered.filter((c): c is string => Boolean(c));
  const rows = await db.query(
    `SELECT a.code, a.name, COALESCE(SUM(l.base_debit - l.base_credit), 0) AS balance
     FROM accounts a JOIN journal_lines l ON l.account_id = a.id JOIN journals j ON j.id = l.journal_id
     WHERE j.entity_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?
       AND a.subtype IN (${subtypes.map(() => '?').join(',')})${ids.length ? ` AND a.id NOT IN (${ids.map(() => '?').join(',')})` : ''}
     GROUP BY a.id, a.code, a.name HAVING balance <> 0 ORDER BY a.code`,
    [entityId, asOf, ...subtypes, ...ids],
  );
  return rows.map((r: any) => ({ code: r.code, name: r.name, balance: String(r.balance) }));
}
