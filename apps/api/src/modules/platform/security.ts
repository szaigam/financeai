import {
  Body, ConflictException, Controller, Delete, ForbiddenException, Get, GoneException, HttpCode, HttpException, Inject, Injectable, NotFoundException, Param,
  Patch, Post, Put, Query, Req, Res, UnauthorizedException, UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { assertCompanyRoles, assertRoleCodes, type CompanyRole, createUser, setCompanyRoles } from '../../admin/provision.js';
import { type Actor, CurrentActor, hashPassword, Public, RequirePermission } from '../../auth/auth.js';
import { config } from '../../config.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit, loadEntity } from '../../ledger/entities.js';
import { limitProblem } from './billing-rules.js';
import {
  base32Decode, base32Encode, normaliseRecovery, otpauthUri, pkceChallenge, randomToken, recoveryCode, seal, sha256, unseal, verifyIdToken, verifyPassword, verifyTotp,
} from './crypto.js';
import { issueSession, SESSION_COOKIE } from './gate.js';
import { randomBytes } from 'node:crypto';

const OIDC_COOKIE = 'fin_oidc';
export const appUrl = () => (process.env.APP_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 23).replace('T', ' ');

const LoginBody = z.object({ email: z.string().email(), password: z.string().min(1) });
const MfaLoginBody = z.object({ challenge: z.string().min(1), code: z.string().optional(), recoveryCode: z.string().optional() });
const CodeBody = z.object({ code: z.string().min(1) });
const PasswordConfirm = z.object({ password: z.string().min(1), code: z.string().min(1).optional() });
const PasswordChange = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(1).max(200) });
const InviteBody = z.object({
  email: z.string().email().max(190), name: z.string().min(1).max(160), roles: z.array(z.string()).default([]),
  allEntities: z.boolean().default(true), entityIds: z.array(z.string()).default([]),
  companyRoles: z.array(z.object({ entityId: z.string().min(1), roleCode: z.string().min(1) })).max(500).default([]),
});
const AcceptBody = z.object({ token: z.string().min(16), password: z.string().min(1).max(200) });
const TokenBody = z.object({ token: z.string().min(16) });
const ProviderBody = z.object({
  name: z.string().min(1).max(96), issuer: z.string().url().max(190), clientId: z.string().min(1).max(190), clientSecret: z.string().min(1).max(300),
  emailDomain: z.string().min(3).max(190).transform((d) => d.toLowerCase()), scopes: z.string().max(190).default('openid email profile'),
});
const ProviderPatch = patchOf(ProviderBody).extend({ isActive: z.boolean().optional() });
const StartBody = z.object({ email: z.string().email() });
const ProfileBody = z.object({ name: z.string().min(1).max(160).optional(), locale: z.string().min(2).max(16).optional(), timeZone: z.string().min(1).max(64).optional() });
const PrefsBody = z.object({ preferences: z.array(z.object({ topic: z.string().min(1), enabled: z.boolean() })).max(100) });

export async function assertPasswordLength(db: Queryable, password: string) {
  const min = await getSetting(db, 'password_min_length');
  if (password.length < min) throw new UnprocessableEntityException(`Use a password of at least ${min} characters.`);
}

/** Issuers are entered by tenants, so the API must not be steerable at its own network. */
export function assertIssuerUrl(value: string) {
  const url = new URL(value);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (config.isProduction) {
    const privateHost = loopback || /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/.test(url.hostname);
    if (url.protocol !== 'https:' || privateHost) throw new UnprocessableEntityException('The issuer must be a public https address.');
  } else if (url.protocol !== 'https:' && !loopback) {
    throw new UnprocessableEntityException('The issuer must use https.');
  }
}

