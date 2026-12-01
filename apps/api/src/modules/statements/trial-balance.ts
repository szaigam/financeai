/**
 * Reads trial balances from spreadsheet rows. The header row is found by what its headings say (import_column_aliases),
 * wherever it sits below titles and notes. Account codes are kept as the text the file wrote and are never read as an
 * amount or a date. Each account gives its closing balance and, where the file has them, its opening balance and the
 * movement for the period, so income and expense accounts post the period's own figure whether or not the books close
 * profit into retained earnings at the year end.
 *
 * Three other shapes are recognised so a workbook can be read whole: opening balances alone (a balance at the day before
 * the date they are "as at"), and a ledger listing (journal lines with a posting date), both used only to check the
 * trial balance that is posted, never posted themselves.
 */
import type { Queryable } from '../../db/db.js';
import { lineKey, readAmount, readPeriodEnd } from './spreadsheet.js';

// ------------------------------------------------------------------------------------------------ exact decimal sums

const SCALE = 10_000n;

/** A decimal string as an exact count of ten-thousandths, rounded half away from zero (537132.18999 is 537132.1900). */
export function fixed(text: string | null | undefined): bigint {
  if (text === null || text === undefined || text === '') return 0n;
  const neg = text.startsWith('-');
  const [i = '0', f = ''] = (neg ? text.slice(1) : text).split('.');
  const digits = (f + '00000').slice(0, 5);
  let n = BigInt(i || '0') * SCALE + BigInt(digits.slice(0, 4));
  if (digits[4] >= '5') n += 1n;
  return neg ? -n : n;
}

export function money(n: bigint): string {
  const neg = n < 0n;
  const abs = neg ? -n : n;
  return `${neg ? '-' : ''}${abs / SCALE}.${String(abs % SCALE).padStart(4, '0')}`;
}

const abs = (n: bigint) => (n < 0n ? -n : n);

// ------------------------------------------------------------------------------------------------ headings

export type Role = 'ACCOUNT_CODE' | 'ACCOUNT_NAME' | 'ACCOUNT_TYPE' | 'OPENING_DEBIT' | 'OPENING_CREDIT' | 'PERIOD_DEBIT' | 'PERIOD_CREDIT'
  | 'CLOSING_DEBIT' | 'CLOSING_CREDIT' | 'DEBIT' | 'CREDIT' | 'CLOSING_BALANCE' | 'PERIOD' | 'FINANCIAL_YEAR' | 'TRANSACTION_DATE' | 'JOURNAL_REF' | 'CURRENCY';

export interface Alias { phrase: string; role: Role }

export async function columnAliases(db: Queryable): Promise<Alias[]> {
  return (await db.query('SELECT phrase, role_code FROM import_column_aliases')).map((r: any) => ({ phrase: words(r.phrase), role: r.role_code }));
}

