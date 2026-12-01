/**
 * Reads the older Excel format (.xls, BIFF8 inside an OLE2 compound file) into rows of text, the same shape the .xlsx
 * reader gives: numbers as plain decimal strings, dates as Excel serial numbers, text as written. Formulas give their
 * last calculated value. Many systems save a web page or a tab-separated file with an .xls name; those are read too.
 */
import type { ParsedSheet } from './spreadsheet.js';

const END_OF_CHAIN = 0xfffffffe;
const FREE = 0xffffffff;
const MAX_SECTORS = 4_000_000;

function compoundFile(buf: Buffer) {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1) throw new Error('This is not an Excel 97-2003 workbook.');
  const sectorSize = 1 << buf.readUInt16LE(0x1e);
  const miniSize = 1 << buf.readUInt16LE(0x20);
  const firstDir = buf.readUInt32LE(0x30);
  const cutoff = buf.readUInt32LE(0x38);
  const firstMiniFat = buf.readUInt32LE(0x3c);
  let difatNext = buf.readUInt32LE(0x44);
  const offset = (n: number) => (n + 1) * sectorSize;
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) { const s = buf.readUInt32LE(0x4c + i * 4); if (s !== FREE && s !== END_OF_CHAIN) fatSectors.push(s); }
  for (let guard = 0; difatNext !== END_OF_CHAIN && difatNext !== FREE && guard < 10_000; guard++) {
    const at = offset(difatNext);
    const per = sectorSize / 4 - 1;
    for (let i = 0; i < per; i++) { const s = buf.readUInt32LE(at + i * 4); if (s !== FREE && s !== END_OF_CHAIN) fatSectors.push(s); }
    difatNext = buf.readUInt32LE(at + per * 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) for (let i = 0; i < sectorSize / 4; i++) { const at = offset(s) + i * 4; fat.push(at + 4 <= buf.length ? buf.readUInt32LE(at) : FREE); }
  const chain = (start: number, table: number[]) => {
    const out: number[] = [];
    for (let s = start; s !== END_OF_CHAIN && s !== FREE && s < table.length; s = table[s]) {
      out.push(s);
      if (out.length > MAX_SECTORS) throw new Error('The workbook is damaged.');
    }
    return out;
  };
  const read = (start: number, size: number) => Buffer.concat(chain(start, fat).map((s) => buf.subarray(offset(s), offset(s) + sectorSize))).subarray(0, size);
  const dir = read(firstDir, chain(firstDir, fat).length * sectorSize);
  const entries: { name: string; type: number; start: number; size: number }[] = [];
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const len = dir.readUInt16LE(at + 0x40);
    entries.push({ name: dir.toString('utf16le', at, at + Math.max(0, len - 2)), type: dir[at + 0x42], start: dir.readUInt32LE(at + 0x74), size: dir.readUInt32LE(at + 0x78) });
  }
  const root = entries.find((e) => e.type === 5);
  const miniStream = root ? read(root.start, root.size) : Buffer.alloc(0);
  const miniFatBytes = firstMiniFat !== END_OF_CHAIN ? read(firstMiniFat, chain(firstMiniFat, fat).length * sectorSize) : Buffer.alloc(0);
  const miniFat: number[] = [];
  for (let at = 0; at + 4 <= miniFatBytes.length; at += 4) miniFat.push(miniFatBytes.readUInt32LE(at));
  return (name: string) => {
    const e = entries.find((x) => x.type === 2 && x.name.toLowerCase() === name.toLowerCase());
    if (!e) return null;
    if (e.size >= cutoff) return read(e.start, e.size);
    return Buffer.concat(chain(e.start, miniFat).map((s) => miniStream.subarray(s * miniSize, (s + 1) * miniSize))).subarray(0, e.size);
  };
}

interface Record { type: number; data: Buffer; at: number }

function records(stream: Buffer, from = 0): Record[] {
  const out: Record[] = [];
  for (let at = from; at + 4 <= stream.length;) {
    const type = stream.readUInt16LE(at);
    const len = stream.readUInt16LE(at + 2);
    out.push({ type, data: stream.subarray(at + 4, at + 4 + len), at });
    at += 4 + len;
  }
  return out;
}

/** Reads strings that may run across CONTINUE records; at each new record a string resumes with a fresh flags byte. */
class Reader {
  private part = 0;
  private pos = 0;
  constructor(private parts: Buffer[]) {}
  private ensure() { while (this.part < this.parts.length && this.pos >= this.parts[this.part].length) { this.part++; this.pos = 0; } }
  u8() { this.ensure(); return this.parts[this.part]?.[this.pos++] ?? 0; }
  u16() { return this.u8() | (this.u8() << 8); }
  u32() { return (this.u16() | (this.u16() << 16)) >>> 0; }
  skip(n: number) { for (let i = 0; i < n; i++) this.u8(); }
  done() { this.ensure(); return this.part >= this.parts.length; }
  chars(count: number, wide: boolean) {
    let s = '';
    let w = wide;
    for (let i = 0; i < count; i++) {
      if (this.pos >= (this.parts[this.part]?.length ?? 0)) { this.ensure(); if (this.done()) break; w = (this.u8() & 1) === 1; }
      s += String.fromCharCode(w ? this.u16() : this.u8());
    }
    return s;
  }
}

function sharedStrings(sst: Record, continues: Record[]): string[] {
  const r = new Reader([sst.data, ...continues.map((c) => c.data)]);
  r.u32();
  const unique = r.u32();
  const out: string[] = [];
  for (let i = 0; i < unique && !r.done(); i++) {
    const cch = r.u16();
    const flags = r.u8();
    const runs = flags & 0x08 ? r.u16() : 0;
    const ext = flags & 0x04 ? r.u32() : 0;
    out.push(r.chars(cch, (flags & 1) === 1));
    r.skip(runs * 4 + ext);
  }
  return out;
}

