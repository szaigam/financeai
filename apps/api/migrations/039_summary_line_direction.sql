-- Whether a rise in each Finance Overview summary line is good (1), bad (0) or neither (NULL), so the change is coloured
-- by its meaning: more revenue is good, more operating expenses or debt is not, and more receivables or inventory is
-- neither in itself.
ALTER TABLE finance_summary_lines ADD COLUMN rise_is_good BOOLEAN NULL;
-- @@
UPDATE finance_summary_lines SET rise_is_good = 1 WHERE measure IN ('revenue','gross_profit','ebitda','net_income','operating_cash_flow','cash','equity');
-- @@
UPDATE finance_summary_lines SET rise_is_good = 0 WHERE measure IN ('operating_expenses','total_liabilities','total_debt');
