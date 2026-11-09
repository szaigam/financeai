# Scope status

Written for whoever plans the next phase. A module is listed as built only if it works end to end against the API and has been exercised. The master specification reached this project truncated at section 3.2 T (Equity & Investment Analysis); everything after that point has not been read and is not reflected here.

## Must be resolved before production

1. **Tested on MariaDB 10.4, not Oracle MySQL 8.** The local server is XAMPP's MariaDB. The schema is written for both, but MySQL 8 itself has not been run.
2. **Docker files are untested.** `docker-compose.yml` and the Dockerfiles have not been built, because Docker is not installed here.
3. **Local database uses `root` with no password.** Create a dedicated least-privilege user before any shared environment.
4. **No real external call has been made.** No Claude, Stripe or Razorpay request has run, because no keys exist here. Those paths are tested with fakes and documented signature schemes.
5. **Sign-in gaps.** SAML and WebAuthn are not built. Sign-in and sign-up are limited per address (`auth_requests_per_minute`), but sign-up has no email verification, and `signup_enabled` turns it off. The general request limit (`api_requests_per_minute`) is off until load testing gives a figure. Email is not connected, so invitation links are shown to whoever creates them.
6. **Lockouts, request limits and the scheduler assume one API instance.** More than one needs Redis or another shared lock.
7. **Roles are platform-wide.** Super Admin edits them for every organisation. Tenant-defined roles are not built.
8. **No security review, load test or accessibility audit has been done.** The performance targets in the brief are unmeasured.

## Built

| Area | Delivered |
|---|---|
| Design foundation | Tokens, component set, database-driven navigation, entity and period selectors, responsive layout, sample-data banner |
| Sign-in and user panel | Password, TOTP, OIDC, invitations, one sign-in page; My Account with profile, password, two-step, sessions and notification preferences |
| Super Admin | Separate operator sign-in with mandatory TOTP; dashboard, system monitoring, tenants, support, announcements, plans, payments, gateways, 90+ masters, role and permission matrix, platform settings, security and operators, audit log |
| Super Admin masters | Every shared configuration table, editable, with field types, choices and required flags read from the schema. Behaviour-bearing rows are wording-only; tables holding organisation data are refused |
| Panel linking | Plan modules enforced in the API and sidebar; per-organisation module overrides with a reason; plan chip and notices in the top bar; announcements; support requests between the two panels; master changes reach workspaces immediately |
| Plan features | Plans tick individual features. The API and sidebar refuse anything not ticked, model types follow their feature, and Super Admin can grant or withhold one feature for one organisation. Core bookkeeping, workspace and administration come with every plan |
| Uploaded statements | Income statement, balance sheet and cash flow from CSV or Excel; line mapping remembered per company; subtotals ignored; one journal per period through approval, balanced to retained earnings; uploaded cash flow checked against the derived change; re-uploading posts only differences |
| Client companies | A practice's companies as entities in one organisation, listed with where their figures come from and what awaits approval |
| Subscriptions | Plans, limits, trials, usage, plan changes, invoices, Stripe and Razorpay hosted checkout adapters, verified webhooks, manual payments |
| Executive overview | KPIs by role, explained; database-defined charts with table views; rule-based observations |
| Accounting | Chart of accounts, General Ledger, journals with maker-checker, Trial Balance, statements, close, recurring journals |
| Receivables and payables | Parties, documents, notes, payments, allocation, aging, statements, reconciliation |
| Collections | Overdue customers from the aging, three reminder levels with letters as masters, DSO, bad-debt write-off as an approved credit note to expense or the credit-loss allowance, applied to the invoice |
| Purchasing | Purchase orders approved by a second person, goods receipts, bills drafted from what was received, three-way check at bill submission with the tolerance in platform settings, the same vendor invoice number refused twice, same-amount bills listed for review |
| Statement of Changes in Equity | A column per equity account plus accumulated results, opening balance, result for the period and every equity journal, checked against balance-sheet equity |
| Banking | Accounts, CSV import, matching, reconciliation |
| Tax | Codes, dated rates with approval, draft country packs, returns, filing calendar |
| Fixed assets, inventory, expenses | Registers, depreciation, disposal; FIFO, weighted average and LIFO; claims with policy checks |
| Projects and payroll | Project accounting, revenue recognition, payroll runs through approval |
| Intercompany and consolidation | Groups, eliminations, translation, revaluation, consolidated statements |
| Planning | Budgets, forecasts, statistical methods, assumptions, drivers, scenarios, variance, accuracy |
| Financial analysis | Ratios, DuPont, horizontal and common-size statements, trends, working capital, peers you enter |
| Treasury | Cash position, 13-week forecast, stress scenarios, debt facilities, covenants, investments, FX and rate exposure, ledger tie-out |
| Corporate finance and valuation | Capital budgeting, WACC, three-statement model, DCF, comparables, precedents, LBO, merger, sum of the parts, equity, portfolio, earnout, purchase price allocation, football field, capital structure from the ledger. Every model is versioned and labelled |
| Investment banking workspace | Deal pipeline with stages as data, two-person stage approval, diligence tracker, timeline; pitchbooks assembled from statements, ratios, valuations, models and the deal, frozen when a second person approves, printable as PDF |
| Risk | Register and heatmap, credit exposure, concentration, provision matrix with the allowance posted through approval, operational events, value at risk from returns you enter |
| Audit and close | Engagements, reproducible sampling from posted journals, findings, workpapers, close checklist, balance substantiation, statement of evidence |
| Compliance | Obligations you maintain, regulatory reporting tracker, completion history |
| AI copilot | Personas as data; read-only tools running with the user's own access; sources, usage and every tool call stored; figures matching no source called out |
| Automation | Checks with per-tenant rules, exception queue that clears itself, approval routing above maker-checker, scheduled job with history |
| Integrations | One connector framework: encrypted credentials with rotation, connection test, OAuth sign-in, dataset selection, field and value mapping, initial and incremental import, schedules, retries with a growing wait for network and service errors, a log for every run, last successful sync, manual refresh, disconnection. Inbound data goes through the import checks, and journals still need approval. Connectors: Excel / CSV (with mapping, replacing Data Imports), PDF statements (text PDFs), Zoho Books API v3, Tally XML over HTTP or export file, SAP OData V2/V4, Google Sheets API v4, Power BI web feed with a token, licensed market data prices. Each is a plan feature |
| Notifications and search | Notification centre, recent activity, global search, all access-scoped |

