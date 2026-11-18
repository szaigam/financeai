# FinAI Suite: complete application audit

Date: 2026-11-18. Scope: every menu route (113 before the redesign, 130 after), the web app (237 source files before
clean-up), the API (NestJS, 48 test suites), the calculation engine (Python), 94 migrations, and the live database
(`financeai`, MariaDB 10.4, 396 tables). Earlier audits (FINAI_GLOBAL_TECHNICAL_AUDIT.md, FINAI_SECURITY_AUDIT.md) are not
repeated; this one records what this pass found and what was done.

Severity: **CRITICAL** (wrong figures, data loss, or the product cannot be installed), **HIGH** (invented or misleading
figures, a broken flow), **MEDIUM** (structural defect without wrong figures), **LOW** (polish). Status: **RESOLVED** (fixed
and verified by the method stated), **OPEN** (not fixed; reason given), **ACCEPTED** (deliberate, explained).

## 1. How the audit was done

| Method | Evidence |
|---|---|
| Browser sweep of every menu page on a restored copy of live (Playwright): title, KPI cards and statuses, charts, tables, figures, empty states, script errors, failed API calls | FINAI_PAGE_IMPLEMENTATION_MATRIX.md (113 pages, 0 unexplained failures after recheck) |
| Static scan of the web source for defect classes: thresholds written in the browser, missing values turned into zero, financial arithmetic, number formatting outside the formatter, raw colours outside the tokens, legacy markers | Scanner run before and after (section 6) |
| Schema audit of live: primary keys, money column types, tenant indexes, foreign keys, orphan rows, collations | Section 4 |
| Fresh build of the schema from migrations alone, twice | Section 4, FINAI_DATABASE_RESET_AND_REBUILD_REPORT.md |
| Code review of ingestion, statements, ratios, dashboards, AI and exports | Sections 3 to 5 |
| Full regression: API, engine, AI service | FINAI_COMPLETE_TESTING_REPORT.md |

## 2. Summary

| Severity | Found | Resolved | Accepted | Open |
|---|---|---|---|---|
| CRITICAL | 2 (A-01 = DB-01, A-02) | 2 | 0 | 0 |
| HIGH (raised 2026-11-18 by the owner) | 1 (OPS-01) | 1 | 0 | 0 |
| HIGH | 9 | 9 | 0 | 0 |
| MEDIUM | 11 | 9 | 0 | 2 (DB-04, N-06) |
| LOW | 6 | 2 | 2 | 2 (N-07, N-08) |

## 3. Findings: data, calculation and ingestion

