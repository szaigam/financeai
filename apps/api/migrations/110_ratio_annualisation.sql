-- 110_ratio_annualisation.sql
-- The ratio report (Financial Ratios pages, overview dashboards, covenant tests) sets a range's flows against balances at
-- its end. For a month or a quarter that read the range as if it were a year: asset turnover 0.05x for March against
-- 0.57x for the year, return on equity 1.9%, debt/EBITDA 1.03x against 0.09x. Each ratio that mixes a flow with a
-- balance now says which side is the flow, and the engine annualises that side by twelve over the months the range
-- covers (1 for a twelve-month range, so year-to-date at year end and the last twelve months are unchanged). Days ratios
-- already count the range's own days and are left alone.
ALTER TABLE ratio_definitions
  ADD COLUMN annualise VARCHAR(12) NULL COMMENT 'NUMERATOR or DENOMINATOR: the flow side, annualised by 12 / months in the range';
-- @@
UPDATE ratio_definitions SET annualise = 'NUMERATOR' WHERE ratio_key IN (
  'ocf_ratio', 'return_on_assets', 'return_on_equity', 'roce', 'roic', 'asset_turnover', 'receivables_turnover',
  'inventory_turnover', 'payables_turnover', 'fixed_asset_turnover', 'net_capital_turnover', 'accruals_ratio');
-- @@
UPDATE ratio_definitions SET annualise = 'DENOMINATOR' WHERE ratio_key IN ('net_debt_to_ebitda', 'debt_to_ebitda');
