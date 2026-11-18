# FinAI Suite: API specification

The complete, generated description of every route (method, path parameters, permission, plan feature, whether a
session is needed) is the OpenAPI 3.1 document at `GET /api/v1/openapi.json` (signed in). This document states the
conventions every route follows and the canonical v1 resources.

## 1. Versions

- `/api/v1/...` is the published, versioned API. Every answer comes in the envelope below.
- `/api/...` is the same API without the envelope, kept for existing clients (the web app). Both reach the same
  controller after the same checks; v1 adds no second path to the data.

## 2. Envelope (v1)

```json
{
  "success": true,
  "data": { "...": "the resource" },
  "metadata": { "apiVersion": "v1", "requestId": "…", "companyId": "…", "currency": "USD", "pagination": { "total": 120, "limit": 50, "offset": 0 } },
  "errors": [],
  "warnings": []
}
```

On failure `success` is false, `data` is null and `errors` holds `{ code, message, details }`. Codes: `INVALID_REQUEST`
(400, a field failed validation; `details` names it), `UNAUTHENTICATED` (401), `FORBIDDEN` (403: no permission, plan, or a
support session trying to write), `NOT_FOUND` (404, including a company outside the caller's access, so another
organisation's records are never confirmed to exist), `CONFLICT` (409), `UNPROCESSABLE` (422, a business rule; a
domain code such as `MFA_REQUIRED` or `CIRCULAR_DEPENDENCY` replaces it where one exists), `RATE_LIMITED` (429),
`UNAVAILABLE` (503, such as `PROVIDER_NOT_CONFIGURED`). Every answer carries `X-Request-Id` (the caller's own, when
well-formed) and `X-API-Version`.

## 3. Conventions

| Concern | Rule |
|---|---|
| Methods | GET reads, POST creates or acts (`/:id/submit`, `/:id/approve`), PATCH or PUT changes, DELETE removes a draft |
| Validation | zod schemas at every controller; unknown or malformed fields are refused, amounts are decimal strings |
| Company and period | `entityId` and `periodId` query parameters (or body fields); the company must be in the caller's access |
| Pagination | `limit` and `offset`; the answer has `total` (and v1 `metadata.pagination`) |
| Filtering and sorting | Named query parameters per resource (`status`, `from`, `to`, `q`, `kindCode`); default order is documented on the route |
| Money | Decimal strings with four places in the company's functional currency; never floats |
| Calculated figures | Value, unit, status, formula and source together (section 5) |
| Audit | Every change writes `audit_log` with the actor |

## 4. Canonical v1 resources

| v1 resource | Served by |
|---|---|
| `/api/v1/companies` | GET `/clients` (list with status), POST `/entities` (create) |
| `/api/v1/chart-of-accounts` | `/accounts` |
| `/api/v1/trial-balance` | `/reports/trial-balance` (with its checks) |
| `/api/v1/general-ledger` | `/ledger` (per account, running balance) |
| `/api/v1/journal-entries` | `/journals` (create, submit, approve, post, reverse) |
| `/api/v1/financial-statements/{income-statement,balance-sheet,cash-flow,equity-changes}` | `/reports/...` |
| `/api/v1/financial-analysis` | `/analysis/statements` (growth and common size) |
| `/api/v1/financial-ratios` | `/analysis/ratios` |
| `/api/v1/financial-metrics` | `/formulas/metrics` (the metric contract) |
| `/api/v1/working-capital` | `/analysis/working-capital` |
| `/api/v1/cash-flow` | `/reports/cash-flow` |
| `/api/v1/budgets`, `/api/v1/forecasts` | `/planning/versions?kind=BUDGET` or `FORECAST` |
| `/api/v1/scenarios` | `/planning/scenarios` |
| `/api/v1/valuation` | `/corporate/valuation-summary` |
| `/api/v1/integrations` | `/connections` (connect, test, datasets, sync, runs, webhooks, disconnect) |
| `/api/v1/reconciliation` | `/data-quality/reconciliation` |
| `/api/v1/data-validation` | `/data-quality/validation` |
| `/api/v1/source-conflicts` | `/data-quality/source-conflicts` (and `/resolve`) |
| `/api/v1/import-history` | `/data-quality/imports` |
| `/api/v1/reports` | `/report-builder` |

Any other route is available under v1 by its own name (`/api/v1/context`, `/api/v1/account-mappings`, ...).

## 5. Metric contract

`GET /api/v1/financial-metrics?entityId=&periodId=[&metrics=current_ratio,gross_margin]`:

```json
{ "metric": "current_ratio", "formulaId": "RAT-LIQ-01", "name": "Current Ratio", "value": "14.2857", "unit": "TIMES",
  "currency": null, "status": "CALCULATED", "formula": "INP-001 / INP-004",
  "source": { "formulaId": "RAT-LIQ-01", "version": 1, "runId": "…", "calculatedAt": "…" }, "explanation": null }
```

Units come from the registry (`CURRENCY`, `PERCENT`, `TIMES`, `DAYS`, `PER_SHARE`, `SCORE`, `COUNT`, `NUMBER`). Status is the
calculation status standard (FINAI_FINANCIAL_CALCULATION_DICTIONARY.md); a formula not yet run for the period is
`NOT_CALCULATED`, and an unavailable value carries its explanation (missing inputs, where they come from, what they hold
up, what to do). Results come from stored runs (`POST /api/v1/formulas/execute`); the endpoint calculates nothing itself.

## Changes of 2026-11-18

| Endpoint | Change |
|---|---|
| `GET /api/ready` | Adds `checks.schema`: `ok`, or `migrations_pending` (503) when the database lacks migrations the code needs. The API also logs the missing migrations at start-up |
| `GET /api/context` | Each menu row carries `nav_section`, the heading it sits under in the sidebar (migration 093) |
| `GET /api/report-builder/definitions/:id/export`, `GET /api/report-builder/packs/:id/export` | `format` accepts `csv`, `xlsx`, `pdf`, `pptx`. Every file opens with "About this report": company, period, currency, standard, generated at (UTC) and by, source, posted ledger balance check, journals not yet posted, mappings awaiting confirmation, latest calculation run, disclosures; a draft pack says so |
| `GET /api/analysis/ratios` | Each ratio row adds `review_below` and `review_above`, the limits its `review` flag is judged against (from `ratio_definitions`) |
| `GET /api/reports/overview` | `expense_analytics.composition_share_pct` (each part's share of total expenses) and `top_accounts[].share_pct`, worked out by the engine; null when total expenses are not positive |
| `POST /api/corporate/calculate`, model save and version | Results carry `calculation_status` (FORECAST, ESTIMATED or CALCULATED, from `model_kinds.result_status`) and `calculation_note`; scenario rows carry `SCENARIO` (migration 095) |
| `POST /api/statement-imports/:id/files` | A coded income statement uploaded with a trial balance that holds none of its accounts is kept (sheet report `note`); without codes on every line it is set aside with the reason. A long-format statement stating a line twice for one period is refused (422) |
| `GET /api/reports/cash-flow/direct` | New. Direct-method cash flow for the range: sections (operating, investing, financing, non-cash) with lines, net change, opening and closing cash, `agrees` (lines equal the cash accounts' movement), transfers between cash accounts, and a notice when uploaded statements make the lines derived. Lines and their mapping are data (migration 097) |
| `PUT /api/companies/:id/assumptions` | Accepts `diluted_shares_outstanding` (weighted average diluted shares) for diluted EPS (INP-013D, migration 096) |
