import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Db, openDb, timestamp } from './db.js';
import { loadReferenceData } from './reference.js';

// dist/src/db -> apps/api
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'migrations');

/**
 * Migrations declare `DEFAULT CHARSET=utf8mb4` on some tables and nothing on others. A table naming only the character set
 * takes that set's default collation (utf8mb4_general_ci on MariaDB, utf8mb4_0900_ai_ci on MySQL 8); one naming nothing
 * takes the database's. If the two differ, a foreign key between such tables cannot be created and a fresh install stops
 * part-way. So the database default is aligned with the character set's default before anything is applied. This changes
 * only the default for tables created later; existing tables keep their collation.
 */
async function alignCollation(db: Db) {
  const [row] = await db.query(
    `SELECT s.default_collation_name AS db_collation, c.default_collate_name AS charset_collation
     FROM information_schema.schemata s JOIN information_schema.character_sets c ON c.character_set_name = 'utf8mb4'
     WHERE s.schema_name = DATABASE()`,
  );
  if (row && (row.db_collation !== row.charset_collation)) {
    await db.run(`ALTER DATABASE CHARACTER SET utf8mb4 COLLATE ${row.charset_collation}`);
  }
}

/**
 * Migration files the database has not applied yet. The API checks this at start-up and in readiness, so a database that is
 * behind the code is reported plainly ("run npm run migrate") instead of failing later on a missing column.
 */
export async function pendingMigrations(db: Db): Promise<string[]> {
  const applied = new Set((await db.query('SELECT name FROM schema_migrations').catch(() => [])).map((r: any) => r.name));
  return readdirSync(dir).filter((f) => f.endsWith('.sql') && !applied.has(f)).sort();
}

export async function migrate(db: Db): Promise<string[]> {
  await alignCollation(db);
  await db.run('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at VARCHAR(32) NOT NULL)');
  const applied = new Set((await db.query('SELECT name FROM schema_migrations')).map((r) => r.name));
  const pending = readdirSync(dir).filter((f) => f.endsWith('.sql') && !applied.has(f)).sort();

  for (const file of pending) {
    const statements = readFileSync(join(dir, file), 'utf8')
      .split(/^-- @@\s*$/m)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) await db.run(statement);
    await db.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', [file, timestamp()]);
    // Later migrations reference these rows, so they load after each file rather than at the end.
    await loadReferenceData(db);
  }
  return pending;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openDb();
  const done = await migrate(db);
  console.log(done.length ? `Applied: ${done.join(', ')}` : 'Already up to date');
  await db.close();
}
