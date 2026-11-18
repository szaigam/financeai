-- 096_diluted_eps.sql
-- Diluted earnings per share (audit finding A-14). Diluted EPS needs the weighted average number of shares after the
-- effect of dilutive instruments (options, warrants, convertibles), which the ledger does not hold, so the company states
-- it as an assumption beside shares outstanding. Without it the result is MISSING_INPUT, never basic EPS in disguise.
-- The profit used is net income (INP-012); adjustments to profit for dilutive instruments (for example interest saved on
-- convertible debt) are not modelled, and the formula description says so. Forward-only.
ALTER TABLE entity_financial_assumptions
  ADD COLUMN IF NOT EXISTS diluted_shares_outstanding DECIMAL(19,4) NULL AFTER shares_outstanding;
-- @@
INSERT IGNORE INTO financial_formula_definitions (
  formula_id, metric_key, name, module_code, schedule_ref, dag_level, description, formula_expression, expression_spec_json,
  dependencies_json, basis_mode, currency_treatment, unit_code, period_applicability, precision_digits, rounding_mode,
  missing_input_policy, zero_denominator_policy, result_kind, proxy_note, requires_positive_json, not_applicable_reason,
  conflict_note, active_version, is_active, updated_by, created_at, updated_at)
SELECT 'INP-013D', 'diluted_eps', 'Diluted Earnings Per Share (EPS)', module_code, NULL, dag_level,
  'Net income / weighted average diluted shares (company assumption). Profit adjustments for dilutive instruments are not modelled.',
  'INP-012 / diluted_shares_outstanding', '{"op":"div","args":[{"var":"INP-012"},{"var":"diluted_shares_outstanding"}]}',
  '["INP-012","diluted_shares_outstanding"]', basis_mode, currency_treatment, unit_code, period_applicability, precision_digits, rounding_mode,
  missing_input_policy, zero_denominator_policy, result_kind, NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3)
FROM financial_formula_definitions WHERE formula_id = 'INP-013';
-- @@
INSERT IGNORE INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active)
SELECT formula_id, 1, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode,
  'Added: diluted EPS on the stated weighted average diluted share count', 1
FROM financial_formula_definitions WHERE formula_id = 'INP-013D';
-- @@
INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES
  ('INP-013D', 'INP-012', 'FORMULA'), ('INP-013D', 'diluted_shares_outstanding', 'ASSUMPTION');
