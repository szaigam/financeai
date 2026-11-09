# Phase 0 – Repository audit against the master development prompt

Written for whoever approves the phase plan. This is the Phase 0 deliverable of the FinAI Suite master development prompt: an inventory of what exists, measured against that prompt, with evidence. No application code was changed to produce it.

The prompt reached this project cut off partway through section 21 (after "PHASE 9 – MOVEMENT, VARIANCE AND WORKING CAPITAL"). Phases 10 onward, and anything after them, have not been read and are not assessed here.

**Audit date:** 3 November 2026. **Database:** local `financeai` on XAMPP MariaDB 10.4, migrations 001–009 and 013–029 applied.

## Classification used

| Mark | Meaning |
|---|---|
| **Verified** | Implemented end to end (UI, API, database, engine where relevant) and covered by passing automated tests |
| **Defective** | Implemented, with a known defect listed in the defect register |
| **Partial** | Some of what the prompt asks for exists; the rest is named |
| **Backend only** / **Frontend only** | One side exists without the other |
| **Missing** | Not built |
| **Blocked** | Built, but cannot be exercised without something outside the repository (keys, accounts, services) |
| **Verify** | Exists, but has not been checked against a real system or workload |

---

## 1. Repository inventory

| Path | What it is | Technology |
|---|---|---|
| `apps/web` | User panel and Super Admin panel, one Next.js app | Next.js 16, React 19, Tailwind 4, TanStack Query 5, ECharts 6, lucide icons |
| `apps/api` | All business logic, authorisation and persistence | NestJS 12 on Express, mysql2, zod 4, jsonwebtoken, Anthropic SDK |
| `apps/api/migrations` | 26 numbered SQL migrations (001–009, 013–029; 010–012 deliberately unused) | MySQL 8 / MariaDB 10.4 dialect |
| `apps/api/src/modules` | 14 plugin modules, loaded automatically by `src/plugin.ts` | assurance, collections, connectors, consolidation, corporate, intelligence, pitchbooks, planning, platform, projects, purchasing, statements, treasury, workspace |
| `apps/api/src/{auth,ledger,subledger,tax,inventory,expenses,reports,admin,assets}` | Core bookkeeping modules | |
| `services/calc` | Calculation engine: every authoritative figure | Python, FastAPI, `Decimal`, pypdf; 14 plugins |
| `scripts/` | `dev.mjs` (starts all three services), `calc.mjs` (engine runner) | Node |
| `docs/` | ARCHITECTURE, FUNCTIONAL-GUIDE, MODULE-GUIDE, NAVIGATION, PANELS, REDESIGN-STATUS, SCOPE-STATUS, this file | Markdown |
| `docker-compose.yml`, Dockerfiles | MySQL, calc, api, web | **Never built** (Docker not installed on this machine) |

**Size:** 80 page files (plus about 40 module addresses served through rewrites), 53 API controllers with 493 route handlers, about 290 tables, 14 engine plugins.

**Source control:** the repository has no commits. Everything is untracked. There is no CI pipeline.

## 2. Route inventory

The full generated list of every menu item, its address, its page, its API service and its access rule is in [NAVIGATION.md](NAVIGATION.md). In summary:

- **User panel:** 11 modules (Workspace, Accounts, Finance, Corporate Finance, Investment Banking, Risk & Compliance, Analytics, Automation, Integrations & Data, AI Copilot, Administration), 104 menu items, each opening at its own address. 24 earlier addresses redirect to their new ones.
- **Super Admin:** `/platform/*`. Sign-in at `/platform/sign-in`, password plus mandatory authenticator code.
- **API:** everything under `/api/*`, reached by the browser only through the Next.js same-origin proxy.

**Differences from the prompt:** Super Admin is at `/platform`, not `/admin`. The API is `/api/...`, not `/api/v1/...`.

## 3. Feature inventory

### 3.1 SaaS architecture (prompt §4)

