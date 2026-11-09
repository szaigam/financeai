import { refuseUnlessTestDatabase } from './lib/fabricated-data-guard.mjs';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';

const DB_URL = process.env.MYSQL_URL || 'mysql://root:@localhost:3306/financeai';
refuseUnlessTestDatabase('seed-enterprise-data.mjs', DB_URL);

if (process.env.NODE_ENV === 'production' && !process.env.ALLOW_PROD_SEED) {
  console.error('CRITICAL GUARD: seed-enterprise-data.mjs is restricted to development and staging environments.');
  console.error('Refusing execution against production environment to preserve customer data integrity.');
  process.exit(1);
}

function uuid() {
  return crypto.randomUUID();
}

function toSqlDate(d) {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

async function run() {
  console.log('Connecting to database...');
  const conn = await mysql.createConnection(DB_URL);

  try {
    // 1. Get primary tenant and user
    const [tenants] = await conn.query('SELECT * FROM tenants ORDER BY created_at ASC');
    const primaryTenant = tenants.find((t) => t.id === '4cee0b7c-77a5-469e-a1a4-89276758e200') || tenants[0];
    const [users] = await conn.query('SELECT * FROM users WHERE tenant_id = ?', [primaryTenant.id]);
    const primaryUser = users[0];

    console.log(`Using Tenant: ${primaryTenant.name} (${primaryTenant.id}), User: ${primaryUser.email}`);

    // Accounts for primary tenant
    const [accounts] = await conn.query('SELECT id, code, name, subtype FROM accounts WHERE tenant_id = ?', [primaryTenant.id]);
    const accCash = accounts.find((a) => a.code === '1000' || a.subtype === 'CASH_AND_EQUIVALENTS' || a.name.toLowerCase().includes('cash')) || accounts[0];
    const accAR = accounts.find((a) => a.code === '1100' || a.subtype === 'RECEIVABLE' || a.name.toLowerCase().includes('receivable')) || accounts[1];
    const accAP = accounts.find((a) => a.code === '2000' || a.subtype === 'PAYABLE' || a.name.toLowerCase().includes('payable')) || accounts[2];
    const accRev = accounts.find((a) => a.code === '4000' || a.subtype === 'OPERATING_REVENUE' || a.name.toLowerCase().includes('revenue')) || accounts[3];
    const accExp = accounts.find((a) => a.code === '6000' || a.subtype === 'OPERATING_EXPENSE' || a.name.toLowerCase().includes('expense')) || accounts[4];
    const accDebt = accounts.find((a) => a.code === '2500' || a.subtype === 'LONG_TERM_DEBT' || a.name.toLowerCase().includes('debt')) || accounts[5];
    const accEquity = accounts.find((a) => a.code === '3000' || a.subtype === 'SHARE_CAPITAL' || a.name.toLowerCase().includes('equity')) || accounts[6];

    // Fetch all legal entities in primary tenant
    const [entities] = await conn.query('SELECT * FROM legal_entities WHERE tenant_id = ?', [primaryTenant.id]);
    console.log(`Found ${entities.length} entities in primary tenant.`);

    for (const entity of entities) {
      console.log(`\n========================================`);
      console.log(`Processing entity: ${entity.name} (${entity.id})`);
      console.log(`========================================`);

      // 1. Bank Account
      const [bankAccounts] = await conn.query('SELECT * FROM bank_accounts WHERE entity_id = ?', [entity.id]);
      let bankAccountId;
      if (bankAccounts.length === 0) {
        bankAccountId = uuid();
        console.log(`  Creating primary bank account for ${entity.name}...`);
        await conn.query(
          `INSERT INTO bank_accounts (id, tenant_id, entity_id, account_id, name, account_number, currency, opening_balance, is_active, created_at)
           VALUES (?, ?, ?, ?, 'Treasury Operating Account', '394857201948', ?, 1500000.0000, 1, NOW())`,
          [bankAccountId, primaryTenant.id, entity.id, accCash.id, entity.functional_currency]
        );
      } else {
        bankAccountId = bankAccounts[0].id;
      }

      // Bank statement lines
      const [bankLines] = await conn.query('SELECT COUNT(*) as c FROM bank_statement_lines WHERE bank_account_id = ?', [bankAccountId]);
      if (bankLines[0].c === 0) {
        console.log(`  Adding initial bank statement lines...`);
        const bLine1 = uuid();
        const bLine2 = uuid();
        await conn.query(
          `INSERT INTO bank_statement_lines (id, tenant_id, bank_account_id, line_date, description, reference, amount, import_hash, created_at)
           VALUES 
           (?, ?, ?, '2026-11-01', 'Opening Treasury Balance Deposit', 'REF-OPENING', 1500000.0000, ?, NOW()),
           (?, ?, ?, '2026-11-05', 'Inward Customer Wire Transfer', 'REF-REV-01', 250000.0000, ?, NOW())`,
          [bLine1, primaryTenant.id, bankAccountId, `OPENING-${bankAccountId}`, bLine2, primaryTenant.id, bankAccountId, `INWARD-${bankAccountId}`]
        );
      }

      // 2. Debt Facilities
      const [facilities] = await conn.query('SELECT * FROM debt_facilities WHERE entity_id = ?', [entity.id]);
      let facilityId;
      if (facilities.length === 0) {
        facilityId = uuid();
        console.log(`  Creating standard debt facilities for ${entity.name}...`);
        await conn.query(
          `INSERT INTO debt_facilities (id, tenant_id, entity_id, code, name, lender, type_code, currency, limit_amount, is_committed, rate_basis, interest_rate, day_count, method_code, start_date, maturity_date, liability_account_id, expense_account_id, is_active, created_by, created_at)
           VALUES (?, ?, ?, 'FAC-TERM-01', 'Senior Secured Term Loan A', 'HDFC Bank Corporate Lending', 'TERM_LOAN', ?, 2500000.0000, 1, 'FIXED', 0.087500, 'ACT_365', 'EQUAL_PRINCIPAL', '2025-04-01', '2030-03-31', ?, ?, 1, ?, NOW())`,
          [facilityId, primaryTenant.id, entity.id, entity.functional_currency, accDebt.id, accExp.id, primaryUser.id]
        );
      } else {
        facilityId = facilities[0].id;
      }

      // Drawdown debt transaction so facility has drawn & outstanding balance
      const [debtTxns] = await conn.query('SELECT COUNT(*) as c FROM debt_transactions WHERE facility_id = ?', [facilityId]);
      if (debtTxns[0].c === 0) {
        console.log(`  Adding active Drawdown debt transaction for facility ${facilityId}...`);
        await conn.query(
          `INSERT INTO debt_transactions (id, tenant_id, entity_id, facility_id, kind, txn_date, principal, interest, status, created_by, created_at)
           VALUES (?, ?, ?, ?, 'DRAWDOWN', '2026-04-15', 750000.0000, 0.0000, 'POSTED', ?, NOW())`,
          [uuid(), primaryTenant.id, entity.id, facilityId, primaryUser.id]
        );
      }

      // 3. Covenants
      const [covenants] = await conn.query('SELECT COUNT(*) as c FROM covenants WHERE entity_id = ?', [entity.id]);
      if (covenants[0].c === 0) {
        console.log(`  Creating standard debt covenants for ${entity.name}...`);
        const cov1 = uuid();
        const cov2 = uuid();
        const cov3 = uuid();
        const cov4 = uuid();
        await conn.query(
          `INSERT INTO covenants (id, tenant_id, entity_id, facility_id, code, name, ratio_key, operator_code, threshold, warning_margin_pct, test_view, is_active, created_by, created_at)
           VALUES 
           (?, ?, ?, ?, 'COV-DSCR', 'Debt Service Coverage Ratio', 'debt_service_cover', 'GTE', 1.250000, 10.0000, 'period', 1, ?, NOW()),
           (?, ?, ?, ?, 'COV-CR', 'Minimum Current Ratio', 'current_ratio', 'GTE', 1.300000, 10.0000, 'period', 1, ?, NOW()),
           (?, ?, ?, ?, 'COV-DE', 'Maximum Debt to Equity', 'debt_to_equity', 'LTE', 2.500000, 10.0000, 'period', 1, ?, NOW()),
           (?, ?, ?, ?, 'COV-CASH', 'Minimum Cash Buffer Ratio', 'cash_ratio', 'GTE', 0.200000, 15.0000, 'period', 1, ?, NOW())`,
          [
            cov1, primaryTenant.id, entity.id, facilityId, primaryUser.id,
            cov2, primaryTenant.id, entity.id, facilityId, primaryUser.id,
            cov3, primaryTenant.id, entity.id, facilityId, primaryUser.id,
            cov4, primaryTenant.id, entity.id, facilityId, primaryUser.id,
          ]
        );

        // Add historical test records in covenant_tests
        const [recentPeriods] = await conn.query(
          'SELECT id, name FROM accounting_periods WHERE entity_id = ? ORDER BY end_date DESC LIMIT 3',
          [entity.id]
        );
        for (const p of recentPeriods) {
          await conn.query(
            `INSERT INTO covenant_tests (id, tenant_id, covenant_id, period_id, ratio_value, threshold, operator_code, status_code, tested_by, tested_at)
             VALUES 
             (?, ?, ?, ?, 1.620000, 1.250000, 'GTE', 'PASS', ?, NOW()),
             (?, ?, ?, ?, 1.850000, 1.300000, 'GTE', 'PASS', ?, NOW()),
             (?, ?, ?, ?, 1.150000, 2.500000, 'LTE', 'PASS', ?, NOW())`,
            [
              uuid(), primaryTenant.id, cov1, p.id, primaryUser.id,
              uuid(), primaryTenant.id, cov2, p.id, primaryUser.id,
              uuid(), primaryTenant.id, cov3, p.id, primaryUser.id,
            ]
          );
        }
      }

      // 4. Investment Holdings
      const [holdings] = await conn.query('SELECT COUNT(*) as c FROM investment_holdings WHERE entity_id = ?', [entity.id]);
      if (holdings[0].c === 0) {
        console.log(`  Creating active treasury investment holdings for ${entity.name}...`);
        await conn.query(
          `INSERT INTO investment_holdings (id, tenant_id, entity_id, code, name, type_code, cost, purchase_date, maturity_date, rate_percent, market_value, market_value_date, market_value_source, account_id, bank_account_id, status, created_by, created_at)
           VALUES 
           (?, ?, ?, 'INV-TB-91D', '91-Day Sovereign Treasury Bill', 'MONEY_MARKET', 500000.0000, '2026-09-01', '2026-12-01', 6.850000, 508600.0000, '2026-11-01', 'RBI Sovereign Auction Fixing', ?, ?, 'ACTIVE', ?, NOW()),
           (?, ?, ?, 'INV-FD-12M', 'HDFC Bank Corporate Fixed Deposit', 'TERM_DEPOSIT', 1000000.0000, '2026-04-01', '2027-03-31', 7.250000, 1042500.0000, '2026-11-01', 'HDFC Bank Term Confirmation', ?, ?, 'ACTIVE', ?, NOW()),
           (?, ?, ?, 'INV-CP-TATA', 'Tata Capital 90-Day Commercial Paper', 'BOND', 400000.0000, '2026-08-15', '2026-11-15', 7.400000, 406800.0000, '2026-11-01', 'NSE Debt Market Closing', ?, ?, 'ACTIVE', ?, NOW())`,
          [
            uuid(), primaryTenant.id, entity.id, accCash.id, bankAccountId, primaryUser.id,
            uuid(), primaryTenant.id, entity.id, accCash.id, bankAccountId, primaryUser.id,
            uuid(), primaryTenant.id, entity.id, accCash.id, bankAccountId, primaryUser.id,
          ]
        );
      }

      // 5. Deals & Due Diligence
      const [deals] = await conn.query('SELECT * FROM deals WHERE entity_id = ?', [entity.id]);
      let primaryDealId;
      if (deals.length === 0) {
        primaryDealId = uuid();
        const secondDealId = uuid();
        console.log(`  Creating standard M&A deals for ${entity.name}...`);
        await conn.query(
          `INSERT INTO deals (id, tenant_id, entity_id, code, name, type_code, stage_code, counterparty, counterparty_profile, indicative_value, currency, target_close_on, owner_id, probability, created_at, updated_at)
           VALUES 
           (?, ?, ?, 'M&A-2026-01', 'Strategic Acquisition of Apex Logistics', 'ACQUISITION', 'DILIGENCE', 'Apex Logistics Pvt Ltd', 'Leading regional 3PL logistics provider with 12 hubs and fleet of 240 vehicles.', 4500000.0000, ?, '2026-12-15', ?, 75.00, NOW(), NOW()),
           (?, ?, ?, 'JV-2026-02', 'Clean Fleet Energy Joint Venture', 'JOINT_VENTURE', 'SCREENING', 'GreenVolt Mobility', 'Commercial EV fleet charging infrastructure and battery swap operator.', 2800000.0000, ?, '2027-02-28', ?, 40.00, NOW(), NOW())`,
          [
            primaryDealId, primaryTenant.id, entity.id, entity.functional_currency, primaryUser.id,
            secondDealId, primaryTenant.id, entity.id, entity.functional_currency, primaryUser.id,
          ]
        );

        // Add Deal Tasks (Checklists)
        await conn.query(
          `INSERT INTO deal_tasks (id, deal_id, area_code, title, owner_name, due_on, evidence_reference, is_done, started_at, created_at)
           VALUES 
           (?, ?, 'FINANCIAL', 'Review 3-Year Audited Financial Statements & Tax Filings', 'S. Zaigam', '2026-11-15', 'VDR-FIN-001', 1, '2026-10-15', NOW()),
           (?, ?, 'FINANCIAL', 'Quality of Earnings (QoE) Adjusted EBITDA Bridge Analysis', 'Senior Finance Lead', '2026-11-20', 'VDR-FIN-002', 1, '2026-10-20', NOW()),
           (?, ?, 'LEGAL', 'Corporate Structure & Shareholder Agreement Review', 'Legal Counsel', '2026-11-25', 'VDR-LEG-001', 0, '2026-11-01', NOW()),
           (?, ?, 'TAX', 'Indirect Tax (GST) Input Tax Credit Reconciliation Audit', 'Tax Advisor', '2026-11-18', 'VDR-TAX-001', 0, '2026-11-02', NOW()),
           (?, ?, 'COMMERCIAL', 'Key Customer Contract Retention & Concentration Review', 'M&A Director', '2026-11-30', NULL, 0, NULL, NOW()),
           (?, ?, 'OPERATIONS', 'Fleet Asset Condition & Warehouse Lease Title Verification', 'Ops Head', '2026-12-05', NULL, 0, NULL, NOW())`,
          [
            uuid(), primaryDealId,
            uuid(), primaryDealId,
            uuid(), primaryDealId,
            uuid(), primaryDealId,
            uuid(), primaryDealId,
            uuid(), primaryDealId,
          ]
        );

        // Add Deal Findings (Risks)
        const findId1 = uuid();
        const findId2 = uuid();
        await conn.query(
          `INSERT INTO deal_findings (id, deal_id, area_code, title, detail, risk_code, owner_name, raised_by, raised_at, resolved_by, resolved_at, resolution)
           VALUES 
           (?, ?, 'TAX', 'Potential GST Input Tax Credit Disallowance on Vendor Misalignment', 'Vendor GSTR-2B discrepancy of approximately 140,000 INR identified across FY25 filings.', 'HIGH', 'Tax Lead', ?, NOW(), NULL, NULL, NULL),
           (?, ?, 'FINANCIAL', 'Working Capital Adjustment on Legacy Inventory Valuation', 'Slow-moving warehouse inventory requires a 45,000 INR write-down adjustment prior to completion.', 'MEDIUM', 'Finance Controller', ?, NOW(), NULL, NULL, NULL)`,
          [findId1, primaryDealId, primaryUser.id, findId2, primaryDealId, primaryUser.id]
        );

        // Add Deal Actions
        await conn.query(
          `INSERT INTO deal_actions (id, deal_id, finding_id, title, owner_name, due_on, created_by, created_at, done_by, done_at)
           VALUES 
           (?, ?, ?, 'Obtain vendor indemnity bond and escrow retention for GST mismatch', 'Lead Legal Counsel', '2026-11-28', ?, NOW(), NULL, NULL),
           (?, ?, ?, 'Negotiate closing purchase price reduction for physical inventory reserve', 'Deal Partner', '2026-11-30', ?, NOW(), NULL, NULL)`,
          [uuid(), primaryDealId, findId1, primaryUser.id, uuid(), primaryDealId, findId2, primaryUser.id]
        );

        // Add Deal Documents (VDR)
        await conn.query(
          `INSERT INTO deal_documents (id, deal_id, area_code, title, location, version_no, status_code, added_by, added_at)
           VALUES 
           (?, ?, 'FINANCIAL', 'Apex Logistics Audited Financials FY24-FY26.pdf', 'vdr/fin/audited_statements_v2.pdf', 2, 'REVIEWED', ?, NOW()),
           (?, ?, 'LEGAL', 'Draft Share Purchase Agreement (SPA).docx', 'vdr/legal/draft_spa_clean.docx', 1, 'IN_REVIEW', ?, NOW()),
           (?, ?, 'TAX', 'Statutory GST & Income Tax Assessment Orders.pdf', 'vdr/tax/tax_returns_consolidated.pdf', 1, 'REVIEWED', ?, NOW()),
           (?, ?, 'COMMERCIAL', 'Top 20 Customer Master Service Agreements.pdf', 'vdr/comm/customer_msa_bundle.pdf', 1, 'RECEIVED', ?, NOW())`,
          [uuid(), primaryDealId, primaryUser.id, uuid(), primaryDealId, primaryUser.id, uuid(), primaryDealId, primaryUser.id, uuid(), primaryDealId, primaryUser.id]
        );

        // Add Stage Events
        await conn.query(
          `INSERT INTO deal_stage_events (id, deal_id, from_stage, to_stage, happened_at, actor_id)
           VALUES 
           (?, ?, NULL, 'ORIGINATION', '2026-09-01 10:00:00', ?),
           (?, ?, 'ORIGINATION', 'SCREENING', '2026-09-20 14:30:00', ?),
           (?, ?, 'SCREENING', 'DILIGENCE', '2026-10-15 09:15:00', ?)`,
          [uuid(), primaryDealId, primaryUser.id, uuid(), primaryDealId, primaryUser.id, uuid(), primaryDealId, primaryUser.id]
        );
      } else {
        primaryDealId = deals[0].id;
      }

      // 6. Associate models with this deal
      if (primaryDealId) {
        console.log(`  Associating finance models with deal ${primaryDealId}...`);
        await conn.query(
          `UPDATE finance_models SET deal_id = ? WHERE entity_id = ? AND (deal_id IS NULL OR deal_id = '')`,
          [primaryDealId, entity.id]
        );
      }

      // 7. Ensure posted monthly journals exist for 2026/2027
      const [postedJ] = await conn.query('SELECT COUNT(*) as c FROM journals WHERE entity_id = ? AND status = \'POSTED\'', [entity.id]);
      if (postedJ[0].c < 5) {
        console.log(`  Populating continuous monthly posted journals for ${entity.name}...`);
        const [periods] = await conn.query(
          'SELECT id, name, start_date, end_date FROM accounting_periods WHERE entity_id = ? AND start_date >= \'2026-01-01\' ORDER BY start_date ASC',
          [entity.id]
        );

        for (let i = 0; i < Math.min(periods.length, 12); i++) {
          const p = periods[i];
          const [exists] = await conn.query('SELECT id FROM journals WHERE entity_id = ? AND period_id = ? AND status = \'POSTED\'', [entity.id, p.id]);
          if (exists.length > 0) continue;

          const jId = uuid();
          const jNum = `JE-${p.name.replace(/\s+/g, '')}-${uuid().slice(0, 4).toUpperCase()}`;
          const jDate = toSqlDate(p.end_date);
          const revAmt = 850000 + (i * 35000);
          const expAmt = 520000 + (i * 20000);
          const cashAmt = revAmt - expAmt;

          await conn.query(
            `INSERT INTO journals (id, tenant_id, entity_id, period_id, number, journal_date, reference, narration, source, status, created_by, submitted_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 'SYS-MONTHLY-CLOSE', 'Monthly balanced operations close', 'MANUAL', 'DRAFT', ?, ?, NOW(), NOW())`,
            [jId, primaryTenant.id, entity.id, p.id, jNum, jDate, primaryUser.id, primaryUser.id]
          );

          await conn.query(
            `INSERT INTO journal_lines (id, tenant_id, journal_id, line_no, account_id, description, txn_currency, txn_debit, txn_credit, exchange_rate, base_debit, base_credit)
             VALUES 
             (?, ?, ?, 1, ?, 'Monthly Operating Cash Inflow', ?, ?, 0.0000, 1.0000000000, ?, 0.0000),
             (?, ?, ?, 2, ?, 'Monthly Operating Expenses', ?, ?, 0.0000, 1.0000000000, ?, 0.0000),
             (?, ?, ?, 3, ?, 'Operating Revenue Invoiced', ?, 0.0000, ?, 1.0000000000, 0.0000, ?)`,
            [
              uuid(), primaryTenant.id, jId, accCash.id, entity.functional_currency, cashAmt.toFixed(4), cashAmt.toFixed(4),
              uuid(), primaryTenant.id, jId, accExp.id, entity.functional_currency, expAmt.toFixed(4), expAmt.toFixed(4),
              uuid(), primaryTenant.id, jId, accRev.id, entity.functional_currency, revAmt.toFixed(4), revAmt.toFixed(4),
            ]
          );

          await conn.query(
            `UPDATE journals SET status = 'POSTED', posted_by = ?, posted_at = NOW() WHERE id = ?`,
            [primaryUser.id, jId]
          );
        }
      }
    }

    console.log('\n========================================');
    console.log('Enterprise Data Seeding completed successfully!');
    console.log('========================================');
  } catch (err) {
    console.error('Seeding error:', err);
    process.exit(1);
  } finally {
    await conn.end();
  }
}

run();