const words = (s: string) => ` ${(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** The role each column of a row names; a column takes the role of the longest phrase it contains as whole words. */
function rolesOf(row: string[], aliases: Alias[]) {
  const best = new Map<Role, { col: number; weight: number }>();
  row.forEach((cell, col) => {
    const text = (cell ?? '').trim();
    if (!text || readAmount(text) !== null) return;
    const h = words(text);
    let found: Alias | null = null;
    for (const a of aliases) if (h.includes(a.phrase) && (!found || a.phrase.length > found.phrase.length)) found = a;
    if (!found) return;
    const was = best.get(found.role);
    if (!was || found.phrase.length > was.weight) best.set(found.role, { col, weight: found.phrase.length });
  });
  return new Map([...best].map(([role, v]) => [role, v.col]));
}

type Shape = 'TRIAL_BALANCE' | 'OPENING' | 'LEDGER';

function shapeOf(r: Map<Role, number>, ledgerName: boolean): Shape | null {
  const has = (...roles: Role[]) => roles.every((x) => r.has(x));
  if (!r.has('ACCOUNT_CODE') && !r.has('ACCOUNT_NAME')) return null;
  if (has('DEBIT', 'CREDIT') && (r.has('JOURNAL_REF') || (ledgerName && r.has('TRANSACTION_DATE')))) return 'LEDGER';
  const closing = has('CLOSING_DEBIT', 'CLOSING_CREDIT') || has('DEBIT', 'CREDIT') || r.has('CLOSING_BALANCE');
  const opening = has('OPENING_DEBIT', 'OPENING_CREDIT');
  const period = has('PERIOD_DEBIT', 'PERIOD_CREDIT');
  if (closing || (opening && period)) return 'TRIAL_BALANCE';
  if (opening) return 'OPENING';
  return null;
}

/** The heading row within the first rows: the one naming the most roles, of a shape that can be read. */
export function findHeader(rows: string[][], aliases: Alias[], ledgerName = false) {
  let found: { row: number; roles: Map<Role, number>; shape: Shape } | null = null;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const roles = rolesOf(rows[i], aliases);
    const shape = shapeOf(roles, ledgerName);
    if (shape && (!found || roles.size > found.roles.size)) found = { row: i, roles, shape };
  }
  return found;
}

// ------------------------------------------------------------------------------------------------ reading

export interface TbLine {
  label: string; key: string; code: string | null; name: string; type: string | null;
  amounts: (string | null)[]; movements: (string | null)[]; openings: (string | null)[];
}
export interface TbPeriod {
  heading: string; period_end: string | null; accounts: number;
  opening_debit: string | null; opening_credit: string | null; period_debit: string | null; period_credit: string | null;
  closing_debit: string; closing_credit: string; difference: string; balanced: boolean;
}
export interface TbTable {
  sheet: string; shape: Shape; header_row: number; roles: Role[]; currency: string | null; months: number | null;
  headings: { heading: string; period_end: string | null }[];
  lines: TbLine[]; periods: TbPeriod[]; errors: string[]; warnings: string[]; notes: string[];
  /** A ledger listing's postings, for checking a trial balance's movements. */
  postings?: { key: string; date: string; net: bigint }[];
}

export interface ReadOptions { fiscalStartMonth: number; dateFormat: 'DMY' | 'MDY'; currency: string; minorUnits: number }

const DATE_IN_TEXT = /\b(?:as\s+(?:at|on|of)|ended|ending|period\s+end(?:ed|ing)?|to)\s*[:-]?\s*(\d{1,2}(?:st|nd|rd|th)?[\s/.-]+[a-z]{3,9}[\s/.,-]+\d{4}|[a-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})/gi;

const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

function addMonthsEnd(iso: string, months: number) {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months + 1, 0)).toISOString().slice(0, 10);
}

/** The months between consecutive period ends, when they are evenly spaced. */
export function spacing(ends: string[]): number | null {
  const sorted = [...new Set(ends)].sort();
  if (sorted.length < 2) return null;
  const gaps = sorted.slice(1).map((e, i) => {
    const [y1, m1] = sorted[i].split('-').map(Number);
    const [y2, m2] = e.split('-').map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  });
  return gaps.every((g) => g === gaps[0]) ? gaps[0] : null;
}

/** Reads one sheet as a trial balance, opening balances or ledger listing; null when its headings say it is none of these. */
export function readTrialBalanceSheet(sheet: string, rows: string[][], aliases: Alias[], o: ReadOptions): TbTable | null {
  const header = findHeader(rows, aliases, /ledger|journal|day\s*book|transactions?/i.test(sheet));
  if (!header) return null;
  const col = (role: Role) => header.roles.get(role) ?? -1;
  const cell = (r: string[], role: Role) => { const c = col(role); return c >= 0 ? (r[c] ?? '').trim() : ''; };
  const errors: string[] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  const tolerance = 5n * 10n ** BigInt(Math.max(0, 4 - o.minorUnits)); // five of the currency's smallest units

  // What the rows above the headings say: the currency, and the date a sheet without a period column is drawn up at.
  const title = rows.slice(0, header.row).map((r) => r.join(' ')).join(' ');
  // A heading such as "Debit (INR)" states the currency too.
  const headingCurrency = rows[header.row].map((c) => (c ?? '').match(/\(([A-Z]{3})\)/)?.[1]).find(Boolean) ?? null;
  const titleCurrency = title.match(/\bcurrency\s*[:-]?\s*([A-Z]{3})\b/i)?.[1] ?? title.match(/\(([A-Z]{3})\)/)?.[1] ?? headingCurrency;
  const titleDates = [...title.matchAll(DATE_IN_TEXT)].map((m) => readPeriodEnd(m[1].replace(/(\d)(st|nd|rd|th)\b/i, '$1').replace(/,/g, ' '), o.fiscalStartMonth, o.dateFormat)).filter(Boolean) as string[];
  const read = (text: string) => readPeriodEnd(text, o.fiscalStartMonth, o.dateFormat);

  // Which columns say the period: the reporting period (month, period end), else the financial year, else for a trial
  // balance the date column, which there is the date it is drawn up at rather than a transaction's date.
  const periodRole: Role | null = header.shape === 'LEDGER' ? null
    : col('PERIOD') >= 0 ? 'PERIOD' : col('FINANCIAL_YEAR') >= 0 ? 'FINANCIAL_YEAR' : col('TRANSACTION_DATE') >= 0 ? 'TRANSACTION_DATE' : null;
  let sheetEnd: string | null = null;
  if (!periodRole && header.shape !== 'LEDGER') {
    sheetEnd = titleDates.length ? titleDates[titleDates.length - 1] : null;
    if (sheetEnd && header.shape === 'OPENING') sheetEnd = dayBefore(titleDates[0]);
  }

  const has = (role: Role) => col(role) >= 0;
  const genericIsMovement = has('DEBIT') && has('CREDIT') && has('CLOSING_DEBIT') && has('CLOSING_CREDIT') && !has('PERIOD_DEBIT');
  let negatives = 0;
  let twoSided = 0;
  const amount = (r: string[], role: Role) => {
    const text = cell(r, role);
    const a = readAmount(text);
    if (a !== null && a.startsWith('-')) negatives++;
    return a;
  };
  const signed = (text: string) => {
    const a = readAmount(text.replace(/\s*(dr|cr)\.?\s*$/i, ''));
    if (a === null) return null;
    return /cr\.?\s*$/i.test(text) ? money(-fixed(a)) : a;
  };

  interface Row { key: string; label: string; code: string | null; name: string; type: string | null; heading: string; end: string | null;
    opening: bigint | null; od: bigint; oc: bigint; movement: bigint | null; pd: bigint; pc: bigint; closing: bigint; cd: bigint; cc: bigint; at: number }
  const parsed: Row[] = [];
  const postings: { key: string; date: string; net: bigint }[] = [];
  let skippedEmpty = 0;
  for (let i = header.row + 1; i < rows.length; i++) {
    const r = rows[i];
    const code = cell(r, 'ACCOUNT_CODE') || null;
    const name = cell(r, 'ACCOUNT_NAME');
    if (!code && !name) continue;
    if (/^(grand\s+)?total\b|\btotals?$/i.test(code ?? '') || /^(grand\s+)?total\b|\btotals?$/i.test(name)) continue;
    const label = [code ?? '', name].filter(Boolean).join(' ');
    const key = code ? `code:${code.toLowerCase()}` : lineKey(name);
    if (header.shape === 'LEDGER') {
      const date = read(cell(r, 'TRANSACTION_DATE'));
      const d = amount(r, 'DEBIT');
      const c = amount(r, 'CREDIT');
      if (date && (d !== null || c !== null)) postings.push({ key, date, net: fixed(d) - fixed(c) });
      continue;
    }
    const pick = (a: Role, b: Role) => [amount(r, a), amount(r, b)] as const;
    const [odT, ocT] = has('OPENING_DEBIT') ? pick('OPENING_DEBIT', 'OPENING_CREDIT') : [null, null];
    const [pdT, pcT] = has('PERIOD_DEBIT') ? pick('PERIOD_DEBIT', 'PERIOD_CREDIT') : genericIsMovement ? pick('DEBIT', 'CREDIT') : [null, null];
    const [cdT, ccT] = has('CLOSING_DEBIT') ? pick('CLOSING_DEBIT', 'CLOSING_CREDIT') : has('DEBIT') && !genericIsMovement ? pick('DEBIT', 'CREDIT') : [null, null];
    const balanceText = has('CLOSING_BALANCE') && cdT === null && ccT === null ? signed(cell(r, 'CLOSING_BALANCE')) : null;
    if ([odT, ocT, pdT, pcT, cdT, ccT, balanceText].every((x) => x === null)) { skippedEmpty++; continue; }
    const od = fixed(odT); const oc = fixed(ocT); const pd = fixed(pdT); const pc = fixed(pcT); const cd = fixed(cdT); const cc = fixed(ccT);
    const opening = odT !== null || ocT !== null ? od - oc : null;
    const movement = pdT !== null || pcT !== null ? pd - pc : null;
    const stated = cdT !== null || ccT !== null ? cd - cc : balanceText !== null ? fixed(balanceText) : null;
    const closing = stated ?? (opening ?? 0n) + (movement ?? 0n);
    if (cd !== 0n && cc !== 0n) twoSided++;
    const periodText = periodRole ? cell(r, periodRole) : '';
    const end = periodRole ? read(periodText) : sheetEnd;
    parsed.push({
      key, label, code, name, type: cell(r, 'ACCOUNT_TYPE') || null, heading: periodText || (end ?? 'Trial balance'), end,
      // The period's own figure is the closing balance less the opening one where the row states both: both sides of a
      // trial balance's openings and closings balance, so the period figures add up to exactly its closing balances,
      // with no rounding left over for retained earnings. A row whose movement columns disagree with that by more than
      // rounding is reported below. Without an opening, the movement columns give it.
      opening, od, oc, movement: stated !== null && opening !== null ? stated - opening : movement, pd, pc,
      closing, cd: cdT !== null || ccT !== null ? cd : closing > 0n ? closing : 0n, cc: cdT !== null || ccT !== null ? cc : closing < 0n ? -closing : 0n, at: i + 1,
    });
    // A row whose own figures do not roll forward: opening plus debits less credits should be its closing balance.
    if (opening !== null && movement !== null && stated !== null) {
      const gap = abs(opening + movement - stated);
      if (gap > tolerance) warnings.push(`Row ${i + 1} (${label}, ${periodText || 'the period'}): opening ${money(opening)} plus movement ${money(movement)} is ${money(opening + movement)}, but the closing balance is ${money(stated)}.`);
    }
  }

  const roles = [...header.roles.keys()];
  const fileCurrency = (col('CURRENCY') >= 0 ? [...new Set(rows.slice(header.row + 1).map((r) => cell(r, 'CURRENCY').toUpperCase()).filter(Boolean))] : []).concat(titleCurrency ? [titleCurrency.toUpperCase()] : []);
  const foreign = [...new Set(fileCurrency.filter((c) => c !== o.currency.toUpperCase()))];
  if (foreign.length) errors.push(`${sheet} is stated in ${foreign.join(', ')}, but the company keeps its books in ${o.currency}. Upload it to a company that reports in ${foreign.join(', ')}, or convert the figures first.`);

  if (header.shape === 'LEDGER') {
    return { sheet, shape: 'LEDGER', header_row: header.row + 1, roles, currency: fileCurrency[0] ?? null, months: null, headings: [], lines: [], periods: [], errors, warnings, notes, postings };
  }
  if (!parsed.length) return null;

  // Periods in date order; a period the file names but that cannot be read as a date keeps its heading for a person to date.
  const headingOf = new Map<string, { heading: string; period_end: string | null }>();
  for (const p of parsed) {
    const id = p.end ?? `heading:${p.heading.toLowerCase()}`;
    if (!headingOf.has(id)) headingOf.set(id, { heading: p.heading, period_end: p.end });
  }
  const ids = [...headingOf.keys()].sort((a, b) => (a.startsWith('heading:') ? 1 : 0) - (b.startsWith('heading:') ? 1 : 0) || a.localeCompare(b));
  const headings = ids.map((id) => headingOf.get(id)!);
  const undated = headings.filter((h) => !h.period_end);
  if (undated.length) warnings.push(`${undated.length} period(s) of ${sheet} have no date the system can read (${undated.slice(0, 3).map((h) => `"${h.heading}"`).join(', ')}): give each its period end below.`);
  if (periodRole === 'PERIOD' && col('FINANCIAL_YEAR') >= 0) {
    // The month must fall within the financial year written beside it.
    const outside = parsed.filter((p) => {
      const fy = read(cell(rows[p.at - 1], 'FINANCIAL_YEAR'));
      return p.end && fy && (p.end > fy || p.end <= addMonthsEnd(fy, -12));
    });
    if (outside.length) warnings.push(`${outside.length} row(s) of ${sheet} have a month outside the financial year written beside it (first at row ${outside[0].at}).`);
  }

  const lines = new Map<string, TbLine>();
  const twice: string[] = [];
  for (const p of parsed) {
    const c = ids.indexOf(p.end ?? `heading:${p.heading.toLowerCase()}`);
    const line = lines.get(p.key) ?? { label: p.label, key: p.key, code: p.code, name: p.name, type: p.type, amounts: ids.map(() => null), movements: ids.map(() => null), openings: ids.map(() => null) };
    if (line.amounts[c] !== null) {
      twice.push(`${p.code ? `account ${p.code}` : `"${p.name}"`} for ${headings[c].heading} (row ${p.at})`);
      continue;
    }
    if (line.name && p.name && lineKey(line.name) !== lineKey(p.name)) warnings.push(`Account code ${p.code} is "${line.name}" in one row and "${p.name}" at row ${p.at}; the first name is used.`);
    line.amounts[c] = money(p.closing);
    line.movements[c] = p.movement === null ? null : money(p.movement);
    line.openings[c] = p.opening === null ? null : money(p.opening);
    if (!line.type && p.type) line.type = p.type;
    lines.set(p.key, line);
  }
  if (twice.length) {
    errors.push(`${twice.length} row(s) of ${sheet} repeat an account already given for the same period: ${twice.slice(0, 4).join('; ')}${twice.length > 4 ? '; …' : ''}. `
      + 'A trial balance has one row per account per period. If the sheet holds several periods, add a period or month column; otherwise combine the rows.');
  }
  const unnamed = [...lines.values()].filter((l) => !l.name);
  if (unnamed.length) warnings.push(`${unnamed.length} account(s) have a code but no name (${unnamed.slice(0, 5).map((l) => l.code).join(', ')}); they can be mapped by code only.`);
  if (negatives) warnings.push(`${negatives} figure(s) in debit or credit columns are negative; they are read as written (a negative debit reduces the debit side).`);
  if (twoSided) warnings.push(`${twoSided} row(s) show both a closing debit and a closing credit; the net of the two is used.`);
  if (skippedEmpty) notes.push(`${skippedEmpty} row(s) with an account but no figures (headings or blank accounts) were left out.`);

  // Opening balances must be last period's closing balances.
  const months = spacing(headings.map((h) => h.period_end).filter(Boolean) as string[]) ?? (periodRole === 'FINANCIAL_YEAR' ? 12 : null);
  let breaks = 0;
  const firstBreaks: string[] = [];
  for (const line of lines.values()) {
    for (let c = 1; c < ids.length; c++) {
      if (line.openings[c] === null || line.amounts[c - 1] === null) continue;
      if (abs(fixed(line.openings[c]) - fixed(line.amounts[c - 1])) > tolerance) {
        breaks++;
        if (firstBreaks.length < 3) firstBreaks.push(`${line.label} opens ${headings[c].heading} at ${line.openings[c]} but closed ${headings[c - 1].heading} at ${line.amounts[c - 1]}`);
      }
    }
  }
  if (breaks) warnings.push(`${breaks} opening balance(s) in ${sheet} differ from the previous period's closing balance: ${firstBreaks.join('; ')}.`);

  // Debits equal credits for each period: the opening balances, the movement and the closing balances.
  const periods: TbPeriod[] = ids.map((id, c) => {
    const rowsOf = parsed.filter((p) => (p.end ?? `heading:${p.heading.toLowerCase()}`) === id);
    const sum = (f: (p: Row) => bigint) => rowsOf.reduce((n, p) => n + f(p), 0n);
    const anyOpening = rowsOf.some((p) => p.opening !== null);
    const anyMovement = rowsOf.some((p) => p.movement !== null) && (has('PERIOD_DEBIT') || genericIsMovement);
    const cd = sum((p) => p.cd); const cc = sum((p) => p.cc);
    const allowed = BigInt(rowsOf.length) * tolerance / 10n + tolerance;
    for (const [what, d, cr, on] of [['opening', sum((p) => p.od), sum((p) => p.oc), anyOpening], ['period', sum((p) => p.pd), sum((p) => p.pc), anyMovement]] as const) {
      if (on && abs(d - cr) > allowed) warnings.push(`${sheet}, ${headings[c].heading}: ${what} debits ${money(d)} and credits ${money(cr)} differ by ${money(d - cr)}.`);
    }
    return {
      heading: headings[c].heading, period_end: headings[c].period_end, accounts: rowsOf.length,
      opening_debit: anyOpening ? money(sum((p) => p.od)) : null, opening_credit: anyOpening ? money(sum((p) => p.oc)) : null,
      period_debit: anyMovement ? money(sum((p) => p.pd)) : null, period_credit: anyMovement ? money(sum((p) => p.pc)) : null,
      closing_debit: money(cd), closing_credit: money(cc), difference: money(cd - cc), balanced: abs(cd - cc) <= allowed,
    };
  });
  const unbalanced = periods.filter((p) => !p.balanced);
  if (unbalanced.length) warnings.push(`${sheet} does not balance for ${unbalanced.length} period(s): ${unbalanced.slice(0, 3).map((p) => `${p.heading} by ${p.difference}`).join(', ')}. Nothing is added to make it balance; correct the file.`);
  // Debits and credits that differ only by rounding (figures kept to more decimals than they show) are within the check,
  // but the paise still have to sit somewhere for every account to match the file exactly: retained earnings, said here.
  const rounding = periods.filter((p) => p.balanced && fixed(p.difference) !== 0n);
  if (rounding.length) {
    const largest = rounding.reduce((m, p) => (abs(fixed(p.difference)) > m ? abs(fixed(p.difference)) : m), 0n);
    warnings.push(`${sheet}: closing debits and credits differ by rounding alone in ${rounding.length} period(s), at most ${money(largest)}. Every account posts exactly as the file states, so that rounding goes to retained earnings.`);
  }
  if (header.shape === 'OPENING' && !sheetEnd) warnings.push(`${sheet} holds opening balances but does not say the date they are at; give the date below.`);

  return {
    sheet, shape: header.shape, header_row: header.row + 1, roles, currency: fileCurrency[0] ?? null, months,
    headings, lines: [...lines.values()], periods, errors, warnings, notes,
  };
}

