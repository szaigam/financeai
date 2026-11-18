# FinAI Suite: deployment guide

How to install, configure, upgrade and check FinAI Suite. Two routes are described: containers (`docker-compose.yml`) and a
single machine running the four processes directly (`npm start`). Both run the same four services:

| Service | Port | Built from | Purpose |
|---|---|---|---|
| Calculation engine | 8001 | `services/calc` (Python, FastAPI) | Every financial figure; decimal arithmetic |
| AI microservice | 8002 | `services/ai` (Python) | The optional local AI provider |
| API | 4000 | `apps/api` (Node.js, NestJS) | Authentication, permissions, ledger, workflows, exports; runs migrations at start in the container route |
| Web app | 3000 | `apps/web` (Next.js) | The user interface; talks to the API only through its own `/api` route |

The database is MySQL 8.4 or MariaDB 10.4 and later. Development and every test run in this repository use MariaDB 10.4
(XAMPP). The container route uses MySQL 8.4; the migrations avoid engine-specific syntax, but a full test run on MySQL 8.4
has not been recorded (see FINAI_KNOWN_LIMITATIONS_AND_ASSUMPTIONS.md).

## 1. Prerequisites

- Node.js 24 and npm; Python 3.12 for the engine and the AI service (each has its own `.venv` under `services/*`).
- A database server and an empty database named `financeai` (or your own name in `MYSQL_URL`), with a user that can create
  tables, indexes and triggers. On MySQL, `log_bin_trust_function_creators=1` is needed for the triggers that protect
  posted journals and the audit log.
- HTTPS in front of the web app in production (a reverse proxy or load balancer). Session cookies are `secure` in production
  and will not be sent over plain HTTP.

## 2. Configuration

Copy `.env.example` to `.env` and fill it in. Never commit `.env`; it is ignored by git.

| Variable | Required | Notes |
|---|---|---|
| `MYSQL_URL` | yes | `mysql://user:password@host:3306/financeai` |
| `JWT_SECRET` | yes | `openssl rand -hex 32` |
| `CALC_SHARED_SECRET` | yes | Same value for the API and the engine; the API signs every engine request with it |
| `DATA_ENCRYPTION_KEY` | yes in production | 64 hex characters. Encrypts connector credentials, authenticator secrets and sign-in provider secrets in the database |
| `DATA_ENCRYPTION_KEYS_PREVIOUS` | during rotation | Comma-separated old keys (see section 6) |
| `CALC_URL`, `AI_SERVICE_URL` | yes | Where the API reaches the engine and the AI service |
| `API_URL` | yes (web) | Where the web server reaches the API |
| `OPERATOR_EMAIL`, `OPERATOR_NAME`, `OPERATOR_PASSWORD` | once | For `npm run operator:create`, which creates the first Super Admin |
| `OPERATOR_DEV_CODE` | never in production | A fixed authenticator code for local development only |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | optional | Cloud AI providers. When an organisation enables one, questions and the figures the assistant reads go to that provider |
| `STRIPE_*`, `RAZORPAY_*` | optional | Billing. Webhooks without their secret are refused (503), never accepted unsigned |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, other connector variables | optional | Accounting connectors. Without them the connector shows what is missing and stays unconfigured |

Platform settings that change behaviour without a restart (rate limits, lockout minutes, AI token limits, export limits per
plan) are rows in the database, edited from the Super Admin area.

## 3. Install with containers

```
cp .env.example .env            # then fill in the secrets
docker compose build
docker compose up -d
docker compose logs -f api      # migrations run first; wait for "listening"
docker compose exec -e OPERATOR_EMAIL=... -e OPERATOR_NAME=... -e OPERATOR_PASSWORD=... api node dist/src/modules/platform/bootstrap-operator.js   # first Super Admin, once
```

The API container runs `node dist/src/db/migrate.js` before it starts, so an upgrade is `docker compose build && docker
compose up -d`. Read section 5 before upgrading a database that holds real data.

## 4. Install on one machine

```
npm ci
python -m venv services/calc/.venv && python -m venv services/ai/.venv
node scripts/calc.mjs -m pip install -r requirements.txt     # engine dependencies into services/calc/.venv
node scripts/ai.mjs -m pip install -r requirements.txt       # AI service dependencies into services/ai/.venv
npm run migrate                                               # creates or upgrades the schema
npm run operator:create                                       # first Super Admin, once
npm start                                                     # builds, then runs all four services and restarts any that stop
```

`npm start -- --no-build` skips the build when nothing changed. `npm run dev` compiles pages on first use and watches files;
use it only while changing code.

## 5. Upgrading a database with real data

Migrations are forward-only and numbered (`apps/api/migrations/NNN_*.sql`; the latest is 092). An applied migration is
never edited; a change is always a new file. Before applying new migrations to a database with real data:

1. Take a full backup: `mysqldump --single-transaction --routines --triggers financeai > financeai-before-NNN.sql`.
2. Restore it into a scratch database and run the migrations there first:
   `MYSQL_URL=mysql://.../financeai_rehearse node apps/api/dist/src/db/migrate.js`.
3. Run the API test suite and open the main pages against the scratch copy.
4. Apply to the real database; keep the backup until the release is accepted.

Rollback is restoring that backup into a new database and pointing `MYSQL_URL` at it; migrations have no down scripts.
Posted journals and the audit log are protected by triggers and cannot be altered by a migration that does not drop them.

## 6. Operations

- **Health:** `GET /api/health` (process up) and `GET /api/ready` (database and engine reachable). The containers have
  health checks for the database, engine and AI service.
- **Key rotation:** move the current `DATA_ENCRYPTION_KEY` into `DATA_ENCRYPTION_KEYS_PREVIOUS`, set a new key, restart,
  run `npm run keys:rotate`, then remove the old key.
- **Scaling:** run one API instance until GAP-S1 in FINAI_SECURITY_AUDIT.md is closed (rate limits and lockout are per process).
  The background scheduler (automation checks and scheduled runs in `automation.ts`, company deletion in `deletion.ts`) must
  run in one instance only; set `SCHEDULER_DISABLED=1` on the others.
- **Backups:** daily database dumps to encrypted storage, tested by restoring.
- **Logs:** the API logs to standard output; request ids appear in v1 responses (`metadata.requestId`) for tracing.

## 7. After installing: checks

```
npm run test:calc     # engine: 363 tests
npm run test:ai       # AI service: 8 tests
npm run test:api      # API: each test file creates and drops its own database <db>_t_<name>; never point it at live data
```

Then sign in, create an organisation and a company, upload a trial balance, and confirm the Data Validation page shows the
ledger balanced and the Finance Overview cards show figures with their status.

## 8. Connecting accounting systems

Zoho Books, Tally and SAP connections need customer-specific credentials that are not in this repository. Until they are
entered, each connection page lists exactly which values are missing. See FINAI_ZOHO_BOOKS_INTEGRATION.md,
FINAI_TALLY_INTEGRATION.md and FINAI_SAP_INTEGRATION.md for the configuration steps and what has been tested (stub
servers only; no live tenant has been connected).
