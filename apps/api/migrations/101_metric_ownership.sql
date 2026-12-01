-- 101_metric_ownership.sql
-- One owner for every metric shown as a KPI card. financial_formula_definitions already says what each metric is (name,
-- definition, formula, unit, currency treatment, period); this says which page it belongs to. A metric appears as a card on
-- its owner page and, where it adds something, on a few pages that use it for their own purpose (a subledger's days, a
-- risk view, a focused dashboard). Before this, cash and revenue were cards on eight pages each and some pages were
-- card-for-card copies of another. No metric loses its last page, and no page loses its content: a page without cards
-- shows none. Additive for ownership; the card rows removed are configuration, kept below for reference.
CREATE TABLE IF NOT EXISTS metric_owners (
  metric_key VARCHAR(64) NOT NULL PRIMARY KEY,
  module_code VARCHAR(48) NOT NULL,
  note VARCHAR(255) NULL,
  CONSTRAINT fk_metric_owner_module FOREIGN KEY (module_code) REFERENCES modules (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
INSERT IGNORE INTO metric_owners (metric_key, module_code, note) VALUES
  ('revenue_total', 'overview', 'Executive scorecard'), ('gross_profit', 'overview', 'Executive scorecard'), ('ebitda', 'overview', 'Executive scorecard'),
  ('net_income', 'overview', 'Executive scorecard'), ('total_assets', 'overview', 'Executive scorecard; detail on the balance sheet'),
  ('total_liabilities', 'overview', 'Executive scorecard; detail on the balance sheet'), ('cash_balance', 'overview', 'Executive scorecard; treasury detail'),
  ('working_capital', 'overview', 'Executive scorecard; working capital analysis'),
  ('total_equity', 'fs-balance-sheet', NULL), ('balance_sheet_difference', 'fs-balance-sheet', NULL),
  ('ebit', 'fs-income-statement', NULL), ('profit_before_tax', 'fs-income-statement', NULL), ('effective_tax_rate', 'fs-income-statement', NULL),
  ('operating_cash_flow', 'fs-cash-flow', NULL), ('investing_cash_flow', 'fs-cash-flow', NULL), ('financing_cash_flow', 'fs-cash-flow', NULL),
  ('gross_margin', 'an-profitability', NULL), ('ebitda_margin', 'an-profitability', NULL), ('ebit_margin', 'an-profitability', NULL),
  ('net_margin', 'an-profitability', NULL), ('roe', 'an-profitability', NULL), ('roa', 'an-profitability', NULL), ('roce', 'an-profitability', NULL),
  ('current_ratio', 'an-liquidity', NULL), ('quick_ratio', 'an-liquidity', NULL), ('cash_ratio', 'an-liquidity', NULL), ('defensive_interval', 'an-liquidity', NULL),
  ('debt_to_equity', 'an-solvency', NULL), ('debt_to_assets', 'an-solvency', NULL), ('interest_cover', 'an-solvency', NULL), ('net_debt_to_ebitda', 'an-solvency', NULL),
  ('asset_turnover', 'an-efficiency', NULL), ('receivables_turnover', 'an-efficiency', NULL), ('inventory_turnover', 'an-efficiency', NULL),
  ('payables_turnover', 'an-efficiency', NULL), ('fixed_asset_turnover', 'an-efficiency', NULL),
  ('operating_working_capital', 'working-capital', NULL), ('dso', 'working-capital', NULL), ('dio', 'working-capital', NULL),
  ('dpo', 'working-capital', NULL), ('cash_conversion_cycle', 'working-capital', NULL),
  ('liquid_assets', 'tr-position', NULL), ('minimum_operating_cash', 'tr-position', NULL), ('surplus_liquidity', 'tr-position', NULL),
  ('total_debt', 'tr-covenants', NULL), ('debt_service_cover', 'tr-covenants', NULL),
  ('net_debt', 'corporate-overview', NULL), ('enterprise_value', 'corporate-overview', NULL), ('wacc', 'wacc', NULL), ('equity_ratio', 'capital-structure', NULL),
  ('altman_z', 'an-scores', NULL), ('piotroski_f', 'an-scores', NULL), ('beneish_m', 'an-scores', NULL), ('debt_to_ebitda', 'financial-risk', NULL),
  ('receivables_balance', 'receivable', NULL), ('payables_balance', 'payable', NULL), ('non_current_assets', 'fixed-assets', NULL);
-- @@
-- Cards a focused dashboard gains: each shows the figures of its focus beyond the executive scorecard.
INSERT IGNORE INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES
  ('exec-finance', 'ebit', 1, 0), ('exec-finance', 'profit_before_tax', 2, 0), ('exec-finance', 'effective_tax_rate', 3, 1);
-- @@
-- The cards each page keeps: its own metrics, and the uses agreed above. Every other card row goes.
DELETE FROM module_metrics WHERE (module_code, metric_key) NOT IN (('fixed-assets', 'non_current_assets'), ('fixed-assets', 'fixed_asset_turnover'),
  ('inventory', 'inventory_turnover'), ('inventory', 'dio'),
  ('payable', 'payables_balance'), ('payable', 'dpo'),
  ('receivable', 'receivables_balance'), ('receivable', 'dso'),
  ('credit-risk', 'receivables_balance'), ('credit-risk', 'dso'),
  ('finance-overview', 'gross_margin'), ('finance-overview', 'ebitda_margin'), ('finance-overview', 'net_margin'), ('finance-overview', 'roce'),
  ('an-efficiency', 'asset_turnover'), ('an-efficiency', 'receivables_turnover'), ('an-efficiency', 'inventory_turnover'), ('an-efficiency', 'payables_turnover'), ('an-efficiency', 'fixed_asset_turnover'),
  ('an-liquidity', 'current_ratio'), ('an-liquidity', 'quick_ratio'), ('an-liquidity', 'cash_ratio'), ('an-liquidity', 'defensive_interval'),
  ('an-profitability', 'gross_margin'), ('an-profitability', 'ebitda_margin'), ('an-profitability', 'ebit_margin'), ('an-profitability', 'net_margin'),
  ('an-profitability', 'roe'), ('an-profitability', 'roa'), ('an-profitability', 'roce'),
  ('an-solvency', 'debt_to_equity'), ('an-solvency', 'debt_to_assets'), ('an-solvency', 'interest_cover'), ('an-solvency', 'net_debt_to_ebitda'),
  ('working-capital', 'working_capital'), ('working-capital', 'operating_working_capital'), ('working-capital', 'dso'), ('working-capital', 'dio'),
  ('working-capital', 'dpo'), ('working-capital', 'cash_conversion_cycle'),
  ('capital-structure', 'debt_to_equity'), ('capital-structure', 'equity_ratio'),
  ('corporate-overview', 'net_debt'), ('corporate-overview', 'enterprise_value'), ('corporate-overview', 'wacc'),
  ('wacc', 'wacc'),
  ('exec-cash', 'total_debt'), ('exec-cash', 'net_debt'), ('exec-cash', 'cash_ratio'),
  ('exec-insights', 'altman_z'), ('exec-insights', 'piotroski_f'),
  ('exec-accounting', 'total_equity'), ('exec-accounting', 'balance_sheet_difference'), ('exec-accounting', 'receivables_balance'), ('exec-accounting', 'payables_balance'),
  ('exec-finance', 'ebit'), ('exec-finance', 'profit_before_tax'), ('exec-finance', 'effective_tax_rate'), ('exec-finance', 'net_margin'),
  ('exec-performance', 'gross_margin'), ('exec-performance', 'ebitda_margin'), ('exec-performance', 'roe'), ('exec-performance', 'roa'),
  ('fs-balance-sheet', 'total_assets'), ('fs-balance-sheet', 'total_liabilities'), ('fs-balance-sheet', 'total_equity'), ('fs-balance-sheet', 'balance_sheet_difference'),
  ('fs-cash-flow', 'operating_cash_flow'), ('fs-cash-flow', 'investing_cash_flow'), ('fs-cash-flow', 'financing_cash_flow'),
  ('fs-income-statement', 'ebit'), ('fs-income-statement', 'profit_before_tax'),
  ('an-scores', 'altman_z'), ('an-scores', 'piotroski_f'), ('an-scores', 'beneish_m'),
  ('liquidity-risk', 'defensive_interval'), ('liquidity-risk', 'debt_service_cover'),
  ('financial-risk', 'debt_to_ebitda'), ('financial-risk', 'beneish_m'),
  ('tr-covenants', 'total_debt'), ('tr-covenants', 'interest_cover'), ('tr-covenants', 'debt_service_cover'),
  ('tr-position', 'cash_balance'), ('tr-position', 'liquid_assets'), ('tr-position', 'minimum_operating_cash'), ('tr-position', 'surplus_liquidity')
);
-- @@
INSERT IGNORE INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('metric_owners', 'ACCOUNTING', 'Metric ownership', 'The page each KPI belongs to. A metric is a card on its owner page and only where another page uses it for its own purpose.', 'FULL', '', 20);
