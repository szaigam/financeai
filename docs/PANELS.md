# FinanceAI panels

> The user panel menu was restructured on 2026-11-03. For the current modules, addresses and access rules see [NAVIGATION.md](NAVIGATION.md); the descriptions below still apply to each page.

FinanceAI has two separate panels with separate sign-ins. Neither panel's session works in the other.

| | User panel | Super Admin panel |
|---|---|---|
| Who uses it | People in a customer organisation: accountants, controllers, CFOs, auditors, employees, a CA practice | The platform owner's operators |
| Address (local) | http://localhost:3000/sign-in | http://localhost:3000/platform |
| Sign-in | Email and password, optional authenticator code, or company single sign-on | Email, password and an authenticator code, always |
| Scope | One organisation and its companies (entities) | Every organisation on the platform |
| What decides what you see | The organisation's subscription plan, then your role | Operator account; all sections |

The menu in the user panel is read from the `modules` table, and plans tick individual features in `plan_modules`. Adding or renaming a menu item, or moving it between plans, is a data change made in Super Admin, not a code change.

---

## Super Admin panel

Address: `/platform`. Every operator must enter an authenticator code at each sign-in. Each code is valid for 30 seconds and works once.

### Overview

- **Dashboard.** Counts of organisations, active subscriptions, trials ending, open support requests and payments awaiting action, with links to each.
- **System monitoring.** Database, calculation engine and scheduler health, recent errors and job runs.

### Customers

- **Tenants.** Every organisation. Create one; suspend or reactivate it with a reason; assign or change its plan; see its users, companies and usage against plan limits. **Feature overrides** grant or withhold a single feature for one organisation, with a reason that is recorded.
- **Support requests.** Requests raised from the user panel's Support page. Reply, change status, close. The customer sees replies in their panel.
- **Announcements.** Messages shown in the user panel's top bar, aimed at all organisations or at chosen plans, with a severity and a date range.

### Subscriptions

- **Plans.** Price, billing period, trial days, limits on users, companies and journals per month. A **feature tree** ticks individual features under each group (Accounts, Finance, Corporate Finance, Investment Banking, Risk & Compliance, Analytics & Intelligence, Automation, AI Financial Copilot). Core bookkeeping, Workspace and Administration come with every plan and cannot be unticked. The three plans (Trial, Growth, Enterprise) are sample prices and currently include all 100 features. Untick features to differentiate them.
- **Payments & invoices.** Subscription invoices, gateway payments and manual payments recorded by an operator.
- **Payment gateways.** Stripe and Razorpay settings: keys come from environment variables, webhooks are verified, and checkout is hosted. Tax rates for subscription invoices by country.

### Global configuration

- **Masters.** 102 shared configuration tables in 15 groups. Fields, choices and required flags are read from the database schema. Rows that drive behaviour can only have their wording changed; organisation data cannot be edited here.

  | Group | Masters |
  |---|---|
  | Access (6) | Roles; Permissions; KPIs by role; Navigation; Plan enforcement routes; Dashboard charts |
  | Accounting (14) | Accounting standards; Account classifications; Cash flow treatments; Chart of accounts templates; Statement layouts; Control accounts; Dimension types; Aging buckets; Subledgers; Document types; Uploaded statement types; Uploaded statement frequencies; Subtotal wording; Reminder letters |
  | Assurance (5) | Risk categories; Risk ratings; Close checklist; Engagement types; Finding severities |
  | Corporate (5) | Model types; Deal types; Deal stages; Diligence areas; Pitchbook sections |
  | Formula (11) | KPI definitions; Ratio definitions; Ratio categories; Ratio units; Ratio measures; DuPont models; DuPont steps; Analysis measures; Observation rules; Figure bases; Formula version history |
  | Geography (3) | Currencies; Jurisdictions; Payment frequencies |
  | Group (2) | Intercompany types; Foreign currency classes |
  | Intelligence (4) | AI providers; AI personas; Automation checks; Scheduled jobs |
  | Operations (7) | Item types; Costing methods; Costing methods by standard; Stock movements; Depreciation methods; Asset class templates; Expense category templates |
  | People (8) | Project statuses; Project cost classes; Project account mapping; Project allocation types; Revenue completion methods; Employee statuses; Payroll component types; Payroll run types |
  | Planning (10) | Planning views; Planning view rules; Planning account tags; Scenario types; Version kinds; Version statuses; Forecast methods; Forecast confidence levels; Plan line sources; Variance directions |
  | Platform (6) | Import types; Integration catalogue; Report sources; Report schedules; Announcement severities; Support categories |
  | Integrations (5) | Connectors; Connector datasets; Sync targets; Sync frequencies; Connector priorities |
  | Tax (4) | Tax types; Filing frequencies; Country tax packs; Tax pack rates |
  | Treasury (12) | Facility types; Repayment methods; Rate bases; Day count conventions; Debt transactions; Investment types; Covenant operators; Covenant statuses; Maturity buckets; Rate shocks; Liquidity scenarios; Cash forecast sources |

