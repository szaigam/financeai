-- Sample organisations are gone: no seeder exists, so nothing can set the flag and no screen reads it.
ALTER TABLE tenants DROP COLUMN is_demo;
-- @@
-- The indexed trend endpoint is removed; the overview engine gives every monthly trend on screen.
ALTER TABLE analysis_measures DROP COLUMN show_in_trend;
-- @@
DELETE FROM platform_settings WHERE setting_key = 'analysis_trend_months';
