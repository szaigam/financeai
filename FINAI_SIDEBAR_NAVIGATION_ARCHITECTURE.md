# FinAI Suite: sidebar navigation architecture

The menu is data: one row per group and per page in `modules` (migration 093), read by `GET /api/context` and drawn by
`apps/web/src/components/shell.tsx`. This document is generated from the `financeai_v2` database by a script, so it always
matches what people see. 13 domains, 130 pages, 88 of them under a section heading.

## Principles

- **Order follows the finance workflow**: see the position (dashboards), record (accounting), report (statements), analyse,
  plan, manage cash, finance and value the business, control risk, then the supporting areas (data, reports, AI, settings).
- **One page, one entry, one address.** Every entry has its own address in its domain's namespace (enforced by
  `navigation.test.ts`). Where the brief named two entries for one purpose, they were resolved as listed below.
- **Views, not copies.** A new entry that shows part of an existing page is a view of it: a statement tab
  (`?tab=`), an analysis mode (`?mode=`), a ratio category (`?category=`), a dashboard focus (`?focus=`), an import
  type (`?kind=`). The page reads its view from the address; no page is duplicated.
- **Access is unchanged by the move.** Each entry keeps its permission; each new view copies the plan entitlement of the page
  it shows, so no plan gains or loses a page (`navigation.test.ts`, "gives every new view the plan entitlement").
- **Role-based visibility**: an entry needing a permission the person lacks is not sent to the browser; one outside the
  plan shows locked and leads to Subscription & Billing.

## Sidebar behaviour

| Feature | How |
|---|---|
| Surface | Deep navy (`--color-nav`) with light text; contrast above 12:1 for labels, above 4.5:1 for muted text and section headings |
| Groups | Expand and collapse; the open groups are remembered per browser; the group holding the current page opens itself |
| Sections | Small uppercase headings inside larger groups (`modules.nav_section`) |
| Active page | The entry owning the current address (path and query) is highlighted; breadcrumbs read the same tree |
| Collapsed rail | Icons only, with a tooltip naming each group |
| Search | "Find a page" matches labels, then descriptions; Enter opens the first match |
| Favourites and recent | Pinned and recently visited pages, kept per person on the server |
| Mobile | The sidebar becomes a drawer opened from the top bar |
| Top bar | Organisation, company, financial year, period, currency (functional; never converted silently), data status, global search (Ctrl K), plan, notifications, settings, help, profile, sign out |

## The menu

### Executive Dashboard

Icon `LayoutDashboard`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | Executive Overview | `/dashboard/overview` | reports.read | 15 | all (always) |
|  | Finance Dashboard | `/dashboard/overview?focus=finance` | reports.read | 6 | ENTERPRISE,GROWTH,TRIAL |
|  | Accounting Dashboard | `/dashboard/overview?focus=accounting` | ledger.read | 6 | ENTERPRISE,GROWTH,TRIAL |
|  | Cash Position | `/dashboard/overview?focus=cash` | reports.read | 6 | ENTERPRISE,GROWTH,TRIAL |
|  | Financial Performance | `/dashboard/overview?focus=performance` | reports.read | 6 | ENTERPRISE,GROWTH,TRIAL |
|  | Business Insights | `/dashboard/overview?focus=insights` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
| My Workspace | My Tasks | `/dashboard/tasks` | ledger.read |  | all (always) |
| My Workspace | Notifications | `/dashboard/notifications` | none |  | all (always) |
| My Workspace | Recent Activity | `/dashboard/activity` | none |  | all (always) |

### Accounting & General Ledger

