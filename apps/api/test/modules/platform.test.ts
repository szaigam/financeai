import assert from 'node:assert/strict';
import { createHash, createHmac, createSign, generateKeyPairSync } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { base32Decode, base32Encode, totp, totpStep, verifyIdToken, verifyTotp } from '../../src/modules/platform/crypto.js';
import { csvCell, parseCsv, toCsv, toXlsx } from '../../src/modules/platform/files.js';
import { addPeriod, lapsed } from '../../src/modules/platform/billing-rules.js';
import { adapters, razorpaySignature, stripeSignature } from '../../src/modules/platform/gateways.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

const FORMULA = '=HYPERLINK("http://evil.example","x")';
let w: World;
let admin: Session;
let maker: Session;
let operator: Session;
let operatorSecret: Buffer;
let tenantId: string;
let strangerTenantId: string;

const login = async (email: string, password = PASSWORD) => {
  const s = new Session();
  const res = await s.post('/security/login', { email, password });
  return { s, res };
};

const raw = (path: string, init: RequestInit = {}) => fetch(`${Session.base}/api${path}`, { redirect: 'manual', ...init });

function unzip(buffer: Buffer) {
  const files: Record<string, string> = {};
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const size = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extra = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString('utf8');
    const start = offset + 30 + nameLength + extra;
    files[name] = inflateRawSync(buffer.subarray(start, start + size)).toString('utf8');
    offset = start + size;
  }
  return files;
}

before(async () => {
  w = await startWorld({ name: 'platform', calcPort: 18108 });
  admin = w.sessions.admin;
  maker = w.sessions.maker;
  tenantId = (await admin.get('/context')).body.tenant.id;
  strangerTenantId = (await w.sessions.stranger.get('/context')).body.tenant.id;
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'op@platform.example', name: 'Olive Operator', password: PASSWORD });
  operatorSecret = base32Decode(created.secret);
  operator = new Session();
  const res = await operator.post('/platform/auth/login', { email: 'op@platform.example', password: PASSWORD, code: totp(operatorSecret, totpStep()) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
});
after(async () => { await w.close(); });

describe('TOTP primitives', () => {
  it('matches the RFC 6238 appendix B vectors for SHA-1, SHA-256 and SHA-512', () => {
    const sha1 = Buffer.from('12345678901234567890');
    const sha256 = Buffer.from('12345678901234567890123456789012');
    const sha512 = Buffer.from('1234567890123456789012345678901234567890123456789012345678901234');
    const vectors: [number, string, string, string][] = [
      [59, '94287082', '46119246', '90693936'],
      [1111111109, '07081804', '68084774', '25091201'],
      [1111111111, '14050471', '67062674', '99943326'],
      [1234567890, '89005924', '91819424', '93441116'],
      [2000000000, '69279037', '90698825', '38618901'],
      [20000000000, '65353130', '77737706', '47863826'],
    ];
    for (const [time, a, b, c] of vectors) {
      const step = Math.floor(time / 30);
      assert.equal(totp(sha1, step, 8), a);
      assert.equal(totp(sha256, step, 8, 'sha256'), b);
      assert.equal(totp(sha512, step, 8, 'sha512'), c);
    }
  });
  it('round-trips base32 against RFC 4648', () => {
    assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
    assert.equal(base32Decode('MZXW6YTBOI').toString(), 'foobar');
  });
  it('allows one step of drift, refuses more and refuses a used step', () => {
    const secret = Buffer.from('12345678901234567890');
    const now = 1_700_000_000_000;
    const step = totpStep(now);
    assert.equal(verifyTotp(secret, totp(secret, step + 1), 0, now), step + 1);
    assert.equal(verifyTotp(secret, totp(secret, step + 2), 0, now), null);
    assert.equal(verifyTotp(secret, totp(secret, step), step, now), null);
    assert.equal(verifyTotp(secret, 'abcdef', 0, now), null);
  });
});

describe('file formats', () => {
  it('neutralises spreadsheet formulas in CSV and keeps numbers', () => {
    for (const bad of ['=1+1', '+1+1', '-1+1', '@SUM(A1)', '\tx', '\rx']) assert.ok(csvCell(bad).replace(/^"/, '').startsWith(`'${bad[0]}`), bad);
    assert.equal(csvCell('-100.50'), '-100.50');
    assert.equal(csvCell('1234.0000'), '1234.0000');
    assert.equal(csvCell('a,"b"'), '"a,""b"""');
    assert.equal(toCsv([['=x', 1]]), "'=x,1");
  });
  it('parses quoted CSV with newlines', () => {
    assert.deepEqual(parseCsv('﻿a,b\r\n"x,1","line\nnext"\n\n'), [['a', 'b'], ['x,1', 'line\nnext']]);
  });
  it('writes a readable xlsx with text formulas kept as text and exact numbers', () => {
    const files = unzip(toXlsx([{ name: 'A/B', rows: [['x', FORMULA], ['1234567.8900', '<&>']] }]));
    assert.ok(files['[Content_Types].xml'].includes('worksheet+xml'));
    assert.ok(files['xl/workbook.xml'].includes('name="A B"'));
    const sheet = files['xl/worksheets/sheet1.xml'];
    assert.ok(sheet.includes('t="inlineStr"') && sheet.includes('=HYPERLINK(&quot;'));
    assert.ok(!sheet.includes('<f>'));
    assert.ok(sheet.includes('<v>1234567.8900</v>') && sheet.includes('&lt;&amp;&gt;'));
  });
});

describe('MFA', () => {
  let user: Session;
  let secret: Buffer;
  let recovery: string[];
  const email = 'mfa@test.example';

  it('enrols, confirms and issues recovery codes once', async () => {
    user = await w.addUser('mfa', 'ACCOUNTANT');
    const enrol = await user.post('/security/mfa/enrol');
    assert.equal(enrol.status, 200);
    assert.ok(enrol.body.uri.startsWith('otpauth://totp/'));
    secret = base32Decode(enrol.body.secret);
    assert.equal((await user.post('/security/mfa/confirm', { code: '000000' })).status, 422);
    const confirm = await user.post('/security/mfa/confirm', { code: totp(secret, totpStep()) });
    assert.equal(confirm.status, 200, JSON.stringify(confirm.body));
    recovery = confirm.body.recoveryCodes;
    assert.equal(recovery.length, 10);
    const [row] = await w.db.query('SELECT secret_enc FROM user_mfa m JOIN users u ON u.id = m.user_id WHERE u.email = ?', [email]);
    assert.ok(!row.secret_enc.includes(enrol.body.secret));
    assert.deepEqual((await user.get('/security/mfa')).body, { enabled: true, recoveryCodesLeft: 10 });
  });
  it('closes the old password route to an enrolled user without revealing it to a wrong password', async () => {
    const s = new Session();
    assert.equal((await s.post('/auth/login', { email, password: 'wrong password here' })).status, 401);
    const blocked = await s.post('/auth/login', { email, password: PASSWORD });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'MFA_REQUIRED');
    assert.equal(s.cookie, '');
  });
  it('needs a second factor and refuses a replayed code', async () => {
    const first = await login(email);
    assert.equal(first.res.body.mfaRequired, true);
    assert.equal(first.s.cookie, '');
    assert.equal((await first.s.get('/context')).status, 401);
    assert.equal((await first.s.post('/security/login/mfa', { challenge: first.res.body.challenge, code: '000000' })).status, 401);
    const code = totp(secret, totpStep() + 1);
    const ok = await first.s.post('/security/login/mfa', { challenge: first.res.body.challenge, code });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await first.s.get('/context')).status, 200);
    assert.equal((await first.s.post('/security/login/mfa', { challenge: first.res.body.challenge, code })).status, 401, 'challenge is single use');
    const second = await login(email);
    assert.equal((await second.s.post('/security/login/mfa', { challenge: second.res.body.challenge, code })).status, 401, 'code is single use');
  });
  it('stops a challenge after five wrong codes', async () => {
    const { s, res } = await login(email);
    for (let i = 0; i < 5; i++) await s.post('/security/login/mfa', { challenge: res.body.challenge, code: '000000' });
    const stopped = await s.post('/security/login/mfa', { challenge: res.body.challenge, recoveryCode: recovery[5] });
    assert.equal(stopped.status, 401);
    assert.equal(stopped.body.message, 'This sign-in has expired. Start again.');
  });
  it('accepts a recovery code once', async () => {
    const a = await login(email);
    assert.equal((await a.s.post('/security/login/mfa', { challenge: a.res.body.challenge, recoveryCode: recovery[0].toLowerCase() })).status, 200);
    const b = await login(email);
    assert.equal((await b.s.post('/security/login/mfa', { challenge: b.res.body.challenge, recoveryCode: recovery[0] })).status, 401);
    assert.equal((await user.get('/security/mfa')).body.recoveryCodesLeft, 9);
  });
  it('requires password and code to switch off', async () => {
    assert.equal((await user.post('/security/mfa/disable', { password: 'nope nope nope', code: '000000' })).status, 403);
    assert.equal((await user.post('/security/mfa/disable', { password: PASSWORD, code: '000000' })).status, 403);
    // Stands in for the clock moving on: the login test above used the newest step the drift window allows.
    await w.db.run('UPDATE user_mfa m JOIN users u ON u.id = m.user_id SET m.last_step = ? WHERE u.email = ?', [totpStep() - 2, email]);
    const off = await user.post('/security/mfa/disable', { password: PASSWORD, code: totp(secret, totpStep()) });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.equal((await login(email)).res.body.ok, true);
  });
  it('blocks work until enrolment when the organisation requires it', async () => {
    assert.equal((await admin.patch('/org/settings', { mfaRequired: true })).status, 200);
    const blocked = await maker.get('/accounts');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'MFA_ENROLMENT_REQUIRED');
    assert.equal((await maker.get('/account')).status, 200);
    await w.db.run('UPDATE organisation_settings SET mfa_required = 0 WHERE tenant_id = ?', [tenantId]);
    assert.equal((await maker.get('/accounts')).status, 200);
  });
});

