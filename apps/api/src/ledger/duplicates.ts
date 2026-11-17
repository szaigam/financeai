import type { Queryable } from '../db/db.js';

/** Journal states that can duplicate another: rejected journals were never entered. */
const LIVE = `('DRAFT','PENDING_APPROVAL','APPROVED','POSTED','REVERSED')`;

interface Candidate { id: string; number: string | null; journal_date: string; status: string; reference: string | null; narration: string | null; source: string }

/** One line as compared: the account, the currency and the amounts as entered. */
const lineKey = (l: any) => `${l.account_id}|${l.txn_currency}|${Number(l.txn_debit).toFixed(4)}|${Number(l.txn_credit).toFixed(4)}`;
const fingerprint = (lines: any[]) => lines.map(lineKey).sort().join('\n');

async function linesOf(db: Queryable, ids: string[]) {
  if (!ids.length) return new Map<string, any[]>();
  const rows = await db.query(
    `SELECT journal_id, account_id, txn_currency, txn_debit, txn_credit FROM journal_lines WHERE journal_id IN (${ids.map(() => '?').join(',')})`, ids,
  );
  const out = new Map<string, any[]>();
  for (const r of rows) out.set(r.journal_id, [...(out.get(r.journal_id) ?? []), r]);
  return out;
}

/**
 * Journals that may duplicate this one: the same company and date, and exactly the same lines (account, currency and
 * amounts). A possible duplicate is shown for a person to judge; nothing is blocked or removed automatically.
 */
export async function possibleDuplicatesOf(db: Queryable, tenantId: string, journalId: string): Promise<Candidate[]> {
  const [me] = await db.query('SELECT id, entity_id, journal_date FROM journals WHERE id = ? AND tenant_id = ?', [journalId, tenantId]);
  if (!me) return [];
  const others: Candidate[] = await db.query(
    `SELECT j.id, j.number, j.journal_date, j.status, j.reference, j.narration, j.source FROM journals j
     WHERE j.tenant_id = ? AND j.entity_id = ? AND j.journal_date = ? AND j.id <> ? AND j.status IN ${LIVE}
       AND (SELECT COUNT(*) FROM journal_lines x WHERE x.journal_id = j.id) = (SELECT COUNT(*) FROM journal_lines y WHERE y.journal_id = ?)
       AND (SELECT SUM(x.base_debit) FROM journal_lines x WHERE x.journal_id = j.id) = (SELECT SUM(y.base_debit) FROM journal_lines y WHERE y.journal_id = ?)`,
    [tenantId, me.entity_id, me.journal_date, journalId, journalId, journalId],
  );
  if (!others.length) return [];
  const lines = await linesOf(db, [journalId, ...others.map((o) => o.id)]);
  const mine = fingerprint(lines.get(journalId) ?? []);
  return others.filter((o) => fingerprint(lines.get(o.id) ?? []) === mine);
}

/** Every group of possible duplicate journals for a company in a date range, for the Data Validation page. */
export async function duplicateGroups(db: Queryable, tenantId: string, entityId: string, from: string, to: string) {
  const sets = await db.query(
    `SELECT t.journal_date, t.total, t.line_count, GROUP_CONCAT(t.id) AS ids FROM (
       SELECT j.id, j.journal_date, SUM(l.base_debit) AS total, COUNT(*) AS line_count FROM journals j JOIN journal_lines l ON l.journal_id = j.id
       WHERE j.tenant_id = ? AND j.entity_id = ? AND j.journal_date BETWEEN ? AND ? AND j.status IN ${LIVE} GROUP BY j.id, j.journal_date
     ) t GROUP BY t.journal_date, t.total, t.line_count HAVING COUNT(*) > 1 LIMIT 500`,
    [tenantId, entityId, from, to],
  );
  const groups: { journal_date: string; total: string; journals: Candidate[] }[] = [];
  for (const set of sets) {
    const ids: string[] = String(set.ids).split(',');
    const lines = await linesOf(db, ids);
    const byPrint = new Map<string, string[]>();
    for (const id of ids) {
      const f = fingerprint(lines.get(id) ?? []);
      byPrint.set(f, [...(byPrint.get(f) ?? []), id]);
    }
    for (const same of byPrint.values()) {
      if (same.length < 2) continue;
      const journals: Candidate[] = await db.query(
        `SELECT id, number, journal_date, status, reference, narration, source FROM journals WHERE id IN (${same.map(() => '?').join(',')}) ORDER BY number`, same,
      );
      groups.push({ journal_date: set.journal_date, total: String(set.total), journals });
    }
  }
  return groups;
}
