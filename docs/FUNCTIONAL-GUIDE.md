# FinanceAI functional guide

How each part of the user panel works: where its figures come from, what it needs to show anything, which parts follow editable formulas, and what is missing. It describes the application as built on 3 November 2026. For the menu and addresses see [NAVIGATION.md](NAVIGATION.md); for build status, [SCOPE-STATUS.md](SCOPE-STATUS.md).

## 1. How data flows

Every company has one general ledger, the posted journals. Almost everything else reads it.

```
  Bookkeeping in Accounts ─┐
  (journals, invoices,     │
   bills, payments, assets,│
   stock, payroll, tax)    │
                           ├──► Journals ──► approval ──► POSTED ledger ──► statements, ratios, planning actuals,
  Statement / TB uploads ──┤     (maker-checker,                            treasury, corporate finance, risk,
  (CSV, Excel, PDF)        │      or straight to posted                     analytics, AI copilot, overview
                           │      for uploads when the
  Connectors and imports ──┘      company allows it)
  (Excel/CSV, Zoho, Tally,
   SAP, Google Sheets)
```

- **The calculation engine does all arithmetic.** It works in exact decimals, with every formula in one place; nothing on screen is added up in the browser.
- **Only posted journals count.** Drafts, journals awaiting approval and rejected journals never reach a report.
- **Each company keeps its own currency and accounting standard.** Reports are in the company's functional currency.

### Three kinds of dependency

Throughout this guide each section is marked with what it needs:

| Mark | Meaning | Works for a company that only uploads statements? |
|---|---|---|
| **Ledger** | Reads posted journals | **Yes.** An uploaded statement or trial balance posts journals |
| **Records** | Needs bookkeeping records: invoices, bills, payments, bank lines, assets, stock, payroll runs | **No.** Uploads post totals, not these records |
| **Entered** | Runs on figures or lists people type in: assumptions, peers, risks, obligations, returns | Yes, once someone enters them |
| **Formula** | Its calculation follows definitions kept as data, which an administrator can change | Not affected by uploads |

## 2. Uploads: what they fill and what they don't

**Uploads post:** for each period in the file, one journal per company and period. It takes each balance-sheet account to its stated closing balance and each income-statement account to its stated movement, both as differences from what the ledger already holds. Retained earnings takes any balancing difference.

| Section | From uploads |
|---|---|
| Financial statements, trial balance, general ledger | **Filled** |
| Executive overview and accounting overview: KPIs, trends, margins, cash bridge, assets vs liabilities, working capital, health score | **Filled** (health score needs a balance sheet as well as an income statement) |
| Financial analysis, ratios, DuPont, trends, working capital days | **Filled** |
| FP&A actuals, variance, forecasting history | **Filled** (budgets are still entered) |
| Capital structure | **Filled** |
| Pitchbooks: statements and ratio sections | **Filled** |
| Statement of changes in equity, consolidation (when entities are grouped) | **Filled** |
| Analytics report builder (ledger measures) | **Filled** |
| AI copilot answers that read statements and ratios | **Filled** (when an AI key is configured) |

**Uploads don't fill these** (they need bookkeeping records):

| Section | Why it stays empty |
|---|---|
| Accounts Receivable and Payable lists, aging, statements of account | No invoices or bills exist, only totals |
| Collections and bad debts, credit risk concentration, expected credit loss matrix | Built on open invoices by customer |
| Purchase orders and three-way matching | Built on orders, receipts and bills |
| Banking and reconciliation | Needs bank statement lines |
| Treasury cash position and FX exposure | Reads cash accounts registered as bank accounts; an uploaded cash balance has no bank account behind it |
| Fixed assets register and depreciation | Needs the assets |
| Inventory valuation and costing | Needs stock movements |
| Expenses, payroll, project accounting | Need claims, employees, runs and projects |
| Tax returns | Built from tax lines on documents |
| A/R and A/P aging card on the overview | Shows the receivable and payable *balances* from the ledger instead |

