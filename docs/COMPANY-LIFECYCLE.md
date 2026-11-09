# Company lifecycle: create, edit, archive and permanently delete

This covers the Client Companies brief of 9 November 2026: the company management screens, archiving, and permanent deletion of a company and everything it owns.

## 1. Audit of what existed

| Area | Before this round |
|---|---|
| Client Companies page (`/workspace/clients`) | Read-only list from `GET /clients`: name, country, currency, standard, source of figures, open period, latest posting, approvals, team size. "Add company" and "Manage" linked to Entity Management. |
| Create / edit | `POST /entities` and `PATCH /entities/:id` (Entity Management drawer and the empty-workspace onboarding). Only name, country, currency, financial year and standard; currency and year fixed after creation. |
| Company profile | None. |
| Archive | None. Companies had no status. |
| Delete | None for a company. The Super Admin's organisation "deletion" (`executeDeletion` in `modules/platform/governance.ts`) only suspends the organisation and logs "GDPR deletion executed"; it deletes no data. **Not changed in this round; it is a defect for a separate change.** |
| Company selector | Read every company; when nothing was remembered it preferred a company named "Ashok Enterprize", a hard-coded name. Removed. |
| Data model | Companies are `legal_entities`. The chart of accounts, parties (customers, suppliers), items, dimensions, users and settings belong to the organisation and are shared by every company. |
| Immutability | 36 `BEFORE DELETE` triggers keep posted records (journals, lines, documents, payments, tax returns, plan lines…) from being deleted. |
| Database errors | A trigger's `SIGNAL` reached the browser as "Internal server error". |
| File storage | None. Uploaded statement files are parsed into the database (`statement_import_*`); task attachments are references to where a file is kept. |
| AI | The AI service keeps an in-memory search index per organisation, with each passage tagged by company. It had no way to remove passages. |

## 2. Dependency map

The map is read from the database at the moment of deletion, not written in code, so a table added later is covered without a change here.

