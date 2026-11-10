// Starts the calculation engine, AI microservice (FinAI-PIP), API and web app together, and restarts any that stops.
// Ctrl+C stops all four. For everyday use prefer `npm start`: pages are built ahead of time and open much faster.
import { join } from 'node:path';
import { runAi } from './ai.mjs';
import { root, runCalc } from './calc.mjs';
import { npm, supervise } from './lib/supervise.mjs';

process.loadEnvFile(join(root, '.env'));

await supervise([
  { name: 'calc', port: 8001, start: () => runCalc(['-m', 'uvicorn', 'app.main:app', '--port', '8001', '--reload', '--log-level', 'warning']) },
  { name: 'ai', port: 8002, start: () => runAi(['-m', 'uvicorn', 'app.main:app', '--port', '8002', '--reload', '--log-level', 'warning']) },
  { name: 'api', port: 4000, start: () => npm(['run', 'dev', '-w', 'apps/api'], root) },
  { name: 'web', port: 3000, start: () => npm(['run', 'dev', '-w', 'apps/web'], root) },
]);
