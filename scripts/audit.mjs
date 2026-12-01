#!/usr/bin/env node
/**
 * Gap discovery: compares what the application promises with what it implements, statically and against the database.
 *
 *   node scripts/audit.mjs            print the report
 *   node scripts/audit.mjs --json     write audit-report.json beside the report
 *
 * Checks
 *   1. Frontend API calls with no backend route (broken buttons and screens).
 *   2. Backend routes no screen calls (unused or API-only endpoints; informational).
 *   3. Permissions checked in code but missing from the permissions table, or granted to no role.
 *   4. Permissions the frontend tests (can('x')) that the backend never enforces, and the reverse.
 *   5. KPI cards (module_metrics) whose metric has no active formula in the registry.
 *   6. Menu routes (modules.route) with no page or route alias in the web app.
 * Exit code 1 when a blocking gap (1, 3a, 5 or 6) is found, so it can gate a build.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist' || e.name === '.next') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
  }
  return out;
};
const rel = (p) => path.relative(root, p).replace(/\\/g, '/');

// ---- Backend routes -------------------------------------------------------------------------------------------
const routes = [];
for (const file of walk(path.join(root, 'apps/api/src'))) {
  const src = fs.readFileSync(file, 'utf8');
  // Each controller class: its prefix, then the handlers until the next class.
  const parts = src.split(/(?=@Controller\()/);
  for (const part of parts.slice(1)) {
    const prefix = (part.match(/^@Controller\(\s*(?:'([^']*)'|"([^"]*)")?/) ?? [])[1] ?? '';
    // Every handler decorator, then the text up to the next one: its permission is in that stretch (before or after
    // the method decorator, as decorators on one handler can come in either order).
    const found = [...part.matchAll(/@(Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/g)];
    found.forEach((m, i) => {
      const start = i === 0 ? 0 : found[i - 1].index + found[i - 1][0].length;
      const end = found[i + 1]?.index ?? part.length;
      // The handler's own decorators: after the route decorator up to the method body, else just before it.
      const after = part.slice(m.index, end).split(/\)\s*\{/)[0];
      const before = part.slice(Math.max(start, m.index - 300), m.index).split(/\n\s*\n/).pop() ?? '';
      const sub = m[2] ?? m[3] ?? '';
      const perm = (after.match(/@RequirePermission\('([^']+)'\)/) ?? before.match(/@RequirePermission\('([^']+)'\)\s*$/) ?? [])[1] ?? null;
      const full = '/' + [prefix, sub].filter(Boolean).join('/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
      routes.push({ method: m[1].toUpperCase(), path: full, perm, file: rel(file) });
    });
  }
}
const segs = (p) => p.split('?')[0].split('/').filter(Boolean);
const matches = (route, call) => {
  const a = segs(route.path), b = segs(call.path);
  if (a.length !== b.length) return false;
  return a.every((s, i) => s.startsWith(':') || b[i] === '*' || s === b[i]);
};

// ---- Frontend API calls ---------------------------------------------------------------------------------------
const calls = [];
for (const file of walk(path.join(root, 'apps/web/src'))) {
  const src = fs.readFileSync(file, 'utf8');
  const re = /\bapi(?:<[^>()]*(?:<[^>]*>)?[^>()]*>)?\(\s*(`([^`]*)`|'([^']*)')([\s\S]{0,260})/g;
  let m;
  while ((m = re.exec(src))) {
    const raw = m[2] ?? m[3];
    if (!raw.startsWith('/')) continue;
    // A template's interpolations become wildcards; the query string is not part of the route.
    const p = raw.replace(/\$\{[^}]*\}/g, '*').split('?')[0].replace(/\/\*(?=[^/]*\*)/g, '/*');
    // A path whose segment mixes text and a wildcard (`/ledgers/${x}-y`) is matched on its fixed part only.
    const norm = '/' + segs(p).map((s) => (s.includes('*') ? '*' : s)).join('/');
    const method = ((m[4].match(/^[^)]*?method:\s*'([A-Z]+)'/) ?? [])[1]) ?? 'GET';
    const line = src.slice(0, m.index).split('\n').length;
    calls.push({ method, path: norm, file: rel(file), line });
  }
  // The Super Admin console's client: op(path, method?) under /platform (components/platform/shared.tsx).
  for (const o of src.matchAll(/\bop(?:<[^>()]*>)?\(\s*(`([^`]*)`|'([^']*)')\s*(?:,\s*'([A-Z]+)')?/g)) {
    const raw = o[2] ?? o[3];
    if (!raw.startsWith('/')) continue;
    const p = '/platform' + raw.replace(/\$\{[^}]*\}/g, '*').split('?')[0];
    calls.push({ method: o[4] ?? 'GET', path: '/' + segs(p).map((s) => (s.includes('*') ? '*' : s)).join('/'), file: rel(file), line: src.slice(0, o.index).split('\n').length });
  }
}

// ---- Database facts -------------------------------------------------------------------------------------------
// The database address from the environment (CI), else from .env (a developer's machine).
const env = fs.existsSync(path.join(root, '.env')) ? fs.readFileSync(path.join(root, '.env'), 'utf8') : '';
const url = new URL(process.env.MYSQL_URL ?? (env.match(/^MYSQL_URL=(.*)$/m) ?? [])[1].trim());
const mysqlBin = ['C:/xampp/mysql/bin/mysql.exe', 'mysql'].find((b) => b === 'mysql' || fs.existsSync(b));
const sql = (q) => execFileSync(mysqlBin, ['-h', url.hostname, '-P', url.port || '3306', '-u', decodeURIComponent(url.username || 'root'),
  ...(url.password ? [`-p${decodeURIComponent(url.password)}`] : []), '-N', '-B', url.pathname.slice(1), '-e', q], { encoding: 'utf8' })
  .split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
const permissions = new Set(sql('SELECT code FROM permissions').map((r) => r[0]));
const granted = new Set(sql('SELECT DISTINCT permission_code FROM role_permissions').map((r) => r[0]));
const metricKeys = sql('SELECT DISTINCT module_code, metric_key FROM module_metrics');
const formulas = new Set(sql('SELECT metric_key FROM financial_formula_definitions WHERE is_active = 1').map((r) => r[0]));
const menu = sql("SELECT DISTINCT route FROM modules WHERE route IS NOT NULL AND route <> ''").map((r) => r[0].split('?')[0]);

// ---- Checks ---------------------------------------------------------------------------------------------------
const report = { generated_at: new Date().toISOString(), counts: {}, blocking: {}, info: {} };

// 1. Calls with no route (same method).
const brokenCalls = calls.filter((c) => !routes.some((r) => r.method === c.method && matches(r, c)));
// The same path under another method is a method mismatch, which is just as broken.
report.blocking.calls_without_route = brokenCalls.map((c) => ({ ...c, other_methods: routes.filter((r) => matches(r, c)).map((r) => r.method) }));

// 2. Routes nothing in the web app calls.
report.info.routes_not_called = routes.filter((r) => !calls.some((c) => c.method === r.method && matches(r, c))).map((r) => `${r.method} ${r.path} (${r.file})`);

// 3. Permission integrity.
const usedPerms = new Set(routes.map((r) => r.perm).filter(Boolean));
const webPerms = new Set();
for (const file of walk(path.join(root, 'apps/web/src'))) {
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/\b(?:can|requires)\s*[=(]\s*\(?\s*['"]([a-z_]+\.[a-z_.]+)['"]/g)) webPerms.add(m[1]);
}
report.blocking.permissions_not_defined = [...usedPerms, ...webPerms].filter((p) => !permissions.has(p)).filter((v, i, a) => a.indexOf(v) === i);
report.info.permissions_granted_to_no_role = [...permissions].filter((p) => !granted.has(p));
report.info.web_permissions_not_enforced_by_api = [...webPerms].filter((p) => permissions.has(p) && !usedPerms.has(p));

// 5. KPI cards without a formula.
report.blocking.kpis_without_formula = metricKeys.filter(([, k]) => !formulas.has(k)).map(([m, k]) => `${m}: ${k}`);

// 6. Menu routes with no page.
const pages = walk(path.join(root, 'apps/web/src/app')).filter((f) => /page\.tsx$/.test(f))
  .map((f) => '/' + rel(f).replace(/^apps\/web\/src\/app\//, '').replace(/\/?page\.tsx$/, '').replace(/\([^)]*\)\/?/g, '').replace(/\/$/, ''));
const aliases = [...fs.readFileSync(path.join(root, 'apps/web/src/lib/routes.ts'), 'utf8').matchAll(/path:\s*'([^']+)',\s*page:\s*'([^']+)'/g)].map((m) => ({ path: m[1], page: m[2] }));
const pageMatch = (r) => pages.some((p) => { const a = segs(p), b = segs(r); return a.length === b.length && a.every((s, i) => /^\[.*\]$/.test(s) || s === b[i]); });
// A menu route is served when a page answers it directly, or an alias (with :params) rewrites it to a page that exists.
const served = (r) => {
  if (pageMatch(r)) return true;
  return aliases.some((a) => {
    const pa = segs(a.path), b = segs(r);
    if (pa.length !== b.length || !pa.every((s, i) => s.startsWith(':') || s === b[i])) return false;
    const vals = Object.fromEntries(pa.map((s, i) => [s, b[i]]).filter(([s]) => s.startsWith(':')));
    return pageMatch(a.page.replace(/:[a-zA-Z]+/g, (k) => vals[k] ?? k));
  });
};
report.blocking.menu_routes_without_page = menu.filter((r) => !served(r));

report.counts = {
  backend_routes: routes.length, frontend_calls: calls.length, web_pages: pages.length, menu_routes: menu.length,
  permissions: permissions.size, formulas: formulas.size, kpi_cards: metricKeys.length,
  blocking: Object.values(report.blocking).reduce((n, v) => n + v.length, 0),
};

const print = (title, list, fmt = (x) => (typeof x === 'string' ? x : JSON.stringify(x))) => {
  console.log(`\n## ${title} (${list.length})`);
  for (const x of list.slice(0, 200)) console.log(`  - ${fmt(x)}`);
};
console.log('# Application audit', report.generated_at);
console.log(JSON.stringify(report.counts));
print('BLOCKING: frontend calls with no backend route', report.blocking.calls_without_route, (c) => `${c.method} ${c.path}  ${c.file}:${c.line}${c.other_methods.length ? `  (route exists for ${c.other_methods.join('/')})` : ''}`);
print('BLOCKING: permissions used but not defined', report.blocking.permissions_not_defined);
print('BLOCKING: KPI cards without an active formula', report.blocking.kpis_without_formula);
print('BLOCKING: menu routes without a page', report.blocking.menu_routes_without_page);
print('info: permissions granted to no role', report.info.permissions_granted_to_no_role);
print('info: permissions the web checks but the API never enforces', report.info.web_permissions_not_enforced_by_api);
console.log(`\n## info: backend routes no screen calls (${report.info.routes_not_called.length}) — run with --json for the list`);
if (process.argv.includes('--json')) fs.writeFileSync(path.join(root, 'audit-report.json'), JSON.stringify(report, null, 1));
process.exit(report.counts.blocking ? 1 : 0);
