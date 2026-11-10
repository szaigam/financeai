# FinAI Suite: evidence-based audit, 9 November 2026

Written for the FinAI owner and anyone deciding whether the platform is ready for professional finance users. Every finding below comes from a test that was run, a query against a copy of the live database (`financeai_mig`, taken before this audit), or a cited line of source. Nothing here is inferred from a screen alone.

## 1. Answer to the audit's final question

**Not yet.** The core ledger is sound. Every posted journal balances, and trial balance, income statement and balance sheet agree exactly with an independent recalculation from the journal lines for all 5 companies and 55 periods. Tenant isolation held against a probe of every one of the 580 API routes.

Three things stand between that core and professional use. None of them is visible on screen:

1. **Fabricated journals are in the live ledger.** Four of the five companies hold journals written straight into the database by seeding scripts, labelled as statement imports (section 4, P0-1).
2. **The AI copilot answers with fixed text, not analysis.** Its default path returns canned paragraphs that assert facts ("stable financial standing", "suspense accounts remain cleared", "within safe covenants") whatever the data says (P0-2).
3. **Balance adjustments bypass approval.** Inline balance editing posts journals immediately, with no second person, for anyone holding the *read* permission, including the read-only Auditor role (P0-3).

## 2. What was run

| Check | Scope | Result |
|---|---|---|
| API test suite (`apps/api/test`) | 513 tests, 88 suites, real MariaDB and calculation engine | **510 pass, 3 fail** (section 5) |
| Calculation engine tests (`services/calc`, pytest) | 310 tests | **310 pass** |
| AI service tests (`services/ai`, pytest) | 7 tests | **7 pass** |
| Security probe (`test/modules/security-probe.test.ts`, new) | All 580 registered routes, called (1) without a session, (2) as another organisation's user with this organisation's ids in path, query and body, (3) as a tenant administrator on Super Admin routes. A fingerprint of every row the organisation owns (all columns of every table with `tenant_id`) was re-checked after every write the other organisation got accepted. | **0** tenant routes answered without a session; **0** cross-organisation reads or writes; **0** Super Admin routes answered a tenant session. **2** routes answered 500 (P2-1). |
| Independent financial reconciliation (read-only script on the copy database) | 5 companies, 55 periods with postings, 12 checks each = 660 | **643 pass, 17 fail.** All 17 are the cash flow statement not explaining the cash movement (P1-1). |
| Dependency vulnerabilities (`npm audit --omit=dev`) | Production dependencies | **0** known vulnerabilities |
| Latency baseline (copy database, one API process) | 8 read endpoints, 30 sequential + 10 concurrent requests each | Median 32–87 ms; slowest p95 842 ms (workspace overview). Small dataset (14 journals for the company tested), so this is not a load test. |
| Company deletion (new this session) | 10 API tests and a browser run | All pass; see `COMPANY-LIFECYCLE.md` |

### Financial reconciliation detail

Each check compares the API's statement with a value computed independently from `journal_lines`. All sums are in exact decimal; balance sheet accounts carry forward, and profit and loss restarts each financial year with earlier profit as retained earnings.

| Check | Pass | Fail |
|---|---|---|
| Trial balance period debits and credits = ledger | 110 | 0 |
| Trial balance closing debits and credits = ledger | 110 | 0 |
| Trial balance balanced | 55 | 0 |
| Net income = revenue less expenses from the ledger | 55 | 0 |
| Cash flow statement net income = income statement | 55 | 0 |
| Assets = liabilities + equity + earnings, from the ledger | 55 | 0 |
| Balance sheet balanced | 55 | 0 |
| Cash flow actual cash change and closing cash = ledger cash accounts | 110 | 0 |
| **Cash flow sections explain the actual cash change** | 38 | **17** |
| Posted journals that do not balance | n/a | **0** of all posted journals |

## 3. What is not established

| Area | Status | What is needed |
|---|---|---|
| Real payments (Stripe, Razorpay) | **Blocked.** Both gateways are configured in TEST mode with no credentials; no live or sandbox payment has been made. Webhook signature verification is covered by the existing platform tests against a test secret. | Sandbox keys for one gateway |
| LLM answers (Anthropic, OpenAI, Gemini) | **Blocked.** No API key is set; the enabled default provider is the local "pip" path (P0-2). No Ollama server was running. | An API key, or a running local model |
| Email delivery | Not tested | An SMTP or provider account |
| Accounting connectors (Zoho, Tally, SAP, QuickBooks, Xero) | Tested only against stand-ins shaped like their published APIs | Sandbox accounts |
| Load and failure behaviour | Not tested beyond the latency baseline | A staging environment and service-level targets |
| Backup and restore | Not verified | A restore drill |
| Database | The brief assumes PostgreSQL with row-level security; the platform runs on **MariaDB 10.4**. Tenant isolation is enforced in the application (and held under the probe), not by database policy. | A decision on whether to move |