1. **Foreign keys.** Every foreign key in the schema is followed outward from the company: 60 tables refer to `legal_entities` directly, and through them 127 tables in total are reachable over 190 foreign keys (at migration 061). Examples: `journals → journal_lines → journal_line_dimensions`; `documents → document_lines`, `payment_allocations`; `plan_versions → plan_lines`; `connections → sync_runs → sync_run_logs`; `ai_conversations → ai_messages → ai_tool_calls`.
2. **Rules for what foreign keys cannot express**, in `company_deletion_rules` (Super Admin masters, read-only):
   - `LINK`: columns that name a company without a foreign key (`import_batches`, `account_substantiations`, `bad_debt_writeoffs`, `ai_inference_audit`, `ai_knowledge_documents`, and `ai_knowledge_chunks` under its document).
   - `BLOCK`: links that tie the company to another company and stop the deletion (intercompany transactions, a consolidation group member held by this company, posted consolidation adjustments, another company's currency revaluation naming it as counterparty).
   - `CSV_LIST` / `JSON_LIST`: pending invitations listing company ids; the company is removed from the list.
3. **Ownership.** A row reached through a required link, or through a direct company column, is the company's and is deleted. A row of shared data that points at a company record through an *optional* link keeps the row and has the link cleared (for example market prices loaded by a deleted connection). A row that also names another company stops the deletion, so no other company's data is ever touched.
4. **Categories.** `company_data_tables` puts each table under a heading of `company_data_categories` for the impact preview (Journal entries and general ledger, Receivables and payables, Budgets, forecasts and scenarios, …). A table not listed counts under "Other company records".

Never deleted: the organisation, users (they only lose access), the chart of accounts, parties, items, dimensions, roles, reference data, the audit log, and other companies.

## 3. Permanent deletion

| Step | What happens |
|---|---|
| Impact | `GET /companies/:id/deletion-impact` counts every record by category and table, lists links that will be cleared, what is kept and why, and any blockers. |
| Blockers | Legal hold on the company; statutory retention (`jurisdictions.record_retention_years`, years after the latest posted journal); cross-company links; an integration sync started in the last two hours that is still running; a deletion already in progress. |
| Confirmation | Exact company name, an acknowledgement, and the person's password. The browser keeps the final button disabled until all three are given; the server checks each again. |
| Permission | `entities.delete`, an organisation permission held by the Administrator role only. Restricted administrators can delete only companies they can reach. Other organisations' companies are reported as not found. |
| Job | `POST /companies/:id/deletion-jobs` records a job in `company_deletion_jobs` and runs it. `GET /company-deletion-jobs/:jobId` reports stage and progress. A job queued or running when the API stops is picked up again when it starts. |
| Execution | One transaction: lock the company row, rebuild the map from current data, clear optional links, rewrite id lists, delete every row in batches of 500, then verify. Delete guards give way only inside this transaction (session variable `@finai_company_purge`, set and always cleared by the engine). Foreign key checks are off only inside it. |
| Verification | Before commit: no row anywhere refers to a deleted row through any foreign key or rule, and no `*entity_id` column in any table still names the company. Any failure rolls everything back and the job ends as "Failed, nothing deleted"; it can be retried (password required). |
| Afterwards | The AI service is told to drop the company's passages (`POST /rag/purge`). The browser drops its whole query cache and stored selections, then reloads, so the selector, dashboards and reports start fresh. |
| Kept | The audit log (append-only security record of actions, not of the deleted records) and the deletion job (who, when, company name, record counts). |

## 4. Archive and restore

`POST /companies/:id/archive` and `/restore` (`entities.manage`). An archived company is read-only: database triggers on `journals`, `documents` and `payments` refuse new rows for a company whose status does not allow postings (`company_statuses.allows_postings`), whichever screen or import tries. The API returns the trigger's message as 422. Archived companies are left out of the default Client Companies list, are labelled in the company selector, and keep their full history.

## 5. API

| Method and path | Permission | Purpose |
|---|---|---|
| `GET /clients` | any | Company list with status, profile, figures, approvals, tasks and team |
| `POST /entities` | `entities.manage` | Create, with profile, initial access and company roles |
| `PATCH /entities/:id` | `entities.manage` | Edit; currency only while the company has no journals |
| `GET /companies/options` | any | Statuses, company types, industries |
| `GET /companies/:id` | company access | Profile, statistics, periods, users, integrations, uploads, activity, deletion history |
| `POST /companies/:id/archive`, `/restore` | `entities.manage` | Archive or restore |
| `PUT /companies/:id/legal-hold` | `entities.manage` | Place or lift a legal hold |
| `GET /companies/:id/deletion-impact` | `entities.delete` | Impact and blockers |
| `POST /companies/:id/deletion-jobs` | `entities.delete` + password | Start deletion |
| `GET /company-deletion-jobs`, `/:jobId` | `entities.delete` | Job list and status |
| `POST /company-deletion-jobs/:jobId/retry` | `entities.delete` + password | Retry a failed job |

## 6. Tests

`apps/api/test/modules/companies.test.ts` (10 tests, real database and engine):

- creation with profile, access and company role;
- duplicate registration number refused;
- editing, including the currency rule;
- archive blocks journals, and restore re-enables them;
- deleting an empty company, with every list and old address checked;
- permission and cross-organisation refusals;
- a company with posted journals, an invoice, a bank account, a budget, a statement upload, a task, an integration and 1,200 draft journals, deleted in batches, with:
  - no row left anywhere;
  - other companies' journals and lines unchanged;
  - the chart of accounts, parties and users kept;
  - the person's other access kept;
  - the invitation rewritten;
  - the delete guards still holding;
- legal hold blocking until lifted;
- statutory retention blocking;
- a consolidation group dependency blocking;
- retry of a failed job.

Browser check on a copy of the live database:
- list in grid and list view, and the profile tabs;
- wizard creation, including the plan-limit message;
- deletion through the dialog, after which the company is gone from the list and selector, the old API path returns 404 and the old address shows "Company not found";
- no horizontal overflow from 1920 to 360 px.

## 7. Remaining gaps

- **Re-authentication is the account password.** Users have no two-factor authentication in this application (only Super Admin operators do), so "additional authorisation" cannot be a second factor yet.
- **Statutory retention periods are not set.** `record_retention_years` is empty for every country until a qualified person sets it; until then retention does not block deletion.
- **No company logo.** There is no object storage, so companies show initials.
- **Deletion runs in one transaction.** That keeps it all-or-nothing, but a company with millions of rows would hold its locks for the length of the run. Splitting into resumable stages would need each stage to be safe on its own; not built.
- **The AI index is in memory.** If the AI service is down at deletion time, the company's passages stay in it until it restarts. The job report says so.
- **Organisation-level deletion deletes nothing.** The Super Admin's organisation deletion still only suspends the organisation (see section 1).
