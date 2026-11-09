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

## 7. Against the SaaS transformation brief

Already in place, from the source and the passing tests:
- Super Admin console with its own operator sign-in and two-factor authentication.
- Plans with module and limit columns.
- Plan limits enforced server-side on users, companies, journals and connections.
- Subscription states including scheduled cancellation and lapse.
- Gateways, tax rules for subscription invoices, invoices and recorded payments.
- Tenant suspension and reactivation; impersonation with audit; announcements; masters; a role matrix; an operator audit log.
- Tax packs, registrations and returns.
- An approval-rules engine for journals.

Not established or not built:
- Real payment processing (blocked, section 3).
- Feature-level entitlements below module level.
- Add-ons and coupons.
- Usage metering beyond plan-limit counts.
- A versioned statutory form engine and filing submission.
- A general workflow engine beyond journal approvals.
- Module readiness states.

A detailed gap matrix should follow once ownership of the codebase is settled (section 6).
