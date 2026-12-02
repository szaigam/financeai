// A disposable API for browser tests: the test harness's world (its own database, engine and users) reachable on a
// fixed port, so a separately built copy of the web app can proxy to it. Nothing touches the real database.
// Run: node --env-file-if-exists=../../.env dist-site/test/web-e2e-server.js [port]   (Ctrl+C drops the database)
import http from 'node:http';
import { Session, startWorld } from './harness.js';

const port = Number(process.argv[2] ?? 4100);
const w = await startWorld({ name: 'web_e2e', calcPort: 18299 });
// Sign-up on, so the public journey can create an organisation; limits on public requests relaxed for repeated runs.
await w.db.run(`UPDATE platform_settings SET value = '1' WHERE setting_key = 'signup_enabled'`);
await w.db.run(`UPDATE platform_settings SET value = '50' WHERE setting_key = 'public_requests_per_hour'`);
const target = new URL(Session.base);

const proxy = http.createServer((req, res) => {
  const upstream = http.request({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(upstream);
});
proxy.listen(port, '127.0.0.1', () => console.log(`READY ${port} -> ${Session.base}`));

const stop = async () => { proxy.close(); await w.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
