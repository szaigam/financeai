/**
 * Large-ledger benchmark on a disposable company (the test harness's own database and engine; nothing else is touched).
 *
 *   npm run perf:ledger -w apps/api -- 10000 100000        line counts to load, cumulatively
 *
 * Loads balanced two-line journals (credit sales, collections, purchases, supplier payments, cash expenses) across the
 * twelve months of 2026, posts them through the database's own posting rules (balanced, open period), then times the
 * reports a finance user opens: trial balance, ledger page, statements, ratios, overview and a full formula run. Each
 * timing is the median of three requests. Prints a table and writes perf-ledger.json beside the API package.
 */
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { startWorld } from '../harness.js';

const sizes = process.argv.slice(2).map(Number).filter((n) => n > 0);
if (!sizes.length) sizes.push(10_000, 100_000);

const world = await startWorld({ name: 'perf', calcPort: 8091 });
const { db, sessions, entityId, period, account } = world;
const pick = (...codes: string[]) => { const c = codes.find((k) => account[k]); if (!c) throw new Error(`none of ${codes.join(', ')} in the template`); return account[c]; };
const acc = {
  cash: pick('1000', '1010', '1002'), ar: pick('1100'), inventory: pick('1200'), ap: pick('2000'),
  revenue: pick('4000', '4100'), cogs: pick('5000', '5100'), opex: pick('6000', '6100', '6200'),
};
// Prepared by one person and approved by another, as the database's maker-checker constraint requires.
const [user] = await db.query("SELECT id, tenant_id FROM users WHERE email = 'checker@test.example'");
const [maker] = await db.query("SELECT id FROM users WHERE email = 'maker@test.example'");
const months = Object.keys(period).filter((k) => k.startsWith('2026-')).sort();
const patterns = [[acc.ar, acc.revenue], [acc.cash, acc.ar], [acc.cogs, acc.ap], [acc.ap, acc.cash], [acc.opex, acc.cash]];

let loaded = 0;
let number = 0;
async function load(lines: number) {
  const journals = Math.ceil(lines / 2);
  const now = new Date().toISOString().slice(0, 23).replace('T', ' ');
  for (let start = 0; start < journals; start += 1000) {
    const batch = Math.min(1000, journals - start);
    const j: unknown[] = []; const l: unknown[] = [];
    for (let i = 0; i < batch; i++) {
      const id = randomUUID();
      const m = months[(start + i) % months.length];
      const day = String(1 + ((start + i) % 28)).padStart(2, '0');
      const amount = (100 + ((start + i) * 37) % 9900).toFixed(2);
      const [dr, cr] = patterns[(start + i) % patterns.length];
      number += 1;
      j.push(id, user.tenant_id, entityId, period[m], `PF-${number}`, `${m}-${day}`, `Benchmark ${number}`, 'MANUAL', 'APPROVED', maker.id, user.id, now, now);
      l.push(randomUUID(), user.tenant_id, id, 1, dr, 'USD', amount, '0', '1', amount, '0');
      l.push(randomUUID(), user.tenant_id, id, 2, cr, 'USD', '0', amount, '1', '0', amount);
    }
    await db.run(`INSERT INTO journals (id, tenant_id, entity_id, period_id, number, journal_date, narration, source, status, created_by, approved_by, created_at, updated_at)
      VALUES ${Array(batch).fill('(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(',')}`, j);
    await db.run(`INSERT INTO journal_lines (id, tenant_id, journal_id, line_no, account_id, txn_currency, txn_debit, txn_credit, exchange_rate, base_debit, base_credit)
      VALUES ${Array(batch * 2).fill('(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(',')}`, l);
  }
  // Posting goes through the trigger that refuses unbalanced journals and closed periods.
  await db.run("UPDATE journals SET status = 'POSTED', posted_by = ?, posted_at = NOW(3) WHERE entity_id = ? AND status = 'APPROVED' AND number LIKE 'PF-%'", [user.id, entityId]);
  loaded += journals * 2;
}

