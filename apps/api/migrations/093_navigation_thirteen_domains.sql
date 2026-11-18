-- 093_navigation_thirteen_domains.sql
-- Generated from one specification. The menu becomes 13 domains in the order of the finance workflow, with section
-- headings inside the larger ones (modules.nav_section). Forward-only; no page and no permission is lost:
-- * New menu entries are views of pages that already exist (a statement tab, an analysis mode, a ratio category, a
--   dashboard focus). Each copies the plan entitlement of the page it shows, so no plan gains or loses access.
-- * Twelve AI persona entries become one AI Finance Assistant; the persona is chosen on the page (every plan already
--   includes ai-cfo, which owns /api/copilot). Their favourites and recent entries are removed with them.
-- * Automation's four pages move under Administration; the empty Automation group is removed.
ALTER TABLE modules ADD COLUMN IF NOT EXISTS nav_section VARCHAR(48) NULL AFTER sort_order;
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('dashboard', NULL, 'Executive Dashboard', 'LayoutDashboard', '/dashboard', NULL, 1, 0, NULL);
-- @@
UPDATE modules SET label = 'Executive Dashboard', icon = 'LayoutDashboard', sort_order = 1, always_included = 0, nav_section = NULL WHERE code = 'dashboard';
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'Executive Overview', sort_order = 1, nav_section = NULL, always_included = 1 WHERE code = 'overview';
-- @@
DELETE FROM module_metrics WHERE module_code = 'overview';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('overview', 'revenue_total', 1, 0), ('overview', 'gross_profit', 2, 0), ('overview', 'ebitda', 3, 0), ('overview', 'ebitda_margin', 4, 0), ('overview', 'net_income', 5, 0), ('overview', 'total_assets', 6, 0), ('overview', 'total_liabilities', 7, 1), ('overview', 'total_equity', 8, 0), ('overview', 'cash_balance', 9, 0), ('overview', 'total_debt', 10, 1), ('overview', 'net_debt', 11, 1), ('overview', 'working_capital', 12, 0), ('overview', 'current_ratio', 13, 0), ('overview', 'roe', 14, 0), ('overview', 'roa', 15, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('exec-finance', 'dashboard', 'Finance Dashboard', NULL, '/dashboard/overview?focus=finance', 'reports.read', 2, 0, 'Revenue, profitability and budget against actual, from the calculation engine.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'exec-finance' FROM plan_modules WHERE module_code = 'finance-overview';
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'Finance Dashboard', sort_order = 2, nav_section = NULL, route = '/dashboard/overview?focus=finance' WHERE code = 'exec-finance';
-- @@
DELETE FROM module_metrics WHERE module_code = 'exec-finance';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('exec-finance', 'revenue_total', 1, 0), ('exec-finance', 'gross_profit', 2, 0), ('exec-finance', 'ebitda', 3, 0), ('exec-finance', 'ebitda_margin', 4, 0), ('exec-finance', 'net_income', 5, 0), ('exec-finance', 'net_margin', 6, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('exec-accounting', 'dashboard', 'Accounting Dashboard', NULL, '/dashboard/overview?focus=accounting', 'ledger.read', 3, 0, 'Financial position, ledger balance checks and data quality.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'exec-accounting' FROM plan_modules WHERE module_code = 'accounting-overview';
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'Accounting Dashboard', sort_order = 3, nav_section = NULL, route = '/dashboard/overview?focus=accounting' WHERE code = 'exec-accounting';
-- @@
DELETE FROM module_metrics WHERE module_code = 'exec-accounting';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('exec-accounting', 'total_assets', 1, 0), ('exec-accounting', 'total_liabilities', 2, 1), ('exec-accounting', 'total_equity', 3, 0), ('exec-accounting', 'balance_sheet_difference', 4, 0), ('exec-accounting', 'receivables_balance', 5, 0), ('exec-accounting', 'payables_balance', 6, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('exec-cash', 'dashboard', 'Cash Position', NULL, '/dashboard/overview?focus=cash', 'reports.read', 4, 0, 'Cash, debt, the cash bridge and runway.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'exec-cash' FROM plan_modules WHERE module_code = 'finance-overview';
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'Cash Position', sort_order = 4, nav_section = NULL, route = '/dashboard/overview?focus=cash' WHERE code = 'exec-cash';
-- @@
DELETE FROM module_metrics WHERE module_code = 'exec-cash';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('exec-cash', 'cash_balance', 1, 0), ('exec-cash', 'total_debt', 2, 1), ('exec-cash', 'net_debt', 3, 1), ('exec-cash', 'working_capital', 4, 0), ('exec-cash', 'current_ratio', 5, 0), ('exec-cash', 'cash_ratio', 6, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('exec-performance', 'dashboard', 'Financial Performance', NULL, '/dashboard/overview?focus=performance', 'reports.read', 5, 0, 'Margins, returns and working capital over time.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'exec-performance' FROM plan_modules WHERE module_code = 'finance-overview';
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'Financial Performance', sort_order = 5, nav_section = NULL, route = '/dashboard/overview?focus=performance' WHERE code = 'exec-performance';
-- @@
DELETE FROM module_metrics WHERE module_code = 'exec-performance';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('exec-performance', 'revenue_total', 1, 0), ('exec-performance', 'gross_margin', 2, 0), ('exec-performance', 'ebitda_margin', 3, 0), ('exec-performance', 'net_margin', 4, 0), ('exec-performance', 'roe', 5, 0), ('exec-performance', 'roa', 6, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('exec-insights', 'dashboard', 'Business Insights', NULL, '/dashboard/overview?focus=insights', 'reports.read', 6, 0, 'Findings from the engine and data-quality signals, each citing its figures.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'exec-insights' FROM plan_modules WHERE module_code = 'finance-overview';
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'Business Insights', sort_order = 6, nav_section = NULL, route = '/dashboard/overview?focus=insights' WHERE code = 'exec-insights';
-- @@
DELETE FROM module_metrics WHERE module_code = 'exec-insights';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('exec-insights', 'altman_z', 1, 0), ('exec-insights', 'piotroski_f', 2, 0), ('exec-insights', 'current_ratio', 3, 0), ('exec-insights', 'debt_to_equity', 4, 1);
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'My Tasks', sort_order = 7, nav_section = 'My Workspace', always_included = 1 WHERE code = 'tasks';
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'Notifications', sort_order = 8, nav_section = 'My Workspace', always_included = 1 WHERE code = 'notifications';
-- @@
UPDATE modules SET parent_code = 'dashboard', label = 'Recent Activity', sort_order = 9, nav_section = 'My Workspace', always_included = 1 WHERE code = 'recent-activity';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('accounting', NULL, 'Accounting & General Ledger', 'BookOpen', '/accounting', NULL, 2, 0, NULL);
-- @@
UPDATE modules SET label = 'Accounting & General Ledger', icon = 'BookOpen', sort_order = 2, always_included = 0, nav_section = NULL WHERE code = 'accounting';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Accounting Overview', sort_order = 1, nav_section = NULL WHERE code = 'accounting-overview';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Chart of Accounts', sort_order = 2, nav_section = 'General Ledger' WHERE code = 'chart';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Journal Entries', sort_order = 3, nav_section = 'General Ledger' WHERE code = 'journals';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'General Ledger', sort_order = 4, nav_section = 'General Ledger' WHERE code = 'ledger';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Trial Balance', sort_order = 5, nav_section = 'General Ledger' WHERE code = 'trial-balance';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Recurring Journals', sort_order = 6, nav_section = 'General Ledger' WHERE code = 'recurring-journals';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Accounts Payable', sort_order = 7, nav_section = 'Payables & Receivables' WHERE code = 'payable';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Accounts Receivable', sort_order = 8, nav_section = 'Payables & Receivables' WHERE code = 'receivable';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Purchase Orders', sort_order = 9, nav_section = 'Payables & Receivables' WHERE code = 'purchasing';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Collections & Bad Debts', sort_order = 10, nav_section = 'Payables & Receivables' WHERE code = 'collections';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Expenses', sort_order = 11, nav_section = 'Payables & Receivables' WHERE code = 'expenses';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Banking & Reconciliation', sort_order = 12, nav_section = 'Banking & Tax' WHERE code = 'bank-rec';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Tax Management', sort_order = 13, nav_section = 'Banking & Tax' WHERE code = 'tax';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Fixed Assets', sort_order = 14, nav_section = 'Assets, Inventory & Projects' WHERE code = 'fixed-assets';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Inventory & Costing', sort_order = 15, nav_section = 'Assets, Inventory & Projects' WHERE code = 'inventory';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Project Accounting', sort_order = 16, nav_section = 'Assets, Inventory & Projects', route = '/accounting/projects' WHERE code = 'projects';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Payroll', sort_order = 17, nav_section = 'Assets, Inventory & Projects', route = '/accounting/payroll' WHERE code = 'payroll';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Intercompany Accounting', sort_order = 18, nav_section = 'Group & Currency' WHERE code = 'intercompany';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Currency Revaluation', sort_order = 19, nav_section = 'Group & Currency' WHERE code = 'fx-revaluation';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Financial Close', sort_order = 20, nav_section = 'Period Close' WHERE code = 'close';
-- @@
UPDATE modules SET parent_code = 'accounting', label = 'Close Checklist', sort_order = 21, nav_section = 'Period Close' WHERE code = 'close-checklist';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('financial-statements', NULL, 'Financial Statements', 'FileText', '/financial-statements', NULL, 3, 0, NULL);
-- @@
UPDATE modules SET label = 'Financial Statements', icon = 'FileText', sort_order = 3, always_included = 0, nav_section = NULL WHERE code = 'financial-statements';
-- @@
UPDATE modules SET parent_code = 'financial-statements', label = 'Financial Statements', sort_order = 1, nav_section = NULL WHERE code = 'statements';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('fs-balance-sheet', 'financial-statements', 'Balance Sheet', NULL, '/financial-statements/overview?tab=balance-sheet', 'reports.read', 2, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'fs-balance-sheet' FROM plan_modules WHERE module_code = 'statements';
-- @@
UPDATE modules SET parent_code = 'financial-statements', label = 'Balance Sheet', sort_order = 2, nav_section = NULL, route = '/financial-statements/overview?tab=balance-sheet' WHERE code = 'fs-balance-sheet';
-- @@
DELETE FROM module_metrics WHERE module_code = 'fs-balance-sheet';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('fs-balance-sheet', 'total_assets', 1, 0), ('fs-balance-sheet', 'total_liabilities', 2, 1), ('fs-balance-sheet', 'total_equity', 3, 0), ('fs-balance-sheet', 'balance_sheet_difference', 4, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('fs-income-statement', 'financial-statements', 'Income Statement', NULL, '/financial-statements/overview?tab=income-statement', 'reports.read', 3, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'fs-income-statement' FROM plan_modules WHERE module_code = 'statements';
-- @@
UPDATE modules SET parent_code = 'financial-statements', label = 'Income Statement', sort_order = 3, nav_section = NULL, route = '/financial-statements/overview?tab=income-statement' WHERE code = 'fs-income-statement';
-- @@
DELETE FROM module_metrics WHERE module_code = 'fs-income-statement';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('fs-income-statement', 'revenue_total', 1, 0), ('fs-income-statement', 'gross_profit', 2, 0), ('fs-income-statement', 'ebitda', 3, 0), ('fs-income-statement', 'ebit', 4, 0), ('fs-income-statement', 'profit_before_tax', 5, 0), ('fs-income-statement', 'net_income', 6, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('fs-cash-flow', 'financial-statements', 'Cash Flow Statement', NULL, '/financial-statements/overview?tab=cash-flow', 'reports.read', 4, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'fs-cash-flow' FROM plan_modules WHERE module_code = 'statements';
-- @@
UPDATE modules SET parent_code = 'financial-statements', label = 'Cash Flow Statement', sort_order = 4, nav_section = NULL, route = '/financial-statements/overview?tab=cash-flow' WHERE code = 'fs-cash-flow';
-- @@
DELETE FROM module_metrics WHERE module_code = 'fs-cash-flow';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('fs-cash-flow', 'operating_cash_flow', 1, 0), ('fs-cash-flow', 'investing_cash_flow', 2, 0), ('fs-cash-flow', 'financing_cash_flow', 3, 0), ('fs-cash-flow', 'cash_balance', 4, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('fs-equity', 'financial-statements', 'Statement of Changes in Equity', NULL, '/financial-statements/overview?tab=equity-changes', 'reports.read', 5, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'fs-equity' FROM plan_modules WHERE module_code = 'statements';
-- @@
UPDATE modules SET parent_code = 'financial-statements', label = 'Statement of Changes in Equity', sort_order = 5, nav_section = NULL, route = '/financial-statements/overview?tab=equity-changes' WHERE code = 'fs-equity';
-- @@
DELETE FROM module_metrics WHERE module_code = 'fs-equity';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('fs-equity', 'total_equity', 1, 0), ('fs-equity', 'equity_ratio', 2, 0), ('fs-equity', 'roe', 3, 0);
-- @@
UPDATE modules SET parent_code = 'financial-statements', label = 'Consolidated Statements', sort_order = 6, nav_section = NULL WHERE code = 'consolidated-statements';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('analysis', NULL, 'Financial Analysis & Performance', 'LineChart', '/analysis', NULL, 4, 0, NULL);
-- @@
UPDATE modules SET label = 'Financial Analysis & Performance', icon = 'LineChart', sort_order = 4, always_included = 0, nav_section = NULL WHERE code = 'analysis';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Finance Overview', sort_order = 1, nav_section = NULL WHERE code = 'finance-overview';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Financial Analysis', sort_order = 2, nav_section = NULL WHERE code = 'financial-analysis';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('an-horizontal', 'analysis', 'Horizontal Analysis', NULL, '/analysis/statements?mode=horizontal', 'reports.read', 3, 0, 'Each line against the comparative period: change and change %.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'an-horizontal' FROM plan_modules WHERE module_code = 'financial-analysis';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Horizontal Analysis', sort_order = 3, nav_section = 'Statement Analysis', route = '/analysis/statements?mode=horizontal' WHERE code = 'an-horizontal';
-- @@
DELETE FROM module_metrics WHERE module_code = 'an-horizontal';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('an-horizontal', 'revenue_total', 1, 0), ('an-horizontal', 'net_income', 2, 0), ('an-horizontal', 'total_assets', 3, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('an-vertical', 'analysis', 'Vertical & Common-size Analysis', NULL, '/analysis/statements?mode=common-size', 'reports.read', 4, 0, 'Each line as a share of revenue or total assets.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'an-vertical' FROM plan_modules WHERE module_code = 'financial-analysis';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Vertical & Common-size Analysis', sort_order = 4, nav_section = 'Statement Analysis', route = '/analysis/statements?mode=common-size' WHERE code = 'an-vertical';
-- @@
DELETE FROM module_metrics WHERE module_code = 'an-vertical';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('an-vertical', 'gross_margin', 1, 0), ('an-vertical', 'ebitda_margin', 2, 0), ('an-vertical', 'net_margin', 3, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('an-movement', 'analysis', 'Movement & Variance', NULL, '/analysis/statements?mode=movement', 'reports.read', 5, 0, 'The largest movements between periods, ranked by amount.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'an-movement' FROM plan_modules WHERE module_code = 'financial-analysis';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Movement & Variance', sort_order = 5, nav_section = 'Statement Analysis', route = '/analysis/statements?mode=movement' WHERE code = 'an-movement';
-- @@
DELETE FROM module_metrics WHERE module_code = 'an-movement';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('an-movement', 'revenue_total', 1, 0), ('an-movement', 'net_income', 2, 0), ('an-movement', 'cash_balance', 3, 0);
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Financial Ratios', sort_order = 6, nav_section = 'Ratios & Performance' WHERE code = 'ratios';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('an-profitability', 'analysis', 'Profitability Analysis', NULL, '/analysis/ratios?category=PROFITABILITY', 'reports.read', 7, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'an-profitability' FROM plan_modules WHERE module_code = 'ratios';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Profitability Analysis', sort_order = 7, nav_section = 'Ratios & Performance', route = '/analysis/ratios?category=PROFITABILITY' WHERE code = 'an-profitability';
-- @@
DELETE FROM module_metrics WHERE module_code = 'an-profitability';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('an-profitability', 'gross_margin', 1, 0), ('an-profitability', 'ebitda_margin', 2, 0), ('an-profitability', 'ebit_margin', 3, 0), ('an-profitability', 'net_margin', 4, 0), ('an-profitability', 'roe', 5, 0), ('an-profitability', 'roa', 6, 0), ('an-profitability', 'roce', 7, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('an-liquidity', 'analysis', 'Liquidity Analysis', NULL, '/analysis/ratios?category=LIQUIDITY', 'reports.read', 8, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'an-liquidity' FROM plan_modules WHERE module_code = 'ratios';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Liquidity Analysis', sort_order = 8, nav_section = 'Ratios & Performance', route = '/analysis/ratios?category=LIQUIDITY' WHERE code = 'an-liquidity';
-- @@
DELETE FROM module_metrics WHERE module_code = 'an-liquidity';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('an-liquidity', 'current_ratio', 1, 0), ('an-liquidity', 'quick_ratio', 2, 0), ('an-liquidity', 'cash_ratio', 3, 0), ('an-liquidity', 'defensive_interval', 4, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('an-solvency', 'analysis', 'Solvency Analysis', NULL, '/analysis/ratios?category=SOLVENCY', 'reports.read', 9, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'an-solvency' FROM plan_modules WHERE module_code = 'ratios';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Solvency Analysis', sort_order = 9, nav_section = 'Ratios & Performance', route = '/analysis/ratios?category=SOLVENCY' WHERE code = 'an-solvency';
-- @@
DELETE FROM module_metrics WHERE module_code = 'an-solvency';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('an-solvency', 'debt_to_equity', 1, 1), ('an-solvency', 'debt_to_assets', 2, 1), ('an-solvency', 'interest_cover', 3, 0), ('an-solvency', 'net_debt_to_ebitda', 4, 1);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('an-efficiency', 'analysis', 'Efficiency Analysis', NULL, '/analysis/ratios?category=EFFICIENCY', 'reports.read', 10, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'an-efficiency' FROM plan_modules WHERE module_code = 'ratios';
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Efficiency Analysis', sort_order = 10, nav_section = 'Ratios & Performance', route = '/analysis/ratios?category=EFFICIENCY' WHERE code = 'an-efficiency';
-- @@
DELETE FROM module_metrics WHERE module_code = 'an-efficiency';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('an-efficiency', 'asset_turnover', 1, 0), ('an-efficiency', 'receivables_turnover', 2, 0), ('an-efficiency', 'inventory_turnover', 3, 0), ('an-efficiency', 'payables_turnover', 4, 0), ('an-efficiency', 'fixed_asset_turnover', 5, 0);
-- @@
UPDATE modules SET parent_code = 'analysis', label = 'Working Capital', sort_order = 11, nav_section = 'Ratios & Performance' WHERE code = 'working-capital';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('fpa', NULL, 'FP&A & Forecasting', 'Target', '/fpa', NULL, 5, 0, NULL);
-- @@
UPDATE modules SET label = 'FP&A & Forecasting', icon = 'Target', sort_order = 5, always_included = 0, nav_section = NULL WHERE code = 'fpa';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('fpa-overview', 'fpa', 'FP&A Overview', NULL, '/fpa', 'planning.read', 1, 0, 'Budget, forecast and actual side by side.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'fpa-overview' FROM plan_modules WHERE module_code = 'budgeting';
-- @@
UPDATE modules SET parent_code = 'fpa', label = 'FP&A Overview', sort_order = 1, nav_section = NULL, route = '/fpa' WHERE code = 'fpa-overview';
-- @@
UPDATE modules SET parent_code = 'fpa', label = 'Budgeting', sort_order = 2, nav_section = NULL WHERE code = 'budgeting';
-- @@
UPDATE modules SET parent_code = 'fpa', label = 'Financial Planning', sort_order = 3, nav_section = NULL WHERE code = 'planning';
-- @@
UPDATE modules SET parent_code = 'fpa', label = 'Financial Forecasting', sort_order = 4, nav_section = NULL WHERE code = 'forecasting';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('fpa-rolling', 'fpa', 'Rolling Forecast', NULL, '/fpa/rolling-forecast', 'planning.read', 5, 0, 'Forecast versions, each re-based on the latest actuals.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'fpa-rolling' FROM plan_modules WHERE module_code = 'forecasting';
-- @@
UPDATE modules SET parent_code = 'fpa', label = 'Rolling Forecast', sort_order = 5, nav_section = NULL, route = '/fpa/rolling-forecast' WHERE code = 'fpa-rolling';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('fpa-variance', 'fpa', 'Budget vs Actual & Variance', NULL, '/fpa?focus=variance', 'planning.read', 6, 0, 'Account by account, favourable and adverse by the account''s nature.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'fpa-variance' FROM plan_modules WHERE module_code = 'budgeting';
-- @@
UPDATE modules SET parent_code = 'fpa', label = 'Budget vs Actual & Variance', sort_order = 6, nav_section = NULL, route = '/fpa?focus=variance' WHERE code = 'fpa-variance';
-- @@
UPDATE modules SET parent_code = 'fpa', label = 'Scenario Analysis', sort_order = 7, nav_section = NULL WHERE code = 'scenarios';
-- @@
UPDATE modules SET parent_code = 'fpa', label = 'Three-Statement Modelling', sort_order = 8, nav_section = NULL, route = '/fpa/three-statement-model' WHERE code = 'modelling';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('treasury', NULL, 'Treasury & Cash Management', 'Wallet', '/treasury', NULL, 6, 0, NULL);
-- @@
UPDATE modules SET label = 'Treasury & Cash Management', icon = 'Wallet', sort_order = 6, always_included = 0, nav_section = NULL WHERE code = 'treasury';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('tr-position', 'treasury', 'Treasury Overview', NULL, '/treasury/position', 'reports.read', 1, 0, 'Cash and bank position, liquid assets and the operating cash policy.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'tr-position' FROM plan_modules WHERE module_code = 'cash-flow-mgmt';
-- @@
UPDATE modules SET parent_code = 'treasury', label = 'Treasury Overview', sort_order = 1, nav_section = NULL, route = '/treasury/position' WHERE code = 'tr-position';
-- @@
DELETE FROM module_metrics WHERE module_code = 'tr-position';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('tr-position', 'cash_balance', 1, 0), ('tr-position', 'liquid_assets', 2, 0), ('tr-position', 'minimum_operating_cash', 3, 0), ('tr-position', 'surplus_liquidity', 4, 0);
-- @@
UPDATE modules SET parent_code = 'treasury', label = 'Cash Flow Forecasting', sort_order = 2, nav_section = NULL WHERE code = 'cash-flow-mgmt';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('tr-forecast', 'treasury', 'Liquidity Planning & Runway', NULL, '/treasury/forecast', 'reports.read', 3, 0, '13-week cash forecast, minimum cash and runway.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'tr-forecast' FROM plan_modules WHERE module_code = 'cash-flow-mgmt';
-- @@
UPDATE modules SET parent_code = 'treasury', label = 'Liquidity Planning & Runway', sort_order = 3, nav_section = NULL, route = '/treasury/forecast' WHERE code = 'tr-forecast';
-- @@
DELETE FROM module_metrics WHERE module_code = 'tr-forecast';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('tr-forecast', 'cash_balance', 1, 0), ('tr-forecast', 'minimum_operating_cash', 2, 0), ('tr-forecast', 'surplus_liquidity', 3, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('tr-covenants', 'treasury', 'Debt Management & Covenants', NULL, '/treasury/debt-covenants', 'reports.read', 4, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'tr-covenants' FROM plan_modules WHERE module_code = 'debt-financing';
-- @@
UPDATE modules SET parent_code = 'treasury', label = 'Debt Management & Covenants', sort_order = 4, nav_section = NULL, route = '/treasury/debt-covenants' WHERE code = 'tr-covenants';
-- @@
DELETE FROM module_metrics WHERE module_code = 'tr-covenants';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('tr-covenants', 'total_debt', 1, 1), ('tr-covenants', 'interest_cover', 2, 0), ('tr-covenants', 'debt_service_cover', 3, 0);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('tr-holdings', 'treasury', 'Investments & Holdings', NULL, '/treasury/holdings', 'reports.read', 5, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'tr-holdings' FROM plan_modules WHERE module_code = 'cash-flow-mgmt';
-- @@
UPDATE modules SET parent_code = 'treasury', label = 'Investments & Holdings', sort_order = 5, nav_section = NULL, route = '/treasury/holdings' WHERE code = 'tr-holdings';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('tr-exposure', 'treasury', 'FX & Interest Rate Exposure', NULL, '/treasury/exposure', 'reports.read', 6, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'tr-exposure' FROM plan_modules WHERE module_code = 'cash-flow-mgmt';
-- @@
UPDATE modules SET parent_code = 'treasury', label = 'FX & Interest Rate Exposure', sort_order = 6, nav_section = NULL, route = '/treasury/exposure' WHERE code = 'tr-exposure';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('corporate-finance', NULL, 'Corporate Finance', 'Briefcase', '/corporate-finance', NULL, 7, 0, NULL);
-- @@
UPDATE modules SET label = 'Corporate Finance', icon = 'Briefcase', sort_order = 7, always_included = 0, nav_section = NULL WHERE code = 'corporate-finance';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', label = 'Corporate Finance Overview', sort_order = 1, nav_section = NULL WHERE code = 'corporate-overview';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', label = 'Capital Structure', sort_order = 2, nav_section = NULL WHERE code = 'capital-structure';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', label = 'Capital Budgeting', sort_order = 3, nav_section = NULL WHERE code = 'capital-budgeting';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', label = 'WACC', sort_order = 4, nav_section = NULL WHERE code = 'wacc';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', label = 'Debt & Financing', sort_order = 5, nav_section = NULL WHERE code = 'debt-financing';
-- @@
UPDATE modules SET parent_code = 'corporate-finance', label = 'Investment Analysis', sort_order = 6, nav_section = NULL WHERE code = 'investment-analysis';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('investment-banking', NULL, 'Investment Banking & Valuation', 'Landmark', '/investment-banking', NULL, 8, 0, NULL);
-- @@
UPDATE modules SET label = 'Investment Banking & Valuation', icon = 'Landmark', sort_order = 8, always_included = 0, nav_section = NULL WHERE code = 'investment-banking';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'Deal Management', sort_order = 1, nav_section = 'Deals' WHERE code = 'deals';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'M&A', sort_order = 2, nav_section = 'Deals' WHERE code = 'mna';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'Due Diligence', sort_order = 3, nav_section = 'Deals' WHERE code = 'due-diligence';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'Transaction Analysis', sort_order = 4, nav_section = 'Deals' WHERE code = 'transactions';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'Pitchbooks', sort_order = 5, nav_section = 'Deals' WHERE code = 'pitchbooks';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'Valuation', sort_order = 6, nav_section = 'Valuation & Modelling' WHERE code = 'valuation';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'DCF Analysis', sort_order = 7, nav_section = 'Valuation & Modelling' WHERE code = 'dcf';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'Comparable Companies', sort_order = 8, nav_section = 'Valuation & Modelling' WHERE code = 'comps';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'Precedent Transactions', sort_order = 9, nav_section = 'Valuation & Modelling' WHERE code = 'precedents';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'LBO Modelling', sort_order = 10, nav_section = 'Valuation & Modelling' WHERE code = 'lbo';
-- @@
UPDATE modules SET parent_code = 'investment-banking', label = 'Merger Modelling', sort_order = 11, nav_section = 'Valuation & Modelling' WHERE code = 'merger';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('risk', NULL, 'Risk & Compliance', 'ShieldCheck', '/risk', NULL, 9, 0, NULL);
-- @@
UPDATE modules SET label = 'Risk & Compliance', icon = 'ShieldCheck', sort_order = 9, always_included = 0, nav_section = NULL WHERE code = 'risk';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Risk Overview & Financial Risk', sort_order = 1, nav_section = 'Risk' WHERE code = 'financial-risk';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Credit Risk', sort_order = 2, nav_section = 'Risk' WHERE code = 'credit-risk';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Market Risk', sort_order = 3, nav_section = 'Risk' WHERE code = 'market-risk';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Liquidity Risk', sort_order = 4, nav_section = 'Risk' WHERE code = 'liquidity-risk';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Operational Risk', sort_order = 5, nav_section = 'Risk' WHERE code = 'operational-risk';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Fraud & Anomaly Detection', sort_order = 6, nav_section = 'Fraud, Audit & Compliance' WHERE code = 'anomalies';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Compliance', sort_order = 7, nav_section = 'Fraud, Audit & Compliance' WHERE code = 'compliance';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Audit Management', sort_order = 8, nav_section = 'Fraud, Audit & Compliance' WHERE code = 'audit-mgmt';
-- @@
UPDATE modules SET parent_code = 'risk', label = 'Regulatory Reporting', sort_order = 9, nav_section = 'Fraud, Audit & Compliance' WHERE code = 'regulatory';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('data', NULL, 'Data & Integrations', 'Plug', '/data', NULL, 10, 0, NULL);
-- @@
UPDATE modules SET label = 'Data & Integrations', icon = 'Plug', sort_order = 10, always_included = 0, nav_section = NULL WHERE code = 'data';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Data Import Centre', sort_order = 1, nav_section = 'Import' WHERE code = 'statement-upload';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('data-tb-import', 'data', 'Trial Balance Import', NULL, '/data/statements?kind=TRIAL_BALANCE', 'statements.import', 2, 0, 'Upload a trial balance from Excel or CSV; it is mapped, checked and posted after approval.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'data-tb-import' FROM plan_modules WHERE module_code = 'statement-upload';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Trial Balance Import', sort_order = 2, nav_section = 'Import', route = '/data/statements?kind=TRIAL_BALANCE' WHERE code = 'data-tb-import';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Excel & CSV Import', sort_order = 3, nav_section = 'Import' WHERE code = 'data-imports';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('data-gl-import', 'data', 'General Ledger Import', NULL, '/integrations/files?kind=JOURNALS', 'imports.manage', 4, 0, 'Journals from a general ledger export, validated row by row.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'data-gl-import' FROM plan_modules WHERE module_code = 'data-imports';
-- @@
UPDATE modules SET parent_code = 'data', label = 'General Ledger Import', sort_order = 4, nav_section = 'Import', route = '/integrations/files?kind=JOURNALS' WHERE code = 'data-gl-import';
-- @@
UPDATE modules SET parent_code = 'data', label = 'PDF Import', sort_order = 5, nav_section = 'Import' WHERE code = 'int-pdf';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Data Mapping', sort_order = 6, nav_section = 'Quality', route = '/data/mapping' WHERE code = 'account-mapping';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Data Validation', sort_order = 7, nav_section = 'Quality' WHERE code = 'data-validation';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Data Reconciliation', sort_order = 8, nav_section = 'Quality', route = '/data/reconciliation' WHERE code = 'reconciliation';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Sync & Import History', sort_order = 9, nav_section = 'Quality' WHERE code = 'import-history';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Connections Overview', sort_order = 10, nav_section = 'Accounting Systems' WHERE code = 'sync-overview';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Zoho Books', sort_order = 11, nav_section = 'Accounting Systems' WHERE code = 'int-zoho';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Tally', sort_order = 12, nav_section = 'Accounting Systems' WHERE code = 'int-tally';
-- @@
UPDATE modules SET parent_code = 'data', label = 'SAP', sort_order = 13, nav_section = 'Accounting Systems' WHERE code = 'int-sap';
-- @@
UPDATE modules SET parent_code = 'data', label = 'QuickBooks Online', sort_order = 14, nav_section = 'Other Integrations' WHERE code = 'int-quickbooks';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Xero', sort_order = 15, nav_section = 'Other Integrations' WHERE code = 'int-xero';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Google Sheets', sort_order = 16, nav_section = 'Other Integrations' WHERE code = 'int-sheets';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Power BI', sort_order = 17, nav_section = 'Other Integrations' WHERE code = 'int-powerbi';
-- @@
UPDATE modules SET parent_code = 'data', label = 'Market Data', sort_order = 18, nav_section = 'Other Integrations' WHERE code = 'int-market';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('reports', NULL, 'Reports & Analytics', 'FileBarChart', '/reports', NULL, 11, 0, NULL);
-- @@
UPDATE modules SET label = 'Reports & Analytics', icon = 'FileBarChart', sort_order = 11, always_included = 0, nav_section = NULL WHERE code = 'reports';
-- @@
UPDATE modules SET parent_code = 'reports', label = 'Report Centre', sort_order = 1, nav_section = NULL, route = '/reporting' WHERE code = 'custom-reports';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('rep-packs', 'reports', 'Management Reports', NULL, '/reporting?view=packs', 'reports.read', 2, 0, 'Report packs with commentary, finalised by a second person, exported with their data status.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'rep-packs' FROM plan_modules WHERE module_code = 'custom-reports';
-- @@
UPDATE modules SET parent_code = 'reports', label = 'Management Reports', sort_order = 2, nav_section = NULL, route = '/reporting?view=packs' WHERE code = 'rep-packs';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('rep-schedules', 'reports', 'Scheduled Reports', NULL, '/reporting?view=schedules', 'reports.read', 3, 0, NULL);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'rep-schedules' FROM plan_modules WHERE module_code = 'custom-reports';
-- @@
UPDATE modules SET parent_code = 'reports', label = 'Scheduled Reports', sort_order = 3, nav_section = NULL, route = '/reporting?view=schedules' WHERE code = 'rep-schedules';
-- @@
UPDATE modules SET parent_code = 'reports', label = 'KPI Monitoring', sort_order = 4, nav_section = NULL, route = '/reporting?view=kpi' WHERE code = 'kpi-monitoring';
-- @@
UPDATE modules SET parent_code = 'reports', label = 'Financial Analytics', sort_order = 5, nav_section = NULL, route = '/reporting?view=analytics' WHERE code = 'fin-analytics';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('intelligence', NULL, 'AI Financial Intelligence', 'Sparkles', '/intelligence', NULL, 12, 0, NULL);
-- @@
UPDATE modules SET label = 'AI Financial Intelligence', icon = 'Sparkles', sort_order = 12, always_included = 0, nav_section = NULL WHERE code = 'intelligence';
-- @@
UPDATE modules SET parent_code = 'intelligence', label = 'AI Finance Assistant', sort_order = 1, nav_section = NULL, route = '/intelligence/assistant' WHERE code = 'ai-cfo';
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('an-scores', 'intelligence', 'Financial Health Analysis', NULL, '/intelligence/financial-health', 'reports.read', 2, 0, 'Altman Z, Piotroski F, Beneish M and earnings quality, applied to the posted ledger.');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'an-scores' FROM plan_modules WHERE module_code = 'financial-risk';
-- @@
UPDATE modules SET parent_code = 'intelligence', label = 'Financial Health Analysis', sort_order = 2, nav_section = NULL, route = '/intelligence/financial-health' WHERE code = 'an-scores';
-- @@
DELETE FROM module_metrics WHERE module_code = 'an-scores';
-- @@
INSERT INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('an-scores', 'altman_z', 1, 0), ('an-scores', 'piotroski_f', 2, 0), ('an-scores', 'beneish_m', 3, 1);
-- @@
INSERT IGNORE INTO modules (code, parent_code, label, icon, route, permission_code, sort_order, always_included, description)
VALUES ('admin', NULL, 'Administration & Settings', 'Cog', '/admin', NULL, 13, 1, NULL);
-- @@
UPDATE modules SET label = 'Administration & Settings', icon = 'Cog', sort_order = 13, always_included = 1, nav_section = NULL WHERE code = 'admin';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Organisation Settings', sort_order = 1, nav_section = 'Organisation' WHERE code = 'org-settings';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Company Management', sort_order = 2, nav_section = 'Organisation' WHERE code = 'clients';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Entity Management', sort_order = 3, nav_section = 'Organisation' WHERE code = 'entity-mgmt';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'User Management', sort_order = 4, nav_section = 'Organisation' WHERE code = 'users';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Roles & Permissions', sort_order = 5, nav_section = 'Organisation' WHERE code = 'roles-access';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Currency Settings', sort_order = 6, nav_section = 'Finance Settings' WHERE code = 'rates';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Accounting Standards', sort_order = 7, nav_section = 'Finance Settings' WHERE code = 'standards';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Formula Management', sort_order = 8, nav_section = 'Finance Settings' WHERE code = 'formula-mgmt';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Dimensions', sort_order = 9, nav_section = 'Finance Settings' WHERE code = 'dimensions';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Rules & Workflows', sort_order = 10, nav_section = 'Automation & Workflows' WHERE code = 'rules';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Approval Workflows', sort_order = 11, nav_section = 'Automation & Workflows' WHERE code = 'approval-flows';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Scheduled Jobs & History', sort_order = 12, nav_section = 'Automation & Workflows' WHERE code = 'jobs';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Exception Management', sort_order = 13, nav_section = 'Automation & Workflows' WHERE code = 'exceptions';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Subscription & Billing', sort_order = 14, nav_section = 'Platform' WHERE code = 'billing';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Audit Logs', sort_order = 15, nav_section = 'Platform' WHERE code = 'security-audit';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Platform Services', sort_order = 16, nav_section = 'Platform' WHERE code = 'integrations';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'Support', sort_order = 17, nav_section = 'Platform' WHERE code = 'support';
-- @@
UPDATE modules SET parent_code = 'admin', label = 'My Account', sort_order = 18, nav_section = 'Platform' WHERE code = 'account';
-- @@
DELETE FROM plan_modules WHERE module_code IN ('ai-accountant', 'ai-analyst', 'ai-fpa', 'ai-controller', 'ai-auditor', 'ai-tax', 'ai-treasury', 'ai-valuation', 'ai-banking', 'ai-risk', 'ai-cost', 'ai-working-capital');
-- @@
DELETE FROM tenant_module_overrides WHERE module_code IN ('ai-accountant', 'ai-analyst', 'ai-fpa', 'ai-controller', 'ai-auditor', 'ai-tax', 'ai-treasury', 'ai-valuation', 'ai-banking', 'ai-risk', 'ai-cost', 'ai-working-capital');
-- @@
DELETE FROM user_navigation_items WHERE module_code IN ('ai-accountant', 'ai-analyst', 'ai-fpa', 'ai-controller', 'ai-auditor', 'ai-tax', 'ai-treasury', 'ai-valuation', 'ai-banking', 'ai-risk', 'ai-cost', 'ai-working-capital');
-- @@
DELETE FROM module_api_prefixes WHERE module_code IN ('ai-accountant', 'ai-analyst', 'ai-fpa', 'ai-controller', 'ai-auditor', 'ai-tax', 'ai-treasury', 'ai-valuation', 'ai-banking', 'ai-risk', 'ai-cost', 'ai-working-capital');
-- @@
DELETE FROM module_metrics WHERE module_code IN ('ai-accountant', 'ai-analyst', 'ai-fpa', 'ai-controller', 'ai-auditor', 'ai-tax', 'ai-treasury', 'ai-valuation', 'ai-banking', 'ai-risk', 'ai-cost', 'ai-working-capital');
-- @@
DELETE FROM modules WHERE code IN ('ai-accountant', 'ai-analyst', 'ai-fpa', 'ai-controller', 'ai-auditor', 'ai-tax', 'ai-treasury', 'ai-valuation', 'ai-banking', 'ai-risk', 'ai-cost', 'ai-working-capital');
-- @@
DELETE FROM plan_modules WHERE module_code = 'automation';
-- @@
DELETE FROM tenant_module_overrides WHERE module_code = 'automation';
-- @@
DELETE FROM user_navigation_items WHERE module_code = 'automation';
-- @@
DELETE FROM module_api_prefixes WHERE module_code = 'automation';
-- @@
DELETE FROM module_metrics WHERE module_code = 'automation';
-- @@
DELETE FROM modules WHERE code = 'automation' AND NOT EXISTS (SELECT 1 FROM (SELECT code FROM modules WHERE parent_code = 'automation') c);
