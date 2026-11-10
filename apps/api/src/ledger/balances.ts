import type { Queryable } from '../db/db.js';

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
export async function ledgerBalances(
  db: Queryable, tenantId: string, entityId: string, range: { from?: string; to: string }, dimensionId?: string,
) {
  const { from, to } = range;
  const rows = await db.query(
    `SELECT a.id AS account_id, a.code, a.name, a.cash_flow_tag, a.subtype,
       s.account_type, s.statement, s.section, s.normal_side, s.is_debt,
       SUM(l.base_debit) AS debit, SUM(l.base_credit) AS credit,
       SUM(IF(nc.journal_id IS NULL, 0, l.base_debit)) AS non_cash_debit, SUM(IF(nc.journal_id IS NULL, 0, l.base_credit)) AS non_cash_credit
     FROM journal_lines l
     JOIN journals j ON j.id = l.journal_id
     JOIN accounts a ON a.id = l.account_id
     JOIN account_subtypes s ON s.code = a.subtype
     LEFT JOIN (
       SELECT l2.journal_id FROM journal_lines l2
       JOIN journals j2 ON j2.id = l2.journal_id
       JOIN accounts a2 ON a2.id = l2.account_id
       JOIN account_subtypes s2 ON s2.code = a2.subtype
       WHERE j2.tenant_id = ? AND j2.entity_id = ? AND j2.status IN ('POSTED','REVERSED') AND j2.journal_date <= ? ${from ? 'AND j2.journal_date >= ?' : ''}
       GROUP BY l2.journal_id
       HAVING SUM(s2.statement = 'PL' AND a2.cash_flow_tag = 'NON_CASH') > 0
          AND SUM(a2.cash_flow_tag = 'CASH') = 0
          AND SUM(s2.statement = 'PL' AND a2.cash_flow_tag <> 'NON_CASH') = 0
     ) nc ON nc.journal_id = l.journal_id
     WHERE j.tenant_id = ? AND j.entity_id = ? AND j.status IN ('POSTED','REVERSED')
       AND j.journal_date <= ? ${from ? 'AND j.journal_date >= ?' : ''}
       ${dimensionId ? 'AND EXISTS (SELECT 1 FROM journal_line_dimensions ld WHERE ld.line_id = l.id AND ld.dimension_id = ?)' : ''}
     GROUP BY a.id, a.code, a.name, a.cash_flow_tag, a.subtype, s.account_type, s.statement, s.section, s.normal_side, s.is_debt
     ORDER BY a.code`,
    [tenantId, entityId, to, ...(from ? [from] : []), tenantId, entityId, to, ...(from ? [from] : []), ...(dimensionId ? [dimensionId] : [])],
  );
  return rows.map((r) => ({ ...r, is_debt: Boolean(r.is_debt) }));
}
