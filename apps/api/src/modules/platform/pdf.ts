import type { Sheet } from './files.js';

/**
 * A plain PDF of tables: each sheet as a titled table, landscape A4, in the PDF standard fonts (no font files, no
 * dependency). Text in the standard fonts is Latin-1, so a character outside it (a currency symbol such as ₹) is written as
 * its code point in brackets rather than dropped; amounts are exported with the currency code, not a symbol.
 */
const PAGE_W = 842;
const PAGE_H = 595;
const MARGIN = 36;
const LINE = 11;
const SIZE = 8;

const latin1 = (text: string) => [...text].map((c) => (c.charCodeAt(0) <= 255 ? c : `[U+${c.codePointAt(0)!.toString(16).toUpperCase()}]`)).join('');
const escapePdf = (text: string) => latin1(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const cell = (v: unknown) => (v === null || v === undefined ? '' : String(v));
/** Average Helvetica width at 8pt, for laying out columns. */
const width = (text: string) => text.length * SIZE * 0.5;

export function toPdf(title: string, sheets: Sheet[]): Buffer {
  const pages: string[] = [];
  let ops: string[] = [];
  let y = PAGE_H - MARGIN;
  const newPage = () => { if (ops.length) pages.push(ops.join('\n')); ops = []; y = PAGE_H - MARGIN; };
  const text = (x: number, s: string, font = 'F1', size = SIZE) => ops.push(`BT /${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${escapePdf(s)}) Tj ET`);
  const room = (lines: number) => { if (y - lines * LINE < MARGIN) newPage(); };

  text(MARGIN, title, 'F2', 13);
  y -= LINE * 2;
  for (const sheet of sheets) {
    room(4);
    text(MARGIN, sheet.name, 'F2', 10);
    y -= LINE * 1.5;
    const rows = sheet.rows.map((r) => r.map(cell));
    const cols = Math.max(0, ...rows.map((r) => r.length));
    // Column widths from the longest value, scaled to fit the page; long text is cut with an ellipsis.
    const natural = Array.from({ length: cols }, (_, i) => Math.min(260, Math.max(30, ...rows.map((r) => width(r[i] ?? '')))) + 8);
    const scale = Math.min(1, (PAGE_W - MARGIN * 2) / natural.reduce((a, b) => a + b, 0));
    const widths = natural.map((w) => w * scale);
    rows.forEach((r, n) => {
      room(1);
      let x = MARGIN;
      r.forEach((v, i) => {
        const max = Math.floor((widths[i] - 4) / (SIZE * 0.5));
        const shown = v.length > max ? `${v.slice(0, Math.max(1, max - 1))}…` : v;
        // Numbers align right in their column.
        const right = /^\(?-?[\d,]+(\.\d+)?\)?%?$/.test(v);
        text(right ? x + widths[i] - 4 - width(shown) : x, shown, n === 0 ? 'F2' : 'F1');
        x += widths[i];
      });
      y -= LINE;
    });
    y -= LINE;
  }
  newPage();

  // Objects: catalogue, page tree, two fonts, then a page and its content stream for each page.
  const objects: string[] = [];
  const kids: number[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  let next = 5;
  for (const content of pages) {
    const pageNo = next++;
    const streamNo = next++;
    kids.push(pageNo);
    objects[pageNo] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamNo} 0 R >>`;
    const body = Buffer.from(content, 'latin1');
    objects[streamNo] = `<< /Length ${body.length} >>\nstream\n${content}\nendstream`;
  }
  objects[2] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  for (let i = 1; i < objects.length; i++) {
    offsets[i] = Buffer.byteLength(out, 'latin1');
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
