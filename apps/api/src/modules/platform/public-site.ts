import { createHash, randomBytes } from 'node:crypto';
import { Body, Controller, Get, HttpCode, HttpException, Inject, NotFoundException, Param, Patch, Post, Req, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, hashPassword, Public } from '../../auth/auth.js';
import { DB, type Db, getSetting, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import { operatorAudit } from './billing-rules.js';
import { gatewayState } from './gateways.js';
import { sendEmail } from './mailer.js';
import { OperatorArea, OperatorGuard } from './operator.js';

/**
 * What the public website reads and sends. Every figure comes from configuration: plans and limits from the plan
 * tables, features from the module catalogue, integrations from the connector catalogue and the platform's own
 * provider settings. Nothing here claims a connection, a payment or a delivery that did not happen.
 */

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const text = async (db: Db, key: string) => String((await db.query('SELECT value FROM platform_settings WHERE setting_key = ?', [key]))[0]?.value ?? '').trim();
const siteUrl = () => (process.env.APP_URL ?? process.env.PUBLIC_SITE_URL ?? '').replace(/\/$/, '');

const LIMIT_COLUMNS: Record<string, string> = {
  users: 'max_users', entities: 'max_entities', journals: 'max_monthly_journals', connections: 'max_connections',
  imports: 'max_monthly_imports', ai_tokens: 'max_monthly_ai_tokens', exports: 'max_monthly_exports',
};

const ContactBody = z.object({
  typeCode: z.string().min(1).max(16),
  name: z.string().trim().min(1, 'Enter your name.').max(120),
  email: z.string().trim().email('Enter a valid email address.').max(190),
  company: z.string().trim().max(160).optional().nullable(),
  subject: z.string().trim().min(1, 'Enter a subject.').max(160),
  message: z.string().trim().min(10, 'Write at least 10 characters.').max(5000),
  /** A field people never see; anything in it means an automated submission. */
  website: z.string().max(200).optional().nullable(),
});
const ForgotBody = z.object({ email: z.string().trim().email('Enter a valid email address.').max(190) });
const ResetBody = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(200) });
const VerifyBody = z.object({ token: z.string().min(20).max(200) });

/** Contact and reset requests per address per hour, counted in the database so every API instance shares the count. */
async function throttle(db: Db, req: any, bucket: string) {
  const limit = await getSetting(db, 'public_requests_per_hour');
  if (!limit) return sha(String(req.ip ?? req.socket?.remoteAddress ?? 'unknown'));
  const ip = sha(String(req.ip ?? req.socket?.remoteAddress ?? 'unknown'));
  const since = new Date(Date.now() - 3_600_000).toISOString().slice(0, 23).replace('T', ' ');
  const [row] = await db.query('SELECT COUNT(*) AS n FROM public_request_log WHERE kind = ? AND ip_hash = ? AND created_at > ?', [bucket, ip, since]);
  if (Number(row.n) >= limit) throw new HttpException('Too many requests from this address. Try again later.', 429);
  await db.run('INSERT INTO public_request_log (kind, ip_hash, created_at) VALUES (?, ?, ?)', [bucket, ip, timestamp()]);
  return ip;
}

async function emailReady(db: Db) {
  const [p] = await db.query("SELECT adapter, password_enc FROM platform_email_providers WHERE is_enabled = 1 AND adapter IN ('sendgrid','resend') ORDER BY is_default DESC LIMIT 1");
  return Boolean(p?.password_enc);
}

/** Issues a one-time link token; only its hash is stored. Earlier unused tokens of the same purpose stop working. */
export async function issueAccountToken(db: Db, userId: string, purpose: 'RESET' | 'VERIFY') {
  const token = randomBytes(32).toString('base64url');
  const minutes = purpose === 'RESET' ? await getSetting(db, 'password_reset_minutes') : (await getSetting(db, 'email_verification_hours')) * 60;
  const now = timestamp();
  await db.run('UPDATE account_tokens SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL', [now, userId, purpose]);
  await db.run(
    'INSERT INTO account_tokens (id, user_id, purpose, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [crypto.randomUUID(), userId, purpose, sha(token), new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 23).replace('T', ' '), now],
  );
  return { token, minutes };
}

