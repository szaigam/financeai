-- 092_api_contracts_sync_tracking_source_conflicts.sql
-- 1. Every formula states its unit (ratio_units), so the API returns value, unit and status together for any metric.
-- 2. A sync records how many source records changed after they were imported (they are never overwritten: a posted
--    journal is corrected by reversal) and whether the run reconciles.
-- 3. Decisions on conflicting sources: when two sources post the same account for the same company and period, an
--    authorised person chooses the authoritative one; the others' journals are reversed (never deleted), and the
--    decision is kept here.
-- Forward-only; re-running changes nothing already done.

INSERT IGNORE INTO ratio_units (code, label) VALUES ('CURRENCY', 'Currency amount'), ('PER_SHARE', 'Per share'), ('SCORE', 'Score'), ('COUNT', 'Count'), ('NUMBER', 'Number');
-- @@
ALTER TABLE financial_formula_definitions ADD COLUMN IF NOT EXISTS unit_code VARCHAR(16) NULL AFTER currency_treatment;
-- @@
UPDATE financial_formula_definitions SET unit_code = CASE
    WHEN formula_id IN ('INP-013', 'RAT-VAL-02') THEN 'PER_SHARE'
    WHEN module_code = 'SCORES' THEN 'SCORE'
    WHEN formula_id IN ('REG-R08-SCH3', 'ANO-R09-MOV') THEN 'COUNT'
    WHEN formula_expression LIKE '%days_in_year%' AND formula_id NOT LIKE 'TRS-%' THEN 'DAYS'
    WHEN formula_expression LIKE '%* 100' OR name LIKE '%\\%%' THEN 'PERCENT'
    WHEN currency_treatment = 'FUNCTIONAL' THEN 'CURRENCY'
    ELSE 'TIMES' END
WHERE unit_code IS NULL;
-- @@
-- Where the rule above reads the wrong unit: the cash conversion cycle is in days; the capital structure model reports an
-- unlevered beta, a plain number.
UPDATE financial_formula_definitions SET unit_code = 'DAYS' WHERE formula_id = 'RAT-WC-04' AND unit_code = 'TIMES';
-- @@
UPDATE financial_formula_definitions SET unit_code = 'NUMBER' WHERE formula_id = 'CORP-C02-CAPSTR' AND unit_code = 'TIMES';
-- @@
ALTER TABLE sync_runs
  ADD COLUMN IF NOT EXISTS records_changed INT NOT NULL DEFAULT 0 AFTER records_skipped,
  ADD COLUMN IF NOT EXISTS reconciliation_status VARCHAR(16) NULL AFTER records_failed;
-- @@
CREATE TABLE IF NOT EXISTS source_conflict_decisions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  authoritative_source VARCHAR(160) NOT NULL,
  superseded_sources_json TEXT NOT NULL,
  reversed_journals_json TEXT NOT NULL,
  reason VARCHAR(500) NOT NULL,
  decided_by CHAR(36) NOT NULL,
  decided_at DATETIME(3) NOT NULL,
  KEY idx_scd_entity (entity_id, period_id),
  KEY idx_scd_tenant (tenant_id, decided_at),
  CONSTRAINT fk_scd_entity FOREIGN KEY (entity_id) REFERENCES legal_entities (id),
  CONSTRAINT fk_scd_period FOREIGN KEY (period_id) REFERENCES accounting_periods (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
-- Ledger figures that KPI cards show directly (revenue, cash, receivables, payables): registry metrics of their own, read
-- as they stand (ACTUAL), so every card has one definition with its unit, status and source accounts.
INSERT IGNORE INTO financial_formula_definitions
  (formula_id, metric_key, name, module_code, schedule_ref, dag_level, description, formula_expression, expression_spec_json, dependencies_json,
   basis_mode, currency_treatment, unit_code, period_applicability, precision_digits, rounding_mode, missing_input_policy, zero_denominator_policy,
   result_kind, proxy_note, requires_positive_json, not_applicable_reason, conflict_note, active_version, is_active, updated_by, created_at, updated_at) VALUES
  ('INP-REV', 'revenue_total', 'Revenue', 'INPUTS', '', 1, 'Revenue accounts for the period', 'revenue', '{"var":"revenue"}', '["revenue"]',
   'FLOW', 'FUNCTIONAL', 'CURRENCY', 'ALL', 2, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'INPUT', NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3)),
  ('INP-CASH', 'cash_balance', 'Cash and Cash Equivalents', 'INPUTS', '', 1, 'Cash and equivalents accounts at the period end', 'cash', '{"var":"cash"}', '["cash"]',
   'CLOSING', 'FUNCTIONAL', 'CURRENCY', 'ALL', 2, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'INPUT', NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3)),
  ('INP-AR', 'receivables_balance', 'Trade Receivables', 'INPUTS', '', 1, 'Receivable accounts at the period end', 'receivables', '{"var":"receivables"}', '["receivables"]',
   'CLOSING', 'FUNCTIONAL', 'CURRENCY', 'ALL', 2, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'INPUT', NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3)),
  ('INP-AP', 'payables_balance', 'Trade Payables', 'INPUTS', '', 1, 'Payable accounts at the period end', 'payables', '{"var":"payables"}', '["payables"]',
   'CLOSING', 'FUNCTIONAL', 'CURRENCY', 'ALL', 2, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'INPUT', NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3));
