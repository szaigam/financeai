import { inflateRawSync } from 'node:zlib';
import { parseCsv } from '../platform/files.js';
import { readXlsSheets } from './xls.js';

const MAX_ENTRY_BYTES = 50_000_000;

/** Reads the entries of a zip archive from its central directory. Enough for .xlsx; not a general unzip. */
function unzip(buffer: Buffer): Map<string, Buffer> {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not an Excel workbook.');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('The workbook is damaged.');
    const method = buffer.readUInt16LE(at + 10);
    const compressed = buffer.readUInt32LE(at + 20);
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extra = buffer.readUInt16LE(at + 30);
    const comment = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (size > MAX_ENTRY_BYTES) throw new Error('The workbook is too large.');
    const data = buffer.subarray(start, start + compressed);
    files.set(name, method === 0 ? data : inflateRawSync(data));
    at += 46 + nameLength + extra + comment;
  }
  return files;
}

const decode = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const texts = (xml: string) => [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1])).join('');

function columnIndex(ref: string) {
  let n = 0;
  for (const c of ref.replace(/\d/g, '')) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

function sheetRows(sheet: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  for (const row of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cell of row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = cell[1].match(/r="([A-Z]+\d+)"/)?.[1];
      const type = cell[1].match(/t="([^"]+)"/)?.[1];
      const body = cell[2] ?? '';
      const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const value = type === 's' ? shared[Number(raw)] ?? '' : type === 'inlineStr' ? texts(body) : decode(raw ?? '');
      cells[ref ? columnIndex(ref) : cells.length] = value;
    }
    const filled = Array.from(cells, (c) => c ?? '');
    if (filled.some((c) => c.trim() !== '')) rows.push(filled);
  }
  return rows;
}

export interface ParsedSheet {
  name: string;
  rows: string[][];
  hidden?: boolean;
}

/** Every worksheet with its name, in workbook order, as rows of text. Hidden worksheets are inspected and flagged. */
export function readXlsxSheets(buffer: Buffer): ParsedSheet[] {
  const files = unzip(buffer);
  const shared = [...(files.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const workbook = files.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const rels = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  const sheets: ParsedSheet[] = [];
  for (const m of workbook.matchAll(/<sheet ([^>]*?)\/?>/g)) {
    const attrs = m[1];
    const isHidden = /state="(hidden|veryHidden)"/.test(attrs);
    const name = decode(attrs.match(/name="([^"]*)"/)?.[1] ?? `Sheet ${sheets.length + 1}`);
    const rid = attrs.match(/r:id="([^"]+)"/)?.[1];
    const target = rid ? rels.match(new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*Target="([^"]+)"`))?.[1]
      ?? rels.match(new RegExp(`<Relationship [^>]*Target="([^"]+)"[^>]*Id="${rid}"`))?.[1] : undefined;
    const xml = target ? files.get(`xl/${target.replace(/^\/?xl\//, '')}`)?.toString('utf8') : undefined;
    if (!xml) continue;
    const rows = sheetRows(xml, shared);
    if (rows.length) sheets.push({ name, rows, hidden: isHidden });
  }
  if (!sheets.length) throw new Error('The workbook has no worksheet with data.');
  return sheets;
}

/** The first worksheet as rows of text. Dates stay as Excel serial numbers; the caller decides what a heading means. */
export function readXlsx(buffer: Buffer): string[][] {
  return readXlsxSheets(buffer)[0].rows;
}

/**
 * How a CSV file writes its table: the delimiter, and the decimal and thousands separators of its numbers
 * (1.234,56 in much of Europe, 1'234.56 in Switzerland). Workbooks carry numbers as numbers and need none of this.
 */
export interface CsvFormat { delimiter: string; decimal: '.' | ','; thousands: '' | ',' | '.' | ' ' | "'" }

const escapeRe = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Rewrites the numbers of a CSV written in its own format as plain decimals (1.234,56 becomes 1234.56). Only a cell
 * that is wholly a number in that format is touched, so dates (31.12.2025) and text keep their wording; anything else
 * is left for the amount reader, which refuses what it cannot read rather than guess.
 */
