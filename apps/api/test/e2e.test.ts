import { type ChildProcess, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'mysql2/promise';
import { Session } from './harness.js';

// Tests need a disposable database: posted journals and the audit log cannot be deleted by design.
const url = new URL(process.env.MYSQL_URL ?? 'mysql://root@127.0.0.1:3306/financeai');
const testDatabase = `${url.pathname.slice(1)}_test`;
const server = new URL(url);
server.pathname = '';
const admin = await createConnection({ uri: server.toString() });
await admin.query(`DROP DATABASE IF EXISTS \`${testDatabase}\``);
await admin.query(`CREATE DATABASE \`${testDatabase}\` CHARACTER SET utf8mb4`);
await admin.end();
url.pathname = `/${testDatabase}`;

process.env.MYSQL_URL = url.toString();
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.CALC_SHARED_SECRET = 'test-calc-secret';
process.env.CALC_URL = 'http://127.0.0.1:18001';

const { createApp } = await import('../src/main.js');
const { DB } = await import('../src/db/db.js');
const { migrate } = await import('../src/db/migrate.js');
const { createUser } = await import('../src/admin/provision.js');

const calcDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'services', 'calc');
const python = join(calcDir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const PASSWORD = 'correct horse battery staple';

let app: Awaited<ReturnType<typeof createApp>>;
let db: any;
let calc: ChildProcess;

const stamp = '2026-01-01 00:00:00.000';
const ids = { tenant: 't1', other: 't2', usd: 'e-usd', jpy: 'e-jpy', foreign: 'e-foreign' };
const acc: Record<string, string> = {};
const sessions: Record<string, Session> = {};
let period: Record<string, string>;

async function addUser(tenant: string, key: string, role: string, extra: object = {}) {
  await createUser(db, tenant, { email: `${key}@test.example`, name: key, password: PASSWORD, roles: [role], ...extra });
  sessions[key] = new Session();
  const res = await sessions[key].post('/auth/login', { email: `${key}@test.example`, password: PASSWORD });
  assert.equal(res.status, 200);
}

async function addEntity(id: string, tenant: string, currency: string, month: number) {
  await db.run(
    `INSERT INTO legal_entities (id, tenant_id, name, jurisdiction_code, functional_currency, fiscal_year_start_month,
       standard_code, created_at) VALUES (?, ?, ?, 'US', ?, ?, 'IFRS', ?)`,
    [id, tenant, id, currency, month, stamp],
  );
}

async function addAccount(code: string, subtype: string, tag = 'OPERATING', tenant = ids.tenant) {
  const id = `a-${tenant}-${code}`;
  await db.run(
    'INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, tenant, code, code, subtype, tag, stamp],
  );
  acc[code] = id;
}

const journal = (over: Record<string, unknown> = {}, amount = '100.00') => ({
  entityId: ids.usd,
  journalDate: '2026-03-15',
  narration: 'Test',
  lines: [
    { accountId: acc.cash, currency: 'USD', debit: amount },
    { accountId: acc.revenue, currency: 'USD', credit: amount },
  ],
  ...over,
});

async function approvedJournal(over: Record<string, unknown> = {}, amount = '100.00') {
  const created = await sessions.maker.post('/journals', journal(over, amount));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.id;
  await sessions.maker.post(`/journals/${id}/submit`);
  await sessions.checker.post(`/journals/${id}/approve`);
  return id;
}

async function postedJournal(over: Record<string, unknown> = {}, amount = '100.00') {
  const id = await approvedJournal(over, amount);
  const posted = await sessions.checker.post(`/journals/${id}/post`);
  assert.equal(posted.status, 200, JSON.stringify(posted.body));
  return posted.body;
}

before(async () => {
  calc = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--port', '18001', '--log-level', 'warning'], {
    cwd: calcDir, env: { ...process.env, CALC_SHARED_SECRET: process.env.CALC_SHARED_SECRET }, stdio: 'inherit',
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch('http://127.0.0.1:18001/health')).ok) break;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }

  app = await createApp();
  db = app.get(DB);
  await migrate(db);
  await app.listen(0, '127.0.0.1');
  Session.base = (await app.getUrl()).replace('[::1]', '127.0.0.1');

  for (const [id, name] of [[ids.tenant, 'One'], [ids.other, 'Two']]) {
    await db.run('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)', [id, name, stamp]);
  }
  await addEntity(ids.usd, ids.tenant, 'USD', 1);
  await addEntity(ids.jpy, ids.tenant, 'JPY', 4);
  await addEntity(ids.foreign, ids.other, 'EUR', 1);
  await addAccount('cash', 'CASH', 'CASH');
  await addAccount('receivable', 'RECEIVABLES');
  await addAccount('equity', 'EQUITY', 'FINANCING');
  await addAccount('revenue', 'REVENUE');
  await addAccount('rent', 'OPEX');
  await addAccount('foreign', 'CASH', 'CASH', ids.other);

  await addUser(ids.tenant, 'maker', 'ACCOUNTANT');
  await addUser(ids.tenant, 'checker', 'CONTROLLER');
  await addUser(ids.tenant, 'auditor', 'AUDITOR');
  await addUser(ids.tenant, 'admin', 'ADMIN');
  await addUser(ids.other, 'stranger', 'CONTROLLER');

  await sessions.checker.post('/periods/generate', { entityId: ids.usd, fiscalYearStart: 2026 });
  await sessions.checker.post('/periods/generate', { entityId: ids.jpy, fiscalYearStart: 2026 });
  const periods = (await sessions.checker.get(`/periods?entityId=${ids.usd}`)).body;
  period = Object.fromEntries(periods.map((p: any) => [p.start_date.slice(0, 7), p.id]));
});

after(async () => {
  await app?.close();
  calc?.kill();
  const cleanup = await createConnection({ uri: server.toString() });
  await cleanup.query(`DROP DATABASE IF EXISTS \`${testDatabase}\``);
  await cleanup.end();
});

describe('database', () => {
  it('runs in strict mode, so bad values fail rather than truncate', async () => {
    const [row] = await db.query('SELECT @@SESSION.sql_mode AS mode');
    assert.match(row.mode, /STRICT_ALL_TABLES/);
    await assert.rejects(db.run(`UPDATE tenants SET name = ? WHERE id = ?`, ['x'.repeat(200), ids.tenant]));
  });

  it('returns decimals as exact strings', async () => {
    const [row] = await db.query(`SELECT CAST('123456789012345.1234' AS DECIMAL(19,4)) AS v, SUM(1.10) AS s`);
    assert.equal(row.v, '123456789012345.1234');
    assert.equal(typeof row.s, 'string');
  });

  it('loads ISO reference data with correct minor units', async () => {
    const rows = await db.query(`SELECT code, minor_units FROM currencies WHERE code IN ('USD','JPY','KWD')`);
    const minor = Object.fromEntries(rows.map((r: any) => [r.code, r.minor_units]));
    assert.deepEqual(minor, { USD: 2, JPY: 0, KWD: 3 });
    const [count] = await db.query('SELECT COUNT(*) AS total FROM jurisdictions');
    assert.ok(Number(count.total) > 200);
  });

  it('is safe to migrate twice', async () => {
    assert.deepEqual(await migrate(db), []);
  });
});

describe('authentication and authorization', () => {
  it('rejects anonymous requests and wrong passwords', async () => {
    assert.equal((await new Session().get('/context')).status, 401);
    const res = await new Session().post('/auth/login', { email: 'maker@test.example', password: 'nope' });
    assert.equal(res.status, 401);
  });

  it('enforces permissions in the backend', async () => {
    assert.equal((await sessions.auditor.post('/journals', journal())).status, 403);
    assert.equal((await sessions.maker.get('/audit')).status, 403);
    assert.equal((await sessions.maker.get('/users')).status, 403);
    assert.equal((await sessions.maker.post(`/periods/${period['2026-01']}/close`)).status, 403);
  });

  it('reads role permissions from the database', async () => {
    assert.equal((await sessions.auditor.get('/users')).status, 403);
    await db.run(`INSERT INTO role_permissions (role_code, permission_code) VALUES ('AUDITOR', 'users.manage')`);
    assert.equal((await sessions.auditor.get('/users')).status, 200);
    await db.run(`DELETE FROM role_permissions WHERE role_code = 'AUDITOR' AND permission_code = 'users.manage'`);
    assert.equal((await sessions.auditor.get('/users')).status, 403);
  });

  it('applies deactivation to live sessions', async () => {
    await addUser(ids.tenant, 'leaver', 'ACCOUNTANT');
    assert.equal((await sessions.leaver.get('/context')).status, 200);
    const [row] = await db.query(`SELECT id FROM users WHERE email = 'leaver@test.example'`);
    assert.equal((await sessions.admin.patch(`/users/${row.id}`, { isActive: false })).status, 200);
    assert.equal((await sessions.leaver.get('/context')).status, 401);
  });
});

describe('tenant isolation', () => {
  it('hides other tenants across every read path', async () => {
    const posted = await postedJournal();
    const s = sessions.stranger;
    assert.equal((await s.get(`/journals/${posted.id}`)).status, 404);
    assert.equal((await s.get(`/journals?entityId=${ids.usd}`)).status, 404);
    assert.equal((await s.get(`/periods?entityId=${ids.usd}`)).status, 404);
    assert.equal((await s.get(`/reports/trial-balance?entityId=${ids.usd}&periodId=${period['2026-03']}`)).status, 404);
    assert.equal((await s.get(`/reports/dashboard?entityId=${ids.usd}&periodId=${period['2026-03']}`)).status, 404);
    assert.equal(
      (await s.get(`/ledger?entityId=${ids.usd}&accountId=${acc.cash}&from=2026-01-01&to=2026-12-31`)).status, 404,
    );
    const context = (await s.get('/context')).body;
    assert.deepEqual(context.entities.map((e: any) => e.id), [ids.foreign]);
  });

  it('refuses writes against another tenant', async () => {
    const created = await sessions.maker.post('/journals', journal());
    assert.equal((await sessions.stranger.post(`/journals/${created.body.id}/approve`)).status, 404);
    assert.equal((await sessions.stranger.post(`/periods/${period['2026-01']}/close`)).status, 404);
    await db.run('DELETE FROM journal_lines WHERE journal_id = ?', [created.body.id]);
    await db.run('DELETE FROM journals WHERE id = ?', [created.body.id]);
  });

  it("refuses another tenant's account on a journal line", async () => {
    const res = await sessions.maker.post('/journals', journal({
      lines: [
        { accountId: acc.foreign, currency: 'USD', debit: '1' },
        { accountId: acc.revenue, currency: 'USD', credit: '1' },
      ],
    }));
    assert.equal(res.status, 422);
  });
});

describe('entity access', () => {
  it('limits a restricted user to their entities on every path', async () => {
    await addUser(ids.tenant, 'scoped', 'CONTROLLER', { allEntities: false, entityIds: [ids.jpy] });
    const s = sessions.scoped;
    const context = (await s.get('/context')).body;
    assert.deepEqual(context.entities.map((e: any) => e.id), [ids.jpy]);
    assert.equal((await s.get(`/periods?entityId=${ids.usd}`)).status, 404);
    assert.equal((await s.get(`/journals?entityId=${ids.usd}`)).status, 404);
    assert.equal((await s.get(`/reports/balance-sheet?entityId=${ids.usd}&periodId=${period['2026-03']}`)).status, 404);
    assert.equal((await s.post('/journals', journal())).status, 404);
    assert.equal((await s.post(`/periods/${period['2026-01']}/close`)).status, 404);
    const posted = await postedJournal();
    assert.equal((await s.get(`/journals/${posted.id}`)).status, 404);
    assert.equal((await s.post(`/journals/${posted.id}/reverse`, { journalDate: '2026-03-20', reason: 'x' })).status, 404);
    assert.equal((await s.get(`/periods?entityId=${ids.jpy}`)).status, 200);
  });

  it('applies access changes immediately', async () => {
    const [row] = await db.query(`SELECT id FROM users WHERE email = 'scoped@test.example'`);
    await sessions.admin.patch(`/users/${row.id}`, { entityIds: [ids.usd, ids.jpy] });
    assert.equal((await sessions.scoped.get(`/periods?entityId=${ids.usd}`)).status, 200);
  });
});

