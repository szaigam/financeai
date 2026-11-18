-- 091_calculation_status_and_formula_corrections.sql
-- 1. Calculation status: each formula says what its result is (result_kind), whether it rests on a stated proxy
--    (proxy_note), and when it does not apply (requires_positive_json, not_applicable_reason). Each stored result keeps
--    the status (ACTUAL, CALCULATED, ESTIMATED, FORECAST, SCENARIO, PARTIAL, MISSING_INPUT, UNMAPPED, UNVERIFIED,
--    NOT_APPLICABLE, BLOCKED) and an explanation of anything missing.
-- 2. No zero is ever put in place of a zero denominator: every formula takes NOT_AVAILABLE.
-- 3. Corrections, as new formula versions (version 1 stays in the history). EBIT (INP-010) leaves out other income and
--    INP-011 profit before tax adds it (EBIT + other income - finance costs), as the statements do; its result is unchanged;
--    INP-005 states the other liabilities it already adds, so a change to them recalculates it; INP-006 total equity
--    reads every equity account (equity_total) rather than needing share capital and retained earnings tagged first.
-- 4. Formulas the platform lacked: effective tax rate, net debt, liabilities to equity, capital employed, operating
--    working capital and the balance sheet check.
-- Forward-only; re-running changes nothing already done.

ALTER TABLE financial_formula_definitions
  ADD COLUMN IF NOT EXISTS result_kind VARCHAR(12) NOT NULL DEFAULT 'DERIVED' AFTER zero_denominator_policy,
  ADD COLUMN IF NOT EXISTS proxy_note VARCHAR(400) NULL AFTER result_kind,
  ADD COLUMN IF NOT EXISTS requires_positive_json TEXT NULL AFTER proxy_note,
  ADD COLUMN IF NOT EXISTS not_applicable_reason VARCHAR(255) NULL AFTER requires_positive_json;
-- @@
ALTER TABLE financial_formula_definitions
  ADD CONSTRAINT chk_ffd_result_kind CHECK (result_kind IN ('INPUT','DERIVED','FORECAST','SCENARIO'));
-- @@
ALTER TABLE financial_calculation_results
  ADD COLUMN IF NOT EXISTS calculation_status VARCHAR(16) NULL AFTER status,
  ADD COLUMN IF NOT EXISTS explanation_json TEXT NULL AFTER calculation_status;
-- @@
UPDATE financial_formula_definitions SET zero_denominator_policy = 'NOT_AVAILABLE' WHERE zero_denominator_policy <> 'NOT_AVAILABLE';
-- @@
UPDATE financial_formula_definitions SET result_kind = 'INPUT' WHERE formula_id IN ('INP-002', 'INP-006', 'INP-008');
-- @@
UPDATE financial_formula_definitions SET result_kind = 'FORECAST' WHERE formula_id = 'FPA-F05-FORECAST';
-- @@
UPDATE financial_formula_definitions SET proxy_note = CASE formula_id
  WHEN 'RAT-WC-01' THEN 'Revenue stands in for credit sales, and the closing receivables balance for the average.'
  WHEN 'RAT-WC-02' THEN 'The closing inventory balance stands in for the average.'
  WHEN 'RAT-WC-03' THEN 'Cost of sales stands in for credit purchases, and the closing payables balance for the average.'
  WHEN 'RAT-EFF-03' THEN 'Revenue stands in for credit sales, and the closing receivables balance for the average.'
  WHEN 'RAT-EFF-04' THEN 'The closing inventory balance stands in for the average.'
  WHEN 'RAT-EFF-05' THEN 'Cost of sales stands in for credit purchases, and the closing payables balance for the average.'
  WHEN 'RAT-EFF-01' THEN 'The closing total assets stand in for the average.'
  WHEN 'RAT-PRF-06' THEN 'The closing total assets stand in for the average.'
  WHEN 'RAT-PRF-07' THEN 'The closing equity stands in for the average.'
  WHEN 'RAT-PRF-08' THEN 'The closing capital employed stands in for the average.'
END WHERE formula_id IN ('RAT-WC-01','RAT-WC-02','RAT-WC-03','RAT-EFF-03','RAT-EFF-04','RAT-EFF-05','RAT-EFF-01','RAT-PRF-06','RAT-PRF-07','RAT-PRF-08')
  AND proxy_note IS NULL;
-- @@
-- Corrections as version 2.
UPDATE financial_formula_versions SET is_active = 0 WHERE formula_id IN ('INP-005','INP-006','INP-011') AND version = 1
  AND NOT EXISTS (SELECT 1 FROM (SELECT formula_id FROM financial_formula_versions WHERE version = 2) v WHERE v.formula_id = financial_formula_versions.formula_id);
