# Navigation and routes

The user panel after restructuring: eleven modules, one address per page in a module namespace, and old addresses redirecting to the new ones. Menu items are rows of the `modules` table. Where each address is served is set in one place, the route registry `apps/web/src/lib/routes.ts`.

## Final hierarchy, access and validation

Checked in a browser against the running application: every item below opened a page at its own address (104 of 104), with no server or page errors.

| Module | Page | Address | Permission | Plan | API paths it owns | Checked |
|---|---|---|---|---|---|---|
| Workspace | Overview | `/workspace/overview` | reports.read | Every plan | — | Opens |
| Workspace | Client Companies | `/workspace/clients` | ledger.read | Every plan | — | Opens |
| Workspace | My Tasks | `/workspace/tasks` | ledger.read | Every plan | — | Opens |
| Workspace | Notifications | `/workspace/notifications` | (signed in) | Every plan | — | Opens |
| Workspace | Recent Activity | `/workspace/activity` | (signed in) | Every plan | — | Opens |
| Workspace | My Account | `/workspace/account` | (signed in) | Every plan | — | Opens |
| Workspace | Support | `/workspace/support` | (signed in) | Every plan | — | Opens |
| Accounts | Accounting Overview | `/accounts/overview` | ledger.read | Every plan | — | Opens |
| Accounts | Chart of Accounts | `/accounts/chart` | ledger.read | Every plan | — | Opens |
| Accounts | General Ledger | `/accounts/ledger` | ledger.read | Every plan | — | Opens |
| Accounts | Journal Entries | `/accounts/journals` | ledger.read | Every plan | — | Opens |
| Accounts | Trial Balance | `/accounts/trial-balance` | reports.read | Every plan | — | Opens |
| Accounts | Accounts Payable | `/accounts/payables` | ledger.read | Plan feature | `/api/subledger` | Opens |
| Accounts | Purchase Orders | `/accounts/purchase-orders` | ledger.read | Plan feature | `/api/purchasing` | Opens |
| Accounts | Accounts Receivable | `/accounts/receivables` | ledger.read | Plan feature | `/api/subledger` | Opens |
| Accounts | Collections & Bad Debts | `/accounts/collections` | ledger.read | Plan feature | `/api/collections` | Opens |
| Accounts | Banking & Reconciliation | `/accounts/banking` | ledger.read | Plan feature | `/api/bank-accounts` `/api/bank-lines` | Opens |
| Accounts | Fixed Assets | `/accounts/fixed-assets` | ledger.read | Plan feature | `/api/assets` | Opens |
| Accounts | Inventory & Costing | `/accounts/inventory` | ledger.read | Plan feature | `/api/inventory` | Opens |
| Accounts | Expenses | `/accounts/expenses` | expenses.submit | Plan feature | `/api/expenses` | Opens |
| Accounts | Tax Management | `/accounts/tax` | ledger.read | Plan feature | `/api/tax` | Opens |
| Accounts | Intercompany | `/accounts/intercompany` | ledger.read | Plan feature | `/api/consolidation` | Opens |
| Accounts | Currency Revaluation | `/accounts/currency-revaluation` | reports.read | Plan feature | `/api/consolidation` | Opens |
| Accounts | Consolidated Statements | `/accounts/consolidated-statements` | reports.read | Plan feature | `/api/consolidation` | Opens |
| Accounts | Project Accounting | `/accounts/projects` | ledger.read | Plan feature | `/api/projects` | Opens |
| Accounts | Payroll | `/accounts/payroll` | payroll.read | Plan feature | `/api/payroll` | Opens |
| Accounts | Financial Close | `/accounts/close` | ledger.read | Every plan | — | Opens |
| Accounts | Close Checklist | `/accounts/close-checklist` | assurance.read | Plan feature | `/api/assurance/close` | Opens |
| Accounts | Recurring Journals | `/accounts/recurring-journals` | assurance.read | Plan feature | `/api/assurance/recurring` | Opens |
| Accounts | Financial Statements | `/accounts/statements` | reports.read | Every plan | — | Opens |
| Finance | Finance Overview | `/finance/overview` | reports.read | Plan feature | `/api/analysis` | Opens |
| Finance | Financial Analysis | `/finance/analysis` | reports.read | Plan feature | `/api/analysis` | Opens |
| Finance | FP&A | `/finance/fpa` | planning.read | Plan feature | `/api/planning` | Opens |
| Finance | Budgeting | `/finance/budgets` | planning.read | Plan feature | `/api/planning` | Opens |
| Finance | Financial Forecasting | `/finance/forecasts` | planning.read | Plan feature | `/api/planning` | Opens |
| Finance | Cash Flow Forecasting | `/finance/cash-flow-forecast` | reports.read | Plan feature | `/api/treasury` | Opens |
| Finance | Working Capital | `/finance/working-capital` | reports.read | Plan feature | `/api/analysis` | Opens |
| Finance | Treasury | `/finance/treasury` | reports.read | Plan feature | `/api/treasury` | Opens |
| Finance | Financial Ratios | `/finance/ratios` | reports.read | Plan feature | `/api/analysis` | Opens |
| Finance | Financial Planning | `/finance/planning` | planning.read | Plan feature | `/api/planning` | Opens |
| Finance | Scenario Analysis | `/finance/scenarios` | planning.read | Plan feature | `/api/planning` | Opens |
| Corporate Finance | Corporate Finance Overview | `/corporate-finance` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Corporate Finance | Capital Structure | `/corporate-finance/capital-structure` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Corporate Finance | Capital Budgeting | `/corporate-finance/capital-budgeting` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Corporate Finance | WACC | `/corporate-finance/wacc` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Corporate Finance | Debt & Financing | `/corporate-finance/financing` | reports.read | Plan feature | `/api/treasury` | Opens |
| Corporate Finance | Investment Analysis | `/corporate-finance/investments` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Corporate Finance | Financial Modelling | `/corporate-finance/modelling` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Investment Banking | M&A | `/investment-banking/deals?view=mna` | deals.read | Plan feature | `/api/corporate` `/api/deals` | Opens |
| Investment Banking | Deal Management | `/investment-banking/deals` | deals.read | Plan feature | `/api/deals` | Opens |
| Investment Banking | Due Diligence | `/investment-banking/deals?view=diligence` | deals.read | Plan feature | `/api/deals` | Opens |
| Investment Banking | Valuation | `/investment-banking/valuation` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Investment Banking | DCF Analysis | `/investment-banking/dcf` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Investment Banking | Comparable Companies | `/investment-banking/comparables` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Investment Banking | Precedent Transactions | `/investment-banking/precedents` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Investment Banking | LBO Modelling | `/investment-banking/lbo` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Investment Banking | Merger Modelling | `/investment-banking/merger` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Investment Banking | Pitchbooks | `/investment-banking/pitchbooks` | deals.read | Plan feature | `/api/pitchbooks` | Opens |
| Investment Banking | Transaction Analysis | `/investment-banking/deals?view=closed` | deals.read | Plan feature | `/api/deals` | Opens |
| Risk & Compliance | Financial Risk | `/risk-compliance/financial-risk` | risk.read | Plan feature | `/api/risk` | Opens |
| Risk & Compliance | Credit Risk | `/risk-compliance/credit-risk` | risk.read | Plan feature | `/api/risk` | Opens |
| Risk & Compliance | Market Risk | `/risk-compliance/market-risk` | corporate.read | Plan feature | `/api/corporate` | Opens |
| Risk & Compliance | Liquidity Risk | `/risk-compliance/liquidity-risk` | reports.read | Plan feature | `/api/treasury` | Opens |
| Risk & Compliance | Operational Risk | `/risk-compliance/operational-risk` | risk.read | Plan feature | `/api/risk` | Opens |
| Risk & Compliance | Compliance | `/risk-compliance/compliance` | assurance.read | Plan feature | `/api/assurance/obligations` | Opens |
| Risk & Compliance | Audit Management | `/risk-compliance/audit` | assurance.read | Plan feature | `/api/assurance/engagements` `/api/assurance/evidence` `/api/assurance/findings` | Opens |
| Risk & Compliance | Regulatory Reporting | `/risk-compliance/compliance?view=regulatory` | assurance.read | Plan feature | `/api/assurance/obligations` | Opens |
| Analytics & Intelligence | Custom Reports & BI | `/analytics/reports` | reports.read | Plan feature | `/api/report-builder` | Opens |
| Analytics & Intelligence | Financial Analytics | `/analytics/reports?view=analytics` | reports.read | Plan feature | `/api/report-builder` | Opens |
| Analytics & Intelligence | KPI Monitoring | `/analytics/reports?view=kpi` | reports.read | Plan feature | `/api/report-builder` | Opens |
| Automation | Rules & Workflows | `/automation?view=rules` | automation.read | Plan feature | `/api/automation` | Opens |
| Automation | Scheduled Jobs & History | `/automation?view=jobs` | automation.read | Plan feature | `/api/automation` | Opens |
| Automation | Approval Workflows | `/automation?view=approvals` | automation.read | Plan feature | `/api/automation` | Opens |
| Automation | Exception Management | `/automation?view=exceptions` | automation.read | Plan feature | `/api/automation` | Opens |
| Integrations & Data | Connections & Sync | `/integrations` | integrations.read | Every plan | — | Opens |
| Integrations & Data | Statement Upload | `/integrations/statements` | statements.import | Plan feature | `/api/statement-imports` | Opens |
| Integrations & Data | Excel / CSV | `/integrations/files` | imports.manage | Every plan | — | Opens |
| Integrations & Data | PDF Documents | `/integrations/pdf` | statements.import | Every plan | — | Opens |
| Integrations & Data | Zoho Books | `/integrations/zoho-books` | integrations.read | Plan feature | — | Opens |
| Integrations & Data | Tally | `/integrations/tally` | integrations.read | Plan feature | — | Opens |
| Integrations & Data | SAP | `/integrations/sap` | integrations.read | Plan feature | — | Opens |
| Integrations & Data | Google Sheets | `/integrations/google-sheets` | integrations.read | Plan feature | — | Opens |
| Integrations & Data | Power BI | `/integrations/power-bi` | integrations.read | Plan feature | — | Opens |
| Integrations & Data | Market Data | `/integrations/market-data` | integrations.read | Plan feature | — | Opens |
| AI Financial Copilot | AI CFO | `/ai-copilot?persona=cfo` | copilot.use | Plan feature | `/api/copilot` | Opens |
| AI Financial Copilot | AI Accountant | `/ai-copilot?persona=accountant` | copilot.use | Plan feature | `/api/copilot` | Opens |
| AI Financial Copilot | AI Financial Analyst | `/ai-copilot?persona=analyst` | copilot.use | Plan feature | `/api/copilot` | Opens |
| AI Financial Copilot | AI FP&A Assistant | `/ai-copilot?persona=fpa` | copilot.use | Plan feature | `/api/copilot` | Opens |
| AI Financial Copilot | AI Auditor | `/ai-copilot?persona=auditor` | copilot.use | Plan feature | `/api/copilot` | Opens |
| AI Financial Copilot | AI Tax Assistant | `/ai-copilot?persona=tax` | copilot.use | Plan feature | `/api/copilot` | Opens |
| AI Financial Copilot | AI Treasury Assistant | `/ai-copilot?persona=treasury` | copilot.use | Plan feature | `/api/copilot` | Opens |
| AI Financial Copilot | AI Valuation Assistant | `/ai-copilot?persona=valuation` | copilot.use | Plan feature | `/api/copilot` | Opens |
| AI Financial Copilot | AI Investment Banking Assistant | `/ai-copilot?persona=banking` | copilot.use | Plan feature | `/api/copilot` | Opens |
| Administration | Organisation Settings | `/administration/organisation` | org.manage | Every plan | — | Opens |
| Administration | Entity Management | `/administration/entities` | entities.manage | Every plan | — | Opens |
| Administration | Users & Permissions | `/administration/users` | users.manage | Every plan | — | Opens |
| Administration | Roles & Access | `/administration/roles` | users.manage | Every plan | — | Opens |
| Administration | Dimensions | `/administration/dimensions` | ledger.read | Every plan | — | Opens |
| Administration | Exchange Rates | `/administration/exchange-rates` | ledger.read | Every plan | — | Opens |
| Administration | Platform Services | `/administration/integrations` | integrations.read | Every plan | — | Opens |
| Administration | Formula Management | `/administration/formulas` | formulas.read | Every plan | — | Opens |
| Administration | Standards & Jurisdictions | `/administration/standards` | standards.manage | Every plan | — | Opens |
| Administration | Subscription & Billing | `/administration/billing` | billing.manage | Every plan | — | Opens |
| Administration | Security & Audit | `/administration/audit` | audit.read | Every plan | — | Opens |