Icon `BookOpen`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | Accounting Overview | `/accounting/overview` | ledger.read |  | all (always) |
| General Ledger | Chart of Accounts | `/accounting/chart` | ledger.read |  | all (always) |
| General Ledger | Journal Entries | `/accounting/journals` | ledger.read |  | all (always) |
| General Ledger | General Ledger | `/accounting/ledger` | ledger.read |  | all (always) |
| General Ledger | Trial Balance | `/accounting/trial-balance` | reports.read |  | all (always) |
| General Ledger | Recurring Journals | `/accounting/recurring-journals` | assurance.read |  | ENTERPRISE,GROWTH,TRIAL |
| Payables & Receivables | Accounts Payable | `/accounting/payables` | ledger.read | 2 | ENTERPRISE,GROWTH,TRIAL |
| Payables & Receivables | Accounts Receivable | `/accounting/receivables` | ledger.read | 2 | ENTERPRISE,GROWTH,TRIAL |
| Payables & Receivables | Purchase Orders | `/accounting/purchase-orders` | ledger.read |  | ENTERPRISE,GROWTH,TRIAL |
| Payables & Receivables | Collections & Bad Debts | `/accounting/collections` | ledger.read |  | ENTERPRISE,GROWTH,TRIAL |
| Payables & Receivables | Expenses | `/accounting/expenses` | expenses.submit |  | ENTERPRISE,GROWTH,TRIAL |
| Banking & Tax | Banking & Reconciliation | `/accounting/banking` | ledger.read |  | ENTERPRISE,GROWTH,TRIAL |
| Banking & Tax | Tax Management | `/accounting/tax` | ledger.read |  | ENTERPRISE,GROWTH,TRIAL |
| Assets, Inventory & Projects | Fixed Assets | `/accounting/fixed-assets` | ledger.read | 2 | ENTERPRISE,GROWTH,TRIAL |
| Assets, Inventory & Projects | Inventory & Costing | `/accounting/inventory` | ledger.read | 2 | ENTERPRISE,GROWTH,TRIAL |
| Assets, Inventory & Projects | Project Accounting | `/accounting/projects` | ledger.read |  | ENTERPRISE,GROWTH,TRIAL |
| Assets, Inventory & Projects | Payroll | `/accounting/payroll` | payroll.read |  | ENTERPRISE,GROWTH,TRIAL |
| Group & Currency | Intercompany Accounting | `/accounting/intercompany` | ledger.read |  | ENTERPRISE,GROWTH,TRIAL |
| Group & Currency | Currency Revaluation | `/accounting/currency-revaluation` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |
| Period Close | Financial Close | `/accounting/close` | ledger.read |  | all (always) |
| Period Close | Close Checklist | `/accounting/close-checklist` | assurance.read |  | ENTERPRISE,GROWTH,TRIAL |

### Financial Statements

Icon `FileText`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | Financial Statements | `/financial-statements/overview` | reports.read | 4 | all (always) |
|  | Balance Sheet | `/financial-statements/overview?tab=balance-sheet` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
|  | Income Statement | `/financial-statements/overview?tab=income-statement` | reports.read | 6 | ENTERPRISE,GROWTH,TRIAL |
|  | Cash Flow Statement | `/financial-statements/overview?tab=cash-flow` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
|  | Statement of Changes in Equity | `/financial-statements/overview?tab=equity-changes` | reports.read | 3 | ENTERPRISE,GROWTH,TRIAL |
|  | Consolidated Statements | `/financial-statements/consolidated` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |

### Financial Analysis & Performance

Icon `LineChart`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | Finance Overview | `/analysis/overview` | reports.read | 19 | ENTERPRISE,GROWTH,TRIAL |
|  | Financial Analysis | `/analysis/statements` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
| Statement Analysis | Horizontal Analysis | `/analysis/statements?mode=horizontal` | reports.read | 3 | ENTERPRISE,GROWTH,TRIAL |
| Statement Analysis | Vertical & Common-size Analysis | `/analysis/statements?mode=common-size` | reports.read | 3 | ENTERPRISE,GROWTH,TRIAL |
| Statement Analysis | Movement & Variance | `/analysis/statements?mode=movement` | reports.read | 3 | ENTERPRISE,GROWTH,TRIAL |
| Ratios & Performance | Financial Ratios | `/analysis/ratios` | reports.read | 8 | ENTERPRISE,GROWTH,TRIAL |
| Ratios & Performance | Profitability Analysis | `/analysis/ratios?category=PROFITABILITY` | reports.read | 7 | ENTERPRISE,GROWTH,TRIAL |
| Ratios & Performance | Liquidity Analysis | `/analysis/ratios?category=LIQUIDITY` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
| Ratios & Performance | Solvency Analysis | `/analysis/ratios?category=SOLVENCY` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
| Ratios & Performance | Efficiency Analysis | `/analysis/ratios?category=EFFICIENCY` | reports.read | 5 | ENTERPRISE,GROWTH,TRIAL |
| Ratios & Performance | Working Capital | `/analysis/working-capital` | reports.read | 6 | ENTERPRISE,GROWTH,TRIAL |

