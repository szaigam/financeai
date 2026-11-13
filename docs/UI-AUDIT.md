# UI/UX audit: financial modules (Milestone 1)

Milestone 1 of the enterprise UI/UX brief, written on 2026-11-13. It inventories every page in the app: what each page calls, what it draws, and where it shows figures that did not come from the engine. Milestones 2–12 build on this.

The scan behind the inventory follows each page and its local imports two levels deep. It checks API calls, chart components, loading, error and empty states, and patterns that suggest fabricated or recalculated figures. Each pattern hit was then checked by hand.

## 1. What is already in place

| Brief requirement | State | Where |
|---|---|---|
| Colour system (§3) | In place. Positive, negative and warning use darker shades than the brief (#15803d, #b91c1c, #b45309) for WCAG AA contrast on white; the brief's brighter values fail AA for text. | `app/globals.css` (`@theme`) |
| Inter, tabular numerals | In place | `globals.css`, `.tabular` |
| Chart library | Apache ECharts 6 (`echarts-for-react`). The brief allows extending the existing library, so no Recharts is added. | `components/chart.tsx`, `components/charts/*` |
| Data-driven navigation (§4A) | 122 entries in 11 groups from the `modules` table, which also drives plan entitlements | `modules`, `lib/routes.ts`, `components/shell.tsx` |
| Global company and period (§4B) | One workspace context, shared by every page | `lib/context.tsx` (`useWorkspace`) |
| Loading and error states (§24) | Every page that loads data has both | scan |
| Formula registry and dependency graph (§22) | 87 formula definitions with versions, 290 dependency edges, a trace endpoint, conflicts | `modules/formulas`, migration 082 |
| Reporting scale (§21) | Stored per company: units, thousands or millions | `entity_financial_assumptions.reporting_scale` |
| Missing-data reasons | Ratios carry NOT_AVAILABLE with a reason; findings cite figures and periods | ratio report (`/analysis/ratios`) |

## 2. Defects found

| # | Defect | Where | Effect |
|---|---|---|---|
| U1 | The revenue flow (Sankey) puts 1,000 in place of a missing revenue figure. It recalculates gross profit, EBITDA, EBIT and net income in React when they are missing. It forces every flow to at least 1. | `components/overview/performance-analytics.tsx` 166–203 | A loss shows as a positive "Net Profit" flow. Missing costs show as thin bands. The figures are not the engine's. |
| U2 | The ratio cards carry their own formula text for six ratios, duplicating `ratio_definitions.formula`. | `components/ratios/ratio-kpi-grid.tsx` 91–141 | The cards can disagree with the engine and the register. |
| U3 | A deal with no stated probability is shown at 50%. | `app/(app)/deals/[id]/page.tsx` 123 | An assumed figure is presented as the deal's own. |
| U4 | LBO cash conversion, peer net margin and the treasury portfolio return are calculated in React. | `lbo-dashboard.tsx` 277, `peers-dashboard.tsx` 405, `treasury/[view]/page.tsx` 1137 | These are three calculations outside the engine, with no formula or trace. |
| U5 | Eight active ratios have no registry formula: two under different names (`roa`, `roe`) and six missing altogether. | `ratio_definitions` and `financial_formula_definitions` | Those ratios cannot be traced to a registry formula. |
| U6 | No calculation run has ever been recorded. | `financial_calculation_runs` holds 0 rows | Trace history and the "last calculated" time are empty everywhere. |
| U7 | The reporting scale covers units, thousands and millions only, and figures do not use it. | `admin/entities`, `lib/api.ts` (`formatMoney`) | Lakhs, crores and billions are missing. A company set to "thousands" still sees full units. |
| U8 | Ratios report one basis at a time. Phase 2 added a basis switch (`?basis=` default, closing or average, with the company setting as default), but the register could not show both bases side by side. | ratio report | Partly misses brief §9 (comparison table with both bases). |
| U10 | The "AI Financial Ratio Analyst" was not AI. Rules in React with fixed thresholds (gross margin above 40% counted as "healthy") gave strengths and risks. It invented text when nothing qualified ("maintained within baseline historical bands"), gave the same causes whatever the data ("driven by either higher short-term payables or reduced liquid cash"), and labelled it "Authenticated Finding". | `components/ratios/ratio-ai-analyst.tsx` | Invented commentary presented as fact. |
| U11 | The ratio cards showed fixed "benchmarks" (`> 40.0%`, `> 15.0%`) as if they were standards, and labelled every company "Ind AS / IFRS". The ratio drawer said "Authenticated from Posted Ledger" for every ratio, including not-available and assumed ones. | `ratio-kpi-grid.tsx`, `ratio-detail-drawer.tsx` | Invented targets and false assurance. |
| U9 | Display shares are calculated in components (bar widths, % of a total). | treasury, LBO, peers, command centre | These are presentation, not accounting, so acceptable. Listed so they are not mistaken for engine figures. |

## 3. Gaps against the brief, by milestone

| Milestone | Gap |
|---|---|
| 2: Design system | One formatter for every unit and scale (currency, lakhs and crores, %, ×, days, per share). A data-source label (Actual, Derived, Assumed, Forecast, Estimated, Missing, Not available) used everywhere. |
| 3: Global context | Comparison period and calculation basis are kept per page (props, local state), not shared. Reporting scale is not in the context. There is no calculation run or data version. |
| 4: Visualisation library | Charts exist per page (ECharts). There is no common data contract `{metric_id, value, unit, source_type, formula_id}`, and there are no shared tornado, bullet or heatmap components. |
| 5–9: Pages | Covered page by page in the inventory below. The overview, ratios, working capital, scores, FP&A, treasury and corporate pages were changed by the Phase 2 session and are the first to redesign. |
| 10: Traceability | The ratio detail drawer shows the engine's formula and inputs, but not the registry formula, its version, or upstream and downstream metrics. |
| 4A: Navigation | The brief regroups the menu (Dashboard, Accounting, Financial Analysis, FP&A, Treasury, Corporate Finance, Investment Banking, Risk & Compliance, Reports & BI, Administration). The menu is data, so this is a migration of `modules` plus the navigation tests. Existing addresses stay. |

## 4. Order of work

1. Foundation: the formatter with scale, data-source labels, the trace drawer on the registry, the ratio-to-registry link, and fixes for U1–U5 and U7.
2. Shared context: comparison period, calculation basis and reporting scale.
3. Engine: closing and average values for every balance-based ratio (U8), and calculation runs recorded on each report (U6).
4. Pages, in the brief's milestone order (5 to 9), each against the inventory.
5. Navigation regrouping, then full verification and a browser pass (milestones 11 and 12).

## 5. Page inventory

Own API calls exclude shared ones (context, periods, exchange-rate lookup, account and notifications). The charts column lists chart components found within two import levels of the page.

| Route | API calls (own) | Charts drawn |
|---|---|---|
| `/account` | `/security/mfa/confirm`, `/security/mfa/disable`, `/security/mfa/enrol`, `/security/mfa/recovery-codes`, `/security/password` and 3 more | — |
| `/accounts/banking` | `/accounts`, `/bank-accounts`, `/bank-accounts/`, `/bank-lines/` | — |
| `/accounts/chart` | `/accounts`, `/accounts/` | — |
| `/accounts/close` | `/analysis/working-capital`, `/periods/generate`, `/reports/trial-balance`, `/statement-imports/onboard` | — |
| `/accounts/close-checklist` | `/assurance/close`, `/assurance/close/substantiation`, `/assurance/close/substantiation/`, `/assurance/close/tasks/` | — |
| `/accounts/collections` | `/collections`, `/collections/reminders`, `/collections/write-offs`, `/collections/write-offs/` | — |
| `/accounts/consolidated-statements` | `/accounts`, `/consolidation/adjustments`, `/consolidation/adjustments/`, `/consolidation/groups`, `/consolidation/report` | — |
| `/accounts/currency-revaluation` | `/consolidation/groups`, `/consolidation/report`, `/consolidation/revaluations`, `/consolidation/revaluations/preview` | — |
| `/accounts/expenses` | `/bank-accounts`, `/expenses`, `/expenses/`, `/expenses/categories`, `/expenses/categories/` | — |
| `/accounts/fixed-assets` | `/accounts`, `/assets`, `/assets/`, `/assets/classes`, `/assets/reconciliation` and 3 more | — |
| `/accounts/intercompany` | `/accounts`, `/consolidation/groups`, `/consolidation/groups/`, `/consolidation/report`, `/consolidation/transactions` and 1 more | — |
| `/accounts/inventory` | `/accounts`, `/inventory/documents`, `/inventory/items`, `/inventory/items/`, `/inventory/reconciliation` and 2 more | — |
| `/accounts/journals` | `/journals`, `/statement-imports/onboard` | — |
| `/accounts/journals/[id]` | `/journals/`, `/statement-imports/onboard`, `/workflows/instances/`, `/workflows/journals/` | — |
| `/accounts/journals/[id]/edit` | `/accounts`, `/dimensions`, `/journals`, `/journals/`, `/journals/preview` | — |
| `/accounts/journals/new` | `/accounts`, `/dimensions`, `/journals`, `/journals/`, `/journals/preview` | — |
| `/accounts/ledger` | `/accounts`, `/accounts/`, `/dimensions`, `/journals/`, `/ledger` | — |
| `/accounts/overview` | `/journals`, `/reports/overview`, `/reports/trial-balance`, `/statement-imports/onboard`, `/workspace/overview` | — |
| `/accounts/payables` | `/accounts`, `/bank-accounts`, `/inventory/items`, `/inventory/warehouses`, `/subledger/` and 8 more | — |
| `/accounts/payroll` | `/accounts`, `/bank-accounts`, `/payroll/employees`, `/payroll/employees/`, `/payroll/final-settlements` and 5 more | — |
| `/accounts/projects` | `/projects`, `/projects/`, `/projects/allocations`, `/projects/cost-classes`, `/projects/options` and 2 more | — |
| `/accounts/purchase-orders` | `/accounts`, `/purchasing/duplicates`, `/purchasing/orders`, `/purchasing/orders/`, `/subledger/AP/parties` | — |
| `/accounts/receivables` | `/accounts`, `/bank-accounts`, `/inventory/items`, `/inventory/warehouses`, `/subledger/` and 8 more | — |
| `/accounts/recurring-journals` | `/accounts`, `/assurance/obligations`, `/assurance/recurring`, `/assurance/recurring/` | — |
| `/accounts/statements` | `/accounts`, `/accounts/`, `/ledger/adjust-balance`, `/reports/` | — |
| `/accounts/tax` | `/tax/calendar`, `/tax/codes`, `/tax/codes/`, `/tax/forms`, `/tax/forms/` and 7 more | — |
| `/accounts/trial-balance` | `/accounts`, `/accounts/`, `/ledger/adjust-balance`, `/reports/trial-balance` | — |
| `/accounts/upload` | `/accounts`, `/analysis/ratios`, `/reports/balance-sheet`, `/reports/income-statement`, `/statement-imports` and 3 more | — |
| `/activity` | `/statement-imports/onboard`, `/workspace/activity` | — |
| `/admin/audit` | `/audit`, `/statement-imports/onboard` | — |
| `/admin/billing` | `/org/billing`, `/org/billing/cancellation`, `/org/billing/cancellation/withdraw`, `/org/billing/change-requests`, `/org/billing/change-requests/` and 7 more | — |
| `/admin/dimensions` | `/dimensions`, `/dimensions/`, `/statement-imports/onboard` | — |
| `/admin/entities` | `/companies/`, `/statement-imports/onboard` | — |
| `/admin/exchange-rates` | `/exchange-rates`, `/statement-imports/onboard` | — |
| `/admin/formulas` | `/formulas`, `/formulas/`, `/formulas/compare`, `/formulas/conflicts`, `/formulas/dag` and 5 more | — |
| `/admin/imports` | none | — |
| `/admin/integrations` | `/org/integrations` | — |
| `/admin/organisation` | `/org/settings`, `/security/invitations`, `/security/invitations/`, `/security/oidc/providers`, `/security/oidc/providers/` and 1 more | — |
| `/admin/roles` | `/roles/`, `/statement-imports/onboard` | — |
| `/admin/standards` | `/org/standards` | — |
| `/admin/users` | `/statement-imports/onboard`, `/users`, `/users/` | — |
| `/analysis/[view]` | `/analysis/`, `/analysis/kpi-scorecard`, `/analysis/ratios`, `/analysis/scores`, `/analysis/working-capital` and 10 more | GaugeChart, RadarChart, WaterfallChart, Chart, TreemapChart, TornadoChart, HeatmapChart, SankeyChart, echarts-direct |
| `/anomalies` | `/anomalies/benford`, `/anomalies/journals`, `/anomalies/reviews/`, `/anomalies/statement-movements`, `/statement-imports/onboard` | Chart |
| `/assets` | `/accounts`, `/assets`, `/assets/`, `/assets/classes`, `/assets/reconciliation` and 4 more | — |
| `/audit` | `/assurance/audit-materiality`, `/assurance/engagements`, `/assurance/engagements/options`, `/assurance/evidence`, `/statement-imports/onboard` | — |
| `/audit/[id]` | `/assurance/engagements/`, `/assurance/engagements/options`, `/assurance/findings/`, `/statement-imports/onboard` | — |
| `/audit/close` | `/assurance/close`, `/assurance/close/substantiation`, `/assurance/close/substantiation/`, `/assurance/close/tasks/`, `/statement-imports/onboard` | — |
| `/audit/recurring` | `/accounts`, `/assurance/obligations`, `/assurance/recurring`, `/assurance/recurring/`, `/statement-imports/onboard` | — |
| `/automation` | `/automation`, `/automation/approval-rules`, `/automation/approval-rules/`, `/automation/exceptions/`, `/automation/rules` and 3 more | — |
| `/banking` | `/accounts`, `/bank-accounts`, `/bank-accounts/`, `/bank-lines/`, `/statement-imports/onboard` | — |
| `/clients` | `/clients`, `/companies/`, `/companies/options`, `/company-deletion-jobs/`, `/users` | FileBarChart |
| `/clients/[id]` | `/companies/`, `/companies/options`, `/company-deletion-jobs/`, `/users` | — |
| `/collections` | `/collections`, `/collections/reminders`, `/collections/write-offs`, `/collections/write-offs/`, `/statement-imports/onboard` | — |
| `/compliance` | `/assurance/obligations`, `/assurance/obligations/`, `/assurance/schedule-iii`, `/statement-imports/onboard` | — |
| `/consolidation` | `/accounts`, `/consolidation/groups`, `/consolidation/groups/`, `/consolidation/report`, `/consolidation/transactions` and 1 more | — |
| `/consolidation/revaluation` | `/consolidation/groups`, `/consolidation/report`, `/consolidation/revaluations`, `/consolidation/revaluations/preview` | — |
| `/consolidation/statements` | `/accounts`, `/consolidation/adjustments`, `/consolidation/adjustments/`, `/consolidation/groups`, `/consolidation/report` | — |
| `/copilot` | `/copilot/ask`, `/copilot/conversations`, `/copilot/conversations/`, `/copilot/options`, `/statement-imports/onboard` | — |
| `/corporate` | `/corporate/kinds`, `/corporate/models`, `/corporate/models/bootstrap`, `/statement-imports/onboard` | — |
| `/corporate/[kind]` | `/corporate/calculate`, `/corporate/kinds`, `/corporate/models`, `/corporate/models/`, `/deals` | Chart, Donut |
| `/corporate/capital-structure` | `/corporate/capital-structure`, `/statement-imports/onboard` | — |
| `/corporate/football-field` | `/corporate/valuation-summary`, `/corporate/valuation-weights`, `/deals`, `/statement-imports/onboard` | Chart |
| `/deals` | `/deals`, `/deals/options`, `/deals/pipeline`, `/statement-imports/onboard` | Chart, Donut |
| `/deals/[id]` | `/deals/`, `/deals/options`, `/deals/requests/`, `/deals/tasks/`, `/statement-imports/onboard` | PieChart |
| `/deals/diligence` | `/deals`, `/deals/`, `/deals/findings/`, `/statement-imports/onboard` | Donut |
| `/expenses` | `/bank-accounts`, `/expenses`, `/expenses/`, `/expenses/categories`, `/expenses/categories/` and 1 more | — |
| `/forecasting` | `/corporate/calculate`, `/corporate/kinds`, `/corporate/models`, `/corporate/models/`, `/deals` | Chart, Donut |
| `/forecasting/cash` | `/corporate/calculate`, `/corporate/kinds`, `/corporate/models`, `/corporate/models/`, `/deals` | Chart, Donut |
| `/integrations` | `/connections/catalog`, `/statement-imports/onboard` | — |
| `/integrations/[slug]` | `/connections`, `/connections/`, `/connections/catalog`, `/connections/runs/`, `/org/imports` and 1 more | — |
| `/integrations/pdf` | `/connections/catalog`, `/statement-imports`, `/statement-imports/`, `/statement-imports/onboard`, `/statement-imports/options` | — |
| `/inventory` | `/accounts`, `/inventory/documents`, `/inventory/items`, `/inventory/items/`, `/inventory/reconciliation` and 3 more | — |
| `/ledgers/[ledger]` | `/accounts`, `/bank-accounts`, `/inventory/items`, `/inventory/warehouses`, `/subledger/` and 8 more | — |
| `/notifications` | `/statement-imports/onboard`, `/workspace/notifications`, `/workspace/notifications/read` | — |
| `/overview` | `/analysis/scores`, `/assurance/close`, `/assurance/obligations`, `/planning/fpa`, `/reports/dashboard` and 7 more | Chart, FileBarChart, TreemapChart, WaterfallChart, TornadoChart, HeatmapChart, SankeyChart, RadarChart |
| `/payroll` | `/accounts`, `/bank-accounts`, `/payroll/employees`, `/payroll/employees/`, `/payroll/final-settlements` and 5 more | — |
| `/pitchbooks` | `/deals`, `/pitchbooks`, `/statement-imports/onboard` | — |
| `/pitchbooks/[id]` | `/corporate/calculate`, `/corporate/models`, `/corporate/models/`, `/pitchbooks/`, `/pitchbooks/options` and 1 more | — |
| `/planning` | `/planning/versions`, `/statement-imports/onboard` | — |
| `/planning/[view]` | `/planning/fpa`, `/planning/fpa/afn-growth`, `/planning/fpa/bootstrap-forecast`, `/planning/fpa/flexed-bridge`, `/planning/fpa/scenario-suite` and 8 more | BudgetVarianceChart, Chart |
| `/planning/budgets` | `/planning/versions`, `/planning/versions/`, `/statement-imports/onboard` | — |
| `/planning/budgets/[id]` | `/accounts`, `/planning/assumptions/`, `/planning/drivers/`, `/planning/reference`, `/planning/versions/` and 1 more | — |
| `/projects` | `/projects`, `/projects/`, `/projects/allocations`, `/projects/cost-classes`, `/projects/options` and 2 more | — |
| `/purchasing` | `/accounts`, `/purchasing/duplicates`, `/purchasing/orders`, `/purchasing/orders/`, `/statement-imports/onboard` and 1 more | — |
| `/reports` | `/report-builder/definitions`, `/report-builder/definitions/`, `/report-builder/packs`, `/report-builder/packs/`, `/report-builder/schedules` and 4 more | — |
| `/risk` | `/risk/register`, `/risk/register/`, `/statement-imports/onboard` | — |
| `/risk-compliance/regulatory` | `/assurance/obligations`, `/assurance/obligations/`, `/assurance/schedule-iii` | — |
| `/risk/credit` | `/risk/credit`, `/risk/credit/allowance`, `/risk/credit/rates`, `/statement-imports/onboard` | — |
| `/risk/operational` | `/risk/events`, `/risk/events/`, `/statement-imports/onboard` | — |
| `/support` | `/org/support`, `/org/support/`, `/statement-imports/onboard` | — |
| `/tasks` | `/journals`, `/statement-imports/onboard`, `/tasks`, `/tasks/`, `/tasks/options` and 1 more | — |
| `/tax` | `/statement-imports/onboard`, `/tax/calendar`, `/tax/codes`, `/tax/codes/`, `/tax/forms` and 8 more | — |
| `/treasury` | none | — |
| `/treasury/[view]` | `/statement-imports/onboard`, `/treasury/`, `/treasury/covenants`, `/treasury/covenants/test`, `/treasury/holdings` and 5 more | Chart |
| `/treasury/facilities` | `/statement-imports/onboard`, `/treasury/facilities`, `/treasury/options` | — |
| `/treasury/facilities/[id]` | `/bank-accounts`, `/statement-imports/onboard`, `/treasury/facilities/` | — |

## 6. Progress

| Item | State | How |
|---|---|---|
| U1 | Done | The revenue flow uses only the engine's figures. A missing figure, loss or negative step is explained, and zero flows are left out. |
| U2, U11 | Done | Cards take the formula from the ratio report and the benchmark from the company's own KPI targets (`kpi_targets`, none until set). The standard is the company's own. The drawer shows each ratio's real source. |
| U3 | Done | A deal with no probability shows "Not set". |
| U5 | 34 of 40 | `ratio_definitions.formula_id` links each ratio to its registry formula (migration 083). Six ratios have no registry formula yet, and their drawer says so. |
| U7 | Foundation | `reporting_scales` (units, thousands, lakhs, millions, crores, billions) is served in the context. `lib/financial-format.ts` formats amounts in the company's scale and ratios in their unit. So far it is applied to the ratio register and the trace drawer; other pages follow page by page. |
| U8 | Done | Every ratio row carries `value_closing` and `value_average` (null where an average does not apply), and the register shows both columns. |
| U10 | Done | Replaced by an AI commentary panel that asks the copilot. Answers are labelled AI commentary, name the provider and the tools read, and flag figures no tool returned. Calculated findings stay in their own panel. |
| Traceability (§22) | Ratios | `CalculationTraceDrawer` shows the result on both bases, the engine formula and inputs, the registry formula with its version and policies, upstream and downstream formulas, and the latest recorded run. |
| Data-source labels (§21) | Component | `DataSourceBadge`: Actual, Derived, Assumed, Forecast, Estimated, Missing input, Not available. Used in the register and the drawer. |
| U4 | Done | The engine now gives LBO cash generated and FCF conversion, peer net margin (none where net income is missing, not 0%), and the holdings gain and return on valued holdings only. Unvalued holdings were counted at cost; they are now left out and said so. |
| U6 | Done | `CalculationRunStatus` shows when the registry last calculated the company and period, and its Recalculate button records a real run (`POST /formulas/execute`) and refreshes the page. Runs are also recorded when statements post or assumptions change. It is on the ratios page and goes into every redesigned page's header. |
| U9 | Accepted | Display shares (bar widths, % of a total) stay in components as presentation. |
| U12 (found on the overview) | Done | "Finance & Accounts Insights" compared the last month with the month before but named the year comparison, so it said "no movement of 5% or more" while revenue was up 38%. Observations now come from the overview's own current and comparative ranges, the same ones its cards show. |
| U13 | Done | The overview derived a prior-year operating cash flow (−3,750 for ABC Demo) from the first uploaded balance sheet. It is now left out, with the same rule as the ratios. The cash bridge no longer fails on it. |
| U14 | Done | The runway averaged monthly cash changes, which for annual statements means a year's change counted as one month. It now reports that annual data has no monthly burn rate. |
| U15 | Done | Annual statements drawn as months (eleven empty months, then a spike): the trend opens on years for such companies and says why. The overview loads three financial years for this, and the KPI and ratio sparklines plot years. |
| Shared context (Milestone 3) | Done | Range, comparison and ratio basis are in the workspace context, set by `ReportControls`, and kept across pages. The statement reports accept the twelve months to the period end. |

