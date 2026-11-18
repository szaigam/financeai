# FinAI Suite: integration architecture

## 1. Shape

Every outside system is reached through one adapter interface (`apps/api/src/modules/connectors/adapters.ts`):

```ts
interface Adapter {
  test(ctx): Promise<string>;              // authenticate and confirm the organisation or company
  fetch(ctx): Promise<{ records, cursor }>; // read one dataset, from a cursor for an incremental sync
}
```

Adapters: `zoho` (Zoho Books), `tally` (Tally/TallyPrime over XML HTTP, or an exported XML file), `odata` (SAP S/4HANA and
other OData services), `quickbooks`, `xero`, `sheets` (Google Sheets), `files` (CSV/Excel), `pdf`, `feed`, `market`.
Which datasets each connector reads, where from (`source_spec`) and into which canonical target is data
(`connector_types`, `connector_datasets`, `sync_targets`), so adding a dataset does not need code when the adapter can
already read it.

Every adapter returns the same `SourceRecord` (id, last-modified time, fields, lines). Field mapping
(`connection_datasets.field_map`) and value mapping (`connection_value_maps`, for example a source account name to a
FinAI account code) turn records into the canonical import rows, which go through the same validation and import path
as a file import (`import_batches`, `import_rows`), and journals through maker-checker approval. No adapter writes to
the ledger itself.

## 2. Lifecycle

| Step | Where |
|---|---|
| Connect | `POST /connections` (tenant-owned, optionally scoped to one company); plan entitlement checked |
| Authenticate | OAuth (Zoho, QuickBooks, Xero) with the state parameter and token refresh; API key or basic credentials (SAP, Sheets, Tally gateway). Credentials are encrypted at rest (`credentials_enc`) and never returned to the browser |
| Test and discover | `adapter.test`: Zoho lists the user's organisations and confirms the one chosen; Tally lists companies; SAP reads the service metadata |
| Choose datasets | `connection_datasets` per connection, with mapping and auto-commit |
| Sync | `POST /connections/:id/datasets/:code/sync` (manual), schedules (`sync_frequencies`), webhooks (signed, deduplicated), uploads for file-based sources |
| Full or incremental | Full on the first run or when asked; otherwise from the stored cursor (`last_modified_time`, `ALTERID`, `LastChangeDateTime`) |
| Duplicate prevention | Each record's fingerprint is kept (`connection_records`); an identical record is skipped, a changed one is counted and never overwritten |
| Retry | A transient failure (source down, rate limited) retries with a growing wait up to `sync_max_attempts`; a credential problem does not retry |
| History | `sync_runs` (mode, trigger, attempt, records read / new / skipped / changed / failed, reconciliation status, cursor before and after, error) and `sync_run_logs` |
| Reconciliation | Per run: RECONCILED (every record imported once, identical), CHANGES_PENDING (records changed at the source after import), UNRECONCILED (records not imported), NOT_APPLICABLE (master data). Ledger-level checks run in the Reconciliation Centre |
| Disconnect | Credentials are forgotten, schedules stop, imported data stays |

## 3. Changed records and approved data

A record that changed in the source after it was imported is never overwritten: a posted journal is corrected by
reversal and a fresh import, through approval. The run counts it (`records_changed`), logs which record changed, and its
reconciliation status says CHANGES_PENDING.

## 4. Several sources for one company and period

`GET /data-quality/source-conflicts` lists every outside source that posted figures for the company and period
(statement uploads, file imports, each connection's syncs) and the accounts more than one of them posted: a conflict
(the same balance claimed twice). Sources touching different accounts are supplemental. Nothing is combined or removed
by looking. `POST /data-quality/source-conflicts/resolve` (permission `journal.reverse`) names the authoritative source;
the others' journals in the period are reversed (the originals stay, so the previous version is preserved), the decision
is kept in `source_conflict_decisions`, and the period's calculations run again.

## 5. Verification status

Every adapter is tested against a local stub of the provider's API that answers with the provider's documented
formats (`connectors.test.ts`): authentication, organisation check, paging, incremental cursors, journals with lines,
retries, secrecy of credentials, disconnection and plan limits. None has completed an authorised retrieval from a real
Zoho, Tally or SAP system, because no sandbox credentials are available. Under the brief's rule an integration is
VERIFIED only after such a retrieval, so each is recorded as BLOCKED on credentials in the checklist.