| Id | Severity | Module | Finding | Root cause | Resolution | Verification | Status |
|---|---|---|---|---|---|---|---|
| A-01 | CRITICAL | Database / installation | A fresh install failed at migration 090: "Foreign key constraint is incorrectly formed" | Tables naming only `DEFAULT CHARSET=utf8mb4` take that character set's collation, tables naming nothing take the database's; when the two differ (any database not created with the server default, and MySQL 8, whose default is 0900_ai_ci) a foreign key between them cannot be created | The migration runner aligns the database's default collation with the character set's before applying anything (`apps/api/src/db/migrate.ts`) | Fresh build from an empty database created with a different collation: all 91 migrations applied, a second run "Already up to date"; schema identical to live (396 tables, 597 FKs, 190 checks, 103 triggers) | RESOLVED |
| A-02 | CRITICAL | Data ingestion | A workbook with a closing trial balance and an income statement had its profit rebuilt by the API with floating-point arithmetic (`parseFloat`, `toFixed`), with account codes assumed (4xxx and 8xxx credit, 5800, 3100 retained earnings), blank amounts read as 0, and the uploaded retained earnings rewritten | Pre-audit code (`synthesizePlIntoTrialBalance`) | Removed. An income statement is kept beside the trial balance when every line carries an account code and none is in the trial balance (a trial balance after the year-end close); the engine merges both in decimal arithmetic and books the year's profit back out of retained earnings. Without codes on every line the statement is set aside with the reason | `statements.test.ts`: "keeps a coded income statement beside a closing trial balance" (profit 500.25 exactly, V1 passes), "sets aside an income statement without account codes" | RESOLVED |
| A-03 | HIGH | Data ingestion | A long-format statement (one row per line and period) stating the same line twice for a period kept only the last figure, silently | Overwrite in the reader | Refused with the line and period named | `statements.test.ts`: "refuses a long-format statement that states the same line twice" | RESOLVED |
| A-04 | HIGH | Ratios | The ratios dashboard gave risk "scores" (92, 68, 35…) from thresholds written in the browser (1.5x, 2.5x, 3.0x, 0.9) and showed a threshold different from the one it used (> 0.85x shown, 0.9 applied) | Display code invented a judgement | Removed. "Ratios outside their review limits" lists what the engine flags against the limits held per ratio (`ratio_definitions`), with those limits now returned by the engine (`review_below`, `review_above`) | Web typecheck; engine tests (363 passed); browser check of Liquidity Analysis | RESOLVED |
| A-05 | HIGH | Dashboard | The working-capital section judged 13 ratios against fixed numbers (current ratio 1.5, gross margin 40%, DSO 60 days…) and kept a hand-written ratio register with its own formulas | Same | Rewritten on the engine's ratio report: formulas, values, review flags and reasons from the engine; nothing judged in the browser | Browser (Executive Overview, Cash Position); typecheck | RESOLVED |
| A-06 | HIGH | Dashboard / AI | The "AI Financial Copilot" panel wrote commentary in the browser from templates and thresholds ("Prudent liquidity management advised") and reported the balance sheet as balanced when the balance check had not run (`isBalanced` defaulted to true) | Template commentary presented as analysis; a missing check treated as passed | Replaced by Business Insights: findings from the observation rules with their figures, actions counted from approvals, bank lines, connections and tasks, and questions that open the real AI Finance Assistant | Browser (Business Insights); typecheck | RESOLVED |
| A-07 | HIGH | Financial statements | The statements page drew a P&L waterfall and a balance-sheet composition from figures found by matching row labels against words ("salary", "rent", "marketing", "tax"), with missing values as 0 | Browser arithmetic on guessed lines | Removed; the cash-flow bridge stays, built from the engine's section totals and shown only when every total exists | Browser (Balance Sheet, Cash Flow tabs); typecheck | RESOLVED |
| A-08 | HIGH | Dashboard | 49 places in the dashboard sections turned a missing value into 0 (`Number(x ?? 0)`), including chart points dated `2026-03-01` when a period had no date | Defensive defaults | Missing values are left out and said to be missing; the invented date and the unused series are removed; negatives that a treemap cannot draw are listed under it | Scanner: 68 silent zeros before, 9 after, all of them counts or chart scaling, not figures | RESOLVED |
| A-09 | HIGH | Dashboard | Cash runway could be "simulated" by typing a burn rate, divided in the browser | Financial arithmetic in the browser | Removed; the engine's runway is shown | Typecheck; browser | RESOLVED |
| A-10 | HIGH | Dashboard | Expense shares and operating leverage were worked out in the browser | Same | Shares are now returned by the engine (`composition_share_pct`, `share_pct`), withheld when total expenses are not positive; operating leverage, which the engine does not produce, is no longer shown | `test_overview.py`: "expense shares are worked out in the engine and withheld without a positive total" (75.0% and 25.0% by hand) | RESOLVED |
| A-11 | HIGH | Corporate finance | Model results (DCF, LBO, merger, projection and the rest) were not stamped with the calculation status of the standard | Models predate the status standard | Each model kind holds its result status and reason (`model_kinds.result_status`, migration 095): FORECAST for projections, ESTIMATED for market or peer assumptions, CALCULATED for exact allocations; scenario rows are SCENARIO. The API stamps every result; the model page shows it | `corporate.test.ts` (DCF is FORECAST with its reason) | RESOLVED |
| A-12 | MEDIUM | Reports | Exports carried no statement of company, period, currency, data status or who produced them | Missing feature | "About this report" first sheet, page or slide on every Excel, CSV, PDF and PowerPoint export | `platform.test.ts` (70 passed) | RESOLVED |
| A-13 | MEDIUM | AI | The assistant's ledger-entries tool selected a column that does not exist and did not filter by tenant; its instructions named example account codes and fixed two decimals | Defects in the tool and prompt | Fixed; codes only as a tool returned them, decimals from the currency, missing data disclosed | `intelligence.test.ts` (new test) | RESOLVED |
| A-14 | MEDIUM | Calculation | Diluted EPS and the direct cash-flow method were not built | No diluted share count input; the ledger is not classified by cash counterparty | Diluted EPS added: the company states the weighted average diluted share count; formula INP-013D = net income / diluted shares, MISSING_INPUT without it (migration 096). Direct method added: every journal that moved cash is read line by line; each non-cash line's cash effect is minus its own debit less credit, so the lines add up exactly to the cash movement with no allocation; activity from the cash-flow tag, line from the subtype (data, migration 097); transfers between cash accounts drop out; checked against the cash accounts | `formula-registry.test.ts` (diluted EPS 3.0060 by hand); `test_cash_flow_direct.py` (5, by hand); `cash-flow-direct.test.ts` (closing cash equals the indirect statement's) | RESOLVED |
| A-15 | LOW | Calculation inputs | The list of company assumption keys was repeated by hand in four places (formula inputs, dependency classification, change history, validation) | Grew one key at a time | One exported list (`companies/assumption-keys.ts`) now drives formula inputs, dependency classification and change history; validation and the SQL insert stay explicit because each column has its own type and range | `formula-registry`, `companies`, `workbook-parity` suites (18 passed) | RESOLVED |

## 4. Findings: database