/** Sends the verification email for a new account. The result is the provider's own answer, never assumed. */
export async function sendVerification(db: Db, user: { id: string; email: string; name: string }) {
  const { token, minutes } = await issueAccountToken(db, user.id, 'VERIFY');
  const link = `${siteUrl()}/verify-email?token=${token}`;
  return sendEmail(db, {
    to: [user.email], templateCode: 'EMAIL_VERIFICATION', subject: 'Confirm your email address for FinAI Suite',
    html: `<p>Hello ${escapeHtml(user.name)},</p><p>Confirm this address by opening the link below. It works once and expires in ${Math.round(minutes / 60)} hours.</p><p><a href="${link}">${link}</a></p><p>If you did not create an account, ignore this email.</p>`,
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

async function useToken(db: Db, token: string, purpose: 'RESET' | 'VERIFY') {
  const [row] = await db.query(
    'SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email, u.name, u.tenant_id FROM account_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.purpose = ? AND u.is_active = 1',
    [sha(token), purpose],
  );
  const expired = row && new Date(String(row.expires_at instanceof Date ? row.expires_at.toISOString() : `${String(row.expires_at).replace(' ', 'T')}Z`)).getTime() < Date.now();
  if (!row || row.used_at || expired) throw new UnprocessableEntityException('This link is no longer valid. Request a new one.');
  return row;
}

@Public()
@Controller('public')
export class PublicSiteController {
  constructor(@Inject(DB) private db: Db) {}

  /** Who operates the site and what it can do right now, for the header, footer, contact and legal pages. */
  @Get('site')
  async site() {
    const [types, signup, legal, contact, inbox, ready] = await Promise.all([
      this.db.query('SELECT code, label FROM contact_inquiry_types ORDER BY sort_order'),
      getSetting(this.db, 'signup_enabled'), text(this.db, 'site_legal_entity'), text(this.db, 'site_contact_email'),
      text(this.db, 'contact_inbox_email'), emailReady(this.db),
    ]);
    return {
      signup_enabled: signup === 1, legal_entity: legal || null, contact_email: contact || null, inquiry_types: types,
      email_delivery: ready ? 'AVAILABLE' : 'NOT_CONFIGURED', enquiries_emailed: Boolean(ready && inbox),
    };
  }

  /** Active plans as configured by the Super Admin, with their limits, modules and whether prices are confirmed. */
  @Get('plans')
  async plans() {
    const [plans, kinds, modules, groups, gateways] = await Promise.all([
      this.db.query('SELECT * FROM plans WHERE is_active = 1 ORDER BY sort_order'),
      this.db.query('SELECT code, label, noun, description FROM plan_limit_kinds ORDER BY sort_order'),
      this.db.query('SELECT pm.plan_code, m.code, m.label, m.parent_code FROM plan_modules pm JOIN modules m ON m.code = pm.module_code'),
      this.db.query('SELECT code, label FROM modules WHERE parent_code IS NULL ORDER BY sort_order'),
      this.db.query('SELECT code, display_name, mode, adapter, is_enabled FROM payment_gateways WHERE is_enabled = 1 ORDER BY sort_order'),
    ]);
    const checkout = gateways.map((g) => ({ code: g.code, name: g.display_name, mode: g.mode, configured: gatewayState(g).configured }));
    return {
      billing_periods: [...new Set(plans.map((p) => p.billing_period))],
      limit_kinds: kinds,
      groups,
      payments: {
        live: checkout.some((g) => g.mode === 'LIVE' && g.configured),
        test_only: checkout.length > 0 && !checkout.some((g) => g.mode === 'LIVE'),
        gateways: checkout.map(({ name, mode, configured }) => ({ name, mode, configured })),
      },
      plans: plans.map((p) => {
        const own = modules.filter((m) => m.plan_code === p.code);
        return {
          code: p.code, name: p.name, description: p.description, price: String(p.price), currency: p.currency, billing_period: p.billing_period,
          is_sample_price: Boolean(p.is_sample_price), trial_days: Number(p.trial_days), is_default: Boolean(p.is_default), is_recommended: Boolean(p.is_recommended),
          limits: Object.fromEntries(kinds.map((k) => [k.code, LIMIT_COLUMNS[k.code] && p[LIMIT_COLUMNS[k.code]] !== undefined ? (p[LIMIT_COLUMNS[k.code]] === null ? null : Number(p[LIMIT_COLUMNS[k.code]])) : null])),
          module_count: own.length,
          groups: groups.map((g) => ({ code: g.code, included: own.filter((m) => m.parent_code === g.code).length, total: modules.filter((m) => m.plan_code === p.code && m.parent_code === g.code).length })),
          modules: own.map((m) => m.code),
        };
      }),
    };
  }

  /** The module catalogue, with which plans include each module, so feature pages state availability from configuration. */
  @Get('features')
  async features() {
    const [modules, plans] = await Promise.all([
      this.db.query(
        `SELECT m.code, m.label, m.parent_code, m.description, m.release_state_code, s.is_customer_available
         FROM modules m JOIN module_release_states s ON s.code = m.release_state_code ORDER BY m.sort_order`,
      ),
      this.db.query('SELECT pm.plan_code, pm.module_code FROM plan_modules pm JOIN plans p ON p.code = pm.plan_code AND p.is_active = 1'),
    ]);
    return modules.map((m) => ({
      code: m.code, label: m.label, group: m.parent_code, description: m.description ?? null,
      available: Boolean(m.is_customer_available), release_state: m.release_state_code,
      plans: plans.filter((p) => p.module_code === m.code).map((p) => p.plan_code),
    }));
  }

  /**
   * Integrations from the connector catalogue. AVAILABLE works today with nothing to set up; BETA is built but has not
   * been proven against a live account of that provider; NOT_CONFIGURED needs a platform setting that is missing.
   */
  @Get('integrations')
  async integrations() {
    const rows = await this.db.query(
      'SELECT code, slug, label, category, acquisition_method, adapter, auth_kind, availability_note, oauth_spec, is_enabled FROM connector_types ORDER BY sort_order',
    );
    return rows.filter((r) => r.is_enabled).map((r) => {
      const env = (() => { try { return JSON.parse(r.oauth_spec ?? '{}')?.client_env as string | undefined; } catch { return undefined; } })();
      const platformApp = env ? Boolean(process.env[`${env}_CLIENT_ID`] && process.env[`${env}_CLIENT_SECRET`]) : null;
      const ready = r.auth_kind === 'FILE' || r.auth_kind === 'FEED_TOKEN';
      const status = ready ? 'AVAILABLE' : env && !platformApp ? 'NOT_CONFIGURED' : 'BETA';
      const needs = ready ? null
        : env && !platformApp ? `The platform's ${r.label} app is not registered yet; a company can still enter its own app credentials on the connection.`
          : r.auth_kind === 'OAUTH2' ? `Your own ${r.label} developer app credentials, then authorise the connection.`
            : r.auth_kind === 'API_KEY' ? 'An API key from a provider you hold a licence with.'
              : r.auth_kind === 'BASIC' ? 'A service endpoint and a technical user from your IT team.'
                : 'A reachable server on your network.';
      return { code: r.code, slug: r.slug, label: r.label, category: r.category, method: r.acquisition_method, note: r.availability_note, status, needs };
    });
  }

  @Post('contact')
  @HttpCode(201)
  async contact(@Body() body: unknown, @Req() req: any) {
    const input = parse(ContactBody, body);
    // Automated submissions are refused with the same answer a person would get for a validation problem.
    if (input.website) throw new UnprocessableEntityException('The enquiry could not be accepted.');
    if (!(await this.db.query('SELECT code FROM contact_inquiry_types WHERE code = ?', [input.typeCode])).length) {
      throw new UnprocessableEntityException('Choose what the enquiry is about.');
    }
    const ip = await throttle(this.db, req, 'contact');
    const inbox = await text(this.db, 'contact_inbox_email');
    let notification = 'NOT_CONFIGURED';
    const id = crypto.randomUUID();
    await this.db.run(
      `INSERT INTO contact_inquiries (id, type_code, name, email, company, subject, message, notification_status, ip_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
      [id, input.typeCode, input.name, input.email.toLowerCase(), input.company || null, input.subject, input.message, ip ?? null, timestamp()],
    );
    if (inbox) {
      const sent = await sendEmail(this.db, {
        to: [inbox], templateCode: 'CONTACT_ENQUIRY', subject: `[FinAI enquiry] ${input.subject}`,
        html: `<p><b>${escapeHtml(input.name)}</b> &lt;${escapeHtml(input.email)}&gt;${input.company ? `, ${escapeHtml(input.company)}` : ''}</p><p>Type: ${escapeHtml(input.typeCode)}</p><pre>${escapeHtml(input.message)}</pre>`,
      });
      notification = sent.status;
    }
    await this.db.run('UPDATE contact_inquiries SET notification_status = ? WHERE id = ?', [notification, id]);
    // Stored is what the form promises; whether staff were also emailed is reported as it happened.
    return { id, status: 'RECEIVED', notified_by_email: notification === 'SENT' };
  }

  /** Always the same answer whether or not the address has an account, so it cannot be used to find accounts. */
  @Post('password/forgot')
  @HttpCode(200)
  async forgot(@Body() body: unknown, @Req() req: any) {
    const { email } = parse(ForgotBody, body);
    await throttle(this.db, req, 'reset');
    const ready = await emailReady(this.db);
    if (!ready) return { accepted: true, email_delivery: 'NOT_CONFIGURED' };
    const [user] = await this.db.query('SELECT id, email, name FROM users WHERE email = ? AND is_active = 1', [email.toLowerCase()]);
    if (user) {
      const { token, minutes } = await issueAccountToken(this.db, user.id, 'RESET');
      const link = `${siteUrl()}/reset-password?token=${token}`;
      await sendEmail(this.db, {
        to: [user.email], templateCode: 'PASSWORD_RESET', subject: 'Reset your FinAI Suite password',
        html: `<p>Hello ${escapeHtml(user.name)},</p><p>Open the link below to choose a new password. It works once and expires in ${minutes} minutes.</p><p><a href="${link}">${link}</a></p><p>If you did not ask for this, ignore this email; your password has not changed.</p>`,
      });
    }
    return { accepted: true, email_delivery: 'AVAILABLE' };
  }

  @Post('password/reset')
  @HttpCode(200)
  async reset(@Body() body: unknown) {
    const { token, password } = parse(ResetBody, body);
    const min = await getSetting(this.db, 'password_min_length');
    if (password.length < min) throw new UnprocessableEntityException(`Use a password of at least ${min} characters.`);
    const row = await useToken(this.db, token, 'RESET');
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE account_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL', [now, row.id]);
      await tx.run('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(password), row.user_id]);
      // Every signed-in session ends: whoever knew the old password is signed out everywhere.
      await tx.run('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [now, row.user_id]);
      // Also sessions not yet recorded: the gate refuses any token issued before this moment (as "sign out everywhere" does).
      await tx.run('INSERT INTO user_security (user_id, sessions_valid_after) VALUES (?, ?) ON DUPLICATE KEY UPDATE sessions_valid_after = VALUES(sessions_valid_after)', [row.user_id, now]);
      await audit(tx, { id: row.user_id, tenantId: row.tenant_id, name: row.name }, 'account.password_reset', 'user', row.user_id, { via: 'email link' });
    });
    return { ok: true };
  }

  @Post('email/verify')
  @HttpCode(200)
  async verify(@Body() body: unknown) {
    const { token } = parse(VerifyBody, body);
    const row = await useToken(this.db, token, 'VERIFY');
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE account_tokens SET used_at = ? WHERE id = ?', [now, row.id]);
      await tx.run('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?', [now, row.user_id]);
    });
    return { ok: true, email: row.email };
  }
}

/** A signed-in person's own email verification: its state, and sending a fresh link. */
@Controller('account/email-verification')
export class EmailVerificationController {
  constructor(@Inject(DB) private db: Db) {}

  @Get()
  async state(@CurrentActor() actor: Actor) {
    const [u] = await this.db.query('SELECT email, email_verified_at FROM users WHERE id = ?', [actor.id]);
    return { email: u?.email ?? null, verified_at: u?.email_verified_at ?? null, email_delivery: (await emailReady(this.db)) ? 'AVAILABLE' : 'NOT_CONFIGURED' };
  }

  @Post()
  @HttpCode(200)
  async send(@CurrentActor() actor: Actor) {
    const [u]: any[] = await this.db.query('SELECT id, email, name, email_verified_at FROM users WHERE id = ?', [actor.id]);
    if (u.email_verified_at) return { status: 'ALREADY_VERIFIED' };
    const sent = await sendVerification(this.db, u);
    return { status: sent.status, detail: sent.status === 'SENT' ? null : sent.detail };
  }
}

const InquiryPatch = z.object({ status: z.enum(['NEW', 'RESPONDED', 'CLOSED']) });

/** Website enquiries for the Super Admin, newest first. */
@Public()
@UseGuards(OperatorGuard)
@Controller('platform/enquiries')
export class PlatformEnquiriesController {
  constructor(@Inject(DB) private db: Db) {}

  @OperatorArea('support') @Get()
  list() {
    return this.db.query(
      `SELECT q.id, q.type_code, t.label AS type_label, q.name, q.email, q.company, q.subject, q.message, q.status, q.notification_status, q.created_at
       FROM contact_inquiries q JOIN contact_inquiry_types t ON t.code = q.type_code ORDER BY q.created_at DESC LIMIT 500`,
    );
  }

  @OperatorArea('support') @Patch(':id')
  async update(@Req() r: any, @Param('id') id: string, @Body() body: unknown) {
    const { status } = parse(InquiryPatch, body);
    if (!(await this.db.run('UPDATE contact_inquiries SET status = ? WHERE id = ?', [status, id]))) throw new NotFoundException('Enquiry not found.');
    await operatorAudit(this.db, r.operator, 'enquiry.status', 'contact_inquiry', id, { status });
    return { ok: true };
  }
}