async function fetchJson(url: string, init?: RequestInit) {
  assertIssuerUrl(url);
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Identity provider answered ${res.status}`);
  return res.json() as Promise<any>;
}

@Injectable()
export class SecurityService {
  constructor(@Inject(DB) private db: Db) {}

  async lockedOut(key: string) {
    const [row] = await this.db.query('SELECT locked_until FROM login_failures WHERE login_key = ?', [key]);
    return Boolean(row?.locked_until && row.locked_until > timestamp());
  }

  async recordFailure(key: string) {
    const [max, minutes] = await Promise.all([getSetting(this.db, 'login_max_failures'), getSetting(this.db, 'login_lockout_minutes')]);
    await this.db.run(
      'INSERT INTO login_failures (login_key, failures) VALUES (?, 1) ON DUPLICATE KEY UPDATE failures = failures + 1', [key],
    );
    await this.db.run('UPDATE login_failures SET locked_until = ? WHERE login_key = ? AND failures >= ?', [inMinutes(minutes), key, max]);
  }

  async assertTenantActive(tenantId: string) {
    const [row] = await this.db.query('SELECT status FROM tenant_status WHERE tenant_id = ?', [tenantId]);
    if (row?.status === 'SUSPENDED') throw new ForbiddenException('This organisation is suspended. Contact your administrator.');
  }

  async login(req: any, res: any, input: z.infer<typeof LoginBody>) {
    const key = input.email.toLowerCase();
    if (await this.lockedOut(key)) throw new HttpException('Too many attempts. Try again later.', 429);
    const [user] = await this.db.query(
      'SELECT u.id, u.tenant_id, u.name, u.password_hash, m.confirmed_at FROM users u LEFT JOIN user_mfa m ON m.user_id = u.id WHERE u.email = ? AND u.is_active = 1', [key],
    );
    if (!user || !(await verifyPassword(input.password, user.password_hash))) {
      await this.recordFailure(key);
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    await this.assertTenantActive(user.tenant_id);
    await this.db.run('DELETE FROM login_failures WHERE login_key = ?', [key]);
    if (user.confirmed_at) {
      const challenge = randomToken();
      const minutes = await getSetting(this.db, 'mfa_challenge_minutes');
      await this.db.run('INSERT INTO mfa_challenges (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)', [crypto.randomUUID(), user.id, sha256(challenge), inMinutes(minutes)]);
      return { mfaRequired: true, challenge };
    }
    await issueSession(this.db, req, res, user.id, user.tenant_id);
    return { ok: true };
  }

  private async checkSecondFactor(userId: string, input: { code?: string; recoveryCode?: string }) {
    if (input.recoveryCode) {
      return (await this.db.run(
        'UPDATE user_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL',
        [timestamp(), userId, sha256(normaliseRecovery(input.recoveryCode))],
      )) === 1;
    }
    const [mfa] = await this.db.query('SELECT secret_enc, last_step FROM user_mfa WHERE user_id = ? AND confirmed_at IS NOT NULL', [userId]);
    if (!mfa || !input.code) return false;
    const step = verifyTotp(base32Decode(unseal(mfa.secret_enc)), input.code, Number(mfa.last_step));
    if (step === null) return false;
    // Compare-and-set, so two requests carrying the same code cannot both pass.
    return (await this.db.run('UPDATE user_mfa SET last_step = ? WHERE user_id = ? AND last_step < ?', [step, userId, step])) === 1;
  }

  async loginMfa(req: any, res: any, input: z.infer<typeof MfaLoginBody>) {
    const hash = sha256(input.challenge);
    const attempts = await getSetting(this.db, 'mfa_max_attempts');
    const counted = await this.db.run(
      'UPDATE mfa_challenges SET attempts = attempts + 1 WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ? AND attempts < ?', [hash, timestamp(), attempts],
    );
    if (!counted) throw new UnauthorizedException('This sign-in has expired. Start again.');
    const [challenge] = await this.db.query('SELECT user_id FROM mfa_challenges WHERE token_hash = ?', [hash]);
    if (!(await this.checkSecondFactor(challenge.user_id, input))) throw new UnauthorizedException('That code is not valid.');
    if (!(await this.db.run('UPDATE mfa_challenges SET consumed_at = ? WHERE token_hash = ? AND consumed_at IS NULL', [timestamp(), hash]))) {
      throw new UnauthorizedException('This sign-in has expired. Start again.');
    }
    const [user] = await this.db.query('SELECT id, tenant_id FROM users WHERE id = ? AND is_active = 1', [challenge.user_id]);
    if (!user) throw new UnauthorizedException('This sign-in has expired. Start again.');
    await this.assertTenantActive(user.tenant_id);
    await issueSession(this.db, req, res, user.id, user.tenant_id);
    return { ok: true, usedRecoveryCode: Boolean(input.recoveryCode) };
  }

  async mfaStatus(actor: Actor) {
    const [mfa] = await this.db.query('SELECT confirmed_at FROM user_mfa WHERE user_id = ?', [actor.id]);
    const [codes] = await this.db.query('SELECT COUNT(*) AS n FROM user_recovery_codes WHERE user_id = ? AND used_at IS NULL', [actor.id]);
    return { enabled: Boolean(mfa?.confirmed_at), recoveryCodesLeft: Number(codes.n) };
  }

  async enrol(actor: Actor) {
    const [existing] = await this.db.query('SELECT confirmed_at FROM user_mfa WHERE user_id = ?', [actor.id]);
    if (existing?.confirmed_at) throw new ConflictException('Two-step verification is already on.');
    const secret = base32Encode(randomBytes(20));
    await this.db.run(
      `INSERT INTO user_mfa (user_id, secret_enc, created_at) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE secret_enc = VALUES(secret_enc), last_step = 0`,
      [actor.id, seal(secret), timestamp()],
    );
    return { secret, uri: otpauthUri('FinanceAI', actor.email, secret) };
  }

  private async replaceRecoveryCodes(tx: Queryable, userId: string) {
    const codes = Array.from({ length: await getSetting(tx, 'mfa_recovery_codes') }, recoveryCode);
    await tx.run('DELETE FROM user_recovery_codes WHERE user_id = ?', [userId]);
    for (const code of codes) await tx.run('INSERT INTO user_recovery_codes (id, user_id, code_hash) VALUES (?, ?, ?)', [crypto.randomUUID(), userId, sha256(normaliseRecovery(code))]);
    return codes;
  }

  async confirm(actor: Actor, code: string) {
    const [mfa] = await this.db.query('SELECT secret_enc, confirmed_at FROM user_mfa WHERE user_id = ?', [actor.id]);
    if (!mfa) throw new ConflictException('Start setting up two-step verification first.');
    if (mfa.confirmed_at) throw new ConflictException('Two-step verification is already on.');
    const step = verifyTotp(base32Decode(unseal(mfa.secret_enc)), code, 0);
    if (step === null) throw new UnprocessableEntityException('That code is not valid. Check the clock on your device.');
    return this.db.tx(async (tx) => {
      await tx.run('UPDATE user_mfa SET confirmed_at = ?, last_step = ? WHERE user_id = ?', [timestamp(), step, actor.id]);
      const recoveryCodes = await this.replaceRecoveryCodes(tx, actor.id);
      await audit(tx, actor, 'mfa.enabled', 'user', actor.id);
      return { recoveryCodes };
    });
  }

  private async assertPassword(actor: Actor, password: string) {
    const [user] = await this.db.query('SELECT password_hash FROM users WHERE id = ?', [actor.id]);
    if (!(await verifyPassword(password, user.password_hash))) throw new ForbiddenException('The password is incorrect.');
  }

  async regenerate(actor: Actor, password: string) {
    await this.assertPassword(actor, password);
    if (!(await this.mfaStatus(actor)).enabled) throw new ConflictException('Two-step verification is off.');
    return this.db.tx(async (tx) => {
      const recoveryCodes = await this.replaceRecoveryCodes(tx, actor.id);
      await audit(tx, actor, 'mfa.recovery_regenerated', 'user', actor.id);
      return { recoveryCodes };
    });
  }

  async disable(actor: Actor, input: z.infer<typeof PasswordConfirm>) {
    await this.assertPassword(actor, input.password);
    if (!input.code || !(await this.checkSecondFactor(actor.id, { code: input.code }))) throw new ForbiddenException('That code is not valid.');
    const [org] = await this.db.query('SELECT mfa_required FROM organisation_settings WHERE tenant_id = ?', [actor.tenantId]);
    if (org?.mfa_required) throw new ForbiddenException('Your organisation requires two-step verification.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM user_recovery_codes WHERE user_id = ?', [actor.id]);
      await tx.run('DELETE FROM user_mfa WHERE user_id = ?', [actor.id]);
      await audit(tx, actor, 'mfa.disabled', 'user', actor.id);
    });
    return { ok: true };
  }

  async sessions(actor: Actor, req: any) {
    const current = sha256(req.cookies?.[SESSION_COOKIE] ?? '');
    const rows = await this.db.query(
      `SELECT id, ip, user_agent, created_at, last_seen_at, expires_at, token_hash FROM user_sessions
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC`,
      [actor.id, timestamp()],
    );
    return rows.map(({ token_hash, ...s }) => ({ ...s, current: token_hash === current }));
  }

  async revoke(actor: Actor, id: string) {
    const changed = await this.db.run('UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [timestamp(), id, actor.id]);
    if (!changed) throw new NotFoundException('Session not found.');
    await audit(this.db, actor, 'session.revoked', 'session', id);
    return { ok: true };
  }

  async changePassword(actor: Actor, req: any, res: any, input: z.infer<typeof PasswordChange>) {
    await this.assertPassword(actor, input.currentPassword);
    await assertPasswordLength(this.db, input.newPassword);
    const hash = await hashPassword(input.newPassword);
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, actor.id]);
      await tx.run('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [now, actor.id]);
      // Tokens the gate has not yet seen have no row to revoke, so they are cut off by issue time.
      await tx.run(
        'INSERT INTO user_security (user_id, sessions_valid_after) VALUES (?, ?) ON DUPLICATE KEY UPDATE sessions_valid_after = VALUES(sessions_valid_after)', [actor.id, now],
      );
      await audit(tx, actor, 'user.password_changed', 'user', actor.id);
    });
    await issueSession(this.db, req, res, actor.id, actor.tenantId);
    return { ok: true };
  }

  async invite(actor: Actor, input: z.infer<typeof InviteBody>) {
    const email = input.email.toLowerCase();
    if (!input.roles.length && !input.companyRoles.length) throw new UnprocessableEntityException('Give the person at least one role, for the organisation or for a company.');
    await assertRoleCodes(this.db, actor.tenantId, input.roles);
    await assertCompanyRoles(this.db, actor.tenantId, input.companyRoles);
    for (const id of [...input.entityIds, ...input.companyRoles.map((c) => c.entityId)]) await loadEntity(this.db, actor, id);
    const [taken] = await this.db.query('SELECT id FROM users WHERE email = ?', [email]);
    if (taken) throw new ConflictException('An account with this email already exists.');
    const problem = await limitProblem(this.db, actor.tenantId, 'users');
    if (problem) throw new ForbiddenException(problem);
    return this.createInvitation(this.db, actor.tenantId, actor.id, { ...input, email }, async (tx, id) => audit(tx, actor, 'invitation.created', 'invitation', id, { email, roles: input.roles, companyRoles: input.companyRoles }));
  }

  async createInvitation(
    db: Queryable, tenantId: string, createdBy: string,
    input: { email: string; name: string; roles: string[]; allEntities: boolean; entityIds: string[]; companyRoles?: CompanyRole[] },
    record: (tx: Queryable, id: string) => Promise<void>,
  ) {
    const token = randomToken();
    const id = crypto.randomUUID();
    const expires = new Date(Date.now() + (await getSetting(db, 'invitation_ttl_hours')) * 3_600_000).toISOString().slice(0, 23).replace('T', ' ');
    await db.run(
      `INSERT INTO invitations (id, tenant_id, email, name, roles, all_entities, entity_ids, company_roles, token_hash, expires_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, tenantId, input.email, input.name, input.roles.join(','), input.allEntities, input.entityIds.join(','),
        input.companyRoles?.length ? JSON.stringify(input.companyRoles) : null, sha256(token), expires, createdBy, timestamp()],
    );
    await record(db, id);
    // Email is not connected, so the link goes back to the person who sent it, once.
    return { id, token, link: `/invite?token=${token}`, expires_at: expires };
  }

  invitations(actor: Actor) {
    return this.db.query(
      `SELECT id, email, name, roles, company_roles, expires_at, accepted_at, revoked_at, created_at FROM invitations WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 200`, [actor.tenantId],
    );
  }

  async revokeInvitation(actor: Actor, id: string) {
    const changed = await this.db.run('UPDATE invitations SET revoked_at = ? WHERE id = ? AND tenant_id = ? AND accepted_at IS NULL AND revoked_at IS NULL', [timestamp(), id, actor.tenantId]);
    if (!changed) throw new NotFoundException('Invitation not found.');
    await audit(this.db, actor, 'invitation.revoked', 'invitation', id);
    return { ok: true };
  }

  async inspectInvitation(token: string) {
    const [row] = await this.db.query(
      `SELECT i.email, i.name, t.name AS organisation FROM invitations i JOIN tenants t ON t.id = i.tenant_id
       WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?`, [sha256(token), timestamp()],
    );
    if (!row) throw new GoneException('This invitation is no longer valid.');
    return row;
  }

  async acceptInvitation(input: z.infer<typeof AcceptBody>) {
    await assertPasswordLength(this.db, input.password);
    const hash = sha256(input.token);
    return this.db.tx(async (tx) => {
      // The claim comes first and is conditional, so a token works exactly once under concurrency too.
      const claimed = await tx.run(
        'UPDATE invitations SET accepted_at = ? WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?', [timestamp(), hash, timestamp()],
      );
      if (!claimed) throw new GoneException('This invitation is no longer valid.');
      const [invite] = await tx.query('SELECT * FROM invitations WHERE token_hash = ?', [hash]);
      await this.assertTenantActive(invite.tenant_id);
      const [taken] = await tx.query('SELECT id FROM users WHERE email = ?', [invite.email]);
      if (taken) throw new ConflictException('An account with this email already exists.');
      const problem = await limitProblem(tx, invite.tenant_id, 'users');
      if (problem) throw new ForbiddenException(problem);
      // A role or company named in the invitation may have been deleted or changed since it was sent.
      const roles: string[] = invite.roles ? invite.roles.split(',') : [];
      const companyRoles: CompanyRole[] = invite.company_roles ? JSON.parse(invite.company_roles) : [];
      await Promise.all([assertRoleCodes(tx, invite.tenant_id, roles), assertCompanyRoles(tx, invite.tenant_id, companyRoles)]).catch(() => {
        throw new UnprocessableEntityException('A role in this invitation no longer exists. Ask your administrator for a new invitation.');
      });
      const userId = await createUser(tx, invite.tenant_id, {
        email: invite.email, name: invite.name, password: input.password, roles,
        allEntities: Boolean(invite.all_entities), entityIds: invite.entity_ids ? invite.entity_ids.split(',') : [],
      });
      await setCompanyRoles(tx, userId, companyRoles);
      await tx.run('UPDATE invitations SET accepted_user_id = ? WHERE id = ?', [userId, invite.id]);
      await audit(tx, { id: userId, tenantId: invite.tenant_id, name: invite.name }, 'invitation.accepted', 'invitation', invite.id);
      return { ok: true, email: invite.email };
    });
  }

  providers(actor: Actor) {
    return this.db.query(
      'SELECT id, name, issuer, client_id, email_domain, scopes, is_active, created_at FROM oidc_providers WHERE tenant_id = ? ORDER BY name', [actor.tenantId],
    );
  }

  async createProvider(actor: Actor, input: z.infer<typeof ProviderBody>) {
    assertIssuerUrl(input.issuer);
    const [taken] = await this.db.query('SELECT id FROM oidc_providers WHERE email_domain = ?', [input.emailDomain]);
    if (taken) throw new ConflictException('This email domain is already linked to an identity provider.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO oidc_providers (id, tenant_id, name, issuer, client_id, client_secret_enc, email_domain, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, actor.tenantId, input.name, input.issuer.replace(/\/$/, ''), input.clientId, seal(input.clientSecret), input.emailDomain, input.scopes, timestamp()],
      );
      await audit(tx, actor, 'oidc.provider_created', 'oidc_provider', id, { issuer: input.issuer, emailDomain: input.emailDomain });
    });
    return { id };
  }

  async updateProvider(actor: Actor, id: string, input: z.infer<typeof ProviderPatch>) {
    const [row] = await this.db.query('SELECT * FROM oidc_providers WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Provider not found.');
    if (input.issuer) assertIssuerUrl(input.issuer);
    await this.db.tx(async (tx) => {
      await tx.run(
        'UPDATE oidc_providers SET name = ?, issuer = ?, client_id = ?, client_secret_enc = ?, email_domain = ?, scopes = ?, is_active = ? WHERE id = ?',
        [input.name ?? row.name, input.issuer?.replace(/\/$/, '') ?? row.issuer, input.clientId ?? row.client_id, input.clientSecret ? seal(input.clientSecret) : row.client_secret_enc,
          input.emailDomain ?? row.email_domain, input.scopes ?? row.scopes, input.isActive ?? Boolean(row.is_active), id],
      );
      await audit(tx, actor, 'oidc.provider_updated', 'oidc_provider', id, { isActive: input.isActive, issuer: input.issuer });
    });
    return { ok: true };
  }

  private redirectUri = () => `${appUrl()}/api/security/oidc/callback`;

  async startOidc(res: any, email: string) {
    const domain = email.toLowerCase().split('@')[1];
    const [provider] = await this.db.query('SELECT * FROM oidc_providers WHERE email_domain = ? AND is_active = 1', [domain]);
    if (!provider) throw new NotFoundException('Single sign-on is not set up for this email address.');
    let discovery: any;
    try {
      discovery = await fetchJson(`${provider.issuer}/.well-known/openid-configuration`);
    } catch {
      throw new UnprocessableEntityException('The identity provider cannot be reached.');
    }
    if (discovery.issuer !== provider.issuer) throw new UnprocessableEntityException('The identity provider returned a different issuer.');
    const state = randomToken();
    const nonce = randomToken();
    const verifier = randomToken(48);
    const browser = randomToken();
    await this.db.run(
      'INSERT INTO oidc_flows (state_hash, provider_id, nonce, code_verifier, browser_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      [sha256(state), provider.id, nonce, verifier, sha256(browser), inMinutes(await getSetting(this.db, 'oidc_flow_minutes'))],
    );
    // Lax, because the return from the provider is a cross-site navigation. It ties the flow to this browser.
    res.cookie(OIDC_COOKIE, browser, { httpOnly: true, sameSite: 'lax', secure: config.isProduction, path: '/api/security/oidc', maxAge: 15 * 60_000 });
    const url = new URL(discovery.authorization_endpoint);
    assertIssuerUrl(url.href);
    for (const [key, value] of Object.entries({
      response_type: 'code', client_id: provider.client_id, redirect_uri: this.redirectUri(), scope: provider.scopes, state, nonce,
      code_challenge: pkceChallenge(verifier), code_challenge_method: 'S256',
    })) url.searchParams.set(key, value);
    return { url: url.href };
  }

  /** Every failure takes the same path out; the code only says which step refused. */
  async oidcCallback(req: any, res: any, query: { state?: string; code?: string }) {
    res.clearCookie(OIDC_COOKIE, { path: '/api/security/oidc' });
    const fail = (reason: string) => res.redirect(302, `/sign-in?error=${reason}`);
    if (!query.state || !query.code) return fail('oidc_response');
    const stateHash = sha256(query.state);
    const consumed = await this.db.run('UPDATE oidc_flows SET consumed_at = ? WHERE state_hash = ? AND consumed_at IS NULL AND expires_at > ?', [timestamp(), stateHash, timestamp()]);
    if (!consumed) return fail('oidc_state');
    const [flow] = await this.db.query('SELECT * FROM oidc_flows WHERE state_hash = ?', [stateHash]);
    if (sha256(req.cookies?.[OIDC_COOKIE] ?? '') !== flow.browser_hash) return fail('oidc_state');
    const [provider] = await this.db.query('SELECT * FROM oidc_providers WHERE id = ? AND is_active = 1', [flow.provider_id]);
    if (!provider) return fail('oidc_provider');
    let claims: Record<string, any>;
    try {
      const discovery = await fetchJson(`${provider.issuer}/.well-known/openid-configuration`);
      const tokens = await fetchJson(discovery.token_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code', code: query.code, redirect_uri: this.redirectUri(),
          client_id: provider.client_id, client_secret: unseal(provider.client_secret_enc), code_verifier: flow.code_verifier,
        }),
      });
      const jwks = await fetchJson(discovery.jwks_uri);
      claims = verifyIdToken(tokens.id_token, { issuer: provider.issuer, audience: provider.client_id, nonce: flow.nonce, jwks });
    } catch (error) {
      return fail(/nonce/i.test((error as Error).message) ? 'oidc_nonce' : 'oidc_token');
    }
    const [identity] = await this.db.query('SELECT user_id FROM user_identities WHERE provider_id = ? AND subject = ?', [provider.id, claims.sub]);
    let userId = identity?.user_id;
    if (!userId) {
      // First sign-in links by verified email, only inside this provider's tenant and only for an existing user.
      const email = String(claims.email ?? '').toLowerCase();
      if (claims.email_verified !== true || email.split('@')[1] !== provider.email_domain) return fail('oidc_user');
      const [user] = await this.db.query('SELECT id FROM users WHERE email = ? AND tenant_id = ?', [email, provider.tenant_id]);
      if (!user) return fail('oidc_user');
      userId = user.id;
      await this.db.run('INSERT INTO user_identities (provider_id, subject, user_id, created_at) VALUES (?, ?, ?, ?)', [provider.id, claims.sub, userId, timestamp()]);
    }
    const [user] = await this.db.query('SELECT id, tenant_id, name FROM users WHERE id = ? AND tenant_id = ? AND is_active = 1', [userId, provider.tenant_id]);
    if (!user) return fail('oidc_user');
    const [status] = await this.db.query('SELECT status FROM tenant_status WHERE tenant_id = ?', [user.tenant_id]);
    if (status?.status === 'SUSPENDED') return fail('suspended');
    await issueSession(this.db, req, res, user.id, user.tenant_id);
    await audit(this.db, { id: user.id, tenantId: user.tenant_id, name: user.name }, 'user.signed_in_oidc', 'user', user.id, { issuer: provider.issuer });
    return res.redirect(302, '/overview');
  }

  async account(actor: Actor) {
    const [user] = await this.db.query('SELECT id, email, name, locale, time_zone, all_entities FROM users WHERE id = ?', [actor.id]);
    const [roles, entities, topics, prefs, mfa] = await Promise.all([
      this.db.query('SELECT r.code, r.name, r.description FROM user_roles ur JOIN roles r ON r.code = ur.role_code WHERE ur.user_id = ?', [actor.id]),
      this.db.query('SELECT id, name, functional_currency FROM legal_entities WHERE tenant_id = ? ORDER BY name', [actor.tenantId]),
      this.db.query('SELECT code, label, description, default_on FROM notification_topics ORDER BY sort_order'),
      this.db.query('SELECT topic_code, enabled FROM user_notification_prefs WHERE user_id = ?', [actor.id]),
      this.mfaStatus(actor),
    ]);
    return {
      user: { ...user, all_entities: Boolean(user.all_entities) },
      roles,
      entities: entities.filter((e) => actor.entityIds === null || actor.entityIds.includes(e.id)),
      notifications: topics.map((t) => {
        const pref = prefs.find((p) => p.topic_code === t.code);
        return { code: t.code, label: t.label, description: t.description, enabled: Boolean(pref ? pref.enabled : t.default_on) };
      }),
      mfa,
    };
  }

  async updateProfile(actor: Actor, input: z.infer<typeof ProfileBody>) {
    if (input.timeZone) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: input.timeZone });
      } catch {
        throw new UnprocessableEntityException('Unknown time zone.');
      }
    }
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE users SET name = ?, locale = ?, time_zone = ? WHERE id = ?', [input.name ?? actor.name, input.locale ?? actor.locale, input.timeZone ?? actor.timeZone, actor.id]);
      await audit(tx, actor, 'user.profile_updated', 'user', actor.id, input);
    });
    return { ok: true };
  }

  async setPreferences(actor: Actor, input: z.infer<typeof PrefsBody>) {
    const topics = (await this.db.query('SELECT code FROM notification_topics')).map((t) => t.code);
    if (input.preferences.some((p) => !topics.includes(p.topic))) throw new UnprocessableEntityException('Unknown notification type.');
    await this.db.tx(async (tx) => {
      for (const p of input.preferences) {
        await tx.run(
          'INSERT INTO user_notification_prefs (user_id, topic_code, enabled) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)', [actor.id, p.topic, p.enabled],
        );
      }
      await audit(tx, actor, 'user.notifications_updated', 'user', actor.id, input);
    });
    return { ok: true };
  }
}

