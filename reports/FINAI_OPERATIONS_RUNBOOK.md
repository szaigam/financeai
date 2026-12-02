# FinAI Suite — Operations Runbook

For whoever deploys and runs FinAI Suite. Every command here exists in the repository; anything that needs an outside
service or a decision is marked **External**.

## 1. Components

| Service | Port | Start (single host) | Container | Health |
|---|---|---|---|---|
| Calculation engine (FastAPI, Python 3.12+) | 8001 | `npm start` supervisor | `services/calc/Dockerfile` | `GET /health` |
| AI service (FastAPI) | 8002 | `npm start` supervisor | `services/ai/Dockerfile` | `GET /health` |
| API (NestJS, Node 24+) | 4000 | `npm start` supervisor | `apps/api/Dockerfile` | `GET /api/health` (live), `GET /api/ready` (database, engine, no pending migration) |
| Web (Next.js) | 3000 | `npm start` supervisor | `apps/web/Dockerfile` | page load |
| Database | 3306 | MySQL 8.4 or MariaDB 10.4+ | `mysql:8.4` in `docker-compose.yml` | `mysqladmin ping` |

`docker-compose.yml` starts them in dependency order: the API waits for a healthy database, engine and AI service, and
the web app waits for a ready API. The API container runs pending migrations before it starts.

## 2. Environments

| | Development | Staging | Production |
|---|---|---|---|
| `NODE_ENV` | unset | `production` | `production` |
| Database | local, `financeai_v2` | its own database and credentials | its own database and credentials |
| `DATA_ENCRYPTION_KEY` | any 64-hex key | its own key | its own key, never shared with staging |
| `OPERATOR_DEV_CODE` | allowed | **must not be set** (the API refuses to start) | **must not be set** |
| Payment gateways | test keys | test keys | live keys (**External**) |
| Email provider | none or sandbox | sandbox/test domain | verified sending domain (**External**) |
| Scheduler (`SCHEDULER_DISABLED`) | optional | on | on, on exactly one API instance |

Configuration comes only from environment variables (`.env.example` lists every one). Staging and production secrets
are never committed and never used in CI: CI uses throw-away values against a throw-away database.

## 3. Secrets

- Generate each secret with `openssl rand -hex 32`. `JWT_SECRET`, `CALC_SHARED_SECRET` and `DATA_ENCRYPTION_KEY` are
  required; the API refuses to start in production without the encryption key.
- Provider credentials (email, payments, connectors, AI keys) entered in the Super Admin console are sealed with
  `DATA_ENCRYPTION_KEY` (AES-GCM) and are never returned to the browser.
- **Key rotation:** move the current key to `DATA_ENCRYPTION_KEYS_PREVIOUS`, set a new `DATA_ENCRYPTION_KEY`, restart,
  run `npm run keys:rotate -w apps/api`, then remove the old key.
- `npm run lint:secrets` (also in CI) fails the build if a key, private key or `.env` file is committed.

## 4. Release and migration plan

1. CI on the branch: lint and secret scan, dependency audit, typecheck, engine tests, API tests, AI tests, migrations
   on an empty database, gap audit, production build (`.github/workflows/ci.yml`).
2. Back up production (section 5) and keep the file until the release is accepted.
3. Deploy to staging with a copy of production data restored from that backup; the API applies migrations on start.
4. On staging run `npm run verify` (gap audit, finance tie-outs, security probes, every page) with a staging user's
   credentials in `VERIFY_EMAIL` / `VERIFY_PASSWORD`. A failure blocks promotion.
5. Deploy the same images to production. Watch `/api/ready` and the job and integration checks (section 6).

Migrations are forward-only, numbered files in `apps/api/migrations`; each is recorded once applied. They are written to
be safe to run on a live system (additive columns and tables, guarded inserts). A migration that rewrites a large table
must say so at its top and be scheduled in a maintenance window.

## 5. Backup and restore

- `npm run db:backup` writes a transactional dump (routines, triggers and events included) of the database `MYSQL_URL`
  names to `BACKUP_DIR` (default `./backups`, ignored by git).
- `npm run db:verify-restore [file]` restores a dump (a fresh one if no file is given) into a scratch database, compares
  every table's row count and checksum and the trigger count with the source, prints MATCH or MISMATCH, and drops the
  scratch database. It never writes to the source and refuses to reuse an existing database name.
- Client tools are taken from `PATH` or `MYSQL_BIN`; the password reaches them through the environment, not the
  command line.
- **External:** schedule the backup (at least daily, plus before every release), copy the files off the host to
  encrypted storage with a retention policy, and run `db:verify-restore` on a schedule. Point-in-time recovery needs
  binary logging on the database server and archiving of the binary logs.

**Restoring production:** stop the API (so nothing writes), restore the chosen dump into a new database with the `mysql`
client, point `MYSQL_URL` at it, start the API (it applies any migrations newer than the dump), check `/api/ready`, then
run `npm run verify` before reopening to users. Keep the damaged database until the restore is accepted.

## 6. Monitoring

| What | Where it is recorded | Alert when |
|---|---|---|
| API liveness / readiness | `GET /api/health`, `GET /api/ready` | not 200 for 2 minutes |
| Scheduled jobs (report schedules, approval escalation, checks, connector syncs) | `scheduled_jobs.last_run_at`, `job_runs` (status, summary) | a job's `last_run_at` older than twice its interval, or a FAILED run |
| Report schedules | `report_schedules.last_status`, `last_detail` | `FAILED` |
| Email | `email_delivery_logs` (status per message) | any `FAILED`, or `NOT_CONFIGURED` in production |
| Connectors | `sync_runs` and `sync_run_logs` (also on the Integrations screens) | a failed sync, or no sync within its interval |
| Calculation runs | `financial_calculation_runs` | `PARTIAL_INCOMPLETE` after a period close |
| Audit trail | `audit_log` (append-only) | — (evidence, not an alert) |

**External:** an uptime checker for the two health endpoints, log shipping from the containers' stdout, and an error
tracker (for example Sentry) are not wired in; they need an account and a DSN. Until then, unhandled API errors appear
only in the API's own output.

## 7. Rollback

- **Application:** redeploy the previous image tags. Migrations are additive, so the previous code runs on the newer
  schema; it ignores tables and columns it does not know.
- **Data:** if a release damaged data, restore the pre-release backup as in section 5. Journals, approvals and audit
  records are immutable by database triggers, so a fix-forward (reversing journals) is preferred to a restore wherever
  the ledger itself is sound.
- Never delete a migration file or its record to "undo" it; write a new migration.

## 8. Performance envelope (measured)

From `apps/api/test/perf` on a single developer laptop (MariaDB 10.4, 512 MB buffer pool); see
`FINAI_PERFORMANCE_REPORT.md` for the full tables. Ledger reports read every posted line in the range on each request:
about 0.2 s at 10,000 lines, 2 s at 100,000 and 30–35 s at 1,000,000. A company expected to pass a few hundred thousand
lines a year needs the pre-aggregated period balances described there before it goes live.

## 9. Routine tasks

| Task | Command |
|---|---|
| First Super Admin | `npm run operator:create -w apps/api` (reads `OPERATOR_*` from the environment) |
| Apply migrations by hand | `npm run migrate` |
| Gap audit | `npm run audit` |
| Finance / security / page checks | `npm run verify:finance`, `verify:security`, `verify:pages` |
| Lint and secret scan | `npm run lint`, `npm run lint:python` |
| Key rotation | `npm run keys:rotate -w apps/api` |