describe('sessions and passwords', () => {
  it('lists sessions and revokes them, only your own', async () => {
    await w.addUser('sess', 'ACCOUNTANT');
    const a = (await login('sess@test.example')).s;
    const b = (await login('sess@test.example')).s;
    const list = (await a.get('/security/sessions')).body;
    assert.ok(list.length >= 2);
    assert.equal(list.filter((s: any) => s.current).length, 1);
    const others = list.filter((s: any) => !s.current);
    assert.equal((await w.sessions.stranger.delete(`/security/sessions/${others[0].id}`)).status, 404);
    for (const s of others) assert.equal((await a.delete(`/security/sessions/${s.id}`)).status, 200);
    const refused = await b.get('/context');
    assert.equal(refused.status, 401);
    assert.equal(refused.body.code, 'SESSION_REVOKED');
    assert.equal((await a.get('/context')).status, 200);
  });
  it('tracks sessions from the old login route and ends them on logout', async () => {
    const s = new Session();
    await s.post('/auth/login', { email: 'sess@test.example', password: PASSWORD });
    const token = s.cookie;
    assert.equal((await s.get('/security/sessions')).status, 200);
    await s.post('/auth/logout');
    const replay = new Session();
    replay.cookie = token;
    assert.equal((await replay.get('/context')).status, 401);
  });
  it('changes a password, keeps this session and ends the others', async () => {
    await w.addUser('pw', 'EMPLOYEE');
    const a = (await login('pw@test.example')).s;
    const b = (await login('pw@test.example')).s;
    assert.equal((await b.get('/context')).status, 200);
    assert.equal((await a.post('/security/password', { currentPassword: 'wrong wrong wrong', newPassword: 'a brand new long password' })).status, 403);
    assert.equal((await a.post('/security/password', { currentPassword: PASSWORD, newPassword: 'short' })).status, 422);
    assert.equal((await a.post('/security/password', { currentPassword: PASSWORD, newPassword: 'a brand new long password' })).status, 200);
    assert.equal((await a.get('/context')).status, 200);
    assert.equal((await b.get('/context')).status, 401);
    assert.equal((await login('pw@test.example')).res.status, 401);
    assert.equal((await login('pw@test.example', 'a brand new long password')).res.status, 200);
  });
  it('locks repeated failures in the database', async () => {
    await w.addUser('lock', 'EMPLOYEE');
    for (let i = 0; i < 5; i++) assert.equal((await login('lock@test.example', 'wrong wrong wrong')).res.status, 401);
    assert.equal((await login('lock@test.example')).res.status, 429);
  });
});

