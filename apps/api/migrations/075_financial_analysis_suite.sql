-- The rest of a full statement-analysis ratio suite, measured against the reference Financial Analysis Suite
-- (FY2014/FY2015) for the company Avantal: ROCE, ROIC, pre-tax margin, equity ratio, liabilities to equity, debt to
-- EBITDA, EBITDA cover, fixed asset turnover, operating cash flow ratio and the liquid ratio (cash and short-term
-- investments). Short-term investments get their own kind, so liquidity can count them without counting every other
-- current asset. Each measure says whether it belongs in the growth table.
INSERT INTO account_subtypes (code, label, account_type, statement, section, normal_side, is_debt, default_cash_flow_tag, sort_order, code_start)
SELECT 'SHORT_TERM_INVESTMENT', 'Short-term investments', 'ASSET', 'BS', 'CURRENT_ASSET', 'DEBIT', 0, 'INVESTING', sort_order, 1250
FROM account_subtypes WHERE code = 'CASH';
-- @@
-- The standard chart's own short-term investments account, in every organisation, is now of that kind.
UPDATE account_templates SET subtype = 'SHORT_TERM_INVESTMENT' WHERE subtype = 'OTHER_CURRENT_ASSET' AND name = 'Short-term investments';
-- @@
UPDATE accounts SET subtype = 'SHORT_TERM_INVESTMENT' WHERE subtype = 'OTHER_CURRENT_ASSET' AND name = 'Short-term investments';
-- @@
INSERT INTO statement_line_rules (phrase, subtype_code, priority) VALUES
  ('short term investment', 'SHORT_TERM_INVESTMENT', 10),
  ('marketable securities', 'SHORT_TERM_INVESTMENT', 30),
  ('current investment', 'SHORT_TERM_INVESTMENT', 30)
ON DUPLICATE KEY UPDATE subtype_code = VALUES(subtype_code), priority = VALUES(priority);
-- @@
ALTER TABLE analysis_measures ADD COLUMN in_growth BOOLEAN NOT NULL DEFAULT FALSE;
-- @@
INSERT INTO analysis_measures (measure_key, label, sort_order) VALUES
  ('total_expenses', 'Total expenses before tax', 30),
  ('nopat', 'Operating profit after tax (NOPAT)', 31),
  ('short_term_investments', 'Short-term investments', 32),
  ('liquid_assets', 'Cash and short-term investments', 33),
  ('non_current_assets', 'Non-current assets', 34),
  ('capital_employed', 'Capital employed (total assets less current liabilities)', 35),
  ('invested_capital', 'Invested capital (debt and equity less cash and short-term investments)', 36);
-- @@
UPDATE analysis_measures SET in_growth = TRUE WHERE measure_key IN
  ('revenue','gross_profit','ebitda','ebit','profit_before_tax','net_income','opex','total_expenses','total_assets','total_liabilities','total_equity','total_debt','working_capital','operating_cash_flow');
-- @@
INSERT INTO ratio_definitions (ratio_key, category_code, label, formula, numerator_key, denominator_key, multiplier, times_days, use_average, positive_denominator, unit_code, lower_is_better, sort_order) VALUES
  ('pretax_margin', 'PROFITABILITY', 'Pre-tax margin', 'Profit before tax ÷ revenue × 100', 'profit_before_tax', 'revenue', 100, 0, 0, 0, 'PERCENT', 0, 26),
  ('roce', 'PROFITABILITY', 'Return on capital employed (ROCE)', 'EBIT ÷ (total assets − current liabilities) × 100, closing', 'ebit', 'capital_employed', 100, 0, 0, 1, 'PERCENT', 0, 27),
  ('roic', 'PROFITABILITY', 'Return on invested capital (ROIC)', 'NOPAT ÷ (debt + equity − cash − short-term investments) × 100, where NOPAT = EBIT × (1 − tax ÷ profit before tax)', 'nopat', 'invested_capital', 100, 0, 0, 1, 'PERCENT', 0, 28),
  ('liquid_ratio', 'LIQUIDITY', 'Cash and short-term investments ratio', '(Cash + short-term investments) ÷ current liabilities', 'liquid_assets', 'current_liabilities', 1, 0, 0, 0, 'TIMES', 0, 4),
  ('ocf_ratio', 'LIQUIDITY', 'Operating cash flow ratio', 'Operating cash flow ÷ current liabilities (cash flow derived from the ledger)', 'operating_cash_flow', 'current_liabilities', 1, 0, 0, 0, 'TIMES', 0, 5),
  ('equity_ratio', 'SOLVENCY', 'Equity ratio', 'Total equity ÷ total assets', 'total_equity', 'total_assets', 1, 0, 0, 0, 'TIMES', 0, 17),
  ('liabilities_to_equity', 'SOLVENCY', 'Total liabilities to equity', 'Total liabilities ÷ total equity', 'total_liabilities', 'total_equity', 1, 0, 0, 1, 'TIMES', 1, 18),
  ('debt_to_ebitda', 'SOLVENCY', 'Debt to EBITDA', 'Total debt ÷ EBITDA for the range, not annualised', 'total_debt', 'ebitda', 1, 0, 0, 1, 'TIMES', 1, 19),
  ('ebitda_cover', 'SOLVENCY', 'EBITDA interest cover', 'EBITDA ÷ finance costs', 'ebitda', 'finance_cost', 1, 0, 0, 0, 'TIMES', 0, 20),
  ('fixed_asset_turnover', 'EFFICIENCY', 'Fixed asset turnover', 'Revenue ÷ closing non-current assets, for the range', 'revenue', 'non_current_assets', 1, 0, 0, 0, 'TIMES', 0, 34);
