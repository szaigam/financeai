# FinAI Suite — Final Implementation Report

Date: 2026-12-01. Scope: the "Final Implementation & Production Readiness Mandate". This report states what was done and
verified, and what was not. It does not claim the platform is complete: several workstreams need credentials,
licences, owner decisions or further engineering, listed in FINAI_REMAINING_DEPENDENCIES.md.

## Summary by workstream

| § | Workstream | Status | Report |
|---|---|---|---|
| 1 | Preserve the verified baseline | Done: every baseline check passes after all changes | FINAI_FINAL_REGRESSION_REPORT.md |
| 2 | Financial assumptions engine | Largely existed (versioned, audited, source-tracked, incremental recalculation on change); added the formula dependency view per assumption. Review/expiry dates and approval of assumptions not built | this report |
| 3 | All 98 formulas | 97 of 98 calculate and match hand calculations when given inputs; 2 engine defects fixed; the 98th needs actual loan repayments | FINAI_FORMULA_COMPLETION_REPORT.md |
| 4 | Roles and permissions | CA and Management Viewer added; maker-checker and API enforcement verified; approval limits and delegation not built | FINAI_ROLE_PERMISSION_REPORT.md |
| 5 | Financial workflows | Existing journal, receivables, payables, budgeting, forecasting and treasury workflows verified at the API by the restored suites (642 tests); not changed | FINAI_FINAL_REGRESSION_REPORT.md |
| 6 | 13-week cash forecast | Existing weekly forecast (open items, debt, scheduled items, ledger run-rate) unchanged; monthly view, actual-vs-forecast, versions and confidence not built | FINAI_REMAINING_DEPENDENCIES.md |
| 7 | Integration framework | Existed and centralised; status verified; no live connection (no credentials) | FINAI_INTEGRATION_STATUS.md |
| 8 | AI assistant | Existed with provider abstraction, permissions and logging; answer structure added; needs an API key | FINAI_AI_IMPLEMENTATION_REPORT.md |
| 9 | Reporting engine | Schedule runner and shared mailer built (schedules never ran before); daily and weekly added; builder sources still three | FINAI_REPORT_BUILDER_REPORT.md |
| 10 | Super Admin AI model list | Obsolete parallel registry removed by migration with its endpoints and tabs | FINAI_AI_IMPLEMENTATION_REPORT.md |
| 11 | CI/CD | Deleted suites restored from git and made to run; pipeline gates added; no remote, so not run on a CI server | FINAI_CI_CD_REPORT.md |
| 12 | Performance | Measured at 10k and 100k lines; overview −57%, trial balance −47%; 1M not run | FINAI_PERFORMANCE_REPORT.md |
| 13 | Transaction activation | Entry and import screens exist; nothing manufactured from statements; blocked by the owner's account having no finance roles | FINAI_REMAINING_DEPENDENCIES.md |
| 14 | Final regression | All checks pass (see table in the regression report) | FINAI_FINAL_REGRESSION_REPORT.md |

## Database changes (this phase)

| Migration | Change |
|---|---|
| 115_forecast_formula_dependencies | Five-year forecast declares every value it reads (new formula version) |
| 116_ca_and_management_viewer_roles | Two roles and their permissions |
| 117_drop_unused_ai_model_registry | Drops `ai_models`, `ai_routing_policies` (read by no inference) |
| 118_report_schedule_runner | Schedule run status columns; frequency intervals; daily and weekly; `RUN_REPORT_SCHEDULES` job |
| 119_dupont_annualisation | `dupont_steps.annualise`; asset-turnover step annualised |
| 120_journal_line_covering_index | `idx_line_journal_cover` on journal lines |

## API and engine changes (this phase)

- `apps/api/src/modules/platform/mailer.ts` (new): one email sender with attachments and delivery logging.
- `apps/api/src/modules/platform/reports.ts`: `runDueSchedules`, registered with the scheduler; schedule list shows last run.
- `apps/api/src/modules/platform/governance.ts`: test email uses the mailer; placeholder pattern fixed.
- `apps/api/src/modules/platform/ai-admin.ts`: model-registry and routing endpoints removed.
- `apps/api/src/modules/intelligence/copilot.ts`: answer structure (facts, calculated, forecast, interpretation,
  recommendations, missing).
- `apps/api/src/ledger/balances.ts`: `flowMonths` (months a range's movements cover), `addLedgerRows` (exact roll-forward).
- `apps/api/src/modules/formulas/formulas.service.ts`, `modules/treasury/analysis.ts`, `reports/reports.ts`: pass the
  months the movements cover; overview rolls closing balances forward.
- `apps/api/src/modules/statements/classify.ts`, `automap.ts`, `statements.ts`: classifier limited to the statement's
  kinds; multi-year trial-balance sheets joined; empty one-sheet files refused; no duplicate report entries.
- `services/calc/app/plugins/formula_registry.py`: growth-rate result names; unknown names refused.
- `services/calc/app/plugins/treasury.py`, `overview.py`: flow months; DuPont annualisation.
- `services/calc/app/statements.py`: cash-flow residual only with an accumulated-depreciation account; observations skip
  missing figures.

## Screens changed (this phase)

- Administration → Entity Management → Assumptions: each field shows the formulas it feeds.
- Reporting → Schedules: last run and outcome; accurate description; daily and weekly.
- Super Admin → AI: "Model Registry & Pricing" and "Routing & Fallbacks" tabs removed.

## Tests added or restored (this phase)

- Restored from git: `apps/api/test/**` (end-to-end + 50 module suites), `services/calc/tests/**`, `services/ai/tests/**`.
- New: `services/calc/tests/test_formula_completion.py` (7) with `fixtures/formula_registry_current.json`;
  `apps/api/test/modules/report-schedules.test.ts` (5); 3 engine tests; `apps/api/test/perf/ledger-scale.ts`.
- Expected values changed, each documented in the test and in FINAI_CI_CD_REPORT.md: ROE annualised (treasury),
  payables turnover on average balance (financial-analysis), foreign-currency trial balance refused at posting
  (trial-balance), `.xls` now read (statements).

## Nothing committed

All work is in the working tree; nothing was committed or pushed.