## 4. Defect register (verified)

| ID | Severity | Where | Defect | Evidence | Recommendation |
|---|---|---|---|---|---|
| P0-1 | Critical: financial data integrity | `scripts/seed_demo_financials.mjs`, `scripts/seed-enterprise-data.mjs`, `scripts/ingest_ca_template.mjs` | Scripts write journals, lines, parties, bank lines, debt, covenants, holdings and deals directly into the database. They bypass validation, approval and posting rules; one hard-codes the ids of Ashok Enterprize and its user. The live ledger holds 13 such journals in Ashok Enterprize ("Monthly comprehensive close journal", labelled `STATEMENT_IMPORT`) and 12–13 in ABC Demo Private Limited, Test and Test2 ("Monthly balanced operations close"). They post the whole balance sheet every month, so Ashok's ledger shows share capital of 12,000,000 and property of 17,400,000 where the script meant 1,000,000 and 1,450,000. Dashboards and reports show these figures as real. | `SELECT … WHERE narration LIKE 'Monthly comprehensive close%'`; ledger balance of account 3000 = 12,000,000.00 at 2027-02-28 | Owner decision: reverse the fabricated journals through the normal reversal workflow (posted journals cannot be deleted), or delete and re-create the affected companies. Remove the scripts or make them refuse any database not named as a test database. |
| P0-2 | Critical: AI fabricates financial statements | `services/ai/app/agents/reasoning.py` (`FinancialReasoningEngine.synthesize`), used by `adapters/runtime.py` `LocalDeterministicAdapter`; `apps/api/src/modules/intelligence/providers.ts` `pip` adapter fallback | The copilot's default provider returns fixed templates chosen by keywords in the question. They assert "Total Debits equal Total Credits", "Suspense accounts remain cleared", "solvency ratios remain well within safe covenants", "stable financial standing" and "$" amounts, regardless of the company's data. When the AI service is unreachable, the API returns a fixed sentence claiming cash runway and working capital are "strictly within targeted thresholds". | Source lines cited; `ai_providers.pip.is_default = 1` | Return the tool results (the engine's actual figures) with a plain statement that no language model is configured, or refuse. Never return assertions. |
| P0-3 | Critical: control bypass | `POST /api/journals/adjust-balance` and `POST /api/ledger/adjust-balance` (`apps/api/src/ledger/ledger.controllers.ts` lines 207–212 and 290–295; `journals.service.ts` `adjustBalance`) | Gated by `ledger.read` (held by ACCOUNTANT, ADMIN, AUDITOR, CFO, CONTROLLER). The default mode inserts the journal as APPROVED and posts it at once with the requester as poster: no maker-checker, and a read-only auditor can change the ledger. The live ledger holds 7 such self-posted adjustments, including "Cash and Cash Equivalents updated to 46,500,000.00" and "User inline adjustment to 59,238,900.00". (The `direct_rebalance` mode's in-place edits of posted lines are stopped by the `journal_lines_guard_update` trigger.) | Probe; `SELECT … WHERE source = 'ADJUSTMENT'` | Require `journal.create`; create the adjustment as a draft submitted for approval like any journal. |
| P1-1 | High: cash flow statement | `services/calc` indirect cash flow | When depreciation's contra account is a net-of-depreciation asset tagged INVESTING (common in uploaded statements), depreciation is added back under operating and also counted in the investing movement, so the statement explains more cash than moved. Test and Test2 (2014, 2015) differ by exactly that year's depreciation (5,000); ABC Demo March 2025 by 45,000. The Ashok differences (126,500 to 253,000) come from the fabricated journals of P0-1. The engine flags every case (`reconciled: false`); it does not hide them. | Reconciliation run; account movements by tag | Map net-of-depreciation lines to gross cost and accumulated depreciation on upload, or offset non-cash add-backs against the account that received them. |
| P1-2 | High: unexpected writes on read | `apps/api/src/modules/corporate/corporate.ts` `list` → `autoInitializeCompanyIntelligence` (changed 9 Nov, 15:43, by another editor) | Listing a company's models creates models when there are none. A GET changes data, and the existing test of deal-filed models now fails. | `corporate.test.ts` "files a deal's models under it" fails | Generate models only on an explicit request. |
| P1-3 | High: statement upload reading | `apps/api/src/modules/statements/spreadsheet.ts` (changed 9 Nov, 15:44, by another editor) | An ambiguous period heading is now read as the date 2025-03-04 instead of being left for a person to confirm, and an unreadable file raises a type error instead of a clear message. | `statements.test.ts` lines 54 and 197 fail | Restore the previous behaviour or update the tests with the reason. |
| P2-1 | Medium | `AdjustBalanceBody` in `journals.service.ts` | A non-numeric target throws inside the schema transform, answering 500 instead of 400. | Probe | Validate with a refinement. |
| P3-1 | Low: performance | 26 `tenant_id` / `entity_id` columns have no index starting with them (for example `payments.tenant_id`, `fixed_assets.tenant_id`, `import_batches.entity_id`) | Fine at today's volumes; will matter at scale. | `information_schema.STATISTICS` | Add indexes when volumes grow. |
| P3-2 | Low | `apps/api/src/modules/platform/governance.ts` `executeDeletion` | The Super Admin's organisation "deletion" suspends the organisation and logs "GDPR deletion executed" but deletes nothing. | Source | Implement on the company deletion engine, or rename to suspension. |

## 5. Test failures in detail

All three failures are in files another editor changed on 9 November between 15:43 and 15:47, while this audit ran. They were not caused by this session's changes:

| Test | File changed |
|---|---|
| `corporate.test.ts`: files a deal's models under it, and only a deal of the same company | `corporate.ts` 15:43, `corporate.test.ts` 15:46 |
| `statements.test.ts`: reads period headings, and leaves ambiguous ones for a person | `spreadsheet.ts` 15:44 |
| `statements.test.ts`: rejects files it cannot read, clearly | `spreadsheet.ts` 15:44 |

## 6. Coordination risk

Two agents changed this repository at the same time on 9 November. Between 15:43 and 16:35 another editor changed:
- the AI service (`main.py`, `config.py`, `schemas.py`, `adapters/registry.py`, `adapters/runtime.py`, `monitoring/telemetry.py`);
- six user-panel pages and two Super Admin components;
- `corporate.ts` and the statement spreadsheet reader;
- `scripts/seed-enterprise-data.mjs`;
- a new `scripts/database-backup-restore.mjs`.

The repository has no commits, so there is no history to merge from. Until one agent owns each area, changes can overwrite each other silently.

## 7. Remediation done on 9 November (after this report's first version)

| Defect | Status | Evidence |
|---|---|---|
| P0-1 fabricated journals | **Resolved.** At the owner's decision, the four affected companies (Ashok Enterprize, ABC Demo Private Limited, Test, Test2) were deleted with the company deletion engine: 452, 285, 295 and 278 records, each job verified. The live database was backed up and migration 061 applied first. Independent check afterwards: none of the 68 company-id columns references a deleted company; no fabricated journal and no orphan journal line remains; all 36 delete guards are still in place. Remaining: Syed ABC (organisation Szaigam, 9 journals, untouched) and ABC Demo Corp (a separate organisation, no journals, untouched). The three seeding scripts now refuse to run unless pointed at an explicitly named test database. | Deletion jobs in `company_deletion_jobs`; commit 6864e79 |
| P0-2 AI canned assessments | **Fixed.** Without a model, the AI service returns only the calculation engine's figures and says no analysis was written. The API's own fallback does the same, and keyword tool selection reports zero tokens. | `services/ai/tests`: 8 pass, including a new regression test; copilot API tests: 19 pass |
| P0-3 adjustment bypass | **Fixed.** Adjustments need `journal.create`, are submitted for approval, and are posted only by a second person. The 7 earlier self-posted adjustments were in the deleted companies. | `apps/api/test/modules/adjustments.test.ts` passes |
| P2-1 500 on a bad amount | **Fixed.** It now answers 400. | Same test |
| P1-1 cash flow double count | **Fixed (10 November).** One shared query, `ledgerBalances` (`apps/api/src/ledger/balances.ts`), now feeds every statement, dashboard and analysis call; it replaces two copies. It also reports the part of each account's movement that came from journals moving no cash: a NON_CASH profit-and-loss line, no cash line and no other profit-and-loss line. The engine leaves that part out of the account's operating, investing or financing flow, so a non-cash expense is counted once, as the add-back. This covers depreciation credited to a net asset tagged INVESTING, and provisions credited to an OPERATING liability. Journals that mix cash and non-cash lines are not split, and if they ever cause a difference it is still shown as `reconciled: false`. | Engine test `test_cash_flow_counts_depreciation_on_a_net_asset_once`; e2e test "counts depreciation once…"; engine 311/311, e2e 107/107; reconciliation against a copy of live: 24/24 |
| P1-2 | **Fixed** (commit 13fb552): the model generator was removed. | `corporate.test.ts` |
| P1-3 | **Fixed** by the other editor's later change. | `statements.test.ts` |
| P3-2 erasure that deleted nothing | **Fixed (10 November), by making it truthful.** The action is now "Suspend for erasure" (`POST /platform/compliance/deletion-requests/:id/suspend`). It suspends the organisation, records ERASURE_SUSPENDED with the companies, journals and users still held, and answers `deleted: false`. The request status EXECUTED was removed (migration 065). Live had no such requests. Erasing a whole organisation in one step is not built; companies are erased with the company deletion engine. | `apps/api/test/modules/erasure-requests.test.ts` |
| P3-1 missing indexes | **Fixed (10 November).** Migration 066 adds an index to each of the 26 columns; none remain. Rehearsed on a copy, then applied to live. | `information_schema.STATISTICS` check returns 0 |

Git: the repository had no history before this audit. The baseline is commit cb6e82a; the fixes are commit 6864e79. The other agent was stopped at the owner's request.

## 8. Gap matrix against the SaaS transformation brief

Built from the live schema (`financeai`) and the source. "Exists" means tables, API and tests exist; it does not mean every behaviour in the brief is met.

| Brief area | What exists | Gap |
|---|---|---|
| Super Admin console (`/platform`) | Separate operator sign-in with two-factor authentication; operator roles and areas; dashboard; tenants (create, suspend, reactivate, change plan, invoices); masters; role matrix; announcements; support; impersonation with audit; monitoring; compliance exports | Date, country, plan and tenant filters on the KPIs; the charts the brief names; tenant states beyond active and suspended (draft, provisioning, archived) |
| Module registry | `modules` (menu tree with permissions), `plan_modules`, `tenant_module_overrides`, `module_api_prefixes` (server-side gate by API path) | Version, dependencies, readiness state (planned through published), country compatibility, configuration schema |
| Feature-level entitlements | None below module level | A features table under modules, assignment per plan and per tenant, and a server-side guard |
| Plan builder | `plans`: price, currency, billing period, trial days, and limits on users, companies, monthly journals, connections, monthly imports and monthly AI tokens | Monthly and annual prices on one plan, plan versions, storage, export and API-request limits, support level, upgrade and downgrade rules |
| Subscription lifecycle | `tenant_subscriptions`: status, trial end, renewal, grace end, scheduled cancellation; `plan_change_requests`. Enforcement is covered by the subscription-lifecycle and plan-limits tests. | An explicit transition table; past-due and payment-failed states driven by gateway events; scheduled downgrades |
| Add-ons and coupons | AI token packages and credits only (`ai_token_packages`, `tenant_ai_token_credits`) | Generic add-ons that change effective limits; coupons and discounts |
| Entitlement engine | Plan limits checked server-side per API path (`apps/api/src/modules/platform/billing-rules.ts`); module locks per plan and tenant | One service that returns effective access (plan, add-ons, overrides and status together); limit checks that stay correct under concurrent requests |
| Billing and payments | `subscription_invoices`, `subscription_payments`, `payment_checkouts`, `payment_events` (webhooks with signature checks), gateways, currencies, country defaults, `invoice_tax_rules`, proration preview | A real gateway run (blocked: no sandbox keys); refunds and credit notes; billing profiles; reconciliation with gateway transactions |
| Usage metering | Counts taken from records at check time; AI token transactions | Usage events and monthly aggregation; warning thresholds; overage charges; a usage page for customers |
| Country and tax configuration | `jurisdictions`, `tenant_jurisdictions`, tax packs with rates (unverified drafts), tax codes, registrations, returns with lines, filing frequencies | Rule versions with an official source and an approval workflow; packs for UAE, US, UK, Singapore, Australia and Canada verified by a qualified person |
| Statutory form engine | None | A form and form-version registry, field schema, validation, drafts and submission tracking |
| Workflow engine | `approval_rules` for journals and documents; maker-checker in journals, plans, statement imports and the close checklist | General workflow definitions, SLAs and escalations |
| Notifications | `notification_topics`, user preferences, email providers and templates (operator side) | Delivery rules and retries per event; email delivery is untested (no provider configured) |
| Security | Tenant isolation verified across 580 routes; user two-factor authentication (`/api/security/mfa/*`); sessions; rate limits; encrypted credentials | The database is MariaDB, so PostgreSQL row-level security is not available; no break-glass access policy |

Recommended order, following the brief's own phases:

1. An entitlement service with feature-level entitlements and add-ons, since everything else reads from it.
2. Usage events and limits that hold under concurrency.
3. Subscription transitions driven by verified payment events, once sandbox keys exist.
4. Tax rule versioning and the form engine.
5. The general workflow engine.
