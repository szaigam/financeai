import { type Queryable, timestamp } from '../../db/db.js';
import type { Actor } from '../../auth/auth.js';
import { type ParsedSheet, readAmount } from './spreadsheet.js';

/**
 * Supporting schedules in an uploaded workbook (bills, invoices, bank lines, fixed assets, borrowings, budget, risks)
 * become records in the company's subledgers. Only what a sheet states is used: a row missing something the record
 * needs is skipped and reported, never filled in. Records are created as drafts where the module has an approval
 * step, so they go through the same checks as records entered on screen. Company settings, close evidence, bank
 * accounts and asset classes are never created or changed from a workbook.
 */

const norm = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function getColIndex(header: string[], keys: string[]): number {
  for (const k of keys) {
    const idx = header.findIndex((h) => h === k);
    if (idx >= 0) return idx;
  }
  for (const k of keys) {
    const idx = header.findIndex((h) => h.startsWith(k));
    if (idx >= 0) return idx;
  }
  for (const k of keys) {
    const idx = header.findIndex((h) => h.includes(k) && !h.startsWith('source'));
    if (idx >= 0) return idx;
  }
  return -1;
}

/** A date as YYYY-MM-DD from an ISO date or a spreadsheet serial number; null for anything else. */
function readDate(text: string | undefined): string | null {
  const t = (text ?? '').trim();
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00Z`);
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${iso[1]}-${iso[2]}-${iso[3]}` ? null : `${iso[1]}-${iso[2]}-${iso[3]}`;
  }
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const days = Math.floor(Number(t));
    if (days > 20000 && days < 80000) return new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10);
  }
  return null;
}

const cell = (r: string[], col: number) => (col >= 0 ? (r[col] ?? '').trim() : '');
const positive = (text: string) => {
  const v = readAmount(text);
  return v && !v.startsWith('-') && Number(v) > 0 ? v : null;
};
/** Decimal strings added without passing through a float. */
const addDecimal = (a: string, b: string) => {
  const scale = (s: string) => { const [i, f = ''] = s.split('.'); return BigInt(i) * 10000n + BigInt((f + '0000').slice(0, 4)); };
  const total = scale(a) + scale(b);
  return `${total / 10000n}.${String(total % 10000n).padStart(4, '0')}`;
};

export interface SubledgerSyncResult {
  syncedSchedules: string[];
  apInvoices: number;
  arInvoices: number;
  bankTransactions: number;
  fixedAssets: number;
  debtFacilities: number;
  budgetLines: number;
  risks: number;
  /** Rows and sheets that were not imported, and why. */
  notes: string[];
}

