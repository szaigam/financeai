-- 103_income_statement_card_order.sql
-- On the income statement the effective tax rate follows profit before tax, in the order the statement reads.
UPDATE module_metrics SET sort_order = 99 WHERE module_code = 'fs-income-statement' AND metric_key = 'effective_tax_rate';
