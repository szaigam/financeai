// Builds a production deployment package in a separate folder, without changing the development workspace.
//
//   node scripts/package.mjs [target]     default target: ../FinanceAi-deploy
//
// The package holds what production runs: the compiled API, the built web app (without the build cache), the Python
// services' source and requirements, the migrations, the root manifests and lockfile, and the run scripts. Its
// dependencies are installed there from the same lockfile, production only (`npm ci --omit=dev`), so versions are
// exactly those the workspace uses. No .env is copied: production keeps its own secrets.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, lstatSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const TARGET = resolve(process.argv[2] ?? join(ROOT, '..', 'FinanceAi-deploy'));
const shell = process.platform === 'win32';
const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell });
  if (r.status !== 0) { console.error(`${cmd} ${args.join(' ')} failed`); process.exit(r.status ?? 1); }
};
const size = (p) => {
  let n = 0; const stack = [p];
  while (stack.length) {
    const q = stack.pop(); let st; try { st = lstatSync(q); } catch { continue; }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) for (const e of readdirSync(q)) stack.push(join(q, e)); else n += st.size;
  }
  return n;
};
if (TARGET === ROOT || TARGET.startsWith(ROOT + sep)) { console.error('The package must be outside the repository.'); process.exit(1); }

console.log('Building API and web app in the workspace (regenerable output only)...');
run('npm', ['run', 'build', '-w', 'apps/api'], ROOT);
run('npm', ['run', 'build', '-w', 'apps/web'], ROOT);

rmSync(TARGET, { recursive: true, force: true });
mkdirSync(TARGET, { recursive: true });
const copy = (from, to = from, filter) => cpSync(join(ROOT, from), join(TARGET, to), { recursive: true, filter });
for (const f of ['package.json', 'package-lock.json']) copy(f);
copy('scripts');
copy('apps/api/package.json');
copy('apps/api/dist');
copy('apps/api/migrations');
copy('apps/web/package.json');
copy('apps/web/next.config.ts');
copy('apps/web/src/lib/routes.ts');
copy('apps/web/public');
// The build without its cache: .next/cache only speeds up the next build.
copy('apps/web/.next', 'apps/web/.next', (src) => !/[\\/]\.next[\\/](cache|dev)([\\/]|$)/.test(src));
for (const svc of ['calc', 'ai']) {
  if (!existsSync(join(ROOT, 'services', svc))) continue;
  copy(`services/${svc}`, `services/${svc}`, (src) => !/[\\/](\.venv|__pycache__|\.pytest_cache|tests)([\\/]|$)/.test(src));
}

console.log('Installing production dependencies from the lockfile...');
run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], TARGET);

const total = size(TARGET);
console.log(`\nProduction package: ${TARGET}`);
console.log(`Size: ${(total / 1024 ** 2).toFixed(1)} MB (node_modules ${(size(join(TARGET, 'node_modules')) / 1024 ** 2).toFixed(1)} MB, web build ${(size(join(TARGET, 'apps/web/.next')) / 1024 ** 2).toFixed(1)} MB)`);
console.log('Python services: create their virtual environments there with `python -m venv .venv` and `pip install -r requirements.txt`.');
console.log('Copy a production .env next to package.json, then run `node scripts/start.mjs --no-build`.');
