-- 118_report_schedule_runner.sql
-- Report schedules were saved (report, company, frequency, recipients, next date) but nothing ever ran them: no job read
-- report_schedules, so a schedule looked active and sent nothing. The scheduler now has a RUN_REPORT_SCHEDULES job
-- (modules/platform/reports.ts) that sends each due report as an Excel file through the configured email provider.
--   - Each schedule records its last run, outcome (SENT, FAILED, NOT_CONFIGURED) and the provider's answer, so a failed
--     or unconfigured delivery is visible on the screen instead of silent.
--   - Frequencies carry their interval (months and days), and daily and weekly schedules are added.
ALTER TABLE report_schedules
  ADD COLUMN last_run_at DATETIME(3) NULL,
  ADD COLUMN last_status VARCHAR(16) NULL,
  ADD COLUMN last_detail VARCHAR(500) NULL;
-- @@
ALTER TABLE report_schedule_frequencies
  ADD COLUMN months INT NOT NULL DEFAULT 0,
  ADD COLUMN days INT NOT NULL DEFAULT 0;
-- @@
UPDATE report_schedule_frequencies SET months = CASE code WHEN 'MONTHLY' THEN 1 WHEN 'QUARTERLY' THEN 3 WHEN 'ANNUAL' THEN 12 ELSE months END;
-- @@
INSERT INTO report_schedule_frequencies (code, label, sort_order, months, days) VALUES
  ('DAILY', 'Daily', -1, 0, 1), ('WEEKLY', 'Weekly', 0, 0, 7)
ON DUPLICATE KEY UPDATE months = VALUES(months), days = VALUES(days);
-- @@
INSERT INTO scheduled_jobs (code, label, interval_minutes, is_active) VALUES
  ('RUN_REPORT_SCHEDULES', 'Send report schedules that are due, by email', 60, 1)
ON DUPLICATE KEY UPDATE label = VALUES(label);
