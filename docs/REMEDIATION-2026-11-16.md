# Remediation programme: baseline and increment 1 (2026-11-16)

Written for: the engineers and reviewers who will continue this programme. It records what the code did before this
pass, what changed, how it was tested, and what remains open. `FINAI_GAP_REGISTER.md` section 4 is the status summary.

## 1. Baseline: verifying the existing claims

On 2026-11-16 the working tree held uncommitted changes from another agent (Codex), 71 modified and 56 new files, together
with a gap register marking GAP-A01 to A11 VERIFIED. The evidence offered was mostly "TypeScript compilation". The code
behind each claim was read:

| Route or change | What it actually did | Risk |
|---|---|---|
| `POST /bank-accounts/:id/feed/sync` | Imported an invented 1,250.0000 "Direct Settlement" line into the real bank statement on every call | **Critical**: fabricated transactions in a ledger |
| `POST /bank-accounts/:id/feed/connect` | Returned `LINKED` without contacting any provider | High: false integration status |
| `GET /corporate/market/rates`, `/market/peers` | Fixed numbers labelled `US_TREASURY_DAILY_YIELD_CURVE`, `status: VERIFIED` | High: invented valuation inputs |
| `POST /tax/calculate-sales-tax` | 6.25% + 2% hard-coded, float arithmetic, labelled `AVALARA_SALESTAX_ENGINE`, `nexus_verified: true` | High: invented tax |
| `POST /tax/einvoice/generate` | A SHA-256 hash returned as an IRN with `status: ISSUED`; gated only by `ledger.read` | High: a GST invoice shown as registered when it was not |
| `/webhooks/qbo`, `/xero`, `/banking`, `/erp` | HMAC over re-serialised JSON (never matches the provider's bytes), a default secret, bad signatures accepted outside production, nothing stored, no replay check | High: unauthenticated public endpoints |
| `GET /workspace/events` (SSE) | A heartbeat every 30 s; no events | Gap remains |
| Three-way match | `tolerance_amount` assumed 5.00 and `tolerance_percent` 1.0 when settings were absent | Medium: a universal tolerance in code |
| `GET /reports/packet` | JSON with checksum; lists XLSX and PDF formats that do not exist | Medium: overstated capability |

The baseline also found two defects in committed code from before Codex's changes (migration 060, `governance.ts`):

1. **Revoking an impersonation did not end a session already in use.** The token carried no request id, and nothing on the request path looked at revocation.
2. **The impersonation scope was never enforced.** By default the operator became the tenant ADMIN with full write access, so they could post or approve journals as the customer. Their actions were audited under the customer's name.

The navigation migration 084 is already applied to the live database (2026-11-13) and was left in place.

## 2. Increment 1: what changed

### GAP-A01 support sessions (`gate.ts`, `governance.ts`, `ledger/entities.ts`)
- The impersonation token carries `imp` (the request id). The front gate checks the request on every call: it must be ACTIVE, unrevoked, unexpired, and issued by the same operator. A token with no `imp` is refused (`IMPERSONATION_INVALID`).
- Revoking one request, or `POST /platform/impersonation/revoke-all` (optionally `{tenantId}`), ends live sessions on their next request (`IMPERSONATION_ENDED`).
- Every scope is read-only. Writes get 403 `IMPERSONATION_READ_ONLY`. `DIAGNOSTIC_SUPPORT` has no write rights until a reviewed allow-list exists.
- Every request in a support session is written to `impersonation_audit_log` (REQUEST, WRITE_REFUSED, REFUSED_REVOKED, REFUSED_EXPIRED, SESSION_ENDED).
- The tenant `audit_log` names the operator: `Ada (support session by operator Olive Operator)`.
- `exit-impersonation` revokes the session row as well as clearing the cookie.

### GAP-A03 inbound ERP webhooks (migration 085, `connectors/webhooks.controller.ts`)
- `POST /api/webhooks/:connector` (connector slug). The HMAC-SHA256 is checked over the **raw bytes**, captured by the gate as billing webhooks already are, against an app-level key read from the environment variable named in `connector_types.webhook_secret_env`. Supported: QuickBooks (`intuit-signature`, both CloudEvents and `eventNotifications` formats) and Xero (`x-xero-signature`; a bad signature gets 401, which also answers Xero's intent-to-receive check).
- Fail closed: with no key configured the route answers 503 and accepts nothing.
- Replay and duplicates: `connector_webhook_deliveries` is unique on (connector, SHA-256 of payload), so a repeat delivery is a no-op. Neither provider signs a timestamp, so freshness cannot be checked. The stored hash is the replay control.
- Each event is matched to connections by the provider account (`realm_id`, `xero_tenant_id`). Only datasets the connection has enabled, and whose `connector_datasets.webhook_entities` name the event's entity, are queued. Other events are stored as UNMATCHED or IGNORED.
- The scheduled job `PROCESS_WEBHOOKS` (every minute) folds queued events into one incremental sync per connection and dataset through the existing sync engine (`trigger_code = 'WEBHOOK'`), running as the connection's creator with their current permissions and plan. It does not start while a sync of that dataset is running. Failures retry on later ticks until `webhook_max_attempts` (5), then FAILED (dead letter). Claims left by a crashed process return to the queue after an hour.
- `GET /api/connections/:id/webhook-events` returns tenant-scoped integration history.

### Provider-backed routes that invented data
Bank feed sync and connect, market rates and peers, address sales tax, and e-invoice IRN now return
`503 {code: PROVIDER_NOT_CONFIGURED, alternative}` and write nothing. Each one names the working alternative: statement
import, approved manual assumptions, document tax codes, or recording the portal's IRN. E-invoice now needs `tax.manage`.
The routes are kept so that no caller breaks.

### Three-way match
The amount tolerance is now the platform setting `three_way_match_tolerance_amount`, set to 0 by migration 085. Nothing is assumed in code.

## 3. Tests

`apps/api/test/modules/remediation.test.ts` runs a real API, the real engine and a disposable database. It covers:
read-only enforcement for both scopes, revoke and revoke-all against live sessions (including tenant scoping), forged
tokens, exit, operator attribution, fail-closed webhooks, wrong or missing signatures, byte-exact signing, one stored
delivery per payload with replay ignored, unmatched and ignored events, Xero intent-to-receive, queue processing through
the engine with retry then dead letter, cross-tenant history refused (404), the 503 provider routes writing no bank lines,
e-invoice permission, and the tolerance setting.

Results: see section 5.

## 4. Residual risks and open items

| Risk | Status / mitigation |
|---|---|
| The scheduler is in-process, so running two API instances would run every job twice (GAP-A02) | Open. Claims are atomic `UPDATE`s, so webhook processing is safe across instances, but other jobs are not. Redis/BullMQ is a new infrastructure dependency and needs an operating decision |
| Webhook freshness | Neither provider signs a timestamp. Replays are no-ops through the payload hash, but a delayed genuine delivery is still processed (it only triggers an incremental sync, so it is harmless) |
| Zoho Books inbound webhooks | Not built. Zoho is still pulled on schedule |
| Bank feeds, market data, tax rate service, GST IRP | Blocked on licensed providers and credentials. The routes fail honestly |
| Support sessions are read-only | A support case that needs a write must be done by the customer, or by a future reviewed allow-list |
| Webhook history has no UI yet | The API exists; the connector page does not show it |
| `navigation.config.ts` duplicates the `modules` table | Needs a decision on one source of truth (GAP-A11) |
| Codex's other uncommitted changes (about 60 web pages, migration 084 files, root FINAI_* reports) | Not reviewed in this increment |

## 5. Verification record

All runs used disposable databases; the live database was not touched by tests.

| Run | Result |
|---|---|
| `tsc --noEmit` (API), on exactly the committed files in an isolated worktree | pass |
| `remediation.test.ts` + `security-probe.test.ts` (every route: unauthenticated, cross-tenant, operator area), isolated worktree | **17 / 17 pass** |
| `remediation.test.ts` on the full working tree | 16 / 16 pass |
| Regression on the full working tree: `platform`, `connectors`, `purchasing`, `operator-roles` | 95 / 98: the 2 failures (`points the module rows at the screens`, `account panel`) come from the uncommitted migration 084 route changes, not from this increment |
| Migration 085 rehearsed on `financeai_rehearse_085` (a copy of live) | applied cleanly, seeds checked |

Defects found while testing and fixed in this increment:
- Starting a support session always failed outside UTC. `governance.ts` read the UTC `expires_at` as local time, which in IST put it 5½ hours earlier. The longest session allowed is 4 hours, so every new session already looked expired.
- `exit-impersonation` left the token usable when the session had not yet made an ordinary request. Exit now ends the impersonation request itself.

## 6. Rollback

- Code: revert the increment's commit.
- Migration 085 is additive: two tables, nullable columns, settings and a scheduled-job row, and a widened CHECK constraint. To reverse it: `DROP TABLE connector_webhook_events, connector_webhook_deliveries`; drop the three `connector_types` columns and `connector_datasets.webhook_entities`; restore `chk_run_trigger` without 'WEBHOOK' (only after deleting any WEBHOOK runs); delete the `PROCESS_WEBHOOKS` job and the two settings. MariaDB cannot roll back DDL, so the migration was rehearsed on a copy of the live database first. Backup dump: `financeai-before-085.sql` in the session scratchpad.
