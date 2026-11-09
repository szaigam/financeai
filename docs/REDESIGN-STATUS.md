# User panel redesign: audit and status

This tracks the redesign brief against what the application actually does. A page is marked redesigned only when its new screen is built, connected to the API, and checked in a browser. Everything else is working on its original design and is listed as such.

## Audit summary (Sprint 1)

| Item | Finding |
|---|---|
| Menu | 108 items in 11 groups, read from the `modules` table. Every item opens a page; none is a placeholder. |
| Screens | 72 page files. 58 menu items share a file: most are one dynamic screen showing different content (each copilot persona, corporate model, treasury and analysis view, each connector), and a few open identical screens (see below). |
| Shell | Collapsible sidebar with group icons, plan locks and mobile drawer; top bar with organisation, company, period, currency, global search, plan, notifications, help and account; sample-data banner. |
| Data | Every chart, table and figure on the audited screens comes from the API. No hard-coded organisation, period or figures were found. |
| Calculations | All amounts are computed by the Python Decimal engine; the redesign changes no formula, posting rule or API contract. |
| Not in the brief's sense | "Sample Group" and "Entity" in the brief's Administration list are the top bar's organisation name and company selector, not pages. They are kept as they are. |
| Currency selector | Reports are in each company's functional currency. The top bar shows it rather than offering a selector, because translating reports to another currency is not built. |

### Screens shared by more than one menu item

| Menu items | Screen |
|---|---|
| Overview, Accounting Overview | Executive dashboard. Accounting Overview needs its own screen (next sprint). |
| Finance Overview, Performance Management, Business Performance | Analysis overview |
| Workflow Automation, Rules Engine | Automation rules |
| Scheduled Jobs, Automation History | Automation jobs |
| Financial Analytics, Business Intelligence, KPI Monitoring, Custom Reports | Report builder in different views |

## Design system

| Token | Value | Use |
|---|---|---|
| Canvas | #F6F8FB | Page background |
| Subtle | #F1F4F8 | Table headers, hovers |
| Surface | #FFFFFF | Cards |
| Ink | #172B4D | Text |
| Ink 2 | #64748B | Secondary text |
| Line | #E6EAF0 | Borders |
| Accent | #315CF5 | Actions, links, first chart series |
| Navy | #17345B | Emphasis |
| Positive | #159B72 fill, #0E7C5B text | The brief's green is 3.4:1 on white, below the 4.5:1 small text needs, so text uses a darker shade of it |
| Negative | #D94B4B fill, #C23B3B text | Same reason (4.1:1) |
| Warning | #E6A23C fill, #A35F0A text | Same reason (2.3:1) |

Type is Inter. Shared components: page header, breadcrumbs, card, money (locale, minor units, brackets for negatives), status badge, check badge, explain, empty, error and loading states, drawer, confirm dialog, chart with table view, field, form error.

## Done in this pass

- Tokens set to the brief's palette, with accessible text shades.
- Breadcrumbs on every page, read from the menu, including items that differ only by query string.
- Find a page: a search box at the top of the menu.
- Overview rebuilt as the executive dashboard: context header (organisation, company, period and status, currency, standard, last posting), six KPI cards with previous period, movement, trend line and calculation basis, all metrics on demand, revenue and expenses, net income, cash, operating cash flow, assets and liabilities chart, financial position from the balance sheet with its balance check, working capital, rule-based alerts, approvals waiting, deadlines, recent journals, bank reconciliation and integration health.
- My Tasks: real tasks (assignment, priority, status, due dates, comments, references to supporting documents, history from the audit log) beside the journal work queues.
- Notifications: categories (approvals, tasks, integrations, automation, support), unread filter, failed syncs and task assignments added.
- Recent Activity: day-grouped timeline, filters by record type, person and words, details, paging.
- Client Companies: portfolio cards or table, search, source filter, open period, team size, quick actions.
- Database: migration 024 adds tasks, comments, attachment references and their status and priority masters.
- Checked: API tests; browser at 1920, 1440, 1366, 1024, 768, 390 and 360 pixels with no horizontal overflow and no API or page errors.

