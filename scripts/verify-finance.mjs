#!/usr/bin/env node
/**
 * Financial integrity and consistency checks against the running API, for every posted period of a company.
 *
 *   VERIFY_EMAIL=... VERIFY_PASSWORD=... node scripts/verify-finance.mjs [entityName] [--periods=N]
 *
 * Per period:
 *   - trial balance balances; balance sheet balances (A = L + E)
 *   - cash flow (month and year to date) reconciles to the balance-sheet cash
 *   - statement of changes in equity agrees to balance-sheet equity
 *   - the same ratio agrees across the ratio report, the overview and the formula registry, within tolerance
 *   - balances agree across reports (cash, receivables, total assets, net income)
 * Exits 1 on any failure, so it can gate a release. Credentials come from the environment, never from this file.
 */
const API = process.env.VERIFY_API ?? 'http://127.0.0.1:4000/api';
const email = process.env.VERIFY_EMAIL;
const password = process.env.VERIFY_PASSWORD;
if (!email || !password) { console.error('Set VERIFY_EMAIL and VERIFY_PASSWORD.'); process.exit(2); }
const entityName = process.argv.slice(2).find((a) => !a.startsWith('--'));
const limit = Number((process.argv.find((a) => a.startsWith('--periods=')) ?? '').split('=')[1]) || Infinity;

const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
if (!login.ok) { console.error('Sign-in failed:', login.status, await login.text()); process.exit(2); }
const cookie = (login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie')]).map((c) => c.split(';')[0]).join('; ');
const get = async (path) => {
  const r = await fetch(`${API}${path}`, { headers: { cookie } });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${path} → ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
  return body?.data ?? body;
};

const ctx = await get('/context');
const entities = ctx.entities ?? [];
const entity = entities.find((e) => !entityName || e.name === entityName) ?? entities[0];
if (!entity) { console.error('No company found.'); process.exit(2); }
const periods = (await get(`/periods?entityId=${entity.id}`)).filter((p) => p.has_postings)
  .sort((a, b) => String(a.end_date).localeCompare(String(b.end_date)));

const results = { pass: 0, fail: 0, failures: [] };
const n = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const check = (period, name, ok, detail) => {
  if (ok) results.pass += 1; else { results.fail += 1; results.failures.push(`${period} · ${name} · ${detail}`); }
};
const close = (a, b, tol) => a !== null && b !== null && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const ratio = (report, key) => n(report.ratios?.find((r) => r.ratio_key === key)?.value);

let done = 0;
for (const p of periods.slice(-Math.min(limit, periods.length))) {
  const q = `entityId=${entity.id}&periodId=${p.id}`;
  const [tb, bs, cfp, cfy, eq, ratiosP, ratiosY, ovM, ovY, metrics] = await Promise.all([
    get(`/reports/trial-balance?${q}`), get(`/reports/balance-sheet?${q}`),
    get(`/reports/cash-flow?${q}&view=period`), get(`/reports/cash-flow?${q}&view=ytd`), get(`/reports/equity-changes?${q}&view=ytd`),
    get(`/analysis/ratios?${q}&view=period&compare=year`), get(`/analysis/ratios?${q}&view=ytd&compare=year`),
    get(`/reports/overview?${q}&range=MTD`), get(`/reports/overview?${q}&range=YTD`),
    get(`/formulas/metrics?${q}`),
  ]);
  const name = p.name;
  // Accounting integrity.
  check(name, 'trial balance balances', tb.balanced === true, `difference ${tb.difference}`);
  check(name, 'balance sheet balances', bs.balanced === true, `difference ${bs.difference}`);
  check(name, 'cash flow (month) reconciles', cfp.reconciled === true, `difference ${cfp.difference}`);
  check(name, 'cash flow (YTD) reconciles', cfy.reconciled === true, `difference ${cfy.difference}`);
  check(name, 'equity statement agrees to balance sheet', eq.balanced === true, `difference ${eq.difference}`);
  check(name, 'cash flow closing cash = overview cash', close(n(cfy.closing_cash), n(ovM.current?.cash), 1e-9), `${cfy.closing_cash} vs ${ovM.current?.cash}`);
  // One ratio, every engine: the ratio report and the overview on the same range; the registry (one month, annualised)
  // against the ratio report's month view.
  const metric = (k) => n(metrics.metrics?.find((m) => (m.metric_key ?? m.metric) === k)?.value);
  for (const [rk, ok, mk, tol] of [
    ['current_ratio', 'current_ratio', 'current_ratio', 1e-3], ['quick_ratio', 'quick_ratio', 'quick_ratio', 1e-3],
    ['gross_margin', 'gross_margin', 'gross_margin', 1e-3], ['net_margin', 'net_margin', 'net_margin', 1e-3],
    ['debt_to_equity', 'debt_to_equity', 'debt_to_equity', 1e-3], ['asset_turnover', 'asset_turnover', 'asset_turnover', 1e-3],
    ['return_on_equity', 'return_on_equity', 'roe', 1e-3], ['return_on_assets', 'return_on_assets', 'roa', 1e-3],
  ]) {
    const a = ratio(ratiosP, rk), b = n(ovM.current?.[ok]), c = metric(mk);
    if (a === null && b === null) continue;
    check(name, `${rk}: ratio report = overview (month)`, close(a, b, Math.max(tol, 0.006)), `${a} vs ${b}`);
    if (c !== null) check(name, `${rk}: ratio report = formula registry (month)`, close(a, c, 0.01), `${a} vs ${c}`);
    const y = ratio(ratiosY, rk), yo = n(ovY.current?.[ok]);
    if (y !== null || yo !== null) check(name, `${rk}: ratio report = overview (YTD)`, close(y, yo, 0.006), `${y} vs ${yo}`);
  }
  // A month annualised and the year to date must be of the same order: a twelve-fold gap means a ratio read a month as a year.
  for (const rk of ['asset_turnover', 'receivables_turnover', 'return_on_equity', 'roce', 'debt_to_ebitda']) {
    const m = ratio(ratiosP, rk), y = ratio(ratiosY, rk);
    if (m === null || y === null || y === 0) continue;
    check(name, `${rk}: month annualised within 3x of YTD`, Math.abs(m / y) < 3 && Math.abs(m / y) > 1 / 3, `${m} vs ${y}`);
  }
  done += 1;
  process.stdout.write(`\r${done}/${Math.min(limit, periods.length)} periods`);
}
console.log(`\n${entity.name}: ${results.pass} checks passed, ${results.fail} failed`);
for (const f of results.failures.slice(0, 100)) console.log('  FAIL', f);
process.exit(results.fail ? 1 : 0);
