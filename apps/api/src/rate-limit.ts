import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { DB, type Db, getSetting } from './db/db.js';

/** Unauthenticated routes that take a secret or create an account: where guessing and stuffing happen. */
const AUTH_ROUTES = new Set([
  '/api/auth/login', '/api/onboarding', '/api/security/login', '/api/security/login/mfa', '/api/security/invitations/inspect',
  '/api/security/invitations/accept', '/api/security/oidc/start', '/api/platform/auth/login',
  '/api/public/contact', '/api/public/password/forgot', '/api/public/password/reset', '/api/public/email/verify',
]);
const UNLIMITED = new Set(['/api/health', '/api/ready']);
const SETTINGS_TTL_MS = 30_000;
const MAX_KEYS = 50_000;

/**
 * Requests per minute, counted in fixed one-minute windows, with limits from platform settings (0 turns one off).
 * Sign-in routes count per address; everything else counts per session, or per address without one.
 *
 * Counts live in this process, like the sign-in lockout, so several API instances would each allow the limit.
 * Installed from the constructor for the same reason as PlatformGate: it has to stand in front of the routes.
 */
@Injectable()
export class RateLimiter {
  private windows = new Map<string, { window: number; count: number }>();
  private limits: { auth: number; api: number; at: number } | null = null;

  constructor(@Inject(DB) private db: Db, @Inject(HttpAdapterHost) host: HttpAdapterHost) {
    host.httpAdapter.use((req: any, res: any, next: (error?: unknown) => void) => {
      this.check(req, res).then((go) => { if (go) next(); }, next);
    });
  }

  /** Drops the cached limits so a changed setting applies on the next request rather than within half a minute. */
  reload() {
    this.limits = null;
  }

  private async settings() {
    if (!this.limits || Date.now() - this.limits.at > SETTINGS_TTL_MS) {
      const [auth, api] = await Promise.all([getSetting(this.db, 'auth_requests_per_minute'), getSetting(this.db, 'api_requests_per_minute')]);
      this.limits = { auth, api, at: Date.now() };
    }
    return this.limits;
  }

  private async check(req: any, res: any): Promise<boolean> {
    const path = String(req.path ?? '');
    if (!path.startsWith('/api/') || UNLIMITED.has(path)) return true;
    const limits = await this.settings();
    const ip = String(req.ip ?? req.socket?.remoteAddress ?? '');
    const isAuth = req.method === 'POST' && AUTH_ROUTES.has(path);
    const limit = isAuth ? limits.auth : limits.api;
    if (limit <= 0) return true;
    const session = isAuth ? null : cookieValue(req.headers.cookie);
    const key = isAuth ? `auth:${ip}` : session ? `session:${createHash('sha256').update(session).digest('hex')}` : `ip:${ip}`;

    const window = Math.floor(Date.now() / 60_000);
    const entry = this.windows.get(key);
    if (!entry || entry.window !== window) {
      if (this.windows.size >= MAX_KEYS) this.prune(window);
      this.windows.set(key, { window, count: 1 });
      return true;
    }
    entry.count += 1;
    if (entry.count <= limit) return true;
    res.setHeader('Retry-After', String(60 - Math.floor((Date.now() / 1000) % 60)));
    res.status(429).json({ statusCode: 429, message: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' });
    return false;
  }

  private prune(window: number) {
    for (const [key, entry] of this.windows) if (entry.window !== window) this.windows.delete(key);
  }
}

/** The tenant or operator session cookie, read without depending on cookie-parser having run yet. */
function cookieValue(header: unknown): string | null {
  const match = /(?:^|;\s*)(fin_session|fin_operator)=([^;]+)/.exec(String(header ?? ''));
  return match ? match[2] : null;
}
