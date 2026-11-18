# FinAI Suite: database reset and rebuild report

Date: 2026-11-18. Outcome: a fresh database `financeai_v2`, built from the migrations alone, verified, and made the
application's database in `.env`. The previous database `financeai` was not dropped; it is the rollback and is kept at the
same schema version.

## 1. Environment verification (brief 4.1)

| Check | Finding |
|---|---|
| Database engine | MariaDB 10.4.32 (XAMPP), 127.0.0.1:3306 |
| Active database | `financeai` (from `MYSQL_URL` in `.env`) |
| Environment | Local development machine; not staging, not production |
| Services using it | API (port 4000, `npm run dev`), web (port 3000) through the API; the calculation engine and AI service hold no data |
| Other databases on the server | `financeai_rehearse_088` (restored copy used for rehearsals and browser tests), `financeai_uitest`, test databases `financeai_t_*` and `fp*` created and dropped by the test harness |
| Migrations | 89 applied on `financeai` at the start (latest 092); now 92 (latest 095) |
| Reference data needed | Currencies, countries and jurisdictions, accounting standards and subtypes, roles and permissions, formulas and ratio definitions, navigation, plans — all seeded by the migrations and `loadReferenceData` |
| Contents of `financeai` | 396 tables, 7,349 rows: one organisation (Szaigam), its users and sign-ins, the four Test Lab companies from 10-K filings (Apple, Microsoft, Coca-Cola, Walmart) |

## 2. Backup and restore test (brief 4.1, 4.2)

| Backup | Taken | Verified by |
|---|---|---|
| `backups/financeai-before-reset-2026-11-18.sql` | Before any reset step | Restored into `financeai_restorecheck`: 396 tables, 7,349 rows, 0 tables with a different row count, 103 of 103 triggers |
| `backups/financeai-before-093-095-apply.sql` | Before applying migrations 093 to 095 to `financeai` | Restored the same way: 396 tables, 7,358 rows, 0 differences, 103 triggers |

Backups are excluded from git (`.gitignore`). They hold financial data and belong in encrypted storage outside a shared drive.

## 3. Reset plan and approval (brief 4.2)

Options put to the owner on 2026-11-18, with the facts above:

1. Build a new database from the migrations, verify it, then point `.env` at it, keeping `financeai` as an instant rollback
   (no data deleted).
2. Drop and recreate `financeai` in place (destructive; recovery from the backup file).
3. Do not reset.

**The owner chose option 1.** No `DROP DATABASE` or `TRUNCATE` was run on `financeai`.

Deletion scope therefore: none on `financeai`. The fresh database starts with no organisations, users, companies,
statements or transactions.

## 4. Defect found on the way: a fresh install failed (CRITICAL)

The first fresh build stopped at migration 090 with "Foreign key constraint is incorrectly formed". Tables declaring only
`DEFAULT CHARSET=utf8mb4` take that character set's collation; tables declaring nothing take the database's. On a database
created with another default collation (or on MySQL 8, whose utf8mb4 default is `utf8mb4_0900_ai_ci`), a foreign key between
two such tables cannot be created. The migration runner now aligns the database's default collation with utf8mb4's before
it applies anything (`apps/api/src/db/migrate.ts`). Existing tables keep their collation; only the default for new tables
changes.

## 5. Fresh database build (brief 4.3)

```
CREATE DATABASE financeai_v2 CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
MYSQL_URL=mysql://root@127.0.0.1:3306/financeai_v2 node apps/api/dist/src/db/migrate.js
```

| Check | Result |
|---|---|
| Migrations applied from empty | 92 (001 to 095), no errors |
| Second run | "Already up to date" |
| Rebuilt from an empty database created with a different collation | Succeeds (the defect in section 4) |
| Tables / foreign key constraints / check constraints / triggers / columns | 396 / 598 / 191 / 103 / 2,986, identical to `financeai` at the same migration (095) |
| Tenant-owned tables with rows | None: no organisation, company, statement or transaction is seeded |
| Reference tables with rows | 171 (currencies 162, jurisdictions 280, accounting standards 9, account subtypes 19, roles 6, permissions 59, formula definitions 97, ratio definitions 40, menu entries 143, plans 3, and so on) |
| Collation | Every table `utf8mb4_general_ci` |

Schema quality (brief 4.4), from the schema audit of the fresh database:

| Requirement | Result |
|---|---|
| Primary key on every table | Yes, after migration 094 (`user_entity_roles` gained a surrogate key) |
| Financial amounts in decimal types | Yes: `decimal(19,4)` for amounts, `decimal(19,10)` for rates; flagged names are counts and codes |
| Tenant ownership indexed | Every `tenant_id` leads an index |
| Foreign keys | 598 constraints (600 key columns); `ai_knowledge_chunks.document_id` gained one (migration 094) |
| Tenant foreign keys | 48 tenant-scoped tables have no key to `tenants`; no orphan rows exist (audit finding DB-04, open) |
| Audit fields, versioning | As documented per table in FINAI_DATABASE_SCHEMA_DOCUMENTATION.md (generated from `financeai_v2`) |
| Immutable posted records | Triggers on journals, journal lines and the audit log (103 triggers) |

## 6. Acceptance (brief 4.5)

Run on `financeai_v2_accept`, a copy of the fresh database, so the fresh database itself stays empty. Script:
`accept-fresh.mjs` (session scratchpad), API on port 4200, engine on 8101.

| Check | Result |
|---|---|
| Application starts; `/api/health` | PASS |
| Database and engine reachable (`/api/ready`) | PASS |
| Sign-up creates the organisation, administrator and company | PASS |
| Sign-in with the new account | PASS |
| Context: one company, the 13-domain menu (88 entries under section headings) | PASS |
| Accounting periods generated for the fiscal year | PASS (12) |
| Create an upload | PASS |
| Upload a trial balance CSV; read and balanced | PASS |
| Suggested mappings confirmed by a person | PASS |
| Engine plans the journal; trial balance check V1 passes; profit 500.25 exact | PASS |
| Metric contract answers on an empty ledger with statuses, not zeros | PASS |

11 of 11 passed. The API test suites also build a fresh database for every suite from the same migrations
(FINAI_COMPLETE_TESTING_REPORT.md).

## 7. Switch-over

`.env` `MYSQL_URL` now names `financeai_v2` (only the database name changed; the previous file is kept outside the
repository). A process started before the switch keeps its connection until restarted.

**What the owner needs to do once:**

1. Set `OPERATOR_EMAIL`, `OPERATOR_NAME` and `OPERATOR_PASSWORD` in `.env` and run `npm run operator:create` to create the
   Super Admin on the fresh database. No password was invented for this.
2. Restart `npm run dev` (or `npm start`). The fresh database has no organisations: sign up again at `/signup`, then upload
   the companies' figures.

## 8. Rollback

Point `MYSQL_URL` back at `financeai` and restart. `financeai` has migrations 093 to 095 applied (rehearsed first, after the
backup in section 2), so it works with the current code. To return to the state before today, restore
`backups/financeai-before-reset-2026-11-18.sql` into a new database.

## 9. Incident during the change (OPS-01)

The API already running on port 4000 had been started before the switch, so it still used `financeai`, which was at
migration 092. When its code was rebuilt with migration 093's menu (`modules.nav_section`), `/api/context` failed with
"Unknown column m.nav_section". Resolved by applying 093 to 095 to `financeai` after the backup above. The API now reports a
database that is behind the code: at start-up it logs the missing migrations and the command to run, and `/api/ready`
answers 503 with `schema: migrations_pending` (tested in `foundation.test.ts`).
