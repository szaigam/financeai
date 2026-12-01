# FinAI Suite — Reporting Engine Report

Date: 2026-12-01.

## Original condition

- **Standard reports** are generated live from posted journals: trial balance, income statement, balance sheet, cash
  flow (indirect and direct), statement of changes in equity, general ledger, ratios, financial health scores, working
  capital, receivables and payables sections, treasury position and forecast, budgets and forecasts, valuation models,
  consolidation. Each is a page and an API (`/reports/*`, `/analysis/*`).
- **Report builder** (`/report-builder`, Reporting → Reports): saved definitions choosing a data source, up to 30
  columns and a filter; templates and cloning; run for any company and period; export to CSV, Excel, PDF and
  PowerPoint, each export carrying an "About this report" sheet (company, period, generated time).
- **Management packs**: several sources with commentary, finalised and exported.
- **Schedules were records only.** The screen said so: "No scheduler is running and email is not connected". Nothing
  read `report_schedules`, so no schedule ever ran.
- The builder's data sources are three: trial balance, income statement, balance sheet.

## Work performed

1. **Schedule runner** (`modules/platform/reports.ts`, `runDueSchedules`), registered with the single in-process
   scheduler as `RUN_REPORT_SCHEDULES` (hourly). For each due, active schedule it:
   - runs as the schedule's author with their current permissions, refusing if they can no longer read reports;
   - runs the report for the latest period that has ended, exports it to Excel with its "About" sheet;
   - emails it through the configured provider;
   - records `last_run_at`, `last_status` (SENT, FAILED, NOT_CONFIGURED) and the provider's answer;
   - moves the next run date on only when the provider accepted the email; a failure is retried a day later;
   - writes an audit entry for each run.
2. **Shared mailer** (`modules/platform/mailer.ts`): one sender for the platform (SendGrid, Resend), with attachments,
   one delivery-log row per recipient, SENT only when the provider accepted the message. The Super Admin "send test
   email" now uses it.
3. **Bug fixed** in the test email: the placeholder pattern was `/{{(w+)}}/` (missing backslash), so `{{name}}`
   placeholders were never filled.
4. **Frequencies**: daily and weekly added; each frequency carries its interval (`months`, `days`) instead of the code
   being interpreted in program logic.
5. **Screen**: the schedules table shows the last run and its outcome (Sent / Not sent: email not set up / Failed, with
   the reason); the notice describes what actually happens.

## Database changes

- `118_report_schedule_runner.sql`: `report_schedules.last_run_at`, `last_status`, `last_detail`;
  `report_schedule_frequencies.months`, `days`; DAILY and WEEKLY; the `RUN_REPORT_SCHEDULES` job.

## Tests

`apps/api/test/modules/report-schedules.test.ts` (disposable database): 5 of 5 pass —
daily and weekly offered; a due schedule with no email provider is recorded NOT_CONFIGURED, keeps its date, logs
nothing as sent, and shows on the screen; a failure waits a day; a future schedule does not run; an author who lost
access is refused.

## Outstanding

- **Email delivery needs a provider**: Super Admin → Email, add SendGrid or Resend with an API key. Until then every
  schedule records NOT_CONFIGURED. A SENT delivery has not been exercised in this environment.
- **Builder sources** are limited to trial balance, income statement and balance sheet. Ratios, receivables,
  payables, treasury, budget-versus-actual, forecast-versus-actual and valuation are full reports on their own pages
  with their own exports, but not yet columns in the builder; calculated columns, grouping and period comparison in
  the builder are not built.
- The scheduler is in-process and safe on one API instance; several instances would need a shared lock.
