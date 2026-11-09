# Writing a module

Written for engineers and agents adding a business module. Read [ARCHITECTURE.md](ARCHITECTURE.md) first; its rules all apply. Reference modules: `apps/api/src/expenses/expenses.ts` and `apps/api/src/assets/assets.ts`, `apps/web/src/app/(app)/assets/page.tsx`, `services/calc/app/tax_assets.py`.

## Rules

1. **All financial arithmetic is in the Python engine**, with `Decimal`, via `CalcClient`. The API adds and subtracts nothing. Amounts are strings. In SQL, a parameter used in arithmetic or comparison with a DECIMAL needs `CAST(? AS DECIMAL(19,4))`.
2. **Anything reaching the ledger goes through a journal** using `JournalsService.create(actor, JournalBody.parse(...), SOURCE)` then `submit`, and follows its approval with `JournalHooks` (`journals.hooks.push(this)` in the constructor). Never insert into `journals` directly. Implement `onPosted`, `onRejected` (discard the journal with `journals.discard` if nothing is left to correct), `beforeReverse` and `onReversed` as needed.
3. **Everything is data.** Options, labels, thresholds, statuses shown to users and defaults live in tables, never in code. No country, currency or tax rule is hardcoded.
4. **Amounts belong to an entity**, because accounts, parties and items are shared across a tenant's entities.
5. **Scope every query.** Use `tenant_id`, and `loadEntity(db, actor, entityId)` for entity access; return 404 for anything out of reach. Every route has `@RequirePermission`.
6. **Audit every change** with `audit(tx, actor, action, subjectType, subjectId, detail)`.
7. **Protect records** with triggers where a posted or approved record must not change.
8. **No fake data or fake controls.** Forecasts and assumptions are labelled as such and kept apart from actuals. Never fabricate market data, tax rules or statutory figures. If something needs an external service you cannot reach, build the interface and say it is not connected.
9. **Do not duplicate.** Reuse `controlAccount`, `nextSequence`, `loadEntity`, `audit`, `Paging`, `isoDate`, `amount`, `rate`, and the web components in `components/ui.tsx`.

## Where a module's code goes

Only touch your own paths. Never edit a file outside them; if you need a shared change, list it in your final report.

| What | Path |
|---|---|
| API | `apps/api/src/modules/<name>/` with `index.ts` exporting a default `Plugin` from `src/plugin.ts` |
| Schema | `apps/api/migrations/<assigned number>_<name>.sql`, statements split by a line `-- @@` |
| Engine | `services/calc/app/plugins/<name>.py` exporting `router = APIRouter()`; routes are mounted with the service secret |
| Engine tests | `services/calc/tests/test_<name>.py` |
| API tests | `apps/api/test/modules/<name>.test.ts`, using `startWorld` from `test/harness.ts` |
| Screens | `apps/web/src/app/(app)/<route>/page.tsx` and `apps/web/src/components/<name>/` |

Import paths inside a module need `.js` suffixes: `../../db/db.js`. Migrations depend only on 001-005, not on each other. The file must apply to a database that already holds data, so backfill existing tenants, and lift any trigger your backfill hits. Set `modules.route` and `permission_code` there so the sidebar updates. New control accounts go in `control_account_roles` and `account_templates`, backfilled for existing tenants the way `005` does, with `subledger_only` set. Other per-tenant defaults go in `Plugin.provision` plus a backfill. New permissions go in `permissions` and `role_permissions`.

## Running your tests

Other modules are being written at the same time, so compile to your own folder and ignore errors in files that are not yours.

```sh
cd apps/api
npx tsc -p tsconfig.json --outDir dist-<name>
node --env-file=../../.env --test --test-concurrency=1 dist-<name>/test/modules/<name>.test.js

cd ../../services/calc
./.venv/Scripts/python.exe -m pytest -q tests/test_<name>.py

cd ../../apps/web
npx tsc --noEmit --incremental false
```

Call `startWorld({ name, calcPort })` with your assigned port. It gives you real sessions (`maker`, `checker`, `auditor`, `admin`, `cfo`, `stranger`), two entities, fiscal 2026 periods, the standard accounts and `approveAndPost`.

Do not touch the `financeai` database, ports 3000, 4000 or 8001, or anything that is running. Do not run `next build`. Do not commit.

Every module tests: the happy path, tenant isolation, entity and permission refusal, tie-out to the ledger where it posts, and each control's failure case. Check a figure by hand before asserting it. Never weaken a test to pass it.

## Finishing

Report: what works, what is missing against the spec section, files outside your paths you need changed, and test counts as actually run. Do not claim anything you did not run.
