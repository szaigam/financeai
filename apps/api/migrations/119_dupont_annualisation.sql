-- 119_dupont_annualisation.sql
-- Migration 110 put return on equity and asset turnover on a yearly footing for ranges shorter than a year. The DuPont
-- decomposition multiplies its own steps and kept the range's revenue over total assets as it stood, so for January to
-- March it gave ROE 13.79% beside the ratio report's 55.17% on the same page (found by the restored API suite,
-- treasury.test.ts "DuPont multiplies out to return on equity"). The asset-turnover step - a flow over a balance - now
-- annualises its flow the same way, so DuPont multiplies out to the reported ROE again. Margins and the equity
-- multiplier are flow/flow and balance/balance and are unchanged.
ALTER TABLE dupont_steps
  ADD COLUMN annualise VARCHAR(12) NULL COMMENT 'NUMERATOR or DENOMINATOR: the flow side, annualised by 12 / months in the range';
-- @@
UPDATE dupont_steps SET annualise = 'NUMERATOR' WHERE numerator_key = 'revenue' AND denominator_key = 'total_assets';
