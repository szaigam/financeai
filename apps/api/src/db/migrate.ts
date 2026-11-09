import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Db, openDb, timestamp } from './db.js';
import { loadReferenceData } from './reference.js';

// dist/src/db -> apps/api
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'migrations');

export async function migrate(db: Db): Promise<string[]> {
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
