# FinAI Suite: complete testing report

Date: 2026-11-18. Build: the working tree on `main` after commit 280c633 with the Prompt 5 and transformation changes (sections 5 and 7).
All API tests ran against throwaway databases created and dropped by the test harness (`<db>_t_<name>`); the browser
checks ran against `financeai_rehearse_088`, a restored copy of the live database. No test touched the live database.

## 1. Results

| Suite | Command | Result |
|---|---|---|
| Calculation engine (Python) | `npm run test:calc` | **364 passed, 0 failed** |
| AI microservice (Python) | `npm run test:ai` | **8 passed, 0 failed** |
| API: unit, integration, end-to-end and security (Node) | `node --test --test-concurrency=1 dist/test/e2e.test.js "dist/test/modules/*.test.js"` | **633 passed, 0 failed** (clean run of all 49 suites, 2 h 29 min). Suites changed afterwards were re-run on their own: foundation and e2e 121 + 107, formula registry 5, corporate and foundation 30, navigation, projects, masters and platform 139, statements 27 — all passing |
| Web typecheck | `tsc --noEmit` in `apps/web` | Passes for `src` (the generated `.next/types` of an earlier dev build are stale and not part of the source) |
| Browser sweep of every menu page | Playwright over the 113 routes in `modules` | 113 routes before the menu change: every page opened; 3 flagged in the first pass were development-mode compile timeouts or a proxy connection reset and passed on recheck (FINAI_PAGE_IMPLEMENTATION_MATRIX.md). Sweep of the 130 entries of the new menu: see section 8 |
| Export files read back by an independent reader | `pypdf` (strict) on a generated PDF | Pages parse; text, escaped brackets, quotes, backslashes and a code-point substitute for ₹ all read back |

## 2. What the suites cover

| Layer | Tests | Examples |
|---|---|---|
| Formula registry and calculation status | `test_calculation_engine.py`, `test_formula_registry.py`, `formula-registry.test.ts`, `workbook-parity.test.ts` | Reference workbook reproduced through upload, mapping, posting and the registry; no zero in place of a missing value or zero denominator |
| Ledger integrity | `foundation.test.ts`, `trial-balance.test.ts`, `adjustments.test.ts`, `fiscal-year-fix.test.ts` | Balanced journals only; maker-checker; posted records immutable; reversals |
| Data foundation | `data-foundation.test.ts`, `statements.test.ts`, `masters.test.ts` | Mapping review, no assumed currency, CSV formats, duplicates, suspense, reconciliation |
| Advanced modules | `planning`, `treasury`, `corporate`, `lbo`, `consolidation`, `scores`, `assurance`, `anomalies`, `projects`, `purchasing`, `tax-forms` (engine and API) | See FINAI_FINANCIAL_VALIDATION_REPORT.md section 5 |
| Integrations | `connectors.test.ts` | Zoho, Tally and SAP against stub servers: credentials encrypted, paging, retries, change detection, reconciliation status. No live tenant |
| API contract | `api-v1.test.ts` | Versioned envelope, request ids, error shape, metric contract |
| Security | `security-probe.test.ts`, `tenant-roles`, `company-roles`, `operator-roles`, `entitlements`, `plan-limits` | Every route refused without a session and across organisations |
| AI | `intelligence.test.ts`, `ai-gateway.test.ts`, `services/ai/tests` | Read-only tools; unmatched figures flagged; ledger entries tool; missing data disclosed |
| Exports | `platform.test.ts` (report builder) | CSV and XLSX formula neutralising; "About this report" sheet; PDF cross-reference table points at every object; PowerPoint package: every relationship resolves, every part has a content type, commentary as a note |
| Billing and platform | `subscription-*`, `billing-documents`, `usage`, `erasure-requests`, `workspace`, `navigation` | |

## 3. End-to-end workflows covered

