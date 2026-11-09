// Builds once, then runs the calculation engine, API and web app in production mode. Ctrl+C stops all three.
// Pages are compiled ahead of time, so they open several times faster than under `npm run dev`, which compiles each
// page on first use and watches files. Use `npm run dev` only while changing the code.
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { root, runCalc } from './calc.mjs';
import { runAi } from './ai.mjs';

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

const children = [
  runCalc(['-m', 'uvicorn', 'app.main:app', '--port', '8001', '--log-level', 'warning']),
  runAi(['-m', 'uvicorn', 'app.main:app', '--port', '8002', '--log-level', 'warning']),
  spawn('npm', ['run', 'start', '-w', 'apps/api'], { cwd: root, stdio: 'inherit', shell }),
  spawn('npm', ['run', 'start', '-w', 'apps/web'], { cwd: root, stdio: 'inherit', shell }),
];

const stop = () => {
  for (const child of children) child.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', (code) => { if (code) stop(); });
