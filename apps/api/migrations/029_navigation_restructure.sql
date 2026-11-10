-- Navigation restructuring. Every menu item points at its page in a module namespace (/workspace, /accounts, /finance, ...);
-- the old addresses keep working through redirects in the web app's route registry. Items that opened the same screen as
-- another are merged into it, carrying over every plan and organisation grant so nobody loses access. Misplaced items move
-- to the module they belong to. No page, record or calculation is duplicated or removed.

-- Duplicates merged into the item they repeated: plan grants, organisation overrides and API ownership move first.
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT p.plan_code, m.new_code FROM plan_modules p JOIN (SELECT 'performance' AS old_code, 'finance-overview' AS new_code UNION ALL SELECT 'business-performance', 'finance-overview' UNION ALL SELECT 'workflow', 'rules' UNION ALL SELECT 'automation-history', 'jobs' UNION ALL SELECT 'bi', 'custom-reports' UNION ALL SELECT 'ai-insights', 'ai-cfo') m ON m.old_code = p.module_code;
-- @@
INSERT IGNORE INTO tenant_module_overrides (tenant_id, module_code, is_enabled, reason, changed_by, changed_at)
  SELECT o.tenant_id, m.new_code, o.is_enabled, o.reason, o.changed_by, o.changed_at FROM tenant_module_overrides o JOIN (SELECT 'performance' AS old_code, 'finance-overview' AS new_code UNION ALL SELECT 'business-performance', 'finance-overview' UNION ALL SELECT 'workflow', 'rules' UNION ALL SELECT 'automation-history', 'jobs' UNION ALL SELECT 'bi', 'custom-reports' UNION ALL SELECT 'ai-insights', 'ai-cfo') m ON m.old_code = o.module_code;