**How an upload is read** (Integrations & Data → Statement Upload, or PDF Documents):
1. Every sheet of a workbook is read. A sheet with Debit and Credit columns is a **trial balance**; any other sheet is a **statement** (income statement, balance sheet or cash flow), identified from its name, then its headings and lines.
2. **Periods** come from the column headings or the Period column ("FY 2024", "Mar-25", "31/12/2025"). For a company whose year starts in April, "FY 2024" means the year ending 31 March 2024. A date nobody can read is left for a person to choose.
3. **Currency:** a trial balance in a different currency from the company is refused, with the reason.
4. **Subtotals and settings** are recognised from editable patterns (total, gross profit, EBITDA, net income, net revenue, dataset version, FX rate and others) and ignored, so nothing is counted twice.
5. **Matching:** each other line is matched to an account in this order:
   1. the mapping saved for this company;
   2. an account with the same name;
   3. the retained earnings account;
   4. an account with the same code, the same type and a word of its name in common;
   5. a new account, using the file's own code and name, typed by the editable line rules ("Sales & Marketing" is an expense, "Accumulated depreciation" a fixed-asset contra).
6. **Several files and sheets merge by period:** a new year is added beside the earlier ones, and a year sent again replaces its figures.
7. **Analyse** checks the result, then posts it. If the company requires approval for uploads (Organisation Settings), it waits for a second person instead. Re-uploading the same figures posts nothing, and only differences are posted.

## 3. Section by section

### Workspace

| Page | How it works | Depends on |
|---|---|---|
| **Overview** (executive dashboard) | **Range:** month to date, fiscal quarter to date or year to date, against the same range before it.<br>**KPI cards:** revenue, gross profit, EBITDA, net income, cash, operating cash flow.<br>**Trend:** monthly, with quarters and years following the financial year; margins; the cash flow bridge (indirect method); cash with runway (cash ÷ average fall over the last three months, only when cash is falling); assets vs liabilities; working capital.<br>**Health score:** each component scores between a weak and a good threshold, and no score is given when under 60% of the weight can be measured.<br>**Insights:** observation rules.<br>**Operations:** approvals waiting, deadlines, recent postings, bank matching, integration health.<br>Opens on the latest finished period with figures. | Ledger; Formula (health score, observation rules, KPI list); Records for the aging card |
| **My Tasks** | Tasks with assignee, priority, status, due date, comments and attachment references; history from the audit trail. Also lists journals waiting on your role. | Entered |
| **Client Companies** | Each company you can access: currency, standard, whether figures come from bookkeeping or uploads, open period, team size, items awaiting approval. | Ledger (posting dates and counts) |
| **Notifications** | Approvals waiting, tasks given to you, failed syncs, automation exceptions, support replies; read and unread. | Derived from the other sections |
| **Recent Activity** | The audit trail, by day, filtered by record type, person and words. | Audit trail |
| **My Account, Support** | Profile, password, two-step sign-in, sessions, notification preferences; support requests to the platform team. | Entered |

### Accounts

