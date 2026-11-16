# Functional foundation: phase report (2026-11-16)

Written for the people continuing the FinAI programme. It follows the repository control directive of 2026-11-16:
stop concurrent edits, preserve all work, remove fabricated content, rebuild navigation from the database, and verify
that every menu item opens a real page. The full UI/UX redesign starts only after this.

## 1. Objective and outcome

The menu is driven by the 13 database groups and every one of its 109 items opens a genuine page. Fabricated pages,
figures and commentary are gone. The genuine ledger analysis is kept and still matches the reference workbook.

## 2. What was found

- Two Codex agents had edited the repository concurrently. They were stopped at 14:11. Every uncommitted change is on
  branch `wip/codex-2026-11-16`.
- The sidebar rendered a hard-coded 1,230-line TypeScript menu (15 groups) instead of the `modules` table. Its plan
  locks never matched, because its item ids are not module codes.
- 13 new group landing pages and 13 `[...slug]` catch-alls showed static invented ledgers, for example "Operating Cash at
  Bank (JPMorgan) $11,450,000.00" and "POSTED" journals that do not exist. `next.config.ts` had been changed so that page
  files took precedence over the route aliases, so the fake pages hid the real ones.
- A canned `FinancialAnalysisPanel` ("Posted balances confirm…", "conforms to audited financial statements") had been
  added to about 40 pages. Some pages also summed figures in the browser (for example, a journal "transacted" total of
  only the visible page of rows).
- Without the catch-alls, 43 menu items had no page behind them. They had appeared to work only because the catch-all
  rendered a fake page.
- Migration 084 had been edited after live applied it, so a fresh install produced 6 routes that differ from live.

## 3. Changes

| Area | Files | What |
|---|---|---|
| Removed | `app/(app)/{accounting,administration,corporate-finance,dashboard,financial-statements,fpa,intelligence,investment-banking}/`, `analysis/page.tsx`, the catch-alls under `analysis`, `automation`, `risk` and `treasury`, `app/(app)/data/` (gitignored, archived), `components/financial-ui/financial-analysis-panel.tsx`, `lib/benchmark-data.ts`, `src/navigation/`, `scripts/test_master_navigation.mjs` | fabricated pages and the duplicate menu |
| Reverted to the committed version | 37 pages, `model-dashboard.tsx`, `financial-ui/index.ts`, `next.config.ts` rewrite order, `tsconfig.json` | canned panel and browser totals removed |
| Kept | `ledger_sections.py`, `analysis.ts` ledger-sections, `balances.ts` `uncoveredBalances`, `LedgerAnalysis`, `RegisterAgreement`, the banking/expenses/tax/assets/inventory/sub-ledger page changes, the "Return to Workspace" link on the operator console, the impersonation fields in `context.tsx` | tested work |
| Corrected | `ledger-analysis.tsx` (canned panel removed; the change column now comes from the engine), `register-agreement.tsx` (no browser sum), `ledger_sections.py` (`change` per row) | no browser calculations |
| Navigation | `lib/routes.ts` (regenerated: one alias per menu address, the older addresses kept, `redirectRules()`), `next.config.ts` (uses `redirectRules`), `components/shell.tsx` (from the committed version plus one active item by path and view, favourites, recent, description search with Enter, support-session banner, operator console link) | |
| API | `modules/workspace/navigation.ts` (new), `workspace/index.ts`, `admin/admin.controllers.ts` (`/context` adds `description`) | |
| Database | `migrations/086_navigation_views_and_preferences.sql` | see below |
| Tests and tools | `test/modules/navigation.test.ts` (favourites block), `test/modules/platform.test.ts` (routes after 084/086), `scripts/check-navigation-routes.mjs` (new) | |

## 4. Database: migration 086

1. View routes for the 22 menu items that are views of a shared page. Examples: `/investment-banking/deals?view=mna`,
   `/automation?view=jobs`, `/intelligence/assistant?persona=tax`.
2. Convergence after the edited 084: FP&A moves to `/fpa/...` (the brief's namespace; `/finance/...` stays served),
   and custom reports goes to `/intelligence/reports`.
3. A `user_navigation_items` table (favourites and recent pages per user; cascades with the user and the module).
4. Two settings: `nav_recent_limit` (8) and `nav_favourite_limit` (20).

Rehearsed on `financeai_rehearse_086`, a dump of live taken just before. After it, the module table of the rehearsed
live copy and of a fresh install are identical (`diff` empty).

## 5. APIs

| Method | Path | Permission |
|---|---|---|
| GET | `/api/workspace/navigation` | signed in |
| PUT / DELETE | `/api/workspace/navigation/favourites/:code` | signed in; the item must be in the person's menu (released, permission held) |
| POST | `/api/workspace/navigation/recent/:code` | as above |
| GET | `/api/context` | unchanged, plus `modules[].description` |

## 6. Results

| Check | Result |
|---|---|
| `scripts/check-navigation-routes.mjs` on the live copy with 086, and on a fresh install | 122 items, 0 problems |
| Same check on live before 086 (negative control) | 21 problems, as expected |
| Browser walk of every menu item (Chrome, test stack on a copy of live, signed in as an organisation admin) | **109 / 109**: page renders, h1 present, no 404, no failed API call, no console error, exactly that item highlighted |
| Favourites in the browser | pin, reload, still pinned (server-kept), unpin |
| Menu search in the browser | "trial" + Enter opens Trial Balance |
| API: e2e, connectors, financial analysis (workbook parity), navigation (incl. favourites), platform, remediation, security probe (disposable databases) | 225 / 226. The one failure: unpinning an unknown item answered 200, where the probe requires 404 for any foreign id. Fixed and tested; probe and navigation rerun 10 / 10 |
| Migration 086 on live | applied after a fresh backup dump; the route checker on live: 122 items, 0 problems |
| Calc engine pytest | 332 / 332 |
| Web and API typecheck | pass |

The first browser walk found 7 failures, now fixed: 6 menu addresses were being redirected to older addresses (losing
their highlight), and one dev-server proxy hiccup. The route checker now fails on that redirect fault, so it cannot
return unnoticed.

Also removed during testing, and kept on branch `wip/codex-2026-11-16`: the SSE "events" route, a heartbeat that never
ended and hung the security probe; `automation/jobs`, which also returned job rows with no tenant; and `reports/packet`,
which advertised export formats that do not exist. GAP-A02, A05 and A09 are therefore NOT STARTED, not in progress.

## 7. Remaining defects and residual risks

- The full UI/UX redesign (design tokens, Super Admin dashboard, global filters, chart system, tables, calculation
  explorer, export centre) has not started.
- The 10 ownership domains of the brief are not yet data in the database.
- Recent pages are recorded with one request per page view. This is cheap, but it is an extra write.
- The Codex desktop app re-spawned its idle server. Resuming that Codex thread would edit this folder again.
- The root FINAI_*.md documents from 2026-11-13 still contain unverified claims. Only the gap register and this checklist
  have been corrected.

## 8. Rollback

- Code: revert the phase commit. Branch `wip/codex-2026-11-16` holds the state before this phase.
- Database: `DROP TABLE user_navigation_items`; delete the two settings; restore the module routes from the dump
  `financeai-before-086.sql` (session scratchpad). The 086 updates touch only `modules.route`.
