-- 102_income_statement_tax_rate.sql
-- The effective tax rate belongs to the income statement (metric_owners), so it is a card there as well as on the
-- Finance Dashboard. Additive.
INSERT IGNORE INTO module_metrics (module_code, metric_key, sort_order, lower_is_better) VALUES ('fs-income-statement', 'effective_tax_rate', 3, 1);
