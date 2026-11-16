-- 084_global_master_navigation_and_standards.sql
-- Global Master Implementation: International Accounting Standards Reference Registry and 13-Group Side-Menu Architecture

CREATE TABLE IF NOT EXISTS standards_reference_registry (
  standard_id VARCHAR(32) PRIMARY KEY,
  standard_name VARCHAR(128) NOT NULL,
  applicable_jurisdiction VARCHAR(64) NOT NULL,
  effective_date VARCHAR(16) NOT NULL,
  version VARCHAR(16) NOT NULL,
  applicable_entity_types VARCHAR(128) NOT NULL,
  accounting_treatment TEXT NOT NULL,
  calculation_impact TEXT NOT NULL,
  source_reference VARCHAR(128) NOT NULL,
  approval_status VARCHAR(24) NOT NULL DEFAULT 'APPROVED',
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL
);
-- @@
INSERT INTO standards_reference_registry (
  standard_id, standard_name, applicable_jurisdiction, effective_date, version,
  applicable_entity_types, accounting_treatment, calculation_impact, source_reference, approval_status, created_at, updated_at
) VALUES
  ('IFRS_15', 'IFRS 15 - Revenue from Contracts with Customers', 'Global (IFRS)', '2018-01-01', '2024.1',
   'All commercial entities reporting under IFRS',
   'Comprehensive 5-step model for revenue recognition: identify contract, identify performance obligations, determine transaction price, allocate price, recognize upon satisfaction.',
   'Determines Net Revenue timing; classifies contra-revenue, discounts, rebates, and variable consideration directly against gross revenue.',
   'IASB IFRS 15 / IFRIC guidance', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_606', 'ASC 606 - Revenue from Contracts with Customers', 'United States (US GAAP)', '2018-01-01', '2024.1',
   'All public and non-public US entities',
   'Core principle to recognize revenue depicting transfer of promised goods/services to customers in amount reflecting consideration entitled.',
   'Standardizes Gross to Net Revenue adjustments; excludes sales taxes collected from customers from top-line revenue.',
   'FASB Accounting Standards Codification Topic 606', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IND_AS_115', 'Ind AS 115 - Revenue from Contracts with Customers', 'India (Ind AS / MCA)', '2018-04-01', '2024.1',
   'All Indian companies transitioning under Companies (Ind AS) Rules',
   '5-step revenue framework aligned with IFRS 15, integrated with Schedule III presentation requirements.',
   'Separates operational revenue from other operating income; dictates contract asset and contract liability classification.',
   'Ministry of Corporate Affairs (MCA) Notification G.S.R. 310(E)', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IFRS_16', 'IFRS 16 - Leases', 'Global (IFRS)', '2019-01-01', '2024.1',
   'All lessees and lessors reporting under IFRS',
   'Single lessee accounting model recognizing Right-of-Use (ROU) assets and lease liabilities for all leases over 12 months.',
   'Replaces operating lease expense with Depreciation of ROU asset and Interest on lease liability, expanding EBITDA and Operating Cash Flow.',
   'IASB IFRS 16', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_842', 'ASC 842 - Leases', 'United States (US GAAP)', '2019-01-01', '2024.1',
   'All US entities with leasing arrangements',
   'Dual classification model: Operating Leases and Finance Leases both appear on Balance Sheet, but Operating Lease retains single operating expense.',
   'Finance leases bifurcate D&A and Interest; Operating leases maintain straight-line OPEX impact on EBITDA.',
   'FASB ASC Topic 842', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IND_AS_116', 'Ind AS 116 - Leases', 'India (Ind AS)', '2019-04-01', '2024.1',
   'Indian companies covered by Ind AS roadmap',
   'Harmonized with IFRS 16: requires full capitalization of leases on balance sheet with ROU asset and discounted liability.',
   'Shifts operating lease outflows to financing activities (principal portion) and operating activities (interest portion).',
   'MCA Ind AS 116 Notification', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IFRS_9', 'IFRS 9 - Financial Instruments', 'Global (IFRS)', '2018-01-01', '2024.1',
   'All entities holding financial assets or financial liabilities',
   'Forward-looking 3-stage Expected Credit Loss (ECL) model based on lifetime or 12-month default probabilities.',
   'Calculates dynamic ECL impairment allowances (PD * LGD * EAD) directly impacting profit before tax and trade receivables carrying value.',
   'IASB IFRS 9 Financial Instruments', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_326', 'ASC 326 - Financial Instruments - Credit Losses (CECL)', 'United States (US GAAP)', '2020-01-01', '2024.1',
   'US public and non-public business entities',
   'Current Expected Credit Losses (CECL) methodology requiring estimation of contractual cash flow losses over entire life.',
   'Establishes allowance for credit losses contra-asset against trade receivables and debt securities.',
   'FASB ASC Topic 326', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IND_AS_109', 'Ind AS 109 - Financial Instruments', 'India (Ind AS)', '2016-04-01', '2024.1',
   'Indian entities reporting under Ind AS',
   'Impairment matrix approach for trade receivables without significant financing component; fair value measurement for investments.',
   'Drives provision for bad and doubtful debts calculation based on historical loss rates and forward-looking economic adjustments.',
   'MCA Ind AS 109', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IAS_1', 'IAS 1 - Presentation of Financial Statements', 'Global (IFRS)', '2005-01-01', '2024.1',
   'All general purpose financial reporting entities',
   'Prescribes basis for presenting general purpose financial statements to ensure comparability across periods and entities.',
   'Governs classified Balance Sheet (Current vs Non-Current), comprehensive income structure, and common-size vertical disclosures.',
   'IASB IAS 1', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_205', 'ASC 205 - Presentation of Financial Statements', 'United States (US GAAP)', '2009-01-01', '2024.1',
   'All US entities preparing financial statements',
   'Baseline standards for balance sheet, income statement, and statement of stockholders equity presentation.',
   'Establishes working capital classification standards and presentation of continuing vs discontinued operations.',
   'FASB ASC Topic 205', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IAS_7', 'IAS 7 - Statement of Cash Flows', 'Global (IFRS)', '1994-01-01', '2024.1',
   'All reporting entities',
   'Mandates presentation of cash flows classified by Operating, Investing, and Financing activities using Direct or Indirect method.',
   'Reconciles Profit Before Tax to Operating Cash Flow via non-cash adjustments and working capital changes; checks Opening Cash + Net Change = Closing Cash.',
   'IASB IAS 7', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_230', 'ASC 230 - Statement of Cash Flows', 'United States (US GAAP)', '1989-01-01', '2024.1',
   'All US business enterprises',
   'Classification of cash receipts and cash payments into operating, investing, and financing activities.',
   'Enforces strict classification of interest paid and received as operating; dividends paid as financing.',
   'FASB ASC Topic 230', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IAS_16', 'IAS 16 - Property, Plant and Equipment', 'Global (IFRS)', '2005-01-01', '2024.1',
   'All commercial entities with tangible capital assets',
   'Cost model and revaluation model for PPE; componentization and depreciation over useful economic lives.',
   'Drives Capital Expenditures (Capex) roll-forward: Capex = Net PPE delta + Current Depreciation - Disposals; enforces carrying value.',
   'IASB IAS 16', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_360', 'ASC 360 - Property, Plant and Equipment', 'United States (US GAAP)', '2001-01-01', '2024.1',
   'US corporations and entities holding long-lived assets',
   'Historical cost less accumulated depreciation; strict two-step impairment test (recoverability test followed by fair value measurement).',
   'Governs depreciation schedules (straight-line, declining balance) and asset retirement obligations.',
   'FASB ASC Topic 360', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IAS_12', 'IAS 12 - Income Taxes', 'Global (IFRS)', '1998-01-01', '2024.1',
   'All commercial entities subject to income taxes',
   'Balance sheet liability method for recognizing current tax and deferred tax assets/liabilities on temporary timing differences.',
   'Computes Effective Tax Rate (ETR = Total Tax Expense / Profit Before Tax) and deferred tax balance roll-forward.',
   'IASB IAS 12', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_740', 'ASC 740 - Income Taxes', 'United States (US GAAP)', '1992-01-01', '2024.1',
   'All US entities subject to federal, state, and local taxes',
   'Asset and liability method for corporate income taxes, including evaluation of uncertain tax positions (FIN 48) and valuation allowances.',
   'Calculates provision for income taxes and effective tax rate reconciliation to federal statutory rate.',
   'FASB ASC Topic 740', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IAS_21', 'IAS 21 - The Effects of Changes in Foreign Exchange Rates', 'Global (IFRS)', '2005-01-01', '2024.1',
   'Entities with foreign operations or foreign currency transactions',
   'Defines functional currency vs presentation currency; translation of BS at closing rate and P&L at transaction or average rates.',
   'Calculates realized FX gains/losses in P&L and unrealized foreign currency translation reserve (CTA) in Other Comprehensive Income.',
   'IASB IAS 21', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_830', 'ASC 830 - Foreign Currency Matters', 'United States (US GAAP)', '1982-01-01', '2024.1',
   'US entities operating in multiple functional currencies',
   'Remeasurement and translation procedures for foreign currency entities into US Dollar presentation currency.',
   'Drives Cumulative Translation Adjustment (CTA) within Stockholders Equity and transaction gains/losses in operating income.',
   'FASB ASC Topic 830', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IAS_36', 'IAS 36 - Impairment of Assets', 'Global (IFRS)', '2004-01-01', '2024.1',
   'Entities holding non-current assets and goodwill',
   'Requires asset carrying amount to be compared with recoverable amount (higher of Fair Value Less Costs to Sell and Value in Use).',
   'Impairment losses recognized immediately in P&L, reducing asset base and Invested Capital in ROIC calculations.',
   'IASB IAS 36', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IFRS_3', 'IFRS 3 - Business Combinations', 'Global (IFRS)', '2008-01-01', '2024.1',
   'Entities engaging in mergers and acquisitions',
   'Acquisition method requiring identification of acquirer, acquisition date, recognition of identifiable assets/liabilities at fair value.',
   'Computes Goodwill = Consideration Transferred + NCI - Fair Value of Net Identifiable Assets; drives M&A pro-forma statements.',
   'IASB IFRS 3', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_805', 'ASC 805 - Business Combinations', 'United States (US GAAP)', '2009-01-01', '2024.1',
   'US business entities acquiring controlling interest in businesses',
   'Requires full fair-value recognition of assets acquired, liabilities assumed, and any noncontrolling interest at closing date.',
   'Determines Purchase Price Allocation (PPA), intangible asset valuation, and subsequent goodwill non-amortization impairment model.',
   'FASB ASC Topic 805', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IFRS_10', 'IFRS 10 - Consolidated Financial Statements', 'Global (IFRS)', '2013-01-01', '2024.1',
   'Parent entities with one or more subsidiaries',
   'Single control-based consolidation model requiring parent to consolidate all entities it controls, regardless of equity percentage.',
   'Governs 100% elimination of intercompany balances, intercompany profit in inventory, and allocation of profit/equity to NCI.',
   'IASB IFRS 10', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('ASC_810', 'ASC 810 - Consolidation', 'United States (US GAAP)', '2009-01-01', '2024.1',
   'US corporate groups and holding entities',
   'Dual model: Variable Interest Entity (VIE) consolidation where entity is primary beneficiary, and Voting Interest Entity model.',
   'Enforces complete intercompany transaction matching and elimination across consolidated balance sheets and revenue.',
   'FASB ASC Topic 810', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00'),
  ('IFRS_18', 'IFRS 18 - Presentation and Disclosure in Financial Statements', 'Global (IFRS)', '2027-01-01', '2024.1',
   'Entities reporting under IFRS (effective FY2027 with early adoption permitted)',
   'Introduces three defined categories in statement of profit or loss: Operating, Investing, and Financing; standardizes operating profit subtotal.',
   'Mandates Management Performance Measures (MPM) reconciliation to nearest IFRS metric, elevating comparability and transparency.',
   'IASB IFRS 18 (Issued April 2024)', 'APPROVED', '2026-11-13 00:00:00', '2026-11-13 00:00:00')
ON DUPLICATE KEY UPDATE
  standard_name = VALUES(standard_name),
  applicable_jurisdiction = VALUES(applicable_jurisdiction),
  effective_date = VALUES(effective_date),
  version = VALUES(version),
  applicable_entity_types = VALUES(applicable_entity_types),
  accounting_treatment = VALUES(accounting_treatment),
  calculation_impact = VALUES(calculation_impact),
  source_reference = VALUES(source_reference),
  approval_status = VALUES(approval_status),
  updated_at = VALUES(updated_at);
-- @@
-- Ensure the 13 canonical top-level navigation groups exist in modules table (parent containers have permission_code = NULL)
INSERT INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, release_state_code) VALUES
  ('dashboard', NULL, 'Dashboard', 'LayoutDashboard', '/dashboard', NULL, 1, 1, 'PUBLISHED'),
  ('data', NULL, 'Data & Integrations', 'Plug', '/data', NULL, 2, 0, 'PUBLISHED'),
  ('accounting', NULL, 'Accounting', 'BookOpen', '/accounting', NULL, 3, 0, 'PUBLISHED'),
  ('financial-statements', NULL, 'Financial Statements', 'FileText', '/financial-statements', NULL, 4, 0, 'PUBLISHED'),
  ('analysis', NULL, 'Financial Analysis', 'LineChart', '/analysis', NULL, 5, 0, 'PUBLISHED'),
  ('fpa', NULL, 'FP&A & Forecasting', 'TrendingUp', '/fpa', NULL, 6, 0, 'PUBLISHED'),
  ('treasury', NULL, 'Treasury & Cash Management', 'Wallet', '/treasury', NULL, 7, 0, 'PUBLISHED'),
  ('corporate-finance', NULL, 'Corporate Finance', 'Building2', '/corporate-finance', NULL, 8, 0, 'PUBLISHED'),
  ('investment-banking', NULL, 'Investment Banking & Valuation', 'Briefcase', '/investment-banking', NULL, 9, 0, 'PUBLISHED'),
  ('risk', NULL, 'Risk & Compliance', 'ShieldCheck', '/risk', NULL, 10, 0, 'PUBLISHED'),
  ('intelligence', NULL, 'Analytics & Intelligence', 'Bot', '/intelligence', NULL, 11, 0, 'PUBLISHED'),
  ('automation', NULL, 'Automation & Workflows', 'Workflow', '/automation', NULL, 12, 0, 'PUBLISHED'),
  ('admin', NULL, 'Administration', 'Cog', '/administration', NULL, 13, 1, 'PUBLISHED')
ON DUPLICATE KEY UPDATE
  parent_code = NULL,
  label = VALUES(label),
  icon = VALUES(icon),
  route = VALUES(route),
  sort_order = VALUES(sort_order),
  always_included = VALUES(always_included),
  release_state_code = 'PUBLISHED';
-- @@
-- Reparent child modules to the 13 canonical top-level parents and update namespace routes
UPDATE modules SET parent_code = 'dashboard', route = '/dashboard/overview' WHERE code = 'overview';
-- @@
UPDATE modules SET parent_code = 'dashboard', route = '/dashboard/tasks' WHERE code = 'tasks';
-- @@
UPDATE modules SET parent_code = 'dashboard', route = '/dashboard/notifications' WHERE code = 'notifications';
-- @@
UPDATE modules SET parent_code = 'dashboard', route = '/dashboard/activity' WHERE code = 'recent-activity';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/workspace/account' WHERE code = 'account';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/clients' WHERE code = 'clients';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/support' WHERE code = 'support';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/overview' WHERE code = 'accounting-overview';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/chart' WHERE code = 'chart';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/ledger' WHERE code = 'ledger';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/journals' WHERE code = 'journals';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/trial-balance' WHERE code = 'trial-balance';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/payables' WHERE code = 'payable';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/purchase-orders' WHERE code = 'purchasing';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/receivables' WHERE code = 'receivable';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/collections' WHERE code = 'collections';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/banking' WHERE code = 'bank-rec';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/fixed-assets' WHERE code = 'fixed-assets';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/inventory' WHERE code = 'inventory';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/expenses' WHERE code = 'expenses';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/tax' WHERE code = 'tax';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/intercompany' WHERE code = 'intercompany';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/currency-revaluation' WHERE code = 'fx-revaluation';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounts/payroll' WHERE code = 'payroll';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounts/projects' WHERE code = 'projects';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/recurring-journals' WHERE code = 'recurring-journals';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/close' WHERE code = 'close';
-- @@
UPDATE modules SET parent_code = 'accounting', route = '/accounting/close-checklist' WHERE code = 'close-checklist';
-- @@
UPDATE modules SET parent_code = 'financial-statements', route = '/financial-statements/overview' WHERE code = 'statements';
-- @@
UPDATE modules SET parent_code = 'financial-statements', route = '/financial-statements/consolidated' WHERE code = 'consolidated-statements';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/overview' WHERE code = 'sync-overview';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/statements' WHERE code = 'statement-upload';
-- @@
UPDATE modules SET parent_code = 'data', route = '/integrations/files' WHERE code = 'data-imports';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/pdf' WHERE code = 'int-pdf';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/sheets' WHERE code = 'int-sheets';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/market-data' WHERE code = 'int-market';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/quickbooks' WHERE code = 'int-quickbooks';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/xero' WHERE code = 'int-xero';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/zoho' WHERE code = 'int-zoho';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/tally' WHERE code = 'int-tally';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/sap' WHERE code = 'int-sap';
-- @@
UPDATE modules SET parent_code = 'data', route = '/data/power-bi' WHERE code = 'int-powerbi';
-- @@
UPDATE modules SET parent_code = 'analysis', route = '/analysis/overview' WHERE code = 'finance-overview';
-- @@
UPDATE modules SET parent_code = 'analysis', route = '/analysis/statements' WHERE code = 'financial-analysis';
-- @@
UPDATE modules SET parent_code = 'analysis', route = '/analysis/ratios' WHERE code = 'ratios';
-- @@
UPDATE modules SET parent_code = 'analysis', route = '/analysis/working-capital' WHERE code = 'working-capital';
-- @@
UPDATE modules SET parent_code = 'fpa', route = '/fpa/budgets' WHERE code = 'budgeting';
-- @@
UPDATE modules SET parent_code = 'fpa', route = '/fpa/forecasts' WHERE code = 'forecasting';
-- @@
UPDATE modules SET parent_code = 'fpa', route = '/fpa/planning' WHERE code = 'planning';
-- @@
UPDATE modules SET parent_code = 'fpa', route = '/fpa/scenarios' WHERE code = 'scenarios';
-- @@
UPDATE modules SET parent_code = 'treasury', route = '/treasury/cash-flow-forecast' WHERE code = 'cash-flow-mgmt';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', route = '/corporate-finance/overview' WHERE code = 'corporate-overview';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', route = '/corporate-finance/capital-structure' WHERE code = 'capital-structure';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', route = '/corporate-finance/wacc' WHERE code = 'wacc';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', route = '/corporate-finance/capital-budgeting' WHERE code = 'capital-budgeting';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', route = '/corporate-finance/debt-financing' WHERE code = 'debt-financing';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', route = '/corporate-finance/investment-analysis' WHERE code = 'investment-analysis';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', route = '/corporate-finance/modelling' WHERE code = 'modelling';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/valuation' WHERE code = 'valuation';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/dcf' WHERE code = 'dcf';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/comparables' WHERE code = 'comps';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/precedents' WHERE code = 'precedents';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/m-and-a' WHERE code = 'mna';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/merger' WHERE code = 'merger';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/lbo' WHERE code = 'lbo';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/transactions' WHERE code = 'transactions';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/due-diligence' WHERE code = 'due-diligence';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/deals' WHERE code = 'deals';
-- @@
UPDATE modules SET parent_code = 'investment-banking', route = '/investment-banking/pitchbooks' WHERE code = 'pitchbooks';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk/financial' WHERE code = 'financial-risk';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk/credit' WHERE code = 'credit-risk';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk/market' WHERE code = 'market-risk';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk-compliance/liquidity-risk' WHERE code = 'liquidity-risk';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk/operational' WHERE code = 'operational-risk';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk/compliance' WHERE code = 'compliance';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk/audit' WHERE code = 'audit-mgmt';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk/regulatory' WHERE code = 'regulatory';
-- @@
UPDATE modules SET parent_code = 'risk', route = '/risk/anomalies' WHERE code = 'anomalies';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/analytics/reports' WHERE code = 'custom-reports';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/analytics/reports?view=analytics' WHERE code = 'fin-analytics';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/kpis' WHERE code = 'kpi-monitoring';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/assistant' WHERE code = 'ai-cfo';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-accountant' WHERE code = 'ai-accountant';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-analyst' WHERE code = 'ai-analyst';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-auditor' WHERE code = 'ai-auditor';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-banking' WHERE code = 'ai-banking';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-controller' WHERE code = 'ai-controller';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-cost' WHERE code = 'ai-cost';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-fpa' WHERE code = 'ai-fpa';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-risk' WHERE code = 'ai-risk';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-tax' WHERE code = 'ai-tax';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-treasury' WHERE code = 'ai-treasury';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-valuation' WHERE code = 'ai-valuation';
-- @@
UPDATE modules SET parent_code = 'intelligence', route = '/intelligence/copilot-working-capital' WHERE code = 'ai-working-capital';
-- @@
UPDATE modules SET parent_code = 'automation', route = '/automation/rules' WHERE code = 'rules';
-- @@
UPDATE modules SET parent_code = 'automation', route = '/automation/jobs' WHERE code = 'jobs';
-- @@
UPDATE modules SET parent_code = 'automation', route = '/automation/approval-flows' WHERE code = 'approval-flows';
-- @@
UPDATE modules SET parent_code = 'automation', route = '/automation/exceptions' WHERE code = 'exceptions';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/organisation' WHERE code = 'org-settings';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/entities' WHERE code = 'entity-mgmt';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/users' WHERE code = 'users';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/roles' WHERE code = 'roles-access';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/billing' WHERE code = 'billing';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/integrations' WHERE code = 'integrations';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/audit' WHERE code = 'security-audit';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/standards' WHERE code = 'standards';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/exchange-rates' WHERE code = 'rates';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/dimensions' WHERE code = 'dimensions';
-- @@
UPDATE modules SET parent_code = 'admin', route = '/administration/formulas' WHERE code = 'formula-mgmt';
-- @@
-- Remove retired legacy parent rows after reparenting
DELETE FROM plan_modules WHERE module_code IN ('workspace', 'accounts', 'finance', 'corporate', 'banking', 'analytics', 'connectors', 'copilot');
-- @@
DELETE FROM tenant_module_overrides WHERE module_code IN ('workspace', 'accounts', 'finance', 'corporate', 'banking', 'analytics', 'connectors', 'copilot');
-- @@
DELETE FROM module_api_prefixes WHERE module_code IN ('workspace', 'accounts', 'finance', 'corporate', 'banking', 'analytics', 'connectors', 'copilot');
-- @@
DELETE FROM module_dependencies WHERE module_code IN ('workspace', 'accounts', 'finance', 'corporate', 'banking', 'analytics', 'connectors', 'copilot') OR depends_on_code IN ('workspace', 'accounts', 'finance', 'corporate', 'banking', 'analytics', 'connectors', 'copilot');
-- @@
DELETE FROM module_capabilities WHERE module_code IN ('workspace', 'accounts', 'finance', 'corporate', 'banking', 'analytics', 'connectors', 'copilot');
-- @@
DELETE FROM modules WHERE code IN ('workspace', 'accounts', 'finance', 'corporate', 'banking', 'analytics', 'connectors', 'copilot') AND parent_code IS NULL;
-- @@
-- Ensure plan_modules allows access to the 13 canonical top-level groups across standard tiers
INSERT IGNORE INTO plan_modules (plan_code, module_code)
SELECT p.code, m.code FROM plans p CROSS JOIN (
  SELECT 'dashboard' AS code UNION ALL SELECT 'data' UNION ALL SELECT 'accounting' UNION ALL SELECT 'financial-statements'
  UNION ALL SELECT 'analysis' UNION ALL SELECT 'fpa' UNION ALL SELECT 'treasury' UNION ALL SELECT 'corporate-finance'
  UNION ALL SELECT 'investment-banking' UNION ALL SELECT 'risk' UNION ALL SELECT 'intelligence' UNION ALL SELECT 'automation'
  UNION ALL SELECT 'admin'
) m;