### Partly built

- **AI providers:** only the Claude adapter exists. OpenAI and Gemini rows refuse clearly until an adapter is written. Real model calls have not been exercised.
- **Currency:** reports show the entity's functional currency, so the top-bar currency is a label rather than a selector.
- **Dimensions:** journal and document lines carry them and the ledger filters by them. Reports by dimension are not built.
- **Internationalisation:** dates, numbers and right-to-left direction follow each user's locale. Interface text is English only.
- **Exports:** CSV, Excel from the report builder, and browser print. No branded PDF, and scheduled reports are recorded rather than sent.
- **Uploaded statements:** annual figures post on the period end, so monthly trend views show the year in one month; year-to-date and annual views are correct. PDF statements are not read. Each company's uploads need a second person to approve, so a one-person practice needs another user with approval rights.
- **Deleting:** drafts and unused records can be deleted. Posted entries cannot, by design; they are reversed.
- **Integrations:** tested against local stand-ins shaped like each vendor's published API, not against real Zoho, Google, SAP or Tally systems, because no accounts or keys exist here. Zoho and Google sign-in need an OAuth client (environment or per connection). Incremental sync for Zoho is filtered on change time after reading the list; Google Sheets has no change marker, so unchanged rows are recognised and skipped. A record changed at the source after import is reported, not overwritten. PDF reading needs selectable text; scanned PDFs need OCR, which is not connected. Power BI scheduled refresh needs the feed reachable from the internet.
- **Evidence:** diligence, workpapers and close evidence are references to where a document is held, because object storage is not connected.

## Not built

- **Receivables gaps:** recurring and proforma invoices, reminders sent by email (letters are printed or copied), customer profitability, refunds of unapplied cash.
- **Payables gaps:** invoice OCR, vendor onboarding, bulk payment files, withholding tax, retention. Goods receipts do not post an accrual; the bill posts the cost.
- **Inventory gaps:** standard costing, specific identification, manufacturing, aging, stock count sheets, valuation at a past date.
- **Banking gaps:** bank feeds, cheques, petty cash, transfers between bank accounts.
- **Tax gaps:** pack rates are unverified starting points that a qualified person must confirm. No US or other EU packs, thresholds, reverse charge, withholding, income or deferred tax, e-invoicing, or submission to any authority.
- **Fixed asset gaps:** CWIP, leases, impairment, revaluation, tax depreciation.
- **Accounts:** formal year-end close to retained earnings, Notes to the Financial Statements. The equity statement lists journals individually rather than by kind (share issues, dividends), because journals carry no such tag.
- **Pitchbooks:** built. No sidebar item is shown as Planned any more.
- **Platform:** ClickHouse, object storage, Terraform, OpenTelemetry, help centre.
- **Any section of the specification after 3.2 T.**

## Suggested order

1. Send the rest of the specification.
2. Connect real keys and exercise Claude and one payment gateway in test mode.
3. Connect object storage and email, which replaces several reference-only fields and shown links.
4. Run the security review, then the accessibility and load tests.
