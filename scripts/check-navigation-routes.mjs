// Checks that every menu item in the modules table opens a real page, and that no two items open the same screen.
//
//   node scripts/check-navigation-routes.mjs [mysql-url]     (default: MYSQL_URL from .env, else the local database)
//
// For each modules.route it follows the web app's rewrites (apps/web/src/lib/routes.ts) to the page file that serves
// it, then checks the page accepts the address: a dynamic [view] segment must be one the page lists, a [kind] must be a
// model kind in the database, ?view= must be a view the page handles, and ?persona= an AI persona in the database.
// Exits 1 on any problem. Read-only: it only runs SELECTs.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = join(root, 'apps', 'web', 'src', 'app');
const env = (() => { try { return readFileSync(join(root, '.env'), 'utf8'); } catch { return ''; } })();
const url = process.argv[2] ?? process.env.MYSQL_URL ?? env.match(/^MYSQL_URL=(.+)$/m)?.[1]?.trim() ?? 'mysql://root@127.0.0.1:3306/financeai';

const db = await createConnection({ uri: url });
const [mods] = await db.query('SELECT code, parent_code AS parent, route, label FROM modules ORDER BY sort_order');
const kinds = new Set((await db.query('SELECT code FROM model_kinds'))[0].map((r) => r.code));
const personas = new Set((await db.query('SELECT code FROM ai_personas'))[0].map((r) => r.code));
await db.end();

const src = readFileSync(join(root, 'apps', 'web', 'src', 'lib', 'routes.ts'), 'utf8');
const aliases = [...src.matchAll(/\{\s*path:\s*'([^']+)',\s*page:\s*'([^']+)'/g)].map((m) => ({ path: m[1], page: m[2] }));
const pages = [];
const walk = (dir, at) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, at + (/^\(.*\)$/.test(f) ? '' : `/${f}`));
    else if (f === 'page.tsx') pages.push({ url: at || '/', file: p });
  }
};
walk(appDir, '');
const match = (pattern, path) => {
  const a = pattern.split('/'); const b = path.split('/');
  if (a.length !== b.length) return null;
  const out = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) out[a[i].slice(1)] = b[i];
    else if (a[i] !== b[i]) return null;
  }
  return out;
};
const toRe = (u) => new RegExp(`^${u.replace(/\[\.\.\.[^\]]+\]/g, '.+').replace(/\[[^\]]+\]/g, '[^/]+')}$`);
const pageFor = (path) => pages.find((p) => p.url === path) ?? pages.find((p) => p.url.includes('[') && toRe(p.url).test(path));
// The values a page handles, read from its source: VIEWS/TABS keys and `=== 'x'` comparisons.
const handled = (file) => {
  const s = readFileSync(file, 'utf8');
  return new Set([...s.matchAll(/^\s*\[?'([a-z][a-z-]*)',/gm), ...s.matchAll(/([a-z][a-z-]*): \['/g), ...s.matchAll(/=== '([a-z-]+)'/g), ...s.matchAll(/\['([a-z-]+)', '/g)].map((m) => m[1]));
};

const problems = [];
const opened = new Map();
for (const m of mods) {
  if (!m.route) { problems.push(`${m.code}: no route`); continue; }
  const [path, query = ''] = m.route.split('?');
  let target = path;
  for (const a of aliases) {
    const params = match(a.path, path);
    if (params) { target = a.page.replace(/:(\w+)/g, (_, k) => params[k]); break; }
  }
  const page = pageFor(target);
  if (!page) { problems.push(`${m.code}: ${m.route} -> ${target}: no page`); continue; }
  if (page.url.includes('[...')) problems.push(`${m.code}: ${m.route} is served by a catch-all page ${page.url}`);
  const segment = page.url.match(/\[(\w+)\]$/)?.[1];
  const value = target.split('/').pop();
  if (segment === 'kind' && !kinds.has(value)) problems.push(`${m.code}: ${m.route}: "${value}" is not a model kind`);
  if (segment === 'view' && !handled(page.file).has(value)) problems.push(`${m.code}: ${m.route}: ${page.url} does not handle "${value}"`);
  const q = new URLSearchParams(query);
  if (q.get('view') && !handled(page.file).has(q.get('view'))) problems.push(`${m.code}: ${m.route}: ${page.url} has no view "${q.get('view')}"`);
  if (q.get('persona') && !personas.has(q.get('persona'))) problems.push(`${m.code}: ${m.route}: no AI persona "${q.get('persona')}"`);
  if (m.parent) {
    const key = `${target}?${query}`;
    opened.set(key, [...(opened.get(key) ?? []), m.code]);
  }
}
for (const [key, codes] of opened) if (codes.length > 1) problems.push(`${codes.join(', ')} all open ${key}`);

// The redirects next.config.ts derives (redirectRules in routes.ts): none may start at a menu address, or that menu
// item would send the person somewhere else and lose its highlight and breadcrumb.
const noRedirect = new Set([...src.matchAll(/\{\s*path:\s*'([^']+)',\s*page:\s*'([^']+)'([^}]*)\}/g)].filter((m) => /noRedirect:\s*true/.test(m[3])).map((m) => `${m[1]}|${m[2]}`));
const addresses = new Set(aliases.map((a) => a.path));
const seenPages = new Set();
const menuPaths = new Set(mods.filter((m) => m.route).map((m) => m.route.split('?')[0]));
for (const a of aliases) {
  if (noRedirect.has(`${a.path}|${a.page}`) || a.page.includes('?') || a.page === a.path || addresses.has(a.page) || seenPages.has(a.page)) continue;
  seenPages.add(a.page);
  if (menuPaths.has(a.page)) problems.push(`menu address ${a.page} would redirect to ${a.path}`);
}

console.log(`${mods.length} menu items checked against ${pages.length} pages; ${problems.length} problem(s).`);
for (const p of problems) console.log(`  ${p}`);
process.exit(problems.length ? 1 : 0);