| Feature | Status | Evidence |
|---|---|---|
| Organisation owns many companies | Verified | `tenants` → `legal_entities`; `apps/api/src/admin/provision.ts` |
| Separate data per company (ledger, currency, fiscal year, standard, mappings, connections) | Verified | `entity_id` on ledger, `statement_line_maps`, `connections.entity_id`; `canAccessEntity` |
| Many connections per company, separate credentials | Verified | `connections` (023), `credentials_enc` AES-256-GCM, `connectors.test.ts` |
| User limited to chosen companies | Verified | `users.all_entities`, `user_entities`; out-of-reach returns 404 |
| Global company selector updates every module | Verified | `apps/web/src/lib/context.tsx`; every API call carries `entityId` and is checked server-side |
| Subscription states | Verified (Phase 2) | Was partial. `lifecycle()` derives Trial, Active, Payment pending, Grace period (a failed payment or a passed renewal date), Past due, Cancellation scheduled, Cancelled, Expired and Suspended from stored facts; names are editable labels. Organisation admins schedule and withdraw cancellation; paying again withdraws it (migration 032, `subscription-lifecycle.test.ts`). Trial eligibility: a trial starts only at sign-up, once per organisation, so no separate state is kept |
| Plan limits | **Partial** (improved in Phase 2) | Users, companies, journals a month, accounting connections, file imports a month (uploads and connector syncs) and AI tokens a month, all enforced in the API from one registry, `PLAN_LIMITS` (migration 033, `plan-limits.test.ts`). Still missing: storage (no file storage exists), report generations, API calls |
| Plan feature entitlements in the backend | Verified | `PlatformGate`, `module_api_prefixes`, `plan_modules`, `tenant_module_overrides` |
| Usage metering | **Partial** (improved in Phase 2) | Every limit above is counted from its source rows and shown against the plan on Subscription & Billing and to operators. No separate usage table: counts come from the records themselves |

### 3.2 Modules (prompt §5)

| Module | Status | What is missing |
|---|---|---|
| 1 Workspace – overview, KPIs, trend, margins, cash bridge, runway, health score, alerts, approvals, activity, import and sync status, subscription usage | Verified | — |
| 1 Workspace – filters by group, currency, framework, scenario | **Missing** | Company and period only |
| 1 Workspace – configurable widgets, saved/personal/organisation layouts, dashboard export | **Missing** | Charts are defined in `dashboard_charts` by Super Admin; users cannot arrange them |
| 1 Workspace – consolidated overview | **Partial** | Consolidated statements exist; the overview is per company |
| 2 Accounts – chart, ledger, journals with maker-checker, trial balance, AR, AP, parties, banking and reconciliation, assets and depreciation, inventory, projects, periods, intercompany, audit trail | Verified | — |
| 2 Accounts – "Corrected" journal state | **Partial** | Correction is reverse plus a new journal; no linked "corrected" status |
| 2 Accounts – accruals and prepayments schedules | **Partial** | Recurring journals only; no schedule that releases a prepayment over months |
| 2 Accounts – cost centres and departments | **Partial** | Carried as dimensions on lines and filterable in the ledger; no reports by dimension |
| 3 Ingestion – Excel, CSV (all sheets, many files), text PDF, trial balance, BS, IS, CF, chart, customers, vendors, opening balances, journals, bank CSV | Verified | `statements.ts`, `spreadsheet.ts`, `documents.py`, `trial-balance.test.ts` |
| 3 Ingestion – OCR for scanned PDFs | **Missing** | No OCR service; refused with a message |
| 3 Ingestion – GL, AR/AP lists, asset register, inventory register, payroll, tax schedules, budgets, forecasts as uploads | **Missing** | Only the kinds in `import_kinds` and `statement_kinds` |
| 3 Ingestion – the 15-step flow | **Partial** | Steps 1–11 and 13–15 exist; step 12 (review and approval) is skipped for uploads when `upload_approval_required = 0`, by the user's request |
| 3 Ingestion – validation list | **Partial** | Missing columns, dates, numbers, currency mismatch, unbalanced TB, subtotals, duplicates by period: done. Missing: an explicit opening/closing balance check, sign-convention detection beyond the expenses-negative switch |
| 3 Ingestion – data lineage per value | **Defective** | See D-03. Lines keep label, line number and amounts; file name, sheet, source row and original file are not stored |
| 3 Ingestion – versioning (new, replacement, incremental, corrected, reversal, reprocess, compare) | **Partial** | Re-upload posts only differences, which is incremental and corrective. No dataset version list or side-by-side comparison |
| 4 Mapping – code, name, retained earnings, rule-based, new account, remembered per company | Verified | `automap.ts`, `statement_line_rules`, `statement_line_maps` |
| 4 Mapping – confidence scores, mapping history, versioning, approval, templates, bulk | **Missing** | Only the latest mapping is kept, with who changed it |
| 5 Statements – P&L, BS with balance check, indirect cash flow with reconciliation, common-size, horizontal, comparative | Verified | `services/calc/app/plugins/statements.py` |
| 5 Statements – direct cash flow method | **Missing** | |
| 5 Statements – half-yearly and custom period columns, actual vs budget on the statement | **Partial** | Period ranges exist; budget comparison lives in FP&A variance |
| 5 Statements – line drill-down to accounts and transactions | Verified | Statement → General Ledger → journal |
| 6 Ratios – registry with formula, inputs, review range, missing-input reporting | Verified | `ratio_definitions` (masters), engine `ratios` |
| 6 Ratios – formula version, effective date, approval status, framework/industry notes | **Missing** | One live definition per ratio |
| 6 Ratios – P/E, P/B, EV/EBITDA, EPS | **Partial** | In valuation models from entered market inputs; not in the ratio registry |
| 6 Ratios – Altman Z, Beneish M | **Missing** | Neither appears anywhere in the code or migrations |
| 7 Variance – MoM, YoY, budget and forecast variance, contributing accounts | Verified | Planning variance, statements horizontal analysis |
| 7 Variance – materiality setting per company, AI explanation of verified variances | **Partial** | Observation thresholds are platform-wide masters |
| 8 Working capital – days, cycle, overdue lists, collections | Verified | |
| 8 Working capital – payment forecast, configurable assumptions | **Partial** | 13-week forecast in Treasury |
| 9 Modelling – three-statement model, DCF, LBO, merger, comparables, precedents, and more, versioned | Verified | `model_kinds`, `corporate` module |
| 9 Modelling – monthly models, headcount build-up, pre-fill from the ledger | **Partial** | Models start from entered inputs (capital structure excepted) |
| 10 FP&A – budgets, forecasts, drivers, scenarios, variance, accuracy, approval | Verified | `planning` module |
| 11 Cash and runway | Verified | Overview runway, Treasury position and forecast, minimum cash covenant |
| 12 DCF – deterministic, WACC/CAPM, terminal value both ways, bridge, sensitivity | Verified | Engine `corporate` plugin |
| 12 DCF – market inputs with source and timestamp | **Partial** | `market_prices` stores source and date; risk-free rate and premium are entered by hand without a source field |
| 13 Peer benchmarking – entered peers | Verified | |
| 13 Peer benchmarking – licensed provider data | **Blocked** | No licence |
| 14 Corporate finance and M&A – pipeline, diligence, PPA, synergies, accretion/dilution, LBO, IRR, MOIC | Verified | |
| 15 AI copilot – nine personas, read-only tools with the user's access, sources, unverified figures flagged, usage stored | Verified (with fakes) | `ai_personas`, `ai_conversations`, `ai_messages`, `ai_tool_calls` (017) |
| 15 AI copilot – real model calls | **Blocked** | No `ANTHROPIC_API_KEY` here |
| 15 AI copilot – usage limits per plan | **Missing** | Recorded, not limited |

