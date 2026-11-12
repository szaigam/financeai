-- Net debt now subtracts short-term investments as well as cash (they are identifiable since migration 075), as the
-- reference Financial Analysis Suite and common practice define it. The wording follows.
UPDATE analysis_measures SET label = 'Net debt (debt less cash and short-term investments)' WHERE measure_key = 'net_debt';
-- @@
UPDATE ratio_definitions SET formula = '(Total debt − cash − short-term investments) ÷ EBITDA for the range, not annualised' WHERE ratio_key = 'net_debt_to_ebitda';
