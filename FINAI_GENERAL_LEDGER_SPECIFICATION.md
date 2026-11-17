# FinAI Suite: general ledger specification

## 1. Records

A journal (`journals`) has a company, date, period, gapless number, reference, narration, source, status and the people
who prepared, submitted, approved and posted it. Its lines (`journal_lines`) carry the account, description, transaction
currency, debit or credit in that currency, exchange rate, and base debit or credit in the functional currency. Dimensions
(cost centre, department, project and any others the company defines) attach through `journal_line_dimensions`.

| Brief field | Held as |
|---|---|
| Transaction ID, journal ID | `journal_lines.id`, `journals.id` |
| Posting date, transaction date | `journals.posted_at`, `journals.journal_date` |
| Document number, reference | `journals.number`, `journals.reference` |
| Account code and name | `accounts` through `journal_lines.account_id` |
| Description | `journal_lines.description`, `journals.narration` |
| Debit, credit, currency, rate, base amount | `txn_debit`, `txn_credit`, `txn_currency`, `exchange_rate`, `base_debit`, `base_credit` |
| Cost centre, department, project | `journal_line_dimensions` |
| Customer, vendor | Sub-ledger documents (`documents`, `parties`) that created the journal; not a column of the line |
| Tax code | Tax documents and `invoice_tax_rules`; not a column of the line |
| Source system | `journals.source` |
| Reversal reference | `journals.reversal_of_id`, `journals.reversed_by_id` |
| Approval status | `journals.status`, with the approver |

## 2. Double entry and controls

- **Balance.** The engine validates every journal (`/v1/journal/validate`): debits equal credits in base currency, every
  line one-sided and positive. An unbalanced journal cannot be saved, let alone posted.
- **Workflow.** Draft → submitted (pending approval) → approved → posted. The preparer cannot approve their own journal;
  approval needs `journal.approve`. Uploads post without approval only where the organisation chose that, and the audit log
  records the reason.
- **Immutability.** A posted journal is never edited or deleted. A correction is a reversing journal (`POST /journals/:id/reverse`),
  linked both ways.
- **Adjustments.** Adjusting journals and balance adjustments (`/ledger/adjust-balance`) are ordinary journals through the
  same workflow.
- **Period locking.** Nothing posts into a closed period; reopening is permissioned and audited.
- **Duplicate detection.** A journal shows `possible_duplicates`: journals of the same company and date with exactly the same
  lines. Data Validation lists every such group in the period. They are for a person to judge; nothing is blocked or removed.
- **Audit.** Every action is in `audit_log`, append-only, with the actor and detail; the journal page shows its history.

## 3. Ledger views

| View | API | Notes |
|---|---|---|
| Account ledger | `GET /ledger?entityId&accountId&from&to[&dimensionId]` | Opening balance, each line with running balance (engine), paging that carries the balance across pages |
| Journal list and detail | `GET /journals`, `GET /journals/:id` | Status filter; lines, people, history, possible duplicates |
| Trial balance | `GET /reports/trial-balance` | See the trial balance specification |
| Cost centre, department, project | Dimension filter on the account ledger | |
| Export | CSV from the account ledger and the trial balance pages | The journal list has no export yet |

Not yet built (see the checklist): one transaction list across all accounts with filters, and customer, vendor and tax code
as columns of a journal line.