### FP&A & Forecasting

Icon `Target`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | FP&A Overview | `/fpa` | planning.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Budgeting | `/fpa/budgets` | planning.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Financial Planning | `/fpa/planning` | planning.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Financial Forecasting | `/fpa/forecasts` | planning.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Rolling Forecast | `/fpa/rolling-forecast` | planning.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Budget vs Actual & Variance | `/fpa?focus=variance` | planning.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Scenario Analysis | `/fpa/scenarios` | planning.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Three-Statement Modelling | `/fpa/three-statement-model` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |

### Treasury & Cash Management

Icon `Wallet`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | Treasury Overview | `/treasury/position` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
|  | Cash Flow Forecasting | `/treasury/cash-flow-forecast` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
|  | Liquidity Planning & Runway | `/treasury/forecast` | reports.read | 3 | ENTERPRISE,GROWTH,TRIAL |
|  | Debt Management & Covenants | `/treasury/debt-covenants` | reports.read | 3 | ENTERPRISE,GROWTH,TRIAL |
|  | Investments & Holdings | `/treasury/holdings` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | FX & Interest Rate Exposure | `/treasury/exposure` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |

### Corporate Finance

Icon `Briefcase`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | Corporate Finance Overview | `/corporate-finance/overview` | corporate.read | 4 | ENTERPRISE,GROWTH,TRIAL |
|  | Capital Structure | `/corporate-finance/capital-structure` | corporate.read | 4 | ENTERPRISE,GROWTH,TRIAL |
|  | Capital Budgeting | `/corporate-finance/capital-budgeting` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | WACC | `/corporate-finance/wacc` | corporate.read | 1 | ENTERPRISE,GROWTH,TRIAL |
|  | Debt & Financing | `/corporate-finance/debt-financing` | reports.read | 3 | ENTERPRISE,GROWTH,TRIAL |
|  | Investment Analysis | `/corporate-finance/investment-analysis` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |

### Investment Banking & Valuation

Icon `Landmark`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
| Deals | Deal Management | `/investment-banking/deals` | deals.read |  | ENTERPRISE,GROWTH,TRIAL |
| Deals | M&A | `/investment-banking/deals?view=mna` | deals.read |  | ENTERPRISE,GROWTH,TRIAL |
| Deals | Due Diligence | `/investment-banking/due-diligence` | deals.read |  | ENTERPRISE,GROWTH,TRIAL |
| Deals | Transaction Analysis | `/investment-banking/deals?view=closed` | deals.read |  | ENTERPRISE,GROWTH,TRIAL |
| Deals | Pitchbooks | `/investment-banking/pitchbooks` | deals.read |  | ENTERPRISE,GROWTH,TRIAL |
| Valuation & Modelling | Valuation | `/investment-banking/valuation` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |
| Valuation & Modelling | DCF Analysis | `/investment-banking/dcf` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |
| Valuation & Modelling | Comparable Companies | `/investment-banking/comparables` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |
| Valuation & Modelling | Precedent Transactions | `/investment-banking/precedents` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |
| Valuation & Modelling | LBO Modelling | `/investment-banking/lbo` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |
| Valuation & Modelling | Merger Modelling | `/investment-banking/merger` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |

### Risk & Compliance

Icon `ShieldCheck`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
| Risk | Risk Overview & Financial Risk | `/risk/financial` | risk.read | 4 | ENTERPRISE,GROWTH,TRIAL |
| Risk | Credit Risk | `/risk/credit` | risk.read | 2 | ENTERPRISE,GROWTH,TRIAL |
| Risk | Market Risk | `/risk/market` | corporate.read |  | ENTERPRISE,GROWTH,TRIAL |
| Risk | Liquidity Risk | `/risk-compliance/liquidity-risk` | reports.read | 4 | ENTERPRISE,GROWTH,TRIAL |
| Risk | Operational Risk | `/risk/operational` | risk.read |  | ENTERPRISE,GROWTH,TRIAL |
| Fraud, Audit & Compliance | Fraud & Anomaly Detection | `/risk/anomalies` | risk.read |  | ENTERPRISE,GROWTH,TRIAL |
| Fraud, Audit & Compliance | Compliance | `/risk/compliance` | assurance.read |  | ENTERPRISE,GROWTH,TRIAL |
| Fraud, Audit & Compliance | Audit Management | `/risk/audit` | assurance.read |  | ENTERPRISE,GROWTH,TRIAL |
| Fraud, Audit & Compliance | Regulatory Reporting | `/risk/compliance?view=regulatory` | assurance.read |  | ENTERPRISE,GROWTH,TRIAL |