function shortString(data: Buffer, at: number, lengthBytes: 1 | 2) {
  const cch = lengthBytes === 1 ? data[at] : data.readUInt16LE(at);
  const flags = data[at + lengthBytes];
  const start = at + lengthBytes + 1;
  return flags & 1 ? data.toString('utf16le', start, start + cch * 2) : data.toString('latin1', start, start + cch);
}

function rk(value: number) {
  let n: number;
  if (value & 0x02) n = value >> 2;
  else { const b = Buffer.alloc(8); b.writeUInt32LE(0, 0); b.writeUInt32LE((value & 0xfffffffc) >>> 0, 4); n = b.readDoubleLE(0); }
  return value & 0x01 ? n / 100 : n;
}

const num = (n: number) => String(n);

function readBiff(buffer: Buffer): ParsedSheet[] {
  const open = compoundFile(buffer);
  const stream = open('Workbook') ?? open('Book');
  if (!stream) throw new Error('The workbook has no worksheet data.');
  const globals = records(stream);
  const sheets: { name: string; pos: number; hidden: boolean }[] = [];
  let sst: string[] = [];
  for (let i = 0; i < globals.length; i++) {
    const rec = globals[i];
    if (rec.type === 0x0085) {
      const kind = rec.data[5];
      if (kind === 0) sheets.push({ pos: rec.data.readUInt32LE(0), hidden: rec.data[4] !== 0, name: shortString(rec.data, 6, 1) });
    } else if (rec.type === 0x00fc) {
      const cont: Record[] = [];
      for (let j = i + 1; j < globals.length && globals[j].type === 0x003c; j++) cont.push(globals[j]);
      sst = sharedStrings(rec, cont);
    } else if (rec.type === 0x000a) break;
  }
  const out: ParsedSheet[] = [];
  for (const sheet of sheets) {
    const grid: string[][] = [];
    const put = (row: number, col: number, v: string) => {
      grid[row] ??= [];
      grid[row][col] = v;
    };
    let pendingFormula: { row: number; col: number } | null = null;
    for (const rec of records(stream, sheet.pos).slice(1)) {
      const d = rec.data;
      if (rec.type === 0x000a) break;
      if (rec.type === 0x00fd) put(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? '');
      else if (rec.type === 0x0203) put(d.readUInt16LE(0), d.readUInt16LE(2), num(d.readDoubleLE(6)));
      else if (rec.type === 0x027e) put(d.readUInt16LE(0), d.readUInt16LE(2), num(rk(d.readInt32LE(6))));
      else if (rec.type === 0x00bd) {
        const row = d.readUInt16LE(0);
        const first = d.readUInt16LE(2);
        const last = d.readUInt16LE(d.length - 2);
        for (let c = first; c <= last; c++) put(row, c, num(rk(d.readInt32LE(4 + (c - first) * 6 + 2))));
      } else if (rec.type === 0x0204) put(d.readUInt16LE(0), d.readUInt16LE(2), shortString(d, 6, 2));
      else if (rec.type === 0x0205) put(d.readUInt16LE(0), d.readUInt16LE(2), d[7] ? '' : d[6] ? 'TRUE' : 'FALSE');
      else if (rec.type === 0x0006) {
        const row = d.readUInt16LE(0);
        const col = d.readUInt16LE(2);
        if (d.readUInt16LE(12) === 0xffff) {
          if (d[6] === 0) pendingFormula = { row, col };
          else if (d[6] === 1) put(row, col, d[8] ? 'TRUE' : 'FALSE');
        } else put(row, col, num(d.readDoubleLE(6)));
      } else if (rec.type === 0x0207 && pendingFormula) {
        put(pendingFormula.row, pendingFormula.col, shortString(d, 0, 2));
        pendingFormula = null;
      }
    }
    const rows = Array.from(grid, (r) => Array.from(r ?? [], (c) => c ?? '')).filter((r) => r.some((c) => c.trim() !== ''));
    if (rows.length) out.push({ name: sheet.name, rows, hidden: sheet.hidden });
  }
  if (!out.length) throw new Error('The workbook has no worksheet with data.');
  return out;
}

const decodeEntities = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

/** A web page saved with an .xls name: each table becomes a sheet. */
function readHtmlTables(text: string, name: string): ParsedSheet[] {
  const tables = [...text.matchAll(/<table[\s\S]*?<\/table>/gi)].map((m) => m[0]);
  return tables.map((t, i) => ({
    name: tables.length > 1 ? `${name} ${i + 1}` : name,
    rows: [...t.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((r) => [...r[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map((c) => decodeEntities(c[1].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).trim())).filter((r) => r.some((c) => c)),
    hidden: false,
  })).filter((s) => s.rows.length);
}

/**
 * Every worksheet of an .xls file, or which other format the file really is (an .xlsx renamed, or delimited text),
 * for the caller to read as that.
 */
export function readXlsSheets(buffer: Buffer, name: string): ParsedSheet[] | 'xlsx' | 'text' {
  if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) return 'xlsx';
  if (buffer.length >= 8 && buffer.readUInt32LE(0) === 0xe011cfd0) return readBiff(buffer);
  const head = buffer.subarray(0, 2048).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<') && /<table/i.test(buffer.toString('utf8'))) {
    const sheets = readHtmlTables(buffer.toString('utf8'), name);
    if (!sheets.length) throw new Error('The file has no table to read.');
    return sheets;
  }
  return 'text';
}
