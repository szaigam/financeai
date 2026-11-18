# FinAI Suite: security audit

Date: 2026-11-18. Scope: the API (`apps/api`), web app (`apps/web`), calculation engine (`services/calc`), database
migrations and deployment files in this repository. This is an internal review of controls as built and tested. It is
not a penetration test by an independent party and not a certification; FinAI makes no claim of compliance with SOC 2,
ISO 27001, GDPR, DPDP or any other framework on the strength of it.

Status words: **VERIFIED** (an automated test proves it on every run), **IMPLEMENTED** (in the code, reviewed, no
dedicated test), **GAP** (missing or weaker than it should be), **BLOCKED** (needs something outside the repository).

## 1. Summary

| Area | Status | Evidence |
|---|---|---|
| Every route needs a session unless marked public | VERIFIED | `security-probe.test.ts` walks every registered route without a session |
| Tenant isolation (no reading or writing another organisation's records by id) | VERIFIED | `security-probe.test.ts` tries every route with a second organisation's session and real ids; `tenant-roles.test.ts` |
| Entity restriction within a tenant | VERIFIED | `loadEntity` reports an unreachable entity as missing; `intelligence.test.ts` (restricted user), `foundation.test.ts` |
| Role-based permissions on every route | VERIFIED | `@RequirePermission` on controllers; `tenant-roles.test.ts`, `company-roles.test.ts`, `operator-roles.test.ts` |
| Maker-checker on journals | VERIFIED | Database check `chk_maker_checker` (approver differs from creator) and service rules; `foundation.test.ts` |
| Posted records cannot be changed or deleted | VERIFIED | Triggers `journals_guard_update`, `journals_guard_delete`, `journal_lines_guard_insert` (migration 001); corrections are reversals; tests in `foundation.test.ts` |
| Audit trail cannot be edited | VERIFIED | Triggers `audit_log_no_update`, `audit_log_no_delete`; support sessions record the operator's name |
| Passwords | VERIFIED | scrypt with a random salt, constant-time comparison (`auth.ts`) |
| Sign-in lockout (shared across instances) and request rate limits (per instance) | VERIFIED | `login_lockout_minutes`, `auth_requests_per_minute`, `api_requests_per_minute` platform settings (`rate-limit.ts`); counts are per process (see GAP-S1) |
| Multi-factor sign-in, single sign-on (OIDC) | VERIFIED | `/security/login/mfa`, OIDC ID-token signature checked against the provider's keys (`crypto.ts`); `platform.test.ts` |
| Session cookie | VERIFIED | `httpOnly`, `sameSite=strict`, `secure` in production, fixed lifetime |
| Secrets stored in the database (connector credentials, authenticator secrets, SSO secrets) | VERIFIED | AES-256-GCM under `DATA_ENCRYPTION_KEY`, key rotation with `DATA_ENCRYPTION_KEYS_PREVIOUS` and `npm run keys:rotate`; `platform.test.ts` |
| Secrets in the browser | VERIFIED | Connector, payment and AI keys are read on the server only; the web app calls the API through its own `/api` route; connector status endpoints return whether a credential is set, never the value (`connectors.test.ts`) |
| Secrets in the repository | VERIFIED | `.env` is ignored; `.env.example` holds names and placeholders only (checked 2026-11-18) |
| Payment and accounting webhooks | VERIFIED | HMAC over the raw body with constant-time comparison (Stripe, Razorpay, Intuit, Xero); an unconfigured webhook answers 503 rather than accepting unsigned calls |
| Engine calls | IMPLEMENTED | The API signs requests to the calculation engine with `CALC_SHARED_SECRET` |
| Exports: spreadsheet formula injection | VERIFIED | Cells starting `=`, `+`, `-`, `@` are neutralised in CSV; XLSX writes inline strings only (`platform.test.ts`, "neutralised") |
| Exports: PDF and PowerPoint | VERIFIED | Text escaped for PDF strings and XML; structure checked in `platform.test.ts`; PDF read back with `pypdf` in strict mode |
| Export limits and metering | VERIFIED | `assertWithinLimit(..., 'exports')` and `REPORT_EXPORTS` usage on every export (`plan-limits.test.ts`, `usage.test.ts`) |
| Browser security headers | IMPLEMENTED | `next.config.ts`: Content-Security-Policy, `X-Frame-Options: DENY`, HSTS in production, no-sniff, referrer policy |
| AI assistant can only read | VERIFIED | Tool list is read-only by construction and checked by name (`intelligence.test.ts`); tools run with the user's own permissions; tool output is treated as data, not instructions (prompt-injection rule in the system prompt) |
| AI never modifies posted or approved records | VERIFIED | The assistant has no write tool (`intelligence.test.ts` rejects any tool not named `get_` or `list_`); posting goes only through the journal workflow with maker-checker |
| Erasure requests | VERIFIED | `erasure-requests.test.ts`: the organisation is suspended and told plainly that nothing was deleted; refused while a legal hold applies |

## 2. Findings from this audit

| Id | Finding | Severity | Status |
|---|---|---|---|
| S-01 | The AI ledger-entries tool selected a column that does not exist (`journal_number`) and filtered by entity without the tenant | Medium: the tool always failed; tenant scoping relied on the entity check alone | Fixed 2026-11-18: `j.number`, tenant on journals and accounts; test "reads ledger entries for an account" |
| S-02 | The AI system prompt listed example account codes (1000, 1100, 2000, 4000, 5000) and fixed two decimals | Low (accuracy): a model could cite a code the company does not have, or wrong decimals for JPY, KWD | Fixed: cite only codes a tool returned; decimals from the currency's minor units; missing figures disclosed, never zero |
| S-03 | Report exports carried no statement of company, period, currency, data status or who produced them | Low (integrity of reports read outside the app) | Fixed: "About this report" first sheet/page/slide on every export |

## 3. Open gaps

| Id | Gap | Effect | Recommended action |
|---|---|---|---|
| GAP-S1 | General API request throttling (requests per minute) is counted in each API process | With several instances each allows the limit; this is throttling, not the sign-in control | Sign-in lockout is shared: every sign-in route (including the legacy `/api/auth/login`, corrected 2026-11-18) counts failures in `login_failures` in the database (`foundation.test.ts`, "counts failures in the database"). Move the general throttle to a shared store before running several instances |
| GAP-S2 | No independent penetration test | Unknown unknowns | Commission one before handling customer data in production |
| GAP-S3 | Dependency vulnerability scanning is not part of the build | Known-vulnerable packages could ship | Add `npm audit --omit=dev` and `pip-audit` to CI and act on high findings |
| GAP-S4 | Cloud AI providers receive the question and tool results (company figures) when an organisation enables them | Data leaves the deployment | Already off by default and per organisation; state it in the customer agreement; the local provider keeps data in the deployment |
| GAP-S5 | Database at rest | Encryption at rest depends on the host | Use an encrypted volume or managed database with encryption at rest |
| GAP-S6 | Backups | `backups/` holds local dumps made during this work; they contain financial data | Keep them out of shared drives; production backups belong in encrypted, access-controlled storage with a retention policy |

## 4. How to re-check

```
npm run test:api            # includes security-probe, roles, tenant isolation, webhooks, exports
npm run test:calc           # engine
```

The security probe enumerates the routes at run time, so a new route is covered without editing the test.