const s = sessions.checker;
const dec = period['2026-12'];
const q = `entityId=${entityId}&periodId=${dec}`;
// A saved custom report (the report builder), run like any other.
const tbDefinition = (await sessions.admin.post('/report-builder/definitions', { name: 'Benchmark TB', sourceCode: 'TRIAL_BALANCE', columns: ['code', 'name', 'closing_debit', 'closing_credit'] })).body.id;
// Count the API's own database queries per request (the API runs in this process).
const { DB } = await import('../../src/db/db.js');
const appDb: any = world.app.get(DB);
let queries = 0;
for (const m of ['query', 'run']) { const orig = appDb[m].bind(appDb); appDb[m] = (...a: unknown[]) => { queries += 1; return orig(...a); }; }
const probes: [string, () => Promise<any>][] = [
  ['Trial balance', () => s.get(`/reports/trial-balance?${q}`)],
  ['Custom report (report builder, trial balance)', () => sessions.admin.get(`/report-builder/definitions/${tbDefinition}/run?${q}`)],
  ['13-week cash forecast', () => s.get(`/treasury/forecast?entityId=${entityId}&asOf=2026-12-31`)],
  ['General ledger (receivables, year, first page)', () => s.get(`/ledger?entityId=${entityId}&accountId=${acc.ar}&from=2026-01-01&to=2026-12-31&limit=100&offset=0`)],
  ['Income statement (YTD)', () => s.get(`/reports/income-statement?${q}&view=ytd`)],
  ['Balance sheet', () => s.get(`/reports/balance-sheet?${q}`)],
  ['Cash flow (YTD)', () => s.get(`/reports/cash-flow?${q}&view=ytd`)],
  ['Ratios (YTD)', () => s.get(`/analysis/ratios?${q}&view=ytd&compare=year`)],
  ['Overview (YTD)', () => s.get(`/reports/overview?${q}&range=YTD`)],
  ['Formula run (98 formulas)', () => s.post('/formulas/execute', { entityId, periodId: dec })],
];

const results: Record<string, unknown>[] = [];
const mb = (n: number) => Math.round(n / 1048576);
for (const target of sizes) {
  const before = loaded;
  const t0 = Date.now();
  await load(target - loaded);
  const loadMs = Date.now() - t0;
  console.log(`\n${loaded.toLocaleString()} lines loaded and posted in ${(loadMs / 1000).toFixed(1)}s (${Math.round((loaded - before) / (loadMs / 1000))} lines/s)`);
  results.push({ lines: loaded, report: 'Load and post', ms: loadMs });
  console.log('       ms  status  queries  API CPU ms  heap MB  report');
  for (const [name, call] of probes) {
    const times: number[] = []; let status = 0; let q0 = 0; let cpu = 0;
    for (let i = 0; i < 3; i++) {
      const qBefore = queries; const c = process.cpuUsage(); const a = Date.now();
      const r = await call(); status = r.status; times.push(Date.now() - a);
      const used = process.cpuUsage(c); cpu = Math.round((used.user + used.system) / 1000); q0 = queries - qBefore;
    }
    times.sort((x, y) => x - y);
    const heap = mb(process.memoryUsage().heapUsed);
    results.push({ lines: loaded, report: name, median_ms: times[1], status, queries: q0, api_cpu_ms: cpu, heap_mb: heap });
    console.log(`  ${String(times[1]).padStart(7)}  ${status}     ${String(q0).padStart(5)}  ${String(cpu).padStart(10)}  ${String(heap).padStart(7)}  ${name}`);
  }
  // Throughput: ten trial balances at once.
  const t1 = Date.now();
  const all = await Promise.all(Array.from({ length: 10 }, () => s.get(`/reports/trial-balance?${q}`)));
  const secs = (Date.now() - t1) / 1000;
  const ok = all.every((r) => r.status === 200);
  results.push({ lines: loaded, report: 'Throughput: 10 concurrent trial balances', seconds: secs, per_second: +(10 / secs).toFixed(2), all_ok: ok });
  console.log(`  10 concurrent trial balances: ${secs.toFixed(1)}s, ${(10 / secs).toFixed(2)}/s, all 200: ${ok}; rss ${mb(process.memoryUsage().rss)} MB`);
}
writeFileSync('perf-ledger.json', JSON.stringify(results, null, 1));
await world.close();
process.exit(0);
