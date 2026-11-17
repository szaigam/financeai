# FinAI Suite: global financial data architecture

One canonical model: every source ends as balanced, posted journals in `journals` and `journal_lines`, and every report,
ratio, plan, valuation and risk measure reads those. Nothing downstream reads a source file directly.

## 1. The pipeline and where each stage lives

| Stage | Where | Notes |
|---|---|---|
| Source systems | Statement uploads (CSV, XLSX, PDF), file imports (`/org/imports`), connectors (`connections`, `sync_runs`), manual journals | Connectors refuse with `PROVIDER_NOT_CONFIGURED` until credentials exist; nothing is simulated |
| Ingestion and raw storage | `statement_imports`, `statement_import_columns`, `statement_import_lines` (each line's own wording and amounts as read); `import_batches`, `import_rows` (each row as received, with its errors) | The raw record is kept apart from the posted journal |
| Extraction | `src/modules/statements/spreadsheet.ts` (CSV and XLSX), engine `/v1/documents/pdf-table` (PDF text layer) | Hidden sheets are reported; scanned PDFs are refused (no OCR) |
| Classification | `statement_kinds`; sheet names and Debit/Credit headers for trial balances | Reference sheets (data dictionary, instructions) are skipped and listed |
| Validation | Upload preview (`problems` block posting); import row errors; engine journal validation | Invalid rows are rejected with a reason, never skipped silently |
| Account mapping | `statement_line_maps` (current), `statement_line_map_history` (every change), `mapping_methods` (confidence, needs review) | See section 3 |
| Normalisation | Line keys (lower case, punctuation removed); amounts to plain decimals in the company's sign convention | CSV numbers in the file's own format (see ingestion specification) |
| Duplicate detection | Same period columns twice in one upload; the same figures already in the ledger (nothing to post); journals with the same date and lines | Possible duplicate journals are shown, never deleted automatically |
| Reconciliation | Sub-ledgers and registers against control accounts; bank statements against the ledger | Reconciliation Centre, one result format |
| Canonical records | `journals` and `journal_lines`, posted through maker-checker | Posted rows are never edited; corrections are reversing journals |
| Calculation | Python engine; formula registry and calculation runs (`financial_formula_*`, `financial_calculation_*`) | Missing inputs are named, never filled with zero |
| Analysis and reporting | Reports, analysis, planning, valuation and risk modules | All read posted journals |

## 2. Lineage carried by every financial record

| Requirement | Where it is held |
|---|---|
| Tenant | `tenant_id` on every tenant table, filtered in every query |
| Company / legal entity | `journals.entity_id`, `legal_entities` |
| Reporting period | `journals.period_id`, `journals.journal_date`, `accounting_periods` |
| Currency | `journal_lines.txn_currency`, `exchange_rate`, `base_debit` and `base_credit` in the entity's functional currency |
| Source system | `journals.source` (`MANUAL`, `STATEMENT_IMPORT`, connector, sub-ledger process) |
| Source file or transaction reference | `journals.reference`, `narration`; `statement_imports.title` and the file name in the audit log entry `statements.file_read` |
| Import ID | `statement_import_journals` (upload to journal), `sync_runs.import_batch_id` |
| Mapping ID | `statement_line_maps` keyed by company, statement and line, with its history |
| Version | Journals are immutable once posted; a correction is a new reversing journal linked by `reversal_of_id` |
| Created timestamp and author | `journals.created_at`, `created_by`, `submitted_by`, `approved_by`, `posted_by`, `posted_at` |
| Audit reference | `audit_log` (append-only, sequenced per tenant) |

The original upload is kept separately from what was posted: `statement_import_lines` holds the file's wording and figures,
`journal_lines` what was posted, and `statement_import_journals` links the two.

## 3. Account mapping

A mapping says what an uploaded line is: an account, not posted (a total, heading or memo), or the net change in cash
(checked against cash, not posted). Mappings belong to the company and the statement, so the next upload of the same line
needs no work. The engine that finds them (`automap.ts`) tries, in order: an account of the same name; the account holding
a control role the wording names; an account with the same code and a shared word; otherwise a new account of the kind the
wording suggests. Each method has a confidence and may need review (`mapping_methods`, editable data):

| Method | Confidence | Needs a person |
|---|---|---|
| Chosen by a person | High | no |
| Same account name | High | no |
| Total or memo line | High | no |
| Control account by wording | Medium | yes |
| Same code and a shared word | Medium | yes |
| New account by wording | Low | yes |

A mapping that needs a person is `PENDING_REVIEW`. The upload's preview lists it as a problem, so nothing posts until it is
confirmed or changed (on the upload or on the Account Mapping page). Many uploaded lines can map to one account (many to
one); a line maps to one account (one to one). Splitting one uploaded line across several accounts (one to many) is not
supported: such a line should be uploaded at the detail it is posted at.

## 4. Multiple tenants, companies, periods, currencies and standards

- Tenants are organisations; each holds many companies (`legal_entities`), each with its own functional currency, fiscal
  year start, accounting standard (`accounting_standards`) and periods (`accounting_periods`, monthly, generated per fiscal year).
- Currencies are ISO 4217 (`currencies`). A company's currency is chosen or read from the file; it is never assumed.
- Uploaded figures are posted in the company's functional currency and are not converted. Foreign currency journals keep
  the transaction currency and the rate used; `exchange_rates` holds dated rates with their source.
- Group reporting (`consolidation`) translates subsidiaries explicitly; no report adds different currencies.

## 5. Mapping of the brief's logical tables to the schema

| Brief | Schema |
|---|---|
| tenants, users, roles, permissions | `tenants`, `users`, `roles`, `permissions`, `role_permissions`, `user_entity_roles` |
| companies, company_entities, company_relationships | `legal_entities`; groups and ownership in `consolidation_groups` and `group_members` |
| currencies, exchange_rates, fiscal_calendars, reporting_periods, accounting_standards | `currencies`, `exchange_rates`, `legal_entities.fiscal_year_start_month` with `accounting_periods`, `accounting_standards` |
| chart_of_accounts, account_groups | `accounts`, `account_subtypes` (group, statement, normal side) |
| account_mappings, mapping_rules, mapping_reviews | `statement_line_maps`, `statement_line_rules`, `mapping_methods`, `statement_line_map_history` |
| journal_entries, journal_lines, general_ledger | `journals`, `journal_lines`, `journal_line_dimensions` |
| trial_balances | computed from posted journals by the engine (never stored, so it cannot drift from the ledger) |
| customers, vendors, accounts_receivable, accounts_payable | `parties`, `documents`, `subledgers` |
| bank_accounts, bank_transactions, bank_reconciliations | `bank_accounts`, `bank_statement_lines` (matched lines), reconciliation computed |
| fixed_assets, inventory_items, inventory_movements | `fixed_assets`, `depreciation_runs`; `items`, `stock_documents`, `cost_layers` |
| data_sources, integrations, sync_jobs | `integration_catalog`, `connections`, `sync_runs`, `sync_run_logs` |
| import_jobs, import_files, import_sheets, import_records, validation_errors | `statement_imports` (+ columns, lines), `import_batches`, `import_rows` (row errors) |
| reconciliation_results | computed on request (Reconciliation Centre) |
| financial_calculation_* | `financial_formula_definitions`, `financial_formula_versions`, `financial_formula_dependencies`, `financial_calculation_runs`, `financial_calculation_results` |
