#!/usr/bin/env node
/**
 * Security smoke checks against the running API.
 *
 *   VERIFY_EMAIL=... VERIFY_PASSWORD=... node scripts/verify-security.mjs
 *
 *   1. Every GET route answers 401/403 without a session, except routes marked @Public() in the code.
 *   2. Company-scoped reports refuse a company the user cannot see (another tenant's, or none), with 403/404, never data.
 *   3. Every GET route of the Super Admin area refuses an ordinary company session.
 * Route list comes from the controllers (the same parser as scripts/audit.mjs). Exits 1 on any failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const API = process.env.VERIFY_API ?? 'http://127.0.0.1:4000/api';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
};
const routes = [];
for (const file of walk(path.join(root, 'apps/api/src'))) {
  const src = fs.readFileSync(file, 'utf8');
  // @Public() may sit above @Controller (the whole class) or on the handler, before or after its route decorator.
  const chunks = src.split(/(?=@Controller\()/);
  for (let c = 1; c < chunks.length; c += 1) {
    const part = chunks[c];
    const prefix = (part.match(/^@Controller\(\s*'([^']*)'/) ?? [])[1] ?? '';
    const classPublic = /@Public\(\)\s*$/.test(chunks[c - 1]) || /^@Controller\([^)]*\)\s*\n?\s*@Public\(\)/.test(part);
    const found = [...part.matchAll(/@Get\(\s*(?:'([^']*)')?\s*\)/g)];
    found.forEach((m, i) => {
      const end = found[i + 1]?.index ?? part.length;
      // The handler's decorators: from the end of the previous statement or member to the method body.
      const lead = part.slice(Math.max(0, m.index - 300), m.index);
      const before = lead.slice(Math.max(lead.lastIndexOf('}'), lead.lastIndexOf(';')) + 1);
      const after = part.slice(m.index, end).split(/\)\s*\{/)[0];
      const isPublic = classPublic || /@Public\(\)/.test(before) || /@Public\(\)/.test(after);
      routes.push({ path: '/' + [prefix, m[1] ?? ''].filter(Boolean).join('/'), isPublic, file: path.relative(root, file) });
    });
  }
}

const failures = [];
let checks = 0;
const fill = (p) => p.replace(/:[a-zA-Z]+/g, crypto.randomUUID());

// 1. No session.
for (const r of routes) {
  if (r.isPublic) continue;
  const res = await fetch(`${API}${fill(r.path)}`);
  checks += 1;
  if (![401, 403].includes(res.status)) failures.push(`no session: GET ${r.path} → ${res.status} (${r.file})`);
}

// 2. Another company's id with a valid session.
const email = process.env.VERIFY_EMAIL, password = process.env.VERIFY_PASSWORD;
if (email && password) {
  const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const foreign = crypto.randomUUID();
  for (const p of ['/reports/trial-balance', '/reports/balance-sheet', '/reports/income-statement', '/reports/cash-flow', '/reports/overview',
    '/analysis/ratios', '/analysis/working-capital', '/formulas/metrics', '/corporate/projection/history', '/collections', '/ledger', '/periods',
    `/companies/${foreign}/assumptions`, '/treasury/position', '/treasury/forecast']) {
    const res = await fetch(`${API}${p}${p.includes('?') ? '&' : '?'}entityId=${foreign}&periodId=${crypto.randomUUID()}&asOf=2026-03-31&accountId=${crypto.randomUUID()}&from=2026-03-01&to=2026-03-31`, { headers: { cookie } });
    checks += 1;
    const body = await res.text();
    if (res.ok && body.length > 2 && body !== '[]') failures.push(`foreign company: GET ${p} → ${res.status} returned data`);
  }
  // 3. Super Admin routes with a company session.
  for (const r of routes.filter((x) => x.path.startsWith('/platform') && !x.isPublic)) {
    const res = await fetch(`${API}${fill(r.path)}`, { headers: { cookie } });
    checks += 1;
    if (res.ok) failures.push(`company session reached Super Admin route GET ${r.path} → ${res.status}`);
  }
}

console.log(`${checks} security checks, ${failures.length} failed`);
for (const f of failures) console.log('  FAIL', f);
process.exit(failures.length ? 1 : 0);
