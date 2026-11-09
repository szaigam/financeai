/** Values are exported exactly as the API returned them. A leading quote stops spreadsheet formula injection. */
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const cell = (value: string | number | null | undefined) => {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-\d+(\.\d+)?$/.test(text))) text = `'${text}`;
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const blob = new Blob([`﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

export const DATE_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'] as const;

function splitRow(row: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === '"' && quoted && row[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) { cells.push(cell); cell = ''; } else cell += c;
  }
  cells.push(cell);
  return cells.map((v) => v.trim());
}

function toIsoDate(value: string, format: string): string | null {
  const parts = value.split(/[/.-]/);
  if (parts.length !== 3) return null;
  const [y, m, d] = format === 'YYYY-MM-DD' ? parts : format === 'DD/MM/YYYY' ? [parts[2], parts[1], parts[0]] : [parts[2], parts[0], parts[1]];
  const iso = `${y.padStart(4, '0')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && Number(m) <= 12 && Number(d) <= 31 ? iso : null;
}

const money = (value: string) => value.replace(/[,\s]/g, '').replace(/^\((.*)\)$/, '-$1');

/** Reads a bank CSV by its header names. Amounts stay strings, so nothing passes through a float. */
export function parseStatementCsv(text: string, format: string) {
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim()).map(splitRow);
  if (rows.length < 2) return { lines: [], error: 'The file has no statement lines.' };
  const header = rows[0].map((h) => h.toLowerCase());
  const find = (...names: string[]) => header.findIndex((h) => names.some((n) => h.includes(n)));
  const date = find('date');
  const description = find('description', 'details', 'narrative', 'memo', 'particulars');
  const reference = find('reference', 'ref');
  const amount = find('amount');
  const debit = find('debit', 'withdrawal', 'money out');
  const credit = find('credit', 'deposit', 'money in');
  if (date < 0 || description < 0 || (amount < 0 && (debit < 0 || credit < 0))) {
    return { lines: [], error: 'The header needs date, description, and amount or debit and credit columns.' };
  }
  const lines = [];
  for (const [index, row] of rows.slice(1).entries()) {
    const iso = toIsoDate(row[date] ?? '', format);
    if (!iso) return { lines: [], error: `Row ${index + 2}: "${row[date]}" is not a ${format} date.` };
    const out = debit >= 0 ? money(row[debit] ?? '') : '';
    const value = amount >= 0 ? money(row[amount] ?? '') : out && out !== '0' ? `-${out.replace('-', '')}` : money(row[credit] ?? '');
    if (!/^-?\d{1,15}(\.\d{1,4})?$/.test(value)) return { lines: [], error: `Row ${index + 2}: "${value}" is not an amount.` };
    lines.push({ date: iso, description: (row[description] || 'Statement line').slice(0, 255), reference: reference >= 0 ? row[reference] || null : null, amount: value });
  }
  return { lines, error: null };
}