export async function syncWorkbookSubledgers(tx: Queryable, actor: Actor, entityId: string, sheets: ParsedSheet[]): Promise<SubledgerSyncResult> {
  const result: SubledgerSyncResult = {
    syncedSchedules: [], apInvoices: 0, arInvoices: 0, bankTransactions: 0, fixedAssets: 0, debtFacilities: 0, budgetLines: 0, risks: 0, notes: [],
  };
  const note = (sheet: string, row: number | null, why: string) => {
    if (result.notes.length < 200) result.notes.push(`${sheet}${row === null ? '' : ` row ${row}`}: ${why}`);
  };
  const [entity] = await tx.query('SELECT functional_currency FROM legal_entities WHERE id = ?', [entityId]);
  // Where a schedule gives no currency, its amounts are read in the company's functional currency, and that is said.
  const currencyOf = async (sheet: string, row: number, given: string) => {
    if (!given) return entity.functional_currency as string;
    const code = given.toUpperCase().slice(0, 3);
    if (!(await tx.query('SELECT code FROM currencies WHERE code = ?', [code])).length) { note(sheet, row, `unknown currency ${given}`); return null; }
    return code;
  };

  const accounts = await tx.query(
    'SELECT a.id, a.code, s.code AS subtype, s.statement FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ?',
    [actor.tenantId],
  );
  const accountByCode = new Map<string, any>(accounts.map((a: any) => [a.code, a]));

  for (const s of sheets) {
    if (/company[_\s]*profile/i.test(s.name)) note(s.name, null, 'company settings are not changed from a workbook; edit them under Client Companies');
    if (/^(close[_\s]*checklist|month[_\s]*end[_\s]*close|financial[_\s]*close)$/i.test(s.name)) note(s.name, null, 'close tasks need evidence from a person; they are not created from a workbook');
    if (/^(deal[_\s]*data|deals?|m&a)$/i.test(s.name)) note(s.name, null, 'deals are not imported from a workbook; add them under Deal Management');
  }

  // Parties: an existing customer or supplier by code, or a new one with only what the row gives.
  const partyMap = new Map<string, string>(
    (await tx.query('SELECT id, code, ledger_code FROM parties WHERE tenant_id = ?', [actor.tenantId])).map((p: any) => [`${p.ledger_code}|${p.code}`, p.id]),
  );
  const partyFor = async (ledger: 'AP' | 'AR', code: string, name: string, currency: string) => {
    const key = `${ledger}|${code}`;
    if (partyMap.has(key)) return partyMap.get(key)!;
    const id = crypto.randomUUID();
    await tx.run(
      'INSERT INTO parties (id, tenant_id, ledger_code, code, name, currency, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
      [id, actor.tenantId, ledger, code.slice(0, 32), name.slice(0, 160), currency, timestamp()],
    );
    partyMap.set(key, id);
    return id;
  };

  const documents = async (sheet: ParsedSheet, ledger: 'AP' | 'AR') => {
    const type = ledger === 'AP' ? 'PURCHASE_BILL' : 'SALES_INVOICE';
    const h = sheet.rows[0].map(norm);
    const partyCode = getColIndex(h, ledger === 'AP' ? ['vendor id', 'supplier id', 'party id', 'vendor code'] : ['customer id', 'client id', 'party id', 'customer code']);
    const partyName = getColIndex(h, ledger === 'AP' ? ['vendor name', 'supplier name', 'party name', 'vendor', 'supplier'] : ['customer name', 'client name', 'party name', 'customer', 'client']);
    const numberCol = getColIndex(h, ['invoice id', 'invoice number', 'invoice no', 'bill id', 'bill no', 'document number', 'reference']);
    const dateCol = getColIndex(h, ['invoice date', 'bill date', 'document date', 'date']);
    const dueCol = getColIndex(h, ['due date', 'due']);
    const netCol = getColIndex(h, ['invoice net', 'net amount', 'taxable value', 'base amount', 'amount']);
    const taxCol = getColIndex(h, ['tax amount', 'gst amount', 'vat amount', 'tax']);
    const currCol = getColIndex(h, ['currency', 'ccy']);
    const accCol = getColIndex(h, ['account code', 'gl account', ledger === 'AP' ? 'expense account' : 'revenue account']);
    const existing = new Set((await tx.query('SELECT number FROM documents WHERE entity_id = ? AND type_code = ?', [entityId, type])).map((d: any) => d.number));
    let count = 0;
    for (const [i, r] of sheet.rows.slice(1).entries()) {
      const row = i + 2;
      const number = cell(r, numberCol);
      if (!number) continue;
      if (existing.has(number)) { note(sheet.name, row, `${number} is already recorded`); continue; }
      const code = cell(r, partyCode);
      const name = cell(r, partyName) || code;
      const date = readDate(r[dateCol]);
      const due = dueCol >= 0 ? readDate(r[dueCol]) : null;
      const net = positive(cell(r, netCol));
      const tax = taxCol >= 0 && cell(r, taxCol) ? readAmount(cell(r, taxCol)) : '0';
      const account = accountByCode.get(cell(r, accCol));
      const missing = [!code && 'party code', !date && 'date', !due && 'due date', !net && 'amount', tax === null && 'readable tax', !account && 'known account code'].filter(Boolean);
      if (missing.length) { note(sheet.name, row, `skipped, needs ${missing.join(', ')}`); continue; }
      const currency = await currencyOf(sheet.name, row, cell(r, currCol));
      if (!currency) continue;
      if (currency !== entity.functional_currency) { note(sheet.name, row, `skipped, ${currency} needs an exchange rate; enter it on screen`); continue; }
      const total = addDecimal(net!, tax!.replace('-', ''));
      const id = crypto.randomUUID();
      const now = timestamp();
      // A draft: someone reviews and submits it, so it is posted through the subledger's own checks.
      await tx.run(
        `INSERT INTO documents (id, tenant_id, entity_id, party_id, type_code, number, document_date, due_date, reference, narration, currency, exchange_rate, total, base_total, status, created_by, created_at, updated_at, tax_inclusive, net_total, tax_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'DRAFT', ?, ?, ?, 0, ?, ?)`,
        [id, actor.tenantId, entityId, await partyFor(ledger, code, name, currency), type, number.slice(0, 32), date, due, number.slice(0, 64),
          `${ledger === 'AP' ? 'Bill' : 'Invoice'} ${number} from uploaded workbook`.slice(0, 500), currency, total, total, actor.id, now, now, net, tax!.replace('-', '')],
      );
      await tx.run(
        `INSERT INTO document_lines (id, document_id, line_no, account_id, description, quantity, unit_price, amount, tax_percent, tax_amount, base_amount, base_tax_amount)
         VALUES (?, ?, 1, ?, ?, 1, ?, ?, 0, ?, ?, ?)`,
        [crypto.randomUUID(), id, account.id, `${name}`.slice(0, 255), net, net, tax!.replace('-', ''), net, tax!.replace('-', '')],
      );
      existing.add(number);
      count++;
    }
    return count;
  };

  const apSheet = sheets.find((s) => /^(ap[_\s]*invoices?|vendor[_\s]*bills?|purchase[_\s]*register)$/i.test(s.name));
  if (apSheet && apSheet.rows.length > 1) { result.apInvoices = await documents(apSheet, 'AP'); result.syncedSchedules.push(apSheet.name); }
  const arSheet = sheets.find((s) => /^(ar[_\s]*invoices?|sales[_\s]*invoices?|sales[_\s]*register)$/i.test(s.name));
  if (arSheet && arSheet.rows.length > 1) { result.arInvoices = await documents(arSheet, 'AR'); result.syncedSchedules.push(arSheet.name); }

  // Bank lines go to the company's bank account; with none, or more than one, the person chooses on screen.
  const bankSheet = sheets.find((s) => /^(bank[_\s]*transactions?|bank[_\s]*statement)$/i.test(s.name));
  if (bankSheet && bankSheet.rows.length > 1) {
    const banks = await tx.query('SELECT id FROM bank_accounts WHERE entity_id = ? AND is_active = 1', [entityId]);
    if (banks.length !== 1) {
      note(bankSheet.name, null, banks.length ? 'the company has several bank accounts; import the statement under Banking for the right one' : 'the company has no bank account; add one under Banking, then import the statement there');
    } else {
      const h = bankSheet.rows[0].map(norm);
      const dateCol = getColIndex(h, ['transaction date', 'value date', 'date']);
      const descCol = getColIndex(h, ['description', 'particulars', 'narration', 'details']);
      const refCol = getColIndex(h, ['reference', 'cheque no', 'utr', 'ref']);
      const depCol = getColIndex(h, ['deposit', 'credit', 'cr']);
      const withCol = getColIndex(h, ['withdrawal', 'debit', 'dr']);
      const amtCol = getColIndex(h, ['amount', 'net amount']);
      const seen = new Set((await tx.query('SELECT import_hash FROM bank_statement_lines WHERE bank_account_id = ?', [banks[0].id])).map((b: any) => b.import_hash));
      for (const [i, r] of bankSheet.rows.slice(1).entries()) {
        const row = i + 2;
        const date = readDate(r[dateCol]);
        let amount: string | null = null;
        if (depCol >= 0 || withCol >= 0) {
          const dep = cell(r, depCol) ? readAmount(cell(r, depCol)) : null;
          const wit = cell(r, withCol) ? readAmount(cell(r, withCol)) : null;
          if (dep && Number(dep) !== 0 && !(wit && Number(wit) !== 0)) amount = dep.replace('-', '');
          else if (wit && Number(wit) !== 0 && !(dep && Number(dep) !== 0)) amount = `-${wit.replace('-', '')}`;
        } else if (amtCol >= 0) amount = readAmount(cell(r, amtCol));
        const desc = cell(r, descCol);
        if (!date || !amount || Number(amount) === 0) { if (desc || amount) note(bankSheet.name, row, 'skipped, needs a date and one amount'); continue; }
        const ref = cell(r, refCol);
        const hash = `${date}|${amount}|${ref}|${desc}`.slice(0, 64);
        if (seen.has(hash)) continue;
        await tx.run(
          'INSERT INTO bank_statement_lines (id, tenant_id, bank_account_id, line_date, description, reference, amount, import_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [crypto.randomUUID(), actor.tenantId, banks[0].id, date, desc.slice(0, 255) || null, ref.slice(0, 64) || null, amount, hash, timestamp()],
        );
        seen.add(hash);
        result.bankTransactions++;
      }
      result.syncedSchedules.push(bankSheet.name);
    }
  }

  // Fixed assets need a class (its accounts and method come from it) and every figure the register gives.
  const faSheet = sheets.find((s) => /^(fixed[_\s]*assets?|asset[_\s]*register)$/i.test(s.name));
  if (faSheet && faSheet.rows.length > 1) {
    const classes = await tx.query('SELECT id, code, name FROM asset_classes WHERE tenant_id = ? AND is_active = 1', [actor.tenantId]);
    if (!classes.length) note(faSheet.name, null, 'no asset class exists; add one under Fixed Assets first');
    else {
      const h = faSheet.rows[0].map(norm);
      const codeCol = getColIndex(h, ['asset id', 'asset code', 'tag', 'code']);
      const nameCol = getColIndex(h, ['asset name', 'description', 'name']);
      const classCol = getColIndex(h, ['asset class', 'class', 'category']);
      const dateCol = getColIndex(h, ['capitalisation date', 'acquisition date', 'in service date', 'date']);
      const costCol = getColIndex(h, ['gross cost', 'purchase cost', 'cost', 'amount']);
      const residualCol = getColIndex(h, ['salvage value', 'residual value', 'residual', 'salvage']);
      const lifeCol = getColIndex(h, ['useful life months', 'life months', 'useful life', 'life']);
      const existing = new Set((await tx.query('SELECT code FROM fixed_assets WHERE entity_id = ?', [entityId])).map((a: any) => a.code));
      for (const [i, r] of faSheet.rows.slice(1).entries()) {
        const row = i + 2;
        const code = cell(r, codeCol);
        if (!code) continue;
        if (existing.has(code)) { note(faSheet.name, row, `${code} is already registered`); continue; }
        const given = cell(r, classCol).toLowerCase();
        const assetClass = classes.length === 1 && !given ? classes[0] : classes.find((c: any) => c.code.toLowerCase() === given || c.name.toLowerCase() === given);
        const date = readDate(r[dateCol]);
        const cost = positive(cell(r, costCol));
        const residual = cell(r, residualCol) ? readAmount(cell(r, residualCol)) : '0';
        const life = /^\d+$/.test(cell(r, lifeCol)) ? Number(cell(r, lifeCol)) : null;
        const missing = [!assetClass && 'a known asset class', !date && 'in-service date', !cost && 'cost', residual === null && 'readable residual value', !life && 'useful life in months'].filter(Boolean);
        if (missing.length) { note(faSheet.name, row, `skipped, needs ${missing.join(', ')}`); continue; }
        if (Number(residual) < 0 || Number(residual) >= Number(cost)) { note(faSheet.name, row, 'skipped, residual value must be at least zero and below cost'); continue; }
        await tx.run(
          `INSERT INTO fixed_assets (id, tenant_id, entity_id, class_id, code, name, in_service_date, cost, residual_value, method, life_months, opening_accumulated, opening_months, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'STRAIGHT_LINE', ?, 0, 0, 'ACTIVE', ?, ?)`,
          [crypto.randomUUID(), actor.tenantId, entityId, assetClass!.id, code.slice(0, 32), (cell(r, nameCol) || code).slice(0, 160), date, cost, residual, life, actor.id, timestamp()],
        );
        existing.add(code);
        result.fixedAssets++;
      }
      result.syncedSchedules.push(faSheet.name);
    }
  }

  // Borrowings: every term the facility needs must be in the row. Rates are percentages, as on screen (6 means 6%).
  const debtSheet = sheets.find((s) => /^(debt[_\s]*schedule|borrowings?|loans?|financing)$/i.test(s.name));
  if (debtSheet && debtSheet.rows.length > 1) {
    const h = debtSheet.rows[0].map(norm);
    const codeCol = getColIndex(h, ['facility id', 'facility code', 'loan id', 'code']);
    const nameCol = getColIndex(h, ['facility name', 'loan name', 'name', 'facility']);
    const lenderCol = getColIndex(h, ['lender', 'bank', 'institution']);
    const amtCol = getColIndex(h, ['limit amount', 'principal amount', 'loan amount', 'principal', 'limit']);
    const rateCol = getColIndex(h, ['interest rate', 'rate', 'coupon']);
    const startCol = getColIndex(h, ['start date', 'commencement date', 'issue date', 'date']);
    const matCol = getColIndex(h, ['maturity date', 'end date', 'expiry date']);
    const liability = accounts.find((a: any) => a.subtype === 'LONG_TERM_DEBT');
    const expense = accounts.find((a: any) => a.subtype === 'FINANCE_COST');
    const existing = new Set((await tx.query('SELECT code FROM debt_facilities WHERE entity_id = ?', [entityId])).map((f: any) => f.code));
    for (const [i, r] of debtSheet.rows.slice(1).entries()) {
      const row = i + 2;
      const code = cell(r, codeCol);
      if (!code) continue;
      if (existing.has(code)) { note(debtSheet.name, row, `${code} is already recorded`); continue; }
      const lender = cell(r, lenderCol);
      const amount = positive(cell(r, amtCol));
      const rate = readAmount(cell(r, rateCol).replace('%', ''));
      const start = readDate(r[startCol]);
      const maturity = readDate(r[matCol]);
      const missing = [!lender && 'lender', !amount && 'amount', (!rate || rate.startsWith('-')) && 'interest rate', !start && 'start date', !maturity && 'maturity date',
        !liability && 'a long-term debt account', !expense && 'a finance cost account'].filter(Boolean);
      if (missing.length) { note(debtSheet.name, row, `skipped, needs ${missing.join(', ')}`); continue; }
      if (maturity! <= start!) { note(debtSheet.name, row, 'skipped, maturity is not after the start date'); continue; }
      if (Number(rate) < 1) note(debtSheet.name, row, `rate read as ${rate}% (rates are percentages); check it if ${Number(rate) * 100}% was meant`);
      await tx.run(
        `INSERT INTO debt_facilities (id, tenant_id, entity_id, code, name, lender, type_code, currency, limit_amount, is_committed, rate_basis, interest_rate, day_count, method_code, start_date, maturity_date, liability_account_id, expense_account_id, is_active, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'TERM_LOAN', ?, ?, 1, 'FIXED', ?, 'ACT_365', 'EQUAL_PRINCIPAL', ?, ?, ?, ?, 1, ?, ?)`,
        [crypto.randomUUID(), actor.tenantId, entityId, code.slice(0, 32), (cell(r, nameCol) || code).slice(0, 160), lender.slice(0, 160), entity.functional_currency,
          amount, rate, start, maturity, liability!.id, expense!.id, actor.id, timestamp()],
      );
      existing.add(code);
      result.debtFacilities++;
    }
    result.syncedSchedules.push(debtSheet.name);
  }

  // Budget: a new draft version spanning the months the sheet gives, named for that span. Nothing is approved here.
  const budgetSheet = sheets.find((s) => /^(budget|annual[_\s]*budget|operating[_\s]*budget)$/i.test(s.name));
  if (budgetSheet && budgetSheet.rows.length > 1) {
    const h = budgetSheet.rows[0].map(norm);
    const codeCol = getColIndex(h, ['account code', 'code', 'acct code']);
    const amtCol = getColIndex(h, ['budget amount', 'annual budget', 'amount', 'budget']);
    const periodCol = getColIndex(h, ['period start', 'fiscal period', 'period', 'month', 'date']);
    const lines: { row: number; account: any; month: string; amount: string }[] = [];
    for (const [i, r] of budgetSheet.rows.slice(1).entries()) {
      const row = i + 2;
      const code = cell(r, codeCol);
      if (!code) continue;
      const account = accountByCode.get(code);
      const date = readDate(r[periodCol]);
      const amount = readAmount(cell(r, amtCol));
      const missing = [!account && 'a known account code', !date && 'period date', amount === null && 'amount'].filter(Boolean);
      if (missing.length) { note(budgetSheet.name, row, `skipped, needs ${missing.join(', ')}`); continue; }
      if (account.statement !== 'PL') { note(budgetSheet.name, row, `skipped, ${code} is not a profit and loss account`); continue; }
      lines.push({ row, account, month: `${date!.slice(0, 7)}-01`, amount: amount! });
    }
    if (lines.length) {
      const months = [...new Set(lines.map((l) => l.month))].sort();
      const first = months[0];
      const span = (Number(months.at(-1)!.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(months.at(-1)!.slice(5, 7)) - Number(first.slice(5, 7)) + 1;
      if (span > 24) note(budgetSheet.name, null, `skipped, the months span ${span} months; upload one budget year at a time`);
      else {
        const id = crypto.randomUUID();
        const now = timestamp();
        const [{ next }] = await tx.query(`SELECT COALESCE(MAX(version_no), 0) + 1 AS next FROM plan_versions WHERE entity_id = ? AND kind = 'BUDGET' AND plan_year = ?`, [entityId, Number(first.slice(0, 4))]);
        await tx.run(
          `INSERT INTO plan_versions (id, tenant_id, entity_id, kind, plan_year, version_no, name, notes, start_month, months, is_rolling, status, created_by, created_at, updated_at)
           VALUES (?, ?, ?, 'BUDGET', ?, ?, ?, ?, ?, ?, 0, 'DRAFT', ?, ?, ?)`,
          [id, actor.tenantId, entityId, Number(first.slice(0, 4)), next, `Uploaded budget from ${first.slice(0, 7)} (${span} months)`, `From sheet ${budgetSheet.name} of an uploaded workbook`, first, span, actor.id, now, now],
        );
        const seen = new Set<string>();
        for (const l of lines) {
          const key = `${l.account.id}|${l.month}`;
          if (seen.has(key)) { note(budgetSheet.name, l.row, 'skipped, a second amount for the same account and month'); continue; }
          seen.add(key);
          await tx.run(`INSERT INTO plan_lines (id, tenant_id, version_id, account_id, period_start, amount, source_code) VALUES (?, ?, ?, ?, ?, ?, 'MANUAL')`,
            [crypto.randomUUID(), actor.tenantId, id, l.account.id, l.month, l.amount]);
          result.budgetLines++;
        }
        result.syncedSchedules.push(budgetSheet.name);
      }
    }
  }

  // Risks: the register's own scores (1 to 5); a row without them is not scored for the company.
  const categories = new Set((await tx.query('SELECT code FROM risk_categories')).map((c: any) => c.code as string));
  for (const riskSheet of sheets.filter((s) => /^(operational[_\s]*risk|credit[_\s]*risk|risks?)$/i.test(s.name))) {
    if (riskSheet.rows.length <= 1) continue;
    const h = riskSheet.rows[0].map(norm);
    const codeCol = getColIndex(h, ['risk id', 'event id', 'risk code', 'code']);
    const titleCol = getColIndex(h, ['risk title', 'description', 'title', 'risk name', 'name']);
    const catCol = getColIndex(h, ['risk category', 'category', 'type']);
    const likeCol = getColIndex(h, ['likelihood']);
    const impCol = getColIndex(h, ['impact']);
    const ownerCol = getColIndex(h, ['owner', 'assigned to']);
    const mitCol = getColIndex(h, ['mitigation', 'action plan', 'controls']);
    const existing = new Set((await tx.query('SELECT code FROM risks WHERE entity_id = ?', [entityId])).map((r: any) => r.code));
    for (const [i, r] of riskSheet.rows.slice(1).entries()) {
      const row = i + 2;
      const code = cell(r, codeCol);
      if (!code) continue;
      if (existing.has(code)) { note(riskSheet.name, row, `${code} is already in the register`); continue; }
      const title = cell(r, titleCol);
      const category = (/credit/i.test(riskSheet.name) && !cell(r, catCol) ? 'CREDIT' : cell(r, catCol).toUpperCase());
      const score = (col: number) => (/^[1-5]$/.test(cell(r, col)) ? Number(cell(r, col)) : null);
      const likelihood = score(likeCol);
      const impact = score(impCol);
      const missing = [!title && 'title', !categories.has(category) && 'a known category', !likelihood && 'likelihood 1 to 5', !impact && 'impact 1 to 5'].filter(Boolean);
      if (missing.length) { note(riskSheet.name, row, `skipped, needs ${missing.join(', ')}`); continue; }
      const now = timestamp();
      await tx.run(
        `INSERT INTO risks (id, tenant_id, entity_id, code, title, category_code, likelihood, impact, owner_name, mitigation, is_open, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [crypto.randomUUID(), actor.tenantId, entityId, code.slice(0, 32), title.slice(0, 160), category, likelihood, impact,
          cell(r, ownerCol).slice(0, 160) || null, cell(r, mitCol).slice(0, 1000) || null, actor.id, now, now],
      );
      existing.add(code);
      result.risks++;
    }
    result.syncedSchedules.push(riskSheet.name);
  }
  return result;
}