## Known gaps

- Attachments are references to where a file is kept; uploading files needs object storage.
- Security notifications are not generated: sign-in alerts do not exist yet.
- Companies have no industry field, so the portfolio does not show one.
- Zoho Books and TallyPrime have been tested against stand-ins shaped like their published APIs, not against real accounts.

## Page status

| Group | Page | Route | Screen file | Plan | UI redesigned | API connected | Tested | Status |
|---|---|---|---|---|---|---|---|---|
| Workspace | Overview | `/overview` | `overview` (shared) | Every plan | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Workspace | My Tasks | `/tasks` | `tasks` | Every plan | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Workspace | Client Companies | `/workspace/clients`, `/workspace/clients/:id` | `clients`, `clients/[id]` | Every plan | Yes (9 Nov: company management, profile, archive, permanent deletion; see COMPANY-LIFECYCLE.md) | Yes | API tests (companies.test.ts); browser at 7 widths | Redesigned |
| Workspace | Notifications | `/notifications` | `notifications` | Every plan | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Workspace | Recent Activity | `/activity` | `activity` | Every plan | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Workspace | My Account | `/account` | `account` | Every plan | No | Yes | API tests | Working, original design |
| Workspace | Support | `/support` | `support` | Every plan | No | Yes | API tests | Working, original design |
| Accounts | Accounting Overview | `/overview` | `overview` (shared) | Every plan | No | Yes | API tests | Working, original design |
| Accounts | Chart of Accounts | `/accounts/chart` | `accounts/chart` | Every plan | No | Yes | API tests | Working, original design |
| Accounts | Upload Financial Statements | `/accounts/upload` | `accounts/upload` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | General Ledger | `/accounts/ledger` | `accounts/ledger` | Every plan | No | Yes | API tests | Working, original design |
| Accounts | Journal Entries | `/accounts/journals` | `accounts/journals` | Every plan | No | Yes | API tests | Working, original design |
| Accounts | Trial Balance | `/accounts/trial-balance` | `accounts/trial-balance` | Every plan | No | Yes | API tests | Working, original design |
| Accounts | Accounts Payable | `/ledgers/ap` | `ledgers/[ledger]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Accounts Receivable | `/ledgers/ar` | `ledgers/[ledger]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Purchase Orders | `/purchasing` | `purchasing` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Banking & Reconciliation | `/banking` | `banking` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Collections & Bad Debts | `/collections` | `collections` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Fixed Assets | `/assets` | `assets` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Inventory & Costing | `/inventory` | `inventory` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Expenses | `/expenses` | `expenses` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Tax Management | `/tax` | `tax` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Intercompany | `/consolidation` | `consolidation` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Consolidated Statements | `/consolidation/statements` | `consolidation/statements` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Currency Revaluation | `/consolidation/revaluation` | `consolidation/revaluation` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Financial Close | `/accounts/close` | `accounts/close` | Every plan | No | Yes | API tests | Working, original design |
| Accounts | Financial Statements | `/accounts/statements` | `accounts/statements` | Every plan | No | Yes | API tests | Working, original design |
| Accounts | Project Accounting | `/projects` | `projects` | Plan feature | No | Yes | API tests | Working, original design |
| Accounts | Payroll | `/payroll` | `payroll` | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Finance Overview | `/analysis/overview` | `analysis/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Financial Analysis | `/analysis/statements` | `analysis/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | FP&A | `/planning/variance` | `planning/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Budgeting | `/planning/budgets` | `planning/budgets` | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Financial Forecasting | `/planning/forecasts` | `planning/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Cash Flow Management | `/treasury/forecast` | `treasury/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Working Capital | `/analysis/working-capital` | `analysis/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Treasury | `/treasury/position` | `treasury/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Financial Ratios | `/analysis/ratios` | `analysis/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Performance Management | `/analysis/overview` | `analysis/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Finance | Financial Planning | `/planning` | `planning` | Plan feature | No | Yes | API tests | Working, original design |
| Corporate Finance | Corporate Finance Overview | `/corporate` | `corporate` | Plan feature | No | Yes | API tests | Working, original design |
| Corporate Finance | Capital Structure | `/corporate/capital-structure` | `corporate/capital-structure` | Plan feature | No | Yes | API tests | Working, original design |
| Corporate Finance | Capital Budgeting | `/corporate/capital-budget` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Corporate Finance | Debt & Financing | `/treasury/facilities` | `treasury/facilities` | Plan feature | No | Yes | API tests | Working, original design |
| Corporate Finance | Investment Analysis | `/corporate/portfolio` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Corporate Finance | Business Performance | `/analysis/overview` | `analysis/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Corporate Finance | Financial Modelling | `/corporate/projection` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | M&A | `/deals?view=mna` | `deals` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | Deal Management | `/deals` | `deals` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | Due Diligence | `/deals?view=diligence` | `deals` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | Valuation | `/corporate/football-field` | `corporate/football-field` | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | DCF Analysis | `/corporate/dcf` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | Comparable Companies | `/corporate/comps` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | Precedent Transactions | `/corporate/precedents` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | LBO Modelling | `/corporate/lbo` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | Merger Modelling | `/corporate/merger` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | Pitchbooks | `/pitchbooks` | `pitchbooks` | Plan feature | No | Yes | API tests | Working, original design |
| Investment Banking | Transaction Analysis | `/deals?view=closed` | `deals` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Financial Risk | `/risk` | `risk` | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Credit Risk | `/risk/credit` | `risk/credit` | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Market Risk | `/corporate/value-at-risk` | `corporate/[kind]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Liquidity Risk | `/treasury/stress` | `treasury/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Operational Risk | `/risk/operational` | `risk/operational` | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Compliance | `/compliance` | `compliance` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Audit Management | `/audit` | `audit` | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Regulatory Reporting | `/compliance?view=regulatory` | `compliance` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Close Checklist | `/audit/close` | `audit/close` | Plan feature | No | Yes | API tests | Working, original design |
| Risk & Compliance | Recurring Journals | `/audit/recurring` | `audit/recurring` | Plan feature | No | Yes | API tests | Working, original design |
| Analytics & Intelligence | Financial Analytics | `/reports?view=analytics` | `reports` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Analytics & Intelligence | Business Intelligence | `/reports?view=bi` | `reports` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Analytics & Intelligence | KPI Monitoring | `/reports?view=kpi` | `reports` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Analytics & Intelligence | Custom Reports | `/reports` | `reports` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Analytics & Intelligence | Scenario Analysis | `/planning/scenarios` | `planning/[view]` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Analytics & Intelligence | AI Financial Insights | `/copilot` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Automation | Workflow Automation | `/automation?view=rules` | `automation` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Automation | Rules Engine | `/automation?view=rules` | `automation` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Automation | Scheduled Jobs | `/automation?view=jobs` | `automation` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Automation | Approval Workflows | `/automation?view=approvals` | `automation` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Automation | Exception Management | `/automation?view=exceptions` | `automation` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Automation | Automation History | `/automation?view=jobs` | `automation` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Integrations | Excel / CSV | `/integrations/files` | `integrations/[slug]` (shared) | Every plan | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Integrations | PDF Documents | `/integrations/pdf` | `integrations/pdf` | Every plan | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Integrations | Zoho Books | `/integrations/zoho-books` | `integrations/[slug]` (shared) | Plan feature | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Integrations | Tally | `/integrations/tally` | `integrations/[slug]` (shared) | Plan feature | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Integrations | SAP | `/integrations/sap` | `integrations/[slug]` (shared) | Plan feature | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Integrations | Google Sheets | `/integrations/google-sheets` | `integrations/[slug]` (shared) | Plan feature | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Integrations | Power BI | `/integrations/power-bi` | `integrations/[slug]` (shared) | Plan feature | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| Integrations | Market Data | `/integrations/market-data` | `integrations/[slug]` (shared) | Plan feature | Yes | Yes | API tests; browser at 7 widths | Redesigned |
| AI Financial Copilot | AI CFO | `/copilot?persona=cfo` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| AI Financial Copilot | AI Accountant | `/copilot?persona=accountant` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| AI Financial Copilot | AI Financial Analyst | `/copilot?persona=analyst` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| AI Financial Copilot | AI FP&A Assistant | `/copilot?persona=fpa` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| AI Financial Copilot | AI Auditor | `/copilot?persona=auditor` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| AI Financial Copilot | AI Tax Assistant | `/copilot?persona=tax` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| AI Financial Copilot | AI Treasury Assistant | `/copilot?persona=treasury` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| AI Financial Copilot | AI Valuation Assistant | `/copilot?persona=valuation` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| AI Financial Copilot | AI Investment Banking Assistant | `/copilot?persona=banking` | `copilot` (shared) | Plan feature | No | Yes | API tests | Working, original design |
| Administration | Organisation Settings | `/admin/organisation` | `admin/organisation` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Entity Management | `/admin/entities` | `admin/entities` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Users & Permissions | `/admin/users` | `admin/users` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Roles & Access | `/admin/roles` | `admin/roles` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Dimensions | `/admin/dimensions` | `admin/dimensions` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Exchange Rates | `/admin/exchange-rates` | `admin/exchange-rates` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Platform Services | `/admin/integrations` | `admin/integrations` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Formula Management | `/admin/formulas` | `admin/formulas` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Standards & Jurisdictions | `/admin/standards` | `admin/standards` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Subscription & Billing | `/admin/billing` | `admin/billing` | Every plan | No | Yes | API tests | Working, original design |
| Administration | Security & Audit | `/admin/audit` | `admin/audit` | Every plan | No | Yes | API tests | Working, original design |