export function normaliseNumbers(rows: string[][], f: CsvFormat): string[][] {
  if (f.decimal === '.' && (f.thousands === ',' || f.thousands === '')) return rows;
  const groups = f.thousands ? `(?:${escapeRe(f.thousands)}\\d{3})*` : '';
  const shape = new RegExp(`^\\s*([(-]?)(\\d{1,3}${groups}|\\d+)(?:${escapeRe(f.decimal)}(\\d+))?(\\)?)\\s*$`);
  return rows.map((row) => row.map((cell) => {
    const m = cell.match(shape);
    if (!m) return cell;
    const whole = f.thousands ? m[2].split(f.thousands).join('') : m[2];
    return `${m[1]}${whole}${m[3] !== undefined ? `.${m[3]}` : ''}${m[4]}`;
  }));
}

/** Every table in a file: each sheet of a workbook (.xlsx or the older .xls), or the one table of a CSV. */
export function readSheets(fileName: string, content: string, encoding: 'text' | 'base64', csv?: CsvFormat): ParsedSheet[] {
  const name = fileName.replace(/\.[^.]+$/, '');
  const bytes = () => Buffer.from(content, encoding === 'base64' ? 'base64' : 'utf8');
  if (/\.xlsx$/i.test(fileName)) return readXlsxSheets(bytes());
  if (/\.xls$/i.test(fileName)) {
    const read = readXlsSheets(bytes(), name);
    if (read === 'xlsx') return readXlsxSheets(bytes());
    if (read !== 'text') return read;
    // Delimited text saved with an .xls name, usually tab separated.
    const text = bytes().toString('utf8');
    return [{ name, rows: parseCsv(text, csv?.delimiter ?? (text.includes('\t') ? '\t' : ',')), hidden: false }];
  }
  return [{ name, rows: readTable(fileName, content, encoding, csv), hidden: false }];
}

export function readTable(fileName: string, content: string, encoding: 'text' | 'base64', csv?: CsvFormat): string[][] {
  if (/\.xlsx?$/i.test(fileName)) return readSheets(fileName, content, encoding, csv)[0].rows;
  const rows = parseCsv(encoding === 'base64' ? Buffer.from(content, 'base64').toString('utf8') : content, csv?.delimiter ?? ',');
  return csv ? normaliseNumbers(rows, csv) : rows;
}

/** Expands a non-negative decimal or scientific-notation string into a plain decimal string. */
function expandDecimal(unsigned: string): string | null {
  if (/^\d+(\.\d+)?$/.test(unsigned)) return unsigned;
  const sci = unsigned.match(/^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/);
  if (!sci) return null;
  const digits = `${sci[1]}${sci[2] ?? ''}`;
  if (/^0+$/.test(digits)) return '0';
  const shift = sci[1].length + Number(sci[3]);
  if (shift <= 0) return `0.${'0'.repeat(-shift)}${digits}`.replace(/\.?0+$/, '');
  if (shift >= digits.length) return `${digits}${'0'.repeat(shift - digits.length)}`;
  return `${digits.slice(0, shift)}.${digits.slice(shift)}`.replace(/\.?0+$/, '');
}

/** Reads a statement figure as written: brackets and a leading minus are negative; dashes and blanks are nothing. */
export function readAmount(text: string): string | null {
  const t = text.trim().replace(/[\s,]/g, '').replace(/^[^\d(\-.+]+/, '').replace(/[^\d)]+$/, (m) => (m.includes(')') ? ')' : ''));
  if (!t || /^[-–—]+$/.test(t)) return null;
  const bracketed = /^\(.*\)$/.test(t);
  const unwrapped = bracketed ? t.slice(1, -1) : t;
  const negative = bracketed || unwrapped.startsWith('-');
  const unsigned = unwrapped.replace(/^[+-]/, '');
  const digits = expandDecimal(unsigned);
  if (digits === null) return null;
  return negative && Number(digits) !== 0 ? `-${digits}` : digits;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const monthEnd = (y: number, m: number) => iso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());

