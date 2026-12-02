# FinAI Suite — Engineering Completion Report

Date: 2026-12-02. Branch `finai-production-readiness`. Baseline carried in: 642 API, 379 engine, 8 AI, 2,100 finance,
341 security, 142/142 pages, 97/98 formulas.

**Bottom line: not production-ready yet.** The engineering in this phase is committed and tested, but browser
click-through tests were not built, report times at one million lines are far from interactive, and production needs
outside accounts and decisions (section 11). Nothing below is claimed without a test or a measurement behind it.

## 1. Approval engine

Built on the existing workflow engine (`modules/workflows/workflows.ts`), which already had role steps with minimum
amounts (multi-level, sequential, amount-based routing) and maker-checker enforced in the API and by a database
constraint.

Added (migration 121, commit 6485842): temporary **delegation** (dated, optionally per subject type, revocable; the
delegate must hold approval rights; approving "on behalf of" is recorded in the immutable action history), **escalation**
of overdue steps by a scheduled job (once per step), and **withdrawal** of a submitted journal by its preparer.
Segregation of duties: a preparer can never approve their own item, directly or through a delegation. Tests:
`approval-delegation.test.ts` (8).

Cash forecasts have their own maker-checker approval (section 2); report schedules run as their author.

**Not done:** parallel (any-of / all-of) steps, automatic expiry of pending approvals, department-level policies, and
routing bills, credit notes, payments, purchase orders, budgets, expenses and risks through the same engine (budgets
and purchase orders keep their own approval flows; the others are posted by maker-checker only).

## 2. Forecasting

(Migration 123, commit 4602b6b.) One engine run produces the weekly 13-week forecast and a monthly view from the same
items. Forecasts can be **saved as named versions** (inputs and result frozen by database triggers, never deleted),
optionally under a liquidity scenario; **approved** by a second person (`treasury.approve`, CFO and Controller), with
withdrawal and reasoned rejection; approving supersedes the previous approved version. **Actual against forecast** per
ended week from posted cash journals, attributed to customer receipts, supplier payments, debt service, drawdowns or
other, with a largest-first explanation; **accuracy** (100 − weighted absolute % error) and bias; **comparison** of
two versions week by week by heading; and each version states how much of it rests on posted documents and loan
schedules, on figures typed in, or on the ledger run-rate. Tests: 4 engine, 6 API, hand-worked figures.

**Not done:** statistical confidence intervals for the cash forecast (the planning module's forecasts have them).

## 3. Report builder

(Migration 124, commit 3b8700b.) Sixteen sources, each read from the service that owns the figures: trial balance,
P&L, balance sheet, cash flow, general ledger, receivables and payables ageing, fixed assets, inventory, bank balances,
debt facilities, 13-week cash forecast, ratios, budget against actual, risk register, valuations. Definitions add
calculated fields (exact decimal arithmetic; blank rather than zero on a missing operand or division by zero),
structured filters, grouping with exact sums, sorting, previous-period / prior-year comparatives with change columns,
companies added in line by line (same currency and calendar only — otherwise refused, pointing to Consolidation), and
drill-down links. Templates, cloning, Excel/PDF/CSV/PowerPoint export and email scheduling already existed and work with
all of it. Tests: `report-engine.test.ts` (7).

## 4. Browser workflow tests

**Not built.** Workflows are covered at the API level (the full API suite drives each workflow with separate maker,
checker, auditor, CFO and outsider accounts on disposable databases) and every page is loaded and checked by
`verify:pages`, but no test clicks through the screens. This remains the main testing gap.

## 5. Lint and code quality

(Commit d042069.) Biome for TypeScript/JavaScript (unused imports and variables, unreachable code and likely bugs are
errors; accessibility and hook-dependency findings are warnings: 803 remain), Ruff for both Python services, and a
secret scanner (`scripts/check-secrets.mjs`) over every tracked file. All run in CI. Every error-level finding was
fixed, not suppressed; several were real bugs: the email test screen reported "sent" when the provider failed, an
unreachable database write, AI-service failures swallowed silently, and a loop-variable capture in valuation.

## 6. Performance at one million lines

See `FINAI_PERFORMANCE_REPORT.md`. The 1M run exposed a query that never finished (16 h); fixed. General ledger page
106 s → 8 s. Every report now completes, at 27–70 s — not acceptable for interactive use. Pre-aggregated period
balances are the needed next step.

## 7. Formula registry

97 of 98 formulas computed before; the remaining one, DSCR on actual debt reduction, now reads principal repaid less
principal drawn from posted debt transactions per facility (principal and interest separate), falling back to the fall
in total debt between balance sheets, and waits (no assumed repayment) when neither exists. Facilities can carry the
lender's own variable schedule (uneven instalments, holidays, balloons), validated to repay exactly the facility.
(Migration 122, commit c3407af; `loan-repayment.test.ts`, 5 tests.)

## 8. Full regression (after the final change)

| Check | Result |
|---|---|
| API suite, all modules (commit 93708a7) | 668 passed, 0 failed (642 baseline + 26 new) |
| Engine (calc) | 383 passed (379 + 4 new) |
| AI service | 8 passed |
| Finance verification (company "syed") | 2,100 passed, 0 failed |
| Security probes | 346 passed, 0 failed (341 + new routes) |
| Pages | 142 checked, 0 with problems |
| Typecheck (API, web) | clean |
| Lint (Biome, Ruff, secret scan) | 0 errors |
| Gap audit | 0 blocking |
| Migrations 121–124 | applied to `financeai_v2` |
| Backup and restore | verified: 405 tables, 48,951 rows, 107 triggers match |
| Benchmarks | 1M: section 6 |

## 9. Commits on this branch

| Commit | Change |
|---|---|
| 87af6e5 | Baseline: test suites restored, verify scripts, formula and reporting fixes |
| 6485842 | Approval delegation, escalation and withdrawal |
| d042069 | Lint and secret scanning in CI; every lint error fixed |
| c3407af | Lender schedules; DSCR from the debt sub-ledger |
| 4602b6b | Cash forecast versions, approval, monthly view, actual vs forecast, comparison |
| 3b8700b | Report builder engine; 1M-line performance fixes; backup tool; runbook |

No remote is configured, so nothing has been pushed and CI has not yet run on a server.

## 10. Production readiness

Engineering side, done: configuration from environment only (production refuses to start without the encryption key
or with the development login code), sealed provider secrets with key rotation, health and readiness endpoints,
container health checks and start order, migrations applied on start, an environment-driven backup with verified
restore, job/email/connector/calculation monitoring points, rollback procedure, and an operations runbook
(`FINAI_OPERATIONS_RUNBOOK.md`).

Not ready: no browser workflow tests (section 4); 1M-line report times (section 6); no staging environment exists; CI
has never run (no remote); no error tracker, uptime monitor or log shipping is connected; backups are not scheduled or
stored off the host; the scheduler must run on a single API instance (no distributed lock).

## 11. External dependencies

Unchanged from `FINAI_REMAINING_DEPENDENCIES.md` items 1–16 (owner's finance roles, market inputs, an AI key, an
email provider, ERP/OAuth apps, market-data, bank-feed and GST provider contracts, identity provider), plus: a git
remote for CI, a staging and a production host with their own database and secrets, an error-tracking account, an
uptime monitor, off-host backup storage, and sign-off of the performance targets.
