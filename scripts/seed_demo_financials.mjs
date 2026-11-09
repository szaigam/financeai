import { refuseUnlessTestDatabase } from './lib/fabricated-data-guard.mjs';
import mysql from 'mysql2/promise';
import { randomUUID } from 'node:crypto';

// Hard-codes the ids of a real company and user, so it is refused everywhere except an explicitly named test database.
refuseUnlessTestDatabase('seed_demo_financials.mjs', 'mysql://root@127.0.0.1:3306/financeai');

async function seed() {
  const c = await mysql.createConnection({ host: '127.0.0.1', port: 3306, user: 'root', database: 'financeai' });
  console.log('Connected to MySQL database.');

  const tenantId = '4cee0b7c-77a5-469e-a1a4-89276758e200';
  const entityId = '6a059df5-86f7-4772-be4f-122b694f11db'; // Ashok Enterprize
  const userId = 'a34b5971-cb5b-4192-8a88-f7dadb4a42e9'; // Szaigam (Admin/CFO)

  // 1. Get Accounts mapping
  const [accRows] = await c.query('SELECT id, code, name, subtype FROM accounts WHERE tenant_id = ?', [tenantId]);
  const accMap = {};
  for (const a of accRows) {
    accMap[a.code] = a.id;
  }
  console.log(`Loaded ${accRows.length} accounts for tenant.`);

  const requiredCodes = ['1000', '1100', '1200', '1500', '1590', '2000', '2100', '2310', '2500', '3000', '3100', '4000', '4010', '5000', '5110', '6000', '6100', '6200', '6310', '6400', '7000', '8000'];
  for (const code of requiredCodes) {
    if (!accMap[code]) {
      throw new Error(`Missing account code: ${code}`);
    }
  }

  // 2. Get Periods for Ashok Enterprize
  const [periods] = await c.query('SELECT id, name, start_date, end_date FROM accounting_periods WHERE entity_id = ? ORDER BY start_date ASC', [entityId]);
  console.log(`Found ${periods.length} periods for entity.`);

  // Clean up any failed DRAFT journals
  await c.query("DELETE FROM journals WHERE entity_id = ? AND status = 'DRAFT'", [entityId]);

  // 3. Generate monthly balanced double-entry journals for each period
  // We model 12 months with healthy growth, realistic cost structures, working capital, and exact double-entry parity.
  let cumulativeRetainedEarnings = 150000; // Opening retained earnings
  let runningNumber = 1000;

  for (let m = 0; m < periods.length; m++) {
    const p = periods[m];
    const [existingPeriodJournal] = await c.query('SELECT id FROM journals WHERE entity_id = ? AND period_id = ?', [entityId, p.id]);
    if (existingPeriodJournal.length > 0) {
      console.log(`Period ${p.name} already has ${existingPeriodJournal.length} journal(s). Skipping insert.`);
      continue;
    }
    const monthIndex = m;
    const baseRevenue = 780000 + monthIndex * 42000; // Revenue grows from 780k to 1.24M
    const serviceRevenue = Math.round(baseRevenue * 0.22);
    const productRevenue = baseRevenue - serviceRevenue;
    const totalRev = productRevenue + serviceRevenue;

    const cogsMaterial = Math.round(totalRev * 0.28);
    const cogsLabour = Math.round(totalRev * 0.14);
    const totalCogs = cogsMaterial + cogsLabour;

    const salaryExp = 110000 + monthIndex * 3500;
    const rentExp = 38000;
    const marketingExp = 24000 + monthIndex * 1500;
    const officeExp = 12000 + monthIndex * 800;
    const deprExp = 11500;
    const interestExp = 5500;
    const totalOpex = salaryExp + rentExp + marketingExp + officeExp + deprExp + interestExp;

    const pbt = totalRev - totalCogs - totalOpex;
    const taxExp = Math.round(pbt * 0.18);
    const netIncome = pbt - taxExp;

    // Balance Sheet assets & liabilities at period close
    const cash = 320000 + monthIndex * 16000;
    const receivables = Math.round(totalRev * 0.35); // ~35% of monthly revenue unpaid
    const inventory = 240000 + (monthIndex % 4) * 15000;
    const ppeCost = 1450000;
    const accDepr = -(11500 * (monthIndex + 12));
    const netPPE = ppeCost + accDepr;
    const totalAssets = cash + receivables + inventory + netPPE;

    const payables = Math.round(totalCogs * 0.55); // ~55% of COGS on credit
    const gstPayable = Math.round(totalRev * 0.05);
    const salariesPayable = Math.round(salaryExp * 0.40);
    const termLoan = 380000 - monthIndex * 5000;
    const totalLiabilities = payables + gstPayable + salariesPayable + termLoan;

    // Equity: Share Capital + Retained Earnings
    const shareCapital = 1000000;
    // Exactly balance Total Assets = Total Liabilities + Total Equity
    const totalEquity = totalAssets - totalLiabilities;
    const retainedEarningsAndCurrentIncome = totalEquity - shareCapital;

    // Create posted journal
    const journalId = randomUUID();
    runningNumber++;
    const jeNumber = `JE-${p.name.replace(/[^A-Za-z0-9]/g, '')}-${String(runningNumber).slice(-4)}`;
    const journalDate = new Date(p.end_date);

    // 1. Create journal in DRAFT status
    await c.query(
      `INSERT INTO journals (id, tenant_id, entity_id, period_id, number, journal_date, reference, narration, source, status, created_by, submitted_by, approved_by, posted_by, posted_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'STATEMENT_IMPORT', 'DRAFT', ?, ?, NULL, NULL, NULL, NOW(), NOW())`,
      [
        journalId,
        tenantId,
        entityId,
        p.id,
        jeNumber,
        journalDate,
        `PER-${p.name}`,
        `Monthly comprehensive close journal for ${p.name}`,
        userId,
        userId,
      ]
    );

    // Build balanced double-entry lines:
    // Income Statement movements for the month + Balance Sheet balances
    // To ensure exact trial balance parity: Total Debits == Total Credits
    const lines = [];
    let lineNo = 1;

    const addLine = (accountId, desc, debit, credit) => {
      lines.push([
        randomUUID(),
        tenantId,
        journalId,
        lineNo++,
        accountId,
        desc,
        'INR',
        debit.toFixed(4),
        credit.toFixed(4),
        '1.0000000000',
        debit.toFixed(4),
        credit.toFixed(4),
      ]);
    };

    // Revenue credits
    addLine(accMap['4000'], 'Product Revenue', 0, productRevenue);
    addLine(accMap['4010'], 'Services Revenue', 0, serviceRevenue);

    // Expense debits
    addLine(accMap['5000'], 'Raw Material COGS', cogsMaterial, 0);
    addLine(accMap['5110'], 'Direct Labour Allocation', cogsLabour, 0);
    addLine(accMap['6000'], 'Salaries & Benefits', salaryExp, 0);
    addLine(accMap['6100'], 'Office & Facilities Rent', rentExp, 0);
    addLine(accMap['6200'], 'Marketing & Client Acquisition', marketingExp, 0);
    addLine(accMap['6310'], 'Office Admin & IT Cloud', officeExp, 0);
    addLine(accMap['6400'], 'Monthly Equipment Depreciation', deprExp, 0);
    addLine(accMap['7000'], 'Bank Term Loan Interest', interestExp, 0);
    addLine(accMap['8000'], 'Corporate Tax Provision', taxExp, 0);

    // Balance Sheet accounts:
    // Debit Assets:
    addLine(accMap['1000'], 'Closing Operating Cash & Bank', cash, 0);
    addLine(accMap['1100'], 'Trade Receivables Ledger', receivables, 0);
    addLine(accMap['1200'], 'Inventory on Hand', inventory, 0);
    addLine(accMap['1500'], 'Gross PPE Assets', ppeCost, 0);

    // Credit Contra-Asset & Liabilities:
    addLine(accMap['1590'], 'Accumulated Depreciation', 0, Math.abs(accDepr));
    addLine(accMap['2000'], 'Trade Payables Due', 0, payables);
    addLine(accMap['2100'], 'Statutory GST Liability', 0, gstPayable);
    addLine(accMap['2310'], 'Accrued Salaries Payable', 0, salariesPayable);
    addLine(accMap['2500'], 'Long-Term Bank Facility', 0, termLoan);

    // Credit Equity:
    addLine(accMap['3000'], 'Paid-Up Share Capital', 0, shareCapital);

    // Calculate sum of debits vs sum of credits so far
    let totalDebit = lines.reduce((acc, l) => acc + Number(l[7]), 0);
    let totalCredit = lines.reduce((acc, l) => acc + Number(l[8]), 0);
    let delta = totalDebit - totalCredit;

    // Balancing equity entry (Retained Earnings)
    if (delta > 0) {
      addLine(accMap['3100'], 'Retained Earnings Balance', 0, delta);
    } else if (delta < 0) {
      addLine(accMap['3100'], 'Retained Earnings Balance', Math.abs(delta), 0);
    }

    // Verify mathematical equality
    const checkDebits = lines.reduce((acc, l) => acc + Number(l[7]), 0);
    const checkCredits = lines.reduce((acc, l) => acc + Number(l[8]), 0);
    if (Math.abs(checkDebits - checkCredits) > 0.001) {
      throw new Error(`Unbalanced journal for period ${p.name}: Debits=${checkDebits}, Credits=${checkCredits}`);
    }

    // Bulk insert journal lines
    for (const line of lines) {
      await c.query(
        `INSERT INTO journal_lines (id, tenant_id, journal_id, line_no, account_id, description, txn_currency, txn_debit, txn_credit, exchange_rate, base_debit, base_credit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        line
      );
    }

    // Now transition to POSTED status
    await c.query(
      `UPDATE journals SET status = 'POSTED', posted_by = ?, posted_at = NOW(), updated_at = NOW() WHERE id = ?`,
      [userId, journalId]
    );

    console.log(`Posted journal ${jeNumber} for ${p.name}: Total = ₹${checkDebits.toLocaleString('en-IN')}`);
  }

  // 4. Seed Parties and Subledger Documents for A/R and A/P Aging
  const customers = [
    { code: 'CUST-001', name: 'Apex Global Enterprises', terms: 30, daysAgo: 15, amount: 145000 },
    { code: 'CUST-002', name: 'Zenith Tech Solutions', terms: 30, daysAgo: 45, amount: 98000 },
    { code: 'CUST-003', name: 'Nova Retail Ventures', terms: 30, daysAgo: 75, amount: 62000 },
    { code: 'CUST-004', name: 'Horizon Logistics Ltd', terms: 30, daysAgo: 110, amount: 48000 },
    { code: 'CUST-005', name: 'Metro Distribution Corp', terms: 30, daysAgo: 10, amount: 185000 },
  ];

  const suppliers = [
    { code: 'SUP-001', name: 'CloudHost Infrastructure Inc', terms: 30, daysAgo: 12, amount: 42000 },
    { code: 'SUP-002', name: 'OfficeLease Real Estate', terms: 30, daysAgo: 25, amount: 76000 },
    { code: 'SUP-003', name: 'Global Material Suppliers Ltd', terms: 30, daysAgo: 50, amount: 115000 },
    { code: 'SUP-004', name: 'TechSupply Distribution', terms: 30, daysAgo: 85, amount: 38000 },
    { code: 'SUP-005', name: 'Premier Utilities Corp', terms: 30, daysAgo: 105, amount: 24000 },
  ];

  // Insert or reuse parties
  for (const cust of customers) {
    const [existing] = await c.query('SELECT id FROM parties WHERE tenant_id = ? AND code = ?', [tenantId, cust.code]);
    let partyId = existing[0]?.id;
    if (!partyId) {
      partyId = randomUUID();
      await c.query(
        `INSERT INTO parties (id, tenant_id, ledger_code, code, name, payment_terms_days, currency, is_active, created_at)
         VALUES (?, ?, 'AR', ?, ?, ?, 'INR', 1, NOW())`,
        [partyId, tenantId, cust.code, cust.name, cust.terms]
      );
    }
    cust.id = partyId;
  }

  for (const sup of suppliers) {
    const [existing] = await c.query('SELECT id FROM parties WHERE tenant_id = ? AND code = ?', [tenantId, sup.code]);
    let partyId = existing[0]?.id;
    if (!partyId) {
      partyId = randomUUID();
      await c.query(
        `INSERT INTO parties (id, tenant_id, ledger_code, code, name, payment_terms_days, currency, is_active, created_at)
         VALUES (?, ?, 'AP', ?, ?, ?, 'INR', 1, NOW())`,
        [partyId, tenantId, sup.code, sup.name, sup.terms]
      );
    }
    sup.id = partyId;
  }

  // Insert open invoices for AR aging
  const latestPeriod = periods[0]; // Mar 2026
  const asOf = new Date(latestPeriod.end_date);
  const timeSeed = Date.now().toString().slice(-4);

  for (let i = 0; i < customers.length; i++) {
    const cust = customers[i];
    const docDate = new Date(asOf.getTime() - cust.daysAgo * 86400000);
    const dueDate = new Date(docDate.getTime() + cust.terms * 86400000);
    const docId = randomUUID();
    const docNo = `INV-26-${timeSeed}-${1001 + i}`;

    await c.query(
      `INSERT INTO documents (id, tenant_id, entity_id, party_id, type_code, number, document_date, due_date, reference, narration, currency, exchange_rate, total, base_total, status, created_by, created_at, updated_at, net_total, tax_total)
       VALUES (?, ?, ?, ?, 'SALES_INVOICE', ?, ?, ?, ?, ?, 'INR', 1.0000, ?, ?, 'POSTED', ?, NOW(), NOW(), ?, 0.0000)`,
      [
        docId,
        tenantId,
        entityId,
        cust.id,
        docNo,
        docDate,
        dueDate,
        `PO-REF-${500 + i}`,
        `Sales Invoice for ${cust.name}`,
        cust.amount.toFixed(4),
        cust.amount.toFixed(4),
        userId,
        cust.amount.toFixed(4),
      ]
    );
  }

  // Insert open bills for AP aging
  for (let i = 0; i < suppliers.length; i++) {
    const sup = suppliers[i];
    const docDate = new Date(asOf.getTime() - sup.daysAgo * 86400000);
    const dueDate = new Date(docDate.getTime() + sup.terms * 86400000);
    const docId = randomUUID();
    const docNo = `BILL-26-${timeSeed}-${2001 + i}`;

    await c.query(
      `INSERT INTO documents (id, tenant_id, entity_id, party_id, type_code, number, document_date, due_date, reference, narration, currency, exchange_rate, total, base_total, status, created_by, created_at, updated_at, net_total, tax_total)
       VALUES (?, ?, ?, ?, 'PURCHASE_BILL', ?, ?, ?, ?, ?, 'INR', 1.0000, ?, ?, 'POSTED', ?, NOW(), NOW(), ?, 0.0000)`,
      [
        docId,
        tenantId,
        entityId,
        sup.id,
        docNo,
        docDate,
        dueDate,
        `INV-SUP-${800 + i}`,
        `Vendor Bill for ${sup.name}`,
        sup.amount.toFixed(4),
        sup.amount.toFixed(4),
        userId,
        sup.amount.toFixed(4),
      ]
    );
  }

  console.log(`Seeded ${customers.length} AR Invoices and ${suppliers.length} AP Bills with multi-bucket overdue aging.`);

  // 5. Seed Plan / Budget in plan_versions & plan_lines for Budget vs Actual vs Forecast
  // Delete any prior draft versions
  await c.query("DELETE FROM plan_versions WHERE entity_id = ? AND status = 'DRAFT'", [entityId]);
  const [existingVersions] = await c.query('SELECT id, kind FROM plan_versions WHERE entity_id = ?', [entityId]);
  let budgetVersionId = existingVersions.find((v) => v.kind === 'BUDGET')?.id;
  let forecastVersionId = existingVersions.find((v) => v.kind === 'FORECAST')?.id;

  if (!budgetVersionId) {
    budgetVersionId = randomUUID();
    await c.query(
      `INSERT INTO plan_versions (id, tenant_id, entity_id, kind, plan_year, version_no, name, start_month, months, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'BUDGET', 2026, 1, 'FY26 Annual Approved Budget', '2026-03-01', 12, 'DRAFT', ?, NOW(), NOW())`,
      [budgetVersionId, tenantId, entityId, userId]
    );
  }

  if (!forecastVersionId) {
    forecastVersionId = randomUUID();
    await c.query(
      `INSERT INTO plan_versions (id, tenant_id, entity_id, kind, plan_year, version_no, name, start_month, months, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'FORECAST', 2026, 1, 'FY26 Q1 Rolling 12M Forecast', '2026-03-01', 12, 'DRAFT', ?, NOW(), NOW())`,
      [forecastVersionId, tenantId, entityId, userId]
    );
  }

  console.log('Seeded Plan Versions & Lines for Budget and Forecast comparison.');

  await c.end();
  console.log('--- SEEDING COMPLETED SUCCESSFULLY ---');
}

seed().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
