-- 112_working_capital_observations.sql
-- The overview's observations covered revenue, operating expenses, net income and negative operating cash flow, so a year
-- in which receivables grew 33% against revenue growth of 15% (collections slowing, DSO up) drew no comment. Receivables,
-- days sales outstanding and cash are now observed the same way: a change beyond the threshold against the comparative
-- range, with a rise in receivables or DSO read as a warning.
INSERT INTO observation_rules (id, metric, title, kind, rise_is_bad, threshold_pct, calculation, sort_order) VALUES
  (5, 'receivables', 'Trade receivables', 'CHANGE', 1, 5.00, '(current − previous) ÷ |previous| × 100, closing balances', 5),
  (6, 'dso', 'Days sales outstanding', 'CHANGE', 1, 5.00, 'Receivables ÷ revenue × days in the range; change against the comparative range', 6),
  (7, 'cash', 'Cash and cash equivalents', 'CHANGE', 0, 5.00, '(current − previous) ÷ |previous| × 100, closing balances', 7)
ON DUPLICATE KEY UPDATE metric = VALUES(metric);