### Data & Integrations

Icon `Plug`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
| Import | Data Import Centre | `/data/statements` | statements.import |  | ENTERPRISE,GROWTH,TRIAL |
| Import | Trial Balance Import | `/data/statements?kind=TRIAL_BALANCE` | statements.import |  | ENTERPRISE,GROWTH,TRIAL |
| Import | Excel & CSV Import | `/integrations/files` | imports.manage |  | all (always) |
| Import | General Ledger Import | `/integrations/files?kind=JOURNALS` | imports.manage |  | ENTERPRISE,GROWTH,TRIAL |
| Import | PDF Import | `/data/pdf` | statements.import |  | all (always) |
| Quality | Data Mapping | `/data/mapping` | ledger.read |  | all (always) |
| Quality | Data Validation | `/data/validation` | ledger.read |  | all (always) |
| Quality | Data Reconciliation | `/data/reconciliation` | ledger.read |  | all (always) |
| Quality | Sync & Import History | `/data/import-history` | ledger.read |  | all (always) |
| Accounting Systems | Connections Overview | `/data/overview` | integrations.read |  | all (always) |
| Accounting Systems | Zoho Books | `/data/zoho` | integrations.read |  | ENTERPRISE,GROWTH,TRIAL |
| Accounting Systems | Tally | `/data/tally` | integrations.read |  | ENTERPRISE,GROWTH,TRIAL |
| Accounting Systems | SAP | `/data/sap` | integrations.read |  | ENTERPRISE,GROWTH,TRIAL |
| Other Integrations | QuickBooks Online | `/data/quickbooks` | integrations.read |  | ENTERPRISE,GROWTH,TRIAL |
| Other Integrations | Xero | `/data/xero` | integrations.read |  | ENTERPRISE,GROWTH,TRIAL |
| Other Integrations | Google Sheets | `/data/sheets` | integrations.read |  | ENTERPRISE,GROWTH,TRIAL |
| Other Integrations | Power BI | `/data/power-bi` | integrations.read |  | ENTERPRISE,GROWTH,TRIAL |
| Other Integrations | Market Data | `/data/market-data` | integrations.read |  | ENTERPRISE,GROWTH,TRIAL |

### Reports & Analytics

Icon `FileBarChart`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | Report Centre | `/reporting` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Management Reports | `/reporting?view=packs` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Scheduled Reports | `/reporting?view=schedules` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | KPI Monitoring | `/reporting?view=kpi` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |
|  | Financial Analytics | `/reporting?view=analytics` | reports.read |  | ENTERPRISE,GROWTH,TRIAL |

### AI Financial Intelligence

Icon `Sparkles`.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
|  | AI Finance Assistant | `/intelligence/assistant` | copilot.use |  | ENTERPRISE,GROWTH,TRIAL |
|  | Financial Health Analysis | `/intelligence/financial-health` | reports.read | 3 | ENTERPRISE,GROWTH,TRIAL |

### Administration & Settings

Icon `Cog`; included in every plan.