| Page | How it works | Depends on |
|---|---|---|
| **Accounting Overview** | **Balances:** revenue, expenses, net profit, cash, receivables, payables, assets and liabilities for the period.<br>**Checks:** whether the trial balance balances.<br>**Waiting and open:** journals waiting by status, unmatched bank lines, open periods, recent postings. | Ledger |
| **Chart of Accounts** | **Accounts:** each has a code, a name and a type; the type sets its statement, section, normal side and cash flow treatment.<br>**Control accounts:** fixed by role (receivables, payables and others) and only moved by their subledger. | Entered |
| **General Ledger** | Postings for an account with a running balance, filtered by date and dimension. | Ledger |
| **Journal Entries** | **Lines:** debits must equal credits, checked by the engine and again in the database.<br>**Approval:** the preparer cannot approve their own journal (maker-checker), and posting needs an open period.<br>**Corrections:** a posted journal is never changed, only reversed. | Entered |
| **Trial Balance** | Opening, period and closing debits and credits per account, with a balance check. | Ledger |
| **Accounts Payable, Purchase Orders** | **Bills and payments:** vendors, bills, credit notes and payments, matched against each other, with aging.<br>**Purchase orders:** approved by a second person; goods receipts are recorded against them.<br>**Matching and duplicates:** a bill above the value received plus the tolerance is refused (three-way match), and a vendor invoice number entered twice is refused. | Records |
| **Accounts Receivable, Collections & Bad Debts** | **Invoices:** customers with credit limits, invoices, credit notes and receipts, with aging and statements of account.<br>**Collections:** three reminder letter levels (wording kept as a master) and days sales outstanding.<br>**Bad debts:** written off as an approved credit note. | Records; Formula (reminder wording, aging buckets) |
| **Banking & Reconciliation** | Bank accounts, statement import from CSV, matching statement lines to ledger lines, reconciliation. | Records |
| **Fixed Assets** | Register, depreciation runs by method, disposals; posts through journals. | Records; Formula (depreciation methods, asset class templates) |
| **Inventory & Costing** | Items and warehouses; FIFO, weighted average or LIFO (where the standard allows); write-downs. | Records; Formula (costing methods by standard) |
| **Expenses** | Claims with policy checks and approval, reimbursement. | Records |
| **Tax Management** | **Setup:** tax codes, with rates dated and approved.<br>**Returns:** built from the tax lines on documents; filing calendar.<br>**Country packs:** draft starting points only. | Records; Formula (rates, which a qualified person must confirm) |
| **Intercompany, Currency Revaluation, Consolidated Statements** | **Intercompany:** transactions between group entities and their elimination.<br>**Revaluation:** foreign-currency balances revalued at closing rates.<br>**Consolidation:** statements translated and consolidated, with non-controlling interests. | Ledger of each entity; Entered (exchange rates) |
| **Project Accounting, Payroll** | **Projects:** costs, allocations and revenue recognition.<br>**Payroll:** runs through approval, final settlements. | Records |
| **Financial Close, Close Checklist** | **Periods:** generated by financial year, then closed or reopened with checks.<br>**Checklist:** prepared and reviewed by different people, with balance substantiation. | Ledger; Entered |
| **Recurring Journals** | Templates that create journals on a schedule; the journals go through approval. | Entered |
| **Financial Statements** | Income statement, balance sheet, cash flow (indirect) and changes in equity, for the period or year to date, with comparatives; CSV and print. | Ledger; Formula (statement layouts) |

### Finance

| Page | How it works | Depends on |
|---|---|---|
| **Finance Overview, Financial Analysis** | Headline measures, horizontal and common-size statements, trends. | Ledger; Formula (analysis measures) |
| **Financial Ratios** | Each ratio is a numerator measure over a denominator measure, with a multiplier, optional averaging and days basis, taken from its definition. Ratios outside their review range are flagged. DuPont analysis follows its step definitions. Peer figures are entered. | Ledger; **Formula** (ratio definitions, DuPont steps); Entered (peers) |
| **Working Capital** | Receivable, payable and inventory days; cash conversion cycle. | Ledger; Formula |
| **FP&A, Budgeting, Forecasting, Planning, Scenarios** | **Budgets:** entered by account and month in versions that are approved.<br>**Actuals:** come from the ledger, with variance worked out against the budget.<br>**Forecasts:** use statistical methods on ledger history, with accuracy tracked.<br>**Drivers:** formulas typed in by planners, checked and evaluated by the engine.<br>**Scenarios:** compare versions. | Ledger (actuals); Entered (budgets, assumptions); **Formula** (driver formulas people write; planning views and tags) |
| **Cash Flow Forecasting** | 13-week forecast from scheduled items and history, with stress scenarios. | Records (bank accounts) and Entered |
| **Treasury** | **Cash position:** by bank account and currency.<br>**Investments and FX/rate exposure:** reported alongside. | **Records (bank accounts)**; Entered (holdings) |

### Corporate Finance