- **Roles & permissions.** A matrix of the six roles against every permission. Changes apply to all organisations.
- **Platform settings.** Numbers the application reads at run time, such as dashboard months, AI limits, the three-way match tolerance (2%) and the duplicate-bill window (7 days).

### Governance

- **Security & operators.** Add, deactivate and reset operators; sign-in history and active sessions.
- **Audit log.** Every operator action, with who did it, when, what it applied to, and the detail.

---

## User panel

Address: `/sign-in`. The top bar holds the company (entity) selector, the period selector, the plan chip, announcements, search and notifications.

### Roles

| Role | Typical use |
|---|---|
| Administrator | Organisation set-up, users, companies and master data |
| Financial Controller | Close, approvals, posting and master data |
| CFO | Executive reporting and approvals |
| Accountant | Prepares journals, documents and uploads |
| Auditor | Read-only, including the audit log |
| Employee | Submits their own expense claims |

Anything that posts to the ledger needs a second person: the preparer cannot approve their own journal, purchase order, write-off or uploaded statement.

### Access rules

- A menu item appears only when the plan includes the feature, or Super Admin granted it to the organisation, **and** your role has its permission.
- Items marked **Every plan** below cannot be removed from any plan.
- If the plan excludes something, the API refuses it as well, not just the menu.

### 1. Workspace (every plan)

| Item | What it does |
|---|---|
| Overview | Executive dashboard: role-based KPIs with explanations, charts with table views, rule-based observations, pending approvals |
| My Tasks | Items waiting for you: approvals, returned drafts, close tasks |
| Client Companies | For a CA practice: every company (entity) in the organisation, where its figures come from (ledger or uploads), and what awaits approval |
| Notifications | Notification centre with your preferences |
| Recent Activity | What happened in the companies you can access |
| My Account | Profile, password, authenticator code, active sessions, notification preferences |
| Support | Raise and follow requests to the Super Admin team |

### 2. Accounts

| Item | Plan | What it does |
|---|---|---|
| Accounting Overview | Every plan | Ledger health, unposted items, period status |
| Chart of Accounts | Every plan | Create, edit, deactivate and delete unused accounts |
| Upload Financial Statements | Plan | Income statement, balance sheet and cash flow from CSV or Excel. Lines are mapped once per company and remembered. Posts one journal per period through approval. Re-uploading posts only the differences. Feeds every Finance, Corporate Finance, Investment Banking and Risk screen |
| General Ledger | Every plan | Every posting by account, date and dimension, with drill-down to the journal |
| Journal Entries | Every plan | Create, submit, approve, post, reverse; delete your own drafts |
| Trial Balance | Every plan | Opening, period and closing columns |
| Accounts Payable | Plan | Vendors, bills, vendor notes, payments, allocation, aging, statements. A vendor invoice number entered twice is refused |
| Purchase Orders | Plan | Orders approved by a second person, goods receipts, bills drafted from what arrived, three-way check against the tolerance, possible duplicate bills |
| Accounts Receivable | Plan | Customers with credit limits, invoices, credit notes, receipts, allocation, aging, statements |
| Banking & Reconciliation | Plan | Bank accounts, CSV statement import, matching, reconciliation |
| Collections & Bad Debts | Plan | Overdue customers, three reminder letters, DSO, bad-debt write-off through approval |
| Fixed Assets | Plan | Register, depreciation runs, disposals |
| Inventory & Costing | Plan | Items, warehouses, FIFO, weighted average, LIFO |
| Expenses | Plan | Claims with policy checks and approval |
| Tax Management | Plan | Tax codes, dated rates with approval, returns, filing calendar |
| Intercompany | Plan | Groups, intercompany balances, eliminations |
| Currency Revaluation | Plan | Revaluation of foreign-currency balances |
| Consolidated Statements | Plan | Consolidated income statement, balance sheet and changes in equity |
| Financial Close | Every plan | Period close and reopen with checks |
| Financial Statements | Every plan | Income statement, balance sheet, cash flow and changes in equity; period or year to date; CSV and print |
| Project Accounting | Plan | Projects, costs, revenue recognition |
| Payroll | Plan | Employees, components, payroll runs through approval |

### 3. Finance

| Item | What it does |
|---|---|
| Finance Overview | Performance summary from the ledger |
| Financial Analysis | Horizontal and common-size statements, trends |
| FP&A | Budget against actual variance |
| Budgeting | Budgets by account and period, versions |
| Financial Forecasting | Statistical forecast methods, accuracy |
| Cash Flow Management | 13-week cash forecast |
| Working Capital | Receivable, payable and inventory days |
| Treasury | Cash position across banks |
| Financial Ratios | Ratios from the definitions master, DuPont |
| Performance Management | Same screen as Finance Overview |
| Financial Planning | Assumptions, drivers, scenarios |

### 4. Corporate Finance

