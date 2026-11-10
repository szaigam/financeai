import type { Queryable } from '../../db/db.js';

export interface LineMeaning { kind_code: string; meaning: string; sign_rule: string; is_total: boolean }

/**
 * What a statement line's wording means (totals, profit, opening cash, retained earnings, dividends), read from
 * statement_line_meanings. A pattern is the whole line key with % for any text. Wording marked OTHER resembles a meaning
 * but is not one and always wins; otherwise the longest pattern decides, so "net cash used in investing activities" is
 * read by its own rule rather than the general one. Used by the upload checks and by the auto-map, which leaves a total
 * line unposted.
 */
export async function meaningReader(db: Queryable) {
  const [rows, kinds] = await Promise.all([
    db.query('SELECT kind_code, pattern, meaning, sign_rule FROM statement_line_meanings'),
    db.query('SELECT code, is_total FROM statement_meanings'),
  ]);
  const total = new Map(kinds.map((k) => [k.code, Boolean(k.is_total)]));
  const meanings = rows.map((m: any) => ({
    ...m, weight: m.pattern.replace(/%/g, '').length,
    re: new RegExp(`^${m.pattern.split('%').map((s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`),
  }));
  return (kindCode: string, key: string): LineMeaning | null => {
    const matches = meanings.filter((m) => m.kind_code === kindCode && m.re.test(key));
    if (!matches.length || matches.some((m) => m.meaning === 'OTHER')) return null;
    const best = matches.sort((a, b) => b.weight - a.weight)[0];
    return { kind_code: kindCode, meaning: best.meaning, sign_rule: best.sign_rule, is_total: total.get(best.meaning) ?? false };
  };
}