### 3.3 Integrations (prompt §6)

| Connector | Status | Notes |
|---|---|---|
| Framework: credentials, test, schedules, retries with backoff, run log, incremental, duplicate prevention, revoke | Verified | `connectors.test.ts` (16 tests) |
| Excel / CSV | Verified | |
| Zoho Books | **Defective**, Blocked for real use | See D-01: only chart, contacts and manual journals are imported. Tested against a local stand-in only; needs an OAuth client |
| TallyPrime | Verify | XML over HTTP and export files; all vouchers. Stand-in only |
| SAP | Verify | OData V2/V4 journal entry items. Stand-in only |
| Google Sheets, Power BI feed, market prices, PDF | Verify / Verified | Sheets and market need real accounts; PDF verified with text PDFs |
| QuickBooks, Xero, Oracle, Dynamics, Sage | Missing | Listed as future in the prompt |
| Webhooks | Missing | Polling only |

### 3.4 Global configuration (prompt §7)

| Feature | Status | Notes |
|---|---|---|
| Countries, currencies, minor units from ICU; time zone, locale formatting | Verified | `src/db/reference.ts` |
| Fiscal year, framework, functional currency per company | Verified | |
| Presentation and reporting currency separate from functional | **Missing** | Reports show the functional currency; consolidation translates to the group currency |
| Rate types (closing, average, historical), approved manual rates, conversion history | **Partial** | `exchange_rates` holds date, rate and source; no rate type or approval |
| Interface languages | **Partial** | English only; numbers and dates follow the user's locale; right-to-left layout supported |

### 3.5 Calculation engine (prompt §8)

