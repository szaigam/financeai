// Runs the Python AI service (FinAI-PIP) using the shared Python environment.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = dirname(dirname(fileURLToPath(import.meta.url)));
try { process.loadEnvFile(join(root, '.env')); } catch {}
const aiDir = join(root, 'services', 'ai');
const venvPython = process.platform === 'win32'
  ? join(root, 'services', 'calc', '.venv', 'Scripts', 'python.exe')
  : join(root, 'services', 'calc', '.venv', 'bin', 'python');

const python = existsSync(venvPython) ? venvPython : 'python3';

export function runAi(args, options = {}) {
  return spawn(python, args, {
    cwd: aiDir,
    stdio: 'inherit',
    env: { ...process.env, PYTHONPATH: aiDir },
    ...options,
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const child = runAi(process.argv.slice(2));
  child.on('exit', (code) => process.exit(code ?? 0));
}
