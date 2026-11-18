# FinAI Suite: Zoho Books integration

| Item | State |
|---|---|
| Authentication | OAuth 2.0 (authorisation code with state, refresh token). Client id and secret per connection or from the platform's environment. Tokens encrypted at rest; never sent to the browser |
| Data centre | Chosen per connection (`data_center`) from the list in the connector's settings (accounts and API hosts for each region); a connection without one is refused with that reason |
| Organisation discovery | `GET /books/v3/organizations`; the connection must name an organisation the signed-in user can open, or the test fails with that reason |
| Datasets read | Chart of accounts (`chartofaccounts`), customers and vendors (`contacts` by `contact_type`), journals (`journals`, each journal's lines from `journals/{id}`) |
| Incremental sync | `last_modified_time`, kept as the cursor |
| Paging | 200 a page, following `page_context.has_more_page` |
| Mapping | Zoho account names or codes to FinAI accounts through value maps; journals post through maker-checker |
| Duplicate prevention | Record fingerprints per connection and dataset |
| Errors | HTTP and Zoho error codes become a run error; 401 is a credential problem (no retry); 429 and 5xx retry with a growing wait |
| Tests | `connectors.test.ts` against a stub that answers in Zoho's formats: credentials kept secret, organisation check, paging, incremental cursor, journal with lines sent for approval, nothing imported twice |

Not read yet: invoices, bills, payments, bank transactions, taxes, fixed assets, and Zoho's own report endpoints (trial
balance, profit and loss, balance sheet, cash flow). They need a dataset row each and, for documents, a mapping into the
sub-ledgers; the scopes must be confirmed against the organisation's Zoho plan before they are claimed as supported.

Verification: BLOCKED. No authorised Zoho Books organisation is available, so no real retrieval, mapping, validation and
reconciliation test has been run.
