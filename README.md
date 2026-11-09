# FinanceAI

Global accounting and financial intelligence SaaS. This repository holds the foundation and first vertical slice: design system, executive overview, core accounting and administration. See [docs/SCOPE-STATUS.md](docs/SCOPE-STATUS.md) for what exists and what does not, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it fits together.

| Part | Stack | Path |
|---|---|---|
| Web | Next.js, React, TypeScript, Tailwind, ECharts | `apps/web` |
| API | NestJS, TypeScript | `apps/api` |
| Calculation engine | Python, FastAPI, `decimal` | `services/calc` |
| Database | MySQL 8 or MariaDB 10.4+ | `apps/api/migrations` |

## Run it locally

Requires Node 24+, Python 3.11+ and a running MySQL or MariaDB server with an empty `financeai` database.

```sh
npm install
cp .env.example .env        # set MYSQL_URL, JWT_SECRET and CALC_SHARED_SECRET

cd services/calc
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-dev.txt   # .venv/bin/python on macOS and Linux
cd ../..

npm run migrate             # creates the tables and loads reference data
npm start                   # builds, then runs the engine, API and web app in production mode; Ctrl+C stops all three
```

`npm start` is the way to use FinanceAI: pages are compiled ahead of time and open several times faster. `npm run dev` compiles each page the first time it opens and reloads on every code change, which is for changing the code only. `npm start -- --no-build` skips the build when nothing has changed.

Open http://127.0.0.1:3000 and create an organisation at `/signup`. There is no sample data: every figure on every screen comes from what the organisation records or imports.

## Super Admin

The platform console is at http://127.0.0.1:3000/platform, with its own sign-in. Create the first operator once: set `OPERATOR_EMAIL`, `OPERATOR_NAME` and `OPERATOR_PASSWORD` (12 characters or more) in `.env`, run the command below, and add the key it prints to an authenticator app. It is shown only once.

```sh
npm run operator:create
```

## AI Copilot

Set `ANTHROPIC_API_KEY` in `.env` and restart. Until then the copilot says it is not configured. Provider, model and personas are masters in Super Admin. The key is read from the environment only.

## Tests

```sh
npm test
```

The API suite takes about forty minutes. It creates separate `<database>_t_*` and `<database>_test` databases and never touches your data. `.github/workflows/ci.yml` runs the same suites, a typecheck and a dependency audit on every push, once the repository has a remote.

## API

The API is served at `/api/v1/...`; `/api/...` reaches the same handlers for existing clients. `GET /api/health` reports that the process is up, and `GET /api/ready` that the database and engine are reachable; neither needs a sign-in. Every response carries an `X-Request-Id`, which also appears on that request's log line. A signed-in user can fetch `GET /api/v1/openapi.json`: every route with its method, path parameters, who may call it and which plan feature it belongs to, read from the route decorators. Request and response bodies are not described in it yet. Request limits are the `auth_requests_per_minute` and `api_requests_per_minute` platform settings.

## Changing configuration

Operators edit shared configuration under Masters in the Super Admin console, and changes reach organisations immediately. To add a master, register its table in `master_definitions` in a new numbered migration: fields, types and choices are read from the schema, so no screen is needed. Tables with a `tenant_id` are refused.
