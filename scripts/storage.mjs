// Storage audit and safe cleanup for the FinAI repository.
//
//   node scripts/storage.mjs audit            sizes of every major folder, the largest folders and files (default)
//   node scripts/storage.mjs report           the same, written to storage-report.md
//   node scripts/storage.mjs dry-run          what `clean` would remove and how much space it would recover
//   node scripts/storage.mjs clean --yes      removes only regenerable build output and caches, then logs it
//   node scripts/storage.mjs verify           checks that everything the app needs to run is still in place
//
// Options: --exclude=<path,path>  never touch these (relative to the repository), in addition to storage.config.json.
//
// Only CANDIDATES below are ever removed, and only when they lie outside PROTECTED. Everything a candidate holds is
// rebuilt by `npm start` or `npm run dev` (build output) or by the tool that made it (caches). Dependencies
// (node_modules, Python virtual environments), source, migrations, .env files, data, backups and Git are protected.
import { existsSync, readdirSync, lstatSync, rmSync, appendFileSync, writeFileSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const LOG = join(ROOT, 'storage-cleanup.log');
const args = process.argv.slice(2);
const command = args.find((a) => !a.startsWith('--')) ?? 'audit';
const flag = (name) => args.find((a) => a.startsWith(`--${name}`));

/** Paths (relative, forward slashes) that are never removed, whatever matches. */
const PROTECTED = [
  'node_modules', 'apps/web/node_modules', 'apps/api/node_modules', 'services/calc/.venv', 'services/ai/.venv', '.git',
  'apps/api/migrations', 'apps/api/src', 'apps/web/src', 'apps/web/public', 'services/calc/app', 'services/ai/app', 'scripts', 'docs',
  'data', 'backups', 'uploads', '.env', 'apps/api/.env', 'apps/web/.env',
];

/**
 * Regenerable output. `rebuilt` says what recreates it. A pattern is a path relative to the repository; '*' matches one
 * folder name, '**' any depth.
 */
const CANDIDATES = [
  { pattern: 'apps/web/.next', why: 'Next.js build and dev cache', rebuilt: 'npm start (next build) or npm run dev' },
  { pattern: 'apps/web/.next-*', why: 'Extra Next.js build folders from side-by-side servers', rebuilt: 'not needed; made by test runs' },
  { pattern: 'apps/api/dist', why: 'Compiled API', rebuilt: 'npm run dev / npm start (tsc)' },
  { pattern: 'apps/api/dist-*', why: 'Extra compiled API copies from test runs', rebuilt: 'npm test (tsc --outDir dist-test)' },
  { pattern: 'apps/web/tsconfig.tsbuildinfo', why: 'TypeScript incremental cache', rebuilt: 'next build / tsc' },
  { pattern: 'apps/api/tsconfig.tsbuildinfo', why: 'TypeScript incremental cache', rebuilt: 'tsc' },
  { pattern: '**/__pycache__', why: 'Python bytecode cache', rebuilt: 'Python, on import' },
  { pattern: '**/.pytest_cache', why: 'pytest cache', rebuilt: 'pytest' },
  { pattern: '**/coverage', why: 'Test coverage output', rebuilt: 'a coverage run' },
  { pattern: '**/.turbo', why: 'Turborepo cache', rebuilt: 'turbo' },
  { pattern: 'node_modules/.cache', why: 'Tool caches inside node_modules (not packages)', rebuilt: 'the tool that uses it' },
  { pattern: '**/test-results', why: 'Browser test output', rebuilt: 'a browser test run' },
  { pattern: '**/playwright-report', why: 'Browser test report', rebuilt: 'a browser test run' },
  { pattern: '*.log', why: 'Log files at the repository root (not storage-cleanup.log)', rebuilt: 'not needed' },
];

const config = existsSync(join(ROOT, 'storage.config.json')) ? JSON.parse(readFileSync(join(ROOT, 'storage.config.json'), 'utf8')) : {};
const EXCLUDE = [...(config.exclude ?? []), ...((flag('exclude')?.split('=')[1] ?? '').split(',').filter(Boolean))];

const rel = (p) => relative(ROOT, p).split(sep).join('/');
const isUnder = (path, base) => path === base || path.startsWith(`${base}/`);
const isProtected = (path) => [...PROTECTED, ...EXCLUDE].some((p) => isUnder(path, p) || isUnder(p, path) && !p.startsWith('node_modules/'))
  && !(path === 'node_modules/.cache');
const human = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024).toFixed(0)} KB`);

/** Size, file and folder counts of a path, without following links (node_modules uses them for workspaces). */
function measure(path, files = []) {
  let size = 0; let count = 0; let folders = 0;
  const stack = [path];
  while (stack.length) {
    const p = stack.pop();
    let st;
    try { st = lstatSync(p); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      folders++;
      let entries = [];
      try { entries = readdirSync(p); } catch { /* unreadable */ }
      for (const e of entries) stack.push(join(p, e));
    } else {
      size += st.size; count++;
      if (files) files.push([st.size, p]);
    }
  }
  return { size, count, folders };
}

const PURPOSE = {
  node_modules: 'JavaScript dependencies (all workspaces, hoisted)', '.git': 'Version history', apps: 'Web app and API', services: 'Python calculation engine and AI service',
  'apps/web/.next': 'Next.js build/dev cache', 'apps/api/dist': 'Compiled API', 'services/calc/.venv': 'Python packages for the engine', 'services/ai/.venv': 'Python packages for the AI service',
  'apps/web/node_modules': 'Web-only dependencies', 'apps/api/node_modules': 'API-only dependencies', 'apps/api/migrations': 'Database schema history', docs: 'Documentation', scripts: 'Tooling',
};

function audit() {
  const files = [];
  const total = measure(ROOT, files);
  const rows = [];
  const add = (path) => { const m = measure(join(ROOT, path), null); if (m.size) rows.push({ path, ...m }); };
  for (const top of readdirSync(ROOT)) {
    add(top);
    const full = join(ROOT, top);
    if (lstatSync(full).isDirectory() && ['apps', 'services'].includes(top)) {
      for (const sub of readdirSync(full)) {
        add(`${top}/${sub}`);
        const subFull = join(full, sub);
        if (lstatSync(subFull).isDirectory()) for (const leaf of readdirSync(subFull)) add(`${top}/${sub}/${leaf}`);
      }
    }
  }
  const nm = join(ROOT, 'node_modules');
  const packages = existsSync(nm) ? readdirSync(nm).flatMap((d) => (d.startsWith('@') ? readdirSync(join(nm, d)).map((s) => `${d}/${s}`) : [d]))
    .map((name) => ({ name, size: measure(join(nm, name), null).size })).sort((a, b) => b.size - a.size).slice(0, 15) : [];
  files.sort((a, b) => b[0] - a[0]);
  return { total, rows: rows.sort((a, b) => b.size - a.size), largestFiles: files.slice(0, 25).map(([s, p]) => ({ size: s, path: rel(p) })), packages };
}

/** Every existing path matching a candidate pattern, outside protected and excluded paths, largest first. */
function candidates() {
  const found = [];
  const walk = (dir, parts, entry) => {
    if (!parts.length) { found.push({ ...entry, path: rel(dir) }); return; }
    const [head, ...rest] = parts;
    if (head === '**') {
      walk(dir, rest, entry);
      let entries = [];
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (!e.isDirectory() || e.isSymbolicLink() || ['node_modules', '.git', '.venv'].includes(e.name)) continue;
        walk(join(dir, e.name), parts, entry);
      }
      return;
    }
    const re = new RegExp(`^${head.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    let entries = [];
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries.filter((n) => re.test(n))) walk(join(dir, name), rest, entry);
  };
  for (const c of CANDIDATES) walk(ROOT, c.pattern.split('/'), c);
  const unique = new Map();
  for (const f of found) {
    if (f.path === 'storage-cleanup.log' || isProtected(f.path) && f.path !== 'node_modules/.cache') continue;
    if ([...unique.keys()].some((k) => isUnder(f.path, k))) continue;
    unique.set(f.path, { ...f, size: measure(join(ROOT, f.path), null).size });
  }
  return [...unique.values()].filter((c) => c.size > 0).sort((a, b) => b.size - a.size);
}