## Enterprise brief of 4 November 2026: gap report and tracker

Measured against the "FinAI Suite complete enterprise redesign" brief. A row is Done only when its engine, API, page and tests exist and pass; everything else says what is missing.

### Built in this round

| Area | Route | Status | Notes |
|---|---|---|---|
| Statement validation V1-V9, V16 | /integrations/statements | Done | Checks are data (`statement_checks`); critical failures (V1, V2, V3, V9) block posting; others show for review. Engine and API tests. |
| Statement validation V10-V15, V17 | same | Not built | Need notes or file metadata the upload does not hold (roll-forward schedules, weighted shares, company name). Shown as "Not yet available", never as passed. |
| LBO Modelling | /investment-banking/lbo | Done | Tranches with PIK, revolver and minimum cash, cash sweep, distributions, IRR solved on equity flows, MOIC, cash-on-cash, payback, covenants, three sensitivity grids, scenarios, reports (CSV). |
| Comparable Companies, Precedent Transactions | /investment-banking/comparables, /precedents | Done | Quartile statistics, implied value by multiple, live peer selection and filters. Control premium and stake acquired not yet captured. |
| Valuation Summary | /investment-banking/valuation | Done | Weighted blend, football field, offer position, DCF sensitivity. |
| Due Diligence | /investment-banking/due-diligence | Done | Own page rather than `?view=diligence`; findings, actions, versioned data-room register. |
| Financial and Cash Flow Forecasting | /finance/forecasts, /finance/cash-flow-forecast | Partly | Annual integrated three-statement model with balance check, direct cash view and scenarios. Monthly (12-60 month) forecasting and forecast-versus-actual not built; the existing 13-week direct forecast is linked as a tab. |
| Financial analysis scores | /analysis/scores | Done | Altman Z', Z'', Z, Piotroski F, Beneish M, accruals quality, CAGR; coefficients and zones are data; missing inputs are named, never estimated. |
| Fraud and anomaly detection | /risk-compliance/anomalies | Done | Benford first and first-two digits (Nigrini bands), eight weighted journal rules as data, review workflow with audit. |
| Super Admin address | /super-admin | Done | Opens the existing separate platform console (/platform still works). |

