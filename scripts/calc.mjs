// Runs the calculation engine's own Python with the given arguments, on any platform.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(join(root, '.env')); } catch {}
const cwd = join(root, 'services', 'calc');
const python = join(cwd, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

export const runCalc = (args) => spawn(python, args, { cwd, stdio: 'inherit' });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runCalc(process.argv.slice(2)).on('exit', (code) => process.exit(code ?? 1));
}