| Feature | Status | Notes |
|---|---|---|
| Decimal arithmetic, strings at the boundary, `DECIMAL(19,4)` storage | Verified | Engine rejects JSON numbers |
| Reusable services, one engine for all modules | Verified | 14 plugins |
| Formula registry with ID, version, effective date, approval, test cases | **Partial** | Ratios, KPIs, observations, health score are editable data; none has versions or approval |
| Calculation runs stored with inputs, outputs, formula version | **Missing** | Figures are recomputed on every request; only saved model versions and copilot answers are stored |
| Dependency tracking and recalculation | Not needed today | Nothing is cached, so nothing goes stale. Becomes needed if calculation runs are stored |

### 3.6 Security (prompt §9)

| Control | Status | Evidence / gap |
|---|---|---|
| Password hashing | Verified | scrypt with a random salt (`src/auth/auth.ts`). The prompt names Argon2id "or an appropriately configured alternative"; scrypt qualifies |
| Session cookie HttpOnly, SameSite=Strict, Secure in production, server-side revocation | Verified | `auth.ts:108`, sessions table |
| MFA (TOTP), recovery codes, OIDC sign-in | Verified | `platform/security.ts`, `platform.test.ts` |
| Lockout after failed sign-ins | Verified | `login_max_failures`, `login_lockout_minutes` |
| Email verification, password reset by email | **Blocked** | No email service; reset links are shown to an administrator |
| SAML SSO, WebAuthn | Missing | |
| Organisation roles | Verified (Phase 2) | Platform roles ADMIN, CFO, CONTROLLER, ACCOUNTANT, AUDITOR, EMPLOYEE; roles each organisation defines for itself (migration 034, `tenant-roles.test.ts`); and roles held for one company only (migration 035, `company-roles.test.ts`). Each permission is ORGANISATION or COMPANY scope; company roles grant only COMPANY ones. Approval routing rules accept platform and organisation roles and count company roles (migration 036); invitations can carry company roles (migration 037). Remaining limit: the AI copilot's tools use organisation roles only |
| Platform roles (Support, Billing, Security Admin) | Verified (Phase 2) | Was missing. Now four roles granted by area, enforced on every operator route (`OperatorArea`, `OperatorGuard`, migration 031, `operator-roles.test.ts`) |
| Tenant isolation | Verified | Every query scoped by tenant from the actor; cross-tenant IDs return 404; covered in tests |
| Database-level isolation (row-level security) | **Missing** | Database is MySQL/MariaDB, which has no row-level security |
| Integration credentials encrypted | Verified | AES-256-GCM under its own rotatable key (D-05, fixed) |
| Parameterised SQL, zod validation on every body | Verified | |
| CSRF | Verified | SameSite=Strict and same-origin proxy |
| SSRF on connectors | Verified | Private hosts refused unless `connector_allow_private_hosts=1` |
| Security headers | **Partial** | `X-Frame-Options`, `nosniff`, `Referrer-Policy`. No Content-Security-Policy, no HSTS |
| API rate limiting | **Missing** | Only sign-in lockout |
| Upload checks | **Partial** | 12 MB limit, type parsing; no malware scan |
| Maker-checker for journals, tax rates, POs, payroll, pitchbooks, deal stages | Verified | `chk_maker_checker` and similar constraints |
| Maker-checker for mappings, rates, forecasts, valuations, permission changes, credential changes | **Partial** | Forecast approval exists; the others are audit-logged but not approved by a second person |
| Append-only audit log | Verified | `audit_log_no_update/delete` triggers |
| Security monitoring and alerts | **Partial** | Locked sign-ins and sessions on the system page; no alerting |
| Dependency or static security scanning | Missing | |

### 3.7 UI/UX (prompt §10–11)

| Feature | Status | Notes |
|---|---|---|
| App shell, grouped collapsible sidebar, company and period selectors, notifications, profile, breadcrumbs, Ctrl+K search | Verified | `components/shell.tsx` |
| Design tokens | **Partial** | Earlier brief's palette is in `globals.css`. This prompt names different values (navy `#163A5F`, blue `#2563EB`, background `#F7F9FC`, success `#15803D`, error `#B91C1C`); current values are `#17345B`, `#315CF5`, `#F6F8FB`, `#0E7C5B`, `#C23B3B` |
| Dark mode | Missing | Optional in the prompt |
| Financial tables: sort, paginate, export | **Partial** | Column choice, resizing, frozen columns, saved views, virtualisation: missing |
| Global search, permission-scoped | Verified | |
| Help centre | Missing | |
| Mobile layout | Verified for layout | No accessibility audit has been done |