@Controller('security')
export class SecurityController {
  constructor(@Inject(SecurityService) private security: SecurityService) {}

  @Public() @Post('login') @HttpCode(200)
  login(@Req() req: any, @Res({ passthrough: true }) res: any, @Body() body: unknown) {
    return this.security.login(req, res, parse(LoginBody, body));
  }

  @Public() @Post('login/mfa') @HttpCode(200)
  loginMfa(@Req() req: any, @Res({ passthrough: true }) res: any, @Body() body: unknown) {
    return this.security.loginMfa(req, res, parse(MfaLoginBody, body));
  }

  @Get('mfa')
  mfa(@CurrentActor() actor: Actor) { return this.security.mfaStatus(actor); }

  @Post('mfa/enrol') @HttpCode(200)
  enrol(@CurrentActor() actor: Actor) { return this.security.enrol(actor); }

  @Post('mfa/confirm') @HttpCode(200)
  confirm(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.security.confirm(actor, parse(CodeBody, body).code); }

  @Post('mfa/recovery-codes') @HttpCode(200)
  regenerate(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.security.regenerate(actor, parse(PasswordConfirm, body).password); }

  @Post('mfa/disable') @HttpCode(200)
  disable(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.security.disable(actor, parse(PasswordConfirm, body)); }

  @Get('sessions')
  sessions(@CurrentActor() actor: Actor, @Req() req: any) { return this.security.sessions(actor, req); }

