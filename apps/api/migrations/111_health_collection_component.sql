-- 111_health_collection_component.sql
-- The health score read liquidity, profitability, leverage, interest cover and cash margin, but not how long customers
-- take to pay. A company collecting in 240 days with receivables growing twice as fast as revenue scored 100 "Healthy":
-- its current ratio was flattered by the very receivables that were not being collected. Days sales outstanding is now a
-- component: full weight at 60 days or fewer, none at 120 or more (common credit terms of 30-60 days, doubled before it
-- reads as a collection problem), straight-line between. The thresholds are data, editable like the others.
ALTER TABLE health_score_components DROP CONSTRAINT chk_health_metric;
-- @@
ALTER TABLE health_score_components ADD CONSTRAINT chk_health_metric CHECK (metric IN (
  'current_ratio', 'quick_ratio', 'net_margin', 'gross_margin', 'ebitda_margin', 'debt_to_equity', 'interest_cover', 'ocf_margin',
  'dso', 'dio', 'cash_conversion_cycle'));
-- @@
INSERT INTO health_score_components (code, label, metric, good_threshold, weak_threshold, higher_is_better, weight, is_active, sort_order)
VALUES ('COLLECTION', 'Collection period (DSO, days)', 'dso', 60.0000, 120.0000, 0, 15.00, 1, 7)
ON DUPLICATE KEY UPDATE label = VALUES(label), metric = VALUES(metric);