### Not yet built against the brief

| Brief section | Gap |
|---|---|
| 5 Global context bar | Company, entity, period and currency exist. Standalone or consolidated, basis (actual, budget, forecast), scenario, units, dataset version and calculation status are not global selectors. |
| 6 Central data engine | No Page Data API (`/api/v1/pages/{pageKey}`), no versioned formula registry with test cases per formula, no metric dependency graph or calculation events. Calculations do run in one engine, but pages call purpose-built endpoints. |
| 7 Ingestion | No virus scanning, OCR confidence scoring, or immutable dataset versions; uploads post through maker-checker journals instead. |
| 8.6 Risk | Internal controls (risk-control matrix) and compliance calendar as separate pages are not built; the brief's /risk/... routes differ from the existing /risk-compliance/... routes. |
| 8.9 Integrations | QuickBooks, Xero, NetSuite, Dynamics 365, Odoo, Sage Intacct and MYOB connectors not built. |
| 9 Tables | Column visibility and resizing, grouping, saved filters and PDF export are not shared table features. |
| 15 Performance | No Redis cache or job queue; one API instance assumed. |

### Live data found by the new checks

The posted upload "testing" fails V3: its income statement states net profit of 338,000,000,000 while the mapped lines give 428,499,999,998, a difference of 90,499,999,998. The anomaly page flags the same journal (JE-000001). Posted journals cannot be edited; a second user must reverse it.

