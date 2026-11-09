# Entitlements: modules, capabilities, add-ons and limits

What an organisation may use is worked out in one place, `entitlements()` in `apps/api/src/modules/platform/billing-rules.ts`. Three things read it:

- the platform gate (`gate.ts`), on every API request;
- the organisation's own view (`GET /api/org/entitlements`, shown on Subscription & Billing);
- the Super Admin's view of one organisation (`GET /api/platform/tenants/:id/entitlements`).

Every input below is a database row, so a change the operator makes applies on the next request with no redeployment.

## How access is decided

| Level | Open when | Enforced |
|---|---|---|
| Module (menu item) | Its release state lets customers have it, and so does its group's. Every module it depends on is open. It is always included, or an organisation override says so, or, with no override, the plan (`plan_modules`) or an active add-on includes it. | The gate refuses API paths in `module_api_prefixes` (`PLAN_MODULE`). The workspace menu leaves out unreleased modules and shows plan-locked ones with a lock. |
| Module group | Any of its items is open. | As above |
| Capability (part of a module) | Its own release state is customer-available and its module is open. Then an organisation override decides; with no override, the plan (`plan_capabilities`) or an active add-on must include it. | The gate refuses requests that match `capability_api_rules` (`PLAN_CAPABILITY`). |
| Limit | Below the effective limit, which is the plan limit (empty means unlimited) plus the quantity per unit times the units of each active add-on granting it. | The gate, on the create routes in `PLAN_LIMITS`, inside a per-organisation, per-limit database lock held until the response has finished, so parallel requests cannot all pass a check for one remaining slot. Services that create without a route (imports) use `assertWithinLimit`. |

A subscription that has lapsed (trial or grace period ended, or cancelled) refuses new records against any limit, as before. Nothing is deleted.

## Release states

`module_release_states`:

| State | Customers receive it |
|---|---|
| Planned | No |
| Under development | No |
| Ready for testing | No |
| Verified | No |
| Published | Yes |
| Deprecated | Yes, for those who already have it |
| Disabled | No |

A menu item without a screen cannot be moved to a customer-available state; the API refuses. Migration 062 marked every item with a screen as Published and every item without one as Planned, so nobody lost access.

## Capabilities at migration 062

Each capability is tied to the endpoints that implement it:

| Capability | Module | Paths |
|---|---|---|
| Tax codes and rates | Tax Management | `/api/tax/codes`, `/api/tax/rates` |
| Country tax packs | Tax Management | `/api/tax/packs` |
| Tax registrations | Tax Management | `/api/tax/registrations` |
| Tax returns | Tax Management | `/api/tax/returns` |
| Consolidation groups | Consolidated Statements | `/api/consolidation/groups`, `/api/consolidation/members` |
| Consolidated statements | Consolidated Statements | `/api/consolidation/report` |
| Consolidation adjustments | Consolidated Statements | `/api/consolidation/adjustments` |
| Intercompany transactions | Intercompany | `/api/consolidation/transactions` |
| Currency revaluation | Currency Revaluation | `/api/consolidation/revaluations` |
| Report and pack export | Custom Reports & BI | `GET /api/report-builder/definitions/*/export`, `GET /api/report-builder/packs/*/export` |
| Statistical forecasting | Budgeting | `/api/planning/statistical`, `POST /api/planning/versions/*/statistical` |
| One-step company onboarding | Statement Upload | `POST /api/statement-imports/onboard` |
| Benford analysis | Fraud & Anomaly Detection | `/api/anomalies/benford` |

Every existing plan was given every capability, so behaviour did not change. More capabilities can be added as rows in Masters (`module_capabilities`, `capability_api_rules`). A capability whose paths do not exist protects nothing, so add one only for endpoints that are built.

## Add-ons

`add_ons` and `add_on_grants`. One unit of an add-on can:
- add a quantity to a limit;
- open a module;
- open a capability.

No add-ons or prices are seeded. Commercial terms are the operator's to set.

Assignments live in `tenant_add_ons`, with units, dates, source and note. Ending an assignment removes what it gives from then on; anything created while it was held stays.

## API

| Method and path | Who | Purpose |
|---|---|---|
| `GET /api/org/entitlements` | Any signed-in user | Plan, lifecycle, limits (plan, add-ons, effective, used), modules and capabilities with the reason each closed one is closed, add-ons held |
| `GET /api/platform/entitlements/registry` | Operator, Plans area | Release states, modules with dependencies, capabilities with rules and plans, add-ons with grants |
| `PATCH /api/platform/modules/:code` | Operator, Plans | Release state, version, description |
| `PUT /api/platform/modules/:code/dependencies` | Operator, Plans | Dependencies (circles refused) |
| `PUT /api/platform/plans/:code/capabilities` | Operator, Plans | A plan's capabilities |
| `PUT /api/platform/tenants/:id/capabilities/:code` | Operator, Plans | Organisation override (allow, block, or follow the plan), with a reason |
| `POST /api/platform/add-ons`, `PATCH /api/platform/add-ons/:code` | Operator, Plans | Create or change an add-on and its grants |
| `POST /api/platform/tenants/:id/add-ons`, `POST …/add-ons/:assignment/end` | Operator, Plans | Assign or end an add-on |
| `GET /api/platform/tenants/:id/entitlements` | Operator, Plans | One organisation's effective access |

Every operator change is written to `platform_audit_log`.

## Screens

- **Super Admin:** "Modules & add-ons" (a capability-by-plan matrix, the module registry, add-ons), and an organisation's detail page (limits, add-ons held, capability overrides, closed modules with reasons).
- **Organisation:** Subscription & Billing shows "Included in your subscription", and its usage meters use the effective limits.

## Tests

`apps/api/test/modules/entitlements.test.ts` covers:
- the migration keeping every plan whole;
- a capability removed from a plan being refused at its API, while the rest of the module works;
- an override restoring it;
- an add-on opening a capability and closing it again when ended;
- an add-on raising a company limit;
- six parallel creates with one slot free producing exactly one company;
- a disabled module refused and hidden from the menu;
- dependency closure, with circular dependencies refused;
- the operator views.

## Not yet built

- Usage events, monthly aggregation and overage charges.
- Self-service purchase of add-ons (needs the payment gateway, which has no sandbox keys).
- Capabilities that cannot be told apart by API path, such as model kinds sent in a request body.
- A per-company (rather than per-organisation) module switch.