| Item | What it does |
|---|---|
| Corporate Finance Overview | All saved models with versions |
| Capital Structure | Debt and equity mix from the ledger |
| Capital Budgeting | NPV, IRR, payback |
| Debt & Financing | Facilities, repayments, covenants |
| Investment Analysis | Investment portfolio |
| Business Performance | Same screen as Finance Overview |
| Financial Modelling | Three-statement projection |

### 5. Investment Banking

| Item | What it does |
|---|---|
| M&A | Deal pipeline filtered to M&A |
| Deal Management | All deals, stages as data, two-person stage approval |
| Due Diligence | Diligence tracker by area |
| Valuation | Football field across methods |
| DCF Analysis | Discounted cash flow |
| Comparable Companies | Trading comparables you enter |
| Precedent Transactions | Transaction comparables |
| LBO Modelling | Leveraged buyout returns |
| Merger Modelling | Accretion and dilution |
| Pitchbooks | Assembled from statements, ratios, valuations and the deal; frozen when a second person approves; print to PDF |
| Transaction Analysis | Closed deals |

### 6. Risk & Compliance

| Item | What it does |
|---|---|
| Financial Risk | Risk register and heatmap |
| Credit Risk | Exposure, concentration, provision matrix, allowance posting |
| Market Risk | Value at risk from returns you enter |
| Liquidity Risk | Cash stress scenarios |
| Operational Risk | Operational loss events |
| Compliance | Obligations and completion history |
| Audit Management | Engagements, sampling, findings, workpapers |
| Regulatory Reporting | Regulatory reporting tracker |
| Close Checklist | Close tasks and balance substantiation |
| Recurring Journals | Scheduled journals |

### 7. Analytics & Intelligence

| Item | What it does |
|---|---|
| Financial Analytics | Report builder, analytics view |
| Business Intelligence | Report builder, BI view |
| KPI Monitoring | KPI tracking |
| Custom Reports | Build, save, export to CSV or Excel |
| Scenario Analysis | Planning scenarios |
| AI Financial Insights | Opens the copilot |

### 8. Automation

| Item | What it does |
|---|---|
| Workflow Automation | Same screen as Rules Engine |
| Rules Engine | Checks with per-organisation rules |
| Scheduled Jobs | Job schedule and run history |
| Approval Workflows | Approval routing above maker-checker |
| Exception Management | Exception queue that clears itself when fixed |
| Automation History | Same screen as Scheduled Jobs |

### 9. Integrations

| Item | Plan | What it does |
|---|---|---|
| Excel / CSV | Every plan | Upload .xlsx or .csv, map columns once, import accounts, customers, vendors, opening balances or journals. Replaces Data Imports |
| PDF Documents | Every plan | Read a statement from a text PDF into the statement upload |
| Zoho Books | Plan | Sign in with Zoho; accounts, customers, vendors and journals; scheduled and incremental |
| Tally | Plan | Tally XML server or XML export file; ledgers, debtors, creditors, vouchers |
| SAP | Plan | OData V2 or V4 entity sets you name; accounts, customers, suppliers, journal entry items |
| Google Sheets | Plan | A sheet range by sign-in or API key |
| Power BI | Plan | Token-protected feed of accounts, trial balance and ledger lines |
| Market Data | Plan | Daily prices from a provider you license |

Every connection has the same controls: credentials stored encrypted and rotated, connection test, datasets to choose, field and value mapping, initial and incremental import, schedule, automatic retries for temporary failures, a log for each run, the last successful sync, refresh now, and disconnect.

### 10. AI Financial Copilot

Nine personas: AI CFO, AI Accountant, AI Financial Analyst, AI FP&A Assistant, AI Auditor, AI Tax Assistant, AI Treasury Assistant, AI Valuation Assistant and AI Investment Banking Assistant. Each one runs read-only tools with your own access, shows its sources, and flags any figure that matches no source. Personas are a master in Super Admin. No AI key is configured, so the copilot does not answer yet.

### 11. Administration (every plan)

| Item | What it does |
|---|---|
| Organisation Settings | Name, locale, defaults |
| Entity Management | Companies, functional currency, fiscal year, accounting standard, periods |
| Users & Permissions | Invite, deactivate, assign roles and companies |
| Roles & Access | What each role can do in this organisation |
| Dimensions | Departments, cost centres and other line tags |
| Exchange Rates | Rates by date |
| Platform Services | Status of the services FinanceAI relies on: calculation engine, sign-in, payments |
| Formula Management | Ratio and KPI formulas with version history |
| Standards & Jurisdictions | Accounting standards and countries in use |
| Subscription & Billing | Current plan, usage, change plan, invoices, checkout |
| Security & Audit | Organisation audit log, sessions, single sign-on |

---

## Known limits

- Several menu items open the same screen: Finance Overview, Performance Management and Business Performance; Workflow Automation and Rules Engine; Scheduled Jobs and Automation History.
- The three plans currently include every feature, so plan restrictions are visible only after features are unticked.
- AI, Stripe and Razorpay need keys before they work.
- See SCOPE-STATUS.md for what is not built.