### 3.8 Reporting, notifications, settings, Super Admin (prompt §12–15)

| Feature | Status | Notes |
|---|---|---|
| Report builder, CSV and Excel export, browser print | Verified | |
| Branded PDF, PowerPoint export, scheduled delivery, report history | **Partial / Missing** | Pitchbooks print to PDF; no PowerPoint; schedules recorded, not sent |
| In-app notifications with categories and preferences | Verified | |
| Email notifications | **Blocked** | No email service |
| Background jobs with retries | **Partial** | In-process scheduler with job registry and history; no queue, no dead-letter, single instance only |
| Organisation and company settings | Verified | |
| Central assumptions centre with scenario, owner, approval, versions | **Partial** | Planning assumptions per version; no cross-module centre |
| Super Admin: overview, organisations, suspend, plans, pricing, features, limits, payments, masters, audit, system health | Verified | |
| Super Admin: MRR/ARR, storage and API consumption | **Partial** | Revenue from recorded payments; no storage or API metering |
| Super Admin has no access to customer ledgers | Verified | Operator session refused by every tenant route |

### 3.9 Architecture, API, operations (prompt §16–19)

| Item | Status | Notes |
|---|---|---|
| Database domains in the prompt | Mostly present | Mapping of the prompt's logical tables to existing tables is in section 4 |
| `/api/v1` versioning | Missing | `/api` |
| OpenAPI documentation | Missing (routes added in Phase 1; bodies still missing) | |
| Consistent error structure | Verified | Nest exceptions; engine 422s passed through |
| Pagination on list endpoints | Partial | Ledger and lists paginate; not every list |
| Structured logs, correlation IDs | Missing | Logger prints errors and warnings only |
| Health, readiness, liveness | **Partial** | Engine has `/health`; the API has none of its own |
| Graceful shutdown | Verified | `enableShutdownHooks()` |
| Backup and recovery procedures | Missing | |
| Load and performance testing | Missing | |

## 4. Database assessment

The schema covers almost every logical entity the prompt lists, under different names. Nothing should be duplicated to match the prompt's names.

| Prompt's logical entity | Existing table(s) |
|---|---|
| organisations, organisation_users, users | `tenants`, `users` |
| companies, company_memberships | `legal_entities`, `user_entities` + `users.all_entities` |
| roles, permissions, role_permissions | same names |
| subscriptions, subscription_plans, plan_entitlements | `subscriptions`, `plans`, `plan_modules`, `tenant_module_overrides` |
| usage_records | Counted from source tables; no table |
| integration_connections, integration_credentials, sync_jobs, sync_records | `connections` (credentials encrypted in-row), `sync_runs`, `sync_records` |
| import_batches, import_files, import_sheets | `import_batches`, `import_rows`; `statement_imports`, `statement_import_columns`, `statement_import_lines`. **No file or sheet table** |
| financial_datasets, dataset_versions | The ledger is the dataset; uploads are versions by difference journals |
| source_records | `import_rows`, `sync_records` |
| chart_of_accounts, account_mappings | `accounts`, `statement_line_maps`, `connection_value_maps` |
| journal_entries, journal_lines | `journals`, `journal_lines` |
| formula_definitions, formula_versions | `ratio_definitions`, `kpi_definitions`, `observation_rules`, `health_score_components`; **no versions** |
| calculation_runs, calculation_lineage | **None** |
| financial_assumptions, forecast_versions | Planning tables |
| valuation_models | `models`, `model_versions`, `model_kinds` |
| approval_workflows, approval_records | Status columns with checker constraints, plus `approval_rules` in automation |
| audit_logs, notifications, report_jobs, ai_conversations, ai_sources | `audit_log`, `notification_reads`, report builder tables, `ai_conversations`, `ai_messages`, `ai_tool_calls` |

**Strengths:** foreign keys, check constraints and triggers enforce the accounting rules in the database itself. Money is `DECIMAL(19,4)`, rates `DECIMAL(19,10)`. Strict SQL mode is set on every connection.

**Weaknesses:** no row-level isolation (MySQL); migrations are not transactional; tested on MariaDB only, never on Oracle MySQL 8.

**Recommendation:** keep MySQL. The prompt asks for PostgreSQL row-level security "where suitable"; moving 290 tables, their triggers and the live data is a rewrite that the prompt's own rule 3.1 asks to justify. Tenant scoping is already enforced in every service and covered by tests. Revisit only if a customer contract requires database-enforced isolation.

## 5. API assessment

