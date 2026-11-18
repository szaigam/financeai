// Runs the app's services and keeps them running. A service that exits is started again after a short wait that
// grows if it keeps failing, so one crash (a database restart, a port briefly in use) no longer stops everything.
// Stopping ends each service's whole process tree: on Windows, killing the npm wrapper alone leaves the real server
// holding its port, and the next start then fails with "address in use".
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

/**
 * Reads .env again before each service starts or restarts, so a changed setting (such as MYSQL_URL) reaches the next
 * start instead of the value read when the supervisor itself began. Values set outside .env (the shell) still win.
 */
const outside = new Set(Object.keys(process.env));
function refreshEnv() {
  try {
    const values = parseEnv(readFileSync(join(import.meta.dirname, '..', '..', '.env'), 'utf8'));
    for (const [k, v] of Object.entries(values)) if (!outside.has(k)) process.env[k] = v;
  } catch { /* no .env: the services use what the shell provides */ }
}

const windows = process.platform === 'win32';

/** Ends a process and every process it started. */
export function killTree(child) {
  if (!child?.pid || child.exitCode !== null) return;
  if (windows) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
}

/** Whether something already answers on a local port. */
export const portInUse = (port) => new Promise((resolve) => {
  const socket = createConnection({ host: '127.0.0.1', port });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

/**
 * Starts each service and restarts it when it exits. A service is { name, port?, start: () => ChildProcess }.
 * Ctrl+C stops all of them.
 */
export async function supervise(services) {
  let stopping = false;
  const running = new Map();
  const failures = new Map();

  const launch = async (service) => {
    if (stopping) return;
    if (service.port && await portInUse(service.port)) {
      console.error(`[${service.name}] port ${service.port} is already in use by another program; stop it, or this service cannot start. Retrying in 10 s.`);
      setTimeout(() => launch(service), 10_000);
      return;
    }
    const startedAt = Date.now();
    refreshEnv();
    const child = service.start();
    running.set(service.name, child);
    child.on('exit', (code, signal) => {
      running.delete(service.name);
      if (stopping) return;
      // A service that ran for a minute is healthy again; one that keeps dying waits longer, up to 30 s.
      const count = Date.now() - startedAt > 60_000 ? 1 : (failures.get(service.name) ?? 0) + 1;
      failures.set(service.name, count);
      const wait = Math.min(30_000, 1000 * 2 ** (count - 1));
      console.error(`[${service.name}] stopped (${signal ?? `exit ${code}`}); starting it again in ${Math.round(wait / 1000)} s.`);
      setTimeout(() => launch(service), wait);
    });
  };

  const stop = () => {
    stopping = true;
    for (const child of running.values()) killTree(child);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  for (const service of services) await launch(service);
}

export const npm = (args, cwd) => spawn('npm', args, { cwd, stdio: 'inherit', shell: windows, detached: !windows });