-- @@
INSERT IGNORE INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by) VALUES
  ('INP-011', 2, 'Profit Before Tax (PBT)', 'INP-010 + other_income - finance_cost',
   '{"op":"sub","args":[{"op":"add","args":[{"var":"INP-010"},{"var":"other_income"}]},{"var":"finance_cost"}]}',
   '["INP-010","other_income","finance_cost"]', 'FLOW', 2, 'HALF_UP',
   'Other income now enters here, below EBIT, as the statements show it (EBIT version 2 no longer carries it); profit before tax itself is unchanged.', 1, NOW(3), NULL),
  ('INP-005', 2, 'Total Liabilities', 'INP-004 + long_term_debt + other_non_current_liabilities',
   '{"op":"add","args":[{"var":"INP-004"},{"var":"long_term_debt"},{"coalesce":[{"var":"other_non_current_liabilities"},0]}]}',
   '["INP-004","long_term_debt","other_non_current_liabilities"]', 'CLOSING', 2, 'HALF_UP',
   'Expression and dependencies now state the other non-current liabilities the calculation already adds.', 1, NOW(3), NULL),
  ('INP-006', 2, 'Total Equity', 'equity_total',
   '{"var":"equity_total"}', '["equity_total"]', 'CLOSING', 2, 'HALF_UP',
   'Total equity is every equity account plus profit not yet closed, read from the ledger; version 1 needed share capital and retained earnings identified first, so a company whose accounts were not tagged had no total equity.', 1, NOW(3), NULL);
-- @@
UPDATE financial_formula_definitions d JOIN financial_formula_versions v ON v.formula_id = d.formula_id AND v.version = 2
SET d.formula_expression = v.formula_expression, d.expression_spec_json = v.expression_spec_json, d.dependencies_json = v.dependencies_json,
    d.active_version = 2, d.description = CASE d.formula_id
      WHEN 'INP-011' THEN 'EBIT + Other Income - Finance Costs'
      WHEN 'INP-005' THEN 'Current Liabilities + Long-Term Debt + Other Non-Current Liabilities'
      ELSE 'Every equity account plus profit not yet closed' END
WHERE d.formula_id IN ('INP-005','INP-006','INP-011') AND d.active_version = 1;
-- @@
INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES
  ('INP-011','other_income','MEASURE'), ('INP-005','other_non_current_liabilities','MEASURE'), ('INP-006','equity_total','MEASURE');
-- @@
-- New formulas.
INSERT IGNORE INTO financial_formula_definitions
  (formula_id, metric_key, name, module_code, schedule_ref, dag_level, description, formula_expression, expression_spec_json, dependencies_json,
   basis_mode, currency_treatment, period_applicability, precision_digits, rounding_mode, missing_input_policy, zero_denominator_policy,
   result_kind, proxy_note, requires_positive_json, not_applicable_reason, conflict_note, active_version, is_active, updated_by, created_at, updated_at) VALUES
  ('RAT-PRF-10', 'effective_tax_rate', 'Effective Tax Rate %', 'RATIOS', '', 4, 'Income Tax Expense / Profit Before Tax * 100',
   'tax / INP-011 * 100', '{"op":"mul","args":[{"op":"div","args":[{"var":"tax"},{"var":"INP-011"}]},100]}', '["tax","INP-011"]',
   'FLOW', 'RATIO', 'ALL', 4, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'DERIVED', NULL, '["INP-011"]',
   'There is no profit before tax, so a tax rate on it has no meaning.', NULL, 1, 1, NULL, NOW(3), NOW(3)),
  ('INP-NETDEBT', 'net_debt', 'Net Debt', 'INPUTS', '', 3, 'Interest-bearing Debt - Cash and Short-term Investments',
   'INP-DEBT - INP-LIQ', '{"op":"sub","args":[{"var":"INP-DEBT"},{"var":"INP-LIQ"}]}', '["INP-DEBT","INP-LIQ"]',
   'CLOSING', 'FUNCTIONAL', 'ALL', 2, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'DERIVED', NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3)),
  ('RAT-SOL-10', 'liabilities_to_equity', 'Liabilities to Equity', 'RATIOS', '', 4, 'Total Liabilities / Total Equity',
   'INP-005 / INP-006', '{"op":"div","args":[{"var":"INP-005"},{"var":"INP-006"}]}', '["INP-005","INP-006"]',
   'CLOSING', 'RATIO', 'ALL', 4, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'DERIVED', NULL, '["INP-006"]',
   'Equity is not above zero, so a ratio to it is not meaningful.', NULL, 1, 1, NULL, NOW(3), NOW(3)),
  ('RAT-LIQ-07', 'capital_employed', 'Capital Employed', 'RATIOS', '', 4, 'Total Assets - Current Liabilities',
   'INP-003 - INP-004', '{"op":"sub","args":[{"var":"INP-003"},{"var":"INP-004"}]}', '["INP-003","INP-004"]',
   'CLOSING', 'FUNCTIONAL', 'ALL', 2, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'DERIVED', NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3)),
  ('RAT-WC-05', 'operating_working_capital', 'Operating Net Working Capital', 'WORKING_CAPITAL', '', 3, 'Trade Receivables + Inventory - Trade Payables',
   'receivables + inventory - payables', '{"op":"sub","args":[{"op":"add","args":[{"var":"receivables"},{"var":"inventory"}]},{"var":"payables"}]}',
   '["receivables","inventory","payables"]', 'CLOSING', 'FUNCTIONAL', 'ALL', 2, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'DERIVED', NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3)),
  ('STM-BSCHK', 'balance_sheet_difference', 'Balance Sheet Check', 'STATEMENTS', '', 3, 'Total Assets - Total Liabilities - Total Equity (zero when the balance sheet balances)',
   'INP-003 - INP-005 - INP-006', '{"op":"sub","args":[{"op":"sub","args":[{"var":"INP-003"},{"var":"INP-005"}]},{"var":"INP-006"}]}',
   '["INP-003","INP-005","INP-006"]', 'CLOSING', 'FUNCTIONAL', 'ALL', 2, 'HALF_UP', 'INCOMPLETE', 'NOT_AVAILABLE', 'DERIVED', NULL, NULL, NULL, NULL, 1, 1, NULL, NOW(3), NOW(3));
