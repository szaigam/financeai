# FinAI Suite: backend architecture

## 1. Layers

| Layer | What it does | What it must not do |
|---|---|---|
| Front door (`src/front.ts`) | Request id, logging, `/api/v1` resolution and the v1 envelope, ahead of everything Nest installs | Change data |
| Platform gate (`PlatformGate`) | Session, support-session limits (read-only), plan entitlement by module, raw bodies for signed webhooks | — |
| Controllers | Validate every input with zod (`parse`), check the permission (`@RequirePermission`), call one service | Hold business rules |
| Services | Tenant and company scope (`loadEntity`), reads and writes in transactions, audit (`audit_log`), maker-checker | Calculate financial figures |
| Calculation engine (Python, `services/calc`) | Every financial figure: statements, ratios, registry formulas, models, forecasts, reconciliations; decimal arithmetic | Read the database |
| Database (MariaDB) | Canonical records with tenant keys, foreign keys, checks and triggers that refuse an invalid posting | — |

The API reads the ledger and the company's settings, sends rows to the engine, stores what the engine returns with its
version and inputs, and returns it. The web formats only.

## 2. Modules

Core (`src/`): authentication and sessions, ledger (accounts, periods, journals, balances, duplicates), reports,
sub-ledgers, banking, assets, inventory, expenses, tax. Plugins (`src/modules/*`, loaded at start): statements (uploads,
mapping), data-quality (reconciliation centre, validation, import history, source conflicts), formulas (registry, runs,
metrics), treasury and analysis, planning, corporate finance and deals, assurance, anomalies, consolidation, connectors,
platform (billing, imports, usage, Super Admin), workflows, intelligence (copilot, automation). One AppModule holds every
provider, so a plugin uses another's service directly instead of copying its logic.

## 3. Shared services (one implementation each)

| Concern | Service |
|---|---|
| Company and periods | `legal_entities`, `accounting_periods`, `generatePeriods`, `loadEntity` |
| Ingestion and extraction | `statements` (CSV with its format, XLSX, PDF text layer through the engine), `platform/imports` (master data, journals) |
| Classification and mapping | `statements/automap.ts`, `mapping-store.ts`, `/account-mappings` |
| Journals | `JournalsService`: validation by the engine, approval, posting, reversal, duplicates |
| Trial balance, ledger, statements | `ReportsService` and the engine |
| Calculations | Formula registry (`/v1/formulas/inputs`, `/execute`), analysis measures (`/v1/analysis/measures`) |
| Reconciliation | Sub-ledger, asset, inventory and bank reconciliations, gathered by `DataQualityService` |
| Forecasts, scenarios, valuation | Planning and corporate services calling the engine |
| Reporting and exports | `ReportsService`, `report-builder`, CSV export on pages |
| AI | `intelligence` (copilot over the platform's own figures, with token metering) |
| Integrations | `connectors` (adapters, sync engine, webhooks) |

## 4. Background work

Scheduled jobs (`scheduled_jobs`, `job_runs`, claimed with a token so two workers never run one job): connector syncs and
their retries, queued webhook events, automation checks. Each run is recorded with its status.

Not yet in the background (open in the checklist): large Excel uploads, general ledger imports, full recalculation and
large exports run within the request. A general job queue with progress, retry and recovery for them is the next
infrastructure step; it needs a decision on the queue technology (a database-backed queue on the existing job tables, or
Redis).

## 5. Security

Tenant isolation on every query (`tenant_id`), company scope (`loadEntity`, 404 for a company outside the person's
access), permissions per route, maker-checker on journals, support sessions read-only and audited, credentials encrypted
at rest, outbound requests to private addresses refused unless allowed, signed webhooks with replay protection, rate
limits at sign-in. `security-probe.test.ts` sends every route a request with no session, from another organisation, and
from a tenant administrator in the Super Admin area.
