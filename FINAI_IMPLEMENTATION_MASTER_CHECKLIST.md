# FinAI Suite: implementation checklist

This is the single tracking document. The owner asked on 2026-11-16 for every other report to be removed; earlier reports are
in git history and on branch `wip/codex-2026-11-16`. Statuses follow the brief. VERIFIED means the evidence column shows a
passing check.

## Done

| Item | Status | Evidence |
|---|---|---|
| Support sessions: request-bound, read-only, revocable, audited (GAP-A01) | VERIFIED | `remediation.test.ts`; full suite |
| Signed ERP webhooks with replay protection, queue and history (GAP-A03) | VERIFIED | `remediation.test.ts`; migration 085 on live |
| Fabricated provider data removed (bank feed, market rates, sales tax, IRN, test email, mock mailer) | VERIFIED | `remediation.test.ts`, which also covers the email path with SendGrid stubbed |
| Fake group pages, catch-alls, canned AI commentary, hard-coded TypeScript menu removed | VERIFIED | Browser walk 109/109 (commit 20b3e6a) |
| Sidebar from the 13 database groups: search, favourites, recent, one active item, plan locks | VERIFIED | `navigation.test.ts`; `scripts/check-navigation-routes.mjs` 0 problems on live |
| Unused database objects dropped (3 tables, 2 columns) after a code, trigger, key and registry scan | VERIFIED | Migration 087 rehearsed on a live copy, then applied; 391 tables |
| Import rules read from `import_kinds` (ledger, journal grouping, required values); payment terms from a setting | VERIFIED | `platform.test.ts` "takes what a kind does from import_kinds" |
| Browser-side financial arithmetic moved to the engine: LBO net debt and repayments, forecast expenses and margin change, working-capital bridge, overdue, sales deductions, tax plus finance cost, total debt, cash movement, currency share, football-field bridge and peer premium | VERIFIED | Engine tests 338/338; API suite |
| Comps sensitivity matrix computed in the engine; steps from `valuation_sensitivity_shifts`; equity not floored at zero | VERIFIED | `test_corporate.py` |
| Corporate "refresh from actuals" moved to the engine; missing inputs skip a model with the reason (no 0% tax, no CAPM fallback); horizon from `dcf_bootstrap_years` | VERIFIED | `test_corporate.py` (hand-checked year-1 FCF 111.75); `workbook-parity.test.ts` |
| EVA reads NOPAT and invested capital as entered; debt-financing grid from `ebit_eps_grid_steps`; no `return_on_new_capital` default | VERIFIED | `test_corporate.py` |
| Audit materiality benchmarks from the company or settings (`audit_*_pct`); no 25% tax, no 10% depreciation rate | VERIFIED | `test_workbook_parity.py` R07 figures unchanged |
| FP&A Best and Worst cases from `plan_scenario_shocks` (editable master data); tornado and grid from settings | VERIFIED | `test_workbook_parity.py` F05/F11 figures unchanged, plus a rules test |
| Formula registry: 25% tax, 5% cost of debt, 3% fade and capex, revenue or cost of sales of 1, and 5% materiality fallbacks replaced by INCOMPLETE with the reason | VERIFIED | `formula-registry.test.ts` |
| Close page: no hard-coded account codes and no "reconciled" rows the engine did not compute | IMPLEMENTED | Typecheck; a browser check is pending |
| Menu order made deterministic (it varied between requests) | VERIFIED | `foundation.test.ts` 12/12 |

Test record for this batch: API full suite 605/611, then the 6 failures fixed (tests updated for the 084/086 menu, an engine
call, menu order) and the affected modules rerun 70/70 and 12/12. Engine 338/338. API and web typecheck pass.

## Open

| Item | Status | Note |
|---|---|---|
| Financial arithmetic still done in API TypeScript: anomaly ratios, assurance statement metrics, FP&A base drivers | IN PROGRESS | Float sums of ledger rows; the next engine batch |
| Design system (brief section 4): tokens, typography, components | NOT STARTED | |
| Super Admin redesign, KPIs and charts (section 10) | NOT STARTED | |
| Global filter architecture (section 12) | NOT STARTED | |
| Chart system, advanced tables, calculation explorer (sections 13, 14, 19) | NOT STARTED | Calculation trace drawer exists; not universal |
| Report and export centre: PDF/XLSX/PPTX snapshots (GAP-A09) | NOT STARTED | |
| Background queue (GAP-A02), real-time events (GAP-A05) | NOT STARTED | Redis is an infrastructure decision |
| Bank feeds, market data, tax rates, GST IRP (GAP-A04/A07/A08) | BLOCKED | Need provider credentials |
| Ten ownership domains as data | NOT STARTED | |
| UI option lists still in code (budget horizons, risk scale) | NOT STARTED | Small |
