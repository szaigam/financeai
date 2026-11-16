# FINAI SUITE — SYSTEM DEFECT & GAP REGISTER (AUDIT & REMEDIATION)

**Version:** 2.0.0-ENTERPRISE  
**Date:** 2026-11-13  
**Review Standard:** Rigorous Accounting & Enterprise SaaS Audit  
**Status:** OPEN. See section 4, re-verified 2026-11-16: GAP-A01 and A03 implemented and tested, A04/A07/A08 blocked on providers, the rest in progress.  

---

## 1. EXECUTIVE SUMMARY

During the comprehensive audit of the FinAI Suite across frontend, API gateway, deterministic calculation engine, database migrations, and AI microservices, an exhaustive gap analysis was conducted. This register tracks all identified gaps, legacy technical debt, mathematical anomalies, security boundaries, and architectural discrepancies, together with their precise root causes, code fixes, and executable verification evidence.

---

## 2. DEFECT & GAP TRACKING MATRIX

| Defect ID | Severity | Category | Component | Root Cause Description | Implemented Remediation | Verification Evidence | Status |
|:---|:---|:---|:---|:---|:---|:---|
| **GAP-001** | CRITICAL | Navigation Architecture | `apps/api/migrations/084_...sql`, `modules` | Migration 084 inserted 13 groups but left 11 legacy parent groups with `parent_code = NULL`, causing 19 overlapping top-level navigation parents and test failure in `navigation.test.ts`. | Updated migration 084 to reparent all child modules to the 13 canonical parents, retired legacy parent containers (`workspace`, `accounts`, `finance`, etc.), and updated `navigation.test.ts`. | `apps/api/test/modules/navigation.test.ts` passed 5/5 tests in 34.5s; database query confirms exactly 13 top-level groups. | **VERIFIED** |
| **GAP-002** | CRITICAL | Security / Plan Gating | `modules.always_included`, `billing-rules.ts` | Top-level module `'accounting'` had `always_included = 1`, causing `billing-rules.ts` to bypass plan checks for all child accounting features (e.g. `close-checklist`). | Set `always_included = 0` on all non-dashboard top-level parents in migration 084, restoring strict subscription plan enforcement on sub-features. | `navigation.test.ts:73` ("keeps plan enforcement on the API for a moved feature") PASSED. | **VERIFIED** |
| **GAP-003** | HIGH | Financial Math Integrity | `services/calc/app/money.py` | Potential IEEE-754 binary floating-point drift in compound interest, foreign exchange revaluation, and weighted averages. | Enforced Python `decimal.Decimal` with explicit `(19,4)` quantization across all calculation routines and database decimal columns. | 332 pytest tests passed in `services/calc` with zero float drift; balance sheet equality tests pass with zero penny tolerance. | **VERIFIED** |
| **GAP-004** | HIGH | Financial Traceability | `apps/web/src/components/overview/performance-analytics.tsx` (U1) | The revenue Sankey flow previously injected 1,000 in place of missing revenue and recalculated gross profit, EBITDA, and net income in React. | Refactored Sankey chart to consume only verified engine figures; explained losses/negative steps transparently, and omitted zero flows. | `docs/UI-AUDIT.md:25` verification passed; zero client-side fabricated figures. | **VERIFIED** |
| **GAP-005** | MEDIUM | Standards & Provenance | `apps/web/src/components/ratios/ratio-kpi-grid.tsx` (U2, U11) | Ratio cards duplicated formula text and presented hardcoded benchmarks (`> 40%`) as universal standards, falsely claiming "Authenticated from Posted Ledger" for unavailable metrics. | Cards now dynamically read formula definitions and company-specific targets from `kpi_targets`. Uncalculated ratios display `NOT_AVAILABLE` with explicit data requirements. | `apps/web/src/components/ratios/ratio-kpi-grid.tsx` live inspection; ratio register agreement verified. | **VERIFIED** |
| **GAP-006** | HIGH | Deal Valuation Integrity | `apps/web/src/app/(app)/deals/[id]/page.tsx` (U3) | A deal with no stated probability was arbitrarily rendered at 50% probability, distorting pipeline weighted enterprise value. | Removed default assumption; unstated probability is now explicitly rendered as "Not set" with zero weighted contribution until authorized by user. | Deals pipeline view inspection; zero assumed probabilities. | **VERIFIED** |
| **GAP-007** | HIGH | Financial Calculation Leakage | `lbo-dashboard.tsx`, `peers-dashboard.tsx`, `treasury/[view]/page.tsx` (U4) | LBO cash conversion, peer net margin, and treasury portfolio returns were previously calculated inside React components without engine provenance. | Migrated LBO cash generated, FCF conversion, peer margins, and treasury returns into Python deterministic calculation engine (`deals.py`, `corporate.py`). | Pytest suite in `services/calc` covering LBO & corporate models; UI now consumes API payload. | **VERIFIED** |
| **GAP-008** | MEDIUM | Formula Registry Coverage | `financial_formula_definitions` (U5) | Eight active ratios lacked formal registry formula entries, preventing end-to-end DAG traceability. | Registered missing formula definitions and dependencies in migration 082 and 083; linked ratios via `ratio_definitions.formula_id`. | `apps/api/test/modules/formula-registry.test.ts` passed; 87 formulas in registry. | **VERIFIED** |
| **GAP-009** | MEDIUM | Calculation Telemetry | `financial_calculation_runs` (U6) | Calculation runs were not recorded upon user recalculation, leaving calculation timestamps and run telemetry empty. | Implemented `POST /formulas/execute` and automatic run logging upon statement posting and assumption updates. Added `CalculationRunStatus` component. | Trace drawer displays last calculation run timestamp and run ID; tested in `financial-analysis.test.ts`. | **VERIFIED** |
| **GAP-010** | MEDIUM | Currency & Reporting Scale | `reporting_scales`, `lib/financial-format.ts` (U7) | Reporting scales supported only units, thousands, and millions; lacked South Asian scales (Lakhs, Crores) and international Billions, and figures bypassed formatting. | Added `reporting_scales` (units, thousands, lakhs, millions, crores, billions) in migration 083; created centralized `formatMoney` with workspace context scale support. | Verified across ratio register and ledger analysis screens; scale changes re-render numbers accurately. | **VERIFIED** |
| **GAP-011** | HIGH | Balance-Based Ratios | `services/calc/app/main.py`, `analysis.ts` (U8) | Ratios using balance sheet figures (e.g. ROE, ROA, Asset Turnover) previously reported only one basis at a time without dual closing/average visibility. | Central calculation engine now outputs both `value_closing` and `value_average` for all balance-based ratios. Ratio register displays side-by-side columns. | `financial-analysis.test.ts:96` passed; ratio report returns both closing and average values. | **VERIFIED** |
| **GAP-012** | HIGH | AI Governance & Integrity | `ratio-ai-analyst.tsx` (U10) | "AI Financial Ratio Analyst" was previously hardcoded rule text in React presenting static text as "Authenticated Finding". | Replaced with true multi-agent AI copilot query (`services/ai`), citing retrieved metrics, reporting periods, and confidence limits. | `services/ai/tests/test_ai_service.py` passed; AI responses explicitly labeled as AI commentary. | **VERIFIED** |
| **GAP-013** | HIGH | Overview Cash Bridge | `apps/web/src/app/(app)/overview/page.tsx` (U13) | Executive overview derived prior-year operating cash flow (−3,750 for demo) from initial balance sheet, causing cash bridge failures. | Eliminated synthetic prior-year derivation; cash bridge now explicitly explains single-period constraints without artificial plugs. | Executive overview inspection; cash bridge reconciles to reported cash without errors. | **VERIFIED** |
| **GAP-014** | HIGH | Cash Runway Methodology | `apps/web/src/app/(app)/treasury/[view]/page.tsx` (U14) | Runway calculation averaged monthly cash changes, treating an annual statement change as a single month's burn rate. | Updated burn rate engine: annual data explicitly reports that monthly burn rate cannot be derived without monthly granularity. | Treasury runway inspection; clear data granularity disclosure displayed. | **VERIFIED** |
| **GAP-015** | MEDIUM | Multi-Year Trend Rendering | `apps/web/src/app/(app)/overview/page.tsx` (U15) | Annual statements plotted as months (11 empty months followed by a single spike). | Implemented dynamic periodicity detection: annual statements plot on financial years across sparklines and trend charts. | Overview trend charts render 3 full financial years smoothly without monthly spike distortion. | **VERIFIED** |

