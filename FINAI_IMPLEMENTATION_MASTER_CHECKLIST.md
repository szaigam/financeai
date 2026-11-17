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
| Close page: no hard-coded account codes and no "reconciled" rows the engine did not compute | VERIFIED | Browser check on a restored live copy (2026-11-17). It found the receivables and payables tie-outs never appeared: the query asked for roles RECEIVABLES/PAYABLES, the roles are AR_CONTROL/AP_CONTROL. Fixed, with an assertion in `treasury.test.ts`; the page now says when no control account is set |
| Anomaly ratios, assurance statement metrics (Schedule III, audit materiality) and FP&A base drivers computed by the engine from ledger measures (`/v1/analysis/measures`, `/v1/planning/fpa/base`); missing inputs are named, never zero | VERIFIED | `test_engine_measures.py` (hand-checked drivers); `test_workbook_parity.py`; API suite |
| Land, share capital, sales and marketing, research and development from account tags (`plan_account_tags`), not account names; anomaly statement lines and thresholds as data | VERIFIED | Migration 088 rehearsed on a live copy, then applied to live 2026-11-17 (backup first); `test_engine_measures.py` |
| Page headers from the menu: every menu page takes its title from `modules` (and its description and icon where it gives none); the shell's breadcrumb is the only one; eight hand-built headers (deals, diligence, valuation, model dashboards, anomalies, FP&A, clients, overview) moved to the shared header; dead "More options" buttons and a hard-coded "In Progress" badge removed | VERIFIED | Browser walk 109/109 with title = menu label, no console errors or failed calls (restored live copy) |
| All 17 model types open in one frame (header, deal and model pickers, analysis tabs, Model & Assumptions); deal pickers where the model's menu item sits beside Deal Management | VERIFIED | Typecheck; browser screenshots of the Investment Banking section |
| Model forms filled from the company: each field names its source in `model_kinds.fields_json` (migration 089, 59 fields in 12 types); the engine fills measures, assumptions and derived rates (effective tax rate, cost of debt, market capitalisation) and names any it cannot; empty DCF/WACC/EVA pages offer "Build from actuals" | VERIFIED | `test_prefill.py`; `corporate.test.ts` 17/17; browser: Merger filled 375,750 net income, 25% tax, 5.0038% cost of debt for ABC Demo; 089 applied to live |
| Design tokens: 344 hex classes and every chart colour (89 literals) now use tokens; one chart theme (`lib/chart-theme.ts`) for both chart wrappers; duplicate token set removed | VERIFIED | Web typecheck; browser check of 8 pages |
| No assumed currency: INR/USD defaults removed from 8 components and the onboarding form; currency symbols from Intl; missing amounts shown as missing, not 0.00; a balance sheet that could not be checked is no longer shown as balanced | VERIFIED | Web typecheck; browser check |
| "Other current assets" computed by the engine, not the browser | VERIFIED | Engine 344/344 |
| UI option lists: budget duration now any 1 to 60 months (the API limit); fiscal-year start offers all 12 months. Risk scale 1 to 5 stays: it is the database CHECK constraint | VERIFIED | Web typecheck |
| Menu order made deterministic (it varied between requests) | VERIFIED | `foundation.test.ts` 12/12 |

Test record: API full suite 611/611 in one pass (2026-11-17). Changes made after that build are covered by reruns of every module
that touches them: treasury 21/21, corporate 17/17, LBO and masters 28/28. Engine 346/346. API and web typecheck pass.

## Open

| Item | Status | Note |
|---|---|---|
| Design system (brief section 4): components and typography scale | IN PROGRESS | Tokens done (see above); component library not yet consolidated |
| Super Admin redesign, KPIs and charts (section 10) | NOT STARTED | |
| Global filter architecture (section 12) | NOT STARTED | |
| Chart system, advanced tables, calculation explorer (sections 13, 14, 19) | NOT STARTED | Calculation trace drawer exists; not universal |
| Report and export centre: PDF/XLSX/PPTX snapshots (GAP-A09) | NOT STARTED | |
| Background queue (GAP-A02), real-time events (GAP-A05) | NOT STARTED | Redis is an infrastructure decision |
| Bank feeds, market data, tax rates, GST IRP (GAP-A04/A07/A08) | BLOCKED | Need provider credentials |
| Ten ownership domains as data | NOT STARTED | |