function printAudit(a) {
  const lines = [];
  lines.push(`# FinAI storage audit, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, '');
  lines.push(`Repository: ${human(a.total.size)}, ${a.total.count.toLocaleString('en-US')} files, ${a.total.folders.toLocaleString('en-US')} folders.`, '');
  lines.push('| Directory | Size | Files | Purpose | Required? |', '|---|---:|---:|---|---|');
  for (const r of a.rows.filter((x) => x.size > 1024 ** 2 * 5).slice(0, 40)) {
    const cand = CANDIDATES.some((c) => new RegExp(`^${c.pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(.*/)?').replace(/\*/g, '[^/]*')}$`).test(r.path));
    lines.push(`| ${r.path} | ${human(r.size)} | ${r.count.toLocaleString('en-US')} | ${PURPOSE[r.path] ?? ''} | ${cand ? 'No: regenerable' : isProtected(r.path) ? 'Yes: protected' : 'Yes'} |`);
  }
  lines.push('', '## Largest files', '', '| Size | File |', '|---:|---|');
  for (const f of a.largestFiles) lines.push(`| ${human(f.size)} | ${f.path} |`);
  if (a.packages.length) {
    lines.push('', '## Largest packages in node_modules (required; versions unchanged)', '', '| Size | Package |', '|---:|---|');
    for (const p of a.packages) lines.push(`| ${human(p.size)} | ${p.name} |`);
  }
  const c = candidates();
  lines.push('', '## Safe cleanup candidates (regenerable)', '', '| Size | Path | What it is | Rebuilt by |', '|---:|---|---|---|');
  for (const x of c) lines.push(`| ${human(x.size)} | ${x.path} | ${x.why} | ${x.rebuilt} |`);
  lines.push('', `Recoverable: ${human(c.reduce((n, x) => n + x.size, 0))} of ${human(a.total.size)}.`);
  return lines.join('\n');
}

function verify() {
  const checks = [
    ['node_modules present', existsSync(join(ROOT, 'node_modules'))],
    ['next installed', existsSync(join(ROOT, 'node_modules/next/package.json'))],
    ['@nestjs/core installed', existsSync(join(ROOT, 'node_modules/@nestjs/core/package.json'))],
    ['mysql2 installed', existsSync(join(ROOT, 'node_modules/mysql2/package.json'))],
    // The AI service runs on the calculation engine's environment (scripts/ai.mjs), so there is one to check.
    ['Python environment (calc engine and AI service)', existsSync(join(ROOT, 'services/calc/.venv/Scripts/python.exe')) || existsSync(join(ROOT, 'services/calc/.venv/bin/python'))],
    ['API source', existsSync(join(ROOT, 'apps/api/src/main.ts'))],
    ['web source', existsSync(join(ROOT, 'apps/web/src/app'))],
    ['migrations', existsSync(join(ROOT, 'apps/api/migrations'))],
    ['.env', existsSync(join(ROOT, '.env'))],
    ['package-lock.json', existsSync(join(ROOT, 'package-lock.json'))],
  ];
  for (const [label, ok] of checks) console.log(`${ok ? 'ok  ' : 'MISSING'} ${label}`);
  const missing = checks.filter(([, ok]) => !ok);
  console.log(missing.length ? `\n${missing.length} required item(s) missing.` : '\nEverything the app needs is in place. Build output is recreated by `npm start` or `npm run dev`.');
  if (missing.length) process.exitCode = 1;
}

if (command === 'audit') console.log(printAudit(audit()));
else if (command === 'report') { writeFileSync(join(ROOT, 'storage-report.md'), printAudit(audit()) + '\n'); console.log('Written to storage-report.md'); }
else if (command === 'dry-run' || command === 'clean') {
  const list = candidates();
  for (const c of list) console.log(`${human(c.size).padStart(10)}  ${c.path}  (${c.why}; rebuilt by ${c.rebuilt})`);
  const total = list.reduce((n, c) => n + c.size, 0);
  console.log(`\n${list.length} item(s), ${human(total)}.`);
  if (command === 'dry-run') console.log('Nothing was removed. Run `node scripts/storage.mjs clean --yes` to remove these.');
  else if (!flag('yes')) console.log('Not removed: add --yes to confirm.');
  else {
    let freed = 0;
    for (const c of list) {
      try { rmSync(join(ROOT, c.path), { recursive: true, force: true, maxRetries: 3 }); freed += c.size; appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), removed: c.path, bytes: c.size })}\n`); }
      catch (e) { console.error(`could not remove ${c.path}: ${e.message}`); }
    }
    console.log(`Removed ${human(freed)}. Logged to storage-cleanup.log. Run \`node scripts/storage.mjs verify\`.`);
  }
} else if (command === 'verify') verify();
else { console.error(`Unknown command ${command}. Use audit, report, dry-run, clean --yes or verify.`); process.exitCode = 1; }
