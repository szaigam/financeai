import { type ChildProcess, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';

/** Signed-in API client for tests. */
export class Session {
  static base = '';
  cookie = '';

  async req(method: string, path: string, body?: unknown) {
    const res = await fetch(`${Session.base}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  get = (path: string) => this.req('GET', path);
  post = (path: string, body: unknown = {}) => this.req('POST', path, body);
  patch = (path: string, body: unknown = {}) => this.req('PATCH', path, body);
  put = (path: string, body: unknown = {}) => this.req('PUT', path, body);
  delete = (path: string) => this.req('DELETE', path);
}

export const PASSWORD = 'correct horse battery staple';

function databaseUrl(suffix: string) {
  const url = new URL(process.env.MYSQL_URL ?? 'mysql://root@127.0.0.1:3306/financeai');
  const name = `${url.pathname.slice(1).replace(/_t_.*$/, '')}_t_${suffix}`;
  const server = new URL(url);
  server.pathname = '';
  url.pathname = `/${name}`;
  return { name, url: url.toString(), server: server.toString() };
}

export interface World {
  app: any;
  db: any;
  sessions: Record<string, Session>;
  entityId: string;
  jpyEntityId: string;
  /** Period id by YYYY-MM for the USD entity, fiscal year 2026. */
  period: Record<string, string>;
  /** Account id by code, from the standard template. */
  account: Record<string, string>;
  strangerEntityId: string;
  addUser(key: string, role: string, extra?: object): Promise<Session>;
  approveAndPost(journalId: string): Promise<void>;
  close(): Promise<void>;
}

/**
 * Starts the real engine, a real API and a disposable database for one test file.
 * Give each module its own name and calcPort so modules can test at the same time.
 */
export async function startWorld(options: { name: string; calcPort: number }): Promise<World> {
  const target = databaseUrl(options.name);
  const admin = await createConnection({ uri: target.server });
  await admin.query(`DROP DATABASE IF EXISTS \`${target.name}\``);
  await admin.query(`CREATE DATABASE \`${target.name}\` CHARACTER SET utf8mb4`);
  await admin.end();

  process.env.MYSQL_URL = target.url;
  process.env.JWT_SECRET = 'test-jwt-secret';
  // A fixed key, so no test depends on the developer's own .env.
  process.env.DATA_ENCRYPTION_KEY = '0f'.repeat(32);
  delete process.env.DATA_ENCRYPTION_KEYS_PREVIOUS;
  process.env.CALC_SHARED_SECRET = 'test-calc-secret';
  process.env.SCHEDULER_DISABLED = '1';
  process.env.CALC_URL = `http://127.0.0.1:${options.calcPort}`;

  const calcDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'services', 'calc');
  const python = join(calcDir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const calc: ChildProcess = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--port', String(options.calcPort), '--log-level', 'warning'], {
    cwd: calcDir, env: { ...process.env }, stdio: 'inherit',
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${process.env.CALC_URL}/health`)).ok) break;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }

  const { createApp } = await import('../src/main.js');
  const { DB } = await import('../src/db/db.js');
  const { migrate } = await import('../src/db/migrate.js');
  const provision = await import('../src/admin/provision.js');
  const { createUser, createTenant, createEntity, applyAccountTemplate, generatePeriods } = provision;

  const app = await createApp();
  const db: any = app.get(DB);
  try {
    await migrate(db);
  } catch (error) {
    // Without this the engine outlives a failed set-up and the test run never exits.
    calc.kill();
    await app.close();
    throw error;
  }
  // Every test user signs in from 127.0.0.1, which a real sign-in limit would soon refuse. foundation.test.ts covers the limit.
  await db.run(`UPDATE platform_settings SET value = '0' WHERE setting_key = 'auth_requests_per_minute'`);
  await app.listen(0, '127.0.0.1');
  Session.base = (await app.getUrl()).replace('[::1]', '127.0.0.1');

  const tenantId = await createTenant(db, 'Test Co');
  const account = await applyAccountTemplate(db, tenantId);
  const entityId = await createEntity(db, tenantId, {
    name: 'Test Inc', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS',
  });
  const jpyEntityId = await createEntity(db, tenantId, {
    name: 'Test KK', jurisdictionCode: 'JP', functionalCurrency: 'JPY', fiscalYearStartMonth: 4, standardCode: 'IFRS',
  });
  await generatePeriods(db, tenantId, entityId, 2026, 1);
  await generatePeriods(db, tenantId, jpyEntityId, 2026, 4);
  const otherTenant = await createTenant(db, 'Other Co');
  await applyAccountTemplate(db, otherTenant);
  const strangerEntityId = await createEntity(db, otherTenant, {
    name: 'Other', jurisdictionCode: 'GB', functionalCurrency: 'GBP', fiscalYearStartMonth: 1, standardCode: 'IFRS',
  });

  const sessions: Record<string, Session> = {};
  const addIn = async (tenant: string, key: string, role: string, extra: object = {}) => {
    await createUser(db, tenant, { email: `${key}@test.example`, name: key, password: PASSWORD, roles: [role], ...extra });
    sessions[key] = new Session();
    const res = await sessions[key].post('/auth/login', { email: `${key}@test.example`, password: PASSWORD });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return sessions[key];
  };
  await addIn(tenantId, 'maker', 'ACCOUNTANT');
  await addIn(tenantId, 'checker', 'CONTROLLER');
  await addIn(tenantId, 'auditor', 'AUDITOR');
  await addIn(tenantId, 'admin', 'ADMIN');
  await addIn(tenantId, 'cfo', 'CFO');
  await addIn(otherTenant, 'stranger', 'CONTROLLER');

  const periods = (await sessions.checker.get(`/periods?entityId=${entityId}`)).body;
  const period = Object.fromEntries(periods.map((p: any) => [p.start_date.slice(0, 7), p.id]));

  // Tests change plans and settings straight in the database, where the console would clear the module-access cache
  // itself. The tests' handle does the same after any statement that writes, so the next request sees the change.
  const { clearAccessCache } = await import('../src/modules/platform/billing-rules.js');
  const writes = (sql: unknown) => typeof sql === 'string' && !/^s*(SELECT|SHOW|WITH)/i.test(sql);
  const testDb: any = Object.create(db);
  testDb.run = async (sql: string, params?: unknown[]) => { const r = await db.run(sql, params); if (writes(sql)) clearAccessCache(); return r; };
  testDb.query = async (sql: string, params?: unknown[]) => { const r = await db.query(sql, params); if (writes(sql)) clearAccessCache(); return r; };

  return {
    app, db: testDb, sessions, entityId, jpyEntityId, period, account, strangerEntityId,
    addUser: (key, role, extra) => addIn(tenantId, key, role, extra),
    async approveAndPost(journalId) {
      const approved = await sessions.checker.post(`/journals/${journalId}/approve`);
      assert.equal(approved.status, 200, JSON.stringify(approved.body));
      const posted = await sessions.checker.post(`/journals/${journalId}/post`);
      assert.equal(posted.status, 200, JSON.stringify(posted.body));
    },
    async close() {
      await app.close();
      calc.kill();
      const cleanup = await createConnection({ uri: target.server });
      await cleanup.query(`DROP DATABASE IF EXISTS \`${target.name}\``);
      await cleanup.end();
    },
  };
}
