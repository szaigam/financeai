# FinAI Suite: production readiness report

Date: 2026-11-18. Verdict: **ready for a controlled pilot with real company data on a single API instance; not yet ready
for general availability.** The blocking items are in section 6. Each statement below names its evidence.

## 1. Readiness by area

| Area | State | Evidence |
|---|---|---|
| Installation | A fresh install from the migrations works (it did not before this pass); repeatable; reference data only | FINAI_DATABASE_RESET_AND_REBUILD_REPORT.md |
| Upgrades | Forward-only migrations, each rehearsed on a restored copy and applied after a verified backup; the API reports a database behind the code at start-up and in `/api/ready` | Migrations 093 to 096 on both databases; `foundation.test.ts` |
| Correctness of figures | One calculation engine in decimal arithmetic; every metric carries a status; missing inputs are never zero; model outputs labelled FORECAST, ESTIMATED or CALCULATED | Engine 364/364; FINAI_FINANCIAL_VALIDATION_REPORT.md |
| Data integrity | Posted records immutable (triggers); maker-checker; reversals only; no orphan rows | Schema audit; FINAI_COMPLETE_APPLICATION_AUDIT.md §4 |
| Security | Tenant isolation probed on every route; RBAC; secrets sealed; sign-in lockout shared across instances | FINAI_SECURITY_AUDIT.md; security probe |
| Tests | API 633/633, engine 364/364, AI service 8/8 | FINAI_COMPLETE_TESTING_REPORT.md |
| Navigation and pages | 13 domains, 130 pages, each with an address, permission and plan entitlement | FINAI_SIDEBAR_NAVIGATION_ARCHITECTURE.md |
| Responsive | No horizontal overflow at 390px and 820px on the pages checked | Mobile check |
| Exports | Excel, CSV, PDF, PowerPoint with the data status of the figures | `platform.test.ts` |
| Integrations | Zoho Books, Tally, SAP built and tested against stub servers | Live connections need customer credentials |

## 2. Performance

Measured on 2026-11-18 against the API on the restored copy of the live database (MariaDB 10.4 on the development machine,
API and engine on the same machine), signed in as an organisation administrator, company ABC Demo, period Dec 2015.
Each endpoint was called once to warm up, then 20 times in sequence.

| Endpoint | Median ms | p95 ms | Max ms | Response size |
|---|---|---|---|---|
| Trial balance | 48.6 | 54.3 | 68.9 | 7.4 kB |
| Income statement | 45.3 | 53.3 | 100.6 | 2.6 kB |
| Balance sheet | 52.7 | 136.3 | 148.5 | 3.3 kB |
| Cash flow | 42.4 | 52.6 | 68.7 | 2.0 kB |
| KPI metrics, finance overview with 6 periods of history | 49.0 | 62.3 | 64.7 | 13.1 kB |
| KPI metrics, ratios | 40.3 | 200.7 | 201.3 | 4.4 kB |
| Data validation | 47.6 | 94.5 | 509.3 | 2.4 kB |
| Reconciliation | 127.0 | 157.7 | 196.5 | 5.6 kB |
| Formula registry (97 formulas) | 15.9 | 20.7 | 21.8 | 99.7 kB |
| v1 trial balance (envelope) | 32.7 | 47.2 | 104.5 | 7.6 kB |

**What these numbers do and do not show.** The database is small (18 journals, 516 journal lines, 242 accounts across the
copy). The timings show the fixed cost of each request (session, permissions, engine call), not behaviour at volume. Before
general availability a load test is needed with a realistic ledger (hundreds of thousands of journal lines) and concurrent
users. The general ledger page is paged on the server and does not load whole ledgers into the browser.

Server settings changed in this pass: idle keep-alive 65 s and header timeout 66 s, above the usual proxy and load balancer
idle timeouts, so a proxy never reuses a connection the API has already closed (the cause of intermittent "connection reset"
failures seen through the web app's `/api` proxy).

## 3. Operations checklist

| Item | State |
|---|---|
| Health and readiness endpoints, readiness includes database, engine and schema | Done |
| Structured request logs with request ids | Done |
| Backups | Manual dumps proven by restore; scheduled, encrypted, off-machine backups to be set up by the operator |
| Monitoring and alerting | Not set up (needs the hosting choice) |
| Key rotation | Documented and scripted (`npm run keys:rotate`) |
| Single scheduler | One API instance runs the scheduler; others set `SCHEDULER_DISABLED=1` |
| Super Admin on the fresh database | Needs the owner's OPERATOR_* values and `npm run operator:create` |

## 4. What was fixed in this pass that would have blocked production

- A fresh install failed (collation), so no new environment could be built from the repository.
- An upload path rebuilt profit in floating point with assumed account codes.
- Dashboards showed judgements and scores invented in the browser, missing values as zero, and a balance check reported as
  passed when it had not run.
- A rebuilt API against a database without the latest migration failed with a database error instead of saying so.

## 5. Accepted for a pilot

- General API request throttling is per instance (sign-in lockout is shared).
- 2,268 colour classes outside the design tokens; 101 number formats outside the locale formatter (visual only).
- PDF exports print characters outside Latin-1 as code points; Excel, CSV and PowerPoint keep every character.

## 6. Before general availability

| Item | Why |
|---|---|
| Load test at production volume | Section 2 |
| Independent penetration test | No external security test yet |
| Run the full test suite on MySQL 8.4 (the container image) | All runs so far are on MariaDB 10.4 |
| Shared store for the general request throttle, if more than one API instance | FINAI_SECURITY_AUDIT.md GAP-S1 |
| Monitoring, alerting, scheduled encrypted backups | Section 3 |
| Customer credentials for Zoho Books, Tally, SAP and a live reconciliation per customer | Integrations are tested against stubs only |
| Direct-method cash flow, statement notes, report categories, AI explanation pages, fiscal calendar settings | Product gaps listed in FINAI_COMPLETE_PRODUCT_TRANSFORMATION_CHECKLIST.md |