/**
 * The period end a column heading names, or null when it is unclear. A year alone means the fiscal year ending in it.
 * Day-first and month-first dates are ambiguous, so only unambiguous forms are read.
 */
export function readPeriodEnd(heading: string, fiscalStartMonth: number, dateFormat?: 'DMY' | 'MDY' | string | null): string | null {
  const raw = heading.trim().toLowerCase();
  const h = raw.replace(/^(as\s+of|as\s+at|period\s+ended?|year\s+ended?|for\s+the\s+year\s+ended?)\s+/i, '').trim();
  if (/^\d{5}(\.\d+)?$/.test(h)) {
    const days = Math.floor(Number(h));
    if (days > 20000 && days < 80000) return new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10);
  }
  let m = h.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = h.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const n1 = Number(m[1]);
    const n2 = Number(m[2]);
    const year = Number(m[3]);
    if (n1 > 12 || n2 > 12) {
      const [day, month] = n1 > 12 ? [n1, n2] : [n2, n1];
      return iso(year, month, day);
    }
    if (n1 === n2) return iso(year, n1, n2);
    if (dateFormat === 'DMY' || dateFormat === 'en-GB' || dateFormat === 'DD/MM/YYYY') return iso(year, n2, n1);
    if (dateFormat === 'MDY' || dateFormat === 'en-US' || dateFormat === 'MM/DD/YYYY') return iso(year, n1, n2);
    // When ambiguous (both <= 12 and n1 !== n2) without explicit dateFormat, never silently guess
    return null;
  }
  m = h.match(/^(\d{1,2})[\s/-]+([a-z]{3})[a-z]*[\s/-]+(\d{4})$/);
  if (m && MONTHS.includes(m[2])) {
    return iso(Number(m[3]), MONTHS.indexOf(m[2]) + 1, Number(m[1]));
  }
  m = h.match(/^([a-z]{3})[a-z]*[\s]+(\d{1,2})[,\s]+(\d{4})$/);
  if (m && MONTHS.includes(m[1])) {
    return iso(Number(m[3]), MONTHS.indexOf(m[1]) + 1, Number(m[2]));
  }
  m = h.match(/^([a-z]{3})[a-z]*[\s'-]*(\d{2}|\d{4})$/);
  if (m && MONTHS.includes(m[1])) {
    const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    return monthEnd(year, MONTHS.indexOf(m[1]) + 1);
  }
  const endMonth = fiscalStartMonth === 1 ? 12 : fiscalStartMonth - 1;
  // A financial year written as a range (FY2021-22, 2021-2022, FY 21-22) ends in its second year, unless the year runs
  // January to December, when the range can only mean the first year.
  m = h.match(/^(?:fy|f\.y\.?|financial\s+year|fiscal\s+year|year)?\s*'?(\d{4}|\d{2})\s*[-–/]\s*'?(\d{4}|\d{2})$/);
  if (m) {
    const first = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
    const second = m[2].length === 2 ? Math.floor(first / 100) * 100 + Number(m[2]) : Number(m[2]);
    if (second !== first + 1 || !plausibleYear(first)) return null;
    return monthEnd(fiscalStartMonth === 1 ? first : second, endMonth);
  }
  // A year alone is the financial year ending in it. Only years a set of books can cover count, so an account code such
  // as 1001 is never a year; two digits need a prefix (FY22, '22), since a bare 22 is as likely a code or a count.
  m = h.match(/^(?:(?:fy|year|year ended|ye)\s*'?|')(\d{2})$/) ?? h.match(/^(?:fy|year|year ended|ye)?\s*'?(\d{4})$/);
  if (m) {
    const year = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
    return plausibleYear(year) ? monthEnd(year, endMonth) : null;
  }
  return null;
}

/** A year that books can be kept for: an account code (1001, 4000) is outside it. */
const plausibleYear = (y: number) => y >= 1950 && y <= 2150;

export const lineKey = (label: string) => label.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 160);