// ------------------------------------------------------------------------------------------------ cross-checks

export interface CrossCheck { sheet: string; against: string; compared: number; agreed: number; differences: string[]; note: string }

/**
 * Checks a trial balance, opening balances or ledger listing that is not posted against the one that is: closing
 * balances at the dates both hold, a longer period's movement against the sum of the shorter ones within it, opening
 * balances against the opening of the first period after them, and ledger postings against each period's movement.
 */
export function crossCheck(other: TbTable, main: TbTable, minorUnits: number): CrossCheck {
  const tolerance = 5n * 10n ** BigInt(Math.max(0, 4 - minorUnits));
  const ends = main.headings.map((h) => h.period_end);
  const byKey = new Map(main.lines.map((l) => [l.key, l]));
  let compared = 0;
  let agreed = 0;
  const differences: string[] = [];
  const compare = (what: string, expected: bigint, actual: bigint) => {
    compared++;
    if (abs(expected - actual) <= tolerance * 4n) agreed++;
    else if (differences.length < 8) differences.push(`${what}: ${other.sheet} ${money(actual)}, ${main.sheet} ${money(expected)}`);
  };
  const movementBetween = (line: TbLine, after: string, upTo: string) =>
    ends.reduce((n, e, c) => (e && e > after && e <= upTo && line.movements[c] !== null ? n + fixed(line.movements[c]) : n), 0n);

  if (other.shape === 'LEDGER') {
    const sums = new Map<string, bigint>();
    const sorted = [...ends].filter(Boolean).sort() as string[];
    for (const p of other.postings ?? []) {
      const end = sorted.find((e) => e >= p.date);
      if (end) sums.set(`${p.key}|${end}`, (sums.get(`${p.key}|${end}`) ?? 0n) + p.net);
    }
    for (const line of main.lines) {
      ends.forEach((end, c) => {
        if (!end || line.movements[c] === null) return;
        compare(`${line.label}, ${main.headings[c].heading} movement`, fixed(line.movements[c]), sums.get(`${line.key}|${end}`) ?? 0n);
      });
    }
    return { sheet: other.sheet, against: main.sheet, compared, agreed, differences,
      note: `${(other.postings ?? []).length} ledger posting(s) compared with each period's movement in ${main.sheet}.` };
  }

  for (const line of other.lines) {
    const target = byKey.get(line.key);
    other.headings.forEach((h, c) => {
      const end = h.period_end;
      if (!end || line.amounts[c] === null) return;
      if (!target) { compare(`${line.label} at ${h.heading}`, 0n, fixed(line.amounts[c])); return; }
      const at = ends.indexOf(end);
      if (at >= 0) {
        compare(`${line.label} closing at ${h.heading}`, fixed(target.amounts[at]), fixed(line.amounts[c]));
        const months = other.months ?? 12;
        if (line.movements[c] !== null && main.months && months > main.months) {
          compare(`${line.label} movement for ${h.heading}`, movementBetween(target, addMonthsEnd(end, -months), end), fixed(line.movements[c]));
        }
        return;
      }
      // Balances at a date before the first period: the opening balances of the period that starts the next day.
      const next = ends.findIndex((e) => e && main.months && addMonthsEnd(e, -main.months) === end);
      if (next >= 0 && target.openings[next] !== null) compare(`${line.label} at ${h.heading} (opening of ${main.headings[next].heading})`, fixed(target.openings[next]), fixed(line.amounts[c]));
    });
  }
  return { sheet: other.sheet, against: main.sheet, compared, agreed, differences,
    note: other.shape === 'OPENING' ? `Opening balances compared with the opening of ${main.sheet}.` : `Balances and movements compared with ${main.sheet} at the dates both hold.` };
}
