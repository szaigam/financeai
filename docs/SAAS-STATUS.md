# SaaS transformation: status, 10 November 2026

This report covers what the SaaS transformation built, how it was verified, and what is still open. It follows the enterprise audit of 9 November (`ENTERPRISE-AUDIT-2026-11-09.md`). Every row below was checked against the code and the live schema (`financeai`, migrations up to 071).

## Audit defects

All defects in the audit's register are closed.

| Defect | Outcome | Commit |
|---|---|---|
| P0-1 fabricated journals | Four affected companies deleted at the owner's decision; the seeding scripts refuse non-test databases | 6864e79 |
| P0-2 AI canned assessments | Without a model, only calculated figures are returned | 6864e79 |
| P0-3 adjustment bypass | Adjustments need approval by a second person | 6864e79 |
| P1-1 cash flow double count | Non-cash journals are left out of operating, investing and financing flows | 70034c1 |
| P1-2 models generated on read | Generator removed | 13fb552 |
| P1-3 upload reading | Fixed by a later change | — |
| P2-1 500 on bad amount | Answers 400 | 6864e79 |
| P3-1 missing indexes | 26 indexes added | e2c95db |
| P3-2 erasure that deleted nothing | Now "suspend for erasure", which says what is still held | 46e3d92 |

Also found and fixed during the work:
- **Schema history:** no migration had ever been committed, because of a `*.sql` ignore rule (5b13549).
- **Money comparisons:** amounts were compared as text or doubles in SQL (43c5fc2).
- **Proration:**
  - it used floating-point arithmetic and assumed a 30-day cycle and USD;
  - it charged no tax;
  - its invoice numbers collided between organisations (43c5fc2).
- **Statement upload:** the checks never ran for 52/53-week fiscal years, US statement wording wasn't recognised, and two auto-map misclassifications were fixed (5b93c36, f857984).

## Gap matrix, updated

| Brief area | Now | Still open |
|---|---|---|
| Module registry | Release states, dependencies, capabilities mapped to API paths, closed-reason reporting (062) | Country compatibility; per-company module switch |
| Feature entitlements | One `entitlements()` service: plan, add-ons, overrides, status; concurrent limit checks serialised (062) | Capabilities that differ only by request body |
| Add-ons | Add-ons that open capabilities or raise limits, per organisation with end dates (062) | Coupons and discounts; self-service purchase |
| Subscription lifecycle | Transition table by source; append-only subscription history at all nine write sites (064) | Scheduled downgrades |
| Usage metering | Daily counters and events for five meters; export limit; warnings at threshold; customer and operator usage views (063) | Overage charges |
| Billing | Credit notes, refunds against credit notes, engine-based proration issuing real documents (067) | A real gateway run and gateway refunds (no sandbox keys); billing profiles; reconciliation with gateway transactions |
| Statutory forms | Versioned form registry, SUM and FORMULA boxes, mapping per organisation, filing with a form (068) | Electronic submission to authorities; forms themselves must be entered from official publications |
| Tax rules | Rate versions with effective dates and second-person approval (existed) | Packs verified by a qualified person |
| Workflow engine | Multi-step journal approval with amounts, response times, overdue notifications, immutable actions (071) | Other subject types (invoices, bills, payments); automatic escalation to another role |
| Notifications | Approvals, overdue steps, usage limits, tasks, sync failures, support replies | Email delivery untested (no provider configured); delivery rules and retries |
| Super Admin console | Statutory forms, credit notes and refunds, usage, entitlements, subscription history screens added | KPI filters and charts; tenant states beyond active and suspended |
| Plan builder | Limits on users, companies, journals, connections, imports, AI tokens, exports | Monthly and annual prices on one plan; plan versions; storage and API limits; support level |
| Security | 618 routes probed: no unauthenticated access, cross-tenant access, operator-area leak or server error | Break-glass access policy; MariaDB has no row-level security |

## Test data

A separate organisation, "Test Lab (public filings)", holds Apple Inc.'s statements from its SEC 10-K filings: balance sheets for 2021–2024 and income and cash flow for FY2022–FY2024. They were loaded through the normal upload and approval flow. The app's reports match the filings exactly for net sales, net income and total assets, and the statements balance and reconcile for each year. Annual reports carry no invoices or bank lines, so receivables, payables, bank and tax-return screens need other data.

## Verification

- Last affected-suite runs: 167 of 167 (workflows), 141 of 141 (billing), and the end-to-end suite at 107 of 107.
- Calculation engine: 317 tests.
- Every migration was rehearsed on a copy of the live database before being applied, with a backup taken first.

## Decisions for the owner

1. **Syed ABC:** it still holds 11 generated valuation models, 5 compliance obligations and 1 pitchbook. The old importer also invented 9 close tasks, a bank account, a deal, 3 risks and a budget there. Remove them, or keep them?
2. **Payment gateway:** a sandbox account and keys are needed to test real payments and refunds.
3. **Email provider:** one is needed before notification emails can be tested.
4. **Official forms and tax packs:** these must be entered or verified by someone with access to the authorities' publications.
