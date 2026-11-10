// Builds once, then runs the calculation engine, AI microservice, API and web app in production mode, restarting any
// that stops. Ctrl+C stops all. Pages are compiled ahead of time, so they open several times faster than under
// `npm run dev`, which compiles each page on first use and watches files. Use `npm run dev` only while changing code.
// `npm start -- --no-build` skips the build when nothing changed.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { runAi } from './ai.mjs';
import { root, runCalc } from './calc.mjs';
import { npm, supervise } from './lib/supervise.mjs';

process.loadEnvFile(join(root, '.env'));

const shell = process.platform === 'win32';
const build = (workspace) => {
  const result = spawnSync('npm', ['run', 'build', '-w', workspace], { cwd: root, stdio: 'inherit', shell });
  if (result.status !== 0) process.exit(result.status ?? 1);
};
if (!process.argv.includes('--no-build')) {
  build('apps/api');
  build('apps/web');
}

await supervise([
  { name: 'calc', port: 8001, start: () => runCalc(['-m', 'uvicorn', 'app.main:app', '--port', '8001', '--log-level', 'warning']) },
  { name: 'ai', port: 8002, start: () => runAi(['-m', 'uvicorn', 'app.main:app', '--port', '8002', '--log-level', 'warning']) },
  { name: 'api', port: 4000, start: () => npm(['run', 'start', '-w', 'apps/api'], root) },
  { name: 'web', port: 3000, start: () => npm(['run', 'start', '-w', 'apps/web'], root) },
]);
