import { type BeforeApplicationShutdown, Inject, Injectable } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { config } from '../../config.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { capabilityProblem, clearAccessCache, limitProblem, moduleProblem, resourceForPath } from './billing-rules.js';
import { countApiRequest, flushApiRequests } from './metering.js';
import { sha256, verifyPassword } from './crypto.js';

export const SESSION_COOKIE = 'fin_session';

/** Issues a tenant session the shared AuthGuard accepts, with a unique id so its row can be revoked. */
export async function issueSession(db: Queryable, req: any, res: any, userId: string, tenantId: string) {
  const hours = await getSetting(db, 'session_hours');
  const token = jwt.sign({}, config.jwtSecret, { subject: userId, expiresIn: `${hours}h`, algorithm: 'HS256', jwtid: crypto.randomUUID() });
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: config.isProduction, path: '/', maxAge: hours * 3600 * 1000 });
  await recordSession(db, req, token, userId, tenantId, Date.now() + hours * 3600_000);
}

async function recordSession(db: Queryable, req: any, token: string, userId: string, tenantId: string, expiresMs: number) {
  const now = timestamp();
  await db.run(
    `INSERT IGNORE INTO user_sessions (id, user_id, tenant_id, token_hash, ip, user_agent, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), userId, tenantId, sha256(token), String(req.ip ?? '').slice(0, 64) || null, String(req.headers?.['user-agent'] ?? '').slice(0, 255) || null,
      now, now, new Date(expiresMs).toISOString().slice(0, 23).replace('T', ' ')],
  );
}

const deny = (res: any, status: number, message: string, code: string) => res.status(status).json({ statusCode: status, message, code });

const MAX_CAPTURE = 1_000_000;
const parseCookies = cookieParser();

/** Reads the body ahead of the JSON parser, which skips a stream that has already ended. */
function capture(req: any, res: any, next: (error?: unknown) => void, json: boolean) {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size <= MAX_CAPTURE) chunks.push(chunk);
  });
  req.on('end', () => {
    if (size > MAX_CAPTURE) return deny(res, 413, 'The request is too large.', 'TOO_LARGE');
    req.rawBody = Buffer.concat(chunks);
    req._body = true;
    req.body = {};
    if (json) {
      try {
        req.body = JSON.parse(req.rawBody.toString('utf8'));
      } catch { /* The route's own validation refuses an empty body. */ }
    }
    next();
  });
  req.on('error', next);
}

/**
 * Applies to every request, in front of the shared AuthGuard: revoked sessions, suspended tenants,
 * two-step verification on the password route, and plan limits on the shared create routes.
 * It only ever refuses, so anything it passes still goes through AuthGuard and RequirePermission.
 *
 * It installs from the constructor because providers are built before Nest registers its body
 * parser and routes, and onModuleInit runs after them, which is too late to stand in front of a
 * route. That is also what lets a webhook's raw bytes be kept, so main.ts needs no change.
 */
@Injectable()
export class PlatformGate implements BeforeApplicationShutdown {
  /** Request counts still in memory are written before the API stops. */
  async beforeApplicationShutdown() {
    await flushApiRequests(this.db).catch(() => undefined);
  }

  constructor(@Inject(DB) private db: Db, @Inject(HttpAdapterHost) host: HttpAdapterHost) {
    host.httpAdapter.use((req: any, res: any, next: (error?: unknown) => void) => {
      const proceed = (error?: unknown) => {
        if (error) return next(error);
        return parseCookies(req, res, () => this.handle(req, res).then((go) => { if (go) next(); }, next));
      };
      const url = String(req.originalUrl ?? req.url);
      if (req.method === 'POST' && (url.startsWith('/api/billing/webhook/') || url.startsWith('/api/webhooks/'))) return capture(req, res, proceed, false);
      if (req.method === 'POST' && url.split('?')[0] === '/api/auth/login') return capture(req, res, proceed, true);
      return proceed();
    });
  }

  /**
   * A support session opened by a platform operator. It lives only while its request is ACTIVE, unrevoked and unexpired,
   * so revoking the request (one or all) ends a session already in use. It never writes: posting, approving, paying or
   * deleting as a customer would defeat their maker-checker and audit trail, so every scope is read-only. Every request
   * is written to impersonation_audit_log. A token without a request id comes from before this rule and is refused.
   */
  private async impersonation(req: any, res: any, claims: jwt.JwtPayload, hash: string, path: string) {
    const end = async (message: string, code: string) => {
      await this.db.run('UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', [timestamp(), hash]);
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      deny(res, 401, message, code);
      return false;
    };
    const [request] = claims.imp
      ? await this.db.query('SELECT id, operator_id, tenant_id, status, revoked_at, expires_at FROM impersonation_requests WHERE id = ?', [claims.imp])
      : [];
    const log = (action: string) => this.db.run(
      `INSERT INTO impersonation_audit_log (id, impersonation_id, operator_id, tenant_id, action, endpoint, method, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [crypto.randomUUID(), request.id, request.operator_id, request.tenant_id, action, path.slice(0, 255), String(req.method).slice(0, 16), timestamp()],
    );
    if (!request || request.operator_id !== claims.impersonated_by) return end('This support session is not recognised.', 'IMPERSONATION_INVALID');
    const expired = Date.parse(`${String(request.expires_at).replace(' ', 'T')}Z`) <= Date.now();
    if (request.status !== 'ACTIVE' || request.revoked_at || expired) {
      await log(request.revoked_at || request.status === 'REVOKED' ? 'REFUSED_REVOKED' : 'REFUSED_EXPIRED');
      return end('This support session has ended.', 'IMPERSONATION_ENDED');
    }
    if (req.method === 'POST' && path === '/api/auth/exit-impersonation') {
      // Ending the request, not only this cookie's session row, so no copy of the token works afterwards.
      await this.db.run(`UPDATE impersonation_requests SET status = 'EXPIRED', revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, [timestamp(), request.id]);
      await log('SESSION_ENDED');
      return true;
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && path !== '/api/auth/logout') {
      await log('WRITE_REFUSED');
      deny(res, 403, 'A support session can read but not change this organisation’s data.', 'IMPERSONATION_READ_ONLY');
      return false;
    }
    await log('REQUEST');
    return true;
  }

  private async passwordRoute(req: any, res: any) {
    const email = String(req.body?.email ?? '').toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) return true;
    const [user] = await this.db.query(
      `SELECT u.password_hash, s.status, m.confirmed_at FROM users u
       LEFT JOIN tenant_status s ON s.tenant_id = u.tenant_id
       LEFT JOIN user_mfa m ON m.user_id = u.id WHERE u.email = ? AND u.is_active = 1`,
      [email],
    );
    if (!user || !(user.status === 'SUSPENDED' || user.confirmed_at)) return true;
    // A wrong password falls through to the normal failure, so this reveals nothing about the account.
    if (!(await verifyPassword(password, user.password_hash))) return true;
    if (user.status === 'SUSPENDED') deny(res, 403, 'This organisation is suspended. Contact your administrator.', 'TENANT_SUSPENDED');
    else deny(res, 403, 'This account uses two-step verification. Sign in at /sign-in.', 'MFA_REQUIRED');
    return false;
  }

  /**
   * Counting and creating are separate steps, so parallel requests could each see room for one more. Creates that
   * count against a limit therefore run one at a time per organisation and limit: a named database lock is taken,
   * the limit is checked inside it, and the lock is held until the response has finished, by which time the created
   * record is committed and the next request counts it.
   */
  private withinLimit(req: any, res: any, tenantId: string, resource: string): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      const finished = new Promise<void>((done) => { res.once('finish', done); res.once('close', done); });
      this.db.tx(async (q) => {
        const name = `finai:limit:${tenantId}:${resource}`;
        const [{ got }] = await q.query('SELECT GET_LOCK(?, 15) AS got', [name]);
        if (!Number(got)) {
          deny(res, 409, 'Another request for the same limit is still running. Try again.', 'LIMIT_BUSY');
          resolve(false);
          return;
        }
        try {
          const problem = await limitProblem(q, tenantId, resource as any);
          if (problem) {
            deny(res, 403, problem.message, problem.code);
            resolve(false);
            return;
          }
          resolve(true);
          await finished;
        } finally {
          await q.query('SELECT RELEASE_LOCK(?)', [name]);
        }
      }).catch(reject);
    });
  }

  private async handle(req: any, res: any): Promise<boolean> {
    const path: string = req.path;
    if (!path.startsWith('/api/')) return true;
    // Operator, billing and gateway writes can change what an organisation may use: the shared access result goes.
    if (req.method !== 'GET' && /^\/api\/(platform|billing|org)\//.test(path)) res.once('finish', clearAccessCache);
    if (req.method === 'POST' && path === '/api/auth/login') return this.passwordRoute(req, res);

    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) return true;
    let claims: jwt.JwtPayload;
    try {
      claims = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    } catch {
      return true; // AuthGuard answers this.
    }
    const hash = sha256(token);
    if (claims.is_impersonated && !(await this.impersonation(req, res, claims, hash, path))) return false;
    if (req.method === 'POST' && (path === '/api/auth/logout' || path === '/api/auth/exit-impersonation')) {
      await this.db.run('UPDATE user_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', [timestamp(), hash]);
      return true;
    }
    const [row] = await this.db.query(
      `SELECT u.tenant_id, st.status AS tenant_status, sec.sessions_valid_after, m.confirmed_at, o.mfa_required,
         s.id AS session_id, s.revoked_at, s.last_seen_at
       FROM users u
       LEFT JOIN tenant_status st ON st.tenant_id = u.tenant_id
       LEFT JOIN user_security sec ON sec.user_id = u.id
       LEFT JOIN user_mfa m ON m.user_id = u.id
       LEFT JOIN organisation_settings o ON o.tenant_id = u.tenant_id
       LEFT JOIN user_sessions s ON s.token_hash = ?
       WHERE u.id = ?`,
      [hash, claims.sub],
    );
    if (!row) return true;
    if (row.tenant_status === 'SUSPENDED') {
      deny(res, 401, 'This organisation is suspended. Contact your administrator.', 'TENANT_SUSPENDED');
      return false;
    }
    const validAfter = row.sessions_valid_after ? Math.floor(Date.parse(`${String(row.sessions_valid_after).replace(' ', 'T')}Z`) / 1000) : 0;
    if (row.revoked_at || (claims.iat ?? 0) < validAfter) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      deny(res, 401, 'This session has been signed out.', 'SESSION_REVOKED');
      return false;
    }
    if (!row.session_id) await recordSession(this.db, req, token, claims.sub as string, row.tenant_id, (claims.exp ?? 0) * 1000);
    else if (Date.parse(`${String(row.last_seen_at).replace(' ', 'T')}Z`) < Date.now() - 60_000) {
      await this.db.run('UPDATE user_sessions SET last_seen_at = ? WHERE id = ?', [timestamp(), row.session_id]);
    }
    if (row.mfa_required && !row.confirmed_at && !/^\/api\/(security|auth|context|account)(\/|$)/.test(path)) {
      deny(res, 403, 'Your organisation requires two-step verification. Set it up under My Account first.', 'MFA_ENROLMENT_REQUIRED');
      return false;
    }
    const excluded = await moduleProblem(this.db, row.tenant_id, path);
    if (excluded) {
      deny(res, 403, excluded.message, excluded.code);
      return false;
    }
    res.once('finish', () => countApiRequest(this.db, row.tenant_id));
    const capability = await capabilityProblem(this.db, row.tenant_id, req.method, path);
    if (capability) {
      deny(res, 403, capability.message, capability.code);
      return false;
    }
    if (req.method === 'POST') {
      const resource = resourceForPath(path);
      if (resource) return this.withinLimit(req, res, row.tenant_id, resource);
    }
    return true;
  }
}