  @Delete('sessions/:id')
  revoke(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.security.revoke(actor, id); }

  @Post('password') @HttpCode(200)
  password(@CurrentActor() actor: Actor, @Req() req: any, @Res({ passthrough: true }) res: any, @Body() body: unknown) {
    return this.security.changePassword(actor, req, res, parse(PasswordChange, body));
  }

  @Get('invitations') @RequirePermission('users.manage')
  invitations(@CurrentActor() actor: Actor) { return this.security.invitations(actor); }

  @Post('invitations') @RequirePermission('users.manage')
  invite(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.security.invite(actor, parse(InviteBody, body)); }

  @Public() @Post('invitations/inspect') @HttpCode(200)
  inspect(@Body() body: unknown) { return this.security.inspectInvitation(parse(TokenBody, body).token); }

  @Public() @Post('invitations/accept') @HttpCode(200)
  accept(@Body() body: unknown) { return this.security.acceptInvitation(parse(AcceptBody, body)); }

  @Delete('invitations/:id') @RequirePermission('users.manage')
  revokeInvitation(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.security.revokeInvitation(actor, id); }

  @Get('oidc/providers') @RequirePermission('org.manage')
  providers(@CurrentActor() actor: Actor) { return this.security.providers(actor); }

  @Post('oidc/providers') @RequirePermission('org.manage')
  createProvider(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.security.createProvider(actor, parse(ProviderBody, body)); }

  @Patch('oidc/providers/:id') @RequirePermission('org.manage')
  updateProvider(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.security.updateProvider(actor, id, parse(ProviderPatch, body));
  }

  @Public() @Post('oidc/start') @HttpCode(200)
  startOidc(@Res({ passthrough: true }) res: any, @Body() body: unknown) { return this.security.startOidc(res, parse(StartBody, body).email); }

  @Public() @Get('oidc/callback')
  callback(@Req() req: any, @Res() res: any, @Query() query: any) { return this.security.oidcCallback(req, res, query); }
}

@Controller('account')
export class AccountController {
  constructor(@Inject(SecurityService) private security: SecurityService) {}

  @Get()
  get(@CurrentActor() actor: Actor) { return this.security.account(actor); }

  @Patch('profile')
  profile(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.security.updateProfile(actor, parse(ProfileBody, body)); }

  @Put('notifications')
  notifications(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.security.setPreferences(actor, parse(PrefsBody, body)); }
}