- One NestJS application, modules loaded as plugins. Every handler validates its body with zod and reads the actor fresh from the database.
- Authorisation runs in three layers on every request: session, permission, plan feature (`PlatformGate`), then company access.
- Gaps: no `/v1` prefix, no OpenAPI document, no rate limiting, no correlation ID, no idempotency keys on create endpoints (status compare-and-set prevents double transitions, but a double-clicked "create" makes two drafts).

## 6. Financial engine assessment

- Python `Decimal` throughout; the engine refuses JSON numbers. Arithmetic never happens in the browser or in the API.
- 238 engine tests pass (run during this audit).
- Formulas that should change without a release are database rows (ratios, KPIs, observations, health score, statement layouts, upload rules). They lack versions, effective dates and approval.
- Nothing is stored per calculation, so a figure shown last month cannot be reproduced exactly if the definitions changed since. This is the largest gap against §8 of the prompt.

## 7. Integration assessment

The framework is sound and shared by every connector: one sync path, one import check, one approval path. The weaknesses are coverage and verification. No connector has touched a real vendor system, Zoho brings in too little to produce complete books (D-01), and there are no webhooks.

## 8. Security assessment

Strong: hashing, cookies, MFA, lockout, tenant scoping, SSRF guard, encrypted credentials, append-only audit, database-enforced maker-checker, operators kept out of ledgers.

To close before production, in order:
1. API rate limiting and a Content-Security-Policy with HSTS. (Done in Phase 1.)
2. A separate encryption key for stored secrets (D-05). (Done in Phase 2.)
3. Platform operator roles, so not every operator can change plans, payments and security. (Done in Phase 2.)
4. Email service, then email verification and self-service password reset.
5. Dependency and static scanning in CI.
6. An independent security review. No compliance may be claimed until one is done.

## 9. Defect register

| ID | Severity | Defect | Evidence |
|---|---|---|---|
| D-01 | High | A Zoho Books connection imports only the chart of accounts, contacts and **manual journals**. Invoices, bills, payments, expenses and bank transactions are not imported, so a Zoho company's statements are incomplete | `023_connectors.sql` lines 287–290 |
| D-02 | High (data) | Live data: Szaigam's March 2024 "testing" upload double-counted revenue (505,000,000,000) and is posted. It needs reversing by a second user | `statement_imports` for entity Szaigam |
| D-03 | Medium | Uploaded figures cannot be traced to their file, sheet or row; the original file is not kept | `019_statement_imports.sql` has no file, sheet or source-row columns |
| D-04 | Medium | Statements uploaded as annual figures post on the year's last day, so monthly trend views show the full year in one month | FUNCTIONAL-GUIDE gap 4 |
| D-05 | Medium | Stored credentials and TOTP secrets are encrypted with a key derived from `JWT_SECRET`; rotating the session secret breaks decryption. **Fixed in Phase 2:** own key `DATA_ENCRYPTION_KEY` (required in production), previous keys for rotation, `npm run keys:rotate`; local data re-sealed | `platform/crypto.ts`, `platform/rotate-data-key.ts` |
| D-06 | Medium | Create endpoints are not idempotent; a repeated request creates a second draft | No idempotency keys in `http.ts` |
| D-07 | Low | The top-bar currency is a label, not a selector | SCOPE-STATUS "Partly built" |
| D-08 | Low | Lockouts and the scheduler hold state in one process; two API instances would double-run jobs | SCOPE-STATUS item 6 |
| D-10 | High | Every update endpoint built with zod's `.partial()` kept the create schema's defaults, so a field the request left out was overwritten with its default. Editing a company-restricted user through the API without sending entity access gave them every company and reset locale and time zone; editing an employee or project without sending salary or budgets emptied them; editing a plan reset trial days, the default flag and sort order. The web forms always send every field, so it never showed there. **Fixed in Phase 2:** `patchOf()` in `http.ts` drops defaults for all 17 update schemas; regression test in `company-roles.test.ts` | `http.ts` |
| D-11 | Medium | Approval routing picked the highest rule whose role the approver did *not* hold, so with tiers at 1,000 (Controller) and 10,000 (CFO) a CFO approving 50,000 was refused as "needs a Financial Controller". **Fixed in Phase 2:** the tier that applies is the highest threshold reached; its roles and those of higher tiers may approve, held in the journal's company | `automation.ts` `beforeApprove`, `company-roles.test.ts` |
| D-09 | Medium | `docker-compose.yml` builds `services/calc`, which had no Dockerfile, so the stack could not have been built. **Fixed in Phase 1** (Dockerfile added, still unbuilt) | `docker-compose.yml` `calc.build` |