## Old to new addresses

Each new address is served by the page that used to live at the old one, through a rewrite, so no page is duplicated. The old address redirects to the new one and keeps its query string, so bookmarks and links keep working. 24 of 24 sampled old addresses were checked in a browser and redirected correctly.

| New address | Served by (old address) |
|---|---|
| `/workspace/overview` | `/overview` |
| `/workspace/tasks` | `/tasks` |
| `/workspace/clients` | `/clients` |
| `/workspace/notifications` | `/notifications` |
| `/workspace/activity` | `/activity` |
| `/workspace/account` | `/account` |
| `/workspace/support` | `/support` |
| `/accounts/payables` | `/ledgers/ap` |
| `/accounts/receivables` | `/ledgers/ar` |
| `/accounts/purchase-orders` | `/purchasing` |
| `/accounts/collections` | `/collections` |
| `/accounts/banking` | `/banking` |
| `/accounts/fixed-assets` | `/assets` |
| `/accounts/inventory` | `/inventory` |
| `/accounts/expenses` | `/expenses` |
| `/accounts/tax` | `/tax` |
| `/accounts/intercompany` | `/consolidation` |
| `/accounts/currency-revaluation` | `/consolidation/revaluation` |
| `/accounts/consolidated-statements` | `/consolidation/statements` |
| `/accounts/projects` | `/projects` |
| `/accounts/payroll` | `/payroll` |
| `/accounts/close-checklist` | `/audit/close` |
| `/accounts/recurring-journals` | `/audit/recurring` |
| `/finance/overview` | `/analysis/overview` |
| `/finance/analysis` | `/analysis/statements` |
| `/finance/ratios` | `/analysis/ratios` |
| `/finance/working-capital` | `/analysis/working-capital` |
| `/finance/fpa` | `/planning/variance` |
| `/finance/budgets` | `/planning/budgets` |
| `/finance/budgets/:id` | `/planning/budgets/:id` |
| `/finance/forecasts` | `/planning/forecasts` |
| `/finance/scenarios` | `/planning/scenarios` |
| `/finance/planning` | `/planning` |
| `/finance/cash-flow-forecast` | `/treasury/forecast` |
| `/finance/treasury` | `/treasury/position` |
| `/finance/treasury-investments` | `/treasury/holdings` |
| `/finance/fx-exposure` | `/treasury/exposure` |
| `/corporate-finance` | `/corporate` |
| `/corporate-finance/capital-structure` | `/corporate/capital-structure` |
| `/corporate-finance/capital-budgeting` | `/corporate/capital-budget` |
| `/corporate-finance/wacc` | `/corporate/wacc` |
| `/corporate-finance/investments` | `/corporate/portfolio` |
| `/corporate-finance/modelling` | `/corporate/projection` |
| `/corporate-finance/financing` | `/treasury/facilities` |
| `/corporate-finance/financing/:id` | `/treasury/facilities/:id` |
| `/corporate-finance/covenants` | `/treasury/covenants` |
| `/investment-banking/deals` | `/deals` |
| `/investment-banking/deals/:id` | `/deals/:id` |
| `/investment-banking/valuation` | `/corporate/football-field` |
| `/investment-banking/dcf` | `/corporate/dcf` |
| `/investment-banking/comparables` | `/corporate/comps` |
| `/investment-banking/precedents` | `/corporate/precedents` |
| `/investment-banking/lbo` | `/corporate/lbo` |
| `/investment-banking/merger` | `/corporate/merger` |
| `/investment-banking/pitchbooks` | `/pitchbooks` |
| `/investment-banking/pitchbooks/:id` | `/pitchbooks/:id` |
| `/risk-compliance/financial-risk` | `/risk` |
| `/risk-compliance/credit-risk` | `/risk/credit` |
| `/risk-compliance/operational-risk` | `/risk/operational` |
| `/risk-compliance/market-risk` | `/corporate/value-at-risk` |
| `/risk-compliance/liquidity-risk` | `/treasury/stress` |
| `/risk-compliance/compliance` | `/compliance` |
| `/risk-compliance/audit` | `/audit` |
| `/risk-compliance/audit/:id` | `/audit/:id` |
| `/corporate-finance/models/:kind` | `/corporate/:kind` |
| `/analytics/reports` | `/reports` |
| `/integrations/statements` | `/accounts/upload` |
| `/ai-copilot` | `/copilot` |
| `/administration/:section` | `/admin/:section` |