-- @@
INSERT IGNORE INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by)
SELECT formula_id, 1, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, 'Added for the calculation engine standard (Prompt 2)', 1, NOW(3), NULL
FROM financial_formula_definitions WHERE formula_id IN ('RAT-PRF-10','INP-NETDEBT','RAT-SOL-10','RAT-LIQ-07','RAT-WC-05','STM-BSCHK');
-- @@
INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES
  ('RAT-PRF-10','tax','MEASURE'), ('RAT-PRF-10','INP-011','FORMULA'),
  ('INP-NETDEBT','INP-DEBT','FORMULA'), ('INP-NETDEBT','INP-LIQ','FORMULA'),
  ('RAT-SOL-10','INP-005','FORMULA'), ('RAT-SOL-10','INP-006','FORMULA'),
  ('RAT-LIQ-07','INP-003','FORMULA'), ('RAT-LIQ-07','INP-004','FORMULA'),
  ('RAT-WC-05','receivables','MEASURE'), ('RAT-WC-05','inventory','MEASURE'), ('RAT-WC-05','payables','MEASURE'),
  ('STM-BSCHK','INP-003','FORMULA'), ('STM-BSCHK','INP-005','FORMULA'), ('STM-BSCHK','INP-006','FORMULA');
-- @@
-- EBIT (INP-010) added other income in its executable spec although its expression showed none; profit before tax now
-- adds it (version 2 of INP-011), so EBIT version 2 leaves it out, as the statements do.
UPDATE financial_formula_versions SET is_active = 0 WHERE formula_id IN ('INP-010','AUD-R07-MAT') AND version = 1
  AND NOT EXISTS (SELECT 1 FROM (SELECT formula_id FROM financial_formula_versions WHERE version = 2) v WHERE v.formula_id = financial_formula_versions.formula_id);
-- @@
INSERT IGNORE INTO financial_formula_versions (formula_id, version, name, formula_expression, expression_spec_json, dependencies_json, basis_mode, precision_digits, rounding_mode, change_reason, is_active, effective_from, created_by) VALUES
  ('INP-010', 2, 'EBIT', 'INP-009 - depreciation', '{"op":"sub","args":[{"var":"INP-009"},{"var":"depreciation"}]}', '["INP-009","depreciation"]',
   'FLOW', 2, 'HALF_UP', 'Version 1 added other income although its expression did not show it; other income now enters profit before tax, below EBIT.', 1, NOW(3), NULL),
  ('AUD-R07-MAT', 2, 'Overall Materiality', 'INP-011 * audit_materiality_pct', '{"op":"mul","args":[{"var":"INP-011"},{"var":"audit_materiality_pct"}]}',
   '["INP-011","audit_materiality_pct"]', 'FLOW', 2, 'HALF_UP', 'Version 1 assumed 5% when the company set no materiality percentage; it is now a missing input.', 1, NOW(3), NULL);
-- @@
UPDATE financial_formula_definitions d JOIN financial_formula_versions v ON v.formula_id = d.formula_id AND v.version = 2
SET d.formula_expression = v.formula_expression, d.expression_spec_json = v.expression_spec_json, d.dependencies_json = v.dependencies_json, d.active_version = 2
WHERE d.formula_id IN ('INP-010','AUD-R07-MAT') AND d.active_version = 1;
-- @@
INSERT IGNORE INTO financial_formula_dependencies (formula_id, depends_on_id, dependency_type) VALUES ('AUD-R07-MAT','audit_materiality_pct','ASSUMPTION');
-- @@
-- Total equity no longer reads share capital or retained earnings, so a change to them no longer recalculates it.
DELETE FROM financial_formula_dependencies WHERE formula_id = 'INP-006' AND depends_on_id IN ('retained_earnings', 'share_capital', 'other_equity');
-- @@
-- Merger model: one-off integration costs in the first year (optional, before tax).
UPDATE model_kinds SET fields_json = REPLACE(fields_json,
  '{"key":"pre_tax_synergies","label":"Pre-tax synergies","type":"amount","optional":true}',
  '{"key":"pre_tax_synergies","label":"Pre-tax synergies","type":"amount","optional":true},{"key":"integration_costs","label":"Integration costs in the first year (before tax)","type":"amount","optional":true}')
WHERE code = 'merger' AND fields_json NOT LIKE '%integration_costs%';
