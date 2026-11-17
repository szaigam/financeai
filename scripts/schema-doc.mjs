// Writes FINAI_DATABASE_SCHEMA_DOCUMENTATION.md from the database itself, so the document always matches the schema.
// Usage: MYSQL_URL=mysql://root@127.0.0.1:3306/financeai node scripts/schema-doc.mjs [output.md]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const mysql = createRequire(import.meta.url)('mysql2/promise');
const url = process.env.MYSQL_URL ?? 'mysql://root@127.0.0.1:3306/financeai';
const out = process.argv[2] ?? 'FINAI_DATABASE_SCHEMA_DOCUMENTATION.md';
const db = await mysql.createConnection({ uri: url });
const schema = new URL(url).pathname.slice(1);

const [tables] = await db.query(
  `SELECT TABLE_NAME AS name, TABLE_ROWS AS approx_rows FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME`, [schema]);
const [columns] = await db.query(
  `SELECT TABLE_NAME AS t, COLUMN_NAME AS c, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS dflt, COLUMN_KEY AS k
   FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION`, [schema]);
const [fks] = await db.query(
  `SELECT TABLE_NAME AS t, COLUMN_NAME AS c, REFERENCED_TABLE_NAME AS rt, REFERENCED_COLUMN_NAME AS rc
   FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME, COLUMN_NAME`, [schema]);
const [indexes] = await db.query(
  `SELECT TABLE_NAME AS t, INDEX_NAME AS i, NON_UNIQUE AS nu, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols
   FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE ORDER BY TABLE_NAME, INDEX_NAME`, [schema]);
const [checks] = await db.query(
  `SELECT TABLE_NAME AS t, CONSTRAINT_NAME AS n, CHECK_CLAUSE AS clause FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? ORDER BY TABLE_NAME, CONSTRAINT_NAME`, [schema]);
const [migrations] = await db.query('SELECT name FROM schema_migrations ORDER BY name');
await db.end();

const by = (rows, key = 't') => rows.reduce((m, r) => m.set(r[key], [...(m.get(r[key]) ?? []), r]), new Map());
const cols = by(columns), keys = by(fks), idx = by(indexes), chk = by(checks);
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const has = (t, c) => (cols.get(t) ?? []).some((x) => x.c === c);
const AUDIT = ['created_at', 'updated_at', 'created_by', 'updated_by'];

let md = `# FinAI Suite: database schema\n\n`;
md += `Generated from the \`${schema}\` database by \`scripts/schema-doc.mjs\`; regenerate it after each migration rather than editing it.\n`;
md += `Migrations applied: ${migrations.length} (latest \`${migrations.at(-1)?.name}\`). Tables: ${tables.length}.\n\n`;
md += `## How to read it\n\n- **Tenant scope**: the table carries \`tenant_id\`; every query filters on it. Tables without it are platform reference data (currencies, standards, statuses) or are scoped through their parent row.\n`;
md += `- **Company scope**: the table carries \`entity_id\` (a legal entity / company).\n- **Audit columns**: which of ${AUDIT.join(', ')} the table has. Posted accounting records are never updated in place: corrections are reversing journals, and every action is in \`audit_log\`.\n`;
md += `- **Versioning**: tables whose name ends in \`_versions\` or \`_history\` keep every prior state; their parent holds the current one.\n`;
md += `- **Rollback**: migrations are forward-only. Each one is rehearsed on a restored copy of live and applied after a backup; the rollback is that backup.\n\n`;
md += `## Summary\n\n| Table | Tenant | Company | Audit columns | Foreign keys | Approx. rows |\n|---|---|---|---|---|---|\n`;
for (const t of tables) {
  md += `| [${t.name}](#${t.name.replace(/_/g, '-')}) | ${has(t.name, 'tenant_id') ? 'yes' : ''} | ${has(t.name, 'entity_id') ? 'yes' : ''} | ${AUDIT.filter((c) => has(t.name, c)).join(', ')} | ${(keys.get(t.name) ?? []).length || ''} | ${t.approx_rows ?? ''} |\n`;
}
md += `\n## Tables\n`;
for (const t of tables) {
  md += `\n### ${t.name}\n\n| Column | Type | Null | Default | Key |\n|---|---|---|---|---|\n`;
  for (const c of cols.get(t.name) ?? []) md += `| ${c.c} | ${esc(c.type)} | ${c.nullable === 'YES' ? 'yes' : 'no'} | ${esc(c.dflt)} | ${c.k} |\n`;
  const f = keys.get(t.name) ?? [];
  if (f.length) md += `\nForeign keys: ${f.map((x) => `\`${x.c}\` → \`${x.rt}.${x.rc}\``).join('; ')}.\n`;
  const i = (idx.get(t.name) ?? []).filter((x) => x.i !== 'PRIMARY');
  const pk = (idx.get(t.name) ?? []).find((x) => x.i === 'PRIMARY');
  md += `\nPrimary key: ${pk ? `\`${pk.cols}\`` : 'none'}.`;
  if (i.length) md += ` Indexes: ${i.map((x) => `${x.nu ? '' : 'unique '}\`${x.i}\` (${x.cols})`).join('; ')}.`;
  const k = chk.get(t.name) ?? [];
  if (k.length) md += `\n\nChecks: ${k.map((x) => `\`${x.n}\`: ${esc(x.clause)}`).join('; ')}.`;
  md += '\n';
}
writeFileSync(out, md);
console.log(`${out}: ${tables.length} tables, ${columns.length} columns, ${fks.length} foreign keys`);
