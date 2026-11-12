-- Defensive interval: how many days cash, short-term investments and receivables would pay the day-to-day costs of the
-- business (cost of sales and operating expenses, without depreciation, interest or tax), as in the reference Financial
-- Analysis Suite (sheet F09).
INSERT INTO analysis_measures (measure_key, label, sort_order) VALUES
  ('defensive_assets', 'Cash, short-term investments and receivables', 37),
  ('cash_operating_costs', 'Cost of sales and operating expenses', 38);
-- @@
INSERT INTO ratio_definitions (ratio_key, category_code, label, formula, numerator_key, denominator_key, multiplier, times_days, use_average, positive_denominator, unit_code, lower_is_better, sort_order, notable_change_pct) VALUES
  ('defensive_interval', 'LIQUIDITY', 'Defensive interval', '(Cash + short-term investments + receivables) ÷ (cost of sales + operating expenses) × days in the range', 'defensive_assets', 'cash_operating_costs', 1, 1, 0, 1, 'DAYS', 0, 6, 10.00);
