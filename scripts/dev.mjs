// Starts the calculation engine, AI microservice (FinAI-PIP), API and web app together. Ctrl+C stops all four.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { root, runCalc } from './calc.mjs';
import { runAi } from './ai.mjs';

process.loadEnvFile(join(root, '.env'));

const shell = process.platform === 'win32';
const children = [
  runCalc(['-m', 'uvicorn', 'app.main:app', '--port', '8001', '--reload', '--log-level', 'warning']),
  runAi(['-m', 'uvicorn', 'app.main:app', '--port', '8002', '--reload', '--log-level', 'warning']),
  spawn('npm', ['run', 'dev', '-w', 'apps/api'], { cwd: root, stdio: 'inherit', shell }),
  spawn('npm', ['run', 'dev', '-w', 'apps/web'], { cwd: root, stdio: 'inherit', shell }),
];

const stop = () => {
  for (const child of children) child.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', (code) => { if (code) stop(); });
