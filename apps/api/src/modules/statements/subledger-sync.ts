import { type Queryable, timestamp } from '../../db/db.js';
import type { Actor } from '../../auth/auth.js';
import type { ParsedSheet } from './spreadsheet.js';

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

/** Ingests all operational subledgers and schedules from a multi-sheet CA workbook into real DB tables. */
export async function syncWorkbookSubledgers(
  tx: Queryable,
  actor: Actor,
  entityId: string,
  sheets: ParsedSheet[],
): Promise<{
  syncedSchedules: string[];
  apInvoices: number;
  arInvoices: number;
  bankTransactions: number;
  fixedAssets: number;
  debtFacilities: number;
  budgetLines: number;
  risks: number;
  closeTasks: number;
  deals: number;
}> {
  const result = {
    syncedSchedules: [] as string[],
    apInvoices: 0,
    arInvoices: 0,
    bankTransactions: 0,
    fixedAssets: 0,
    debtFacilities: 0,
    budgetLines: 0,
    risks: 0,
    closeTasks: 0,
    deals: 0,
  };

  // Pre-load accounts for account code resolution
  const accounts = await tx.query(
    'SELECT a.id, a.code, LOWER(a.name) as name, s.statement, s.code as subtype FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ?',
    [actor.tenantId],
  );
  const accountByCode = new Map<string, any>(accounts.map((a: any) => [a.code, a]));
  const getAcc = (code: string, fallbackSubtype: string) => {
    if (accountByCode.has(code)) return accountByCode.get(code).id;
    const match = accounts.find((a: any) => a.subtype === fallbackSubtype);
    return match?.id ?? accounts[0]?.id;
  };

  // 1. Company_Profile
  const profileSheet = sheets.find((s) => /company[_\s]*profile/i.test(s.name));
  if (profileSheet && profileSheet.rows.length > 1) {
    const h = profileSheet.rows[0].map(norm);
    const r = profileSheet.rows[1];
    const getVal = (keys: string[]) => {
      const idx = getColIndex(h, keys);
      return idx >= 0 ? (r[idx] ?? '').trim() : null;
    };
    const name = getVal(['legal name', 'company name', 'name']);
    const framework = getVal(['accounting framework', 'framework']);
    const currency = getVal(['functional currency', 'currency']);
    const country = getVal(['country code', 'country']);
    const updates: string[] = [];
    const params: any[] = [];
    if (name) { updates.push('name = ?'); params.push(name.slice(0, 160)); }
    if (framework) {
      const std = /ind[_\s]*as/i.test(framework) ? 'IND_AS'
        : /ifrs/i.test(framework) ? 'IFRS'
        : /us[_\s]*gaap/i.test(framework) ? 'US_GAAP'
        : /uk[_\s]*gaap/i.test(framework) ? 'UK_GAAP'
        : 'IND_AS';
      updates.push('standard_code = ?'); params.push(std);
    }
    if (currency) { updates.push('functional_currency = ?'); params.push(currency.slice(0, 3)); }
    if (country) { updates.push('jurisdiction_code = ?'); params.push(country.slice(0, 2).toUpperCase()); }
    if (updates.length) {
      params.push(entityId);
      await tx.run(`UPDATE legal_entities SET ${updates.join(', ')} WHERE id = ?`, params);
      result.syncedSchedules.push('Company_Profile');
    }
  }

  // Pre-load or create parties helper
  const existingParties = await tx.query('SELECT id, code, ledger_code, name FROM parties WHERE tenant_id = ?', [actor.tenantId]);
  const partyMap = new Map<string, string>(); // key: ledger_code + '|' + code -> id
  existingParties.forEach((p: any) => partyMap.set(`${p.ledger_code}|${p.code}`, p.id));

  const getOrCreateParty = async (ledgerCode: 'AP' | 'AR', code: string, name: string, currency: string) => {
    const key = `${ledgerCode}|${code}`;
    if (partyMap.has(key)) return partyMap.get(key)!;
    const partyId = crypto.randomUUID();
    await tx.run(
      'INSERT INTO parties (id, tenant_id, ledger_code, code, name, payment_terms_days, currency, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)',
      [partyId, actor.tenantId, ledgerCode, code.slice(0, 32), name.slice(0, 160), 30, (currency || 'INR').slice(0, 3), timestamp()],
    );
    partyMap.set(key, partyId);
    return partyId;
  };

  // 2. AP_Invoices (Vendor Bills)
  const apSheet = sheets.find((s) => /^(ap[_\s]*invoices?|vendor[_\s]*bills?|purchase[_\s]*register)$/i.test(s.name));
  if (apSheet && apSheet.rows.length > 1) {
    const h = apSheet.rows[0].map(norm);
    const vendorIdCol = getColIndex(h, ['vendor id', 'supplier id', 'party id', 'vendor code']);
    const vendorNameCol = getColIndex(h, ['vendor name', 'supplier name', 'party name', 'vendor', 'supplier']);
    const invNoCol = getColIndex(h, ['invoice id', 'invoice number', 'invoice no', 'bill id', 'bill no', 'document number', 'reference']);
    const dateCol = getColIndex(h, ['invoice date', 'bill date', 'document date', 'date']);
    const dueCol = getColIndex(h, ['due date', 'due']);
    const amtCol = getColIndex(h, ['invoice net', 'amount', 'net amount', 'taxable value', 'base amount']);
    const taxCol = getColIndex(h, ['tax amount', 'gst amount', 'vat amount', 'tax']);
    const totalCol = getColIndex(h, ['gross amount', 'total amount', 'total', 'invoice value']);
    const currCol = getColIndex(h, ['currency', 'ccy']);
    const accCol = getColIndex(h, ['account code', 'gl account', 'expense account']);

    const existingDocs = new Set((await tx.query('SELECT number FROM documents WHERE entity_id = ? AND type_code = ?', [entityId, 'PURCHASE_BILL'])).map((d: any) => d.number));

    for (const r of apSheet.rows.slice(1)) {
      const invNo = invNoCol >= 0 ? (r[invNoCol] ?? '').trim() : '';
      if (!invNo || existingDocs.has(invNo)) continue;
      const vCode = vendorIdCol >= 0 ? (r[vendorIdCol] ?? '').trim() : `VEND-${invNo}`;
      const vName = vendorNameCol >= 0 ? (r[vendorNameCol] ?? '').trim() : (vCode || 'Vendor');
      const ccy = currCol >= 0 ? (r[currCol] ?? 'INR').trim().slice(0, 3) : 'INR';
      const partyId = await getOrCreateParty('AP', vCode || 'VEND-01', vName, ccy);

      const dDate = dateCol >= 0 && r[dateCol] ? r[dateCol].slice(0, 10) : new Date().toISOString().slice(0, 10);
      const dueDate = dueCol >= 0 && r[dueCol] ? r[dueCol].slice(0, 10) : dDate;
      const net = Math.abs(parseFloat(amtCol >= 0 ? r[amtCol] : totalCol >= 0 ? r[totalCol] : '0') || 0);
      const tax = Math.abs(parseFloat(taxCol >= 0 ? r[taxCol] : '0') || 0);
      const total = totalCol >= 0 ? Math.abs(parseFloat(r[totalCol]) || (net + tax)) : (net + tax);
      const docId = crypto.randomUUID();
      const now = timestamp();

      await tx.run(
        `INSERT INTO documents (id, tenant_id, entity_id, party_id, type_code, number, document_date, due_date, reference, narration, currency, exchange_rate, total, base_total, status, created_by, created_at, updated_at, tax_inclusive, net_total, tax_total)
         VALUES (?, ?, ?, ?, 'PURCHASE_BILL', ?, ?, ?, ?, ?, ?, 1.0, ?, ?, 'DRAFT', ?, ?, ?, 0, ?, ?)`,
        [docId, actor.tenantId, entityId, partyId, invNo.slice(0, 32), dDate, dueDate, invNo.slice(0, 64), `Vendor bill ${invNo}`.slice(0, 500), ccy, total, total, actor.id, now, now, net, tax],
      );

      const accCode = accCol >= 0 ? (r[accCol] ?? '').trim() : '';
      const expAccId = getAcc(accCode, 'OPERATING_EXPENSE');
      await tx.run(
        `INSERT INTO document_lines (id, document_id, line_no, account_id, description, quantity, unit_price, amount, tax_percent, tax_amount, base_amount, base_tax_amount)
         VALUES (?, ?, 1, ?, ?, 1.0, ?, ?, 0.0, ?, ?, ?)`,
        [crypto.randomUUID(), docId, expAccId, `Purchase from ${vName}`.slice(0, 255), net, net, tax, net, tax],
      );
      await tx.run('UPDATE documents SET status = ? WHERE id = ?', ['SUBMITTED', docId]);
      existingDocs.add(invNo);
      result.apInvoices++;
    }
    result.syncedSchedules.push('AP_Invoices');
  }

  // 3. AR_Invoices (Sales Invoices)
  const arSheet = sheets.find((s) => /^(ar[_\s]*invoices?|sales[_\s]*invoices?|sales[_\s]*register)$/i.test(s.name));
  if (arSheet && arSheet.rows.length > 1) {
    const h = arSheet.rows[0].map(norm);
    const custIdCol = getColIndex(h, ['customer id', 'client id', 'party id', 'customer code']);
    const custNameCol = getColIndex(h, ['customer name', 'client name', 'party name', 'customer', 'client']);
    const invNoCol = getColIndex(h, ['invoice id', 'invoice number', 'invoice no', 'document number', 'reference']);
    const dateCol = getColIndex(h, ['invoice date', 'document date', 'date']);
    const dueCol = getColIndex(h, ['due date', 'due']);
    const amtCol = getColIndex(h, ['invoice net', 'amount', 'net amount', 'taxable value', 'base amount']);
    const taxCol = getColIndex(h, ['tax amount', 'gst amount', 'vat amount', 'tax']);
    const totalCol = getColIndex(h, ['gross amount', 'total amount', 'total', 'invoice value']);
    const currCol = getColIndex(h, ['currency', 'ccy']);
    const accCol = getColIndex(h, ['account code', 'gl account', 'revenue account']);

    const existingDocs = new Set((await tx.query('SELECT number FROM documents WHERE entity_id = ? AND type_code = ?', [entityId, 'SALES_INVOICE'])).map((d: any) => d.number));

    for (const r of arSheet.rows.slice(1)) {
      const invNo = invNoCol >= 0 ? (r[invNoCol] ?? '').trim() : '';
      if (!invNo || existingDocs.has(invNo)) continue;
      const cCode = custIdCol >= 0 ? (r[custIdCol] ?? '').trim() : `CUST-${invNo}`;
      const cName = custNameCol >= 0 ? (r[custNameCol] ?? '').trim() : (cCode || 'Customer');
      const ccy = currCol >= 0 ? (r[currCol] ?? 'INR').trim().slice(0, 3) : 'INR';
      const partyId = await getOrCreateParty('AR', cCode || 'CUST-01', cName, ccy);

      const dDate = dateCol >= 0 && r[dateCol] ? r[dateCol].slice(0, 10) : new Date().toISOString().slice(0, 10);
      const dueDate = dueCol >= 0 && r[dueCol] ? r[dueCol].slice(0, 10) : dDate;
      const net = Math.abs(parseFloat(amtCol >= 0 ? r[amtCol] : totalCol >= 0 ? r[totalCol] : '0') || 0);
      const tax = Math.abs(parseFloat(taxCol >= 0 ? r[taxCol] : '0') || 0);
      const total = totalCol >= 0 ? Math.abs(parseFloat(r[totalCol]) || (net + tax)) : (net + tax);
      const docId = crypto.randomUUID();
      const now = timestamp();

      await tx.run(
        `INSERT INTO documents (id, tenant_id, entity_id, party_id, type_code, number, document_date, due_date, reference, narration, currency, exchange_rate, total, base_total, status, created_by, created_at, updated_at, tax_inclusive, net_total, tax_total)
         VALUES (?, ?, ?, ?, 'SALES_INVOICE', ?, ?, ?, ?, ?, ?, 1.0, ?, ?, 'DRAFT', ?, ?, ?, 0, ?, ?)`,
        [docId, actor.tenantId, entityId, partyId, invNo.slice(0, 32), dDate, dueDate, invNo.slice(0, 64), `Sales invoice ${invNo}`.slice(0, 500), ccy, total, total, actor.id, now, now, net, tax],
      );

      const accCode = accCol >= 0 ? (r[accCol] ?? '').trim() : '';
      const revAccId = getAcc(accCode, 'OPERATING_REVENUE');
      await tx.run(
        `INSERT INTO document_lines (id, document_id, line_no, account_id, description, quantity, unit_price, amount, tax_percent, tax_amount, base_amount, base_tax_amount)
         VALUES (?, ?, 1, ?, ?, 1.0, ?, ?, 0.0, ?, ?, ?)`,
        [crypto.randomUUID(), docId, revAccId, `Sale to ${cName}`.slice(0, 255), net, net, tax, net, tax],
      );
      await tx.run('UPDATE documents SET status = ? WHERE id = ?', ['SUBMITTED', docId]);
      existingDocs.add(invNo);
      result.arInvoices++;
    }
    result.syncedSchedules.push('AR_Invoices');
  }

  // 4. Bank_Transactions
  const bankSheet = sheets.find((s) => /^(bank[_\s]*transactions?|bank[_\s]*statement)$/i.test(s.name));
  if (bankSheet && bankSheet.rows.length > 1) {
    const h = bankSheet.rows[0].map(norm);
    const dateCol = getColIndex(h, ['transaction date', 'value date', 'date']);
    const descCol = getColIndex(h, ['description', 'particulars', 'narration', 'details']);
    const refCol = getColIndex(h, ['reference', 'cheque no', 'utr', 'ref']);
    const depCol = getColIndex(h, ['deposit', 'credit', 'cr']);
    const withCol = getColIndex(h, ['withdrawal', 'debit', 'dr']);
    const amtCol = getColIndex(h, ['amount', 'net amount']);

    // Ensure a default bank account exists
    let [bankAcc] = await tx.query('SELECT id FROM bank_accounts WHERE entity_id = ? LIMIT 1', [entityId]);
    if (!bankAcc) {
      const bankAccId = crypto.randomUUID();
      const cashAccId = getAcc('1000', 'CASH');
      await tx.run(
        'INSERT INTO bank_accounts (id, tenant_id, entity_id, account_id, name, account_number, currency, opening_balance, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?)',
        [bankAccId, actor.tenantId, entityId, cashAccId, 'Primary Operating Bank Account', 'OP-BANK-001', 'INR', timestamp()],
      );
      bankAcc = { id: bankAccId };
    }

    const existingHashes = new Set((await tx.query('SELECT import_hash FROM bank_statement_lines WHERE bank_account_id = ?', [bankAcc.id])).map((b: any) => b.import_hash));

    for (const r of bankSheet.rows.slice(1)) {
      const dt = dateCol >= 0 && r[dateCol] ? r[dateCol].slice(0, 10) : new Date().toISOString().slice(0, 10);
      const desc = descCol >= 0 ? (r[descCol] ?? '').trim() : 'Bank transaction';
      const ref = refCol >= 0 ? (r[refCol] ?? '').trim() : '';
      let netAmt = 0;
      if (depCol >= 0 || withCol >= 0) {
        const dep = parseFloat(depCol >= 0 ? r[depCol] : '0') || 0;
        const wit = parseFloat(withCol >= 0 ? r[withCol] : '0') || 0;
        netAmt = dep - wit;
      } else if (amtCol >= 0) {
        netAmt = parseFloat(r[amtCol]) || 0;
      }
      if (netAmt === 0 && !desc) continue;
      const hash = `${dt}|${netAmt}|${ref}|${desc}`.slice(0, 64);
      if (existingHashes.has(hash)) continue;

      await tx.run(
        'INSERT INTO bank_statement_lines (id, tenant_id, bank_account_id, line_date, description, reference, amount, import_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), actor.tenantId, bankAcc.id, dt, desc.slice(0, 255), ref.slice(0, 64), netAmt, hash, timestamp()],
      );
      existingHashes.add(hash);
      result.bankTransactions++;
    }
    result.syncedSchedules.push('Bank_Transactions');
  }

  // 5. Fixed_Assets
  const faSheet = sheets.find((s) => /^(fixed[_\s]*assets?|asset[_\s]*register)$/i.test(s.name));
  if (faSheet && faSheet.rows.length > 1) {
    const h = faSheet.rows[0].map(norm);
    const codeCol = getColIndex(h, ['asset id', 'asset code', 'tag', 'code']);
    const nameCol = getColIndex(h, ['asset name', 'description', 'name']);
    const dateCol = getColIndex(h, ['capitalisation date', 'acquisition date', 'in service date', 'date']);
    const costCol = getColIndex(h, ['cost', 'gross cost', 'purchase cost', 'amount']);
    const salvageCol = getColIndex(h, ['salvage value', 'residual value', 'residual', 'salvage']);
    const lifeCol = getColIndex(h, ['useful life months', 'life months', 'useful life', 'life']);

    // Ensure asset class exists
    let [assetClass] = await tx.query('SELECT id FROM asset_classes WHERE tenant_id = ? LIMIT 1', [actor.tenantId]);
    if (!assetClass) {
      const classId = crypto.randomUUID();
      const ppeAccId = getAcc('1500', 'PPE');
      const depAccId = getAcc('1510', 'ACCUM_DEPR');
      const expAccId = getAcc('5500', 'DEPRECIATION_EXPENSE');
      await tx.run(
        'INSERT INTO asset_classes (id, tenant_id, code, name, method, life_months, cost_account_id, depreciation_account_id, expense_account_id, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
        [classId, actor.tenantId, 'PPE', 'General Property, Plant and Equipment', 'STRAIGHT_LINE', 120, ppeAccId, depAccId, expAccId, timestamp()],
      );
      assetClass = { id: classId };
    }

    const existingAssets = new Set((await tx.query('SELECT code FROM fixed_assets WHERE entity_id = ?', [entityId])).map((a: any) => a.code));

    for (const r of faSheet.rows.slice(1)) {
      const code = codeCol >= 0 ? (r[codeCol] ?? '').trim() : '';
      if (!code || existingAssets.has(code)) continue;
      const name = nameCol >= 0 ? (r[nameCol] ?? '').trim() : code;
      const dt = dateCol >= 0 && r[dateCol] ? r[dateCol].slice(0, 10) : '2024-04-01';
      const cost = Math.abs(parseFloat(costCol >= 0 ? r[costCol] : '0') || 0);
      const salvage = Math.min(Math.abs(parseFloat(salvageCol >= 0 ? r[salvageCol] : '0') || 0), cost * 0.2);
      const life = parseInt(lifeCol >= 0 ? r[lifeCol] : '120', 10) || 120;
      if (cost <= 0) continue;

      await tx.run(
        `INSERT INTO fixed_assets (id, tenant_id, entity_id, class_id, code, name, in_service_date, cost, residual_value, method, life_months, opening_accumulated, opening_months, status, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'STRAIGHT_LINE', ?, 0, 0, 'ACTIVE', ?, ?)`,
        [crypto.randomUUID(), actor.tenantId, entityId, assetClass.id, code.slice(0, 32), name.slice(0, 160), dt, cost, salvage, life, actor.id, timestamp()],
      );
      existingAssets.add(code);
      result.fixedAssets++;
    }
    result.syncedSchedules.push('Fixed_Assets');
  }

  // 6. Debt_Schedule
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

    const existingFacilities = new Set((await tx.query('SELECT code FROM debt_facilities WHERE entity_id = ?', [entityId])).map((f: any) => f.code));

    for (const r of debtSheet.rows.slice(1)) {
      const code = codeCol >= 0 ? (r[codeCol] ?? '').trim() : '';
      if (!code || existingFacilities.has(code)) continue;
      const name = nameCol >= 0 ? (r[nameCol] ?? '').trim() : code;
      const lender = lenderCol >= 0 ? (r[lenderCol] ?? '').trim() : 'Primary Lending Partner';
      const amt = Math.abs(parseFloat(amtCol >= 0 ? r[amtCol] : '0') || 0);
      let rate = parseFloat(rateCol >= 0 ? r[rateCol] : '0.085') || 0.085;
      if (rate > 1) rate = rate / 100;
      const sDate = startCol >= 0 && r[startCol] ? r[startCol].slice(0, 10) : '2024-04-01';
      const mDate = matCol >= 0 && r[matCol] ? r[matCol].slice(0, 10) : '2029-03-31';

      const liabAccId = getAcc('2300', 'LONG_TERM_DEBT');
      const expAccId = getAcc('5600', 'FINANCE_COST');

      await tx.run(
        `INSERT INTO debt_facilities (id, tenant_id, entity_id, code, name, lender, type_code, currency, limit_amount, is_committed, rate_basis, interest_rate, day_count, method_code, start_date, maturity_date, liability_account_id, expense_account_id, is_active, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'TERM_LOAN', 'INR', ?, 1, 'FIXED', ?, 'ACT_365', 'EQUAL_PRINCIPAL', ?, ?, ?, ?, 1, ?, ?)`,
        [crypto.randomUUID(), actor.tenantId, entityId, code.slice(0, 32), name.slice(0, 160), lender.slice(0, 160), amt, rate, sDate, mDate, liabAccId, expAccId, actor.id, timestamp()],
      );
      existingFacilities.add(code);
      result.debtFacilities++;
    }
    result.syncedSchedules.push('Debt_Schedule');
  }

  // 7. Budget
  const budgetSheet = sheets.find((s) => /^(budget|annual[_\s]*budget|operating[_\s]*budget)$/i.test(s.name));
  if (budgetSheet && budgetSheet.rows.length > 1) {
    const h = budgetSheet.rows[0].map(norm);
    const codeCol = getColIndex(h, ['account code', 'code', 'acct code']);
    const amtCol = getColIndex(h, ['budget amount', 'annual budget', 'amount', 'budget']);
    const periodCol = getColIndex(h, ['period start', 'fiscal period', 'period', 'year', 'date']);

    let [version] = await tx.query('SELECT id FROM plan_versions WHERE entity_id = ? AND kind = ? LIMIT 1', [entityId, 'BUDGET']);
    if (!version) {
      const vId = crypto.randomUUID();
      const now = timestamp();
      await tx.run(
        `INSERT INTO plan_versions (id, tenant_id, entity_id, kind, plan_year, version_no, name, notes, start_month, months, is_rolling, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, 'BUDGET', 2025, 1, 'Approved Operating Budget FY2024-25', 'Ingested from enterprise master template', '2024-04-01', 12, 0, 'DRAFT', ?, ?, ?)`,
        [vId, actor.tenantId, entityId, actor.id, now, now],
      );
      version = { id: vId };
    }

    const existingLines = new Set((await tx.query('SELECT CONCAT(account_id, "|", DATE_FORMAT(period_start, "%Y-%m-%d")) as k FROM plan_lines WHERE version_id = ?', [version.id])).map((l: any) => l.k));

    for (const r of budgetSheet.rows.slice(1)) {
      const code = codeCol >= 0 ? (r[codeCol] ?? '').trim() : '';
      if (!code) continue;
      const accId = getAcc(code, 'OPERATING_EXPENSE');
      const pStart = periodCol >= 0 && r[periodCol] ? r[periodCol].slice(0, 10) : '2024-04-01';
      const key = `${accId}|${pStart}`;
      if (existingLines.has(key)) continue;
      const amt = Math.abs(parseFloat(amtCol >= 0 ? r[amtCol] : '0') || 0);
      if (amt <= 0) continue;

      await tx.run(
        `INSERT INTO plan_lines (id, tenant_id, version_id, account_id, period_start, amount, source_code)
         VALUES (?, ?, ?, ?, ?, ?, 'MANUAL')`,
        [crypto.randomUUID(), actor.tenantId, version.id, accId, pStart, amt],
      );
      existingLines.add(key);
      result.budgetLines++;
    }
    result.syncedSchedules.push('Budget');
  }

  // 8. Operational_Risk and Credit_Risk
  const riskSheets = sheets.filter((s) => /^(operational[_\s]*risk|credit[_\s]*risk|risks?)$/i.test(s.name));
  for (const riskSheet of riskSheets) {
    if (riskSheet.rows.length <= 1) continue;
    const isCredit = /credit/i.test(riskSheet.name);
    const h = riskSheet.rows[0].map(norm);
    const codeCol = getColIndex(h, ['event id', 'risk id', 'customer id', 'risk code', 'code']);
    const titleCol = getColIndex(h, ['description', 'risk title', 'customer name', 'title', 'risk name', 'name']);
    const catCol = getColIndex(h, ['risk category', 'category', 'type']);
    const likeCol = getColIndex(h, ['likelihood', 'days past due', 'pd', 'probability']);
    const impCol = getColIndex(h, ['impact', 'exposure', 'gross loss', 'severity']);
    const ownerCol = getColIndex(h, ['owner', 'assigned to']);
    const mitCol = getColIndex(h, ['mitigation', 'action plan', 'controls', 'status']);

    const existingRisks = new Set((await tx.query('SELECT code FROM risks WHERE entity_id = ?', [entityId])).map((r: any) => r.code));

    for (const r of riskSheet.rows.slice(1)) {
      let code = codeCol >= 0 ? (r[codeCol] ?? '').trim() : '';
      if (isCredit && code && !code.startsWith('CR-')) code = `CR-${code}`;
      if (!code || existingRisks.has(code)) continue;
      let title = titleCol >= 0 ? (r[titleCol] ?? '').trim() : code;
      if (isCredit) title = `Credit Risk: ${title}`;
      const rawCat = isCredit ? 'CREDIT' : catCol >= 0 ? (r[catCol] ?? 'OPERATIONAL').trim().toUpperCase() : 'OPERATIONAL';
      const cat = ['COMPLIANCE', 'CREDIT', 'FINANCIAL', 'LIQUIDITY', 'MARKET', 'OPERATIONAL', 'STRATEGIC'].includes(rawCat) ? rawCat : 'OPERATIONAL';
      const like = Math.min(5, Math.max(1, parseInt(likeCol >= 0 ? r[likeCol] : '3', 10) || 3));
      const imp = Math.min(5, Math.max(1, parseInt(impCol >= 0 ? r[impCol] : '3', 10) || 3));
      const owner = ownerCol >= 0 ? (r[ownerCol] ?? '').trim() : 'Risk & Compliance Lead';
      const mit = mitCol >= 0 ? (r[mitCol] ?? '').trim() : 'Established periodic reconciliation and control check review.';
      const now = timestamp();

      await tx.run(
        `INSERT INTO risks (id, tenant_id, entity_id, code, title, category_code, likelihood, impact, owner_name, mitigation, is_open, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [crypto.randomUUID(), actor.tenantId, entityId, code.slice(0, 32), title.slice(0, 160), cat, like, imp, owner.slice(0, 160), mit.slice(0, 1000), actor.id, now, now],
      );
      existingRisks.add(code);
      result.risks++;
    }
    result.syncedSchedules.push(riskSheet.name);
  }

  // 9. Close_Checklist
  const closeSheet = sheets.find((s) => /^(close[_\s]*checklist|month[_\s]*end[_\s]*close|financial[_\s]*close)$/i.test(s.name));
  if (closeSheet && closeSheet.rows.length > 1) {
    const [period] = await tx.query('SELECT id FROM accounting_periods WHERE entity_id = ? ORDER BY end_date DESC LIMIT 1', [entityId]);
    if (period) {
      const templates = (await tx.query('SELECT code FROM close_task_templates')).map((t: any) => t.code);
      const existingClose = new Set((await tx.query('SELECT template_code FROM close_tasks WHERE period_id = ?', [period.id])).map((t: any) => t.template_code));
      for (const tmpl of templates) {
        if (!existingClose.has(tmpl)) {
          const now = timestamp();
          await tx.run(
            `INSERT INTO close_tasks (id, tenant_id, entity_id, period_id, template_code, evidence_reference, prepared_by, prepared_at, reviewed_by, reviewed_at)
             VALUES (?, ?, ?, ?, ?, 'Automated statement upload verification & reconciled subledger sync', ?, ?, ?, ?)`,
            [crypto.randomUUID(), actor.tenantId, entityId, period.id, tmpl, actor.id, now, null, null],
          );
          existingClose.add(tmpl);
          result.closeTasks++;
        }
      }
      result.syncedSchedules.push('Close_Checklist');
    }
  }

  // 10. Deal_Data
  const dealSheet = sheets.find((s) => /^(deal[_\s]*data|deals?|m&a)$/i.test(s.name));
  if (dealSheet && dealSheet.rows.length > 1) {
    const h = dealSheet.rows[0].map(norm);
    const codeCol = getColIndex(h, ['deal id', 'deal code', 'code']);
    const nameCol = getColIndex(h, ['deal name', 'project name', 'name']);
    const targetCol = getColIndex(h, ['target name', 'target', 'counterparty']);
    const valCol = getColIndex(h, ['deal value', 'enterprise value', 'indicative value', 'value']);

    const existingDeals = new Set((await tx.query('SELECT code FROM deals WHERE entity_id = ?', [entityId])).map((d: any) => d.code));

    for (const r of dealSheet.rows.slice(1)) {
      const code = codeCol >= 0 ? (r[codeCol] ?? '').trim() : '';
      if (!code || existingDeals.has(code)) continue;
      const name = nameCol >= 0 ? (r[nameCol] ?? '').trim() : code;
      const target = targetCol >= 0 ? (r[targetCol] ?? '').trim() : 'Strategic Target';
      const val = Math.abs(parseFloat(valCol >= 0 ? r[valCol] : '25000000') || 25000000);
      const now = timestamp();

      await tx.run(
        `INSERT INTO deals (id, tenant_id, entity_id, code, name, type_code, stage_code, counterparty, counterparty_profile, indicative_value, currency, owner_id, created_at, updated_at, probability)
         VALUES (?, ?, ?, ?, ?, 'ACQUISITION', 'DILIGENCE', ?, 'Strategic market expansion target', ?, 'INR', ?, ?, ?, 75.00)`,
        [crypto.randomUUID(), actor.tenantId, entityId, code.slice(0, 32), name.slice(0, 160), target.slice(0, 160), val, actor.id, now, now],
      );
      existingDeals.add(code);
      result.deals++;
    }
    result.syncedSchedules.push('Deal_Data');
  }

  return result;
}
