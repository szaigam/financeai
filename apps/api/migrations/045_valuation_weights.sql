-- The weight each valuation carries in its deal's blended value. Null on every model of a deal means equal weights;
-- once any is set, the deal's weights must add to 100.
ALTER TABLE finance_models ADD COLUMN blend_weight DECIMAL(7,4) NULL AFTER name;