## 10. Architecture assessment

The architecture already follows the prompt's core workflow: sources → import checks → mapping → journals with approval → ledger → one deterministic engine → statements, analytics, models → AI that reads verified figures. Every module reads one ledger, and every figure comes from one engine.

What does not match the prompt and is worth changing:
- Calculation runs and formula versions are not stored (§8).
- Lineage stops at the statement line (§5 Module 3).
- Roles are platform-wide, with no tenant custom roles, per-company roles or operator roles (§9.2).
- Background work runs in the API process (§13, §18).
- Operational basics are missing: versioned API, OpenAPI, logs with correlation IDs, API health checks, backups (§17, §19).

What does not match and should stay as it is, each with a reason:
- **MySQL rather than PostgreSQL.** See section 4.
- **`/platform` rather than `/admin`.** `/admin` is already the organisation's own Administration module in the user panel. Renaming would put two meanings on one address. An `/admin` → `/platform` redirect is cheap if wanted.
- **scrypt rather than Argon2id.** The prompt allows an appropriately configured alternative. Argon2id would need a native module; existing hashes would have to be upgraded at next sign-in.

## 11. Dependency assessment

| Area | Current | Note |
|---|---|---|
| Web | Next 16.4, React 19.3, Tailwind 4.3, TanStack Query 5, ECharts 6 | Current major versions |
| API | NestJS 12.3, zod 4.6, mysql2 3.24, jsonwebtoken 9, Anthropic SDK 1.3 | `jsonwebtoken` is only used for sessions; fine |
| Engine | FastAPI ≥0.115, uvicorn ≥0.30, pypdf 5 | Lower bounds only, no lockfile; pin before deployment. Tests warn that the `httpx` test client is deprecated |
| Absent by choice | TanStack Table, shadcn/ui, React Hook Form, Storybook | Needed if the §10.5 table features are built |
| Not present | Queue (BullMQ/Redis), object storage, email, OCR, error monitoring | Each unlocks listed gaps |

## 12. Test status

| Suite | Result |
|---|---|
| Engine (`services/calc/tests`) | 238 passed |
| API (`apps/api/test`, 20 files) | 423 passed, 0 failed |

Tests prove behaviour against local stand-ins. Missing from the prompt's §20: browser end-to-end tests (Playwright is used for manual checks only), security tests beyond tenant isolation and access, load tests.

## 13. Implementation roadmap

Each phase lists only the work not already done. Phases follow the prompt's numbering. Phases after 9 were not received.

| Phase | Work |
|---|---|
| 1 Foundation | Commit the repository and add CI (typecheck, both test suites, dependency scan). Prefix the API with `/api/v1` and keep `/api` as an alias. Generate OpenAPI from the zod schemas. Add correlation IDs, structured logs, API health/readiness. Apply this prompt's design tokens. Pin engine dependencies |
| 2 Identity and SaaS | Full subscription state machine (payment pending, grace, cancellation scheduled, expired). New plan limits: connections, storage, imports, AI usage, reports, API calls, with metering in a `usage_records` table. Tenant custom roles and per-company roles. Operator roles (Support, Billing, Security). Separate encryption key (D-05). Rate limiting, CSP, HSTS. Email service, verification and reset |
| 3 Shell and UI | Configurable dashboard widgets with personal and organisation layouts. Dashboard filters for group, currency, scenario. Reusable data table with column choice, resizing, frozen columns, saved views, virtualisation. Help centre. Optional dark mode |
| 4 Ingestion | Keep uploaded files (object storage) and store file, sheet and row for every value (D-03). More document kinds: GL, AR/AP lists, asset register, inventory, budgets, forecasts. Opening/closing balance checks. OCR. Dataset version list and comparison. Background processing for large files |
| 5 Mapping | Confidence scores, mapping history and versions, approval for material mappings, templates and bulk mapping |
| 6 Engine | Store calculation runs (inputs, outputs, formula version, user). Version formulas with effective dates and approval. Direct cash flow method. Altman Z and Beneish M |
| 7 Statements and ratios | Half-yearly and custom columns, budget and forecast columns on statements, presentation currency with explicit conversion and rate types |
| 8 Integrations | Zoho: add invoices, bills, payments, expenses and bank transactions (D-01); test against a real Zoho organisation. Then Tally, then SAP against real systems. Webhooks where supported |
| 9 Variance and working capital | Per-company materiality, payment forecast, configurable working-capital assumptions |

