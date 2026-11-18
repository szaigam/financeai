-- 095_model_result_status.sql
-- Corporate finance and valuation results carry the calculation status of the platform standard (audit finding A-11).
-- The status is a property of the model kind, held here as data, with the reason a reader sees next to the result:
--   FORECAST   the result rests on projected cash flows, earnings or dividends entered as assumptions;
--   ESTIMATED  it rests on market or peer assumptions (multiples, beta, risk premium, volatility, segment values);
--   CALCULATED it is worked out exactly from the stated inputs.
-- Scenario rows inside a result are SCENARIO (added by the API). Forward-only.
ALTER TABLE model_kinds
  ADD COLUMN IF NOT EXISTS result_status VARCHAR(24) NOT NULL DEFAULT 'ESTIMATED',
  ADD COLUMN IF NOT EXISTS result_note VARCHAR(255) NULL;
-- @@
ALTER TABLE model_kinds ADD CONSTRAINT chk_model_kind_result_status CHECK (result_status IN ('FORECAST', 'ESTIMATED', 'CALCULATED'));
-- @@
UPDATE model_kinds SET result_status = 'FORECAST', result_note = 'Rests on the projected cash flows and the discount rate entered as assumptions; not an actual.' WHERE code IN ('dcf', 'capital-budget');
-- @@
UPDATE model_kinds SET result_status = 'FORECAST', result_note = 'Rests on the projected operating results and financing entered as assumptions; not an actual.' WHERE code IN ('lbo', 'merger', 'projection', 'debt-financing');
-- @@
UPDATE model_kinds SET result_status = 'FORECAST', result_note = 'Rests on the future performance or dividends entered as assumptions; not an actual.' WHERE code IN ('earnout', 'equity');
-- @@
UPDATE model_kinds SET result_status = 'ESTIMATED', result_note = 'Rests on peer or transaction multiples entered by the user; no market data feed is connected.' WHERE code IN ('comps', 'precedents');
-- @@
UPDATE model_kinds SET result_status = 'ESTIMATED', result_note = 'Rests on market assumptions entered by the user (beta, risk premium, volatility, cost curves or segment values).' WHERE code IN ('wacc', 'value-at-risk', 'sotp', 'capital-structure', 'eva');
-- @@
UPDATE model_kinds SET result_status = 'CALCULATED', result_note = 'Worked out exactly from the figures entered.' WHERE code IN ('portfolio', 'purchase-price');
