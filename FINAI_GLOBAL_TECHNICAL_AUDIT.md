# FinAI Suite: global technical audit

Audit of the repository as it stands on 2026-11-17 (after commit `aa31c86`), against "Prompt 1: global architecture, database,
data ingestion and accounting data foundation". It records what exists, what was wrong and has been fixed, and what is
still missing. Status of each item is tracked in `FINAI_GLOBAL_MASTER_IMPLEMENTATION_CHECKLIST.md`.

## 1. Shape of the system

| Layer | Technology | Size |
|---|---|---|
| Web | Next.js (app router), React Query, Tailwind v4 design tokens, ECharts | 107 pages; navigation from the `modules` table (13 groups) |
| API | NestJS, one AppModule, plugins auto-loaded from `src/modules/*/index.ts` | 58 controllers, 669 routes |
| Calculation engine | Python FastAPI, `Decimal` throughout; amounts cross the wire as decimal strings only | 20 plugins |
| Database | MariaDB 10.4 (XAMPP), forward-only migrations split on `-- @@` | 394 tables, 87 migration files (latest 090) |
| Tests | `node:test` against a disposable database per module; `pytest` for the engine | 48 API test modules, 27 engine test files |

Financial figures are computed in the engine, not in the API or browser. The API reads the ledger, passes rows to the
engine and returns its result; the browser formats only.

## 2. What works (verified by tests)

- **Double-entry ledger.** `journals` and `journal_lines` with transaction currency, rate and base amounts; the engine
  validates that every journal balances (`/v1/journal/validate`). Maker-checker (draft, submit, approve, post), reversal
  journals (`reversal_of_id`, `reversed_by_id`), period close and reopen, and an append-only `audit_log`.
- **Trial balance.** Opening, period and closing debit and credit per account, with profit and loss accounts opening at
  the fiscal year start and earlier results on one line (`services/calc/app/ledger.py`).
- **General ledger.** Per account, any date range, running balance computed by the engine, filter by dimension
  (cost centre, department, project through `journal_line_dimensions`), drill to the journal.
- **Statement and trial balance import.** CSV, XLSX (every sheet, hidden sheets reported) and text-layer PDF tables;
  statement classification, period detection, a preview with problems that block posting, approval of uploads where the
  organisation asks for it, and the posted journals linked to the upload (`statement_import_journals`).
- **Sub-ledger reconciliations** for receivables, payables, fixed assets, inventory and each bank account.
- **Tenant isolation.** Every tenant table is filtered on `tenant_id`; a company outside the person's access returns 404.
  `security-probe.test.ts` sends every route a request from another organisation.
- **Currency.** Source currency is kept on every line with its rate; base amounts are in the company's functional currency;
  reports never add different currencies.

## 3. Defects found and fixed in this increment

| Finding | Effect | Fix | Evidence |
|---|---|---|---|
| Uncertain account mappings were approved automatically | A line matched only by a phrase rule, or a brand new account created from wording, posted without anyone seeing it | Every mapping records its method and confidence (`mapping_methods`); methods marked `needs_review` wait as `PENDING_REVIEW`, and an upload cannot post until a person confirms them | `data-foundation.test.ts` |
| Mapping changes overwrote the previous mapping | No history of who mapped a line to what | `statement_line_map_history` keeps every suggestion, confirmation, change and removal | `data-foundation.test.ts` |
| Onboarding from a file assumed India, INR, Ind AS and an April year when the file did not state them | Companies booked in a currency nobody chose | The person's choice, else the file's Company_Profile sheet; otherwise the upload is refused with the missing fields. Standards are matched against `accounting_standards`, not hard-coded strings | `data-foundation.test.ts` |
| CSV files could only use commas | Semicolon files and decimal commas (1.234,56) could not be read | Configurable delimiter, decimal and thousands separators per file | `data-foundation.test.ts` |
| Trial balance checked only that totals agree | Suspense balances and reversed postings went unnoticed | Checks for balanced opening, period and closing totals, uncleared suspense accounts (tagged, never guessed from names) and balances against their kind, each with expected, actual, difference and action | `test_trial_balance_checks.py` |
| No duplicate journal detection | A journal entered twice posted twice silently | Journals with the same company, date and identical lines are shown on the journal and on Data Validation for a person to judge | `data-foundation.test.ts` |
| Reconciliations lived on five separate pages in five formats | No single view of what agrees | Reconciliation Centre: one format (expected, actual, difference, status, source, explanation, action); an area that cannot be checked says NOT_CONFIGURED or NO_DATA instead of passing | `data-foundation.test.ts` |
| Close page tie-outs queried roles that do not exist (earlier increment) | The receivables and payables tie-outs never appeared | Correct roles | `treasury.test.ts` |

## 4. Duplicate functionality

- Statement uploads (`statement_imports`) and file imports (`import_batches`, for chart of accounts, customers, vendors,
  journals and opening balances) are two import paths. They serve different data (statements versus master data and
  journals) and both feed the same ledger, so neither is removed. Import History now lists both, with connector syncs.
- The brief's logical tables map onto existing ones rather than new copies: `chart_of_accounts` is `accounts`,
  `account_mappings` is `statement_line_maps`, `general_ledger` is the posted `journal_lines`, `trial_balances` is computed
  from them, `import_jobs`/`import_records` are `statement_imports`/`statement_import_lines` and `import_batches`/`import_rows`,
  `reconciliation_results` are computed on request, and the calculation tables are `financial_formula_*` and
  `financial_calculation_*`. Creating the brief's names as new tables would duplicate data; see the data architecture document.

## 5. Missing functionality (open)

| Item | Status | Reason |
|---|---|---|
| OCR for scanned PDFs | BLOCKED | No OCR engine is installed or licensed. Scanned PDFs are refused with that reason; text-layer PDFs are read. |
| The older binary `.xls` format | NOT_STARTED | Needs a BIFF reader; the file is refused with a request to save as `.xlsx` or `.csv`. |
| Transaction-level general ledger import with customer, vendor and tax code per line | NOT_STARTED | Journals import through `import_batches` carries account, amounts and dimensions; customer, vendor and tax code per line are not columns of `journal_lines`. |
| Cross-account transaction search (all accounts in one list with filters) | NOT_STARTED | The ledger view is per account; journals list by status. |
| Exchange-rate type (average, historical, closing) on `exchange_rates` | NOT_STARTED | Rates have a date and source; the rate type is not a column. |
| CSV format options on the master-data import path (`/org/imports`) | NOT_STARTED | Statement uploads have them; the master-data importer still reads commas only. |

## 6. Security and performance notes

- Secrets: connector credentials are encrypted at rest (`credentials_enc`); none are sent to the browser.
- Support sessions are request-bound, read-only and audited (earlier increment).
- Query shape: the trial balance reads balances for three ranges in parallel and the engine merges them; duplicate
  detection narrows candidates by date, line count and total in SQL before comparing lines, so it does not load every
  journal. The test databases run with `ONLY_FULL_GROUP_BY`, which caught one query during this audit.
- 265 of 394 tables have no `tenant_id`: platform reference data (currencies, standards, statuses, kinds) or child rows
  reached only through a tenant-scoped parent (`journal_lines` through `journals` also carries `tenant_id` directly).