Pages already inside their namespace keep their address: `/accounts/chart`, `/accounts/ledger`, `/accounts/journals`, `/accounts/trial-balance`, `/accounts/close`, `/accounts/statements`, `/automation`, `/integrations/*`. `/accounts/overview` is a new page, described below.

## Duplicates and misplaced items resolved

| Before | Problem | After |
|---|---|---|
| Accounting Overview at `/overview` | Opened the executive dashboard, the same as Workspace Overview | Its own page at `/accounts/overview`: balances, the trial balance check, journals waiting, reconciliation, open periods and recent postings |
| Performance Management, Business Performance | The same screen as Finance Overview | Merged into Finance Overview |
| Workflow Automation | The same tab as Rules Engine | Merged into **Rules & Workflows** |
| Automation History | The same tab as Scheduled Jobs | Merged into **Scheduled Jobs & History** |
| Business Intelligence | The Custom Reports tab with a note | Merged into **Custom Reports & BI** |
| AI Financial Insights | Opened the copilot, which is already listed by persona | Merged into AI CFO |
| Close Checklist and Recurring Journals under Risk & Compliance | Close controls and bookkeeping filed under audit | Moved to Accounts |
| Upload Financial Statements under Accounts | Document intake filed under bookkeeping | Moved to Integrations & Data as **Statement Upload** |
| Scenario Analysis under Analytics | Planning scenarios filed under reporting | Moved to Finance |
| Cash Flow Management | The name suggested cash transactions, but the page is the forecast | **Cash Flow Forecasting** in Finance. Actual cash stays in Accounts under Banking & Reconciliation |
| WACC | A model with no menu item | **WACC** in Corporate Finance |
| Integrations | No overview of connections | **Connections & Sync** overview, and the group renamed **Integrations & Data** |

