-- 100_executive_scorecard.sql
-- The Executive Overview showed two KPI sets for the same figures: fifteen cards from this registry for the selected
-- month above the page, and the page's own scorecard for the range the dashboard filter chooses (MTD, QTD, YTD), so the
-- same names carried different numbers (revenue for the month against revenue for the year to date). The page now has
-- one scorecard (the eight figures of the executive design: revenue, gross profit, EBITDA, net profit, total assets,
-- total liabilities, cash and working capital), which follows the filter; its ratios and margins live in their own
-- tiles and on the Ratios page. Only the main Executive Overview loses its registry cards: the focused dashboards and
-- every other page keep theirs.
DELETE FROM module_metrics WHERE module_code = 'overview';