| Workflow | Test |
|---|---|
| Upload a workbook → map lines → confirm suggestions → post → registry figures → ratios | `workbook-parity.test.ts`, `data-foundation.test.ts` |
| Journal → submit → approve by a second person → post → trial balance → statements | `foundation.test.ts`, `e2e.test.ts` |
| Post → report definition → run → export in CSV, XLSX and PDF with the data status | `platform.test.ts` ("runs a saved definition", "exports with formulas neutralised") |
| Pack with commentary → export (XLSX, PDF, PowerPoint) → finalise → no further change | `platform.test.ts` ("builds a pack") |
| Connector credentials → test connection → import pages → journal sent for approval (never posted directly) → retries and schedules → disconnect | `connectors.test.ts` |
| Source conflict found → resolved by a reversing journal (needs journal.reverse) | `api-v1.test.ts` |
| Ask the assistant → tool call with the user's permissions → answer with sources and unmatched figures | `intelligence.test.ts` |

## 4. Edge cases covered

Zero and negative denominators, negative equity, losses (no effective tax rate), change of sign between periods, zero base,
missing opening balances, untagged equity accounts, a period with nothing posted, decimal commas and semicolon files,
non-Latin characters in exports, spreadsheet formula text in cells, unbalanced uploads, duplicate journals, suspense
balances, missing exchange rates, IRR with no solution or several sign changes, DCF growth at or above WACC, LBO debt above
uses, floats sent to the engine (rejected).

## 5. Changes made in Prompt 5 and their tests

| Change | Test |
|---|---|
| "About this report" sheet/page/slide on every export | `platform.test.ts` |
| PDF export (`platform/pdf.ts`) | `platform.test.ts`; `pypdf` read-back |
| PowerPoint export (`platform/pptx.ts`) | `platform.test.ts` (package structure); not opened in PowerPoint (no reader on the build machine) |
| AI ledger-entries tool fixed (`j.number`, tenant scope); prompt cites only returned account codes, decimals from the currency, discloses missing data | `intelligence.test.ts` |

## 6. Failures and how they were handled

| Failure | Cause | Handling |
|---|---|---|
| `plan-limits`: PLAN_LIMIT code undefined (Prompt 4 run) | Test still read the pre-envelope body | Test updated to the v1 envelope; suite re-run |
| `projects`: "shows both modules in the sidebar" (Prompt 5 run, 626/627) | Migration 093 was added while that run was in progress, so later suites were built with the new menu | Test updated to the new addresses; clean full run 633/633 |
| `e2e`: "is safe to migrate twice" | Migration 096 added during that run | Re-run alone: 107/107 |
| `formula-registry`: assumption version 3, expected 2 | The new diluted EPS step saved an extra assumption version before the existing check | Step moved after the history checks; 5/5 |
| `statements`: test helper mapped by line name | New lines carry account codes | Test maps by code; 27/27 |

No expected result was changed to make a calculation pass.

## 7. Changes of the transformation pass and their tests

| Change | Test |
|---|---|
| Fresh install: collation aligned before migrating | Fresh build from an empty database (twice); acceptance 11/11 (FINAI_DATABASE_RESET_AND_REBUILD_REPORT.md) |
| Readiness reports a database behind the code | `foundation.test.ts` |
| Sign-in lockout shared in the database on every route | `foundation.test.ts` |
| Closing trial balance with a coded income statement; uncoded set aside; long-format duplicates refused | `statements.test.ts` (3 new) |
| 13-domain menu, sections, single AI assistant, plan entitlements kept | `navigation.test.ts` (3 new, 3 changed) |
| Model results stamped with their status | `corporate.test.ts` |
| Expense shares from the engine | `test_overview.py` (new) |
| Diluted EPS | `formula-registry.test.ts` |
| Responsive layouts | Phone 390px and tablet 820px: no horizontal overflow (dashboard, balance sheet, liquidity analysis) |

## 8. Browser sweep of the new menu

Run on the restored live copy after migration 093; results in FINAI_FRONTEND_REDESIGN_REPORT.md.