-- @@
INSERT IGNORE INTO module_api_prefixes (path_prefix, module_code) SELECT a.path_prefix, m.new_code FROM module_api_prefixes a JOIN (SELECT 'performance' AS old_code, 'finance-overview' AS new_code UNION ALL SELECT 'business-performance', 'finance-overview' UNION ALL SELECT 'workflow', 'rules' UNION ALL SELECT 'automation-history', 'jobs' UNION ALL SELECT 'bi', 'custom-reports' UNION ALL SELECT 'ai-insights', 'ai-cfo') m ON m.old_code = a.module_code;
-- @@
DELETE p FROM plan_modules p JOIN (SELECT 'performance' AS old_code, 'finance-overview' AS new_code UNION ALL SELECT 'business-performance', 'finance-overview' UNION ALL SELECT 'workflow', 'rules' UNION ALL SELECT 'automation-history', 'jobs' UNION ALL SELECT 'bi', 'custom-reports' UNION ALL SELECT 'ai-insights', 'ai-cfo') m ON m.old_code = p.module_code;
-- @@
DELETE o FROM tenant_module_overrides o JOIN (SELECT 'performance' AS old_code, 'finance-overview' AS new_code UNION ALL SELECT 'business-performance', 'finance-overview' UNION ALL SELECT 'workflow', 'rules' UNION ALL SELECT 'automation-history', 'jobs' UNION ALL SELECT 'bi', 'custom-reports' UNION ALL SELECT 'ai-insights', 'ai-cfo') m ON m.old_code = o.module_code;
-- @@
DELETE a FROM module_api_prefixes a JOIN (SELECT 'performance' AS old_code, 'finance-overview' AS new_code UNION ALL SELECT 'business-performance', 'finance-overview' UNION ALL SELECT 'workflow', 'rules' UNION ALL SELECT 'automation-history', 'jobs' UNION ALL SELECT 'bi', 'custom-reports' UNION ALL SELECT 'ai-insights', 'ai-cfo') m ON m.old_code = a.module_code;
-- @@
DELETE x FROM modules x JOIN (SELECT 'performance' AS old_code, 'finance-overview' AS new_code UNION ALL SELECT 'business-performance', 'finance-overview' UNION ALL SELECT 'workflow', 'rules' UNION ALL SELECT 'automation-history', 'jobs' UNION ALL SELECT 'bi', 'custom-reports' UNION ALL SELECT 'ai-insights', 'ai-cfo') m ON m.old_code = x.code;
-- @@
-- Workspace: common features only.
UPDATE modules SET route = '/workspace/overview' WHERE code = 'overview';
-- @@
UPDATE modules SET route = '/workspace/tasks' WHERE code = 'tasks';
-- @@
UPDATE modules SET route = '/workspace/clients' WHERE code = 'clients';
-- @@
UPDATE modules SET route = '/workspace/notifications' WHERE code = 'notifications';
-- @@
UPDATE modules SET route = '/workspace/activity' WHERE code = 'recent-activity';
-- @@
UPDATE modules SET route = '/workspace/account' WHERE code = 'account';
-- @@
UPDATE modules SET route = '/workspace/support' WHERE code = 'support';
-- @@
-- Accounts: bookkeeping and close. Its overview is now an accounting page of its own, not the executive dashboard.
UPDATE modules SET route = '/accounts/overview', permission_code = 'ledger.read', sort_order = 1 WHERE code = 'accounting-overview';
-- @@
UPDATE modules SET route = '/accounts/payables', sort_order = 6 WHERE code = 'payable';
-- @@
UPDATE modules SET route = '/accounts/purchase-orders', sort_order = 7 WHERE code = 'purchasing';
-- @@
UPDATE modules SET route = '/accounts/receivables', sort_order = 8 WHERE code = 'receivable';
-- @@
UPDATE modules SET route = '/accounts/collections', sort_order = 9 WHERE code = 'collections';
-- @@
UPDATE modules SET route = '/accounts/banking', sort_order = 10 WHERE code = 'bank-rec';
-- @@
UPDATE modules SET route = '/accounts/fixed-assets', sort_order = 11 WHERE code = 'fixed-assets';
-- @@
UPDATE modules SET route = '/accounts/inventory', sort_order = 12 WHERE code = 'inventory';
-- @@
UPDATE modules SET route = '/accounts/expenses', sort_order = 13 WHERE code = 'expenses';
-- @@
UPDATE modules SET route = '/accounts/tax', sort_order = 14 WHERE code = 'tax';
-- @@
UPDATE modules SET route = '/accounts/intercompany', sort_order = 15 WHERE code = 'intercompany';
-- @@
UPDATE modules SET route = '/accounts/currency-revaluation', sort_order = 16 WHERE code = 'fx-revaluation';
-- @@
UPDATE modules SET route = '/accounts/consolidated-statements', sort_order = 17 WHERE code = 'consolidated-statements';
-- @@
UPDATE modules SET route = '/accounts/projects', sort_order = 18 WHERE code = 'projects';
-- @@
UPDATE modules SET route = '/accounts/payroll', sort_order = 19 WHERE code = 'payroll';
-- @@
UPDATE modules SET sort_order = 20 WHERE code = 'close';
-- @@
-- Close controls belong to the close, not to audit; recurring journals are bookkeeping.
UPDATE modules SET parent_code = 'accounts', route = '/accounts/close-checklist', sort_order = 21 WHERE code = 'close-checklist';
-- @@
UPDATE modules SET parent_code = 'accounts', route = '/accounts/recurring-journals', sort_order = 22 WHERE code = 'recurring-journals';
-- @@
UPDATE modules SET sort_order = 23 WHERE code = 'statements';
-- @@
-- Finance: analysis, planning, cash forecasting and treasury.
UPDATE modules SET route = '/finance/overview' WHERE code = 'finance-overview';
-- @@
UPDATE modules SET route = '/finance/analysis' WHERE code = 'financial-analysis';
-- @@
UPDATE modules SET route = '/finance/fpa' WHERE code = 'fpa';
-- @@
UPDATE modules SET route = '/finance/budgets' WHERE code = 'budgeting';
-- @@
UPDATE modules SET route = '/finance/forecasts' WHERE code = 'forecasting';
-- @@
UPDATE modules SET route = '/finance/cash-flow-forecast', label = 'Cash Flow Forecasting' WHERE code = 'cash-flow-mgmt';
-- @@
UPDATE modules SET route = '/finance/working-capital' WHERE code = 'working-capital';
-- @@
UPDATE modules SET route = '/finance/treasury' WHERE code = 'treasury';
-- @@
UPDATE modules SET route = '/finance/ratios' WHERE code = 'ratios';
-- @@
UPDATE modules SET route = '/finance/planning' WHERE code = 'planning';
-- @@
UPDATE modules SET parent_code = 'finance', route = '/finance/scenarios', sort_order = 12 WHERE code = 'scenarios';
-- @@
-- Corporate Finance.
UPDATE modules SET route = '/corporate-finance' WHERE code = 'corporate-overview';
-- @@
UPDATE modules SET route = '/corporate-finance/capital-structure' WHERE code = 'capital-structure';
-- @@
UPDATE modules SET route = '/corporate-finance/capital-budgeting' WHERE code = 'capital-budgeting';
-- @@
UPDATE modules SET route = '/corporate-finance/financing' WHERE code = 'debt-financing';
-- @@
UPDATE modules SET route = '/corporate-finance/investments' WHERE code = 'investment-analysis';
-- @@
UPDATE modules SET route = '/corporate-finance/modelling' WHERE code = 'modelling';
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order, always_included) VALUES ('wacc','corporate','WACC','/corporate-finance/wacc','corporate.read',3,0);
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT plan_code, 'wacc' FROM plan_modules WHERE module_code = 'capital-structure';
-- @@
INSERT IGNORE INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/corporate','wacc');
-- @@
UPDATE model_kinds SET module_code = 'wacc' WHERE code = 'wacc';
-- @@
-- Investment Banking.
UPDATE modules SET route = '/investment-banking/deals?view=mna' WHERE code = 'mna';
-- @@
UPDATE modules SET route = '/investment-banking/deals' WHERE code = 'deals';
-- @@
UPDATE modules SET route = '/investment-banking/deals?view=diligence' WHERE code = 'due-diligence';
-- @@
UPDATE modules SET route = '/investment-banking/valuation' WHERE code = 'valuation';
-- @@
UPDATE modules SET route = '/investment-banking/dcf' WHERE code = 'dcf';
-- @@
UPDATE modules SET route = '/investment-banking/comparables' WHERE code = 'comps';
-- @@
UPDATE modules SET route = '/investment-banking/precedents' WHERE code = 'precedents';
-- @@
UPDATE modules SET route = '/investment-banking/lbo' WHERE code = 'lbo';
-- @@
UPDATE modules SET route = '/investment-banking/merger' WHERE code = 'merger';
-- @@
UPDATE modules SET route = '/investment-banking/pitchbooks' WHERE code = 'pitchbooks';
-- @@
UPDATE modules SET route = '/investment-banking/deals?view=closed' WHERE code = 'transactions';
-- @@
-- Risk & Compliance.
UPDATE modules SET route = '/risk-compliance/financial-risk' WHERE code = 'financial-risk';
-- @@
UPDATE modules SET route = '/risk-compliance/credit-risk' WHERE code = 'credit-risk';
-- @@
UPDATE modules SET route = '/risk-compliance/market-risk' WHERE code = 'market-risk';
-- @@
UPDATE modules SET route = '/risk-compliance/liquidity-risk' WHERE code = 'liquidity-risk';
-- @@
UPDATE modules SET route = '/risk-compliance/operational-risk' WHERE code = 'operational-risk';
-- @@
UPDATE modules SET route = '/risk-compliance/compliance' WHERE code = 'compliance';
-- @@
UPDATE modules SET route = '/risk-compliance/audit' WHERE code = 'audit-mgmt';
-- @@
UPDATE modules SET route = '/risk-compliance/compliance?view=regulatory' WHERE code = 'regulatory';
-- @@
-- Analytics & Intelligence: the report builder's own sections.
UPDATE modules SET route = '/analytics/reports', label = 'Custom Reports & BI', sort_order = 1 WHERE code = 'custom-reports';
-- @@
UPDATE modules SET route = '/analytics/reports?view=analytics', sort_order = 2 WHERE code = 'fin-analytics';
-- @@
UPDATE modules SET route = '/analytics/reports?view=kpi', sort_order = 3 WHERE code = 'kpi-monitoring';
-- @@
-- Automation: one page, one item per section.
UPDATE modules SET label = 'Rules & Workflows' WHERE code = 'rules';
-- @@
UPDATE modules SET label = 'Scheduled Jobs & History' WHERE code = 'jobs';
-- @@
-- Integrations & Data: imports, document extraction, connectors and their monitoring.
UPDATE modules SET label = 'Integrations & Data' WHERE code = 'connectors';
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order, always_included) VALUES ('sync-overview','connectors','Connections & Sync','/integrations','integrations.read',0,1);
-- @@
UPDATE modules SET parent_code = 'connectors', route = '/integrations/statements', label = 'Statement Upload', sort_order = 1 WHERE code = 'statement-upload';
-- @@
UPDATE modules SET sort_order = 2 WHERE code = 'data-imports';
-- @@
UPDATE modules SET sort_order = 3 WHERE code = 'int-pdf';
-- @@
-- AI Financial Copilot.
UPDATE modules SET route = REPLACE(route, '/copilot?', '/ai-copilot?') WHERE parent_code = 'copilot';
-- @@
-- Administration.
UPDATE modules SET route = REPLACE(route, '/admin/', '/administration/') WHERE parent_code = 'admin';
