# FinAI Suite — CI/CD Report

Date: 2026-12-01. Pipeline: `.github/workflows/ci.yml`. The repository has no remote, so the pipeline has not run on a
CI server; every step below was run locally.

## Original condition

- Commit `1d5fe51` ("Remove documentation, test suites, test scripts and test data at the owner's request") deleted
  135 files, including `apps/api/test` (an end-to-end suite and 50 module suites over disposable databases),
  `services/calc/tests` (29 files), `services/ai/tests`, `services/calc/requirements-dev.txt` and the `test`,
  `test:calc`, `test:ai`, `test:api` scripts.
- The workflow still ran `npm run test:calc` and `npm run test:api`, which no longer existed: every CI run would fail.
- An earlier attempt in this engagement to replace those steps was correctly refused as weakening a quality gate.

## Work performed

1. **Restored the deleted suites from git history** rather than writing weaker new ones: `apps/api/test/**`,
   `services/calc/tests/**`, `services/ai/tests/**`, `services/calc/requirements-dev.txt` (pytest 9.2.0, httpx 0.28.1),
   and the four test scripts. History is preserved: the files are the same as before deletion.
2. **Made them run against today's code**:
   - `apps/api/tsconfig.test.json` compiles `src`, `scripts` and `test` (the production `tsconfig.json` builds `src`
     only, so the restored `npm test` compiled no tests and reported "0 tests" — a false pass, not counted).
   - Installed the Python test dependencies into the engines' virtual environments.
3. **Fixed what the restored suites found.** First full API run: 637 tests, 616 passed, 13 failed, 8 cancelled. Code
   defects fixed (the test was right):
   - Cash flow: my earlier residual rule for accumulated depreciation also fired for companies without such an
     account. Restricted to when an accumulated-depreciation account moved; two tests added.
   - Monthly dashboard observations crashed on a month without DSO (from my earlier rule additions). Fixed; test added.
   - Statement import (uncommitted work that predates this phase): the new account classifier had lost the rule that a
     balance-sheet line is classified among balance-sheet kinds, so "Building we own, net of depreciation" was read as
     depreciation expense and left unmapped (7 financial-analysis tests and the formula-registry and workbook-parity
     suites, which upload it first). Restored in `statements/classify.ts`.
   - Statement import: a workbook with one trial-balance sheet per year posted only one year and used the others as
     cross-checks; sheets covering different periods are now joined (`statements.ts`).
   - Statement import: a one-sheet CSV with no figures was accepted as a "reference sheet"; it is refused again.
   - Statement import: a statement kept beside a trial balance was listed twice in the upload report.
   - Annualisation (my migrations 108–110) multiplied an annual upload posted into its last month by twelve again
     (payables turnover 240x instead of 20x). Flows now count the months they cover (`flowMonths`).
   - DuPont no longer multiplied out to ROE after ROE was annualised; its asset-turnover step is now annualised too
     (migration 119).

   **Expected values changed, each because the behaviour changed on purpose and is documented in the test:**
   - `treasury.test.ts` ROE for January–March: 13.7931 → 55.1724 (80 × 12 / 3 ÷ 580), the annualised basis of
     migration 110.
   - `financial-analysis.test.ts` payables turnover: 20.00 → 21.54, on average payables as the ratio report computes
     it (700,000 ÷ ((30,000 + 35,000) / 2)), so one ratio shows one value across pages.
   - `trial-balance.test.ts` foreign-currency trial balance: the import now accepts the file and refuses to post it
     (preview problem and 422 on submit, same message) instead of refusing the upload; the test checks posting is
     refused.
   - `statements.test.ts` an unreadable `.xls`: the import now reads real `.xls` files, so the test expects a 422 for
     unreadable content instead of the old "save as .xlsx" message.
4. **Added tests**: formula completion (7), report schedules (5), cash-flow residual (2), observations (1); large-ledger benchmark (`npm run perf:ledger -w apps/api`).
5. **Pipeline steps added** after the restored tests: AI service tests, migration validation (`npm run migrate` on the
   empty CI database), gap audit (`npm run audit`), production build. No existing step was removed.
6. **Scripts read CI configuration**: `scripts/audit.mjs` and `scripts/verify-pages.mjs` take `MYSQL_URL` from the
   environment (as CI sets it) before `.env`.

## Pipeline

| # | Step | Command | Local result |
|---|---|---|---|
| 1 | Install | `npm ci`, Python venv + `requirements-dev.txt` | n/a locally |
| 2 | Dependency audit | `npm audit`, `pip-audit` | not run locally |
| 3 | Typecheck (API and web) | `npm run typecheck` | pass |
| 4 | Engine tests | `npm run test:calc` | 379 passed |
| 5 | API tests (end-to-end + 51 module suites) | `npm run test:api` | 642 passed, 0 failed |
| 6 | AI service tests | `npm run test:ai` | 8 passed |
| 7 | Migration validation | `npm run migrate` | all 117 migration files (numbered to 120) apply; each API test world migrates an empty database |
| 8 | Gap audit | `npm run audit` | 0 blocking |
| 9 | Production build | `npm run build` | pass |

Staging-only gates (need a company's posted data and a user's credentials, supplied as `VERIFY_EMAIL` and
`VERIFY_PASSWORD` secrets): `npm run verify:finance`, `npm run verify:security`, `npm run verify:pages`.

## Not done

- **Lint**: the repository has no linter configuration; none was added in this phase.
- **Browser end-to-end tests of workflows** (create, approve, post, reverse through the screens) do not exist as a
  suite; the API suite covers these workflows at the API, and `verify:pages` covers that every page renders.
- **Environments**: no separate staging or production deployment configuration exists in the repository.
- **The pipeline has not run on a CI server** (no remote). The first run will also be the first on Oracle MySQL 8.4;
  everything so far has run on MariaDB 10.4.
