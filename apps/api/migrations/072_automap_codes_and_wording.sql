-- Found loading four companies' 10-K statements:
-- 1. "Gross margin" (Apple, Microsoft) is a subtotal like "gross profit", but was posted as an account.
-- 2. A new account of a kind the chart had no numbered account for got a code like UP0070. Each kind now has the first
--    code of its range, so a new account is numbered beside its kind.
-- 3. Other non-current liabilities (deferred taxes, provisions, long-term accruals) are operating items for the cash
--    flow statement, not financing; debt has its own kinds.
INSERT INTO statement_total_patterns (pattern) VALUES ('gross margin') ON DUPLICATE KEY UPDATE pattern = pattern;
-- @@
ALTER TABLE account_subtypes ADD COLUMN code_start INT NULL;
-- @@
UPDATE account_subtypes SET code_start = CASE code
  WHEN 'CASH' THEN 1000 WHEN 'RECEIVABLES' THEN 1100 WHEN 'INVENTORY' THEN 1200 WHEN 'OTHER_CURRENT_ASSET' THEN 1300
  WHEN 'NON_CURRENT_ASSET' THEN 1500 WHEN 'PAYABLES' THEN 2000 WHEN 'OTHER_CURRENT_LIABILITY' THEN 2200 WHEN 'SHORT_TERM_DEBT' THEN 2400
  WHEN 'LONG_TERM_DEBT' THEN 2500 WHEN 'OTHER_NON_CURRENT_LIABILITY' THEN 2800 WHEN 'EQUITY' THEN 3000 WHEN 'REVENUE' THEN 4000
  WHEN 'OTHER_INCOME' THEN 7100 WHEN 'COGS' THEN 5000 WHEN 'OPEX' THEN 6000 WHEN 'DEPRECIATION' THEN 6900 WHEN 'FINANCE_COST' THEN 7000
  WHEN 'TAX' THEN 8000 ELSE code_start END;
-- @@
UPDATE account_subtypes SET default_cash_flow_tag = 'OPERATING' WHERE code = 'OTHER_NON_CURRENT_LIABILITY';
