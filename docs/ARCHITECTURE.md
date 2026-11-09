# Architecture

Written for engineers joining the project.

## Shape

```
Browser ──► Next.js ──(same-origin /api proxy)──► NestJS API ──► MySQL / MariaDB
                                                      │
                                                      └──(shared secret)──► Python calculation engine
```

The browser only talks to the Next.js origin, so the session cookie can be `SameSite=Strict` and no CORS is needed.

## The front door

Every API request passes these, in order, before any route runs:

| Step | Where | What it does |
|---|---|---|
| Request id and version | `src/front.ts`, attached to the Express instance before Nest builds anything | Sets `X-Request-Id` (the caller's own if well formed), writes one JSON log line per request when the API runs as a server, and rewrites `/api/v1/...` to `/api/...` |
| Rate limits | `src/rate-limit.ts` | Sign-in, sign-up and invitation routes per address; everything else per session or address. Limits are `auth_requests_per_minute` and `api_requests_per_minute` in platform settings, 0 meaning off |
| Platform checks | `modules/platform/gate.ts` | Revoked sessions, suspended organisations, two-step sign-in, plan features, plan limits |
| Sign-in and permission | `AuthGuard`, `@RequirePermission` | |

The version rewrite has to come first: the plan check maps a path to a module and passes a path it does not recognise, so an unrewritten `/api/v1/...` would skip it. `/api/...` stays for existing clients. The operator cookie is scoped to `/api/platform`, so the Super Admin panel keeps using the unversioned address.

The API trusts `X-Forwarded-For` only from loopback and private addresses, which is where the web app's proxy connects from, so limits and session records see the visitor's address. `GET /api/health` (liveness) and `GET /api/ready` (database and engine) need no sign-in and are never limited. Log lines leave out query strings, because feed tokens and OAuth codes travel there.

## Rules the code depends on

**One source of financial truth.** Every authoritative figure comes from `services/calc`. The API aggregates rows with SQL and hands them to the engine; it does not compute totals, balances or ratios. The web app does no financial arithmetic either: the journal editor gets its live totals from `POST /journals/preview`, and a preview only counts for the exact lines it was calculated from. `Number()` appears in the UI only for chart geometry and truthiness checks.

**Money never touches a float.** Amounts travel as decimal strings. The engine rejects JSON numbers at its boundary. The database stores `DECIMAL(19,4)` and the driver returns strings. `formatMoney` formats strings directly.

**Strict mode on every connection.** `openDb` sets `sql_mode` per connection, because XAMPP and some managed servers default to a mode that silently truncates values.

**Configuration is data.** Nothing below is duplicated in code; application code holds only behaviour.

| Table | Drives |
|---|---|
| `roles`, `permissions`, `role_permissions` | Backend authorization and the Roles & Access screen |
| `modules` | Navigation. A row with no route renders as Planned |
| `account_subtypes`, `cash_flow_tags` | Classification, normal side, debt flag, account forms |
| `statement_lines` | Order, labels and emphasis of every statement |
| `kpi_definitions`, `role_kpis` | KPIs, formula text, direction, and which KPIs each role sees first |
| `dashboard_charts` | Overview charts |
| `observation_rules` | Which movements are flagged, and at what threshold |
| `platform_settings` | Session length, lockout, password length, dashboard months, sign-up switch |
| `account_templates` | Chart of accounts given to a new organisation |
| `dimension_types`, `accounting_standards` | Dimension and standard choices |
| `subledgers`, `document_types`, `control_account_roles` | Ledger wording, document direction and numbering, control account defaults |
| `aging_buckets` | Aging columns |
| `tax_packs`, `tax_pack_rates`, `tax_types`, `tax_filing_frequencies` | Country packs and filing options |
| `costing_methods`, `costing_method_standards`, `item_types`, `stock_document_types` | Costing methods, which standards allow them, movement behaviour |
| `expense_category_templates` | Default expense categories |
| `depreciation_methods`, `asset_class_templates` | Depreciation methods and default classes |
| `currencies`, `jurisdictions` | Loaded from ICU by `src/db/reference.ts`, so every ISO code and minor unit is present without a hand-kept list |

The engine holds arithmetic only. It knows a fixed set of section and measure names, such as `COGS` and `gross_profit`, because formulas need them; labels and layout arrive with each request.

**One path for each thing.** Sign-up and operator-created organisations both use `src/admin/provision.ts`. There is no sample-data seeder: the only rows a migration loads are reference data (currencies, account templates, labels), never an organisation's figures. Journals are written only through `JournalsService`, and `insertLines` is the only place journal lines are inserted.

**Subledgers have no approval flow of their own.** Submitting an invoice, bill or payment creates a journal with `source` set to the ledger, and it goes through the normal maker-checker path. `JournalsService` calls registered hooks on post, reject and reverse, so the document follows its journal: posted, returned for correction, or voided. Rejected system journals are discarded when the source is corrected, so they cannot block period close.

**Control accounts cannot be posted by hand.** `control_accounts` names them per tenant, and manual journals to them are refused, which is what keeps aging equal to the ledger. Customers and vendors share `parties`, and all invoices, bills and notes share `documents`; `subledgers` and `document_types` describe the differences.

**Settlement clears at the document rate.** Control lines are stated in functional currency for the exact carrying amount, and any difference to the bank amount goes to the exchange gain or loss account. Unapplied cash becomes a system document, so it is later allocated like any credit.

**Tax rates are controlled data.** Country packs are templates. Installing one creates tenant tax codes with draft rates, and only a rate approved by a second person applies; the lookup filters on `APPROVED`. Approved rates are immutable, and approving a new one closes the previous one, so exactly one rate applies on any date. Document lines store the rate used, so history never restates. A return claims its lines in `tax_return_lines`, which is why late documents fall into the next return and nothing can be reported twice.

**Asset figures are derived, not stored.** Accumulated depreciation is the opening amount plus lines of posted runs, so voiding a run needs no correction. Runs must be consecutive and only the latest can be reversed. Cost and accumulated depreciation accounts named on asset classes are closed to manual journals, like control accounts.

**Inventory is costed in layers.** Each receipt adds a layer of quantity and value, and FIFO and LIFO differ only in which layer goes first; weighted average merges into a single layer, so the same issue logic serves all three. Emptying a layer takes its exact remaining value, so rounding cannot strand a balance. Costing is perpetual, so a document cannot backdate before the latest movement, and one movement per item can await approval. Stock moves only when the journal posts. Purchase bills with item lines create receipts, and invoices with item lines add cost of sales to their journal.

**Expenses post like everything else.** A claim's journal is created by the employee, so the normal maker-checker rule stops anyone approving their own claim.

**Controls live in the database as well as the service.** Triggers and constraints enforce these even if application code is wrong:

| Control | Mechanism |
|---|---|
| Posted journals cannot change or be deleted | `journals_guard_*`, `journal_lines_guard_*` triggers |
| Lines and dimension tags lock once submitted | `journal_lines_guard_*`, `journal_line_dimensions_guard_*` |
| Unbalanced journals cannot post | Balance check on the move to `POSTED` |
| Closed periods cannot receive postings | Period check on the move to `POSTED` |
| Preparer cannot approve | `chk_maker_checker` |
| Audit log is append-only | `audit_log_no_update/delete` |
| Posted documents and payments cannot change or be deleted | `documents_guard_*`, `payments_guard_*`, line and allocation guards |
| Approved tax rates and filed returns cannot change | `tax_rates_guard_*`, `tax_returns_guard_*`, `chk_tax_rate_checker` |
| Depreciation lines of posted runs cannot change | `depreciation_lines_guard_*` |
| Statement lines stay as the bank sent them | `bank_statement_lines_guard_update` |

**Journal lifecycle.** `DRAFT → PENDING_APPROVAL → APPROVED → POSTED → REVERSED`, with `REJECTED` returning to `DRAFT` on edit. Transitions compare-and-set on status, so concurrent actions cannot both succeed. Numbers are issued per entity at posting under a row lock, so abandoned drafts leave no gaps. A reversal is a new posted journal that keeps the original's dimensions; the original stays in the ledger, and both count in reports so they net to zero.

**Isolation.** Every query is scoped by the tenant on the authenticated user. `users.all_entities` and `user_entities` restrict a user to chosen entities, enforced by `loadEntity` and `canAccessEntity`; anything out of reach returns 404 so its existence is not revealed. The actor is read from the database on each request, so deactivation and role or access changes apply immediately. The UI hiding a control is a convenience, not a control.

**Nothing is hardcoded to one country.** Fiscal year start, functional currency, minor units, jurisdiction and accounting standard are entity data. Dates and numbers use `Intl` with the user's locale and time zone. Layout uses logical CSS properties so right-to-left works.

**Masters are read from the schema.** `master_definitions` lists which shared tables Super Admin may edit. Columns, types, foreign-key choices and required flags come from `information_schema`, so a master is a row and no screen. `FULL` allows add, edit and delete; `EDIT` is for rows the code depends on by value; `locked_columns` hold behaviour. The service refuses any table with a `tenant_id`, whatever the registry says.

**Plans decide modules on the server.** `PlatformGate` maps each API path through `module_api_prefixes` to a top-level module and refuses it unless the plan, or a reasoned override in `tenant_module_overrides`, includes it. The sidebar shows the same answer from `/org/status`; hiding is only a convenience. `modules.always_included` keeps Workspace and Administration open on every plan.

**Organisations add their own roles.** `tenant_roles`, `tenant_role_permissions` and `user_tenant_roles` sit beside the platform's `roles`, which stays a Super Admin master. `loadActor` takes the union of a user's platform and organisation roles, joining on the organisation so a role can never count outside it. One `roles` array on users and invitations carries both kinds; `assertRoleCodes` accepts a code only if it is a platform role or one of the caller's organisation's, and `setUserAccess` files each into its table. Managing roles needs `users.manage`, and a change that would take that permission from the person making it is undone in the same transaction.

**Roles can be held for one company.** `user_entity_roles` gives a user a platform or organisation role in one company. Each permission has a `scope`: ORGANISATION permissions govern data the whole organisation shares (users, chart of accounts, exchange rates, billing, consolidation and the like) and are never granted per company; COMPANY ones are. The rule, in `companiesWith()`: a permission holds in the companies the user's organisation roles reach, plus the companies where a company role grants it. Organisation roles do not spread to a company the user can open only through a company role. `AuthGuard` sets `actor.entityIds` to exactly those companies for the route's permission, so `loadEntity`, `canAccessEntity` and every list filter apply it without change. Code that checks a permission itself uses `holdsIn` or `holdsAnywhere` rather than `actor.permissions`, which holds organisation-role permissions only. The web app's `can()` applies the same rule to the company being viewed.

**The deal pipeline is read from stage history.** Every time a deal enters a stage (creation, a direct move, an approved request) a row goes into `deal_stage_events`. `/v1/deals/pipeline` reads each deal's stage at any moment from those rows, so the period-end position, the prior period and the month-end trend all come from one rule. A stage's `win_probability` weights the pipeline unless the deal sets its own; win rate is deals in the `is_won` stage over all deals in a closed stage.

**Dashboards are arranged from a catalogue.** `dashboard_widgets` lists each dashboard's panels with wording, default width and order, and an optional permission. `dashboard_layouts` holds an ordered list of `{code, size}` per person, or for the organisation (`scope_key` `ORGANISATION`); the person's layout wins, then the organisation's, then the catalogue's defaults. A panel withdrawn or not permitted drops out of a saved layout when read. The page supplies one element per panel code to `DashboardGrid`; a new panel is a catalogue row and an element.

**Plans and actuals share one set of profit rules.** `/v1/planning/measures` turns per-section amounts for any series (actuals, a budget, a forecast) into revenue, gross profit, operating expenses, EBITDA and net income with the same `profit_measures` the income statement uses, and compares actual with plan only for months that have both. Actuals are complete up to the current month, so a month with no postings counts as zero; a budget month with no lines is not planned, which is not the same. FP&A reads it through `GET /planning/fpa`. Which measures and panels FP&A shows is `fpa_views`, chosen per role in `role_fpa_views` and per person in `user_fpa_views`.

**Approval rules are a delegation of authority.** Rules give a threshold and a role (platform or the organisation's own). For a journal, the tier that applies is the highest threshold its total reaches; the roles of that tier and of every higher tier may approve, and those of lower tiers may not. The approver must hold the role in the journal's company (`rolesIn`: organisation roles where their access reaches, plus company roles there). This sits on top of maker-checker, which is checked first.

**Update schemas drop defaults.** Build an update schema with `patchOf(CreateSchema)`, never `.partial()`: zod keeps defaults inside `.partial()`, so a field the request leaves out would arrive as its default and overwrite the stored value.

**Plan limits come from one registry.** `PLAN_LIMITS` in `billing-rules.ts` lists each limit once: the `plans` column holding it (NULL is unlimited), the API field that sets it, the create routes `PlatformGate` checks it on, and how usage is counted. Plan forms, usage meters, the limit check and the operator's plan editor all iterate it, and `plan_limit_kinds` holds the wording. The imports limit is checked inside the import services instead of by path, because connector syncs import through the same code. Adding a limit is a column, a wording row and one registry entry.

**Subscription state is derived.** `lifecycle()` in `billing-rules.ts` works out the state shown to organisations and operators from what is stored: suspension, the subscription's status, its trial, renewal, grace and cancellation dates, and whether a checkout is open. Nothing stores the derived state, so it cannot disagree with its dates. `lapsed()` decides when plan limits apply and agrees with it. Scheduled cancellation is the one fact added for it (`cancel_at`); a successful payment clears it.

**Operators have roles.** Every Super Admin route carries `@OperatorArea(...)`, and `OperatorGuard` checks it against `operator_role_areas` on each request: viewing needs the area granted, any change needs it granted with `can_manage`. A route with no area is open to `SUPER_ADMIN` only, and a test fails if any operator route lacks one. The roles are Super Admin, Support Admin, Billing Admin and Security Admin. Grants are set by migration, not as a master, so an operator who can edit masters cannot widen their own access. Only a Super Admin manages operators, and nobody can change their own role or switch themselves off. A new area needs a `SUPER_ADMIN` grant in the same migration.

**Operators see metadata, never ledgers.** The two panels link through plans, overrides, announcements, support requests and masters. No operator route selects journal, document or balance content, and an operator session is not accepted by any tenant route.

**The copilot can only read.** `CopilotService.tools` is the whole tool list, each runs with the signed-in user's own actor, and the entity comes from the conversation rather than from the model. Tool results are marked as data in the system prompt. Figures in an answer that match no tool output are stored and shown as unverified.

**Financial models are one screen.** A model type is a row in `model_kinds` holding its form as JSON and the name of its engine function, and every engine model returns the same shape of summary, tables, range and warnings. Saved versions cannot change.

## Stored secrets

Authenticator secrets, OIDC client secrets and connector credentials are sealed with AES-256-GCM under `DATA_ENCRYPTION_KEY`, which is separate from `JWT_SECRET` so either can be rotated alone. Each value carries the id of its key (`v2.<id>.…`), so older keys listed in `DATA_ENCRYPTION_KEYS_PREVIOUS` still open what they sealed; `npm run keys:rotate` re-seals everything under the current key in one transaction and records it in the platform audit log. Values from before the key existed have no id and open with the old key derived from `JWT_SECRET`. `SEALED_COLUMNS` in `platform/crypto.ts` lists every sealed column; a new one must be added there.

## Writing migrations

The next migration is 042. New modules take numbers from 015 up, because a fresh install applies files in name order and each module registers its tables as masters. 010-012 stay unused.

Migrations are not transactional, because the database cannot roll back schema changes, and the immutability triggers apply to them too. A backfill touching posted rows must lift the trigger and restore it in the same file. Test databases start empty, so rehearse every migration on a copy of a database with data before applying it to a real one.

## Reporting without year-end closing entries

Balance-sheet accounts accumulate from the beginning of time. Profit and loss accounts are treated as cumulative too, and the engine presents them as "Accumulated results" in equity, so the balance sheet balances without a closing journal. The trial balance opens P&L accounts at the fiscal year start and shows earlier results on one synthetic row. A formal year-end close that moves results to retained earnings is not built.

The cash flow statement uses the indirect method. Each account has a `cash_flow_tag`; the statement reports an explicit reconciliation against actual cash movement rather than assuming it ties. Accounts with posted entries cannot be reclassified, because that would silently restate history.

## Design system

Tokens are in `apps/web/src/app/globals.css`, components in `apps/web/src/components/ui.tsx`.

The palette is the master prompt's (section 10.2): navy `#163A5F`, blue `#2563EB`, background `#F7F9FC`, text `#172B4D` and `#64748B`, border `#E2E8F0`, success `#15803D`, warning `#B45309`, error `#B91C1C`. Each status colour also has a lighter fill for bars and dots and a soft tint for backgrounds. Tertiary text is `#6B7A90` because `#94A3B8` falls below 4.5:1 on white at small sizes. Chart series use blue, teal and purple (`#2563EB`, `#0D9488`, `#9333EA`), checked with a colour-vision validator. Green and red are reserved for financial polarity.

Charts load on demand from a tree-shaken ECharts build. Each has a text summary for screen readers and a table view. Bars and areas keep a zero baseline.

Libraries in the brief that are deliberately absent so far: TanStack Table (plain server-paginated tables have been sufficient), shadcn/ui, React Hook Form with Zod on the client, and Storybook.
