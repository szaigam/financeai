import fs from 'node:fs';
import { readSheets, readAmount, readPeriodEnd } from '../apps/api/dist/src/modules/statements/spreadsheet.js';

const buf = fs.readFileSync('C:/Users/SYED/.gemini/antigravity/brain/a9b24f62-6d5c-4ad7-8cb6-13765e9a632e/.user_uploaded/media_1793862518891_44341468.xlsx');
const sheets = readSheets('FinAI_CA_Complete_Financial_Upload_Template.xlsx', buf.toString('base64'), 'base64');

console.log('Total sheets:', sheets.length);

const norm = (s) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function statementKind(name, rows, chosen = 'AUTO') {
  const cleanName = (name ?? '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
  const head = `${cleanName} ${rows.slice(0, 5).map((r) => r.join(' ')).join(' ')}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const body = rows.slice(0, 40).map((r) => (r.slice(0, 5).join(' ')).toLowerCase()).join('\n');

  // 1. Reference & Guide sheets
  if (/^(start here|instructions?|readme|guide|cover|company profile|data dictionary|about)\b/i.test(cleanName) ||
      /information\s*only|template\s*guide/i.test(cleanName)) {
    return 'REFERENCE';
  }

  // 2. Financial Statements by name
  if (/\b(balance sheet|financial position)\b/i.test(cleanName) || cleanName === 'bs') return 'BALANCE';
  if (/\b(cash\s*flow|cfs)\b/i.test(cleanName) || cleanName === 'cf') return 'CASH_FLOW';
  if (/\b(income statement|profit\s*(and|&)?\s*loss|p\s*&?\s*l|operations|comprehensive income|revenue)\b/i.test(cleanName) || cleanName === 'pl' || cleanName === 'is') return 'INCOME';

  // 3. Known Supporting Schedules & Subledgers by name
  if (/^(ap\s*invoices?|ar\s*invoices?|purchase\s*orders?|sales\s*register|fixed\s*assets?|inventory|expenses?|tax\s*register|payroll|debt\s*schedule|budget|forecast\s*assumptions?|capex\s*projects?|project\s*accounting|fx\s*rates?|intercompany|shareholding|market\s*data|comparable\s*companies|precedent\s*transactions?|deal\s*data|merger\s*assumptions?|credit\s*risk|operational\s*risk|audit\s*evidence|fx\s*exposure|close\s*checklist|recurring\s*journals?|coa|chart\s*of\s*accounts?|general\s*ledger|journal\s*entries|payments?|bank\s*transactions?)/i.test(cleanName)) {
    return 'SCHEDULE';
  }

  // 4. Statement detection by header content
  if (/balance sheet|statement of financial position/.test(head)) return 'BALANCE';
  if (/cash\s*flow statement|statement of cash flows/.test(head)) return 'CASH_FLOW';
  if (/income statement|statement of profit|profit and loss/.test(head)) return 'INCOME';

  // 5. Statement detection by body lines
  if (/total assets|total liabilities|shareholders?\s*equity|total equity/.test(body)) return 'BALANCE';
  if (/net cash|cash generated|cash used|operating activities/.test(body)) return 'CASH_FLOW';
  if (/revenue|turnover|cost of goods sold|gross profit|operating profit|net income|net profit/.test(body)) return 'INCOME';

  // 6. User explicit choice
  if (chosen !== 'AUTO' && chosen !== 'TRIAL_BALANCE') return chosen;

  return 'SCHEDULE';
}

function readTrialBalance(sheetName, table, entity) {
  const isExplicitTb = /trial[_\s]*balance|\btb\b/i.test(sheetName);
  const isNonTbSchedule = /^(recurring|bank|payment|invoice|journal|register|ledger|gl\b|general[_\s]*ledger|audit|checklist|inventory|fixed[_\s]*asset|asset|tax|payroll|debt|budget|capex|project[_\s]*acct|fx|intercompany|shareholding|market|comparable|precedent|deal|merger|credit|operational|dict|start|cover|profile|guide)/i.test(sheetName);
  if (isNonTbSchedule && !isExplicitTb) return null;

  const headerRow = table.slice(0, 15).findIndex((r) => {
    const cells = r.map((c) => norm(c));
    const hasDebit = cells.some((c) => c.includes('debit') || c.split(' ').includes('dr'));
    const hasCredit = cells.some((c) => c.includes('credit') || c.split(' ').includes('cr'));
    return hasDebit && hasCredit;
  });
  if (headerRow < 0) return null;

  const header = table[headerRow].map((h) => norm(h));
  const find = (matcher, not = []) => header.findIndex((h, i) => !not.includes(i) && matcher(h));

  let debit = find((h) => h.includes('closing') && (h.includes('debit') || h.split(' ').includes('dr')));
  if (debit < 0) debit = find((h) => !h.includes('opening') && !h.includes('movement') && (h.includes('debit') || h.split(' ').includes('dr')));
  if (debit < 0) debit = find((h) => h.includes('debit') || h.split(' ').includes('dr'));

  let credit = find((h) => h.includes('closing') && (h.includes('credit') || h.split(' ').includes('cr')), [debit]);
  if (credit < 0) credit = find((h) => !h.includes('opening') && !h.includes('movement') && (h.includes('credit') || h.split(' ').includes('cr')), [debit]);
  if (credit < 0) credit = find((h) => h.includes('credit') || h.split(' ').includes('cr'), [debit]);

  const code = find((h) => h.includes('account code') || h.includes('acct code') || h.split(' ').includes('code') || h.includes('a c') || h.includes('account no') || h.includes('number'), [debit, credit]);
  const name = find((h) => h.includes('account name') || h.includes('particular') || h.includes('description') || h.includes('ledger') || h.split(' ').includes('name') || h.includes('head'), [debit, credit, code]);
  let period = find((h) => h.includes('period end') || h.includes('as of date') || h.includes('as at date'));
  if (period < 0) period = find((h) => !h.includes('start') && (h.includes('fiscal period') || h.includes('period') || h.includes('date') || h.includes('fy')), [debit, credit, code, name]);
  const currency = find((h) => h.includes('currency') || h.includes('ccy') || h.includes('curr'), [debit, credit, code, name, period]);

  if ((code < 0 && name < 0) || debit < 0 || credit < 0) return null;

  const rows = table.slice(headerRow + 1).map((r) => ({
    label: [code >= 0 ? (r[code] ?? '').trim() : '', name >= 0 ? (r[name] ?? '').trim() : ''].filter(Boolean).join(' '),
    debit: readAmount(r[debit] ?? '') ?? '0',
    credit: readAmount(r[credit] ?? '') ?? '0',
    period: period >= 0 ? (r[period] ?? '').trim() : '',
    currency: currency >= 0 ? (r[currency] ?? '').trim().toUpperCase() : '',
  })).filter((r) => r.label && !/^total\b/i.test(r.label) && !/^\S+\s+total\b/i.test(r.label));

  const periods = [...new Set(rows.map((r) => r.period))];
  const headings = periods.map((p) => {
    const pEnd = p ? readPeriodEnd(p, entity.fiscal_year_start_month) : null;
    return { heading: (p || 'Trial balance').slice(0, 64), period_end: pEnd ?? (/^\d{4}-\d{2}-\d{2}$/.test(p) ? p : null) };
  });

  return {
    headings,
    lines: rows.map((r) => ({ label: r.label, amounts: [String(Number(r.debit) - Number(r.credit))] })),
    rawRows: rows,
  };
}

const entity = { fiscal_year_start_month: 4, functional_currency: 'INR' };

function readStatement(table, entity) {
  const norm = (s) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const headerRowIdx = table.slice(0, 10).findIndex((r) => {
    const cells = r.map(norm);
    return (cells.includes('line item') || cells.includes('line') || cells.includes('particulars') || cells.includes('account name')) &&
           (cells.includes('amount') || cells.includes('balance') || cells.includes('value') || cells.includes('net amount'));
  });

  if (headerRowIdx >= 0) {
    const header = table[headerRowIdx].map(norm);
    const lineCol = header.findIndex((h) => h === 'line item' || h === 'particulars' || h === 'account name' || h === 'line' || h === 'item');
    const amountCol = header.findIndex((h) => h === 'amount' || h === 'balance' || h === 'value' || h === 'net amount');
    const codeCol = header.findIndex((h) => h === 'account code' || h === 'code');
    const periodCol = header.findIndex((h) => h === 'period end' || h === 'as of date' || h === 'as at date' || h === 'fiscal period' || h === 'period' || h === 'date');

    const periods = [...new Set(table.slice(headerRowIdx + 1).map((r) => periodCol >= 0 ? (r[periodCol] ?? '').trim() : 'Current Period').filter(Boolean))];
    if (!periods.length) periods.push('Current Period');

    const headings = periods.map((p) => {
      const pEnd = p ? readPeriodEnd(p, entity.fiscal_year_start_month) : null;
      return { heading: p.slice(0, 64), period_end: pEnd ?? (/^\d{4}-\d{2}-\d{2}$/.test(p) ? p : null) };
    });

    const linesMap = new Map();
    for (const r of table.slice(headerRowIdx + 1)) {
      const label = [codeCol >= 0 ? (r[codeCol] ?? '').trim() : '', lineCol >= 0 ? (r[lineCol] ?? '').trim() : ''].filter(Boolean).join(' ');
      if (!label) continue;
      const amount = readAmount(r[amountCol] ?? '');
      const periodVal = periodCol >= 0 ? (r[periodCol] ?? '').trim() : periods[0];
      const pIdx = periods.indexOf(periodVal);
      if (!linesMap.has(label)) {
        linesMap.set(label, periods.map(() => null));
      }
      if (pIdx >= 0) {
        linesMap.get(label)[pIdx] = amount;
      }
    }

    return {
      headings,
      lines: [...linesMap.entries()].map(([label, amounts]) => ({ label, amounts })),
    };
  }

  // Classic matrix layout
  const width = Math.max(0, ...table.map((r) => r.length));
  const figures = (col) => table.filter((r) => readAmount(r[col] ?? '') !== null).length;
  const valueColumns = Array.from({ length: width }, (_, c) => c).filter((c) => c > 0 && figures(c) > 0).slice(0, 24);
  if (!valueColumns.length) throw new Error('No column of figures was found.');
  const headerRow = table.findIndex((r) => valueColumns.some((c) => (r[c] ?? '').trim() !== '' && (readAmount(r[c]) === null || readPeriodEnd(r[c], entity.fiscal_year_start_month) !== null)));
  const header = headerRow >= 0 ? table[headerRow] : [];
  const headings = valueColumns.map((c) => {
    const heading = String(header[c] ?? `Column ${c + 1}`).slice(0, 64);
    return { heading, period_end: readPeriodEnd(heading, entity.fiscal_year_start_month) };
  });
  const lines = table.slice(headerRow + 1).map((r) => ({ label: (r[0] ?? '').trim(), amounts: valueColumns.map((c) => readAmount(r[c] ?? '')) }))
    .filter((l) => l.label && l.amounts.some((a) => a !== null));
  return { headings, lines };
}

console.log('\n--- TESTING STATEMENT PARSING ---');
for (const name of ['Income_Statement', 'Balance_Sheet', 'Cash_Flow']) {
  const s = sheets.find(x => x.name === name);
  const parsed = readStatement(s.rows, entity);
  console.log(`[${name}] Headings:`, parsed.headings, 'Lines count:', parsed.lines.length, 'Sample:', parsed.lines[0]);
}

for (const s of sheets) {
  const trial = readTrialBalance(s.name, s.rows, entity);
  if (trial) {
    console.log(`[TRIAL_BALANCE] ${s.name}: ${trial.lines.length} lines, headings:`, trial.headings, 'sample:', trial.lines[0]);
  } else {
    const kind = statementKind(s.name, s.rows);
    console.log(`[${kind}] ${s.name}: rows=${s.rows.length}`);
  }
}