| Page | How it works | Depends on |
|---|---|---|
| **Corporate Finance Overview** | Every saved model, with its versions and the basis of each figure (measured, modelled or entered). | — |
| **Capital Structure** | Debt, equity and leverage, from the ledger. | Ledger |
| **WACC, Capital Budgeting, Investments, Financial Modelling** | **Inputs:** assumptions typed in, labelled as entered.<br>**Results:** the engine works out NPV, IRR, payback, WACC and CAPM, and three-statement projections. | **Entered** |
| **Debt & Financing** | **Facilities:** repayment schedules, rate changes, covenants and tests.<br>**Drawdowns and repayments:** post to the ledger. | Entered; Records (bank accounts for posting) |

### Investment Banking

| Page | How it works | Depends on |
|---|---|---|
| **Deal Management, M&A, Due Diligence, Transaction Analysis** | One deal pipeline. **Stages:** kept as data, moved by a second person.<br>**Due diligence:** tasks by workstream.<br>**Views:** the M&A, due diligence and closed-deal pages are filters of the same pipeline. | Entered |
| **Valuation, DCF, Comparables, Precedents, LBO, Merger** | Each model's assumptions, peers and transactions are typed in; the engine values them. The football field brings the methods together. | **Entered** |
| **Pitchbooks** | Assembled from statements and ratios (ledger), valuation models and the deal; frozen when a second person approves. | Ledger; Entered |

### Risk & Compliance

| Page | How it works | Depends on |
|---|---|---|
| **Financial Risk** | Risk register and heatmap. | Entered; Formula (categories, ratings) |
| **Credit Risk** | **Exposure and concentration:** by customer, from open invoices.<br>**Allowance:** a provision matrix sets the allowance, which posts through approval. | **Records** (receivables); Formula (rates by age) |
| **Market Risk** | Value at risk from return series that people enter. | **Entered** |
| **Liquidity Risk** | Stress scenarios on the cash forecast. | Records (bank accounts); Formula (scenarios) |
| **Operational Risk** | Loss events and actions. | Entered |
| **Compliance, Regulatory Reporting** | Obligations people maintain, with due dates and completion history. No statutory calendar is built in. | Entered |
| **Audit Management** | Engagements, reproducible samples of posted journals, findings, workpapers. | Ledger (samples); Entered |

### Analytics & Intelligence

| Page | How it works | Depends on |
|---|---|---|
| **Custom Reports & BI, Financial Analytics, KPI Monitoring** | Report builder on ledger measures; saved reports, management packs, schedules (recorded, not emailed), KPI tracking; CSV and Excel export. | Ledger; Formula (KPI definitions) |

### Automation

| Page | How it works | Depends on |
|---|---|---|
| **Rules & Workflows, Exception Management** | Checks run on a schedule against the ledger and records. A new hit opens an exception, and an exception clears itself when the cause is fixed. | Ledger and Records; Formula (checks, thresholds) |
| **Approval Workflows** | Approval routing above maker-checker, for example by amount. | Entered |
| **Scheduled Jobs & History** | Jobs (checks, connector syncs) with their history. | — |

### Integrations & Data

| Page | How it works | Depends on |
|---|---|---|
| **Connections & Sync** | Every connector, its priority, how its data is obtained, and the last successful sync. | — |
| **Statement Upload, PDF Documents** | See section 2. PDFs must contain selectable text. | Formula (line rules, subtotal wording) |
| **Excel / CSV, Zoho Books, Tally, SAP, Google Sheets** | **Connection setup:** encrypted credentials, a connection test, datasets, field and value mapping.<br>**Syncing:** initial and incremental syncs, schedules, retries and a log per run.<br>**Validation:** imported records pass the same checks as a file import, and journals still need approval. | Entered (credentials, mapping) |
| **Power BI** | Token-protected feed of accounts, trial balance and ledger lines. | Ledger |
| **Market Data** | Daily prices from a provider the company licenses. | Entered (provider and key) |

### AI Financial Copilot

Nine personas, kept as data. The copilot answers with read-only tools that run with the person's own access, shows its sources, and flags figures that match no source. **It needs an AI key configured by the platform operator; none is configured, so it does not answer yet.**

### Administration

