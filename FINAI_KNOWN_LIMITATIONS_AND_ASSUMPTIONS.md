# FinAI Suite: known limitations and assumptions

What FinAI does not do yet, what it cannot do without something from outside the repository, and the assumptions its
figures rest on. Kept current with FINAI_GLOBAL_MASTER_IMPLEMENTATION_CHECKLIST.md (2026-11-18).

## 1. Blocked on something outside the repository

| Capability | What is missing | What the product does meanwhile |
|---|---|---|
| Zoho Books, Tally, SAP live connections | A sandbox or customer credentials (OAuth client, organisation id, gateway URL) | Connection pages list the exact values needed; retrieval, mapping, validation and reconciliation are tested against stub servers only. No connection is marked verified |
| Bank feeds | A bank or aggregator agreement and credentials | Bank statements are uploaded as files and reconciled |
| Market data (prices, yields, betas, FX for valuation) | A licensed data provider | Valuation inputs are entered by the user and labelled as user assumptions |
| Tax rates and GST e-invoicing (IRP) | Official rate sources and IRP credentials | Tax codes and rates are entered by the organisation; no IRN is ever generated or invented |
| OCR for scanned PDFs | A licensed OCR engine | Scanned PDFs are refused with the reason; text PDFs are read |
| PowerPoint rendering check | PowerPoint or a PPTX reader on the build machine | Decks are checked structurally in tests (every part, relationship and content type); they have not been opened in PowerPoint during this work |

## 2. Not started

| Item | Note |
|---|---|
| Background job queue (large uploads, ledger imports, recalculation, exports) and real-time events | Work runs in the request, or in the in-process scheduler; a queue needs an infrastructure decision (for example Redis) |
| Diluted EPS | No diluted share count is captured |
| Direct-method cash flow statement | The indirect method only |
| Transaction search across all accounts; customer, vendor and tax code on every journal line; journal list export | |
| Exchange-rate types (average, historical, closing) and a stated conversion policy for translation | Rates are dated with a source; uploaded figures are never converted |
| Binary `.xls` workbooks | Refused with a request to save as `.xlsx` or `.csv` |
| Zoho invoices, bills, payments and tax endpoints; SAP report and dimension sets; Tally reports | Need confirmed field mappings against a real dataset |
| Super Admin analytics redesign, global filter architecture, universal chart and table system | Pages share the header, KPI cards, statuses and empty states; page-specific charts and tables vary (see FINAI_PAGE_IMPLEMENTATION_MATRIX.md) |

## 3. Limitations of what is built

| Area | Limitation |
|---|---|
| PDF export | Uses the PDF standard fonts, which cover Latin-1 only. Characters outside it (Devanagari, CJK, the rupee sign) print as their code point, for example `[U+20B9]`. Amounts carry the currency code, so figures are unaffected; names in other scripts are not readable in the PDF. Excel, CSV and PowerPoint keep every character |
| PDF and PowerPoint layout | Tables only: no charts, no logo, column widths estimated from text length. Very wide reports are shrunk to fit the page |
| Rate limits and sign-in lockout | Counted per API process; correct for one instance only (FINAI_SECURITY_AUDIT.md, GAP-S1) |
| Scheduler | Runs inside the API process; with several instances all but one must set `SCHEDULER_DISABLED=1` |
| Database engines | All tests run on MariaDB 10.4. The container file uses MySQL 8.4; a full test run on it has not been recorded |
| AI assistant | Answers only from its read tools; figures it states that no tool returned are flagged as unmatched, not removed. Cloud providers receive the question and the figures read when an organisation turns them on |
| Anomaly detection | Rules and Benford's test produce investigation signals with reasons and scores. They are not findings of fraud, and thresholds come from the organisation's settings |
| Page sweep | The page matrix was produced on a restored copy of the live database in development mode; production builds have not been swept page by page |

## 4. Assumptions behind the figures

| Assumption | Where it matters | How it is shown |
|---|---|---|
| Figures are in the company's functional currency; nothing is converted silently | Every report and metric | Currency on every KPI card and in "About this report" |
| A missing value is missing, never zero | Every formula | MISSING_INPUT, UNMAPPED or NOT_APPLICABLE with an explanation and what to do |
| Only posted journals count | Statements, ratios, exports | Journals not yet posted are counted in "About this report" and excluded |
| Averages use opening and closing balances; where no opening exists the closing balance is a stated proxy | Turnover ratios, ROE, ROA | ESTIMATED status and the proxy note |
| Credit sales are revenue and purchases are cost of sales unless the company provides them | DSO, DPO | ESTIMATED with the proxy named |
| The reference workbook's primary Balance Sheet and Income Statement are the baseline; alternative worksheets are recorded as conflicts | Regression baseline | `financial_formula_conflicts`; FINAI_FINANCIAL_VALIDATION_REPORT.md |
| Valuation, LBO, merger and forecast inputs (growth, WACC, multiples, leverage) are the user's assumptions | Corporate finance and FP&A models | Model forms are filled from the ledger and the company's saved assumptions where a field names a source; anything else is typed by the user, and fields that could not be filled are listed with the reason. Model results do not yet carry the FORECAST or SCENARIO status of the metric standard (gap) |
| Change between periods is compared with the latest earlier period that has figures; no percentage from a zero base or across a change of sign | KPI cards, comparisons | The change note says which period and why a percentage is withheld |
| Account classification follows the mapping the company confirmed; suggested mappings wait for confirmation | Everything built from uploads | PENDING_REVIEW count on Data Validation and in exports |