## Finance & Accounts Command Centre round (9 November 2026)

Measured against the "FinAI complete application modernisation" brief and its Command Centre screenshot. UI only: no API, formula, schema or permission changed.

### Done and browser-checked

| Item | Notes |
|---|---|
| Overview (`/workspace/overview`) | New default "Command Centre" view laid out as the reference: header actions (Journal Entry, Statement Upload, Financial Close, Reports, Export), module tabs read from the menu, six KPI cards with comparison and monthly trend, revenue vs expenses, margin rings, financial position with balance check, cash flow summary, working capital with DSO/DIO/DPO and cash conversion cycle, AR and AP ageing, budget vs actual, key ratios, compliance deadlines, close checklist readiness, recent journals, ledger observations. The previous sections stay as "Detailed Analytics", and the layout editor as "Custom Grid". File: `components/overview/command-centre.tsx`. |
| Sidebar | Navy gradient, active pill, profile card. The client-side filter that hid 18 Accounts and 6 Finance items, and the injected second "Financial Modelling" link, are removed: the menu is now exactly the `modules` table. |
| Checked | Copy database (`financeai_uitest`, since dropped), ports 3100/4100/8101: overview (three views), Financial Ratios, Journal Entries, Financial Statements. No console errors or failed API calls; no horizontal overflow at 1920, 1440, 1366, 1024, 768, 390, 360. TypeScript passes. The API suite was not run, because no API code changed. |

### Defects fixed in this round

| Where | Defect |
|---|---|
| `overview/budget-forecast-variance.tsx` | Read `budget`/`forecast` fields the API does not return (it returns `plan`), so the table was blank; showed invented tornado drivers and invented fan-chart months with confidence bands when data was missing; invented version names; sent `QTD`, which `/planning/fpa` rejects. Now uses `plan`, `variance`, `favourable` from the engine, shows an empty state when the budget does not cover the period, and maps QTD to YTD with a note. |
| `overview/working-capital-ratios.tsx` | Radar used fixed fallback values (3.17, 2.39, 30.08…) and a made-up "Benchmark Standard" series; a box headed "Ashok Enterprize Profile" showed fixed figures on every company; the ratio table showed hard-coded benchmarks. Now only engine values; radar is drawn only when every axis has a figure; benchmark column removed. |
| `overview/performance-analytics.tsx` | Showed "1.02x (Normal)" when operating leverage was missing. Now "n/a". |
| `overview/balance-sheet-cash-flow.tsx` | Labels hard-coded "₹" for every company. Now the company's functional currency. |
| Mobile | Currency selector, ratio page actions and formula lineage chip overflowed at 390/360 px. |

### Still open

| Item | Gap |
|---|---|
| Ratio benchmarks | `ratio_definitions.review_below/review_above` exist but no API returns them, so the overview cannot show review bands. Needs an API change. |
| Every other page | Still on the shared components and tokens, not individually redesigned to the Command Centre layout. The page matrix above remains the tracker. |
| Duplicate filter bar | The overview keeps its range/dimension/currency filter bar, which repeats the top bar's company and period. |
