# FinAI Suite: data ingestion specification

How data enters the ledger. Every path ends in balanced journals posted through maker-checker; nothing is posted that a
person has not either chosen or confirmed.

## 1. Paths

| Path | For | API | Page |
|---|---|---|---|
| Statement upload | Trial balances, income statements, balance sheets, cash flow statements, complete workbooks | `/statement-imports` | Data & Integrations › Statement Upload |
| Onboarding from a file | A new company from its workbook | `POST /statement-imports/onboard` | First run (empty workspace) |
| File import | Chart of accounts, customers, vendors, journals, opening balances (`import_kinds`) | `/org/imports` | Data & Integrations › Excel / CSV |
| Connector sync | Zoho Books, Tally, QuickBooks, Xero, SAP, Google Sheets | `/connections` | Data & Integrations › each connector |
| Manual journal | Anything else | `/journals` | Accounting › Journal Entries |

All of them appear in **Import History** (`GET /data-quality/imports`).

## 2. Formats

| Format | Support |
|---|---|
| XLSX | Every sheet, including hidden ones (reported as hidden); up to 40 sheets; numbers read as numbers |
| XLS (binary, before 2007) | Refused with a request to save as XLSX or CSV (no reader yet) |
| CSV | Configurable delimiter (comma, semicolon, tab, pipe), decimal separator (point or comma) and thousands separator (comma, point, space, apostrophe or none). Quotes as RFC 4180. A cell is converted only when it is wholly a number in the chosen format, so dates and text keep their wording |
| PDF | Tables read from the text layer by the engine (`/v1/documents/pdf-table`). A scanned PDF (no text) is refused: no OCR service is connected, and OCR output is never treated as verified figures |

Amounts: `(1,234.50)` and `-1234.50` are negative; scientific notation is expanded exactly; a dash or blank is "no
figure", never zero. Dates in a column heading are read as period ends; an ambiguous day/month order is not guessed
unless the date format is stated.

## 3. Upload workflow (statement upload)

1. **Company and period.** The company is the one selected; periods come from the column headings (period ends), checked
   against the company's fiscal year. A year that does not end with the fiscal year is refused until corrected.
2. **Source type.** "Detect automatically" or a named statement kind.
3. **File upload and validation.** Size limit, format, a line appearing twice in one statement, more period columns than
   allowed (reported, not silently dropped).
4. **Worksheet detection and classification.** Trial balances by Debit/Credit headers or sheet name; statements by name;
   reference sheets skipped and listed; sub-ledger sheets (invoices, assets) synchronised where recognised.
5. **Column and field extraction.** Account code and name split from the label; one amount per period.
6. **Account mapping.** Automatic, with a method and confidence per line; uncertain matches wait (see section 4).
7. **Preview and validation.** The journals that would post, per period, and every problem that blocks posting:
   an unmapped line, a suggestion awaiting confirmation, an unbalanced trial balance, a balance sheet whose total would
   differ from the statement, a closed period.
8. **Duplicate detection.** Two columns for the same period end are reported; figures already in the ledger post nothing
   again ("nothing to post"); possible duplicate journals are listed on Data Validation.
9. **Reconciliation.** Statement totals checked against the posted result (V-checks in the preview).
10. **Approval.** Where the organisation requires approval of uploads, a second person approves; otherwise the journals
    post as the uploader and the audit log records why no approval was needed.
11. **Commit.** Journals posted; the upload linked to them (`statement_import_journals`).
12. **Calculation.** The formula registry recalculates for the company (`triggerFormulaRecalculation`).
13. **History.** The upload appears in Import History with its lines, journals and status.

Onboarding runs steps 3 to 13 for a new company. The company's country, functional currency, accounting standard and
fiscal-year start come from the person's choice or the workbook's Company_Profile sheet; if neither states one, the upload
is refused with the missing fields listed. If any line needs a person's confirmation, onboarding stops and opens the upload.

## 4. Account mapping review

- `GET /account-mappings` lists the company's mappings with method, confidence, review status and the newest wording of
  each line, plus counts (mapped, awaiting confirmation, unmapped, approved). `status=UNMAPPED` lists uploaded lines with no
  mapping.
- `POST /statement-imports/:id/confirm-mappings` confirms the suggestions of one upload (all, or the lines named);
  `POST /account-mappings/confirm` confirms lines across uploads.
- `PUT /account-mappings` changes a line's mapping; the person's choice is approved by the choosing.
- `GET /account-mappings/history` lists every suggestion, confirmation, change and removal of a line.
- Who may change mappings: `statements.import`. Who may read: `ledger.read`. Another organisation's company returns 404.

## 5. Errors

Every refusal says what to do: "Choose the company's functional currency. The file does not state it, and none is
assumed."; "Bank Statement: confirm or change the suggested mapping of "Net sales" (New account by wording)."; "Save the
workbook as .xlsx or .csv first." File imports keep each rejected row with its errors (`import_rows.errors`) and the batch's
error count; no invalid row is skipped silently.

## Trial balance with an income statement (2026-11-18)

A workbook may carry a trial balance prepared after the year-end close (no income or expense accounts; the year's profit
already in retained earnings) together with an income statement. The rules:

1. The trial balance is used for posting.
2. An income statement in the same upload is also used when every line carries an account code and none of those codes is
   in the trial balance. No account can then be counted twice. The engine's import plan posts both in decimal arithmetic and
   books the difference, the year's profit, back out of retained earnings, so retained earnings plus the profit in the income
   and expense accounts equals the trial balance figure.
3. Otherwise the statement is set aside and the sheet report says why ("without an account code on every line…" or "the
   trial balance already holds these accounts").
4. Long-format statements (one row per line and period) refuse a line stated twice for the same period.

This replaces an earlier step that rebuilt the profit with floating-point arithmetic and assumed account codes (audit
finding A-02). Tests: `statements.test.ts`.