Every merge moved the duplicate's plan grants, organisation overrides and API ownership to the surviving item first, so no plan or organisation lost access. Some items still share one page on purpose, because each opens a different working list:
- M&A, Deal Management, Due Diligence and Transaction Analysis (deal filters);
- Compliance and Regulatory Reporting;
- Custom Reports & BI, Financial Analytics and KPI Monitoring (sections of the report builder).

## Shared services

Each is built once and used by every module. The restructuring moved menu items, not data or calculations.

| Service | Where it lives |
|---|---|
| Organisation and company selection | Workspace context (`apps/web/src/lib/context.tsx`) and the top bar selectors |
| Global search | `GET /api/workspace/search`, in the top bar (Ctrl+K) |
| Documents and imports | The import pipeline (`ImportsService`), statement uploads and connectors |
| Notifications | `GET /api/workspace/notifications` |
| Tasks | `/api/tasks` |
| Approvals | Journal maker-checker (`JournalsService`), purchase orders and uploads |
| Audit trail | `audit_log`, written by every service |
| Reporting | `ReportsService` and the report builder |
| Currency and exchange rates | The exchange rates master and the Decimal engine |
| Permissions and plans | `AuthGuard` for permissions; `PlatformGate` with `module_api_prefixes` for plans. The same rules drive the menu |
| AI assistance | The copilot service, with personas held as data |