describe('journal controls', () => {
  it('refuses an unbalanced journal', async () => {
    const res = await sessions.maker.post('/journals', journal({
      lines: [
        { accountId: acc.cash, currency: 'USD', debit: '100.00' },
        { accountId: acc.revenue, currency: 'USD', credit: '99.99' },
      ],
    }));
    assert.equal(res.status, 422);
    assert.equal(res.body.errors[0].code, 'UNBALANCED');
  });

  it('previews totals from the engine', async () => {
    const res = await sessions.maker.post('/journals/preview', {
      entityId: ids.usd,
      lines: [
        { accountId: '', currency: 'USD', debit: '0.1' },
        { accountId: '', currency: 'USD', debit: '0.2' },
        { accountId: '', currency: 'USD', credit: '0.3' },
      ],
    });
    assert.equal(res.body.balanced, true);
    assert.equal(res.body.total_debit, '0.3000');
  });

  it('enforces maker-checker', async () => {
    await addUser(ids.tenant, 'senior', 'CONTROLLER');
    const created = await sessions.senior.post('/journals', journal());
    await sessions.senior.post(`/journals/${created.body.id}/submit`);
    const res = await sessions.senior.post(`/journals/${created.body.id}/approve`);
    assert.equal(res.status, 403);
    await sessions.checker.post(`/journals/${created.body.id}/reject`, { reason: 'test cleanup' });
  });

  it('blocks maker-checker at the database even if the service is bypassed', async () => {
    const created = await sessions.maker.post('/journals', journal());
    await assert.rejects(
      db.run('UPDATE journals SET approved_by = created_by WHERE id = ?', [created.body.id]),
    );
  });

  it('walks the lifecycle and assigns numbers only at posting', async () => {
    const created = await sessions.maker.post('/journals', journal());
    assert.equal(created.body.status, 'DRAFT');
    assert.equal(created.body.number, null);
    const id = created.body.id;

    assert.equal((await sessions.checker.post(`/journals/${id}/post`)).status, 409);
    assert.equal((await sessions.checker.post(`/journals/${id}/approve`)).status, 409);
    await sessions.maker.post(`/journals/${id}/submit`);
    assert.equal((await sessions.maker.patch(`/journals/${id}`, journal())).status, 409);
    await sessions.checker.post(`/journals/${id}/approve`);
    const posted = await sessions.checker.post(`/journals/${id}/post`);
    assert.match(posted.body.number, /^JE-\d{6}$/);
    assert.deepEqual(
      posted.body.history.map((h: any) => h.action),
      ['journal.created', 'journal.submitted', 'journal.approved', 'journal.posted'],
    );
  });

  it('lets only one of two concurrent approvals win', async () => {
    const created = await sessions.maker.post('/journals', journal());
    const id = created.body.id;
    await sessions.maker.post(`/journals/${id}/submit`);
    const second = new Session();
    second.cookie = sessions.checker.cookie;
    const results = await Promise.all([sessions.checker.post(`/journals/${id}/approve`), second.post(`/journals/${id}/approve`)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    await sessions.checker.post(`/journals/${id}/post`);
  });

  it('assigns unique, gapless numbers under concurrent posting', async () => {
    const before = await db.query(`SELECT next_journal_number AS n FROM legal_entities WHERE id = ?`, [ids.usd]);
    const pending = [];
    for (let i = 0; i < 12; i++) pending.push(await approvedJournal());
    const results = await Promise.all(pending.map((id) => sessions.checker.post(`/journals/${id}/post`)));
    assert.deepEqual([...new Set(results.map((r) => r.status))], [200]);
    const numbers = results.map((r) => Number(r.body.number.slice(3))).sort((a, b) => a - b);
    const first = Number(before[0].n);
    assert.deepEqual(numbers, Array.from({ length: 12 }, (_, i) => first + i));
  });

  it('lets a rejected journal be corrected and resubmitted', async () => {
    const created = await sessions.maker.post('/journals', journal());
    const id = created.body.id;
    await sessions.maker.post(`/journals/${id}/submit`);
    const rejected = await sessions.checker.post(`/journals/${id}/reject`, { reason: 'Wrong date' });
    assert.equal(rejected.body.status, 'REJECTED');
    const edited = await sessions.maker.patch(`/journals/${id}`, journal({ journalDate: '2026-03-16' }));
    assert.equal(edited.body.status, 'DRAFT');
    assert.equal(edited.body.rejection_reason, null);
  });

  it('makes posted journals immutable at the database', async () => {
    const posted = await postedJournal();
    await assert.rejects(db.run(`UPDATE journals SET narration = 'x' WHERE id = ?`, [posted.id]), /immutable/);
    await assert.rejects(db.run(`UPDATE journal_lines SET base_debit = '1.0000' WHERE journal_id = ?`, [posted.id]), /locked/);
    await assert.rejects(db.run('DELETE FROM journal_lines WHERE journal_id = ?', [posted.id]), /locked/);
    await assert.rejects(db.run('DELETE FROM journals WHERE id = ?', [posted.id]), /cannot be deleted/);
    await assert.rejects(
      db.run(
        `INSERT INTO journal_lines (id, tenant_id, journal_id, line_no, account_id, txn_currency) VALUES ('x', ?, ?, 99, ?, 'USD')`,
        [ids.tenant, posted.id, acc.cash],
      ),
      /immutable/,
    );
  });

  it('blocks an unbalanced posting at the database even if the service is bypassed', async () => {
    const created = await sessions.maker.post('/journals', journal());
    const id = created.body.id;
    await db.run(`UPDATE journal_lines SET base_debit = '999.0000' WHERE journal_id = ? AND line_no = 1`, [id]);
    await db.run(`UPDATE journals SET status = 'APPROVED' WHERE id = ?`, [id]);
    await assert.rejects(db.run(`UPDATE journals SET status = 'POSTED' WHERE id = ?`, [id]), /unbalanced/);
    await db.run(`UPDATE journals SET status = 'DRAFT' WHERE id = ?`, [id]);
    await db.run('DELETE FROM journal_lines WHERE journal_id = ?', [id]);
    await db.run('DELETE FROM journals WHERE id = ?', [id]);
  });

  it('keeps the audit log append-only', async () => {
    await assert.rejects(db.run(`UPDATE audit_log SET action = 'x'`), /append-only/);
    await assert.rejects(db.run('DELETE FROM audit_log'), /append-only/);
  });

  it('reverses with an offsetting posted journal and never deletes', async () => {
    const tb = () => sessions.checker.get(`/reports/trial-balance?entityId=${ids.usd}&periodId=${period['2026-03']}`);
    const before = (await tb()).body;
    const posted = await postedJournal({}, '250.00');
    assert.equal((await sessions.maker.post(`/journals/${posted.id}/reverse`, { journalDate: '2026-03-20', reason: 'x' })).status, 403);
    const reversal = await sessions.checker.post(`/journals/${posted.id}/reverse`, { journalDate: '2026-03-20', reason: 'Booked twice' });
    assert.equal(reversal.status, 200, JSON.stringify(reversal.body));
    assert.equal(reversal.body.status, 'POSTED');
    assert.equal(reversal.body.reversal_of_id, posted.id);
    assert.equal(reversal.body.lines[0].base_credit, posted.lines[0].base_debit);
    assert.equal((await sessions.checker.get(`/journals/${posted.id}`)).body.status, 'REVERSED');
    assert.equal((await sessions.checker.post(`/journals/${posted.id}/reverse`, { journalDate: '2026-03-20', reason: 'y' })).status, 409);

    const after = (await tb()).body;
    const closing = (t: any, code: string) => t.rows.find((r: any) => r.code === code)?.closing_debit;
    assert.equal(closing(after, 'cash'), closing(before, 'cash'));
    assert.equal(after.balanced, true);
  });

  it('handles foreign currency with functional-currency rounding', async () => {
    const created = await sessions.maker.post('/journals', {
      entityId: ids.jpy,
      journalDate: '2026-05-10',
      narration: 'EUR sale',
      lines: [
        { accountId: acc.cash, currency: 'EUR', debit: '10.55', exchangeRate: '150.127' },
        { accountId: acc.revenue, currency: 'JPY', credit: '1584' },
      ],
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.lines[0].base_debit, '1584.0000');
  });

  it('requires a rate of one for functional-currency lines', async () => {
    const res = await sessions.maker.post('/journals', journal({
      lines: [
        { accountId: acc.cash, currency: 'USD', debit: '1', exchangeRate: '2' },
        { accountId: acc.revenue, currency: 'USD', credit: '1' },
      ],
    }));
    assert.equal(res.status, 422);
  });
});

describe('dimensions and exchange rates', () => {
  let cc: string;
  let cc2: string;

  before(async () => {
    cc = (await sessions.checker.post('/dimensions', { typeCode: 'COST_CENTRE', code: 'CC1', name: 'One' })).body.id;
    cc2 = (await sessions.checker.post('/dimensions', { typeCode: 'COST_CENTRE', code: 'CC2', name: 'Two' })).body.id;
  });

  const tagged = (ids: string[]) => journal({
    journalDate: '2026-04-10',
    lines: [
      { accountId: acc.rent, currency: 'USD', debit: '40.00', dimensionIds: ids },
      { accountId: acc.cash, currency: 'USD', credit: '40.00' },
    ],
  });

  it('rejects duplicates and one value per type', async () => {
    assert.equal((await sessions.checker.post('/dimensions', { typeCode: 'COST_CENTRE', code: 'CC1', name: 'Again' })).status, 409);
    assert.equal((await sessions.maker.post('/journals', tagged([cc, cc2]))).status, 422);
    assert.equal((await sessions.maker.post('/journals', tagged(['missing']))).status, 422);
  });

  it('filters the ledger by dimension and carries tags through reversal', async () => {
    const posted = await postedJournal(tagged([cc]));
    assert.equal(posted.lines[0].dimensions[0].code, 'CC1');
    const url = (dim: string) => `/ledger?entityId=${ids.usd}&accountId=${acc.rent}&from=2026-04-01&to=2026-04-30&dimensionId=${dim}`;
    assert.equal((await sessions.auditor.get(url(cc))).body.total, 1);
    assert.equal((await sessions.auditor.get(url(cc2))).body.total, 0);
    const reversal = await sessions.checker.post(`/journals/${posted.id}/reverse`, { journalDate: '2026-04-11', reason: 'x' });
    assert.equal(reversal.body.lines[0].dimensions[0].code, 'CC1');
  });

  it('locks dimension tags on posted lines at the database', async () => {
    const posted = await postedJournal(tagged([cc]));
    await assert.rejects(db.run('DELETE FROM journal_line_dimensions WHERE line_id = ?', [posted.lines[0].id]), /locked/);
    await assert.rejects(db.run('UPDATE journal_line_dimensions SET dimension_id = ? WHERE line_id = ?', [cc2, posted.lines[0].id]), /locked/);
  });

  it('replaces tags when a draft is edited', async () => {
    const created = await sessions.maker.post('/journals', tagged([cc]));
    const edited = await sessions.maker.patch(`/journals/${created.body.id}`, tagged([cc2]));
    assert.deepEqual(edited.body.lines[0].dimensions.map((d: any) => d.code), ['CC2']);
  });

  it('looks up the latest rate on or before a date', async () => {
    const save = (rateDate: string, rate: string) =>
      sessions.checker.post('/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'USD', rateDate, rate });
    assert.equal((await save('2026-02-01', '1.0800000000')).status, 201);
    await save('2026-03-01', '1.0900000000');
    await save('2026-03-01', '1.0950000000');
    const lookup = (date: string) => sessions.maker.get(`/exchange-rates/lookup?from=EUR&to=USD&date=${date}`);
    assert.equal((await lookup('2026-03-15')).body.rate, '1.0950000000');
    assert.equal((await lookup('2026-02-15')).body.rate, '1.0800000000');
    assert.equal((await lookup('2026-01-01')).body, null);
    assert.equal((await sessions.maker.post('/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'USD', rateDate: '2026-03-01', rate: '1' })).status, 403);
  });
});

describe('administration', () => {
  it('creates an organisation through onboarding with its accounts and periods', async () => {
    const owner = new Session();
    const res = await owner.post('/onboarding', {
      organisation: 'New Co', adminName: 'Owner', email: 'owner@test.example', password: PASSWORD,
      name: 'New Co Ltd', jurisdictionCode: 'GB', functionalCurrency: 'GBP', fiscalYearStartMonth: 4, standardCode: 'UK_GAAP',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const context = (await owner.get('/context')).body;
    assert.equal(context.tenant.name, 'New Co');
    assert.equal(context.entities[0].accounting_standard, 'UK GAAP (FRS 102)');
    assert.ok((await owner.get('/accounts')).body.length >= 18);
    const periods = (await owner.get(`/periods?entityId=${context.entities[0].id}`)).body;
    assert.equal(periods.length, 12);
    assert.equal(periods.at(-1).start_date.slice(5), '04-01');
  });

  it('rejects weak passwords and duplicate emails at onboarding', async () => {
    const body = {
      organisation: 'X', adminName: 'X', email: 'owner@test.example', password: PASSWORD,
      name: 'X', jurisdictionCode: 'GB', functionalCurrency: 'GBP', fiscalYearStartMonth: 1, standardCode: 'IFRS',
    };
    assert.equal((await new Session().post('/onboarding', body)).status, 409);
    assert.equal((await new Session().post('/onboarding', { ...body, email: 'y@test.example', password: 'short' })).status, 422);
    assert.equal((await new Session().post('/onboarding', { ...body, email: 'z@test.example', functionalCurrency: 'ZZZ' })).status, 422);
  });

  it('honours the sign-up setting', async () => {
    await db.run(`UPDATE platform_settings SET value = '0' WHERE setting_key = 'signup_enabled'`);
    assert.equal((await new Session().post('/onboarding', {})).status, 403);
    await db.run(`UPDATE platform_settings SET value = '1' WHERE setting_key = 'signup_enabled'`);
  });

  it('creates entities with periods from their own fiscal year', async () => {
    const res = await sessions.admin.post('/entities', {
      name: 'Gulf', jurisdictionCode: 'AE', functionalCurrency: 'AED', fiscalYearStartMonth: 7, standardCode: 'IFRS',
    });
    assert.equal(res.status, 201);
    const periods = (await sessions.admin.get(`/periods?entityId=${res.body.id}`)).body;
    assert.equal(periods.length, 12);
    assert.equal(periods.at(-1).start_date.slice(5), '07-01');
    assert.equal((await sessions.maker.post('/entities', {})).status, 403);
  });

  it('stops admins locking themselves out and never returns password hashes', async () => {
    const [row] = await db.query(`SELECT id FROM users WHERE email = 'admin@test.example'`);
    assert.equal((await sessions.admin.patch(`/users/${row.id}`, { isActive: false })).status, 403);
    assert.equal((await sessions.admin.patch(`/users/${row.id}`, { roles: ['AUDITOR'] })).status, 403);
    assert.ok(!JSON.stringify((await sessions.admin.get('/users')).body).includes('scrypt'));
  });

  it('blocks reclassifying accounts with posted history', async () => {
    assert.equal((await sessions.checker.patch(`/accounts/${acc.cash}`, { subtype: 'RECEIVABLES', cashFlowTag: 'OPERATING' })).status, 409);
    assert.equal((await sessions.checker.patch(`/accounts/${acc.cash}`, { name: 'Bank' })).status, 200);
    await sessions.checker.patch(`/accounts/${acc.rent}`, { isActive: false });
    const res = await sessions.maker.post('/journals', journal({
      lines: [{ accountId: acc.rent, currency: 'USD', debit: '1' }, { accountId: acc.cash, currency: 'USD', credit: '1' }],
    }));
    assert.equal(res.status, 422);
    await sessions.checker.patch(`/accounts/${acc.rent}`, { isActive: true });
  });
});

describe('dynamic configuration', () => {
  const scope = () => `entityId=${ids.usd}&periodId=${period['2026-03']}`;

  it('builds navigation from the database and filters it by permission', async () => {
    const routes = async (s: Session) => (await s.get('/context')).body.modules.map((m: any) => m.route).filter(Boolean);
    assert.ok((await routes(sessions.admin)).includes('/administration/users'));
    assert.ok(!(await routes(sessions.maker)).includes('/administration/users'));
    await db.run(`INSERT INTO modules (code, parent_code, label, route, sort_order) VALUES ('test-mod', 'dashboard', 'Test', '/test', 99)`);
    assert.ok((await routes(sessions.maker)).includes('/test'));
    await db.run(`DELETE FROM modules WHERE code = 'test-mod'`);
  });

  it('takes statement labels and order from the database', async () => {
    await db.run(`UPDATE statement_lines SET label = 'Turnover' WHERE statement = 'PL' AND line_key = 'REVENUE'`);
    const res = (await sessions.auditor.get(`/reports/income-statement?${scope()}`)).body;
    assert.equal(res.rows.find((r: any) => r.key === 'REVENUE').label, 'Turnover');
    await db.run(`UPDATE statement_lines SET label = 'Revenue' WHERE statement = 'PL' AND line_key = 'REVENUE'`);
  });

  it('marks primary KPIs per role and reads formulas from the database', async () => {
    const primary = async (s: Session) => (await s.get(`/reports/dashboard?${scope()}`)).body.kpis.filter((k: any) => k.is_primary).map((k: any) => k.key);
    await addUser(ids.tenant, 'chief', 'CFO');
    assert.ok((await primary(sessions.chief)).includes('debt_to_equity'));
    assert.ok(!(await primary(sessions.maker)).includes('debt_to_equity'));
  });

  it('applies observation thresholds from the database', async () => {
    await db.run('UPDATE observation_rules SET threshold_pct = 99999');
    const res = (await sessions.auditor.get(`/reports/dashboard?${scope()}`)).body;
    assert.deepEqual(res.observations.filter((o: any) => o.title.includes('rose')), []);
    await db.run('UPDATE observation_rules SET threshold_pct = 5 WHERE id <> 4');
  });
});

describe('receivables, payables and banking', () => {
  const entityId = ids.usd;
  let customer: string;
  let vendor: string;
  let bank: string;
  let eurBank: string;

  const document = (over: Record<string, unknown> = {}, amount = '100.00') => ({
    entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: '2026-10-05', narration: 'Goods',
    currency: 'USD', lines: [{ accountId: acc.sales, unitPrice: amount }], ...over,
  });
  const payment = (allocations: { documentId: string; amount: string }[], amount: string, over: Record<string, unknown> = {}) => ({
    entityId, ledger: 'AR', partyId: customer, bankAccountId: bank, paymentDate: '2026-10-10', currency: 'USD', amount, allocations, ...over,
  });
  const approveAndPost = async (journalId: string) => {
    const approved = await sessions.checker.post(`/journals/${journalId}/approve`);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const posted = await sessions.checker.post(`/journals/${journalId}/post`);
    assert.equal(posted.status, 200, JSON.stringify(posted.body));
  };
  const postedDocument = async (over: Record<string, unknown> = {}, amount = '100.00') => {
    const created = await sessions.maker.post('/subledger/documents', document(over, amount));
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const submitted = await sessions.maker.post(`/subledger/documents/${created.body.id}/submit`);
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    await approveAndPost(submitted.body.journal_id);
    return (await sessions.maker.get(`/subledger/documents/${created.body.id}`)).body;
  };
  const postedPayment = async (body: Record<string, unknown>) => {
    const created = await sessions.maker.post('/subledger/payments', body);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const submitted = await sessions.maker.post(`/subledger/payments/${created.body.id}/submit`);
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    await approveAndPost(submitted.body.journal_id);
    return (await sessions.maker.get(`/subledger/payments/${created.body.id}`)).body;
  };
  const reconciled = async (ledger: string) => {
    const res = await sessions.auditor.get(`/subledger/${ledger}/reconciliation?entityId=${entityId}&asOf=2026-12-31`);
    assert.equal(res.body.reconciled, true, JSON.stringify(res.body));
  };

  before(async () => {
    await addAccount('ar', 'RECEIVABLES');
    await addAccount('ap', 'PAYABLES');
    await addAccount('fx', 'OTHER_INCOME');
    await addAccount('sales', 'REVENUE');
    await addAccount('bank', 'CASH', 'CASH');
    await addAccount('eurbank', 'CASH', 'CASH');
    for (const [role, code] of [['AR_CONTROL', 'ar'], ['AP_CONTROL', 'ap'], ['FX_GAIN_LOSS', 'fx']]) {
      await db.run('INSERT INTO control_accounts (tenant_id, role_code, account_id) VALUES (?, ?, ?)', [ids.tenant, role, acc[code]]);
    }
    customer = (await sessions.maker.post('/subledger/ar/parties', { code: 'C1', name: 'Customer One', currency: 'USD', paymentTermsDays: 15 })).body.id;
    vendor = (await sessions.maker.post('/subledger/ap/parties', { code: 'V1', name: 'Vendor One', currency: 'EUR' })).body.id;
    bank = (await sessions.maker.post('/bank-accounts', { entityId, accountId: acc.bank, name: 'Main', currency: 'USD', openingBalance: '0' })).body.id;
    eurBank = (await sessions.maker.post('/bank-accounts', { entityId, accountId: acc.eurbank, name: 'Euro', currency: 'EUR' })).body.id;
  });

  it('keeps control accounts out of manual journals', async () => {
    const res = await sessions.maker.post('/journals', journal({
      lines: [{ accountId: acc.ar, currency: 'USD', debit: '1' }, { accountId: acc.cash, currency: 'USD', credit: '1' }],
    }));
    assert.equal(res.status, 422);
    assert.match(res.body.message, /control account/);
  });

  it('refuses a duplicate party and a document type from the other ledger', async () => {
    assert.equal((await sessions.maker.post('/subledger/ar/parties', { code: 'C1', name: 'Again', currency: 'USD' })).status, 409);
    assert.equal((await sessions.maker.post('/subledger/documents', document({ typeCode: 'PURCHASE_BILL' }))).status, 422);
    assert.equal((await sessions.maker.post('/subledger/documents', document({ typeCode: 'CUSTOMER_ON_ACCOUNT' }))).status, 422);
  });

  it('posts an invoice only through journal approval, and numbers it then', async () => {
    const created = await sessions.maker.post('/subledger/documents', document({}, '250.00'));
    assert.equal(created.body.due_date, '2026-10-20');
    assert.equal(created.body.number, null);
    const submitted = await sessions.maker.post(`/subledger/documents/${created.body.id}/submit`);
    assert.equal(submitted.body.status, 'SUBMITTED');
    assert.equal((await sessions.maker.post(`/journals/${submitted.body.journal_id}/approve`)).status, 403);
    await approveAndPost(submitted.body.journal_id);
    const posted = (await sessions.maker.get(`/subledger/documents/${created.body.id}`)).body;
    assert.equal(posted.status, 'POSTED');
    assert.match(posted.number, /^INV-\d{6}$/);
    const entry = (await sessions.maker.get(`/journals/${posted.journal_id}`)).body;
    assert.equal(entry.source, 'AR');
    assert.equal(entry.lines.find((l: any) => l.account_id === acc.ar).base_debit, '250.0000');
    await reconciled('AR');
  });

  it('sends a rejected document back for correction and clears its journal', async () => {
    const created = await sessions.maker.post('/subledger/documents', document());
    const submitted = await sessions.maker.post(`/subledger/documents/${created.body.id}/submit`);
    assert.equal((await sessions.maker.patch(`/journals/${submitted.body.journal_id}`, journal())).status, 409);
    await sessions.checker.post(`/journals/${submitted.body.journal_id}/reject`, { reason: 'Wrong customer' });
    assert.equal((await sessions.maker.get(`/subledger/documents/${created.body.id}`)).body.status, 'REJECTED');
    const edited = await sessions.maker.patch(`/subledger/documents/${created.body.id}`, document({}, '120.00'));
    assert.equal(edited.body.status, 'DRAFT');
    assert.equal(edited.body.total, '120.0000');
    assert.equal((await sessions.checker.get(`/journals/${submitted.body.journal_id}`)).status, 404);
    assert.equal((await sessions.maker.req('DELETE', `/subledger/documents/${created.body.id}`)).status, 200);
  });

  it('settles in parts, ages what is left, and stays reconciled', async () => {
    const invoice = await postedDocument({}, '300.00');
    const first = await postedPayment(payment([{ documentId: invoice.id, amount: '100.00' }], '100.00'));
    assert.match(first.number, /^RCT-\d{6}$/);
    const open = (await sessions.maker.get(`/subledger/ar/open-items?entityId=${entityId}&partyId=${customer}&currency=USD`)).body;
    assert.equal(open.find((o: any) => o.id === invoice.id).outstanding, '200.0000');
    await reconciled('AR');
    const aging = (await sessions.auditor.get(`/subledger/ar/aging?entityId=${entityId}&asOf=2026-11-15`)).body;
    const item = aging.items.find((i: any) => i.document_id === invoice.id);
    assert.equal(item.base_outstanding, '200.0000');
    assert.equal(item.bucket, '1–30 days');
    await postedPayment(payment([{ documentId: invoice.id, amount: '200.00' }], '200.00'));
    const after = (await sessions.auditor.get(`/subledger/ar/aging?entityId=${entityId}&asOf=2026-11-15`)).body;
    assert.equal(after.items.find((i: any) => i.document_id === invoice.id), undefined);
    await reconciled('AR');
  });

  it('refuses over-allocation, including two payments racing for one balance', async () => {
    const invoice = await postedDocument({}, '50.00');
    assert.equal((await sessions.maker.post('/subledger/payments', payment([{ documentId: invoice.id, amount: '60.00' }], '60.00'))).status, 422);
    const a = await sessions.maker.post('/subledger/payments', payment([{ documentId: invoice.id, amount: '50.00' }], '50.00'));
    const b = await sessions.maker.post('/subledger/payments', payment([{ documentId: invoice.id, amount: '50.00' }], '50.00'));
    assert.equal((await sessions.maker.post(`/subledger/payments/${a.body.id}/submit`)).status, 200);
    assert.equal((await sessions.maker.post(`/subledger/payments/${b.body.id}/submit`)).status, 422);
    await approveAndPost((await sessions.maker.get(`/subledger/payments/${a.body.id}`)).body.journal_id);
    await reconciled('AR');
  });

  it('keeps unapplied cash and applies it to a later invoice', async () => {
    const receipt = await postedPayment(payment([], '75.00'));
    assert.equal(receipt.unapplied, '75.0000');
    const open = (await sessions.maker.get(`/subledger/ar/open-items?entityId=${entityId}&partyId=${customer}&currency=USD`)).body;
    const credit = open.find((o: any) => o.type_label === 'Unapplied receipt');
    assert.equal(credit.outstanding, '75.0000');
    await reconciled('AR');
    const invoice = await postedDocument({}, '75.00');
    await postedPayment(payment([{ documentId: invoice.id, amount: '75.00' }, { documentId: credit.id, amount: '75.00' }], '0', { bankAccountId: null }));
    const later = (await sessions.maker.get(`/subledger/ar/open-items?entityId=${entityId}&partyId=${customer}&currency=USD`)).body;
    assert.equal(later.find((o: any) => o.id === credit.id), undefined);
    await reconciled('AR');
  });

  it('nets a credit note against an invoice without cash', async () => {
    const invoice = await postedDocument({}, '40.00');
    const note = await postedDocument({ typeCode: 'SALES_CREDIT_NOTE' }, '40.00');
    assert.match(note.number, /^CN-/);
    const entry = (await sessions.maker.get(`/journals/${note.journal_id}`)).body;
    assert.equal(entry.lines.find((l: any) => l.account_id === acc.ar).base_credit, '40.0000');
    await postedPayment(payment([{ documentId: invoice.id, amount: '40.00' }, { documentId: note.id, amount: '40.00' }], '0', { bankAccountId: null }));
    await reconciled('AR');
  });

  it('books exchange differences on foreign settlement and still ties to control', async () => {
    const eurCustomer = (await sessions.maker.post('/subledger/ar/parties', { code: 'C2', name: 'Euro Customer', currency: 'EUR' })).body.id;
    const invoice = await postedDocument({ partyId: eurCustomer, currency: 'EUR', exchangeRate: '1.10' }, '100.00');
    assert.equal(invoice.base_total, '110.0000');
    const receipt = await postedPayment(payment([{ documentId: invoice.id, amount: '100.00' }], '100.00', {
      partyId: eurCustomer, bankAccountId: eurBank, currency: 'EUR', exchangeRate: '1.20',
    }));
    const entry = (await sessions.maker.get(`/journals/${receipt.journal_id}`)).body;
    assert.equal(entry.lines.find((l: any) => l.account_id === acc.fx).base_credit, '10.0000');
    assert.equal(entry.lines.find((l: any) => l.account_id === acc.eurbank).base_debit, '120.0000');
    await reconciled('AR');

    const bill = await postedDocument({ partyId: vendor, typeCode: 'PURCHASE_BILL', currency: 'EUR', exchangeRate: '1.10' }, '100.00');
    const paid = await postedPayment(payment([{ documentId: bill.id, amount: '100.00' }], '100.00', {
      ledger: 'AP', partyId: vendor, bankAccountId: eurBank, currency: 'EUR', exchangeRate: '1.20',
    }));
    const apEntry = (await sessions.maker.get(`/journals/${paid.journal_id}`)).body;
    assert.equal(apEntry.lines.find((l: any) => l.account_id === acc.fx).base_debit, '10.0000');
    assert.equal(apEntry.lines.find((l: any) => l.account_id === acc.ap).base_debit, '110.0000');
    await reconciled('AP');
  });

  it('requires matching currency for allocations and bank accounts', async () => {
    const invoice = await postedDocument({}, '10.00');
    assert.equal((await sessions.maker.post('/subledger/payments', payment([{ documentId: invoice.id, amount: '10.00' }], '10.00', {
      bankAccountId: eurBank, currency: 'EUR', exchangeRate: '1.1',
    }))).status, 422);
    assert.equal((await sessions.maker.post('/subledger/payments', payment([], '10.00', { bankAccountId: eurBank }))).status, 422);
    assert.equal((await sessions.maker.post('/subledger/payments', payment([], '10.00', { bankAccountId: null }))).status, 422);
  });

  it('voids through reversal in the right order', async () => {
    const invoice = await postedDocument({}, '60.00');
    const receipt = await postedPayment(payment([{ documentId: invoice.id, amount: '60.00' }], '60.00'));
    const blocked = await sessions.checker.post(`/journals/${invoice.journal_id}/reverse`, { journalDate: '2026-10-11', reason: 'x' });
    assert.equal(blocked.status, 409);
    assert.equal((await sessions.checker.post(`/journals/${receipt.journal_id}/reverse`, { journalDate: '2026-10-11', reason: 'Bounced' })).status, 200);
    assert.equal((await sessions.maker.get(`/subledger/payments/${receipt.id}`)).body.status, 'VOID');
    assert.equal((await sessions.checker.post(`/journals/${invoice.journal_id}/reverse`, { journalDate: '2026-10-11', reason: 'x' })).status, 200);
    assert.equal((await sessions.maker.get(`/subledger/documents/${invoice.id}`)).body.status, 'VOID');
    await reconciled('AR');
  });

  it('locks posted documents and payments at the database', async () => {
    const invoice = await postedDocument();
    await assert.rejects(db.run(`UPDATE documents SET total = '1.0000' WHERE id = ?`, [invoice.id]), /immutable/);
    await assert.rejects(db.run('DELETE FROM document_lines WHERE document_id = ?', [invoice.id]), /locked/);
    await assert.rejects(db.run('DELETE FROM documents WHERE id = ?', [invoice.id]), /cannot be deleted/);
    const receipt = await postedPayment(payment([{ documentId: invoice.id, amount: '100.00' }], '100.00'));
    await assert.rejects(db.run(`UPDATE payments SET amount = '1.0000' WHERE id = ?`, [receipt.id]), /immutable/);
    await assert.rejects(db.run('DELETE FROM payment_allocations WHERE payment_id = ?', [receipt.id]), /locked/);
  });

  it('enforces credit limits at submission', async () => {
    const limited = (await sessions.maker.post('/subledger/ar/parties', { code: 'C3', name: 'Limited', currency: 'USD' })).body.id;
    await sessions.maker.post(`/subledger/parties/${limited}/credit-limit`, { entityId, creditLimit: '100' });
    await postedDocument({ partyId: limited }, '80.00');
    const created = await sessions.maker.post('/subledger/documents', document({ partyId: limited }, '30.00'));
    const res = await sessions.maker.post(`/subledger/documents/${created.body.id}/submit`);
    assert.equal(res.status, 422);
    assert.match(res.body.message, /credit limit/);
    // The limit belongs to its entity, so another entity is not bound by it.
    assert.equal((await sessions.maker.get(`/subledger/ar/parties?entityId=${ids.jpy}`)).body.find((p: any) => p.id === limited).credit_limit, null);
    const euro = await postedDocument({ partyId: limited, currency: 'EUR', exchangeRate: '0.1' }, '100.00');
    assert.equal(euro.base_total, '10.0000');
  });

  it('produces a party statement with a running balance', async () => {
    const party = (await sessions.maker.post('/subledger/ar/parties', { code: 'C4', name: 'Statement', currency: 'USD' })).body.id;
    const invoice = await postedDocument({ partyId: party, documentDate: '2026-09-05' }, '100.00');
    await postedPayment(payment([{ documentId: invoice.id, amount: '30.00' }], '30.00', { partyId: party, paymentDate: '2026-10-02' }));
    await postedDocument({ partyId: party, documentDate: '2026-10-03' }, '5.00');
    const res = (await sessions.auditor.get(`/subledger/parties/${party}/statement?entityId=${entityId}&from=2026-10-01&to=2026-10-31`)).body;
    assert.equal(res.opening_balance, '100.0000');
    assert.deepEqual(res.rows.map((r: any) => r.balance), ['70.0000', '75.0000']);
  });

  it('hides subledgers from other tenants and restricted users', async () => {
    const invoice = await postedDocument();
    assert.equal((await sessions.stranger.get(`/subledger/documents/${invoice.id}`)).status, 404);
    assert.equal((await sessions.stranger.get(`/subledger/ar/aging?entityId=${entityId}&asOf=2026-12-31`)).status, 404);
    assert.equal((await sessions.stranger.post('/subledger/documents', document())).status, 404);
    assert.equal((await sessions.stranger.get(`/bank-accounts/${bank}/reconciliation?asOf=2026-12-31`)).status, 404);
    await addUser(ids.tenant, 'jp-only', 'CONTROLLER', { allEntities: false, entityIds: [ids.jpy] });
    assert.equal((await sessions['jp-only'].get(`/subledger/documents/${invoice.id}`)).status, 404);
    assert.equal((await sessions['jp-only'].get(`/bank-accounts/${bank}/reconciliation?asOf=2026-12-31`)).status, 404);
    assert.deepEqual((await sessions['jp-only'].get('/subledger/ar/parties')).status, 200);
    assert.equal((await sessions.auditor.post('/subledger/documents', document())).status, 403);
  });

  it('imports statements idempotently, auto-matches, and reconciles', async () => {
    const start = (await sessions.maker.get(`/bank-accounts/${bank}/reconciliation?asOf=2026-10-31`)).body;
    const receipt = await postedDocument({}, '500.00').then((d) => postedPayment(payment([{ documentId: d.id, amount: '500.00' }], '500.00', { paymentDate: '2026-10-20' })));
    const entry = (await sessions.maker.get(`/journals/${receipt.journal_id}`)).body;
    const lines = [
      { date: '2026-10-21', description: 'Receipt', amount: '500.00' },
      { date: '2026-10-22', description: 'Bank charge', amount: '-12.50' },
      { date: '2026-10-22', description: 'Bank charge', amount: '-12.50' },
    ];
    assert.deepEqual((await sessions.maker.post(`/bank-accounts/${bank}/statement`, { lines })).body, { imported: 3, skipped: 0 });
    assert.deepEqual((await sessions.maker.post(`/bank-accounts/${bank}/statement`, { lines })).body, { imported: 0, skipped: 3 });

    const matched = await sessions.maker.post(`/bank-accounts/${bank}/auto-match`, { asOf: '2026-10-31' });
    assert.ok(matched.body.matched >= 1);
    const after = (await sessions.maker.get(`/bank-accounts/${bank}/reconciliation?asOf=2026-10-31`)).body;
    const line = after.statement_lines.find((l: any) => l.description === 'Receipt');
    assert.equal(line.matched_line_id, entry.lines.find((l: any) => l.account_id === acc.bank).id);
    assert.ok(Number(start.summary.book_balance) < Number(after.summary.book_balance));

    const blocked = await sessions.checker.post(`/journals/${receipt.journal_id}/reverse`, { journalDate: '2026-10-25', reason: 'x' });
    assert.equal(blocked.status, 409);
  });

  it('books a bank charge through approval and matches it on posting', async () => {
    const before = (await sessions.maker.get(`/bank-accounts/${bank}/reconciliation?asOf=2026-10-31`)).body;
    const charge = before.statement_lines.find((l: any) => l.description === 'Bank charge' && !l.matched_line_id);
    const pending = await sessions.maker.post(`/bank-lines/${charge.id}/journal`, { accountId: acc.rent, narration: 'Bank charge' });
    assert.equal(pending.status, 200, JSON.stringify(pending.body));
    assert.equal(pending.body.status, 'PENDING_APPROVAL');
    assert.equal((await sessions.maker.post(`/bank-lines/${charge.id}/journal`, { accountId: acc.rent, narration: 'Again' })).status, 409);
    await approveAndPost(pending.body.id);
    const after = (await sessions.maker.get(`/bank-accounts/${bank}/reconciliation?asOf=2026-10-31`)).body;
    assert.ok(after.statement_lines.find((l: any) => l.id === charge.id).matched_line_id);
  });

  it('matches by hand only on equal amounts, and can unmatch', async () => {
    const rec = (await sessions.maker.get(`/bank-accounts/${bank}/reconciliation?asOf=2026-10-31`)).body;
    const open = rec.statement_lines.find((l: any) => !l.matched_line_id);
    const wrong = rec.book_lines.find((b: any) => b.amount !== open.amount);
    assert.equal((await sessions.maker.post(`/bank-lines/${open.id}/match`, { journalLineId: wrong.id })).status, 422);
    const done = rec.statement_lines.find((l: any) => l.matched_line_id);
    assert.equal((await sessions.maker.post(`/bank-lines/${done.id}/unmatch`)).status, 200);
    assert.equal((await sessions.maker.post(`/bank-accounts/${bank}/auto-match`, { asOf: '2026-10-31' })).body.matched, 1);
  });

  it('keeps statement lines as bank records', async () => {
    const [line] = await db.query('SELECT id FROM bank_statement_lines LIMIT 1');
    await assert.rejects(db.run(`UPDATE bank_statement_lines SET amount = '1.0000' WHERE id = ?`, [line.id]), /cannot change/);
  });

  it('builds the sidebar and options for these modules from the database', async () => {
    const context = (await sessions.maker.get('/context')).body;
    assert.ok(context.modules.some((m: any) => m.route === '/accounting/receivables' || m.route === '/accounts/receivables'));
    assert.deepEqual(context.subledgers.map((l: any) => l.code), ['AR', 'AP']);
    assert.ok(context.documentTypes.some((t: any) => t.code === 'SALES_CREDIT_NOTE'));
  });
});

describe('tax and fixed assets', () => {
  const entityId = ids.usd;
  let customer: string;
  let vendor: string;
  let bank: string;
  let std: string;
  let stdRate: string;

  const approveAndPost = async (journalId: string) => {
    const approved = await sessions.checker.post(`/journals/${journalId}/approve`);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const posted = await sessions.checker.post(`/journals/${journalId}/post`);
    assert.equal(posted.status, 200, JSON.stringify(posted.body));
  };
  const taxedDocument = async (over: Record<string, unknown> = {}, price = '100.00') => {
    const created = await sessions.maker.post('/subledger/documents', {
      entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: '2026-11-10', narration: 'Taxed', currency: 'USD',
      lines: [{ accountId: acc.sales, unitPrice: price, taxCodeId: std }], ...over,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const submitted = await sessions.maker.post(`/subledger/documents/${created.body.id}/submit`);
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    await approveAndPost(submitted.body.journal_id);
    return (await sessions.maker.get(`/subledger/documents/${created.body.id}`)).body;
  };
  const glNet = async (account: string) => {
    const [row] = await db.query(
      `SELECT COALESCE(SUM(l.base_debit), 0) - COALESCE(SUM(l.base_credit), 0) AS net FROM journal_lines l JOIN journals j ON j.id = l.journal_id
       WHERE l.account_id = ? AND j.status IN ('POSTED','REVERSED')`, [account],
    );
    return row.net;
  };

  before(async () => {
    await addAccount('output', 'OTHER_CURRENT_LIABILITY');
    await addAccount('input', 'OTHER_CURRENT_ASSET');
    await addAccount('payable', 'OTHER_CURRENT_LIABILITY');
    await addAccount('disposal', 'OTHER_INCOME');
    for (const [role, code] of [['OUTPUT_TAX', 'output'], ['INPUT_TAX', 'input'], ['TAX_PAYABLE', 'payable'], ['ASSET_DISPOSAL', 'disposal']]) {
      await db.run('INSERT INTO control_accounts (tenant_id, role_code, account_id) VALUES (?, ?, ?)', [ids.tenant, role, acc[code]]);
    }
    customer = (await sessions.maker.get('/subledger/ar/parties')).body[0].id;
    vendor = (await sessions.maker.get('/subledger/ap/parties')).body[0].id;
    bank = (await sessions.maker.get(`/bank-accounts?entityId=${entityId}`)).body.find((b: any) => b.currency === 'USD').id;
    std = (await sessions.maker.post('/tax/codes', { jurisdictionCode: 'GB', taxType: 'VAT', code: 'T20', name: 'Test 20', authority: 'Test' })).body.id;
    stdRate = (await sessions.maker.post(`/tax/codes/${std}/rates`, { rate: '20', effectiveFrom: '2026-01-01' })).body.id;
    await addAccount('fa-cost', 'NON_CURRENT_ASSET', 'INVESTING');
    await addAccount('fa-acc', 'NON_CURRENT_ASSET', 'NON_CASH');
    await addAccount('fa-exp', 'DEPRECIATION', 'NON_CASH');
  });

  it('refuses tax on a draft rate, and the preparer cannot approve it', async () => {
    const created = await sessions.maker.post('/subledger/documents', {
      entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: '2026-11-10', narration: 'x', currency: 'USD',
      lines: [{ accountId: acc.sales, unitPrice: '1', taxCodeId: std }],
    });
    assert.equal(created.status, 422);
    assert.match(created.body.message, /no approved rate/);
    assert.equal((await sessions.maker.post(`/tax/rates/${stdRate}/approve`)).status, 403);
    await addUser(ids.tenant, 'tax-maker', 'CONTROLLER');
    const rate = (await sessions['tax-maker'].post(`/tax/codes/${std}/rates`, { rate: '21', effectiveFrom: '2030-01-01' })).body.id;
    assert.equal((await sessions['tax-maker'].post(`/tax/rates/${rate}/approve`)).status, 403);
    await assert.rejects(db.run('UPDATE tax_rates SET approved_by = prepared_by, status = ? WHERE id = ?', ['APPROVED', rate]));
    assert.equal((await sessions.maker.req('DELETE', `/tax/rates/${rate}`)).status, 200);
    assert.equal((await sessions.checker.post(`/tax/rates/${stdRate}/approve`)).status, 200);
  });

  it('keeps rate history: a new rate ends the old one and old dates keep the old rate', async () => {
    const code = (await sessions.maker.post('/tax/codes', { jurisdictionCode: 'GB', taxType: 'VAT', code: 'HIST', name: 'History', authority: 'Test' })).body.id;
    const first = (await sessions.maker.post(`/tax/codes/${code}/rates`, { rate: '10', effectiveFrom: '2026-01-01' })).body.id;
    const second = (await sessions.maker.post(`/tax/codes/${code}/rates`, { rate: '15', effectiveFrom: '2026-07-01' })).body.id;
    await sessions.checker.post(`/tax/rates/${first}/approve`);
    await sessions.checker.post(`/tax/rates/${second}/approve`);
    const rates = (await sessions.maker.get('/tax/codes')).body.find((c: any) => c.id === code).rates;
    assert.equal(rates.find((r: any) => r.id === first).effective_to, '2026-06-30');
    const preview = (date: string) => sessions.maker.post('/subledger/documents/preview', {
      entityId, currency: 'USD', documentDate: date, lines: [{ unitPrice: '100', taxCodeId: code }],
    });
    assert.equal((await preview('2026-06-30')).body.tax_total, '10.0000');
    assert.equal((await preview('2026-07-01')).body.tax_total, '15.0000');
    assert.equal((await preview('2025-12-31')).status, 422);
    await assert.rejects(db.run(`UPDATE tax_rates SET rate = 1 WHERE id = ?`, [first]), /immutable/);
    await assert.rejects(db.run('DELETE FROM tax_rates WHERE id = ?', [first]), /cannot be deleted/);
  });

  it('installs packs as drafts that nothing can use', async () => {
    const packs = (await sessions.maker.get('/tax/packs')).body;
    assert.ok(packs.length >= 10);
    assert.equal((await sessions.maker.post('/tax/packs/SG-GST/install')).body.created, 2);
    assert.equal((await sessions.maker.post('/tax/packs/SG-GST/install')).body.created, 0);
    const code = (await sessions.maker.get('/tax/codes')).body.find((c: any) => c.code === 'SG-STD');
    assert.equal(code.rates[0].status, 'DRAFT');
    assert.match(code.rates[0].note, /Unverified/);
    const preview = await sessions.maker.post('/subledger/documents/preview', { entityId, currency: 'USD', documentDate: '2026-11-01', lines: [{ unitPrice: '100', taxCodeId: code.id }] });
    assert.equal(preview.status, 422);
  });

  it('posts tax to the tax accounts and the gross to the control account', async () => {
    const invoice = await taxedDocument();
    assert.equal(invoice.total, '120.0000');
    assert.equal(invoice.net_total, '100.0000');
    const entry = (await sessions.maker.get(`/journals/${invoice.journal_id}`)).body;
    assert.equal(entry.lines.filter((l: any) => l.account_id === acc.output)[0].base_credit, '20.0000');
    const ar = entry.lines.filter((l: any) => l.account_id === acc.ar).map((l: any) => l.base_debit);
    assert.deepEqual(ar.sort(), ['100.0000', '20.0000']);
    assert.equal((await sessions.auditor.get(`/subledger/ar/reconciliation?entityId=${entityId}&asOf=2026-12-31`)).body.reconciled, true);
  });

  it('prices tax-inclusive documents from the gross', async () => {
    const invoice = await taxedDocument({ taxInclusive: true }, '120.00');
    assert.equal(invoice.total, '120.0000');
    assert.equal(invoice.tax_total, '20.0000');
  });

  it('keeps manual journals off tax accounts', async () => {
    const res = await sessions.maker.post('/journals', journal({
      lines: [{ accountId: acc.output, currency: 'USD', debit: '1' }, { accountId: acc.cash, currency: 'USD', credit: '1' }],
    }));
    assert.equal(res.status, 422);
  });

  it('files a return once, clears the tax accounts, and ties to the ledger', async () => {
    const bill = await taxedDocument({ partyId: vendor, typeCode: 'PURCHASE_BILL', currency: 'USD', lines: [{ accountId: acc.rent, unitPrice: '50', taxCodeId: std }] }, '50');
    assert.equal(bill.tax_total, '10.0000');
    const rec = (await sessions.auditor.get(`/tax/reconciliation?entityId=${entityId}&asOf=2026-12-31`)).body;
    assert.equal(rec.output.reconciled, true, JSON.stringify(rec));
    assert.equal(rec.input.reconciled, true, JSON.stringify(rec));

    const preview = (await sessions.auditor.get(`/tax/preview?entityId=${entityId}&taxType=VAT&to=2026-11-30`)).body;
    assert.equal(preview.output_tax, '40.0000');
    assert.equal(preview.input_tax, '10.0000');
    assert.equal(preview.net_payable, '30.0000');

    // A statutory form for the company's jurisdiction, published as the operator would, and the organisation's mapping.
    const [{ jurisdiction_code: country }] = await db.query('SELECT jurisdiction_code FROM legal_entities WHERE id = ?', [entityId]);
    const formId = 'form-e2e-v1';
    await db.run(`INSERT INTO tax_forms (id, code, version, jurisdiction_code, tax_type, name, authority, source_note, effective_from, status, created_by, created_at)
      VALUES (?, 'E2E-VAT', 1, ?, 'VAT', 'Test return', 'Test authority', 'Test layout, not a real form', '2026-01-01', 'DRAFT', 'test', NOW(3))`, [formId, country]);
    for (const [code, kind, measure, ledger, order] of [['1', 'SUM', 'TAX', 'AR', 1], ['2', 'SUM', 'TAX', 'AP', 2], ['3', 'FORMULA', null, null, 3]]) {
      await db.run('INSERT INTO tax_form_boxes (form_id, box_code, label, kind, measure, ledger, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)', [formId, code, `Box ${code}`, kind, measure, ledger, order]);
    }
    await db.run(`INSERT INTO tax_form_box_terms (form_id, box_code, term_box_code, sign) VALUES (?, '3', '1', 1), (?, '3', '2', -1)`, [formId, formId]);
    await db.run(`UPDATE tax_forms SET status = 'PUBLISHED' WHERE id = ?`, [formId]);
    const unmapped = await sessions.maker.post('/tax/returns', { entityId, taxType: 'VAT', periodFrom: '2026-11-01', periodTo: '2026-11-30', formCode: 'E2E-VAT' });
    assert.equal(unmapped.status, 422, 'a tax code no box takes stops the return');
    assert.match(unmapped.body.message, /T20/);
    assert.equal((await sessions.maker.put('/tax/forms/E2E-VAT/mapping', { boxes: [{ boxCode: '3', taxCodeIds: [std] }] })).status, 422, 'formula boxes take no codes');
    assert.equal((await sessions.maker.put('/tax/forms/E2E-VAT/mapping', { boxes: [{ boxCode: '1', taxCodeIds: [std] }, { boxCode: '2', taxCodeIds: [std] }] })).status, 200);
    const form = (await sessions.auditor.get(`/tax/forms/E2E-VAT/preview?entityId=${entityId}&to=2026-11-30`)).body;
    assert.deepEqual(form.boxes.map((b: any) => b.value), [preview.output_tax, preview.input_tax, preview.net_payable]);

    const filed = await sessions.maker.post('/tax/returns', { entityId, taxType: 'VAT', periodFrom: '2026-11-01', periodTo: '2026-11-30', formCode: 'E2E-VAT' });
    assert.equal(filed.status, 201, JSON.stringify(filed.body));
    assert.deepEqual(filed.body.form.boxes.map((b: any) => b.value), ['40.0000', '10.0000', '30.0000']);
    const again = await sessions.maker.post('/tax/returns', { entityId, taxType: 'VAT', periodFrom: '2026-11-15', periodTo: '2026-12-31' });
    assert.equal(again.status, 409);
    await approveAndPost(filed.body.journal_id);

    const returns = (await sessions.auditor.get(`/tax/returns?entityId=${entityId}`)).body;
    assert.equal(returns[0].status, 'FILED');
    assert.equal(returns[0].net_payable, '30.0000');
    assert.deepEqual([returns[0].form.code, returns[0].form.version], ['E2E-VAT', 1]);
    assert.equal(await glNet(acc.output), '0.0000');
    assert.equal(await glNet(acc.input), '0.0000');
    assert.equal(await glNet(acc.payable), '-30.0000');
    const after = (await sessions.auditor.get(`/tax/reconciliation?entityId=${entityId}&asOf=2026-12-31`)).body;
    assert.equal(after.output.reconciled && after.input.reconciled, true, JSON.stringify(after));
    await assert.rejects(db.run(`UPDATE tax_returns SET net_payable = 1 WHERE id = ?`, [returns[0].id]), /immutable/);
    assert.equal((await sessions.checker.post(`/journals/${filed.body.journal_id}/reverse`, { journalDate: '2026-12-01', reason: 'x' })).status, 409);
  });

  it('refuses to reverse a document on a filed return, and picks up late documents next time', async () => {
    const [line] = await db.query('SELECT d.journal_id FROM tax_return_lines x JOIN document_lines l ON l.id = x.document_line_id JOIN documents d ON d.id = l.document_id LIMIT 1');
    assert.equal((await sessions.checker.post(`/journals/${line.journal_id}/reverse`, { journalDate: '2026-12-01', reason: 'x' })).status, 409);
    await taxedDocument({ documentDate: '2026-11-20' }, '10.00');
    const next = (await sessions.auditor.get(`/tax/preview?entityId=${entityId}&taxType=VAT&to=2026-12-31`)).body;
    assert.equal(next.output_tax, '2.0000');
  });

  it('frees the period when a return is rejected', async () => {
    const filed = await sessions.maker.post('/tax/returns', { entityId, taxType: 'VAT', periodFrom: '2026-12-01', periodTo: '2026-12-31' });
    await sessions.checker.post(`/journals/${filed.body.journal_id}/reject`, { reason: 'Recheck' });
    assert.equal((await sessions.checker.get(`/journals/${filed.body.journal_id}`)).status, 404);
    assert.equal((await sessions.auditor.get(`/tax/preview?entityId=${entityId}&taxType=VAT&to=2026-12-31`)).body.output_tax, '2.0000');
    const retry = await sessions.maker.post('/tax/returns', { entityId, taxType: 'VAT', periodFrom: '2026-12-01', periodTo: '2026-12-31' });
    assert.equal(retry.status, 201);
    await approveAndPost(retry.body.journal_id);
  });

  it('shows filing status on the calendar', async () => {
    const created = await sessions.maker.post('/tax/registrations', {
      entityId, taxType: 'VAT', jurisdictionCode: 'GB', registrationNumber: 'GB123', filingFrequency: 'MONTHLY', dueDays: 30, effectiveFrom: '2026-01-01',
    });
    assert.equal(created.status, 201);
    assert.equal((await sessions.maker.post('/tax/registrations', {
      entityId, taxType: 'VAT', jurisdictionCode: 'GB', registrationNumber: 'X', filingFrequency: 'MONTHLY', effectiveFrom: '2026-01-01',
    })).status, 409);
    const calendar = (await sessions.maker.get(`/tax/calendar?entityId=${entityId}`)).body;
    assert.ok(calendar.length > 0);
    assert.ok(['OPEN', 'DUE', 'OVERDUE', 'FILED', 'SUBMITTED'].includes(calendar[0].status));
  });

  describe('fixed assets', () => {
    let classId: string;
    const asset = (over: Record<string, unknown> = {}) => ({
      entityId, classId, code: 'A1', name: 'Press', inServiceDate: '2026-01-15', cost: '1200.00', lifeMonths: 12, offsetAccountId: acc.cash, ...over,
    });
    const run = (periodId: string, units = {}) => sessions.maker.post('/assets/runs', { entityId, periodId, units });
    const reconciled = async () => {
      const rec = (await sessions.auditor.get(`/assets/reconciliation?entityId=${entityId}&asOf=2026-12-31`)).body;
      assert.equal(rec.cost.reconciled && rec.accumulated.reconciled, true, JSON.stringify(rec));
    };

    before(async () => {
      classId = (await sessions.maker.post('/assets/classes', {
        code: 'PLANT', name: 'Plant', method: 'STRAIGHT_LINE', lifeMonths: 12,
        costAccountId: acc['fa-cost'], depreciationAccountId: acc['fa-acc'], expenseAccountId: acc['fa-exp'],
      })).body.id;
    });

    it('capitalises through approval and keeps its accounts out of manual journals', async () => {
      const created = await sessions.maker.post('/assets', asset());
      assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.equal((await sessions.maker.get(`/assets/${created.body.id}`)).body.asset.status, 'PENDING');
      await approveAndPost(created.body.journal_id);
      assert.equal((await sessions.maker.get(`/assets/${created.body.id}`)).body.asset.status, 'ACTIVE');
      await reconciled();
      const manual = await sessions.maker.post('/journals', journal({
        lines: [{ accountId: acc['fa-cost'], currency: 'USD', debit: '1' }, { accountId: acc.cash, currency: 'USD', credit: '1' }],
      }));
      assert.equal(manual.status, 422);
      assert.equal((await sessions.maker.post('/assets', asset())).status, 409);
    });

    it('runs depreciation in consecutive periods only, through approval', async () => {
      const preview = (await sessions.maker.post('/assets/runs/preview', { entityId, periodId: period['2026-01'] })).body;
      assert.equal(preview.total, '100.0000');
      const first = await run(period['2026-01']);
      assert.equal(first.status, 201, JSON.stringify(first.body));
      assert.equal((await run(period['2026-02'])).status, 409);
      await approveAndPost(first.body.journal_id);
      assert.equal((await run(period['2026-03'])).status, 409);
      const second = await run(period['2026-02']);
      await approveAndPost(second.body.journal_id);
      await reconciled();
      const register = (await sessions.auditor.get(`/assets?entityId=${entityId}`)).body;
      assert.equal(register.rows.find((r: any) => r.code === 'A1').net_book_value, '1000.0000');
    });

    it('voids only the latest run, and a rejected run can be redone', async () => {
      const third = await run(period['2026-03']);
      await sessions.checker.post(`/journals/${third.body.journal_id}/reject`, { reason: 'Recheck' });
      const redo = await run(period['2026-03']);
      assert.equal(redo.status, 201, JSON.stringify(redo.body));
      await approveAndPost(redo.body.journal_id);
      const earlier = (await sessions.maker.get(`/assets/runs?entityId=${entityId}`)).body.find((r: any) => r.period === 'Jan 2026');
      assert.equal((await sessions.checker.post(`/journals/${earlier.journal_id}/reverse`, { journalDate: '2026-03-31', reason: 'x' })).status, 409);
      assert.equal((await sessions.checker.post(`/journals/${redo.body.journal_id}/reverse`, { journalDate: '2026-03-31', reason: 'x' })).status, 200);
      const register = (await sessions.auditor.get(`/assets?entityId=${entityId}`)).body;
      assert.equal(register.rows.find((r: any) => r.code === 'A1').net_book_value, '1000.0000');
      await reconciled();
    });

    it('handles reducing balance and units of production', async () => {
      assert.equal((await sessions.maker.post('/assets', asset({ code: 'A2', method: 'REDUCING_BALANCE' }))).status, 422);
      assert.equal((await sessions.maker.post('/assets', asset({ code: 'A2', method: 'UNITS_OF_PRODUCTION' }))).status, 422);
      const created = await sessions.maker.post('/assets', asset({ code: 'A3', method: 'UNITS_OF_PRODUCTION', totalUnits: '1000', cost: '500.00', inServiceDate: '2026-03-01' }));
      await approveAndPost(created.body.journal_id);
      const missing = await sessions.maker.post('/assets/runs/preview', { entityId, periodId: period['2026-03'] });
      assert.equal(missing.body.valid, false);
      const withUnits = await run(period['2026-03'], { [created.body.id]: '100' });
      assert.equal(withUnits.body.total, '150.0000');
      await approveAndPost(withUnits.body.journal_id);
      await reconciled();
    });

    it('records assets already on the ledger without a journal', async () => {
      const created = await sessions.maker.post('/assets', asset({
        code: 'A4', offsetAccountId: null, cost: '100.00', openingAccumulated: '10.00', openingMonths: 1,
      }));
      assert.equal(created.body.journal_id, null);
      assert.equal((await sessions.maker.get(`/assets/${created.body.id}`)).body.asset.status, 'ACTIVE');
      assert.equal((await sessions.maker.post('/assets', asset({ code: 'A5', openingAccumulated: '10.00' }))).status, 422);
    });

    it('disposes with a gain or loss and removes the asset from the register', async () => {
      const list = (await sessions.auditor.get(`/assets?entityId=${entityId}`)).body.rows;
      const a1 = list.find((r: any) => r.code === 'A1');
      assert.equal((await sessions.maker.post(`/assets/${a1.id}/dispose`, { date: '2026-04-30', proceeds: '50', reason: 'Sold' })).status, 422);
      const disposed = await sessions.maker.post(`/assets/${a1.id}/dispose`, { date: '2026-04-30', proceeds: '1100.00', bankAccountId: bank, reason: 'Sold' });
      assert.equal(disposed.status, 200, JSON.stringify(disposed.body));
      // Cost 1,200 less three months at 100 leaves 900 of book value, so 1,100 of proceeds is a 200 gain.
      assert.equal(disposed.body.net_book_value, '900.0000');
      assert.equal(disposed.body.gain, '200.0000');
      assert.equal((await sessions.maker.post(`/assets/${a1.id}/dispose`, { date: '2026-04-30', reason: 'Again' })).status, 409);
      await approveAndPost(disposed.body.journal_id);
      assert.equal((await sessions.maker.get(`/assets/${a1.id}`)).body.asset.status, 'DISPOSED');
      const entry = (await sessions.maker.get(`/journals/${disposed.body.journal_id}`)).body;
      assert.equal(entry.lines.find((l: any) => l.account_id === acc.disposal).base_credit, '200.0000');
    });

    it('hides assets and tax from other tenants', async () => {
      const list = (await sessions.auditor.get(`/assets?entityId=${entityId}`)).body.rows;
      assert.equal((await sessions.stranger.get(`/assets/${list[0].id}`)).status, 404);
      assert.equal((await sessions.stranger.get(`/assets?entityId=${entityId}`)).status, 404);
      assert.equal((await sessions.stranger.get(`/tax/returns?entityId=${entityId}`)).status, 404);
      assert.deepEqual((await sessions.stranger.get('/tax/codes')).body, []);
      assert.equal((await sessions.stranger.post(`/tax/rates/${stdRate}/approve`)).status, 404);
      assert.equal((await sessions.auditor.post('/assets', asset({ code: 'Z' }))).status, 403);
    });
  });
});

describe('inventory and expenses', () => {
  const entityId = ids.usd;
  let wh: string;
  let wh2: string;
  let fifo: string;
  let avg: string;
  let customer: string;
  let vendor: string;
  let bank: string;
  const day = '2026-02-';

  const approveAndPost = async (journalId: string) => {
    const approved = await sessions.checker.post(`/journals/${journalId}/approve`);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const posted = await sessions.checker.post(`/journals/${journalId}/post`);
    assert.equal(posted.status, 200, JSON.stringify(posted.body));
  };
  const item = async (sku: string, method: string) => (await sessions.maker.post('/inventory/items', {
    sku, name: sku, itemType: 'TRADING', costingMethod: method, inventoryAccountId: acc.stock, cogsAccountId: acc.cogs,
  })).body.id;
  const stock = (typeCode: string, lines: any[], over: Record<string, unknown> = {}) => sessions.maker.post('/inventory/documents', {
    entityId, typeCode, documentDate: `${day}10`, narration: 'Test', lines, ...over,
  });
  const receive = async (itemId: string, quantity: string, unitCost: string, date = `${day}01`) => {
    const res = await stock('RECEIPT', [{ itemId, warehouseId: wh, quantity, unitCost }], { offsetAccountId: acc.cash, documentDate: date });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    await approveAndPost(res.body.journal_id);
  };
  const held = async (itemId: string) => (await sessions.auditor.get(`/inventory/valuation?entityId=${entityId}`)).body.rows.filter((r: any) => r.item_id === itemId);
  const reconciled = async () => {
    const res = (await sessions.auditor.get(`/inventory/reconciliation?entityId=${entityId}&asOf=2026-12-31`)).body;
    assert.equal(res.reconciled, true, JSON.stringify(res));
  };

  before(async () => {
    await addAccount('stock', 'INVENTORY');
    await addAccount('cogs', 'COGS');
    await addAccount('adjust', 'COGS');
    await addAccount('exp-pay', 'OTHER_CURRENT_LIABILITY');
    await addAccount('travel', 'OPEX');
    for (const [role, code] of [['INVENTORY_ADJUSTMENT', 'adjust'], ['EXPENSE_PAYABLE', 'exp-pay']]) {
      await db.run('INSERT INTO control_accounts (tenant_id, role_code, account_id) VALUES (?, ?, ?)', [ids.tenant, role, acc[code]]);
    }
    wh = (await sessions.maker.post('/inventory/warehouses', { entityId, code: 'W1', name: 'Main' })).body.id;
    wh2 = (await sessions.maker.post('/inventory/warehouses', { entityId, code: 'W2', name: 'Second' })).body.id;
    fifo = await item('FIFO-1', 'FIFO');
    avg = await item('AVG-1', 'WEIGHTED_AVERAGE');
    customer = (await sessions.maker.get('/subledger/ar/parties')).body[0].id;
    vendor = (await sessions.maker.post('/subledger/ap/parties', { code: 'V-USD', name: 'USD Vendor', currency: 'USD' })).body.id;
    bank = (await sessions.maker.get(`/bank-accounts?entityId=${entityId}`)).body.find((b: any) => b.currency === 'USD').id;
  });

  it('moves stock only when the journal posts, and ties to the ledger', async () => {
    const res = await stock('RECEIPT', [{ itemId: fifo, warehouseId: wh, quantity: '10', unitCost: '10.00' }], { offsetAccountId: acc.cash, documentDate: `${day}01` });
    assert.equal((await held(fifo)).length, 0);
    await approveAndPost(res.body.journal_id);
    const rows = await held(fifo);
    assert.equal(rows[0].quantity, '10.0000');
    assert.equal(rows[0].value, '100.0000');
    await reconciled();
  });

  it('keeps inventory accounts out of manual journals', async () => {
    const res = await sessions.maker.post('/journals', journal({
      lines: [{ accountId: acc.stock, currency: 'USD', debit: '1' }, { accountId: acc.cash, currency: 'USD', credit: '1' }],
    }));
    assert.equal(res.status, 422);
  });

  it('costs issues FIFO across layers and blocks overselling and backdating', async () => {
    await receive(fifo, '10', '20.00', `${day}02`);
    assert.equal((await stock('ISSUE', [{ itemId: fifo, warehouseId: wh, quantity: '21' }], { offsetAccountId: acc.rent })).status, 422);
    assert.equal((await stock('ISSUE', [{ itemId: fifo, warehouseId: wh, quantity: '1' }], { offsetAccountId: acc.rent, documentDate: `${day}01` })).status, 422);
    const res = await stock('ISSUE', [{ itemId: fifo, warehouseId: wh, quantity: '15' }], { offsetAccountId: acc.rent });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal((await stock('ISSUE', [{ itemId: fifo, warehouseId: wh, quantity: '1' }], { offsetAccountId: acc.rent })).status, 409);
    await approveAndPost(res.body.journal_id);
    const rows = await held(fifo);
    assert.equal(rows[0].quantity, '5.0000');
    assert.equal(rows[0].value, '100.0000');
    await reconciled();
  });

  it('averages costs across receipts', async () => {
    await receive(avg, '10', '10.00');
    await receive(avg, '10', '20.00');
    const res = await stock('ISSUE', [{ itemId: avg, warehouseId: wh, quantity: '5' }], { offsetAccountId: acc.rent });
    await approveAndPost(res.body.journal_id);
    assert.equal((await held(avg))[0].value, '225.0000');
    await reconciled();
  });

  it('permits LIFO only under the standards that allow it', async () => {
    const lifo = await item('LIFO-1', 'LIFO');
    await db.run(`UPDATE legal_entities SET standard_code = 'US_GAAP' WHERE id = ?`, [entityId]);
    assert.equal((await stock('RECEIPT', [{ itemId: lifo, warehouseId: wh, quantity: '1', unitCost: '1' }], { offsetAccountId: acc.cash })).status, 201);
    await db.run(`UPDATE legal_entities SET standard_code = 'IFRS' WHERE id = ?`, [entityId]);
    const refused = await stock('RECEIPT', [{ itemId: lifo, warehouseId: wh2, quantity: '1', unitCost: '1' }], { offsetAccountId: acc.cash });
    assert.equal(refused.status, 422);
    assert.match(refused.body.message, /not permitted/);
  });

  it('transfers between warehouses without touching the ledger', async () => {
    const res = await stock('TRANSFER', [{ itemId: fifo, warehouseId: wh, toWarehouseId: wh2, quantity: '2' }]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.journal_id, null);
    const rows = await held(fifo);
    assert.equal(rows.find((r: any) => r.warehouse === 'Second').value, '40.0000');
    assert.equal(rows.find((r: any) => r.warehouse === 'Main').value, '60.0000');
    await reconciled();
  });

  it('writes value down without changing quantity, and flags NRV shortfalls', async () => {
    await sessions.maker.post(`/inventory/items/${fifo}/nrv`, { entityId, netRealisableValue: '5' });
    const shortfall = (await sessions.auditor.get(`/inventory/valuation?entityId=${entityId}`)).body;
    assert.ok(Number(shortfall.nrv_shortfall) > 0);
    assert.equal((await sessions.auditor.get(`/inventory/valuation?entityId=${ids.jpy}`)).body.nrv_shortfall, '0.0000');
    const res = await stock('WRITE_DOWN', [{ itemId: fifo, warehouseId: wh, value: '15.00' }]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    await approveAndPost(res.body.journal_id);
    const row = (await held(fifo)).find((r: any) => r.warehouse === 'Main');
    assert.equal(row.quantity, '3.0000');
    assert.equal(row.value, '45.0000');
    await reconciled();
  });

  it('receives stock from a bill and posts cost of sales from an invoice', async () => {
    const sku = await item('SOLD-1', 'FIFO');
    const bill = await sessions.maker.post('/subledger/documents', {
      entityId, partyId: vendor, typeCode: 'PURCHASE_BILL', documentDate: `${day}05`, narration: 'Stock', currency: 'USD',
      lines: [{ accountId: acc.rent, itemId: sku, warehouseId: wh, quantity: '4', unitPrice: '25.00' }],
    });
    assert.equal(bill.status, 201, JSON.stringify(bill.body));
    assert.equal(bill.body.lines[0].account_id, acc.stock);
    const submitted = await sessions.maker.post(`/subledger/documents/${bill.body.id}/submit`);
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    await approveAndPost(submitted.body.journal_id);
    assert.equal((await held(sku))[0].value, '100.0000');

    const sale = await sessions.maker.post('/subledger/documents', {
      entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: `${day}06`, narration: 'Sale', currency: 'USD',
      lines: [{ accountId: acc.sales, itemId: sku, warehouseId: wh, quantity: '3', unitPrice: '40.00' }],
    });
    const sold = await sessions.maker.post(`/subledger/documents/${sale.body.id}/submit`);
    assert.equal(sold.status, 200, JSON.stringify(sold.body));
    assert.equal((await held(sku))[0].value, '100.0000');
    await approveAndPost(sold.body.journal_id);
    assert.equal((await held(sku))[0].value, '25.0000');
    const entry = (await sessions.maker.get(`/journals/${sold.body.journal_id}`)).body;
    assert.equal(entry.lines.find((l: any) => l.account_id === acc.cogs).base_debit, '75.0000');
    await reconciled();
    assert.equal((await sessions.checker.post(`/journals/${sold.body.journal_id}/reverse`, { journalDate: `${day}07`, reason: 'x' })).status, 409);
  });

  it('returns stock planning when an invoice is rejected', async () => {
    const sku = await item('REJ-1', 'FIFO');
    await receive(sku, '5', '10.00');
    const sale = await sessions.maker.post('/subledger/documents', {
      entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: `${day}06`, narration: 'Sale', currency: 'USD',
      lines: [{ accountId: acc.sales, itemId: sku, warehouseId: wh, quantity: '5', unitPrice: '40.00' }],
    });
    const sold = await sessions.maker.post(`/subledger/documents/${sale.body.id}/submit`);
    await sessions.checker.post(`/journals/${sold.body.journal_id}/reject`, { reason: 'No' });
    assert.equal((await held(sku))[0].quantity, '5.0000');
    const again = await stock('ISSUE', [{ itemId: sku, warehouseId: wh, quantity: '1' }], { offsetAccountId: acc.rent });
    assert.equal(again.status, 201, JSON.stringify(again.body));
  });

  it('refuses item lines on credit notes for now', async () => {
    const note = await sessions.maker.post('/subledger/documents', {
      entityId, partyId: customer, typeCode: 'SALES_CREDIT_NOTE', documentDate: `${day}06`, narration: 'Return', currency: 'USD',
      lines: [{ accountId: acc.sales, itemId: fifo, warehouseId: wh, quantity: '1', unitPrice: '40.00' }],
    });
    assert.equal((await sessions.maker.post(`/subledger/documents/${note.body.id}/submit`)).status, 422);
  });

  it('locks posted stock records at the database', async () => {
    const [doc] = await db.query(`SELECT id FROM stock_documents WHERE status = 'POSTED' LIMIT 1`);
    await assert.rejects(db.run(`UPDATE stock_documents SET narration = 'x' WHERE id = ?`, [doc.id]), /immutable/);
    await assert.rejects(db.run('DELETE FROM stock_lines WHERE stock_document_id = ?', [doc.id]), /immutable/);
  });

  describe('expenses', () => {
    let travel: string;
    const claim = (over: Record<string, unknown> = {}, line: Record<string, unknown> = {}) => ({
      entityId, claimDate: '2026-02-20', purpose: 'Client visit', currency: 'USD',
      lines: [{ categoryId: travel, expenseDate: '2026-02-19', merchant: 'Rail Co', amount: '50.00', ...line }], ...over,
    });
    const submitted = async (session: Session, body: any) => {
      const created = await session.post('/expenses', body);
      assert.equal(created.status, 201, JSON.stringify(created.body));
      return session.post(`/expenses/${created.body.id}/submit`);
    };

    before(async () => {
      await addUser(ids.tenant, 'staff', 'EMPLOYEE');
      await addUser(ids.tenant, 'staff2', 'EMPLOYEE');
      travel = (await sessions.checker.post('/expenses/categories', {
        code: 'TRV', name: 'Travel', accountId: acc.travel,
      })).body.id;
      await sessions.checker.post(`/expenses/categories/${travel}/policy`, { entityId, limitAmount: '100', receiptRequiredAbove: '25' });
    });

    it('enforces receipts and limits at submission', async () => {
      const noReceipt = await submitted(sessions.staff, claim());
      assert.equal(noReceipt.status, 422);
      assert.match(noReceipt.body.message, /receipt/);
      const over = await submitted(sessions.staff, claim({}, { amount: '150.00', receiptReference: 'R1' }));
      assert.equal(over.status, 422);
      assert.match(over.body.message, /limit/);
    });

    it('posts through approval; the claimant cannot approve, even as a controller', async () => {
      const res = await submitted(sessions.staff, claim({}, { receiptReference: 'R2', merchant: 'Taxi' }));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.status, 'SUBMITTED');
      const own = await submitted(sessions.checker, claim({}, { receiptReference: 'R3', merchant: 'Own', amount: '30.00' }));
      assert.equal((await sessions.checker.post(`/journals/${own.body.journal_id}/approve`)).status, 403);
      await approveAndPost(res.body.journal_id);
      const claimRow = (await sessions.staff.get(`/expenses/${res.body.id}`)).body;
      assert.equal(claimRow.status, 'APPROVED');
      assert.match(claimRow.number, /^EXP-/);
      const rec = (await sessions.auditor.get(`/expenses/reconciliation?entityId=${entityId}&asOf=2026-12-31`)).body;
      assert.equal(rec.reconciled, true, JSON.stringify(rec));
    });

    it('applies policy amounts per entity, in that entity\'s currency', async () => {
      await sessions.checker.post(`/expenses/categories/${travel}/policy`, { entityId: ids.jpy, limitAmount: '15000', receiptRequiredAbove: '3000' });
      const jpy = await submitted(sessions.maker, claim({ entityId: ids.jpy, currency: 'JPY', claimDate: '2026-05-20' }, {
        amount: '14000', expenseDate: '2026-05-19', merchant: 'Shinkansen', receiptReference: 'R-J',
      }));
      assert.equal(jpy.status, 200, JSON.stringify(jpy.body));
    });

    it('catches duplicates across claims unless justified', async () => {
      const dup = await submitted(sessions.staff2, claim({}, { receiptReference: 'R9', merchant: 'Taxi' }));
      assert.equal(dup.status, 422);
      assert.match(dup.body.message, /duplicate/);
      const ok = await submitted(sessions.staff2, claim({}, { receiptReference: 'R9', merchant: 'Taxi', justification: 'Second passenger' }));
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
    });

    it('reimburses through approval and clears the payable', async () => {
      const list = (await sessions.maker.get(`/expenses?entityId=${entityId}`)).body;
      const approved = list.find((c: any) => c.status === 'APPROVED');
      assert.equal((await sessions.staff.post(`/expenses/${approved.id}/reimburse`, { bankAccountId: bank, date: '2026-02-25' })).status, 403);
      const paying = await sessions.maker.post(`/expenses/${approved.id}/reimburse`, { bankAccountId: bank, date: '2026-02-25' });
      assert.equal(paying.status, 200, JSON.stringify(paying.body));
      assert.equal((await sessions.maker.post(`/expenses/${approved.id}/reimburse`, { bankAccountId: bank, date: '2026-02-25' })).status, 409);
      await approveAndPost(paying.body.payment_journal_id);
      assert.equal((await sessions.maker.get(`/expenses/${approved.id}`)).body.status, 'PAID');
      assert.equal((await sessions.checker.post(`/journals/${approved.journal_id}/reverse`, { journalDate: '2026-02-26', reason: 'x' })).status, 409);
      const rec = (await sessions.auditor.get(`/expenses/reconciliation?entityId=${entityId}&asOf=2026-12-31`)).body;
      assert.equal(rec.reconciled, true, JSON.stringify(rec));
    });

    it('lets a rejected claim be corrected, and keeps claims private to their owner', async () => {
      const res = await submitted(sessions.staff, claim({}, { receiptReference: 'R5', merchant: 'Hotel', amount: '80.00' }));
      await sessions.checker.post(`/journals/${res.body.journal_id}/reject`, { reason: 'Wrong date' });
      assert.equal((await sessions.staff.get(`/expenses/${res.body.id}`)).body.status, 'REJECTED');
      assert.equal((await sessions.staff2.get(`/expenses/${res.body.id}`)).status, 404);
      const edited = await sessions.staff.patch(`/expenses/${res.body.id}`, claim({}, { receiptReference: 'R5', merchant: 'Hotel', amount: '70.00' }));
      assert.equal(edited.body.status, 'DRAFT');
      assert.equal((await sessions.checker.get(`/journals/${res.body.journal_id}`)).status, 404);
      const mine = (await sessions.staff2.get(`/expenses?entityId=${entityId}`)).body;
      assert.ok(mine.every((c: any) => c.employee_name === 'staff2'));
      assert.equal((await sessions.stranger.get(`/expenses/${res.body.id}`)).status, 404);
      assert.equal((await sessions.staff.get('/journals?entityId=' + entityId)).status, 403);
    });

    it('keeps the payable account closed to manual journals', async () => {
      const res = await sessions.maker.post('/journals', journal({
        lines: [{ accountId: acc['exp-pay'], currency: 'USD', debit: '1' }, { accountId: acc.cash, currency: 'USD', credit: '1' }],
      }));
      assert.equal(res.status, 422);
    });
  });
});

describe('periods', () => {
  it('builds fiscal years from the entity configuration', async () => {
    const periods = (await sessions.checker.get(`/periods?entityId=${ids.jpy}`)).body;
    assert.equal(periods.length, 12);
    assert.equal(periods.at(-1).start_date, '2026-04-01');
    assert.equal(periods[0].end_date, '2027-03-31');
    assert.equal(periods.find((p: any) => p.start_date === '2027-02-01').end_date, '2027-02-28');
  });

  it('refuses to close with unposted work and blocks posting after close', async () => {
    const created = await sessions.maker.post('/journals', journal({ journalDate: '2026-06-10' }));
    assert.equal((await sessions.checker.post(`/periods/${period['2026-06']}/close`)).status, 422);

    await sessions.maker.post(`/journals/${created.body.id}/submit`);
    await sessions.checker.post(`/journals/${created.body.id}/approve`);
    await sessions.checker.post(`/journals/${created.body.id}/post`);
    assert.equal((await sessions.checker.post(`/periods/${period['2026-06']}/close`)).status, 200);

    assert.equal((await sessions.maker.post('/journals', journal({ journalDate: '2026-06-11' }))).status, 409);
    const reversal = await sessions.checker.post(`/journals/${created.body.id}/reverse`, { journalDate: '2026-06-12', reason: 'x' });
    assert.equal(reversal.status, 409);

    const reopened = await sessions.checker.post(`/periods/${period['2026-06']}/reopen`, { reason: 'Audit adjustment' });
    assert.equal(reopened.status, 200);
    const log = (await sessions.checker.get('/audit?limit=5')).body.rows;
    assert.equal(log[0].action, 'period.reopened');
  });

  it('blocks posting into a closed period at the database', async () => {
    const created = await sessions.maker.post('/journals', journal({ journalDate: '2026-07-10' }));
    const id = created.body.id;
    await db.run(`UPDATE journals SET status = 'APPROVED' WHERE id = ?`, [id]);
    await db.run(`UPDATE accounting_periods SET status = 'CLOSED' WHERE id = ?`, [period['2026-07']]);
    await assert.rejects(db.run(`UPDATE journals SET status = 'POSTED' WHERE id = ?`, [id]), /closed period/);
    await db.run(`UPDATE accounting_periods SET status = 'OPEN' WHERE id = ?`, [period['2026-07']]);
  });
});

describe('reports', () => {
  const scope = () => `entityId=${ids.usd}&periodId=${period['2026-08']}`;

  before(async () => {
    const lines = (a: string, b: string, amount: string) => [
      { accountId: acc[a], currency: 'USD', debit: amount },
      { accountId: acc[b], currency: 'USD', credit: amount },
    ];
    await postedJournal({ journalDate: '2026-08-01', lines: lines('cash', 'equity', '1000.10') });
    await postedJournal({ journalDate: '2026-08-02', lines: lines('receivable', 'revenue', '500.20') });
    await postedJournal({ journalDate: '2026-08-03', lines: lines('rent', 'cash', '200.05') });
  });

  it('produces a balanced trial balance', async () => {
    const tb = (await sessions.auditor.get(`/reports/trial-balance?${scope()}`)).body;
    assert.equal(tb.balanced, true);
    assert.equal(tb.currency, 'USD');
    assert.equal(tb.totals.closing_debit, tb.totals.closing_credit);
  });

  it('ignores drafts in every report', async () => {
    const before = (await sessions.auditor.get(`/reports/income-statement?${scope()}`)).body;
    await sessions.maker.post('/journals', journal({ journalDate: '2026-08-20' }, '77777.00'));
    const after = (await sessions.auditor.get(`/reports/income-statement?${scope()}`)).body;
    assert.equal(after.net_income, before.net_income);
  });

  it('derives statements that tie together', async () => {
    const pl = (await sessions.auditor.get(`/reports/income-statement?${scope()}`)).body;
    assert.equal(pl.net_income, '300.1500');
    const bs = (await sessions.auditor.get(`/reports/balance-sheet?${scope()}`)).body;
    assert.equal(bs.balanced, true);
    const cf = (await sessions.auditor.get(`/reports/cash-flow?${scope()}`)).body;
    assert.equal(cf.reconciled, true);
    assert.equal(cf.net_change, '800.0500');
    assert.equal(cf.labels.net_change, 'Net change in cash');
  });

  it('pages the ledger with a continuous running balance', async () => {
    const url = (offset: number) =>
      `/ledger?entityId=${ids.usd}&accountId=${acc.cash}&from=2026-08-01&to=2026-08-31&limit=1&offset=${offset}`;
    const first = (await sessions.auditor.get(url(0))).body;
    const second = (await sessions.auditor.get(url(1))).body;
    assert.equal(first.total, 2);
    const opening = Number(first.opening_balance);
    assert.equal(Number(first.rows[0].balance), opening + 1000.1);
    assert.equal(Number(second.rows[0].balance).toFixed(2), (opening + 1000.1 - 200.05).toFixed(2));
  });

  it('builds the dashboard with explained KPIs', async () => {
    const d = (await sessions.auditor.get(`/reports/dashboard?${scope()}`)).body;
    const revenue = d.kpis.find((k: any) => k.key === 'revenue');
    assert.equal(revenue.value, '500.2000');
    assert.ok(revenue.formula);
    assert.equal(d.series.at(-1).label, 'Aug 2026');
    assert.equal(d.currency, 'USD');
  });

  it('counts depreciation once when it is credited to an asset carried net and tagged investing', async () => {
    await addAccount('ppe-net', 'NON_CURRENT_ASSET', 'INVESTING');
    await addAccount('capex-due', 'OTHER_CURRENT_LIABILITY', 'OPERATING');
    await addAccount('dep-net', 'DEPRECIATION', 'NON_CASH');
    const before = (await sessions.auditor.get(`/reports/cash-flow?${scope()}`)).body;
    const pair = (debit: string, credit: string, amount: string) => [
      { accountId: acc[debit], currency: 'USD', debit: amount }, { accountId: acc[credit], currency: 'USD', credit: amount },
    ];
    await postedJournal({ journalDate: '2026-08-26', lines: pair('ppe-net', 'capex-due', '300.00') });
    await postedJournal({ journalDate: '2026-08-31', lines: pair('dep-net', 'ppe-net', '40.00') });
    const cf = (await sessions.auditor.get(`/reports/cash-flow?${scope()}`)).body;
    assert.equal(cf.reconciled, true, `difference ${cf.difference}`);
    assert.equal(cf.net_change, before.net_change, 'no cash moved');
    assert.equal(cf.investing_lines.find((l: any) => l.code === 'ppe-net').amount, '-300.0000', 'the purchase, not the depreciation');
    assert.equal(cf.non_cash_adjustments.find((l: any) => l.code === 'dep-net').amount, '40.0000');
  });

  it('is exact where binary floats drift', async () => {
    const lines = Array.from({ length: 10 }, () => ({ accountId: acc.cash, currency: 'USD', debit: '0.10' }));
    await postedJournal({
      journalDate: '2026-09-01',
      lines: [...lines, { accountId: acc.equity, currency: 'USD', credit: '1.00' }],
    });
    const tb = (await sessions.auditor.get(`/reports/trial-balance?entityId=${ids.usd}&periodId=${period['2026-09']}`)).body;
    assert.equal(tb.rows.find((r: any) => r.code === 'cash').period_debit, '1.0000');
    assert.equal(tb.balanced, true);
  });
});
