-- 114_cash_forecast_run_rate.sql
-- The 13-week cash forecast is built from open invoices and bills, debt schedules and scheduled items. A company whose
-- books come from uploaded statements has none of these, so its forecast was a flat line at today's cash although the
-- ledger shows it generating cash every month. Where no open receivables or payables exist, the forecast now carries the
-- ledger's own run-rate: the average monthly net change in cash over the runway window (treasury_runway_months), spread
-- evenly by week. It is labelled as a run-rate, never as a receipt or payment, and is dropped as soon as open items exist,
-- so nothing is counted twice.
INSERT INTO forecast_sources (code, label, flow, basis_code, note, sort_order) VALUES
  ('RUN_RATE_IN', 'Cash run-rate (ledger)', 'IN', 'MODELLED', 'Average monthly net cash generated over recent months, spread by week; used only when no open invoices or bills exist', 6),
  ('RUN_RATE_OUT', 'Cash burn run-rate (ledger)', 'OUT', 'MODELLED', 'Average monthly net cash used over recent months, spread by week; used only when no open invoices or bills exist', 7)
ON DUPLICATE KEY UPDATE label = VALUES(label), note = VALUES(note);
