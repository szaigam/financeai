-- Plans grant individual features instead of whole groups. Existing plans keep exactly what they had.

-- Core bookkeeping, the workspace and administration come with every plan.
UPDATE modules SET always_included = 1
WHERE parent_code IN ('workspace','admin') OR code IN ('accounting-overview','chart','ledger','journals','trial-balance','statements','close');
-- @@
INSERT INTO permissions (code, description) VALUES ('statements.import','Upload and map financial statements, and send them for approval');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES ('ADMIN','statements.import'),('ACCOUNTANT','statements.import'),('CONTROLLER','statements.import'),('CFO','statements.import');
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order) VALUES
  ('statement-upload','accounts','Upload Financial Statements','/accounts/upload','statements.import',2);
-- @@
-- A plan that included a group now includes each feature in it, and the group row goes, so one rule decides access.
INSERT IGNORE INTO plan_modules (plan_code, module_code)
SELECT pm.plan_code, c.code FROM plan_modules pm JOIN modules c ON c.parent_code = pm.module_code;
-- @@
DELETE pm FROM plan_modules pm JOIN modules m ON m.code = pm.module_code WHERE m.parent_code IS NULL;
-- @@
ALTER TABLE module_api_prefixes DROP PRIMARY KEY, ADD PRIMARY KEY (path_prefix, module_code);
-- @@
DELETE FROM module_api_prefixes;
-- @@
-- A path is open when any feature listed against its longest matching prefix is open.
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES
  ('/api/subledger','payable'),('/api/subledger','receivable'),('/api/bank-accounts','bank-rec'),('/api/bank-lines','bank-rec'),
  ('/api/assets','fixed-assets'),('/api/inventory','inventory'),('/api/expenses','expenses'),('/api/tax','tax'),
  ('/api/consolidation','intercompany'),('/api/consolidation','fx-revaluation'),('/api/consolidation','consolidated-statements'),
  ('/api/projects','projects'),('/api/payroll','payroll'),('/api/statement-imports','statement-upload'),
  ('/api/planning','fpa'),('/api/planning','budgeting'),('/api/planning','forecasting'),('/api/planning','planning'),('/api/planning','scenarios'),
  ('/api/analysis','finance-overview'),('/api/analysis','financial-analysis'),('/api/analysis','ratios'),('/api/analysis','working-capital'),
  ('/api/analysis','performance'),('/api/analysis','business-performance'),
  ('/api/treasury','treasury'),('/api/treasury','cash-flow-mgmt'),('/api/treasury','liquidity-risk'),('/api/treasury','debt-financing'),
  ('/api/corporate','corporate-overview'),('/api/corporate','capital-structure'),('/api/corporate','capital-budgeting'),('/api/corporate','investment-analysis'),
  ('/api/corporate','modelling'),('/api/corporate','valuation'),('/api/corporate','dcf'),('/api/corporate','comps'),('/api/corporate','precedents'),
  ('/api/corporate','lbo'),('/api/corporate','merger'),('/api/corporate','mna'),('/api/corporate','market-risk'),
  ('/api/deals','mna'),('/api/deals','deals'),('/api/deals','due-diligence'),('/api/deals','transactions'),
  ('/api/risk','financial-risk'),('/api/risk','credit-risk'),('/api/risk','operational-risk'),
  ('/api/assurance/close','close-checklist'),('/api/assurance/recurring','recurring-journals'),
  ('/api/assurance/obligations','compliance'),('/api/assurance/obligations','regulatory'),
  ('/api/assurance/engagements','audit-mgmt'),('/api/assurance/findings','audit-mgmt'),('/api/assurance/evidence','audit-mgmt'),
  ('/api/copilot','ai-insights'),('/api/copilot','ai-cfo'),('/api/copilot','ai-accountant'),('/api/copilot','ai-analyst'),('/api/copilot','ai-fpa'),
  ('/api/copilot','ai-auditor'),('/api/copilot','ai-tax'),('/api/copilot','ai-treasury'),('/api/copilot','ai-valuation'),('/api/copilot','ai-banking'),
  ('/api/automation','workflow'),('/api/automation','rules'),('/api/automation','jobs'),('/api/automation','approval-flows'),('/api/automation','exceptions'),('/api/automation','automation-history'),
  ('/api/report-builder','custom-reports'),('/api/report-builder','kpi-monitoring'),('/api/report-builder','bi'),('/api/report-builder','fin-analytics');
-- @@
-- Each model type belongs to one feature, so a plan can include DCF without LBO.
ALTER TABLE model_kinds ADD COLUMN module_code VARCHAR(48) NULL;
-- @@
UPDATE model_kinds SET module_code = CASE code
  WHEN 'capital-budget' THEN 'capital-budgeting' WHEN 'wacc' THEN 'capital-structure' WHEN 'projection' THEN 'modelling' WHEN 'dcf' THEN 'dcf'
  WHEN 'comps' THEN 'comps' WHEN 'precedents' THEN 'precedents' WHEN 'lbo' THEN 'lbo' WHEN 'merger' THEN 'merger' WHEN 'sotp' THEN 'valuation'
  WHEN 'equity' THEN 'investment-analysis' WHEN 'portfolio' THEN 'investment-analysis' WHEN 'earnout' THEN 'mna' WHEN 'purchase-price' THEN 'mna'
  WHEN 'value-at-risk' THEN 'market-risk' END;
-- @@
ALTER TABLE model_kinds ADD CONSTRAINT fk_model_kind_module FOREIGN KEY (module_code) REFERENCES modules(code);
-- @@
UPDATE master_definitions SET locked_columns = 'engine_code,is_valuation' WHERE table_name = 'model_kinds';
-- @@
UPDATE master_definitions SET description = 'Which features every plan includes, and sidebar wording and order.' WHERE table_name = 'modules';