| Section | Page | Address | Permission | KPI cards | Plans |
|---|---|---|---|---|---|
| Organisation | Organisation Settings | `/administration/organisation` | org.manage |  | all (always) |
| Organisation | Company Management | `/administration/clients` | ledger.read |  | all (always) |
| Organisation | Entity Management | `/administration/entities` | entities.manage |  | all (always) |
| Organisation | User Management | `/administration/users` | users.manage |  | all (always) |
| Organisation | Roles & Permissions | `/administration/roles` | users.manage |  | all (always) |
| Finance Settings | Currency Settings | `/administration/exchange-rates` | ledger.read |  | all (always) |
| Finance Settings | Accounting Standards | `/administration/standards` | standards.manage |  | all (always) |
| Finance Settings | Formula Management | `/administration/formulas` | formulas.read |  | all (always) |
| Finance Settings | Dimensions | `/administration/dimensions` | ledger.read |  | all (always) |
| Automation & Workflows | Rules & Workflows | `/automation?view=rules` | automation.read |  | ENTERPRISE,GROWTH,TRIAL |
| Automation & Workflows | Approval Workflows | `/automation?view=approvals` | automation.read |  | ENTERPRISE,GROWTH,TRIAL |
| Automation & Workflows | Scheduled Jobs & History | `/automation?view=jobs` | automation.read |  | ENTERPRISE,GROWTH,TRIAL |
| Automation & Workflows | Exception Management | `/automation?view=exceptions` | automation.read |  | ENTERPRISE,GROWTH,TRIAL |
| Platform | Subscription & Billing | `/administration/billing` | billing.manage |  | all (always) |
| Platform | Audit Logs | `/administration/audit` | audit.read |  | all (always) |
| Platform | Platform Services | `/administration/integrations` | integrations.read |  | all (always) |
| Platform | Support | `/administration/support` | none |  | all (always) |
| Platform | My Account | `/workspace/account` | none |  | all (always) |

## Brief items resolved rather than duplicated

| Brief entry | Where it is | Why |
|---|---|---|
| Finance Dashboard and Finance Overview | Executive Dashboard → Finance Dashboard (dashboard focus); Financial Analysis → Finance Overview (statement summary, movements, KPI targets) | Different questions: the dashboard shows the whole company, the analysis landing shows statement movements |
| Accounting Dashboard and Accounting Overview | Executive Dashboard → Accounting Dashboard (position, balance checks, data quality); Accounting → Accounting Overview (ledger operations) | As above |
| Cash Position, Cash Management, Bank Position, Treasury Overview | Executive Dashboard → Cash Position (bridge, runway); Treasury → Treasury Overview (cash and bank position, policy) | Cash Management and Bank Position are the same page as Treasury Overview |
| Liquidity Planning, Cash Runway | Treasury → Liquidity Planning & Runway (13-week forecast with runway) | One page answers both |
| Liquidity Risk | Risk → Liquidity Risk (stress testing) | Stress tests are a risk view; not repeated under Treasury |
| Debt Management, Debt & Financing | Treasury → Debt Management & Covenants; Corporate Finance → Debt & Financing (facilities) | Facilities and their covenants are separate pages |
| Vertical Analysis and Common-size Analysis | Financial Analysis → Vertical & Common-size Analysis | The same analysis under two names |
| Budget vs Actual and Variance Analysis | FP&A → Budget vs Actual & Variance | One page |
| Financial Modelling, Three-Statement Modelling | FP&A → Three-Statement Modelling; Corporate Finance Overview lists every other model | The projection model is the three-statement model |
| Risk Overview, Financial Risk | Risk → Risk Overview & Financial Risk | One page |
| Investment Banking Overview | Investment Banking → Deal Management (pipeline) | The deals page is the overview of the area |
| AI personas (13 entries) | AI → AI Finance Assistant; the persona is chosen on the page | One assistant; personas are a setting of it |
| AI Insights, Business Insights | Executive Dashboard → Business Insights | One page |
| Automation & Workflows group | Administration → Automation & Workflows section | Settings, not a business domain |
| Account Mapping, Reconciliation Centre | Data & Integrations → Data Mapping, Data Reconciliation | Steps of ingestion, before the ledger |

## Not in the menu yet (no page exists to point to)

Financial Statement Notes; Fiscal Calendar settings; Financial Q&A, Variance Explanations, Anomaly Explanations and Forecast
Insights as separate AI pages (the AI Finance Assistant answers these questions today); Accounting, FP&A, Valuation, Risk and
Audit report categories in the Report Centre (report sources are trial balance, income statement and balance sheet); an
Export Centre listing past exports. See FINAI_COMPLETE_PRODUCT_TRANSFORMATION_CHECKLIST.md.
