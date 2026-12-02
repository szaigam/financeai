#!/usr/bin/env node
/**
 * Browser checks for the public website and the sign-up journey, in headless Chrome over the DevTools protocol.
 *
 *   WEB_URL=http://127.0.0.1:3100 node scripts/verify-website.mjs [--out=DIR]
 *
 * Run it against a disposable stack, never the live one: the journey creates organisations. The usual stack is
 * apps/api/test/web-e2e-server.ts on :4100 (its own throw-away database) and a web build made with
 * API_URL=http://127.0.0.1:4100 NEXT_DIST_DIR=.next-uitest, started on :3100.
 *
 * Checks: every public page from the sitemap at desktop and phone widths (status 200, one h1, a unique title, a meta
 * description, no script errors, no failed API calls, no error states, no sideways scrolling on a phone); every
 * internal link on the home page resolves; the phone menu opens, works and closes with Escape; the 404 page; plans on
 * the pricing page match the API; the contact form's validation and its stored-not-emailed result; the forgot-password
 * page's honest "email is not configured" answer; a signed-out visit to the app goes to sign-in; and two journeys:
 * Home -> Pricing -> trial plan -> sign-up -> app -> sign out -> sign in, and Pricing -> paid plan -> sign-up ->
 * Billing with that plan selected -> purchase path (checkout when a gateway is configured, else an operator request).
 * Exits 1 on any failure. Screenshots go to --out.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WEB = (process.env.WEB_URL ?? 'http://127.0.0.1:3100').replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const out = (process.argv.find((a) => a.startsWith('--out=')) ?? '').split('=')[1] || path.join(os.tmpdir(), 'finai-website');
fs.mkdirSync(out, { recursive: true });
// The app opens /overview as /dashboard and /admin/billing as /administration/billing (its menu addresses).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
let passed = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passed += 1; console.log(` ok  ${name}`); } else { failures.push(`${name}${detail ? `: ${detail}` : ''}`); console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`); }
};

const port = 9480;
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(out, 'profile')}`, 'about:blank']);
await sleep(2500);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const waiting = new Map(); const inflight = new Set(); let last = Date.now();
let errors = []; let apiFailures = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? { error: m.error }); waiting.delete(m.id); return; }
  const p = m.params;
  if (m.method === 'Network.requestWillBeSent') { inflight.add(p.requestId); last = Date.now(); }
  if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') { inflight.delete(p.requestId); last = Date.now(); }
  // A signed-out visitor's session probe is expected to answer 401.
  if (m.method === 'Network.responseReceived' && p.response.url.includes('/api/') && p.response.status >= 400 && !p.response.url.endsWith('/api/auth/me')) apiFailures.push(`${p.response.status} ${p.response.url.replace(WEB, '')}`);
  if (m.method === 'Runtime.exceptionThrown') errors.push((p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? '').slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') {
    const text = p.args.map((a) => a.value ?? a.description ?? '').join(' ');
    if (!/Failed to load resource: the server responded with a status of 401/.test(text)) errors.push(text.slice(0, 200));
  }
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
for (const m of ['Network.enable', 'Runtime.enable', 'Page.enable']) await send(m);

const idle = async (max = 15000) => { const s = Date.now(); await sleep(400); while (Date.now() - s < max && (inflight.size || Date.now() - last < 700)) await sleep(150); };
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }))?.result?.value;
const go = async (route) => { errors = []; apiFailures = []; await send('Page.navigate', { url: `${WEB}${route}` }); await idle(); };
const viewport = (width, mobile) => send('Emulation.setDeviceMetricsOverride', { width, height: mobile ? 844 : 900, deviceScaleFactor: 1, mobile });
const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 }); if (s?.data) fs.writeFileSync(path.join(out, `${name}.jpg`), Buffer.from(s.data, 'base64')); };
const url = () => evaluate('location.pathname + location.search');
const waitFor = async (expr, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await evaluate(expr)) return true; await sleep(250); } return false; };
/** Types into a React-controlled field: the native setter, then an input event, as a person typing would. */
const fill = (selector, value) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false;
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
const clickText = (selector, text) => evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim().includes(${JSON.stringify(text)})); if (!el) return false; el.click(); return true; })()`);
const signOut = async () => { await evaluate("fetch('/api/auth/logout', { method: 'POST' }).then(() => true)"); await send('Network.clearBrowserCookies'); };

// ----------------------------------------------------------------------------------------------- every public page
const sitemap = await (await fetch(`${WEB}/sitemap.xml`)).text();
const routes = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/^https?:\/\/[^/]+/, '') || '/');
check('sitemap lists the public pages', routes.length >= 40, `${routes.length} URLs`);
const titles = new Map();
for (const [label, width, mobile] of [['desktop', 1366, false], ['phone', 390, true]]) {
  await viewport(width, mobile);
  for (const route of routes) {
    const status = (await fetch(`${WEB}${route}`)).status;
    await go(route);
    const page = await evaluate(`({ h1: document.querySelectorAll('h1').length, title: document.title, desc: document.querySelector('meta[name="description"]')?.content ?? '',
      errorState: /could not be loaded/i.test(document.body.innerText), overflow: document.documentElement.scrollWidth - window.innerWidth })`);
    const problems = [
      status !== 200 && `HTTP ${status}`, page.h1 !== 1 && `${page.h1} h1`, !/FinAI Suite/.test(page.title) && 'title', !page.desc && 'no description',
      errors.length && `script: ${errors[0]}`, apiFailures.length && `api: ${apiFailures[0]}`, page.errorState && 'error state', mobile && page.overflow > 1 && `scrolls sideways ${page.overflow}px`,
    ].filter(Boolean);
    check(`${label} ${route}`, problems.length === 0, problems.join('; '));
    if (!mobile) { if (titles.has(page.title)) check(`unique title ${route}`, false, `same as ${titles.get(page.title)}`); titles.set(page.title, route); }
  }
}
await viewport(1366, false);
await go('/'); await shot('home-desktop');

// ----------------------------------------------------------------------------------------------- links and navigation
const links = await evaluate(`[...new Set([...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href').split('#')[0]))]`);
const broken = [];
for (const href of links) { const s = (await fetch(`${WEB}${href}`, { redirect: 'manual' })).status; if (s >= 400) broken.push(`${href} ${s}`); }
check(`home page links resolve (${links.length})`, broken.length === 0, broken.join(', '));

await viewport(390, true);
await go('/');
await evaluate(`document.querySelector('button[aria-controls="mobile-nav"]').click()`);
check('phone menu opens', await waitFor(`document.querySelector('button[aria-controls="mobile-nav"]')?.getAttribute('aria-expanded') === 'true' && !!document.querySelector('#mobile-nav a[href="/pricing"]')`));
await shot('home-phone-menu');
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
check('phone menu closes with Escape', await waitFor(`!document.querySelector('#mobile-nav')`));
await evaluate(`document.querySelector('button[aria-controls="mobile-nav"]').click()`);
await waitFor(`!!document.querySelector('#mobile-nav a[href="/pricing"]')`);
await evaluate(`document.querySelector('#mobile-nav a[href="/pricing"]').click()`);
check('phone menu link navigates', await waitFor(`location.pathname === '/pricing'`));
await viewport(1366, false);

const missing = await fetch(`${WEB}/this-page-does-not-exist`);
await go('/this-page-does-not-exist');
check('unknown address is a 404 page', missing.status === 404 && /does not exist/.test(await evaluate('document.body.innerText')), `HTTP ${missing.status}`);

// ----------------------------------------------------------------------------------------------- pricing from configuration
const plans = await (await fetch(`${WEB}/api/public/plans`)).json();
await go('/pricing');
const shown = await evaluate(`[...document.querySelectorAll('article h3')].map((h) => h.textContent.trim())`);
check('pricing shows the configured plans', JSON.stringify(shown) === JSON.stringify(plans.plans.map((p) => p.name)), `${shown} vs ${plans.plans.map((p) => p.name)}`);
check('sample prices are labelled', !plans.plans.some((p) => p.is_sample_price) || /sample/i.test(await evaluate('document.body.innerText')));
await shot('pricing');

// ----------------------------------------------------------------------------------------------- contact form
await go('/contact');
await clickText('button[type="submit"]', 'Send enquiry');
check('contact form shows field errors', await waitFor(`document.querySelectorAll('[aria-invalid="true"]').length >= 4`));
const types = await evaluate(`[...document.querySelectorAll('select option')].map((o) => o.value).filter(Boolean)`);
await fill('select', types[0]);
const inputs = { 'input[autocomplete="name"]': 'Browser Test', 'input[type="email"]': 'browser.test@example.com', 'textarea': 'A message long enough to be accepted.' };
for (const [sel, v] of Object.entries(inputs)) await fill(sel, v);
await evaluate(`(() => { const subject = [...document.querySelectorAll('label')].find((l) => l.textContent.startsWith('Subject')).querySelector('input');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(subject, 'Browser enquiry'); subject.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
await clickText('button[type="submit"]', 'Send enquiry');
check('contact form reports a stored enquiry, not an email it did not send', await waitFor(`/has been received/.test(document.body.innerText) && /no email notification is configured/.test(document.body.innerText)`));
await shot('contact-sent');

// ----------------------------------------------------------------------------------------------- forgot password, protected route
await go('/forgot-password');
await fill('input[type="email"]', 'someone@example.com');
await clickText('button', 'Send reset link');
check('forgot password says when email cannot be sent', await waitFor(`/Email is not configured/.test(document.body.innerText)`));
await signOut();
await go('/overview');
check('signed-out visit to the app goes to sign-in', await waitFor(`/\\/(sign-in|login)/.test(location.pathname)`));

// ----------------------------------------------------------------------------------------------- journey 1: trial
const stamp = Date.now();
const signup = async (email, organisation) => {
  await waitFor(`!!document.querySelector('form select')`);
  const opts = await evaluate(`[...document.querySelectorAll('form select')].map((s) => [...s.options].map((o) => o.value).filter(Boolean))`);
  await fill('input[placeholder="e.g. Acme Corp"]', organisation);
  await fill('input[placeholder="e.g. Acme Holdings Inc."]', `${organisation} Ltd`);
  await evaluate(`(() => { const s = [...document.querySelectorAll('form select')];
    const pick = (el, v) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
    pick(s[0], ${JSON.stringify(opts[0].includes('US') ? 'US' : opts[0][0])}); pick(s[1], ${JSON.stringify(opts[1].includes('USD') ? 'USD' : opts[1][0])}); pick(s[3], ${JSON.stringify(opts[3].includes('IFRS') ? 'IFRS' : opts[3][0])}); return true; })()`);
  await fill('input[placeholder="Full name"]', 'Journey Tester');
  await fill('input[type="email"]', email);
  await fill('input[type="password"]', 'journey test password 123');
  await clickText('button', 'Create organisation');
};
await go('/');
await evaluate(`document.querySelector('header a[href="/pricing"]').click()`);
check('home -> pricing', await waitFor(`location.pathname === '/pricing' && document.querySelectorAll('article').length > 0`));
const trial = plans.plans.find((p) => p.is_default) ?? plans.plans[0];
await evaluate(`document.querySelector('a[href="/signup?plan=${trial.code}"]').click()`);
check('pricing -> sign-up with the plan', await waitFor(`location.pathname === '/signup' && location.search.includes('plan=${trial.code}')`));
check('sign-up shows the chosen plan', await waitFor(`/Plan chosen: ${trial.name}/.test(document.body.innerText)`));
const email1 = `journey.trial.${stamp}@example.com`;
await signup(email1, `Journey Trial ${stamp}`);
check('sign-up -> app (trial)', await waitFor(`['/overview', '/dashboard'].includes(location.pathname)`, 30000), await url());
await idle(20000);
await shot('app-after-trial-signup');
const sub = await evaluate(`fetch('/api/org/billing').then((r) => r.ok ? r.json() : null)`);
check('the new organisation is on the trial plan', sub?.subscription?.plan_code === trial.code && (trial.trial_days === 0 || sub.subscription.status === 'TRIAL'), JSON.stringify(sub?.subscription ?? null));
await signOut();
await go('/sign-in');
await fill('input[type="email"]', email1);
await fill('input[type="password"]', 'journey test password 123');
await clickText('button', 'Sign in');
check('sign out then sign in again', await waitFor(`['/overview', '/dashboard'].includes(location.pathname)`, 20000));
await signOut();
await go('/sign-in');
await fill('input[type="email"]', email1);
await fill('input[type="password"]', 'wrong password entirely');
await clickText('button', 'Sign in');
check('a wrong password is refused with a message', await waitFor(`!!document.querySelector('[role="alert"]') && location.pathname === '/sign-in'`));
const again = await fetch(`${WEB}/api/onboarding`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
  organisation: 'Duplicate', name: 'Duplicate Ltd', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS', adminName: 'Dup', email: email1, password: 'journey test password 123' }) });
check('retrying sign-up with the same email creates nothing', again.status === 409, `HTTP ${again.status}`);

// ----------------------------------------------------------------------------------------------- journey 2: paid plan
const paid = plans.plans.find((p) => !p.is_default && Number(p.price) > 0);
if (paid) {
  await go(`/pricing`);
  await evaluate(`document.querySelector('a[href="/signup?plan=${paid.code}"]').click()`);
  await waitFor(`location.pathname === '/signup'`);
  await signup(`journey.paid.${stamp}@example.com`, `Journey Paid ${stamp}`);
  check('sign-up with a paid plan -> Billing with that plan', await waitFor(`['/admin/billing', '/administration/billing'].includes(location.pathname) && location.search.includes('plan=${paid.code}')`, 30000), await url());
  check('the chosen plan is highlighted', await waitFor(`!!document.querySelector('[aria-current="true"]') && document.querySelector('[aria-current="true"]').innerText.includes(${JSON.stringify(paid.name)})`, 20000));
  const payButton = await evaluate(`!![...document.querySelectorAll('[aria-current="true"] button')].find((b) => b.textContent.includes('Choose'))`);
  if (payButton) {
    await clickText('[aria-current="true"] button', 'Choose');
    check('checkout goes to the payment provider (never a simulated success)', await waitFor(`!location.host.includes('127.0.0.1') || !!document.querySelector('[role="alert"]')`, 20000));
  } else {
    await clickText('[aria-current="true"] button', `Request ${paid.name}`);
    check('without a configured gateway, the plan is requested from the operator', await waitFor(`/Change requested\\. The platform operator will confirm it\\./.test(document.body.innerText)`));
    const billing = await evaluate(`fetch('/api/org/billing').then((r) => r.json())`);
    check('no payment was recorded', (billing.payments ?? []).length === 0 && billing.subscription.plan_code !== paid.code);
  }
  await shot('billing-after-paid-signup');
}

chrome.kill();
console.log(`\n${passed} passed, ${failures.length} failed. Screenshots: ${out}`);
if (failures.length) { console.log(failures.map((f) => `  - ${f}`).join('\n')); process.exit(1); }
process.exit(0);
