# FinAI Suite: Implementation Master Checklist

Updated 2026-11-16. This replaces an earlier version of this file that marked 88 tasks VERIFIED with no failures. The code
did not support that claim: it contained static pages with invented ledgers, and endpoints that returned made-up
provider data. The earlier version is preserved on branch `wip/codex-2026-11-16`.

Statuses: NOT STARTED, IN PROGRESS, BLOCKED, IMPLEMENTED, TESTING, FAILED, COMPLETE, VERIFIED, NOT APPLICABLE.
VERIFIED means independent evidence is recorded in the linked document. Nothing is marked COMPLETE or VERIFIED on the
strength of code existing.

## Phase 0: Repository control (directive of 2026-11-16)

| Item | Status | Evidence |
|---|---|---|
| Stop concurrent Codex session | COMPLETE | Agent processes stopped at 14:11. The desktop app re-spawned an idle server (no task); no repository writes since 13:32 |
| Checkpoint of all uncommitted work | VERIFIED | Branch `wip/codex-2026-11-16` (`2a061bc`, `bcfc89e`); gitignored `app/(app)/data` pages archived in the session scratchpad |
| Increment 1 committed and preserved | VERIFIED | `e2a7d79`; see `docs/REMEDIATION-2026-11-16.md` |
| Migration 084 not rewritten | VERIFIED | File left as found. Fresh-install divergence (6 routes) corrected forward in 086; a fresh install and live are identical after 086 (module table diff empty) |

## Phase 1: Functional foundation (`docs/FOUNDATION-2026-11-16.md`)

| # | Item | Backend | API | Logic | Frontend | Database | Tests | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Keep ledger analysis and workbook tests | kept | `GET /analysis/ledger-sections` | engine (`ledger_sections.py`); change now computed in the engine | canned panel removed | none | financial-analysis.test.ts pass; calc 332/332 | VERIFIED |
| 2 | Remove fabricated figures and records | stub endpoints already removed (e2a7d79) | 503 PROVIDER_NOT_CONFIGURED | none | 13 static group pages, `benchmark-data.ts` and the canned `FinancialAnalysisPanel` removed from 40 files | none | browser walk: no page shows invented data | VERIFIED |
| 3 | Remove fake group pages and fallback routing | none | none | none | 13 `[...slug]` catch-alls removed; aliases are `beforeFiles` again, so a page file cannot shadow them | none | `scripts/check-navigation-routes.mjs` rejects catch-all pages | VERIFIED |
| 4 | Remove canned AI commentary and browser-side aggregation | none | none | journal-page and register totals no longer summed in the browser | reverted to the committed pages | none | typecheck | VERIFIED |
| 5 | Sidebar from the 13 database groups | `/context` serves module descriptions | `/context` | none | shell renders `modules`; the 1,230-line TypeScript menu is deleted | 086: view routes | browser walk (below) | VERIFIED |
| 6 | Search, favourites, recent, active state, plan locks | `NavigationPreferencesService` | `GET /workspace/navigation`, `PUT/DELETE …/favourites/:code`, `POST …/recent/:code` | visibility = /context rule; limits from settings | search (label then description, Enter), pin control, recent list, one active item by path and view, locked items lead to billing | 086: `user_navigation_items` | navigation.test.ts favourites block; browser pin and reload | VERIFIED |
| 7 | Every menu item opens a genuine page | none | none | none | route map regenerated from the module table | 086 | route checker 0 problems (fresh and live copy); browser walk of all 109 items | VERIFIED |
| 8 | Existing routes and integrations preserved | none | none | none | all older aliases kept; old page paths redirect to menu addresses | none | platform, connectors, purchasing suites | VERIFIED |
| 9 | Backend/API/DB/logic/frontend connectivity | | | | | | see section "Results" in the foundation document | IN PROGRESS: covered for navigation and ledger analysis only |
| 10 | Full UI/UX redesign | | | | | | | NOT STARTED (gated on this phase) |

## Remediation programme gaps (GAP-A01 to A11)

| Gap | Status | Note |
|---|---|---|
| A01 Operator and workspace | IMPLEMENTED, tested (backend); banner and console link in shell | Operator step-up for destructive operator actions not reviewed |
| A02 Background processing | NOT STARTED | Stub endpoints removed; in-process scheduler only; Redis/BullMQ needs an infrastructure decision |
| A03 Webhooks | VERIFIED | QuickBooks, Xero; Zoho Books not built |
| A04 Banking | BLOCKED | Provider credentials; routes fail honestly |
| A05 Real-time | NOT STARTED | Heartbeat-only stream removed |
| A06 Three-way match | IN PROGRESS | Tolerance is a setting at 0; policy dimensions not built |
| A07 Market data | BLOCKED | Licensed provider |
| A08 Tax / e-invoice | BLOCKED | Rate provider, GSP credentials |
| A09 Export | NOT STARTED | Packet stub removed; no native PDF/XLSX/PPTX snapshot export |
| A10 Tables | IN PROGRESS | Sticky column CSS only |
| A11 Navigation decoupling | VERIFIED | One source: `modules` table; checker plus browser walk |

## Not yet started from the UI/UX brief

Design-system tokens (the brief's palette), Super Admin redesign and KPIs, global filter architecture, chart system,
advanced tables, calculation explorer, report and export centre, accessibility audit, performance budgets. Each one needs
its own phase, with the evidence above, before it can be marked.