Each of these has one authoritative source: the chart of accounts, journals, general ledger, trial balance, statements, exchange rates, dimensions and entities. Finance, Corporate Finance, Investment Banking, Analytics and the copilot read them through the reporting and analysis services.

## Access control

A menu item shows only when both hold:
- the plan includes it, or an organisation override grants it;
- the person's role has its permission.

Hiding an item is not the protection; the API refuses the same requests:
- **Plans:** every API path in the table above belongs to plan features in `module_api_prefixes`, and `PlatformGate` refuses a path whose features are all outside the plan.
- **Permissions:** `AuthGuard` refuses a request without the route's permission.

Moving an item between modules changes neither rule.

## Navigation interface

- **Sidebar:** shows the eleven modules, and only the module holding the current page opens. Groups the person opens stay open, and a collapsed sidebar stays collapsed; both are remembered in the browser.
- **Module bar:** runs across the top of every page and lists the module's other pages.
- **Breadcrumbs:** show the module and the page, including items that differ only by query string.
- **Header:** keeps Find a page (menu search), global search, the company, period and currency selectors, notifications and the user menu.

## Regression tests

- `test/modules/navigation.test.ts` checks that:
  - the eleven modules appear in order;
  - every item has its own address inside its module namespace;
  - the merged items are gone and no plan lost the surviving feature;
  - features are filed where they belong;
  - plan enforcement still applies on the API to a moved feature.
- Existing suites are updated for the new addresses: `platform.test.ts` and `treasury.test.ts`.
- A browser validation run covers every menu item and the sampled old addresses; the results are above.
