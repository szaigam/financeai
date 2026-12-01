-- 115_forecast_formula_dependencies.sql
-- The five-year forecast (FPA-F05) reads profit before tax, gross profit, operating expenses, cost of sales, tax, finance
-- cost, non-current assets and debt, but declared only some of them. The formula graph could therefore run it before
-- profit before tax existed, and it reported "effective tax rate missing" for a company with a positive profit — found
-- by running the whole registry with every input supplied (services/calc/tests/test_formula_completion.py). Every value
-- it reads is now a declared dependency, and the growth, fade, capex and shares assumptions it requires are listed too,
-- so a change to any of them recalculates it. Recorded as a new formula version.
UPDATE financial_formula_definitions
SET dependencies_json = '["revenue","cogs","tax","finance_cost","cash","short_term_investments","STM-002","land","INP-002","INP-007","INP-008","INP-011","INP-DEBT","INP-LIQ","receivables","inventory","payables","retained_earnings","share_capital","terminal_growth_rate","forecast_da_rate","dividend_payout_ratio","scheduled_ltd_repayment","shares_outstanding","revenue_growth_y1","growth_fade_pp","capex_pct_revenue"]',
    active_version = active_version + 1
WHERE formula_id = 'FPA-F05-FORECAST';
-- @@
UPDATE financial_formula_versions SET is_active = 0 WHERE formula_id = 'FPA-F05-FORECAST';
-- @@
INSERT INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
  SELECT formula_id, active_version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode,
    'Declares every value it reads, so it runs after profit before tax and the cost lines', 1, NOW(3), NULL
  FROM financial_formula_definitions WHERE formula_id = 'FPA-F05-FORECAST';
-- @@
INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES
  ('FPA-F05-FORECAST', 'INP-002', 'FORMULA'), ('FPA-F05-FORECAST', 'INP-007', 'FORMULA'), ('FPA-F05-FORECAST', 'INP-008', 'FORMULA'),
  ('FPA-F05-FORECAST', 'INP-011', 'FORMULA'), ('FPA-F05-FORECAST', 'cogs', 'MEASURE'), ('FPA-F05-FORECAST', 'tax', 'MEASURE'),
  ('FPA-F05-FORECAST', 'finance_cost', 'MEASURE'), ('FPA-F05-FORECAST', 'cash', 'MEASURE'), ('FPA-F05-FORECAST', 'short_term_investments', 'MEASURE'),
  ('FPA-F05-FORECAST', 'shares_outstanding', 'ASSUMPTION'), ('FPA-F05-FORECAST', 'revenue_growth_y1', 'ASSUMPTION'),
  ('FPA-F05-FORECAST', 'growth_fade_pp', 'ASSUMPTION'), ('FPA-F05-FORECAST', 'capex_pct_revenue', 'ASSUMPTION');
