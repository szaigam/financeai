-- Deterministic insights on the ratio report. Each insight comes from a figure the engine calculated and cites the
-- figure, both periods and the formula; nothing is inferred by the AI. What counts as notable is held here, so an
-- organisation's analysts can change it without a release.
--
-- notable_change_pct: a ratio is reported when it moves by at least this share of its earlier value.
ALTER TABLE ratio_definitions ADD COLUMN notable_change_pct DECIMAL(7,2) NULL AFTER review_above;
-- @@
UPDATE ratio_definitions SET notable_change_pct = 10.00 WHERE notable_change_pct IS NULL;
-- @@
-- Conventional review limits for ratios that had none: below one, current liabilities exceed current assets; interest
-- cover under 1.5 and debt service cover under 1.25 are common lender minimums; net debt above three times EBITDA is a
-- common leverage covenant. The ratio report already flags a ratio outside its limits for review.
UPDATE ratio_definitions SET review_below = 1.000000 WHERE ratio_key IN ('current_ratio', 'quick_ratio') AND review_below IS NULL;
-- @@
UPDATE ratio_definitions SET review_below = 1.500000 WHERE ratio_key IN ('interest_cover', 'ebitda_cover') AND review_below IS NULL;
-- @@
UPDATE ratio_definitions SET review_below = 1.250000 WHERE ratio_key = 'debt_service_cover' AND review_below IS NULL;
-- @@
UPDATE ratio_definitions SET review_above = 3.000000 WHERE ratio_key IN ('net_debt_to_ebitda', 'debt_to_ebitda') AND review_above IS NULL;
-- @@
-- notable_growth_pct: a measure in the growth table is reported when it grows or shrinks by at least this much.
-- rise_is_bad: whether growth in the measure is unfavourable (costs, debt, liabilities).
ALTER TABLE analysis_measures
  ADD COLUMN notable_growth_pct DECIMAL(7,2) NULL AFTER in_growth,
  ADD COLUMN rise_is_bad TINYINT(1) NOT NULL DEFAULT 0 AFTER notable_growth_pct;
-- @@
UPDATE analysis_measures SET notable_growth_pct = 10.00 WHERE in_growth = 1;
-- @@
UPDATE analysis_measures SET rise_is_bad = 1 WHERE measure_key IN ('opex', 'total_expenses', 'total_debt', 'total_liabilities');
