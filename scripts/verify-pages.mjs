#!/usr/bin/env node
/**
 * Opens every menu page (modules.route) in headless Chrome as a signed-in user and records what goes wrong.
 *
 *   VERIFY_EMAIL=... VERIFY_PASSWORD=... node scripts/verify-pages.mjs [--out=DIR] [--workers=3]
 *
 * Per page: API responses of 400 or above (with the message), uncaught exceptions and console errors, "could not be
 * loaded" error states, NaN / undefined / Infinity in the visible text, and a screenshot. Writes pages.json and
 * shots/ under --out (default: the OS temp folder). Exits 1 when any page has an API error, a script error or an
 * error state. Needs Chrome (CHROME_PATH to override) and the web app on WEB_URL (default http://localhost:3000).
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const API = process.env.VERIFY_API ?? 'http://127.0.0.1:4000/api';
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? '').split('=')[1] ?? d;
const out = arg('out', path.join(os.tmpdir(), 'finai-pages'));
const workers = Number(arg('workers', '3'));
const email = process.env.VERIFY_EMAIL, password = process.env.VERIFY_PASSWORD;
if (!email || !password) { console.error('Set VERIFY_EMAIL and VERIFY_PASSWORD.'); process.exit(2); }

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
// The database address from the environment (CI), else from .env (a developer's machine).
const env = fs.existsSync(path.join(root, '.env')) ? fs.readFileSync(path.join(root, '.env'), 'utf8') : '';
const url = new URL(process.env.MYSQL_URL ?? (env.match(/^MYSQL_URL=(.*)$/m) ?? [])[1].trim());
const mysqlBin = ['C:/xampp/mysql/bin/mysql.exe'].find((b) => fs.existsSync(b)) ?? 'mysql';
const routes = execFileSync(mysqlBin, ['-h', url.hostname, '-P', url.port || '3306', '-u', decodeURIComponent(url.username || 'root'),
  ...(url.password ? [`-p${decodeURIComponent(url.password)}`] : []), '-N', '-B', url.pathname.slice(1),
  '-e', "SELECT DISTINCT route FROM modules WHERE route IS NOT NULL AND route <> '' ORDER BY route"], { encoding: 'utf8' })
  .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
if (!login.ok) { console.error('Sign-in failed:', login.status); process.exit(2); }
const session = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('fin_session='))?.split('=')[1];
fs.mkdirSync(path.join(out, 'shots'), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function worker(index, list) {
  const port = 9400 + index;
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(out, `profile-${index}`)}`, 'about:blank']);
  await sleep(2500);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map(); const pending = new Set(); let lastActivity = Date.now(); let page = null;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result ?? {}); pend.delete(m.id); return; }
    if (!page) return;
    const p = m.params;
    if (m.method === 'Network.requestWillBeSent') { pending.add(p.requestId); lastActivity = Date.now(); }
    if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') { pending.delete(p.requestId); lastActivity = Date.now(); }
    if (m.method === 'Network.responseReceived' && p.response.url.includes('/api/') && p.response.status >= 400) page.bad.push({ id: p.requestId, status: p.response.status, url: p.response.url });
    if (m.method === 'Runtime.exceptionThrown') page.errors.push((p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? '').slice(0, 300));
    if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') page.errors.push(p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  for (const m of ['Network.enable', 'Runtime.enable', 'Page.enable']) await send(m);
  await send('Network.setCookie', { name: 'fin_session', value: session, domain: new URL(WEB).hostname, path: '/' });
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  const results = [];
  for (const route of list) {
    page = { route, bad: [], errors: [] };
    pending.clear();
    await send('Page.navigate', { url: `${WEB}${route}` });
    const start = Date.now();
    await sleep(1500);
    while (Date.now() - start < 15000 && (pending.size > 0 || Date.now() - lastActivity < 2000)) await sleep(250);
    for (const b of page.bad) b.body = ((await send('Network.getResponseBody', { requestId: b.id }))?.body ?? '').slice(0, 300);
    const ev = await send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => { const t = (document.querySelector('main') || document.body).innerText;
        const count = (re) => (t.match(re) || []).length;
        return { title: (document.querySelector('h1') || {}).innerText || '', chars: t.length,
          error_states: count(/could not be loaded/gi), nan: count(/\\bNaN\\b/g), infinity: count(/Infinity/g),
          undefined_text: (t.match(/[^\\n]*\\bundefined\\b[^\\n]*/g) || []).slice(0, 3) }; })()`,
    });
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 55 });
    const name = `${route.replace(/[^a-z0-9]+/gi, '_').slice(0, 80)}.jpg`;
    if (shot?.data) fs.writeFileSync(path.join(out, 'shots', name), Buffer.from(shot.data, 'base64'));
    const r = { route, shot: name, ...(ev?.result?.value ?? {}), api_errors: page.bad.map(({ status, url: u, body }) => ({ status, url: u.replace(/^https?:\/\/[^/]+/, ''), body })), script_errors: [...new Set(page.errors)] };
    results.push(r);
    const flag = r.api_errors.length || r.script_errors.length || r.error_states || r.nan || r.infinity;
    console.log(`${flag ? 'FAIL' : ' ok '} ${route}${flag ? `  api=${r.api_errors.length} js=${r.script_errors.length} errstate=${r.error_states} nan=${r.nan}` : ''}`);
  }
  chrome.kill();
  return results;
}

const slices = Array.from({ length: workers }, (_, i) => routes.filter((_, k) => k % workers === i));
const all = (await Promise.all(slices.map((s, i) => worker(i, s)))).flat();
fs.writeFileSync(path.join(out, 'pages.json'), JSON.stringify(all, null, 1));
const failed = all.filter((r) => r.api_errors.length || r.script_errors.length || r.error_states || r.nan || r.infinity);
console.log(`\n${all.length} pages checked, ${failed.length} with problems. Report: ${path.join(out, 'pages.json')}`);
process.exit(failed.length ? 1 : 0);
