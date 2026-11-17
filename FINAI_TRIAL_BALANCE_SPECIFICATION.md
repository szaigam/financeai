# FinAI Suite: trial balance specification

## 1. Source and calculation

The trial balance is computed on request from posted journals (`POSTED` and `REVERSED`), never stored, so it always agrees
with the general ledger. `GET /reports/trial-balance?entityId=&periodId=` reads three ranges in parallel (before the fiscal
year, fiscal year to the period start, the period) and the engine (`services/calc/app/ledger.py`, `trial_balance`) builds:

| Field | Meaning |
|---|---|
| Account code, name, type | From `accounts` and `account_subtypes` (the group) |
| Opening debit / credit | Balance-sheet accounts: everything before the period. Profit and loss accounts: from the fiscal year start, so last year's results are not carried in them |
| Period debit / credit | Postings in the period |
| Closing debit / credit | Closing = opening + period debits − period credits, shown on the side it falls |
| Prior years' result | One line holding earlier years' profit and loss, so the trial balance balances before the year-end close |

Currency: base amounts in the company's functional currency. Reporting period and company are those requested; the source
of every figure is the posted journals, each traceable from the General Ledger.

## 2. Checks

Each check returns `code`, `label`, `status`, `expected`, `actual`, `difference`, `source`, `explanation`, `action` and,
where it concerns one account, the account. They appear on the Trial Balance response and on Data Validation.

| Check | Status | Rule |
|---|---|---|
| `TB_CLOSING_BALANCED`, `TB_OPENING_BALANCED`, `TB_PERIOD_BALANCED` | PASS or FAIL | Debits equal credits. Every posted journal balances, so a difference means records outside double entry |
| `SUSPENSE_CLEARED` | PASS, FAIL or NOT_CONFIGURED | Each account tagged Suspense (plan_account_tags) is zero at the period end; if none is tagged the check says so instead of passing |
| `BALANCE_SIDE` | REVIEW | An account carries a balance against its kind's normal side. Correct for contra accounts (accumulated depreciation, allowances), otherwise a reversed posting; a person decides |

Other validations named in the brief and where they run:

| Validation | Where |
|---|---|
| Duplicate accounts, missing codes | `accounts` has a unique code per tenant and a required code; uploads report a line appearing twice |
| Unmapped accounts | Upload preview (blocks posting); Data Validation (open uploads with unmapped lines); Account Mapping (Unmapped) |
| Invalid reporting periods | Upload refuses a year that does not end with the fiscal year, and posting into a closed period |
| Currency inconsistencies | Journal lines keep transaction currency and rate; base amounts only are summed |
| Uploaded trial balance does not balance | The upload's preview, before anything posts |

## 3. Statements from the trial balance

Income statement, balance sheet, cash flow and changes in equity are produced from the same posted balances, grouped by
account subtype, where the mapping gives each account a kind. They are management statements: a trial balance does not
contain every adjustment or disclosure required for statutory financial statements, and the pages do not claim it does.