describe('invitations', () => {
  it('works once and only once', async () => {
    const created = await admin.post('/security/invitations', { email: 'New.Person@Test.example', name: 'New Person', roles: ['ACCOUNTANT'] });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.ok(created.body.link.includes(created.body.token));
    const token = created.body.token;
    const [row] = await w.db.query('SELECT token_hash FROM invitations WHERE id = ?', [created.body.id]);
    assert.notEqual(row.token_hash, token);
    assert.equal((await new Session().post('/security/invitations/inspect', { token })).body.email, 'new.person@test.example');
    assert.equal((await new Session().post('/security/invitations/accept', { token, password: 'x' })).status, 422);
    const results = await Promise.all([
      new Session().post('/security/invitations/accept', { token, password: 'a long enough password' }),
      new Session().post('/security/invitations/accept', { token, password: 'a long enough password' }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 410]);
    assert.equal((await new Session().post('/security/invitations/accept', { token, password: 'a long enough password' })).status, 410);
    assert.equal((await login('new.person@test.example', 'a long enough password')).res.status, 200);
    assert.ok(!JSON.stringify((await admin.get('/security/invitations')).body).includes(token));
  });
  it('refuses expired, revoked, unknown role, foreign entity and no permission', async () => {
    const a = await admin.post('/security/invitations', { email: 'exp@test.example', name: 'E', roles: ['ACCOUNTANT'] });
    await w.db.run('UPDATE invitations SET expires_at = ? WHERE id = ?', ['2000-01-01 00:00:00', a.body.id]);
    assert.equal((await new Session().post('/security/invitations/accept', { token: a.body.token, password: 'a long enough password' })).status, 410);
    const b = await admin.post('/security/invitations', { email: 'rev@test.example', name: 'R', roles: ['ACCOUNTANT'] });
    assert.equal((await w.sessions.stranger.delete(`/security/invitations/${b.body.id}`)).status, 403);
    assert.equal((await admin.delete(`/security/invitations/${b.body.id}`)).status, 200);
    assert.equal((await new Session().post('/security/invitations/accept', { token: b.body.token, password: 'a long enough password' })).status, 410);
    assert.equal((await admin.post('/security/invitations', { email: 'z@test.example', name: 'Z', roles: ['NOPE'] })).status, 422);
    assert.equal((await admin.post('/security/invitations', { email: 'z@test.example', name: 'Z', roles: ['ACCOUNTANT'], allEntities: false, entityIds: [w.strangerEntityId] })).status, 404);
    assert.equal((await maker.post('/security/invitations', { email: 'z@test.example', name: 'Z', roles: ['ACCOUNTANT'] })).status, 403);
    assert.equal((await admin.post('/security/invitations', { email: 'maker@test.example', name: 'Z', roles: ['ACCOUNTANT'] })).status, 409);
  });
});

describe('OIDC against a fake issuer', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  let server: Server;
  let issuer: string;
  const seen: { verifier?: string; challenge?: string; secret?: string } = {};
  let claimOverride: object = {};
  let currentNonce = '';
  let providerId = '';

  const sign = (claims: object) => {
    const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signature = createSign('RSA-SHA256').update(`${head}.${body}`).sign(privateKey).toString('base64url');
    return `${head}.${body}.${signature}`;
  };

  before(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url!, issuer);
      const json = (v: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(v)); };
      if (url.pathname === '/.well-known/openid-configuration') {
        return json({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` });
      }
      if (url.pathname === '/jwks') return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
      if (url.pathname === '/token') {
        let text = '';
        req.on('data', (c) => { text += c; });
        req.on('end', () => {
          const form = new URLSearchParams(text);
          seen.verifier = form.get('code_verifier') ?? undefined;
          seen.secret = form.get('client_secret') ?? undefined;
          const now = Math.floor(Date.now() / 1000);
          json({ id_token: sign({ iss: issuer, aud: 'client-1', sub: 'idp-user-1', email: 'maker@test.example', email_verified: true, nonce: currentNonce, iat: now, exp: now + 300, ...claimOverride }) });
        });
        return undefined;
      }
      res.statusCode = 404;
      return res.end();
    });
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    issuer = `http://127.0.0.1:${(server.address() as any).port}`;
    const created = await admin.post('/security/oidc/providers', { name: 'Test IdP', issuer, clientId: 'client-1', clientSecret: 'super-secret-value', emailDomain: 'test.example' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    providerId = created.body.id;
  });
  after(() => new Promise((r) => { server.close(r); }));

  async function start() {
    const res = await raw('/security/oidc/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'maker@test.example' }) });
    assert.equal(res.status, 200);
    const url = new URL(((await res.json()) as any).url);
    currentNonce = url.searchParams.get('nonce')!;
    seen.challenge = url.searchParams.get('code_challenge')!;
    return { url, cookie: res.headers.get('set-cookie')!.split(';')[0], state: url.searchParams.get('state')! };
  }
  const back = (state: string, cookie: string) => raw(`/security/oidc/callback?state=${encodeURIComponent(state)}&code=abc`, { headers: { cookie } });
  const location = (res: Response) => res.headers.get('location') ?? '';
  const hasSession = (res: Response) => res.headers.getSetCookie().some((c) => c.startsWith('fin_session=e'));

  it('never returns the client secret', async () => {
    const list = await admin.get('/security/oidc/providers');
    assert.equal(list.body.length, 1);
    assert.ok(!JSON.stringify(list.body).includes('super-secret-value'));
    assert.ok(!JSON.stringify(list.body).includes('client_secret'));
    const [row] = await w.db.query('SELECT client_secret_enc FROM oidc_providers WHERE id = ?', [providerId]);
    assert.ok(!row.client_secret_enc.includes('super-secret-value'));
    assert.equal((await w.sessions.auditor.get('/security/oidc/providers')).status, 403);
  });
  it('signs in with code and PKCE, then refuses the same state again', async () => {
    const flow = await start();
    assert.equal(flow.url.searchParams.get('code_challenge_method'), 'S256');
    const res = await back(flow.state, flow.cookie);
    assert.equal(res.status, 302);
    assert.equal(location(res), '/overview');
    assert.equal(seen.secret, 'super-secret-value');
    assert.equal(createHash('sha256').update(seen.verifier!).digest('base64url'), seen.challenge);
    const session = new Session();
    session.cookie = res.headers.getSetCookie().find((c) => c.startsWith('fin_session=e'))!.split(';')[0];
    assert.equal((await session.get('/context')).body.user.email, 'maker@test.example');
    assert.ok(location(await back(flow.state, flow.cookie)).includes('error=oidc_state'));
  });
  it('rejects an unknown state, and a state from another browser', async () => {
    const flow = await start();
    assert.ok(location(await back('forged-state', flow.cookie)).includes('error=oidc_state'));
    const res = await back(flow.state, 'fin_oidc=another-browser');
    assert.ok(location(res).includes('error=oidc_state'));
    assert.equal(hasSession(res), false);
  });
  it('rejects a wrong nonce, audience, issuer, expiry and an unverified email', async () => {
    for (const [override, code] of [
      [{ nonce: 'replayed-nonce' }, 'oidc_nonce'], [{ aud: 'someone-else' }, 'oidc_token'], [{ iss: 'http://evil.example' }, 'oidc_token'],
      [{ exp: 1000 }, 'oidc_token'], [{ sub: 'idp-user-2', email_verified: false }, 'oidc_user'], [{ sub: 'idp-user-3', email: 'nobody@test.example' }, 'oidc_user'],
    ] as [object, string][]) {
      claimOverride = override;
      const flow = await start();
      const res = await back(flow.state, flow.cookie);
      assert.ok(location(res).includes(`error=${code}`), `${JSON.stringify(override)} -> ${location(res)}`);
      assert.equal(hasSession(res), false);
    }
    claimOverride = {};
  });
  it('rejects a token signed by another key and an HS256 token', () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwks = { keys: [{ ...other.publicKey.export({ format: 'jwk' }), kid: 'k1' }] };
    const now = Math.floor(Date.now() / 1000);
    const token = sign({ iss: 'i', aud: 'a', sub: 's', nonce: 'n', iat: now, exp: now + 60 });
    assert.throws(() => verifyIdToken(token, { issuer: 'i', audience: 'a', nonce: 'n', jwks }), /signature/);
    const head = Buffer.from(JSON.stringify({ alg: 'HS256', kid: 'k1' })).toString('base64url');
    assert.throws(() => verifyIdToken(`${head}.e30.x`, { issuer: 'i', audience: 'a', nonce: 'n', jwks }), /algorithm/);
  });
  it('refuses a plain http issuer and a domain another tenant holds', async () => {
    assert.equal((await admin.post('/security/oidc/providers', { name: 'X', issuer: 'http://idp.example', clientId: 'c', clientSecret: 's', emailDomain: 'x.example' })).status, 422);
    await w.db.run(`INSERT INTO role_permissions (role_code, permission_code) VALUES ('CONTROLLER','org.manage')`);
    assert.equal((await w.sessions.stranger.post('/security/oidc/providers', { name: 'X', issuer, clientId: 'c', clientSecret: 's', emailDomain: 'test.example' })).status, 409);
    await w.db.run(`DELETE FROM role_permissions WHERE role_code = 'CONTROLLER' AND permission_code = 'org.manage'`);
    assert.equal((await admin.patch(`/security/oidc/providers/${providerId}`, { isActive: false })).status, 200);
  });
});

describe('super admin', () => {
  it('keeps operator and tenant sessions apart', async () => {
    assert.equal((await admin.get('/platform/tenants')).status, 401);
    assert.equal((await admin.get('/platform/dashboard')).status, 401);
    assert.equal((await admin.post('/platform/plans', {})).status, 401);
    assert.equal((await new Session().get('/platform/tenants')).status, 401);
    for (const path of [`/journals?entityId=${w.entityId}`, `/reports/trial-balance?entityId=${w.entityId}&periodId=${w.period['2026-01']}`, '/accounts', '/context', '/org/settings']) {
      assert.equal((await operator.get(path)).status, 401, path);
    }
    const forged = new Session();
    forged.cookie = admin.cookie.replace('fin_session', 'fin_operator');
    assert.equal((await forged.get('/platform/tenants')).status, 401);
  });
  it('shows counts and no ledger content', async () => {
    const dash = await operator.get('/platform/dashboard');
    assert.equal(dash.status, 200);
    assert.equal(dash.body.tenants, 2);
    const detail = await operator.get(`/platform/tenants/${tenantId}`);
    assert.equal(detail.status, 200);
    assert.equal(typeof detail.body.usage.journals, 'number');
    for (const key of ['journals', 'lines', 'accounts', 'balances']) assert.ok(!(key in detail.body));
    assert.equal((await operator.get('/platform/tenants/nope')).status, 404);
  });
  it('needs a valid second factor and refuses its replay', async () => {
    const s = new Session();
    assert.equal((await s.post('/platform/auth/login', { email: 'op@platform.example', password: PASSWORD, code: '000000' })).status, 401);
    assert.equal((await s.post('/platform/auth/login', { email: 'op@platform.example', password: PASSWORD, code: totp(operatorSecret, totpStep() - 2) })).status, 401);
  });
  it('suspends a tenant so nobody can sign in, then reactivates it', async () => {
    const stranger = w.sessions.stranger;
    assert.equal((await operator.post(`/platform/tenants/${strangerTenantId}/suspend`, {})).status, 400);
    assert.equal((await operator.post(`/platform/tenants/${strangerTenantId}/suspend`, { reason: 'Test' })).status, 200);
    assert.equal((await stranger.get('/context')).status, 401);
    const oldRoute = await new Session().post('/auth/login', { email: 'stranger@test.example', password: PASSWORD });
    assert.equal(oldRoute.status, 403);
    assert.equal(oldRoute.body.code, 'TENANT_SUSPENDED');
    assert.equal((await login('stranger@test.example')).res.status, 403);
    assert.equal((await operator.post(`/platform/tenants/${strangerTenantId}/reactivate`)).status, 200);
    assert.equal((await stranger.get('/context')).status, 200);
    const log = (await operator.get('/platform/audit')).body;
    assert.ok(log.some((l: any) => l.action === 'tenant.suspended' && l.subject_id === strangerTenantId && l.operator_name === 'Olive Operator'));
  });
  it('creates a tenant on the default plan with a single-use admin invitation', async () => {
    const body = {
      organisation: 'Fresh Ltd', adminName: 'Fay', adminEmail: 'fay@fresh.example', entityName: 'Fresh UK', jurisdictionCode: 'GB', functionalCurrency: 'GBP', fiscalYearStartMonth: 4, standardCode: 'IFRS',
    };
    const created = await operator.post('/platform/tenants', body);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const detail = (await operator.get(`/platform/tenants/${created.body.id}`)).body;
    assert.equal(detail.subscription.plan_code, 'TRIAL');
    assert.equal(detail.subscription.status, 'TRIAL');
    assert.ok(detail.subscription.trial_ends_on);
    assert.equal((await new Session().post('/security/invitations/accept', { token: created.body.invitation.token, password: 'a long enough password' })).status, 200);
    const fay = (await login('fay@fresh.example', 'a long enough password')).s;
    assert.equal((await fay.get('/context')).body.tenant.name, 'Fresh Ltd');
    assert.equal((await operator.post('/platform/tenants', body)).status, 409);
  });
  it('edits settings, labels and notification types, and refuses a bad number', async () => {
    assert.equal((await operator.patch('/platform/settings/payment_grace_days', { value: 'soon' })).status, 422);
    assert.equal((await operator.patch('/platform/settings/invoice_number_prefix', { value: 'FAI' })).status, 200);
    assert.equal((await operator.patch('/platform/status-labels/SUBSCRIPTION/PAST_DUE', { label: 'Payment overdue' })).status, 200);
    assert.equal((await operator.post('/platform/notification-topics', { code: 'billing', label: 'Billing', description: 'Invoices', defaultOn: false })).status, 201);
    assert.ok((await w.sessions.auditor.get('/account')).body.notifications.some((n: any) => n.code === 'billing' && n.enabled === false));
    assert.ok((await admin.get('/org/billing')).body.labels.some((l: any) => l.label === 'Payment overdue'));
    await assert.rejects(w.db.run('DELETE FROM platform_audit_log'), /append-only/);
  });
});

describe('plan limits', () => {
  it('are enforced by the API on users, entities and invitations', async () => {
    const usage = (await admin.get('/org/billing')).body.usage;
    const created = await operator.post('/platform/plans', {
      code: 'TINY', name: 'Tiny', description: 'Test', price: '0', currency: 'USD', billingPeriod: 'MONTHLY', maxUsers: usage.users.used, maxEntities: usage.entities.used, maxMonthlyJournals: null,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal((await operator.post(`/platform/tenants/${tenantId}/plan`, { planCode: 'TINY' })).status, 200);
    const meter = (await admin.get('/org/billing')).body.usage;
    assert.equal(meter.users.at_limit, true);
    assert.equal(meter.users.warning, true);
    const user = await admin.post('/users', { email: 'over@test.example', name: 'Over', password: PASSWORD, roles: ['ACCOUNTANT'] });
    assert.equal(user.status, 403);
    assert.equal(user.body.code, 'PLAN_LIMIT');
    assert.ok(user.body.message.includes('Tiny'));
    assert.equal((await admin.post('/entities', { name: 'Over', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS' })).status, 403);
    assert.equal((await admin.post('/security/invitations', { email: 'over@test.example', name: 'O', roles: ['ACCOUNTANT'] })).status, 403);
    assert.equal((await operator.patch('/platform/plans/TINY', { maxMonthlyJournals: 0 })).status, 200);
    const journal = await maker.post('/journals', { entityId: w.entityId, journalDate: '2026-01-15', narration: 'x', lines: [] });
    assert.equal(journal.status, 403);
    assert.equal(journal.body.code, 'PLAN_LIMIT');
    assert.equal((await operator.post(`/platform/tenants/${tenantId}/plan`, { planCode: 'TRIAL' })).status, 200);
    assert.equal((await admin.post('/users', { email: 'over@test.example', name: 'Over', password: PASSWORD, roles: ['ACCOUNTANT'] })).status, 201);
    assert.equal((await operator.patch('/platform/plans/TINY', { isActive: false })).status, 200);
  });
});

describe('payment gateways', () => {
  const STRIPE_KEY = 'sk_test_THISVALUEMUSTNEVERLEAK';
  const STRIPE_HOOK = 'whsec_test_THISVALUEMUSTNEVERLEAK';
  const RZP_SECRET = 'rzp_secret_THISVALUEMUSTNEVERLEAK';
  const RZP_HOOK = 'rzp_hook_THISVALUEMUSTNEVERLEAK';
  const FAKE_SECRET = 'fake-secret-THISVALUEMUSTNEVERLEAK';
  let checkoutId = '';
  const hook = (gateway: string, body: string, headers: Record<string, string>) => raw(`/billing/webhook/${gateway}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  const fakeEvent = async (event: object) => {
    const body = JSON.stringify(event);
    const res = await hook('fakepay', body, { 'x-fake-signature': createHmac('sha256', FAKE_SECRET).update(body).digest('hex') });
    assert.equal(res.status, 200);
    return (await res.json()) as any;
  };
  const billing = async () => (await admin.get('/org/billing')).body;

  before(() => {
    adapters.set('fake', {
      requiredEnv: () => ['FAKE_GATEWAY_SECRET'],
      createCheckout: async (_mode, _env, input) => ({ url: `https://fake.example/pay/${input.checkoutId}`, providerRef: `fake_${input.checkoutId}` }),
      verify(body, headers, env) {
        if (createHmac('sha256', env.FAKE_GATEWAY_SECRET).update(body).digest('hex') !== headers['x-fake-signature']) throw new Error('bad');
      },
      parse: (body) => JSON.parse(body.toString('utf8')),
    });
  });
  after(() => { adapters.delete('fake'); });

  it('reports a gateway with no keys as not configured and refuses clearly', async () => {
    const stripe = (await operator.get('/platform/gateways')).body.gateways.find((g: any) => g.code === 'stripe');
    assert.equal(stripe.configured, false);
    assert.ok(stripe.problem.includes('STRIPE_TEST_SECRET_KEY'));
    const tenantView = (await billing()).gateways.find((g: any) => g.code === 'stripe');
    assert.equal(tenantView.configured, false);
    assert.equal(tenantView.problem, undefined);
    const res = await admin.post('/org/billing/checkout', { planCode: 'GROWTH', gatewayCode: 'stripe' });
    assert.equal(res.status, 503);
    assert.ok(res.body.message.includes('not configured'));
    assert.equal((await hook('stripe', '{}', {})).status, 503);
    assert.equal((await admin.get('/org/integrations')).body.find((i: any) => i.code === 'payments').status, 'NOT_CONNECTED');
  });
  it('rejects a key from the wrong mode', async () => {
    process.env.STRIPE_TEST_SECRET_KEY = 'sk_live_wrongmode';
    process.env.STRIPE_TEST_WEBHOOK_SECRET = STRIPE_HOOK;
    const stripe = (await operator.get('/platform/gateways')).body.gateways.find((g: any) => g.code === 'stripe');
    assert.equal(stripe.configured, false);
    assert.ok(stripe.problem.includes('not a test key'));
    process.env.STRIPE_TEST_SECRET_KEY = STRIPE_KEY;
  });
  it('verifies Stripe signatures on the raw body: forged and stale are refused', async () => {
    const body = JSON.stringify({ id: 'evt_1', type: 'customer.created', livemode: false, data: { object: {} } });
    const now = Math.floor(Date.now() / 1000);
    assert.equal((await hook('stripe', body, {})).status, 400);
    assert.equal((await hook('stripe', body, { 'stripe-signature': stripeSignature('whsec_wrong', body, now) })).status, 400);
    assert.equal((await hook('stripe', body, { 'stripe-signature': stripeSignature(STRIPE_HOOK, body, now - 3600) })).status, 400);
    assert.equal((await hook('stripe', `${body} `, { 'stripe-signature': stripeSignature(STRIPE_HOOK, body, now) })).status, 400, 'a changed byte fails');
    const pretty = JSON.stringify(JSON.parse(body), null, 2);
    const good = await hook('stripe', pretty, { 'stripe-signature': stripeSignature(STRIPE_HOOK, pretty, now) });
    assert.equal(good.status, 200, 'signature is over the bytes sent, not re-serialised JSON');
    assert.equal(((await good.json()) as any).outcome, 'IGNORED');
    const live = JSON.stringify({ id: 'evt_2', type: 'customer.created', livemode: true, data: { object: {} } });
    assert.equal((await hook('stripe', live, { 'stripe-signature': stripeSignature(STRIPE_HOOK, live, now) })).status, 400, 'live event on a test gateway');
  });
  it('verifies Razorpay signatures', async () => {
    process.env.RAZORPAY_TEST_KEY_ID = 'rzp_test_abc';
    process.env.RAZORPAY_TEST_KEY_SECRET = RZP_SECRET;
    process.env.RAZORPAY_TEST_WEBHOOK_SECRET = RZP_HOOK;
    const body = JSON.stringify({ event: 'order.paid', payload: {} });
    assert.equal((await hook('razorpay', body, { 'x-razorpay-signature': 'deadbeef', 'x-razorpay-event-id': 'e1' })).status, 400);
    assert.equal((await hook('razorpay', body, { 'x-razorpay-signature': razorpaySignature(RZP_HOOK, body), 'x-razorpay-event-id': 'e1' })).status, 200);
    assert.equal(razorpaySignature('s', 'b'), createHmac('sha256', 's').update('b').digest('hex'));
  });
  it('never returns a secret from any API response', async () => {
    process.env.FAKE_GATEWAY_SECRET = FAKE_SECRET;
    const paths: [Session, string][] = [
      [operator, '/platform/gateways'], [operator, '/platform/settings'], [operator, '/platform/reference'], [operator, '/platform/payments'], [admin, '/org/billing'], [admin, '/org/integrations'], [admin, '/org/settings'],
    ];
    for (const [session, path] of paths) {
      const res = await session.get(path);
      assert.equal(res.status, 200, path);
      assert.ok(!JSON.stringify(res.body).includes('THISVALUEMUSTNEVERLEAK'), path);
    }
    const columns = await w.db.query(`SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_gateways'`);
    assert.ok(!columns.some((c: any) => /secret|key/i.test(c.COLUMN_NAME)));
  });
  it('adds a gateway as data and quotes tax from data', async () => {
    assert.equal((await operator.post('/platform/gateways', { code: 'fakepay', displayName: 'Fake Pay', adapter: 'fake', isEnabled: true })).status, 201);
    assert.equal((await operator.req('PUT', '/platform/gateways/fakepay/currencies', { currencies: ['USD'] })).status, 200);
    const tax = await operator.post('/platform/tax-rules', { countryCode: 'US', label: 'Sales tax', ratePercent: '10' });
    assert.equal(tax.status, 201, JSON.stringify(tax.body));
    const fake = (await billing()).gateways.find((g: any) => g.code === 'fakepay');
    assert.equal(fake.configured, true);
    assert.equal(fake.mode, 'TEST');
  });
  it('a browser return alone activates nothing', async () => {
    const res = await admin.post('/org/billing/checkout', { planCode: 'GROWTH', gatewayCode: 'fakepay' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.ok(res.body.url.startsWith('https://fake.example/pay/'));
    assert.equal(res.body.mode, 'TEST');
    checkoutId = res.body.id;
    const status = await admin.get(`/org/billing/checkouts/${checkoutId}`);
    assert.equal(status.body.status, 'CREATED');
    assert.equal(status.body.amount, '108.9000'); // 99.00 + 10% = 108.90
    assert.equal((await billing()).subscription.plan_code, 'TRIAL');
    assert.equal((await w.sessions.checker.get(`/org/billing/checkouts/${checkoutId}`)).status, 403);
    const forged = await hook('fakepay', JSON.stringify({ eventId: 'x', eventType: 'pay', type: 'PAID', live: false, checkoutId }), { 'x-fake-signature': 'forged' });
    assert.equal(forged.status, 400);
    assert.equal((await billing()).subscription.plan_code, 'TRIAL');
  });
  it('refuses a paid amount that differs from the checkout', async () => {
    const res = await fakeEvent({ eventId: 'evt-low', eventType: 'pay', type: 'PAID', live: false, checkoutId, amountMinor: '100', currency: 'USD' });
    assert.equal(res.outcome, 'AMOUNT_MISMATCH');
    assert.equal((await billing()).subscription.plan_code, 'TRIAL');
  });
  it('activates from a verified webhook and ignores its replay', async () => {
    const event = { eventId: 'evt-paid', eventType: 'pay', type: 'PAID', live: false, checkoutId, providerRef: 'pi_1', subscriptionRef: 'sub_1', customerRef: 'cus_1', amountMinor: '10890', currency: 'USD' };
    assert.equal((await fakeEvent(event)).outcome, 'ACTIVATED');
    const state = await billing();
    assert.equal(state.subscription.plan_code, 'GROWTH');
    assert.equal(state.subscription.status, 'ACTIVE');
    assert.equal(state.invoices.length, 1);
    assert.equal(state.invoices[0].number, 'FAI-000001');
    assert.equal(state.invoices[0].tax_amount, '9.9000');
    assert.equal(state.invoices[0].amount, '108.9000');
    assert.equal(state.invoices[0].status, 'PAID');
    assert.equal(state.payments[0].method, 'GATEWAY');
    assert.equal((await fakeEvent(event)).duplicate, true);
    const again = await billing();
    assert.equal(again.invoices.length, 1);
    assert.equal(again.payments.length, 1);
    assert.equal(again.subscription.renews_on, state.subscription.renews_on);
    const [journals] = await w.db.query(`SELECT COUNT(*) AS n FROM journals WHERE narration LIKE '%FAI-%' OR reference LIKE 'FAI-%'`);
    assert.equal(Number(journals.n), 0, 'platform billing stays out of the tenant ledger');
  });
  it('moves to past due on failure, applies limits after the grace period, and recovers on renewal', async () => {
    const failed = await fakeEvent({ eventId: 'evt-fail', eventType: 'fail', type: 'FAILED', live: false, subscriptionRef: 'sub_1', providerRef: 'in_2', amountMinor: '10890', currency: 'USD' });
    assert.equal(failed.outcome, 'PAST_DUE');
    let state = await billing();
    assert.equal(state.subscription.status, 'PAST_DUE');
    assert.ok(state.subscription.grace_ends_on);
    assert.equal(state.subscription.lapsed_reason, null);
    await w.db.run('UPDATE tenant_subscriptions SET grace_ends_on = ? WHERE tenant_id = ?', ['2020-01-01', tenantId]);
    const refused = await admin.post('/users', { email: 'late@test.example', name: 'Late', password: PASSWORD, roles: ['ACCOUNTANT'] });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'SUBSCRIPTION_LAPSED');
    const renewed = await fakeEvent({ eventId: 'evt-renew', eventType: 'renew', type: 'RENEWED', live: false, subscriptionRef: 'sub_1', providerRef: 'in_3', amountMinor: '10890', currency: 'USD' });
    assert.equal(renewed.outcome, 'RENEWED');
    state = await billing();
    assert.equal(state.subscription.status, 'ACTIVE');
    assert.equal(state.subscription.lapsed_reason, null);
    assert.equal(state.invoices.length, 2);
    assert.equal(state.payments.filter((p: any) => p.status === 'SUCCEEDED').length, 2);
    assert.equal(state.payments.filter((p: any) => p.status === 'FAILED').length, 1);
  });
  it('handles a cancelled checkout and a cancelled subscription', async () => {
    const c = await admin.post('/org/billing/checkout', { planCode: 'ENTERPRISE', gatewayCode: 'fakepay' });
    await fakeEvent({ eventId: 'evt-cc', eventType: 'cancel', type: 'CHECKOUT_CANCELLED', live: false, checkoutId: c.body.id });
    assert.equal((await admin.get(`/org/billing/checkouts/${c.body.id}`)).body.status, 'CANCELLED');
    await fakeEvent({ eventId: 'evt-sc', eventType: 'gone', type: 'CANCELLED', live: false, subscriptionRef: 'sub_1' });
    assert.equal((await billing()).subscription.status, 'CANCELLED');
  });
  it('records a manual payment, marked as manual', async () => {
    const invoice = await operator.post(`/platform/tenants/${tenantId}/invoices`, {});
    assert.equal(invoice.status, 201, JSON.stringify(invoice.body));
    assert.equal(invoice.body.number, 'FAI-000003');
    assert.equal((await admin.post(`/platform/invoices/${invoice.body.id}/record-payment`, { reference: 'x' })).status, 401);
    const paid = await operator.post(`/platform/invoices/${invoice.body.id}/record-payment`, { reference: 'Wire 123' });
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.equal((await operator.post(`/platform/invoices/${invoice.body.id}/record-payment`, { reference: 'again' })).status, 409);
    const state = await billing();
    assert.equal(state.subscription.status, 'ACTIVE');
    const manual = state.payments.find((p: any) => p.method === 'MANUAL');
    assert.equal(manual.reference, 'Wire 123');
    assert.equal(manual.gateway_code, null);
    assert.ok(state.labels.find((l: any) => l.domain === 'PAYMENT_METHOD' && l.code === 'MANUAL').label.includes('manually'));
    assert.ok((await operator.get('/platform/payments')).body.some((p: any) => p.method === 'MANUAL'));
    const log = (await operator.get('/platform/audit?limit=200')).body;
    assert.ok(log.some((l: any) => l.action === 'payment.recorded_manually'));
    assert.ok(log.some((l: any) => l.action === 'billing.webhook_rejected'));
    await assert.rejects(w.db.run(`UPDATE platform_audit_log SET action = 'x'`), /append-only/);
  });
  it('takes plan change requests through the operator', async () => {
    assert.equal((await maker.post('/org/billing/change-requests', { planCode: 'ENTERPRISE' })).status, 403);
    assert.equal((await admin.post('/org/billing/change-requests', { planCode: 'NOPE' })).status, 422);
    const r = await admin.post('/org/billing/change-requests', { planCode: 'ENTERPRISE', note: 'Growing' });
    assert.equal(r.status, 201);
    assert.equal((await admin.post('/org/billing/change-requests', { planCode: 'TRIAL' })).status, 409);
    assert.equal((await operator.post(`/platform/change-requests/${r.body.id}/decide`, { approve: true })).status, 200);
    assert.equal((await billing()).subscription.plan_code, 'ENTERPRISE');
  });
});

describe('imports', () => {
  let revenue: any;
  let cash: any;
  let control: any;

  before(async () => {
    const rows = await w.db.query(
      `SELECT a.id, a.code, s.account_type FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ?
       AND a.id NOT IN (SELECT account_id FROM control_accounts WHERE tenant_id = ?)
       AND a.id NOT IN (SELECT cost_account_id FROM asset_classes WHERE tenant_id = ?) AND a.id NOT IN (SELECT depreciation_account_id FROM asset_classes WHERE tenant_id = ?) ORDER BY a.code`,
      [tenantId, tenantId, tenantId, tenantId],
    );
    cash = rows.find((r: any) => r.account_type === 'ASSET');
    revenue = rows.find((r: any) => r.account_type === 'REVENUE');
    control = (await w.db.query(`SELECT a.code FROM control_accounts c JOIN accounts a ON a.id = c.account_id JOIN control_account_roles r ON r.code = c.role_code WHERE c.tenant_id = ? AND r.subledger_only = 1 LIMIT 1`, [tenantId]))[0];
  });
  const send = (s: Session, kind: string, csv: string, entityId?: string) => s.post('/org/imports', { kind, fileName: `${kind}.csv`, csv, entityId });

  it('validates accounts row by row and commits nothing until asked', async () => {
    const subtype = (await w.db.query('SELECT code FROM account_subtypes LIMIT 1'))[0].code;
    const bad = await send(admin, 'ACCOUNTS', `code,name,subtype\n9001,Good,${subtype}\n${cash.code},Taken,NOPE\n,No code,NOPE\n`);
    assert.equal(bad.status, 201, JSON.stringify(bad.body));
    assert.equal(bad.body.status, 'FAILED');
    assert.equal(bad.body.error_count, 2);
    assert.deepEqual(bad.body.errors.map((e: any) => e.row), [3, 4]);
    assert.ok(bad.body.errors[0].messages.some((m: string) => m.includes('already exists')));
    assert.equal((await admin.post(`/org/imports/${bad.body.id}/commit`)).status, 409);
    assert.equal((await send(admin, 'ACCOUNTS', 'code,name\n1,x\n')).status, 422);
    assert.equal((await w.db.query('SELECT id FROM accounts WHERE tenant_id = ? AND code = ?', [tenantId, '9001'])).length, 0);
  });
  it('imports customers and vendors', async () => {
    const good = await send(admin, 'CUSTOMERS', 'code,name,currency,email\nC1,Acme,USD,a@acme.example\nC2,Beta,USD,\n');
    assert.equal(good.body.status, 'VALIDATED', JSON.stringify(good.body));
    const committed = await admin.post(`/org/imports/${good.body.id}/commit`);
    assert.equal(committed.body.status, 'COMMITTED');
    assert.equal((await admin.post(`/org/imports/${good.body.id}/commit`)).status, 409);
    assert.equal((await w.db.query(`SELECT code FROM parties WHERE tenant_id = ? AND ledger_code = 'AR'`, [tenantId])).length, 2);
    const vendors = await send(admin, 'VENDORS', 'code,name,currency,payment_terms_days\nV1,Vee,USD,45\nV2,Dup,XXX,abc\n');
    assert.equal(vendors.body.error_count, 1);
    assert.equal(vendors.body.errors[0].messages.length, 2);
  });
  it('takes what a kind does from import_kinds and settings, not from its code (migration 087)', async () => {
    await w.db.run(`UPDATE platform_settings SET value = '15' WHERE setting_key = 'default_payment_terms_days'`);
    const v = await send(admin, 'VENDORS', 'code,name,currency\nV9,Nine,USD\n');
    assert.equal(v.body.status, 'VALIDATED', JSON.stringify(v.body));
    await admin.post(`/org/imports/${v.body.id}/commit`);
    const [party] = await w.db.query(`SELECT ledger_code, payment_terms_days FROM parties WHERE tenant_id = ? AND code = 'V9'`, [tenantId]);
    assert.deepEqual({ ...party }, { ledger_code: 'AP', payment_terms_days: 15 });
    await w.db.run(`UPDATE import_kinds SET required_values = 'journal_ref,narration,description' WHERE code = 'JOURNALS'`);
    const j = await send(admin, 'JOURNALS', `journal_ref,date,narration,account_code,debit,credit\nJ9,2026-01-05,Nine,${cash.code},1,\nJ9,2026-01-05,Nine,${revenue.code},,1\n`, w.entityId);
    assert.ok(JSON.stringify(j.body.errors).includes('description is required'));
    await w.db.run(`UPDATE import_kinds SET required_values = 'journal_ref,narration' WHERE code = 'JOURNALS'`);
  });
  it('refuses unbalanced opening balances, control accounts and missing periods', async () => {
    const bad = await send(admin, 'OPENING_BALANCES', `date,account_code,debit,credit\n2026-01-01,${cash.code},100.00,\n2026-01-01,${revenue.code},,90.00\n2026-01-01,${control.code},1.00,\n2031-01-01,${cash.code},5.00,5.00\n`, w.entityId);
    assert.equal(bad.status, 201);
    const text = JSON.stringify(bad.body.errors);
    assert.ok(text.includes('does not balance'));
    assert.ok(text.includes('control account'));
    assert.ok(text.includes('no open period'));
    assert.ok(text.includes('either a debit or a credit'));
    assert.equal((await send(admin, 'OPENING_BALANCES', 'date,account_code,debit,credit\n2026-01-01,1,1,\n')).status, 422);
    assert.equal((await send(admin, 'OPENING_BALANCES', 'date,account_code,debit,credit\n2026-01-01,1,1,\n', w.strangerEntityId)).status, 404);
  });
  it('posts opening balances through journal approval and ties to the ledger', async () => {
    const good = await send(admin, 'OPENING_BALANCES', `date,account_code,debit,credit,description\n2026-01-01,${cash.code},1250.50,,Open\n2026-01-01,${revenue.code},,1250.50,Open\n`, w.entityId);
    assert.equal(good.body.status, 'VALIDATED', JSON.stringify(good.body));
    const committed = await admin.post(`/org/imports/${good.body.id}/commit`);
    assert.equal(committed.status, 200, JSON.stringify(committed.body));
    assert.equal(committed.body.status, 'SUBMITTED');
    const journalId = committed.body.journals[0].journal_id;
    const journal = (await w.sessions.checker.get(`/journals/${journalId}`)).body;
    assert.equal(journal.status, 'PENDING_APPROVAL');
    assert.equal(journal.source, 'IMPORT');
    const url = `/reports/trial-balance?entityId=${w.entityId}&periodId=${w.period['2026-01']}`;
    assert.ok(!(await w.sessions.checker.get(url)).body.rows.some((r: any) => r.code === cash.code), 'nothing in the ledger before approval');
    await w.approveAndPost(journalId);
    assert.equal((await admin.get(`/org/imports/${good.body.id}`)).body.status, 'POSTED');
    const tb = (await w.sessions.checker.get(url)).body;
    assert.equal(tb.rows.find((r: any) => r.code === cash.code).closing_debit, '1250.5000');
    assert.equal(tb.rows.find((r: any) => r.code === revenue.code).closing_credit, '1250.5000');
    assert.equal(tb.balanced, true);
  });
  it('follows a rejection and a reversal', async () => {
    const good = await send(admin, 'JOURNALS', `journal_ref,date,narration,account_code,debit,credit\nJ1,2026-02-01,First,${cash.code},10,\nJ1,2026-02-01,First,${revenue.code},,10\nJ2,2026-02-02,Second,${cash.code},20,\nJ2,2026-02-02,Second,${revenue.code},,20\n`, w.entityId);
    assert.equal(good.body.status, 'VALIDATED', JSON.stringify(good.body));
    const committed = (await admin.post(`/org/imports/${good.body.id}/commit`)).body;
    assert.equal(committed.journals.length, 2);
    const [a, b] = committed.journals.map((j: any) => j.journal_id);
    assert.equal((await w.sessions.checker.post(`/journals/${a}/reject`, { reason: 'No' })).status, 200);
    assert.equal((await admin.get(`/org/imports/${good.body.id}`)).body.status, 'REJECTED');
    assert.equal((await w.sessions.checker.get(`/journals/${a}`)).status, 404, 'rejected import journal is discarded');
    await w.approveAndPost(b);
    const reversed = await w.sessions.checker.post(`/journals/${b}/reverse`, { journalDate: '2026-02-03', reason: 'Oops' });
    assert.equal(reversed.status < 300, true, JSON.stringify(reversed.body));
    assert.equal((await admin.get(`/org/imports/${good.body.id}`)).body.status, 'REVERSED');
  });
  it('keeps tenants and permissions apart', async () => {
    const list = (await admin.get('/org/imports')).body;
    assert.ok(list.length);
    await w.db.run(`INSERT INTO role_permissions (role_code, permission_code) VALUES ('AUDITOR','imports.manage')`);
    await w.db.run(`DELETE FROM role_permissions WHERE role_code = 'AUDITOR' AND permission_code = 'imports.manage'`);
    assert.equal((await w.sessions.stranger.get(`/org/imports/${list[0].id}`)).status, 404, 'CONTROLLER in another tenant');
    assert.equal((await w.sessions.stranger.post(`/org/imports/${list[0].id}/commit`)).status, 404);
    assert.equal((await w.sessions.auditor.get('/org/imports')).status, 403);
    assert.equal((await maker.post('/org/imports', { kind: 'ACCOUNTS', fileName: 'a', csv: 'a' })).status, 403);
  });
});

describe('administration', () => {
  it('saves organisation settings', async () => {
    assert.equal((await maker.get('/org/settings')).status, 403);
    assert.equal((await admin.patch('/org/settings', { legalName: 'Test Company Ltd', billingCountry: 'Q1' })).status, 422);
    assert.equal((await admin.patch('/org/settings', { legalName: 'Test Company Ltd', defaultLocale: 'en-GB' })).status, 200);
    const s = (await admin.get('/org/settings')).body;
    assert.equal(s.legal_name, 'Test Company Ltd');
    assert.equal(s.default_locale, 'en-GB');
  });
  it('maintains standards and protects those in use', async () => {
    const data = (await admin.get('/org/standards')).body;
    assert.equal(data.standards.find((s: any) => s.code === 'IFRS').in_use, true);
    assert.equal((await admin.req('PUT', '/org/standards', { standards: [], jurisdictions: ['US', 'JP'] })).status, 409);
    assert.equal((await admin.req('PUT', '/org/standards', { standards: ['IFRS'], jurisdictions: ['US', 'JP', 'GB'] })).status, 200);
    assert.equal((await admin.get('/org/standards')).body.jurisdictions.find((j: any) => j.code === 'GB').selected, true);
    assert.equal((await w.sessions.stranger.get('/org/standards')).status, 403);
  });
  it('versions formulas read-only', async () => {
    const list = (await w.sessions.auditor.get('/org/formulas')).body;
    assert.ok(list.length > 3);
    const key = list[0].key;
    assert.equal(list[0].version, 1);
    await w.db.run(`UPDATE kpi_definitions SET formula = CONCAT(formula, ' (rev)') WHERE kpi_key = ?`, [key]);
    const again = (await admin.get('/org/formulas')).body.find((f: any) => f.key === key);
    assert.equal(again.version, 2);
    assert.equal(again.history.length, 2);
    await assert.rejects(w.db.run('DELETE FROM formula_versions'), /immutable/);
    assert.ok((await admin.patch('/org/formulas', {})).status >= 400, 'no write route');
  });
  it('shows only what is connected', async () => {
    const list = (await admin.get('/org/integrations')).body;
    assert.equal(list.find((i: any) => i.code === 'calc-engine').status, 'CONNECTED');
    assert.equal(list.find((i: any) => i.code === 'email').status, 'NOT_CONNECTED');
    assert.equal(list.find((i: any) => i.code === 'bank-feeds').status, 'NOT_CONNECTED');
    assert.equal((await maker.get('/org/integrations')).status, 403);
  });
  it('points the module rows at the screens', async () => {
    const modules = (await admin.get('/context')).body.modules;
    const route = (code: string) => modules.find((m: any) => m.code === code)?.route;
    assert.equal(route('org-settings'), '/administration/organisation');
    assert.equal(route('data-imports'), '/integrations/files');
    assert.equal(route('billing'), '/administration/billing');
    // Reports & Analytics group since migration 093; views of the reports page carry ?view=.
    assert.equal(route('custom-reports'), '/reporting');
    assert.equal(route('fin-analytics'), '/reporting?view=analytics');
    assert.equal(route('account'), '/workspace/account');
  });
});

describe('account panel', () => {
  it('is open to an employee, covers profile, access and preferences', async () => {
    const employee = await w.addUser('emp', 'EMPLOYEE', { allEntities: false, entityIds: [w.entityId] });
    const account = (await employee.get('/account')).body;
    assert.equal(account.roles[0].code, 'EMPLOYEE');
    assert.deepEqual(account.entities.map((e: any) => e.id), [w.entityId]);
    assert.ok((await employee.get('/context')).body.modules.some((m: any) => m.route === '/workspace/account'));
    assert.equal((await employee.patch('/account/profile', { name: 'Emma', locale: 'fr', timeZone: 'Europe/Paris' })).status, 200);
    assert.equal((await employee.patch('/account/profile', { timeZone: 'Mars/Olympus' })).status, 422);
    const me = (await employee.get('/account')).body.user;
    assert.equal(me.name, 'Emma');
    assert.equal(me.time_zone, 'Europe/Paris');
    assert.equal((await employee.req('PUT', '/account/notifications', { preferences: [{ topic: 'close', enabled: true }, { topic: 'approvals', enabled: false }] })).status, 200);
    const prefs = (await employee.get('/account')).body.notifications;
    assert.equal(prefs.find((n: any) => n.code === 'close').enabled, true);
    assert.equal(prefs.find((n: any) => n.code === 'approvals').enabled, false);
    assert.equal((await employee.req('PUT', '/account/notifications', { preferences: [{ topic: 'nope', enabled: true }] })).status, 422);
    assert.equal((await new Session().get('/account')).status, 401);
  });
});

describe('report builder', () => {
  let definition = '';
  const q = () => `entityId=${w.entityId}&periodId=${w.period['2026-01']}`;

  it('needs a known source and columns, and the right permission', async () => {
    assert.equal((await admin.post('/report-builder/definitions', { name: 'X', sourceCode: 'NOPE', columns: ['code'] })).status, 422);
    assert.equal((await admin.post('/report-builder/definitions', { name: 'X', sourceCode: 'TRIAL_BALANCE', columns: ['nope'] })).status, 422);
    assert.equal((await w.sessions.auditor.post('/report-builder/definitions', { name: 'X', sourceCode: 'TRIAL_BALANCE', columns: ['code'] })).status, 403);
  });
  it('runs a saved definition with the ledger figures and a filter', async () => {
    const created = await admin.post('/report-builder/definitions', { name: 'TB', sourceCode: 'TRIAL_BALANCE', columns: ['code', 'name', 'closing_debit', 'closing_credit'] });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    definition = created.body.id;
    const tb = (await w.sessions.checker.get(`/reports/trial-balance?${q()}`)).body;
    const run = (await admin.get(`/report-builder/definitions/${definition}/run?${q()}`)).body;
    assert.equal(run.rows.length, tb.rows.length);
    assert.equal(run.rows[0].closing_debit, tb.rows[0].closing_debit);
    assert.deepEqual(Object.keys(run.rows[0]), ['code', 'name', 'closing_debit', 'closing_credit']);
    const filtered = await admin.post('/report-builder/definitions', { name: 'TB one', sourceCode: 'TRIAL_BALANCE', columns: ['code'], filterText: tb.rows[0].code, isTemplate: true });
    const one = (await admin.get(`/report-builder/definitions/${filtered.body.id}/run?${q()}`)).body;
    assert.deepEqual(one.rows, [{ code: tb.rows[0].code }]);
    assert.equal((await admin.post(`/report-builder/definitions/${filtered.body.id}/clone`, { name: 'From template' })).status, 201);
    assert.equal((await admin.get('/report-builder/definitions')).body.filter((d: any) => d.is_template).length, 1);
  });
  it('refuses other tenants and entities out of reach', async () => {
    assert.equal((await w.sessions.stranger.get(`/report-builder/definitions/${definition}/run?${q()}`)).status, 404);
    assert.equal((await admin.get(`/report-builder/definitions/${definition}/run?entityId=${w.strangerEntityId}&periodId=${w.period['2026-01']}`)).status, 404);
    const restricted = await w.addUser('restricted', 'CONTROLLER', { allEntities: false, entityIds: [w.jpyEntityId] });
    assert.equal((await restricted.get(`/report-builder/definitions/${definition}/run?${q()}`)).status, 404);
  });
  it('exports with formulas neutralised in CSV and text in xlsx', async () => {
    const code = '=9999';
    const subtype = (await w.db.query(`SELECT a.subtype FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ? AND s.account_type = 'EXPENSE' LIMIT 1`, [tenantId]))[0].subtype;
    const coa = await admin.post('/org/imports', { kind: 'ACCOUNTS', fileName: 'x.csv', csv: `code,name,subtype\n"${code}","${FORMULA.replaceAll('"', '""')}",${subtype}\n` });
    assert.equal(coa.body.status, 'VALIDATED', JSON.stringify(coa.body));
    await admin.post(`/org/imports/${coa.body.id}/commit`);
    const [row] = await w.db.query('SELECT id FROM accounts WHERE tenant_id = ? AND code = ?', [tenantId, code]);
    const credit = (await w.db.query(`SELECT a.id FROM accounts a JOIN account_subtypes s ON s.code = a.subtype WHERE a.tenant_id = ? AND s.account_type = 'REVENUE' LIMIT 1`, [tenantId]))[0];
    const journal = await maker.post('/journals', {
      entityId: w.entityId, journalDate: '2026-01-15', narration: 'x',
      lines: [{ accountId: row.id, currency: 'USD', debit: '5' }, { accountId: credit.id, currency: 'USD', credit: '5' }],
    });
    assert.equal(journal.status, 201, JSON.stringify(journal.body));
    assert.equal((await maker.post(`/journals/${journal.body.id}/submit`)).status, 200);
    await w.approveAndPost(journal.body.id);

    const csv = await raw(`/report-builder/definitions/${definition}/export?${q()}&format=csv`, { headers: { cookie: admin.cookie } });
    assert.equal(csv.status, 200);
    assert.ok(csv.headers.get('content-disposition')!.includes('.csv'));
    const lines = parseCsv(await csv.text());
    const line = lines.find((l) => l[0] === "'=9999")!;
    assert.ok(line, 'code cell is neutralised');
    assert.equal(line[1], `'${FORMULA}`);
    assert.ok(!lines.flat().some((c) => c.startsWith('=')));
    assert.equal(line[2], '5.0000');
    // Every export opens with what the figures are: company, period, currency, who and when, and the state of the data.
    const about = Object.fromEntries(lines.filter((l) => l.length >= 2).map((l) => [l[0], l[1]]));
    assert.equal(about.Currency?.startsWith('USD'), true, JSON.stringify(about));
    assert.ok(about.Period?.includes('2026-01'));
    assert.ok(about['Generated by']);
    assert.ok(about['Posted ledger']?.startsWith('Balanced'), about['Posted ledger']);
    assert.ok('Latest calculation run for the period' in about);
    assert.ok(about.Disclosures?.includes('not zero'));

    const xlsx = await raw(`/report-builder/definitions/${definition}/export?${q()}&format=xlsx`, { headers: { cookie: admin.cookie } });
    assert.ok(xlsx.headers.get('content-type')!.includes('spreadsheetml'));
    const files = unzip(Buffer.from(await xlsx.arrayBuffer()));
    assert.ok(files['xl/worksheets/sheet1.xml'].includes('About this report'));
    assert.ok(!files['xl/worksheets/sheet2.xml'].includes('<f>'));
    assert.ok(files['xl/worksheets/sheet2.xml'].includes('=HYPERLINK(&quot;'));
    const pdf = await raw(`/report-builder/definitions/${definition}/export?${q()}&format=pdf`, { headers: { cookie: admin.cookie } });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    const body = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
    assert.ok(body.startsWith('%PDF-1.4') && body.trimEnd().endsWith('%%EOF'));
    assert.ok(body.includes('(About this report)'));
    // The cross-reference table points at each object exactly.
    const xref = Number(/startxref\n(\d+)/.exec(body)![1]);
    assert.ok(body.slice(xref).startsWith('xref'));
    for (const m of body.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)) assert.match(body.slice(Number(m[1]), Number(m[1]) + 12), /^\d+ 0 obj/);
    assert.equal((await raw(`/report-builder/definitions/${definition}/export?${q()}`)).status, 401);
  });
  it('builds a pack with commentary, and a final pack cannot change', async () => {
    const pack = await admin.post('/report-builder/packs', {
      entityId: w.entityId, periodId: w.period['2026-01'], title: 'January pack',
      sections: [{ sourceCode: 'INCOME_STATEMENT', commentary: 'Revenue from opening import.' }, { sourceCode: 'BALANCE_SHEET' }],
    });
    assert.equal(pack.status, 201, JSON.stringify(pack.body));
    const view = (await admin.get(`/report-builder/packs/${pack.body.id}`)).body;
    assert.equal(view.sections.length, 2);
    assert.ok(view.sections[0].rows.length > 0);
    assert.equal(view.sections[0].commentary, 'Revenue from opening import.');
    const section = view.sections[1].id;
    assert.equal((await admin.patch(`/report-builder/packs/${pack.body.id}/sections/${section}`, { commentary: 'Position.' })).status, 200);
    const file = await raw(`/report-builder/packs/${pack.body.id}/export`, { headers: { cookie: admin.cookie } });
    const files = unzip(Buffer.from(await file.arrayBuffer()));
    assert.ok(files['xl/worksheets/sheet1.xml'].includes('DRAFT: not finalised'));
    assert.ok(files['xl/worksheets/sheet2.xml'].includes('Revenue from opening import.'));
    assert.ok(files['xl/worksheets/sheet3.xml'].includes('Position.'));
    const packPdf = await raw(`/report-builder/packs/${pack.body.id}/export?format=pdf`, { headers: { cookie: admin.cookie } });
    assert.equal(packPdf.headers.get('content-type'), 'application/pdf');
    const deck = await raw(`/report-builder/packs/${pack.body.id}/export?format=pptx`, { headers: { cookie: admin.cookie } });
    assert.ok(deck.headers.get('content-type')!.includes('presentationml'));
    const parts = unzip(Buffer.from(await deck.arrayBuffer()));
    const slideIds = [...parts['ppt/presentation.xml'].matchAll(/<p:sldId /g)].length;
    const slideFiles = Object.keys(parts).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    assert.ok(slideIds >= 3, 'cover plus a slide per section');
    assert.equal(slideIds, slideFiles.length);
    assert.ok(parts['ppt/slides/slide1.xml'].includes('About this report'));
    assert.ok(parts['ppt/slides/slide2.xml'].includes('<a:t>Revenue from opening import.</a:t></a:r></a:p></p:txBody></p:sp>'), 'commentary is the note under the title');
    // Every relationship points at a part that exists in the package.
    for (const [name, body] of Object.entries(parts).filter(([n]) => n.endsWith('.rels'))) {
      const base = name.replace(/_rels\/[^/]*\.rels$/, '');
      for (const m of body.matchAll(/Target="([^"]+)"/g)) {
        const target = new URL(m[1], `http://x/${base}`).pathname.slice(1);
        assert.ok(parts[target] !== undefined, `${name} -> ${target}`);
      }
    }
    for (const n of Object.keys(parts).filter((k) => k.endsWith('.xml') && k.startsWith('ppt/'))) {
      assert.ok(parts['[Content_Types].xml'].includes(`/${n}"`) || n.includes('_rels'), `${n} has a content type`);
    }
    assert.equal((await admin.post(`/report-builder/packs/${pack.body.id}/finalise`)).status, 200);
    assert.equal((await admin.post(`/report-builder/packs/${pack.body.id}/finalise`)).status, 409);
    assert.equal((await admin.patch(`/report-builder/packs/${pack.body.id}/sections/${section}`, { commentary: 'Changed' })).status, 409);
    await assert.rejects(w.db.run('UPDATE report_pack_sections SET commentary = ? WHERE id = ?', ['x', section]), /cannot change/);
    assert.equal((await w.sessions.stranger.get(`/report-builder/packs/${pack.body.id}`)).status, 404);
  });
  it('keeps schedule records', async () => {
    const created = await admin.post('/report-builder/schedules', { definitionId: definition, entityId: w.entityId, frequencyCode: 'MONTHLY', recipients: 'a@b.example', nextRunOn: '2026-12-01' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal((await admin.post('/report-builder/schedules', { definitionId: definition, entityId: w.entityId, frequencyCode: 'HOURLY', recipients: 'a', nextRunOn: '2026-12-01' })).status, 422);
    assert.equal((await admin.delete(`/report-builder/definitions/${definition}`)).status, 409);
    assert.equal((await admin.patch(`/report-builder/schedules/${created.body.id}`, { isActive: false })).status, 200);
    assert.equal((await admin.get('/report-builder/schedules')).body[0].is_active, 0);
  });
});

describe('billing rules', () => {
  it('lapses at the end of a trial or grace period, not before', () => {
    assert.equal(lapsed({ status: 'TRIAL', trial_ends_on: '2026-03-01', grace_ends_on: null }, '2026-03-01'), null);
    assert.ok(lapsed({ status: 'TRIAL', trial_ends_on: '2026-03-01', grace_ends_on: null }, '2026-03-02'));
    assert.equal(lapsed({ status: 'ACTIVE', trial_ends_on: null, grace_ends_on: null }, '2026-03-02'), null);
    assert.ok(lapsed({ status: 'ACTIVE', trial_ends_on: null, grace_ends_on: '2026-03-01' }, '2026-03-02'));
    assert.ok(lapsed({ status: 'CANCELLED', trial_ends_on: null, grace_ends_on: null }, '2026-03-02'));
  });
  it('adds a billing period without overflowing a short month', () => {
    assert.equal(addPeriod('2026-01-31', 'MONTHLY'), '2026-02-28');
    assert.equal(addPeriod('2026-11-30', 'QUARTERLY'), '2027-02-28');
    assert.equal(addPeriod('2024-02-29', 'ANNUAL'), '2025-02-28');
  });
});

describe('provider adapters, with fetch stubbed so no gateway is called', () => {
  const input = {
    checkoutId: 'c0ffee00-0000-4000-8000-000000000000', tenantId: 't', planName: 'Growth', amountMinor: '10890', currency: 'USD', billingPeriod: 'QUARTERLY',
    successUrl: 'https://app.example/ok', cancelUrl: 'https://app.example/no', customerEmail: 'a@b.example',
  };
  const capture = async (run: () => Promise<unknown>, reply: object) => {
    const original = globalThis.fetch;
    const calls: { url: string; init: RequestInit }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(reply), { status: 200 });
    }) as typeof fetch;
    try {
      return { result: await run(), call: calls[0] };
    } finally {
      globalThis.fetch = original;
    }
  };
  it('builds a Stripe hosted checkout', async () => {
    const env = { STRIPE_TEST_SECRET_KEY: 'sk_test_x' };
    const { result, call } = await capture(() => adapters.get('stripe')!.createCheckout('TEST', env, input), { id: 'cs_1', url: 'https://checkout.stripe.com/c/1' });
    assert.deepEqual(result, { url: 'https://checkout.stripe.com/c/1', providerRef: 'cs_1' });
    assert.equal(call.url, 'https://api.stripe.com/v1/checkout/sessions');
    assert.equal((call.init.headers as any).authorization, 'Bearer sk_test_x');
    const form = new URLSearchParams(String(call.init.body));
    assert.equal(form.get('mode'), 'subscription');
    assert.equal(form.get('line_items[0][price_data][unit_amount]'), '10890');
    assert.equal(form.get('line_items[0][price_data][recurring][interval_count]'), '3');
    assert.equal(form.get('metadata[checkout_id]'), input.checkoutId);
  });
  it('builds a Razorpay payment link', async () => {
    const env = { RAZORPAY_TEST_KEY_ID: 'rzp_test_k', RAZORPAY_TEST_KEY_SECRET: 's' };
    const { result, call } = await capture(() => adapters.get('razorpay')!.createCheckout('TEST', env, input), { id: 'plink_1', short_url: 'https://rzp.io/i/1' });
    assert.deepEqual(result, { url: 'https://rzp.io/i/1', providerRef: 'plink_1' });
    assert.equal(call.url, 'https://api.razorpay.com/v1/payment_links');
    assert.equal((call.init.headers as any).authorization, 'Basic ' + Buffer.from('rzp_test_k:s').toString('base64'));
    assert.equal(JSON.parse(String(call.init.body)).notes.checkout_id, input.checkoutId);
  });
  it('maps Stripe events', () => {
    const parse = (event: object) => adapters.get('stripe')!.parse(Buffer.from(JSON.stringify({ id: 'e', livemode: false, ...event })), {});
    const paid = parse({ type: 'checkout.session.completed', data: { object: { id: 'cs', payment_status: 'paid', metadata: { checkout_id: 'c' }, subscription: 'sub', customer: 'cus', amount_total: 10890, currency: 'usd' } } });
    assert.deepEqual([paid.type, paid.checkoutId, paid.subscriptionRef, paid.amountMinor, paid.currency], ['PAID', 'c', 'sub', '10890', 'USD']);
    assert.equal(parse({ type: 'checkout.session.completed', data: { object: { payment_status: 'unpaid' } } }).type, 'IGNORED');
    assert.equal(parse({ type: 'invoice.paid', data: { object: { billing_reason: 'subscription_create' } } }).type, 'IGNORED');
    const renewed = parse({ type: 'invoice.paid', data: { object: { billing_reason: 'subscription_cycle', amount_paid: 10890, currency: 'usd', parent: { subscription_details: { subscription: 'sub' } } } } });
    assert.deepEqual([renewed.type, renewed.subscriptionRef], ['RENEWED', 'sub']);
    assert.equal(parse({ type: 'invoice.payment_failed', data: { object: { subscription: 'sub', amount_due: 1 } } }).type, 'FAILED');
    assert.equal(parse({ type: 'customer.subscription.deleted', data: { object: { id: 'sub' } } }).subscriptionRef, 'sub');
    assert.equal(parse({ type: 'checkout.session.expired', data: { object: { metadata: { checkout_id: 'c' } } } }).type, 'CHECKOUT_CANCELLED');
  });
  it('maps Razorpay events and needs an event id', () => {
    const parse = (event: object, id = 'ev') => adapters.get('razorpay')!.parse(Buffer.from(JSON.stringify(event)), { 'x-razorpay-event-id': id });
    const paid = parse({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'pl', notes: { checkout_id: 'c' } } }, payment: { entity: { id: 'p', amount: 500, currency: 'INR' } } } });
    assert.deepEqual([paid.type, paid.checkoutId, paid.amountMinor, paid.currency], ['PAID', 'c', '500', 'INR']);
    assert.equal(parse({ event: 'payment_link.expired', payload: { payment_link: { entity: { notes: { checkout_id: 'c' } } } } }).type, 'CHECKOUT_CANCELLED');
    assert.throws(() => parse({ event: 'payment_link.paid' }, ''), /event id/);
  });
});