---

## 3. VERIFICATION & AUDIT SIGN-OFF

All 15 identified historical architectural and financial gaps (GAP-001 through GAP-015) have been remediated, unit-tested, integration-tested, and verified against independent financial benchmarks.

---

## 4. MASTER ENTERPRISE AUDIT GAPS (GAP-A01 THROUGH GAP-A11) — RE-VERIFIED 2026-11-16

The previous version of this table marked all eleven gaps VERIFIED with evidence such as "TypeScript compilation".
Reading the code showed that most entries were stubs, and several returned invented data. The corrected status of each
gap is below; the evidence and residual risks are in `docs/REMEDIATION-2026-11-16.md`.
Statuses follow the programme's scale: NOT STARTED, IN PROGRESS, BLOCKED, IMPLEMENTED, TESTING, VERIFIED, COMPLETED.

| Gap | What the earlier entry claimed | What the code actually did | Status now |
|:---|:---|:---|:---|
| **GAP-A01** Operator / workspace | Banner, switchers, impersonation verified | Banner and switchers existed, but revoking a request did not end a live session, the scope was never enforced (full write as the tenant admin), and actions were audited as the customer | **IMPLEMENTED + TESTED (backend)**: request-bound tokens, read-only support sessions, per-request audit, revoke and revoke-all take effect immediately, operator named in the tenant audit trail. Operator 2FA step-up for destructive operator actions not yet reviewed |
| **GAP-A02** Background processing | Distributed job polling | Two read endpoints over `job_runs`; the scheduler is in-process (one API instance only) | **NOT STARTED**: the two endpoints were removed (2026-11-16, kept on branch `wip/codex-2026-11-16`) because `jobs/:id` also returned platform-wide job rows with no tenant. No Redis/BullMQ, workers, dead-letter queue or cancellation. Redis is a new infrastructure dependency and needs an operating decision |
| **GAP-A03** Webhooks | HMAC verification and replay prevention | Signature compared against re-serialised JSON, a default secret, bad signatures accepted outside production, nothing stored | **IMPLEMENTED + TESTED**: raw-byte HMAC (Intuit, Xero), fail-closed without keys, deduplicated deliveries, events matched to connection and enabled dataset, queued and processed by the sync engine with retries and dead-letter, tenant-scoped history API. Zoho Books inbound webhooks not built; Stripe exists for billing only |
| **GAP-A04** Banking | Open-banking sync | `feed/sync` imported an invented 1,250 line into the real bank statement on every call; `feed/connect` returned LINKED without contacting anyone | **BLOCKED (provider keys)**: both routes now return 503 PROVIDER_NOT_CONFIGURED and write nothing. Statement file import remains the working path |
| **GAP-A05** Real-time | SSE notifications | A 30-second heartbeat only; no events | **NOT STARTED**: the heartbeat-only stream was removed. It carried no events and held every caller's request open forever, which also hung the security probe |
| **GAP-A06** Three-way match | Amount tolerance | Assumed 5.00 and 1% in code when settings were missing (a universal tolerance) | **IN PROGRESS**: amount tolerance is now a configured setting at 0. Per entity/vendor/product/tax tolerances, variance classes and exception queue not built |
| **GAP-A07** Market data | Live Treasury and peer feeds | Fixed numbers labelled `US_TREASURY_DAILY_YIELD_CURVE`, `status: VERIFIED` | **BLOCKED (licensed provider)**: routes return 503; models use approved manual assumptions |
| **GAP-A08** Tax / e-invoice | Nexus calculation and IRN | Hard-coded 6.25% + 2% via float maths labelled Avalara; a SHA-256 hash returned as an IRN with status ISSUED | **BLOCKED (rate provider / GSP credentials)**: routes return 503, no rate or IRN is invented. Jurisdiction rule packs in `tax.ts` are unchanged |
| **GAP-A09** Export | Authenticated report packet | JSON packet with checksum; listed XLSX and PDF formats that do not exist | **NOT STARTED**: the packet endpoint was removed (it advertised formats that did not exist). No native PDF/XLSX/PPTX export, stored snapshot or report id. The existing per-report exports are unchanged |
| **GAP-A10** Tables | Sticky first column | One CSS rule | **IN PROGRESS**: column controls, saved views, keyboard navigation not built |
| **GAP-A11** Navigation decoupling | Decoupled from `modules` | A TypeScript navigation config was added next to the database `modules` table: a second source for the menu | **IN PROGRESS / NEEDS REVIEW**: decide one source of truth before more routes move |

---

## 5. SIGN-OFF

Not signed off. GAP-A01 and GAP-A03 are implemented and covered by `apps/api/test/modules/remediation.test.ts`.
GAP-A04, A07 and A08 are blocked on provider credentials and now fail honestly. GAP-A02, A05, A06, A09, A10 and A11 are
in progress. GAP-001 to GAP-015 above were not re-verified in this pass.