### Phase 1 progress

| Item | Status | Where |
|---|---|---|
| `/api/v1` addresses, same checks as `/api` | Done, tested | `src/front.ts`, `foundation.test.ts` |
| Request ids on every response, one JSON log line per request | Done, tested | `src/front.ts` |
| Liveness and readiness | Done, tested | `src/health.ts` |
| Request limits from platform settings (migration 030, applied to `financeai`) | Done, tested | `src/rate-limit.ts` |
| Content-Security-Policy, Permissions-Policy, HSTS in production | Done, checked in a browser on nine pages with no refusals | `apps/web/next.config.ts` |
| The prompt's design tokens | Done; chart palette re-validated for colour vision | `globals.css`, `chart.tsx` |
| Engine dependencies pinned; engine Dockerfile | Done; Dockerfile unbuilt | `services/calc` |
| CI workflow: typecheck, both suites, dependency audit | Written, never run (no remote) | `.github/workflows/ci.yml` |
| Full API suite on the Phase 1 code | 430 passed, 0 failed (the OpenAPI tests, added after that run, pass on their own: 9 of 9 in `foundation.test.ts`) | |
| Commit the repository | Waiting for your go-ahead | |
| OpenAPI 3.1 document: every route, path parameters, access rule, permission, plan feature | Done, tested | `src/openapi.ts`, `GET /api/v1/openapi.json` |
| Request and response bodies in the OpenAPI document | Not started. Each handler validates its body with its own zod schema; the schemas have to be attached to routes first | |

### Phase 3 progress

| Item | Status | Where |
|---|---|---|
| Finance Overview to the supplied design: five KPI cards with trend, monthly trend with series toggles and grouping, key ratios with change, working capital, cash flow, statement summary against the comparison range, quick actions, CSV export and print, month / quarter / year-to-date comparison | Done, tested | `analysis/[view]/finance-overview.tsx`, engine `overview` `summary` and `ratios`, `finance_summary_lines` (migrations 038, 039) |
| FP&A to the supplied design: role-based views (CFO, CA, finance team, custom) as data, KPI cards against budget, actual / budget / forecast chart with the forecast months shaded, plan insights stated from calculated figures (no AI), plan vs actual for the month or year to date, scenarios, largest differences from budget, planning shortcuts, account-level variance kept below | Done, tested | `planning/fpa.ts`, engine `/v1/planning/measures`, `fpa_views`, `role_fpa_views`, `user_fpa_views`, `fpa-dashboard.tsx` |
| Subscription to the supplied design: plan and state card with days left and renewal, usage for every limit, plan cards with a recommended plan set by Super Admin, feature comparison, billing details from Organisation Settings, payment method stated honestly (taken on the gateway, never stored), invoice and payment history | Done, tested | `admin/billing/page.tsx`, `plans.is_recommended` |
| Shared page parts: KPI card, change badge (with neutral direction), panel, segmented control, menu-driven shortcuts; chart line styles and a shaded range | Done | `components/finance.tsx`, `components/chart.tsx` |
| Arranged dashboards: on the Workspace Overview each panel can be shown or hidden, moved and set to a third, two thirds or the full width, saved for the person or, with org.manage, as the organisation's starting layout; personal layouts win, removing one falls back; panels are a catalogue under Masters with an optional permission; print or PDF | Done, tested (`dashboard-layout.test.ts`), checked in a browser | `workspace/dashboard.ts`, `components/dashboard-layout.tsx`, migration 040 |
| Deal Management to the supplied design: total, active, won, win rate and pipeline value (weighted by stage or deal probability) against the prior period; stage board by count or value; stage funnel; month-end value trend; deals by type; deals table with search, type, stage and owner filters and paging; CSV export; quick actions from the menu | Done, tested (`deal-pipeline.test.ts`, engine `test_deals.py`) | `/deals/pipeline`, engine `/v1/deals/pipeline`, `deal_stage_events` with history rebuilt from the audit trail, stage `win_probability` and `is_won` (migration 041) |
| Remaining supplied designs: Valuation Summary, Comparable Companies, Precedent Transactions, LBO Modelling, Due Diligence, Cash Flow Forecasting, Financial Forecasting | Not started | |
| Help centre, reusable data table with column choice and saved views | Not started | |

**Needed from outside the repository before these phases can be verified:** Zoho, Google and SAP test accounts; an Anthropic API key; Stripe or Razorpay test keys; an email service; object storage; a second user on Szaigam to reverse the bad upload; the rest of the master prompt.
