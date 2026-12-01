-- 107_forecast_from_actuals.sql
-- The financial forecast can be built from the company's own ledger history instead of hand-entered assumptions: each
-- driver (growth, cost ratios, tax, capital spending, working-capital days, debt cost) is read from completed financial
-- years, and the method is tested by forecasting past years and comparing them with what was posted. How many years of
-- history are read, and how many recent years the cost ratios are averaged over, are settings rather than code.
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('forecast_history_years', '5', 'Completed financial years of ledger history read when a forecast is built from actuals'),
  ('forecast_rate_window_years', '3', 'Most recent years whose cost, tax and capital-spending ratios are averaged (revenue-weighted) for a forecast built from actuals')
ON DUPLICATE KEY UPDATE description = VALUES(description);
