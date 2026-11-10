# Storage: what takes space, and how to clean it safely

## What was found (10 November 2026)

The repository measured 2.34 GB, 40,457 files and 3,777 folders. Almost three quarters of that was build cache:

| Directory | Before | Purpose | Required? |
|---|---:|---|---|
| apps/web/.next | 1.72 GB | Next.js build output and Turbopack development cache, including single cache files over 200 MB | No: rebuilt by `npm start` or `npm run dev` |
| node_modules | 546 MB | JavaScript dependencies for every workspace (one hoisted copy, no duplicates per app) | Yes |
| services/calc/.venv | 48.5 MB | Python packages, shared by the calculation engine and the AI service | Yes |
| apps/api (source, migrations) | 22 MB | API source and schema history | Yes |
| apps/api/dist, dist-* | 19 MB | Compiled API and copies from test runs | No: rebuilt by `tsc` |
| backups | 7.1 MB | Database backups | Yes, never touched |

The largest packages in node_modules are `next` (184 MB), its native compiler `@next/swc-win32-x64-msvc` (105 MB), `echarts` (58 MB), `lucide-react` (37 MB), the native TypeScript compiler (27 MB) and `ag-grid-community` (21 MB). All are in use; none was removed or changed.

## What was done

`node scripts/storage.mjs clean --yes` removed only regenerable output: the Next.js cache and build, compiled API copies, TypeScript build info, and Python and pytest caches. Each removal is recorded in `storage-cleanup.log`.

The repository went from **2.34 GB to 611 MB**, and from 40,457 files to 34,400. No dependency, manifest, lockfile, source file, migration, configuration, `.env`, backup or database was changed. The database in `C:\xampp\mysql\data` lies outside the repository and was not touched.

Building again re-creates `apps/web/.next` (a production build is about 100–200 MB plus a build cache) and `apps/api/dist` (about 5 MB). The development cache grows back while `npm run dev` runs. Clean it again whenever it becomes large.

## Measured results

| State | Size | Files |
|---|---:|---:|
| Before | 2.34 GB | 40,457 |
| After cleanup | 611 MB | 34,400 |
| After cleanup and a fresh production build (`apps/web/.next` 236 MB, mostly build cache) | 851 MB | 37,613 |
| Production package (`node scripts/package.mjs`), outside the repository | 551 MB (dependencies 492 MB, web build 54 MB) | |

Production dependencies are only about 55 MB smaller than the development set: the largest packages (Next.js and its native compiler, echarts, lucide-react) are needed at run time.

After cleanup and a rebuild from scratch, the app was checked against the live database:
- Every figure of the four companies loaded from SEC 10-K filings still matches the filings (income, balance sheet, cash flow and trial balance, three years each).
- All 89 pages in the menu load with no error.
- All 199 GET API routes answer with no server error.
- Pages open in a median of 0.93 s in production mode.
- The API test suites for accounting, statements, companies, usage, subscriptions, corporate finance and planning pass (194 of 194).

## The cleanup tool

| Command | What it does |
|---|---|
| `node scripts/storage.mjs` or `audit` | Prints sizes of every major folder, the largest files and packages, and the safe cleanup candidates. Changes nothing. |
| `node scripts/storage.mjs report` | Writes the same to `storage-report.md`. |
| `node scripts/storage.mjs dry-run` | Lists what `clean` would remove, and how much space that frees. |
| `node scripts/storage.mjs clean --yes` | Removes those items and logs each one. Without `--yes` it only lists them. |
| `node scripts/storage.mjs verify` | Checks that everything the app needs is in place. |

To never touch a path, add `--exclude=path,path`, or list it in a `storage.config.json` at the repository root: `{ "exclude": ["apps/web/.next"] }`.

The tool only removes paths on its candidate list. It never removes `node_modules`, the Python environment, `.git`, source, migrations, `docs`, `scripts`, `data`, `backups`, `uploads` or `.env` files, even if a pattern matches inside them.

Stop `npm run dev` before cleaning: on Windows a running dev server keeps its cache files open.

## Production package

`node scripts/package.mjs [folder]` builds the API and web app and copies what production runs into a separate folder (by default `..\FinanceAi-deploy`). It then installs production dependencies there from the same lockfile (`npm ci --omit=dev`), so versions match exactly. The development workspace is not changed, apart from the regenerable build output.

## Rollback

- **Build output.** Nothing to restore: run `npm start` (it builds first) or `npm run dev`.
- **Dependencies.** Not touched. If they are ever damaged, run `npm ci` at the repository root: it reinstalls exactly the versions in `package-lock.json`.
- **Python environment.** Not touched. If it is ever lost, run `python -m venv services/calc/.venv` and then `services/calc/.venv/Scripts/pip install -r services/calc/requirements.txt -r services/ai/requirements.txt`.
- **MariaDB settings.** The one database setting changed in this work (`innodb_buffer_pool_size`, 16M to 512M, for speed) is backed up as `my.ini.bak` in the session scratchpad. To undo it, copy that file back to `C:\xampp\mysql\bin\my.ini` and restart MySQL from the XAMPP Control Panel.
