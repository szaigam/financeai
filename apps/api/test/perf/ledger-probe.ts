// Report timings against a benchmark database that ledger-scale.ts has already loaded (financeai_v2_t_perf by default),
// without loading it again. Requests use node:http with no client-side timeout, so a slow report is timed rather than
// cut off, and one failing report is recorded without stopping the others.
// Run: node --env-file-if-exists=../../.env dist-test/test/perf/ledger-probe.js [database-suffix]
import { type ChildProcess, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASSWORD } from '../harness.js';

const suffix = process.argv[2] ?? 'perf';
const url = new URL(process.env.MYSQL_URL ?? 'mysql://root@127.0.0.1:3306/financeai');
url.pathname = `/${url.pathname.slice(1).replace(/_t_.*$/, '')}_t_${suffix}`;
process.env.MYSQL_URL = url.toString();
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.DATA_ENCRYPTION_KEY = '0f'.repeat(32);
delete process.env.DATA_ENCRYPTION_KEYS_PREVIOUS;
process.env.CALC_SHARED_SECRET = 'test-calc-secret';
process.env.SCHEDULER_DISABLED = '1';
process.env.CALC_URL = 'http://127.0.0.1:8092';

const calcDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', 'services', 'calc');
const python = join(calcDir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const calc: ChildProcess = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--port', '8092', '--log-level', 'warning'], { cwd: calcDir, env: { ...process.env }, stdio: 'inherit' });
for (let i = 0; i < 200; i++) {
  try { if ((await fetch(`${process.env.CALC_URL}/health`)).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 100));
}

const { createApp } = await import('../../src/main.js');
const { DB } = await import('../../src/db/db.js');
const { migrate } = await import('../../src/db/migrate.js');
const app = await createApp();
const db: any = app.get(DB);
await migrate(db);
await db.run(`UPDATE platform_settings SET value = '0' WHERE setting_key = 'auth_requests_per_minute'`);
await app.listen(0, '127.0.0.1');
const port = Number(new URL((await app.getUrl()).replace('[::1]', '127.0.0.1')).port);

let queries = 0;
for (const m of ['query', 'run']) { const orig = db[m].bind(db); db[m] = (...a: unknown[]) => { queries += 1; return orig(...a); }; }

function request(method: string, path: string, cookie: string, body?: unknown): Promise<{ status: number; body: any; cookie?: string }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: `/api${path}`, method, headers: { 'content-type': 'application/json', cookie, ...(data ? { 'content-length': Buffer.byteLength(data) } : {}) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : null, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const login = async (email: string) => (await request('POST', '/auth/login', '', { email, password: PASSWORD })).cookie ?? '';
const checker = await login('checker@test.example');
const admin = await login('admin@test.example');

const [entity] = await db.query("SELECT id FROM legal_entities WHERE name = 'Test Inc'");
const [dec] = await db.query("SELECT id FROM accounting_periods WHERE entity_id = ? AND start_date = '2026-12-01'", [entity.id]);
const [ar] = await db.query("SELECT a.id FROM accounts a JOIN legal_entities e ON e.tenant_id = a.tenant_id WHERE e.id = ? AND a.code = '1100'", [entity.id]);
const [lines] = await db.query('SELECT COUNT(*) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE j.entity_id = ? AND j.status = ?', [entity.id, 'POSTED']);
const q = `entityId=${entity.id}&periodId=${dec.id}`;
const [tb] = await db.query("SELECT id FROM report_definitions WHERE name = 'Benchmark TB'");
console.log(`${Number(lines.n).toLocaleString()} posted lines in ${url.pathname.slice(1)}`);

const probes: [string, string, () => Promise<any>][] = [
  ['Trial balance', checker, () => request('GET', `/reports/trial-balance?${q}`, checker)],
  ['Custom report (report builder, trial balance)', admin, () => request('GET', `/report-builder/definitions/${tb.id}/run?${q}`, admin)],
  ['13-week cash forecast', checker, () => request('GET', `/treasury/forecast?entityId=${entity.id}&asOf=2026-12-31`, checker)],
  ['General ledger (receivables, year, first page)', checker, () => request('GET', `/ledger?entityId=${entity.id}&accountId=${ar.id}&from=2026-01-01&to=2026-12-31&limit=100&offset=0`, checker)],
  ['Income statement (YTD)', checker, () => request('GET', `/reports/income-statement?${q}&view=ytd`, checker)],
  ['Balance sheet', checker, () => request('GET', `/reports/balance-sheet?${q}`, checker)],
  ['Cash flow (YTD)', checker, () => request('GET', `/reports/cash-flow?${q}&view=ytd`, checker)],
  ['Ratios (YTD)', checker, () => request('GET', `/analysis/ratios?${q}&view=ytd&compare=year`, checker)],
  ['Overview (YTD)', checker, () => request('GET', `/reports/overview?${q}&range=YTD`, checker)],
  ['Formula run (98 formulas)', checker, () => request('POST', '/formulas/execute', checker, { entityId: entity.id, periodId: dec.id })],
];

const mb = (n: number) => Math.round(n / 1048576);
const results: Record<string, unknown>[] = [];
console.log('       ms  status  queries  API CPU ms  heap MB  report');
const only = process.argv[3]?.toLowerCase();
for (const [name, , call] of probes.filter(([n]) => !only || n.toLowerCase().includes(only))) {
  const q0 = queries; const c = process.cpuUsage(); const a = Date.now();
  let status: number | string = 0;
  try { status = (await call()).status; } catch (e: any) { status = `ERROR ${e?.cause?.code ?? e?.code ?? ''} ${e?.message ?? e}`; }
  const ms = Date.now() - a; const used = process.cpuUsage(c);
  const row = { lines: Number(lines.n), report: name, ms, status, queries: queries - q0, api_cpu_ms: Math.round((used.user + used.system) / 1000), heap_mb: mb(process.memoryUsage().heapUsed) };
  results.push(row);
  console.log(`  ${String(ms).padStart(7)}  ${String(status).padEnd(6)} ${String(row.queries).padStart(5)}  ${String(row.api_cpu_ms).padStart(10)}  ${String(row.heap_mb).padStart(7)}  ${name}`);
}
if (only) { writeFileSync('perf-probe.json', JSON.stringify(results, null, 1)); await app.close(); calc.kill(); process.exit(0); }
const t1 = Date.now();
const all = await Promise.all(Array.from({ length: 10 }, () => request('GET', `/reports/trial-balance?${q}`, checker).catch(() => ({ status: 0 }))));
const secs = (Date.now() - t1) / 1000;
results.push({ lines: Number(lines.n), report: 'Throughput: 10 concurrent trial balances', seconds: secs, per_second: +(10 / secs).toFixed(2), all_ok: all.every((r) => r.status === 200) });
console.log(`  10 concurrent trial balances: ${secs.toFixed(1)}s, ${(10 / secs).toFixed(2)}/s, all 200: ${all.every((r) => r.status === 200)}; rss ${mb(process.memoryUsage().rss)} MB`);
writeFileSync('perf-probe.json', JSON.stringify(results, null, 1));
await app.close();
calc.kill();
process.exit(0);