| Id | Severity | Finding | Resolution | Verification | Status |
|---|---|---|---|---|---|
| DB-01 | CRITICAL | Fresh install impossible (see A-01) | Collation alignment | Fresh build twice | RESOLVED |
| DB-02 | MEDIUM | `user_entity_roles` had no primary key | Surrogate id (its natural key includes a generated column, which cannot be a primary key) — migration 094 | Rehearsed on a restored copy of live and on the fresh database | RESOLVED |
| DB-03 | MEDIUM | `ai_knowledge_chunks.document_id` had no foreign key; 3 chunks on live pointed at deleted documents | Unreachable rows removed, key added with cascade — migration 094 | Orphan count 0 after | RESOLVED |
| DB-04 | MEDIUM | 48 tables carry `tenant_id` without a foreign key to `tenants`; 50 other `_id` columns have none | Checked for orphans on live: 0 (apart from DB-03). Many are deliberate (audit logs keep ids after deletion; polymorphic subject ids; external ids). Adding keys to the core tables needs the company-deletion order reviewed first | Orphan scan over 75 references | OPEN (no orphans) |
| DB-05 | LOW | Money columns | All amounts are `decimal(19,4)`; the columns flagged by name are token counts, codes or text | Type audit | ACCEPTED |
| DB-06 | LOW | Every `tenant_id` is the first column of an index | — | Index audit | ACCEPTED |

## 4a. Findings: operations

| Id | Severity | Finding | Resolution | Verification | Status |
|---|---|---|---|---|---|
| OPS-01 | HIGH | The running API answered `/api/context` with 500 "Unknown column m.nav_section": the code had been rebuilt with migration 093 while its database (`financeai`) was still at 092 | Migrations 093 to 095 applied to `financeai` after rehearsal on a restored copy and a verified backup (`backups/financeai-before-093-095-apply.sql`, 396 tables and 7,358 rows restored identically). To stop it recurring: the API now logs at start-up which migrations a database lacks and the command to run, and `/api/ready` returns 503 with `schema: migrations_pending` | `foundation.test.ts` ("is not ready when the database is behind the code"); `/api/health` 200 on the running server | RESOLVED |

## 5. Findings: navigation and frontend structure

| Id | Severity | Finding | Resolution | Verification | Status |
|---|---|---|---|---|---|
| N-01 | MEDIUM | The menu did not follow the finance workflow (data first, statements with 2 pages, Treasury with 1, analytics mixed with AI), with 13 near-identical AI persona entries | 13 domains in workflow order, sections inside large groups, 30 new view entries for pages that existed only as tabs, one AI Finance Assistant — migration 093 | `navigation.test.ts` (unique addresses, namespaces, no plan loses a page); browser | RESOLVED |
| N-02 | MEDIUM | 16 wrapper pages under `/accounts/*` duplicated real pages and could never be reached (aliases rewrite before files) | Removed | Every old address still has an alias; typecheck | RESOLVED |
| N-03 | MEDIUM | Hard-coded tab menus (`module-nav-tabs.tsx`, the analysis page tabs, the Command Centre module strip) repeated the sidebar with old addresses | Removed; the sidebar is the one menu | Browser | RESOLVED |
| N-04 | MEDIUM | Finance Overview (1,016 lines) re-implemented nine panels of the executive dashboard | Reduced to the analysis landing (performance, statement summary, KPI targets) | Typecheck; browser | RESOLVED |
| N-05 | LOW | Eight components in `financial-ui` were imported by nothing, and a heatmap needing invented 0–100 scores | Removed | Typecheck | RESOLVED |
| N-06 | MEDIUM | Pages named in the brief with nothing behind them: statement notes, fiscal calendar settings, report categories beyond the three report sources, an export history, AI explanation pages | Not added to the menu (an empty page would be a placeholder) | FINAI_SIDEBAR_NAVIGATION_ARCHITECTURE.md lists them | OPEN |
| N-07 | LOW | 2,268 raw colour classes outside the design tokens across 63 files (slate, emerald, indigo, hex) | The sidebar, top bar and rewritten sections use tokens; the remaining pages are listed by count | Scanner | OPEN |
| N-08 | LOW | 101 `toFixed` calls format numbers outside the locale formatter | Not changed in this pass | Scanner | OPEN |

## 6. Scanner results, before and after

| Class | Before (237 files) | After (212 files) |
|---|---|---|
| A figure judged against a fixed number in the browser | 148 candidates; after review about 40 real | 22 candidates, all layout logic (lengths, counts, axis rotation) except deal win-probability colours |
| A missing value turned into zero | 68 | 9, all counts or chart scaling |
| Financial arithmetic in the browser | 5 | 5 (football field range bounds, peer and LBO display, scores grouping; to be moved) |
| Raw colours outside the tokens | 2,458 | 2,268 |

## 7. What this audit did not cover

A penetration test, load testing at production volume, MySQL 8.4 as the database engine, and real customer connections to
Zoho Books, Tally or SAP (no credentials). See FINAI_PRODUCTION_READINESS_REPORT.md.