| Page | How it works |
|---|---|
| **Organisation Settings** | Name, defaults, two-step sign-in requirement, whether uploaded statements need a second person's approval. |
| **Entity Management** | Companies, functional currency, financial year, accounting standard, periods. |
| **Users & Permissions, Roles & Access** | Invitations, roles, company access. |
| **Dimensions, Exchange Rates** | Line tags (departments, cost centres); dated rates. |
| **Formula Management** | Ratio and KPI definitions with version history. |
| **Platform Services** | Status of the services FinanceAI relies on. |
| **Standards & Jurisdictions, Subscription & Billing, Security & Audit** | Standards in use; plan, usage and invoices; audit log and sessions. |

## 4. Formulas kept as data

These change results when an administrator or platform operator edits them; no code change is needed. Everything else is a fixed calculation in the engine.

| What | Where it is edited | What it changes |
|---|---|---|
| Ratio definitions (numerator, denominator, multiplier, averaging, days, review range) | Super Admin masters, Formula Management | Every ratio, working capital days |
| DuPont steps | Super Admin masters | The DuPont analysis |
| KPI definitions | Super Admin masters | Which measures appear as KPIs; the measures are fixed engine calculations |
| Observation rules (metric, threshold, direction) | Super Admin masters | Insights on the overview |
| Health score components and bands | Super Admin masters | The health score |
| Statement layouts | Super Admin masters | Line order and wording of statements |
| Uploaded line rules, subtotal wording | Super Admin masters | How uploads are matched and which lines are ignored |
| Aging buckets, reminder letters | Super Admin masters | Aging columns, collections letters |
| Depreciation methods, costing methods by standard | Super Admin masters | Asset and stock calculations |
| Tax rates | Tax Management, approved by a second person | Tax on documents and returns |
| Planning driver formulas | Typed in by planners in a plan version | Driver-based plan lines |
| Automation checks and thresholds | Super Admin masters and Automation rules | Exceptions raised |

## 5. Gaps

**Data and uploads**
1. **Uploads only feed what reads the ledger.** Every section marked Records in section 3 stays empty for a company that only uploads statements, including receivables and payables detail, banking, the treasury cash position, assets, stock, payroll, projects and tax returns.
2. **A summary of headline figures is not a statement.** A file listing gross revenue, net revenue and profit lines can still be posted with subtotals that the patterns don't recognise. Szaigam's March 2024 upload ("testing") double-counted revenue (505,000,000,000) and needs reversing by a second user.
3. **No one-person correction.** Reversing a posted upload needs a second person, even when uploads post without approval.
4. **Annual figures post on the year's last day**, so monthly trends show the whole year in one month.
5. **No OCR.** Scanned PDFs cannot be read.
6. **No currency conversion.** An upload in another currency is refused rather than converted, and reports are in each company's functional currency only.

**Calculations and models**

7. **The health score needs a balance sheet.** With only an income statement, too little can be measured and no score is shown.
8. **Valuation and corporate models start from blank assumptions.** They are not pre-filled from the ledger, except capital structure.
9. **No market data or peer database is supplied.** Comparables, precedents, value at risk and market prices use what the customer enters or licenses.
10. **No dimensional reports.** Dimensions tag journal lines, and the ledger filters by them, but no report breaks down by dimension.

**Connections and services**

11. **Not yet working without keys:** the AI copilot (no AI key), Stripe and Razorpay, Zoho Books and Google sign-in (OAuth clients). Zoho, Tally and SAP are tested only against stand-ins shaped like their published APIs.
12. **Not connected:** email, object storage (attachments are references to where a file is kept) and bank feeds.
13. **No statutory tax rates or compliance calendar is built in.** Country tax packs are unverified starting points.
14. **No API management page.** Connectors cover outside systems, but there is no page for managing API keys.

**Layout and wording**

15. **Remaining shared screens.** Some menu items still open one page with a different filter (deal views, compliance and regulatory reporting, report builder sections). This is deliberate; see NAVIGATION.md.
16. **Text is English only.** Dates and numbers follow each user's locale.
