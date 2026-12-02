import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { Session, startWorld, type World } from '../harness.js';

/**
 * Calls every registered route three ways and records what came back:
 *   1. with no session: anything but 401 on a tenant route must be a deliberate public route;
 *   2. as a user of another organisation, with this organisation's ids in the path, query and body: nothing may succeed;
 *   3. as an ordinary organisation administrator on Super Admin routes: everything must be refused.
 * The full result goes to PROBE_REPORT when set, so the audit can cite it.
 */
let w: World;
const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };

interface Route { method: string; path: string }

/** Like Session.req, but keeps a body that is not JSON (a CSV feed, a redirect page) as text. */
async function call(session: Session | null, method: string, path: string, body?: unknown) {
  const res = await fetch(`${Session.base}/api${path}`, {
    method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(session?.cookie ? { cookie: session.cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = text;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, body: parsed };
}
function routesOf(app: any): Route[] {
  const router = app.getHttpAdapter().getInstance().router ?? app.getHttpAdapter().getInstance()._router;
  const out: Route[] = [];
  for (const layer of router.stack) {
    if (!layer.route) continue;
    for (const method of Object.keys(layer.route.methods)) out.push({ method: method.toUpperCase(), path: layer.route.path });
  }
  return out;
}

// Deliberately reachable without a tenant session: sign-in, sign-up, health, invitation acceptance, provider callbacks
// and webhooks (which authenticate by signature), and the Super Admin area (which has its own operator session).
const PUBLIC = [
  /^\/api\/(health|ready)$/, /^\/api\/auth\/(login|logout|exit-impersonation)$/, /^\/api\/webhooks\//, /^\/api\/onboarding/, /^\/api\/security\/(login|invitations|oidc)/,
  /^\/api\/billing\/webhook\//, /^\/api\/connections\/oauth\/callback$/, /^\/api\/feeds\//, /^\/api\/platform\//, /^\/api\/openapi/,
  // The public website: plans, features, integrations, contact, password reset and email verification (public-site.ts).
  /^\/api\/public\//,
];

before(async () => {
  w = await startWorld({ name: 'security_probe', calcPort: 18152 });
});
after(async () => { await w?.close(); });

describe('security probe over every route', () => {
  it('refuses every route without a session, another organisation, and tenant administrators in the Super Admin area', async () => {
    const { maker, admin, stranger } = w.sessions;
    // Records of the organisation under test, so the stranger has real ids to try.
    const created = ok(await maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-03-15', narration: 'Probe', lines: [
        { accountId: w.account['1000'], currency: 'USD', debit: '10' }, { accountId: w.account['4000'], currency: 'USD', credit: '10' },
      ],
    }), 201).id;
    const party = ok(await maker.post('/subledger/ar/parties', { code: 'P1', name: 'Probe customer', currency: 'USD', paymentTermsDays: 30 }), 201).id;
    const document = ok(await maker.post('/subledger/documents', {
      entityId: w.entityId, partyId: party, typeCode: 'SALES_INVOICE', documentDate: '2026-03-01', narration: 'Probe', currency: 'USD', lines: [{ accountId: w.account['4000'], unitPrice: '5' }],
    }), 201).id;
    const bank = ok(await maker.post('/bank-accounts', { entityId: w.entityId, accountId: w.account['1000'], name: 'Probe bank', currency: 'USD', openingBalance: '0' }), 201).id;
    const plan = ok(await maker.post('/planning/versions', { entityId: w.entityId, kind: 'BUDGET', name: 'Probe budget', fiscalYear: 2026 }), 201).id;
    const task = ok(await admin.post('/tasks', { title: 'Probe task', entityId: w.entityId }), 201).id;
    const upload = ok(await maker.post('/statement-imports', { entityId: w.entityId, title: 'Probe upload' }), 201).id;
    const [user] = await w.db.query(`SELECT id FROM users WHERE email = 'maker@test.example'`);
    const ids = [created, party, document, bank, plan, task, upload, w.entityId, w.account['1000'], w.period['2026-03'], user.id];
    const strangerTenant = (await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.strangerEntityId]))[0].tenant_id;
    const ourTenant = (await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]))[0].tenant_id;

    // A fingerprint of every row our organisation owns, over every column: any change made by the stranger shows up.
    // GROUP_CONCAT is capped by group_concat_max_len, so the session allows long column lists first.
    const owned: any[] = await w.db.tx(async (q: any) => { await q.run('SET SESSION group_concat_max_len = 1000000'); return q.query(`SELECT c.TABLE_NAME AS t, GROUP_CONCAT(CONCAT(CHAR(96), c2.COLUMN_NAME, CHAR(96)) ORDER BY c2.ORDINAL_POSITION) AS cols
      FROM information_schema.COLUMNS c JOIN information_schema.COLUMNS c2 ON c2.TABLE_SCHEMA = c.TABLE_SCHEMA AND c2.TABLE_NAME = c.TABLE_NAME
      JOIN information_schema.TABLES tb ON tb.TABLE_SCHEMA = c.TABLE_SCHEMA AND tb.TABLE_NAME = c.TABLE_NAME AND tb.TABLE_TYPE = 'BASE TABLE'
      WHERE c.TABLE_SCHEMA = DATABASE() AND c.COLUMN_NAME = 'tenant_id' GROUP BY c.TABLE_NAME`); });
    const fingerprint = async () => {
      const parts: string[] = [];
      for (const o of owned) {
        // Request counts are buffered in memory and flushed on a timer (metering.ts), so our own counter can change while
        // any request is in flight; it is left out. Every other usage row still counts.
        const own = o.t === 'usage_daily' ? " AND meter_code <> 'API_REQUESTS'" : '';
        const [r] = await w.db.query(`SELECT COUNT(*) AS n, COALESCE(BIT_XOR(CRC32(CONCAT_WS('|', ${o.cols}))), 0) AS x FROM \`${o.t}\` WHERE tenant_id = ?${own}`, [ourTenant]);
        parts.push(`${o.t}:${r.n}:${r.x}`);
      }
      return parts;
    };
    let last = await fingerprint();
    const changed = async () => {
      const now = await fingerprint();
      const diff = now.filter((p, i) => p !== last[i]).map((p) => p.split(':')[0]);
      last = now;
      return diff;
    };

    const routes = routesOf(w.app).filter((r) => r.path.startsWith('/api/'));
    const report: any = { routes: routes.length, unauthenticated: [], crossTenant: [], operatorArea: [], serverErrors: [] };
    const fill = (path: string, id: string) => path.replace(/:[A-Za-z]+/g, (p) => (p === ':ledger' ? 'ar' : p === ':gateway' ? 'stripe' : id));
    const query = `?entityId=${w.entityId}&periodId=${w.period['2026-03']}&asOf=2026-03-31&from=2026-01-01&to=2026-03-31`;
    const body = { entityId: w.entityId, periodId: w.period['2026-03'], id: created, accountId: w.account['1000'] };
    // Answers that can only come back for the stranger's own organisation, or carry nothing of ours, are not leaks.
    const leaks = (text: string) => ids.some((id) => text.includes(id)) || text.includes(ourTenant);

    for (const r of routes) {
      const api = r.path.replace(/^\/api/, '');
      // 1. No session.
      const res = await call(null, r.method, fill(api, created) + (r.method === 'GET' ? query : ''), r.method === 'GET' ? undefined : body);
      const isPublic = PUBLIC.some((p) => p.test(r.path));
      if (!isPublic && res.status !== 401) report.unauthenticated.push({ ...r, status: res.status });

      // 2. Another organisation, with our ids. Super Admin routes are covered by step 3.
      if (!r.path.startsWith('/api/platform/') && !isPublic) {
        for (const id of r.path.includes(':') ? ids : [created]) {
          const out = await call(stranger, r.method, fill(api, id) + (r.method === 'GET' ? query : ''), r.method === 'GET' ? undefined : body);
          const text = JSON.stringify(out.body ?? '');
          if (out.status >= 500) report.serverErrors.push({ ...r, id, status: out.status, sample: text.slice(0, 160) });
          const wrote = r.method !== 'GET' && out.status < 400 ? await changed() : [];
          if ((out.status < 300 && leaks(text)) || wrote.length) report.crossTenant.push({ ...r, id, status: out.status, wrote, sample: text.slice(0, 200) });
          if (!r.path.includes(':')) break;
        }
      }

      // 3. A tenant administrator in the Super Admin area.
      if (r.path.startsWith('/api/platform/') && !/\/platform\/auth\/(login|logout)$/.test(r.path)) {
        const out = await call(admin, r.method, fill(api, ourTenant), r.method === 'GET' ? undefined : {});
        if (out.status < 400) report.operatorArea.push({ ...r, status: out.status });
        // Our own administrator's request can refresh its session's last-seen time (once a minute); that is our write, not
        // the stranger's, so the baseline is reset before the next route's stranger calls are checked.
        await changed();
      }
    }
    report.strangerTenant = strangerTenant;
    report.finalChange = await changed();
    if (process.env.PROBE_REPORT) writeFileSync(process.env.PROBE_REPORT, JSON.stringify(report, null, 1));
    console.log(`probe: ${routes.length} routes; unauthenticated answers ${report.unauthenticated.length}; cross-tenant ${report.crossTenant.length}; operator area ${report.operatorArea.length}; server errors ${report.serverErrors.length}`);
    assert.deepEqual(report.crossTenant, [], 'no route may expose or change another organisation\'s data');
    assert.deepEqual(report.operatorArea, [], 'no Super Admin route may answer a tenant session');
    assert.deepEqual(report.unauthenticated, [], 'every tenant route needs a session');
  });
});
