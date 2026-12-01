# FinAI Suite — Final Regression Report

Date: 2026-12-01. All results below are from runs after the last code change of this phase, except where stated.

## Results

| Check | Command | Result |
|---|---|---|
| Gap audit | `npm run audit` | 670 routes, 458 screen calls, 90 pages, 142 menu entries, 59 permissions, 98 formulas, 81 KPI cards — **0 blocking gaps** |
| Financial integrity, 60 months | `npm run verify:finance` | **2,100 passed, 0 failed** |
| Security | `npm run verify:security` | **341 passed, 0 failed** (345 before: six Super Admin AI-registry routes were removed) |
| Pages | `npm run verify:pages` | **142 of 142 pass** (no API error, script error, error state, NaN or Infinity) |
| Typecheck, API and web | `npm run typecheck` | **pass** |
| Calculation engine | `npm run test:calc` | **379 passed** |
| AI service | `npm run test:ai` | **8 passed** |
| API, end-to-end + 51 module suites | `npm run test:api` | **642 passed, 0 failed, 0 cancelled** |
| API suites rerun after the last change (overview roll-forward, index) | e2e, overview, financial-analysis, workbook-parity, finance-pages | **127 passed, 0 failed** |
| Overview unchanged by the performance work | monthly trend for "syed", before vs after | **420 fields, 0 differences** |
| Large-ledger benchmark | `npm run perf:ledger -w apps/api -- 10000 100000` | all requests 200; timings in FINAI_PERFORMANCE_REPORT.md |

Note: the full `test:api` run (642) was made before the last two changes (covering index, overview roll-forward). The
suites those changes touch were rerun afterwards (127 tests, including the end-to-end suite), together with
`verify:finance`, `verify:security`, `verify:pages`, `test:calc` and `test:ai`. A further full `test:api` run was not
repeated after them.

## History of this phase

1. Restored suites, first full API run: 637 tests — 616 passed, 13 failed, 8 cancelled.
2. Each failure was traced to one of 7 code defects (rows 4–10 below, fixed; several failures shared a cause, and the
   cancelled tests followed from failed set-up) or to one of 4 expectations of behaviour changed on purpose (updated
   with the working shown in the test). Details: FINAI_CI_CD_REPORT.md.
3. Rerun of the six affected suites: 77 of 77.
4. Full API rerun: 642 of 642.

## Defects found by testing in this phase

| # | Defect | Where | Found by |
|---|---|---|---|
| 1 | Sustainable and internal growth returned the AFN amount | calc `formula_registry.py` | formula completion test |
| 2 | Five-year forecast could run before profit before tax existed | migration 115 | order-independence test |
| 3 | Cash-flow residual fired for companies without accumulated depreciation (mine) | calc `statements.py` | restored engine tests |
| 4 | Monthly dashboard crashed on a month without DSO (mine) | calc `statements.py` | restored API tests |
| 5 | Classifier read a balance-sheet "net of depreciation" line as an expense | `statements/classify.ts` | restored API tests |
| 6 | Multi-year trial-balance workbooks posted one year | `statements/statements.ts` | restored API tests |
| 7 | One-sheet file without figures accepted silently | `statements/statements.ts` | restored API tests |
| 8 | Statement listed twice in the upload report | `statements/statements.ts` | restored API tests |
| 9 | Annual uploads annualised twice (mine) | `ledger/balances.ts` `flowMonths` | restored API tests |
| 10 | DuPont did not multiply out to annualised ROE (mine) | migration 119, calc `treasury.py` | restored API tests |
| 11 | Report schedules never ran | `platform/reports.ts` | inspection |
| 12 | Test email placeholders never filled (`/{{(w+)}}/`) | `platform/governance.ts` | inspection |

## Not covered

- Browser workflow tests through the screens (create, approve, post, reverse, import, export); these workflows are
  covered at the API by the restored suites.
- Live third-party sandboxes (no credentials), email delivery that is accepted by a provider, the AI assistant
  answering (no key).
- 1,000,000-line benchmark; concurrency and multi-company load.
