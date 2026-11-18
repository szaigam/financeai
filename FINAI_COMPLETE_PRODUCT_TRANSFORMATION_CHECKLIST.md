# FinAI Suite: complete product transformation checklist

Tracks the transformation brief of 2026-11-18. Statuses: NOT_STARTED, IN_PROGRESS, BLOCKED, COMPLETED (built, not yet
proven), VERIFIED (the evidence column names the passing check). A feature is VERIFIED only when its database, API,
frontend, calculation and test work have passed. Earlier phases are in FINAI_GLOBAL_MASTER_IMPLEMENTATION_CHECKLIST.md.

| Area | Item | Status | Evidence |
|---|---|---|---|
| Repository audit | Application-wide audit with severities, root causes, resolutions, verification | VERIFIED | FINAI_COMPLETE_APPLICATION_AUDIT.md; every CRITICAL and HIGH finding resolved with its test |
| Database backup | Full backup before the reset, restore proven | VERIFIED | 396 tables, 7,349 rows, 103 triggers restored identically (FINAI_DATABASE_RESET_AND_REBUILD_REPORT.md §2) |
| Database reset approval | Options put to the owner; non-destructive rebuild chosen | VERIFIED | Owner's choice recorded 2026-11-18 (§3); nothing dropped |
| Fresh schema | `financeai_v2` built from migrations alone; repeatable; reference data only | VERIFIED | 92 migrations, second run "Already up to date"; schema identical to `financeai` (§5) |
| Migrations | Fresh-install defect (collation) fixed; 093, 094, 095 rehearsed, backed up, applied to both databases | VERIFIED | Rehearsals on `financeai_rehearse_088`; backups verified; both at 095 |
| Migrations | A database behind the code is reported at start-up and by readiness | VERIFIED | `foundation.test.ts` "is not ready when the database is behind the code" |
| Database acceptance | Start, sign-up, sign-in, company, periods, upload, mapping, engine plan, metrics on the fresh database | VERIFIED | 11/11 (§6) |
| Database quality | Primary key on every table; orphan check; foreign key on knowledge chunks | VERIFIED | Migration 094; orphan scan 0 |
| Database quality | Foreign keys from 48 tenant-scoped tables to `tenants` | IN_PROGRESS | No orphans exist; adding keys needs the company-deletion order reviewed (audit DB-04) |
| Backend | Float-based P&L synthesis removed; coded income statement kept beside a closing trial balance in exact decimals | VERIFIED | `statements.test.ts` (27 passed) |
| Backend | Model results stamped FORECAST / ESTIMATED / CALCULATED, scenarios SCENARIO | VERIFIED | Migration 095; `corporate.test.ts` |
| Backend | Ratio review limits and expense shares from the engine | VERIFIED | Engine tests; `test_overview.py` new test |
| APIs | Changes documented | VERIFIED | FINAI_API_SPECIFICATION.md "Changes of 2026-11-18" |
| Financial calculations | Engine is the single source; no browser formulas in the rewritten areas | VERIFIED | Scanner: silent zeros 68 → 9 (counts and chart scaling only), thresholds ~40 real → 0 financial |
| Financial calculations | Five display calculations still in the browser (football-field bounds, peer and LBO display, score grouping) | IN_PROGRESS | Audit §6 |
| Financial calculations | Diluted EPS (INP-013D) on the stated diluted share count | VERIFIED | Migration 096; `formula-registry.test.ts` |
| Financial calculations | Direct-method cash flow (engine, API `/reports/cash-flow/direct`, Cash Flow tab Direct/Indirect) | VERIFIED | Migration 097; `test_cash_flow_direct.py`; `cash-flow-direct.test.ts` |
| Accounting logic | Maker-checker, immutable posted records, reversals | VERIFIED | Earlier phases; triggers present in the fresh schema |
| Data ingestion | Excel, CSV, PDF (text), trial balance, statements; long-format duplicates refused | VERIFIED | `statements.test.ts`, `data-foundation.test.ts` |
| Data ingestion | OCR for scanned PDFs | BLOCKED | No licensed OCR engine |
| Integrations | Zoho Books, Tally, SAP connectors against stub servers | COMPLETED | `connectors.test.ts`; live connections BLOCKED on customer credentials |
| Sidebar architecture | 13 domains, sections, one entry per page, views by address, plan entitlements kept | VERIFIED | Migration 093; `navigation.test.ts` (6 new or changed tests); FINAI_SIDEBAR_NAVIGATION_ARCHITECTURE.md |
| Sidebar design | Navy tokens, section headings, collapse with tooltips, search, favourites, recent, mobile drawer, role and plan visibility | VERIFIED | Browser screenshot; typecheck |
| Top navigation | Company, financial year, period, currency (no silent conversion), data status, search, notifications, help, profile | VERIFIED | Browser screenshot |
| Design system | Tokens for navigation added; design system documented | COMPLETED | FINAI_UI_UX_DESIGN_SYSTEM.md |
| Design system | Raw colour classes outside tokens (2,268 in 63 files) | IN_PROGRESS | Audit N-07 |
| Dashboard | Executive Overview and five focused dashboards (Finance, Accounting, Cash, Performance, Insights), engine KPI cards per entry | VERIFIED | Browser (`/dashboard/overview?focus=…`); `module_metrics` |
| Dashboard | Browser-written AI commentary and threshold judgements removed; Business Insights from observation rules | VERIFIED | Audit A-05, A-06 |
| Accounting pages | Duplicated wrapper pages and hard-coded tab menus removed; grouped under sections | VERIFIED | Audit N-02, N-03; browser sweep |
| Financial statement pages | Each statement its own entry (tab by address); label-matching visuals removed | VERIFIED | Browser (`?tab=balance-sheet`); audit A-07 |
| Financial statement pages | Statement notes | NOT_STARTED | No notes model exists |
| Financial analysis pages | Horizontal, vertical and common-size, movement; profitability, liquidity, solvency, efficiency | VERIFIED | Browser (`?mode=`, `?category=`) |
| FP&A pages | FP&A overview, rolling forecast, budget vs actual and variance, three-statement modelling | VERIFIED | Browser (`/fpa?focus=variance`); routes |
| Treasury pages | Treasury overview, liquidity planning and runway, debt and covenants, holdings, exposure | VERIFIED | Browser (`/treasury/forecast`) |
| Corporate finance pages | Overview, capital structure, budgeting, WACC, debt and financing, investment analysis; model status shown | VERIFIED | `corporate.test.ts`; model page badge |
| Investment banking pages | Deals and valuation sections | VERIFIED | Browser sweep |
| Risk pages | Risk areas; fraud, audit and compliance | VERIFIED | Browser sweep |
| Reports | Report Centre, management reports, schedules, KPI monitoring, analytics; exports in Excel, CSV, PDF, PowerPoint with "About this report" | VERIFIED | `platform.test.ts`; pypdf read-back |
| Reports | Report categories beyond the three report sources; export history | NOT_STARTED | Audit N-06 |
| AI | One AI Finance Assistant; tools read only; cites returned codes; discloses missing data | VERIFIED | `intelligence.test.ts` |
| AI | Separate explanation pages (variance, anomaly, forecast) | NOT_STARTED | The assistant answers these today |
| Security | Tenant isolation, RBAC, maker-checker, secrets, webhooks | VERIFIED | FINAI_SECURITY_AUDIT.md; security probe |
| Security | Sign-in lockout shared across instances on every sign-in route | VERIFIED | `foundation.test.ts` "counts failures in the database" |
| Security | General API throttle shared across instances | NOT_STARTED | Per instance (GAP-S1) |
| Performance | Endpoint timings on the restored live copy (medians 16 to 127 ms); load test at volume still needed | COMPLETED | FINAI_PRODUCTION_READINESS_REPORT.md §2 |
| Responsive | Phone (390px) and tablet (820px): no horizontal overflow on dashboard, statements, ratios | VERIFIED | Mobile check; compact top bar on phones is a follow-up |
| Testing | Engine, AI service, API full regression | VERIFIED | API 633/633, engine 364/364, AI 8/8; later changes re-run per suite (FINAI_COMPLETE_TESTING_REPORT.md) |
| Testing | Browser sweep of every menu page | IN_PROGRESS | Sweep of the 130 entries in progress |
| Production readiness | Report | COMPLETED | FINAI_PRODUCTION_READINESS_REPORT.md |
