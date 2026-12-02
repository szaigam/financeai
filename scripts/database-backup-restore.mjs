// Database backup and restore verification for the database MYSQL_URL names.
//
//   node --env-file=.env scripts/database-backup-restore.mjs backup            dump to BACKUP_DIR (default ./backups)
//   node --env-file=.env scripts/database-backup-restore.mjs verify [file]     restore a dump (default: a fresh one) into a
//                                                                               scratch database, compare it, then drop it
//
// The dump is transactional (--single-transaction) and includes routines and triggers, which the ledger's integrity
// rules live in. The password is passed to the client tools through MYSQL_PWD, never on the command line. Tools are
// found on PATH, or in MYSQL_BIN (for example C:\xampp\mysql\bin). verify never touches the source database beyond
// reading it, and refuses to restore into a database that already exists.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import mysql from 'mysql2/promise';

const run = promisify(execFile);
const [command = 'backup', given] = process.argv.slice(2);
if (!process.env.MYSQL_URL) throw new Error('Set MYSQL_URL (for example with --env-file=.env).');
const url = new URL(process.env.MYSQL_URL);
const database = decodeURIComponent(url.pathname.slice(1));
const host = url.hostname;
const port = url.port || '3306';
const user = decodeURIComponent(url.username);
const password = decodeURIComponent(url.password || process.env.MYSQL_PASSWORD || '');
const tool = (name) => path.join(process.env.MYSQL_BIN ?? '', process.platform === 'win32' ? `${name}.exe` : name);
const env = { ...process.env, MYSQL_PWD: password };
const base = ['-h', host, '-P', port, '-u', user];
const dir = path.resolve(process.env.BACKUP_DIR ?? 'backups');

async function backup() {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${database}-${new Date().toISOString().replace(/[:.]/g, '-')}.sql`);
  const started = Date.now();
  await run(tool('mysqldump'), [...base, '--single-transaction', '--quick', '--routines', '--triggers', '--events', '--hex-blob', `--result-file=${file}`, database], { env, maxBuffer: 1 << 26 });
  const size = fs.statSync(file).size;
  console.log(JSON.stringify({ action: 'backup', database, file, bytes: size, ms: Date.now() - started }, null, 2));
  return file;
}

/** Row count, checksum and trigger count for every table, so a restore can be compared table by table. */
async function fingerprint(conn, schema) {
  const [tables] = await conn.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name", [schema]);
  const out = {};
  for (const { t } of tables) {
    const [[{ n }]] = await conn.query(`SELECT COUNT(*) AS n FROM \`${schema}\`.\`${t}\``);
    const [[sum]] = await conn.query(`CHECKSUM TABLE \`${schema}\`.\`${t}\``);
    out[t] = { rows: Number(n), checksum: String(sum.Checksum) };
  }
  const [[{ n: triggers }]] = await conn.query('SELECT COUNT(*) AS n FROM information_schema.triggers WHERE trigger_schema = ?', [schema]);
  return { tables: out, triggers: Number(triggers) };
}

async function verify(file) {
  const conn = await mysql.createConnection({ host, port: Number(port), user, password });
  const scratch = `${database}_restore_check_${Date.now()}`;
  const [exists] = await conn.query('SELECT 1 FROM information_schema.schemata WHERE schema_name = ?', [scratch]);
  if (exists.length) throw new Error(`${scratch} already exists; refusing to restore over it.`);
  const before = await fingerprint(conn, database);
  await conn.query(`CREATE DATABASE \`${scratch}\` CHARACTER SET utf8mb4`);
  try {
    const started = Date.now();
    await new Promise((resolve, reject) => {
      const child = spawn(tool('mysql'), [...base, scratch], { env, stdio: ['pipe', 'inherit', 'inherit'] });
      fs.createReadStream(file).pipe(child.stdin);
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`mysql exited with ${code}`))));
    });
    const restoreMs = Date.now() - started;
    const after = await fingerprint(conn, scratch);
    const problems = [];
    for (const [t, f] of Object.entries(before.tables)) {
      const r = after.tables[t];
      if (!r) problems.push(`${t}: missing after restore`);
      else if (r.rows !== f.rows) problems.push(`${t}: ${f.rows} rows before, ${r.rows} after`);
      else if (r.checksum !== f.checksum) problems.push(`${t}: checksum differs (rows written after the dump started?)`);
    }
    if (after.triggers !== before.triggers) problems.push(`triggers: ${before.triggers} before, ${after.triggers} after`);
    console.log(JSON.stringify({
      action: 'verify', database, file, restore_ms: restoreMs, tables: Object.keys(before.tables).length, triggers: after.triggers,
      rows: Object.values(before.tables).reduce((n, t) => n + t.rows, 0), result: problems.length ? 'MISMATCH' : 'MATCH', problems,
    }, null, 2));
    if (problems.length) process.exitCode = 1;
  } finally {
    await conn.query(`DROP DATABASE IF EXISTS \`${scratch}\``);
    await conn.end();
  }
}

if (command === 'backup') await backup();
else if (command === 'verify') await verify(given ?? await backup());
else { console.error('Usage: database-backup-restore.mjs backup | verify [file]'); process.exit(2); }
