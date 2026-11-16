-- 087_drop_unused_and_import_kind_rules.sql
-- 1. Tables and columns no application code, trigger, key or registry refers to are dropped:
--    ai_model_registry (050), ai_prompt_templates (050), standards_reference_registry (084; accounting treatment
--    text marked APPROVED without a reviewer), ai_knowledge_chunks.embedding_json (never written),
--    financial_formula_conflicts.dictionary_statement (never read).
-- 2. What an import kind does moves from code (`kind === 'CUSTOMERS'`…) to import_kinds, and the default payment
--    term from a literal 30 to a platform setting.

DROP TABLE IF EXISTS ai_model_registry;
-- @@
DROP TABLE IF EXISTS ai_prompt_templates;
-- @@
DROP TABLE IF EXISTS standards_reference_registry;
-- @@
ALTER TABLE ai_knowledge_chunks DROP COLUMN embedding_json;
-- @@
ALTER TABLE financial_formula_conflicts DROP COLUMN dictionary_statement;
-- @@
ALTER TABLE import_kinds
  ADD COLUMN ledger_code VARCHAR(8) NULL COMMENT 'Sub-ledger whose parties this kind creates (AR, AP); NULL with posts_journal = 0 means accounts',
  ADD COLUMN journal_group_column VARCHAR(32) NULL COMMENT 'Column whose value groups rows into journals; NULL makes the whole file one journal',
  ADD COLUMN single_journal_reference VARCHAR(64) NULL COMMENT 'Reference of the one journal when journal_group_column is NULL',
  ADD COLUMN required_values VARCHAR(160) NULL COMMENT 'Columns that must be filled on every row (comma separated)';
-- @@
UPDATE import_kinds SET ledger_code = 'AR' WHERE code = 'CUSTOMERS';
-- @@
UPDATE import_kinds SET ledger_code = 'AP' WHERE code = 'VENDORS';
-- @@
UPDATE import_kinds SET journal_group_column = 'journal_ref', required_values = 'journal_ref,narration' WHERE code = 'JOURNALS';
-- @@
UPDATE import_kinds SET single_journal_reference = 'Opening balances' WHERE code = 'OPENING_BALANCES';
-- @@
-- The seeded "mock" email provider sent nothing while the test action logged SENT. It and the adapter value go;
-- test sends now go through SendGrid or Resend, or are refused.
DELETE FROM platform_email_providers WHERE adapter = 'mock';
-- @@
ALTER TABLE platform_email_providers MODIFY adapter ENUM('smtp','sendgrid','ses','resend') NOT NULL;
-- @@
ALTER TABLE email_delivery_logs MODIFY provider_code VARCHAR(32) NOT NULL;
-- @@
UPDATE master_definitions SET locked_columns = 'columns_spec,needs_entity,posts_journal,ledger_code,journal_group_column,single_journal_reference,required_values'
  WHERE table_name = 'import_kinds';
-- @@
INSERT IGNORE INTO platform_settings (setting_key, value, description) VALUES
  ('default_payment_terms_days', '30', 'Payment terms given to an imported customer or vendor whose file leaves them blank'),
  ('valuation_sensitivity_shifts', '-20,-10,0,10,20', 'Percent moves of the median multiple shown in the comparables sensitivity matrix'),
  ('dcf_bootstrap_years', '5', 'Forecast years of the DCF drawn from actuals under Refresh models'),
  ('ebit_eps_grid_steps', '25,50,75,100,125,150', 'EBIT levels, as percentages of expected EBIT, in the debt-versus-equity EPS grid'),
  ('audit_materiality_pct', '0.05', 'Overall materiality as a fraction of profit before tax, when the company sets none (ISA 320)'),
  ('audit_performance_materiality_pct', '0.75', 'Performance materiality as a fraction of overall materiality'),
  ('audit_trivial_pct', '0.05', 'Clearly trivial threshold as a fraction of overall materiality'),
  ('fpa_tornado_shift_pct', '10', 'Percent each driver moves up and down in the FP&A tornado'),
  ('fpa_grid_growth_pct', '0,10,20,30,40', 'Revenue growth rows (percent) of the FP&A EBITDA grid'),
  ('fpa_grid_margin_steps_pp', '-4,-2,0,2,4', 'Gross margin columns of the FP&A EBITDA grid, in points around the scenario margin');
-- @@
-- How each FP&A scenario moves the base case. Seeded with the rules that were written in code, so results are unchanged.
CREATE TABLE plan_scenario_shocks (
  scenario_code VARCHAR(24) NOT NULL,
  driver VARCHAR(32) NOT NULL,
  method VARCHAR(12) NOT NULL,
  value DECIMAL(14,6) NOT NULL,
  floor_value DECIMAL(14,6) NULL,
  cap_value DECIMAL(14,6) NULL,
  PRIMARY KEY (scenario_code, driver),
  CONSTRAINT chk_scenario_shock_method CHECK (method IN ('ADD','MULTIPLY')),
  CONSTRAINT fk_scenario_shock_type FOREIGN KEY (scenario_code) REFERENCES plan_scenario_types(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_scenario_shocks (scenario_code, driver, method, value, floor_value, cap_value) VALUES
  ('BEST', 'rev_growth_y1', 'ADD', 0.05, NULL, NULL), ('BEST', 'gross_margin', 'ADD', 0.02, NULL, 0.95),
  ('BEST', 'ga_pct', 'MULTIPLY', 0.9, NULL, NULL), ('BEST', 'capex_pct', 'MULTIPLY', 0.95, NULL, NULL),
  ('WORST', 'rev_growth_y1', 'ADD', -0.05, NULL, NULL), ('WORST', 'gross_margin', 'ADD', -0.02, 0.05, NULL),
  ('WORST', 'ga_pct', 'MULTIPLY', 1.1, NULL, NULL), ('WORST', 'capex_pct', 'MULTIPLY', 1.1, NULL, NULL);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order)
  SELECT 'plan_scenario_shocks', group_code, 'FP&A scenario rules', 'How each scenario moves the base-case drivers (ADD or MULTIPLY, with an optional floor and cap).', 'FULL', '', 90
  FROM master_definitions WHERE table_name = 'plan_scenario_types' LIMIT 1;