-- @@
INSERT IGNORE INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
SELECT formula_id, 1, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Ledger figure shown on KPI cards (Prompt 4)', 1, NOW(3), NULL
FROM financial_formula_definitions WHERE formula_id IN ('INP-REV','INP-CASH','INP-AR','INP-AP');
-- @@
INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES
  ('INP-REV','revenue','MEASURE'), ('INP-CASH','cash','MEASURE'), ('INP-AR','receivables','MEASURE'), ('INP-AP','payables','MEASURE');
-- @@
-- Which registry metrics each page shows as KPI cards: data, so a page's cards change without code. The shared page
-- header reads it for the menu page in view.
CREATE TABLE IF NOT EXISTS module_metrics (
  module_code VARCHAR(48) NOT NULL,
  metric_key VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL,
  lower_is_better TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (module_code, metric_key),
  CONSTRAINT fk_module_metrics_module FOREIGN KEY (module_code) REFERENCES modules (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO module_metrics (module_code, metric_key, sort_order, lower_is_better)
SELECT m.module_code, m.metric_key, m.sort_order, m.lower_is_better FROM (
  SELECT 'finance-overview' AS module_code, 'revenue_total' AS metric_key, 1 AS sort_order, 0 AS lower_is_better UNION ALL
  SELECT 'finance-overview', 'gross_profit', 2, 0 UNION ALL SELECT 'finance-overview', 'gross_margin', 3, 0 UNION ALL
  SELECT 'finance-overview', 'ebitda', 4, 0 UNION ALL SELECT 'finance-overview', 'ebitda_margin', 5, 0 UNION ALL
  SELECT 'finance-overview', 'ebit', 6, 0 UNION ALL SELECT 'finance-overview', 'net_income', 7, 0 UNION ALL
  SELECT 'finance-overview', 'net_margin', 8, 0 UNION ALL SELECT 'finance-overview', 'total_assets', 9, 0 UNION ALL
  SELECT 'finance-overview', 'total_liabilities', 10, 1 UNION ALL SELECT 'finance-overview', 'total_equity', 11, 0 UNION ALL
  SELECT 'finance-overview', 'cash_balance', 12, 0 UNION ALL SELECT 'finance-overview', 'total_debt', 13, 1 UNION ALL
  SELECT 'finance-overview', 'net_debt', 14, 1 UNION ALL SELECT 'finance-overview', 'current_ratio', 15, 0 UNION ALL
  SELECT 'finance-overview', 'quick_ratio', 16, 0 UNION ALL SELECT 'finance-overview', 'roa', 17, 0 UNION ALL
  SELECT 'finance-overview', 'roe', 18, 0 UNION ALL SELECT 'finance-overview', 'roce', 19, 0 UNION ALL
  SELECT 'statements', 'total_assets', 1, 0 UNION ALL SELECT 'statements', 'total_liabilities', 2, 1 UNION ALL
  SELECT 'statements', 'total_equity', 3, 0 UNION ALL SELECT 'statements', 'balance_sheet_difference', 4, 1 UNION ALL
  SELECT 'financial-analysis', 'revenue_total', 1, 0 UNION ALL SELECT 'financial-analysis', 'gross_margin', 2, 0 UNION ALL
  SELECT 'financial-analysis', 'ebitda_margin', 3, 0 UNION ALL SELECT 'financial-analysis', 'net_margin', 4, 0 UNION ALL
  SELECT 'working-capital', 'working_capital', 1, 0 UNION ALL SELECT 'working-capital', 'operating_working_capital', 2, 0 UNION ALL
  SELECT 'working-capital', 'dso', 3, 1 UNION ALL SELECT 'working-capital', 'dio', 4, 1 UNION ALL
  SELECT 'working-capital', 'dpo', 5, 0 UNION ALL SELECT 'working-capital', 'cash_conversion_cycle', 6, 1 UNION ALL
  SELECT 'ratios', 'current_ratio', 1, 0 UNION ALL SELECT 'ratios', 'quick_ratio', 2, 0 UNION ALL
  SELECT 'ratios', 'debt_to_equity', 3, 1 UNION ALL SELECT 'ratios', 'interest_cover', 4, 0 UNION ALL
  SELECT 'ratios', 'roe', 5, 0 UNION ALL SELECT 'ratios', 'roce', 6, 0 UNION ALL
  SELECT 'ratios', 'asset_turnover', 7, 0 UNION ALL SELECT 'ratios', 'effective_tax_rate', 8, 1 UNION ALL
  SELECT 'receivable', 'receivables_balance', 1, 0 UNION ALL SELECT 'receivable', 'dso', 2, 1 UNION ALL
  SELECT 'payable', 'payables_balance', 1, 1 UNION ALL SELECT 'payable', 'dpo', 2, 0 UNION ALL
  SELECT 'inventory', 'inventory_turnover', 1, 0 UNION ALL SELECT 'inventory', 'dio', 2, 1 UNION ALL
  SELECT 'fixed-assets', 'non_current_assets', 1, 0 UNION ALL SELECT 'fixed-assets', 'fixed_asset_turnover', 2, 0 UNION ALL
  SELECT 'cash-flow-mgmt', 'cash_balance', 1, 0 UNION ALL SELECT 'cash-flow-mgmt', 'liquid_assets', 2, 0 UNION ALL
  SELECT 'cash-flow-mgmt', 'minimum_operating_cash', 3, 0 UNION ALL SELECT 'cash-flow-mgmt', 'surplus_liquidity', 4, 0 UNION ALL
  SELECT 'liquidity-risk', 'current_ratio', 1, 0 UNION ALL SELECT 'liquidity-risk', 'cash_ratio', 2, 0 UNION ALL
  SELECT 'liquidity-risk', 'defensive_interval', 3, 0 UNION ALL SELECT 'liquidity-risk', 'debt_service_cover', 4, 0 UNION ALL
  SELECT 'financial-risk', 'altman_z', 1, 0 UNION ALL SELECT 'financial-risk', 'piotroski_f', 2, 0 UNION ALL
  SELECT 'financial-risk', 'beneish_m', 3, 1 UNION ALL SELECT 'financial-risk', 'debt_to_ebitda', 4, 1 UNION ALL
  SELECT 'credit-risk', 'receivables_balance', 1, 0 UNION ALL SELECT 'credit-risk', 'dso', 2, 1 UNION ALL
  SELECT 'corporate-overview', 'wacc', 1, 1 UNION ALL SELECT 'corporate-overview', 'net_debt', 2, 1 UNION ALL
  SELECT 'corporate-overview', 'debt_to_equity', 3, 1 UNION ALL SELECT 'corporate-overview', 'enterprise_value', 4, 0 UNION ALL
  SELECT 'capital-structure', 'debt_to_equity', 1, 1 UNION ALL SELECT 'capital-structure', 'debt_to_assets', 2, 1 UNION ALL
  SELECT 'capital-structure', 'equity_ratio', 3, 0 UNION ALL SELECT 'capital-structure', 'net_debt_to_ebitda', 4, 1 UNION ALL
  SELECT 'wacc', 'wacc', 1, 1 UNION ALL SELECT 'debt-financing', 'total_debt', 1, 1 UNION ALL
  SELECT 'debt-financing', 'interest_cover', 2, 0 UNION ALL SELECT 'debt-financing', 'debt_service_cover', 3, 0
) m JOIN modules x ON x.code = m.module_code
WHERE EXISTS (SELECT 1 FROM financial_formula_definitions d WHERE d.metric_key = m.metric_key);
