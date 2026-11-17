-- 088_account_tags_and_anomaly_settings.sql
-- 1. Land, share capital, sales & marketing and R&D accounts become plan views tagged through plan_account_tags,
--    the mechanism that already tags workforce accounts. Three services used to guess them from account names on every
--    request; the same name rules seed the tags once, and from here they are edited where workforce tags are.
-- 2. The statement lines the anomaly review compares, and its thresholds, become data instead of code.

INSERT IGNORE INTO plan_views (code, label, description, sort_order) VALUES
  ('LAND', 'Land', 'Non-current asset accounts held as land, which are not depreciated', 7),
  ('SHARE_CAPITAL', 'Share capital', 'Equity accounts holding issued share capital and paid-in capital', 8),
  ('SALES_MARKETING', 'Sales & marketing', 'Operating expense accounts for selling and marketing', 9),
  ('RESEARCH_DEVELOPMENT', 'Research & development', 'Operating expense accounts for research and development', 10);
-- @@
INSERT IGNORE INTO plan_view_rules (view_code, match_kind, match_value) VALUES
  ('LAND', 'TAGGED', 'LAND'), ('SHARE_CAPITAL', 'TAGGED', 'SHARE_CAPITAL'),
  ('SALES_MARKETING', 'TAGGED', 'SALES_MARKETING'), ('RESEARCH_DEVELOPMENT', 'TAGGED', 'RESEARCH_DEVELOPMENT');
-- @@
INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code)
  SELECT a.tenant_id, a.id, 'LAND' FROM accounts a
  WHERE a.subtype = 'NON_CURRENT_ASSET' AND LOWER(a.name) REGEXP '(^|[^a-z])land([^a-z]|$)'
    AND LOWER(a.name) NOT REGEXP 'software|licen|intangible|goodwill|patent|trademark|copyright|investment|deferred|loan';
-- @@
INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code)
  SELECT a.tenant_id, a.id, 'SHARE_CAPITAL' FROM accounts a
  WHERE a.subtype = 'EQUITY' AND LOWER(a.name) REGEXP 'capital|common[[:space:]]+stock|share[[:space:]]+capital|paid.?in';
-- @@
INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code)
  SELECT a.tenant_id, a.id, 'SALES_MARKETING' FROM accounts a JOIN account_subtypes s ON s.code = a.subtype
  WHERE s.section = 'OPEX' AND LOWER(a.name) REGEXP 'sales|marketing|s&m|selling';
-- @@
INSERT IGNORE INTO plan_account_tags (tenant_id, account_id, view_code)
  SELECT a.tenant_id, a.id, 'RESEARCH_DEVELOPMENT' FROM accounts a JOIN account_subtypes s ON s.code = a.subtype
  WHERE s.section = 'OPEX' AND LOWER(a.name) REGEXP 'r&d|research[[:space:]]*&?[[:space:]]*dev|research[[:space:]]+and[[:space:]]+development';
-- @@
CREATE TABLE anomaly_statement_lines (
  measure_key VARCHAR(48) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  statement VARCHAR(4) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_anomaly_line_statement CHECK (statement IN ('PL','BS'))
) ENGINE=InnoDB;
-- @@
INSERT INTO anomaly_statement_lines (measure_key, label, statement, sort_order) VALUES
  ('revenue', 'Revenue', 'PL', 1), ('cogs', 'Cost of goods sold', 'PL', 2), ('gross_profit', 'Gross profit', 'PL', 3),
  ('opex', 'Operating expenses', 'PL', 4), ('depreciation', 'Depreciation & amortisation', 'PL', 5), ('ebit', 'Operating profit (EBIT)', 'PL', 6),
  ('finance_cost', 'Finance cost', 'PL', 7), ('tax', 'Income tax', 'PL', 8), ('net_income', 'Net income', 'PL', 9),
  ('cash', 'Cash and equivalents', 'BS', 10), ('short_term_investments', 'Short-term investments', 'BS', 11), ('receivables', 'Trade receivables', 'BS', 12),
  ('inventory', 'Inventory', 'BS', 13), ('non_current_assets', 'Non-current / fixed assets', 'BS', 14), ('total_assets', 'Total assets', 'BS', 15),
  ('payables', 'Trade payables', 'BS', 16), ('total_debt', 'Total borrowings', 'BS', 17), ('total_equity', 'Total equity', 'BS', 18);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('anomaly_statement_lines', 'ASSURANCE', 'Anomaly review lines', 'Statement lines compared year on year in the anomaly review; measure keys are the engine''s.', 'EDIT', 'measure_key,statement', 95);
-- @@
INSERT IGNORE INTO platform_settings (setting_key, value, description) VALUES
  ('anomaly_movement_pct_threshold', '0.25', 'Year-on-year change (fraction) above which a statement line is flagged'),
  ('anomaly_consistency_tolerance', '0.0025', 'Difference (fraction) allowed between implied and stated interest or depreciation rates'),
  ('fpa_forecast_years', '5', 'Years projected by the FP&A three-statement forecast and the growth analysis when none is chosen');
