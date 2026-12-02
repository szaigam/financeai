import { randomBytes } from 'node:crypto';
import {
  Body, type CanActivate, ConflictException, Controller, Delete, type ExecutionContext, ForbiddenException, Get, HttpCode, HttpException, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query, Req, Res,
  SetMetadata, UnauthorizedException, UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { applyAccountTemplate, createEntity, createTenant, fiscalYearStartFor, generatePeriods } from '../../admin/provision.js';
import { hashPassword, Public } from '../../auth/auth.js';
import { config } from '../../config.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import { amount, isoDate } from '../../ledger/journals.service.js';
import { BillingService, publicGateway } from './billing.js';
import { lockSubscription, recordSubscriptionChange } from './subscription-events.js';
import {
  addDays, addPeriod, lifecycle, limitKinds, operatorAudit, PLAN_LIMITS, RESOURCES, subscription, tenantLifecycle, today, usageCounts,
} from './billing-rules.js';
import { base32Decode, base32Encode, operatorKey, otpauthUri, seal, unseal, verifyPassword, verifyTotp } from './crypto.js';
import { gatewayState } from './gateways.js';
import { SecurityService } from './security.js';

const COOKIE = 'fin_operator';
const AUDIENCE = 'platform-operator';

export interface Operator { id: string; name: string; email: string; role?: string; roleLabel?: string; areas?: Record<string, boolean> }

/**
 * The Super Admin area a route belongs to, granted to roles in operator_role_areas. Reading needs the area granted;
 * any other method needs it granted with can_manage. 'self' is open to every operator (their own session and the
 * lookups forms need). A route without an area is open to SUPER_ADMIN only, so a route added without one fails closed.
 */
export const OperatorArea = (area: string) => SetMetadata('operatorArea', area);

/**
 * Operators live in their own table, so no operator can hold a tenant session or any tenant permission.
 * The bootstrap operator is a Super Admin; operators added later get the role they are given.
 */
export async function createOperator(db: Queryable, input: { email: string; name: string; password: string; roleCode?: string }) {
  const min = await getSetting(db, 'password_min_length');
  if (input.password.length < min) throw new Error(`Use a password of at least ${min} characters.`);
  const roleCode = input.roleCode ?? 'SUPER_ADMIN';
  if (!(await db.query('SELECT code FROM operator_roles WHERE code = ?', [roleCode])).length) throw new Error('Choose one of the Super Admin roles.');
  const secret = base32Encode(randomBytes(20));
  const id = crypto.randomUUID();
  await db.run(
    'INSERT INTO platform_operators (id, email, name, password_hash, totp_secret_enc, role_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, input.email.toLowerCase(), input.name, await hashPassword(input.password), seal(secret), roleCode, timestamp()],
  );
  await operatorAudit(db, { id: null, name: 'Bootstrap' }, 'operator.created', 'operator', id, { email: input.email, role: roleCode });
  return { id, secret, uri: otpauthUri('FinanceAI Platform', input.email, secret) };
}

@Injectable()
export class OperatorGuard implements CanActivate {
  constructor(@Inject(DB) private db: Db, @Inject(Reflector) private reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const token = req.cookies?.[COOKIE];
    if (!token) throw new UnauthorizedException('Sign in as a platform operator.');
    let claims: jwt.JwtPayload;
    try {
      claims = jwt.verify(token, operatorKey(), { algorithms: ['HS256'], audience: AUDIENCE }) as jwt.JwtPayload;
    } catch {
      throw new UnauthorizedException('Sign in as a platform operator.');
    }
    const [row] = await this.db.query(
      `SELECT o.id, o.name, o.email, o.role_code, r.label AS role_label FROM operator_sessions s
       JOIN platform_operators o ON o.id = s.operator_id JOIN operator_roles r ON r.code = o.role_code
       WHERE s.id = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND o.is_active = 1`, [claims.jti, timestamp()],
    );
    if (!row) throw new UnauthorizedException('Sign in as a platform operator.');
    // Read on every request, so a role change applies at once.
    const grants = await this.db.query('SELECT area_code, can_manage FROM operator_role_areas WHERE role_code = ?', [row.role_code]);
    const areas: Record<string, boolean> = Object.fromEntries(grants.map((g) => [g.area_code, Boolean(g.can_manage)]));
    req.operator = { id: row.id, name: row.name, email: row.email, role: row.role_code, roleLabel: row.role_label, areas } satisfies Operator;
    req.operatorSession = claims.jti;

    const area = this.reflector.getAllAndOverride<string>('operatorArea', [ctx.getHandler(), ctx.getClass()]);
    if (area === 'self') return true;
    const reading = req.method === 'GET' || req.method === 'HEAD';
    const allowed = area ? area in areas && (reading || areas[area]) : row.role_code === 'SUPER_ADMIN';
    if (!allowed) throw new ForbiddenException(`Your Super Admin role cannot ${reading ? 'view' : 'change'} this.`);
    return true;
  }
}

const LoginBody = z.object({ email: z.string().email(), password: z.string().min(1), code: z.string().min(1) });
const TenantBody = z.object({
  organisation: z.string().min(1).max(160), adminName: z.string().min(1).max(160), adminEmail: z.string().email().max(190),
  entityName: z.string().min(1).max(160), jurisdictionCode: z.string().length(2), functionalCurrency: z.string().length(3),
  fiscalYearStartMonth: z.coerce.number().int().min(1).max(12), standardCode: z.string().min(1),
});
const ReasonBody = z.object({ reason: z.string().min(1).max(255) });
const AssignBody = z.object({
  planCode: z.string().min(1), status: z.enum(['TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED']).optional(),
  trialEndsOn: isoDate.nullable().optional(), renewsOn: isoDate.nullable().optional(),
});
const count = z.number().int().min(0).nullable();
const PlanBody = z.object({
  code: z.string().regex(/^[A-Z0-9_]{2,32}$/), name: z.string().min(1).max(96), description: z.string().min(1).max(255), price: amount, currency: z.string().length(3),
  billingPeriod: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']), isSamplePrice: z.boolean().default(false), trialDays: z.number().int().min(0).max(3650).default(0),
  isDefault: z.boolean().default(false), isRecommended: z.boolean().default(false), sortOrder: z.number().int().default(100),
  // One optional field per plan limit (maxUsers, maxConnections, ...); missing means unlimited on create.
  ...Object.fromEntries(RESOURCES.map((r) => [PLAN_LIMITS[r].input, count.optional()])),
});
const PlanPatch = patchOf(PlanBody.omit({ code: true })).extend({ isActive: z.boolean().optional() });
const ModulesBody = z.object({ modules: z.array(z.string()).max(200) });
const GatewayBody = z.object({
  code: z.string().regex(/^[a-z0-9_-]{2,32}$/), displayName: z.string().min(1).max(96), adapter: z.string().min(1).max(32), mode: z.enum(['TEST', 'LIVE']).default('TEST'),
  isEnabled: z.boolean().default(false), isDefault: z.boolean().default(false), sortOrder: z.number().int().default(100),
});
const GatewayPatch = patchOf(GatewayBody.omit({ code: true }));
const CurrenciesBody = z.object({ currencies: z.array(z.string().length(3)).max(200) });
const CountryBody = z.object({ gatewayCode: z.string().min(1) });
const TaxBody = z.object({ countryCode: z.string().length(2).nullable().default(null), label: z.string().min(1).max(64), ratePercent: z.string().regex(/^\d{1,3}(\.\d{1,4})?$/), isActive: z.boolean().default(true) });
const TaxPatch = patchOf(TaxBody);
const LabelBody = z.object({ label: z.string().min(1).max(64), description: z.string().min(1).max(255).optional() });
const TopicBody = z.object({ code: z.string().regex(/^[a-z0-9_-]{2,32}$/), label: z.string().min(1).max(96), description: z.string().min(1).max(255), defaultOn: z.boolean().default(true), sortOrder: z.number().int().default(100) });
const TopicPatch = patchOf(TopicBody.omit({ code: true }));
const SettingBody = z.object({ value: z.string().trim().max(160) });
/** Website details an operator may leave blank (the site then says they have not been provided); the rest need a value. */
const OPTIONAL_SETTINGS = new Set(['site_legal_entity', 'site_contact_email', 'contact_inbox_email']);
const EMAIL_SETTINGS = new Set(['site_contact_email', 'contact_inbox_email']);
const DecisionBody = z.object({ approve: z.boolean(), note: z.string().max(255).optional().nullable() });
const ManualPayment = z.object({ reference: z.string().min(1).max(96) });
const InvoiceBody = z.object({ planCode: z.string().min(1).optional() });

@Injectable()
export class OperatorService {
  constructor(
    @Inject(DB) private db: Db,
    @Inject(BillingService) private billing: BillingService,
    @Inject(SecurityService) private security: SecurityService,
  ) {}

  async login(res: any, input: z.infer<typeof LoginBody>) {
    const key = `op:${input.email.toLowerCase()}`;
    if (await this.security.lockedOut(key)) throw new HttpException('Too many attempts. Try again later.', 429);
    const [operator] = await this.db.query('SELECT * FROM platform_operators WHERE email = ? AND is_active = 1', [input.email.toLowerCase()]);
    const passwordOk = Boolean(operator) && (await verifyPassword(input.password, operator.password_hash));
    const devCode = passwordOk && config.devOperatorCode !== null && input.code === config.devOperatorCode;
    const step = passwordOk && !devCode
      ? verifyTotp(base32Decode(unseal(operator.totp_secret_enc)), input.code, Number(operator.totp_last_step)) : null;
    const accepted = devCode
      || (step !== null && Boolean(await this.db.run('UPDATE platform_operators SET totp_last_step = ? WHERE id = ? AND totp_last_step < ?', [step, operator.id, step])));
    if (!accepted) {
      await this.security.recordFailure(key);
      throw new UnauthorizedException('The email, password or code is incorrect.');
    }
    await this.db.run('DELETE FROM login_failures WHERE login_key = ?', [key]);
    const hours = await getSetting(this.db, 'operator_session_hours');
    const id = crypto.randomUUID();
    const expires = new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 23).replace('T', ' ');
    await this.db.run('INSERT INTO operator_sessions (id, operator_id, expires_at, created_at) VALUES (?, ?, ?, ?)', [id, operator.id, expires, timestamp()]);
    const token = jwt.sign({}, operatorKey(), { subject: operator.id, audience: AUDIENCE, jwtid: id, expiresIn: `${hours}h`, algorithm: 'HS256' });
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: config.isProduction, path: '/api/platform', maxAge: hours * 3_600_000 });
    await operatorAudit(this.db, { id: operator.id, name: operator.name }, 'operator.signed_in', 'operator', operator.id);
    return { ok: true };
  }

  async logout(req: any, res: any) {
    await this.db.run('UPDATE operator_sessions SET revoked_at = ? WHERE id = ?', [timestamp(), req.operatorSession]);
    res.clearCookie(COOKIE, { path: '/api/platform' });
    return { ok: true };
  }

  private async tenantOr404(id: string) {
    const [tenant] = await this.db.query(
      `SELECT t.id, t.name, t.created_at, COALESCE(s.status, 'ACTIVE') AS status, s.reason AS status_reason, s.changed_at AS status_changed_at
       FROM tenants t LEFT JOIN tenant_status s ON s.tenant_id = t.id WHERE t.id = ?`, [id],
    );
    if (!tenant) throw new NotFoundException('Tenant not found.');
    return tenant;
  }

  async dashboard() {
    const [[tenants], byPlan, [revenue], pending] = await Promise.all([
      this.db.query(`SELECT COUNT(*) AS total, COALESCE(SUM(s.status = 'SUSPENDED'), 0) AS suspended FROM tenants t LEFT JOIN tenant_status s ON s.tenant_id = t.id`),
      this.db.query('SELECT p.code, p.name, COUNT(s.tenant_id) AS tenants FROM plans p LEFT JOIN tenant_subscriptions s ON s.plan_code = p.code GROUP BY p.code, p.name, p.sort_order ORDER BY p.sort_order'),
      this.db.query(`SELECT COUNT(*) AS payments FROM subscription_payments WHERE status = 'SUCCEEDED'`),
      this.db.query(`SELECT COUNT(*) AS n FROM plan_change_requests WHERE status = 'PENDING'`),
    ]);
    const [users] = await this.db.query('SELECT COUNT(*) AS n FROM users WHERE is_active = 1');
    return {
      tenants: Number(tenants.total), suspended: Number(tenants.suspended), activeUsers: Number(users.n), plans: byPlan,
      paymentsRecorded: Number(revenue.payments), pendingPlanChanges: Number(pending[0].n),
    };
  }

  async tenants() {
    const hours = await getSetting(this.db, 'checkout_pending_hours');
    const since = new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 23).replace('T', ' ');
    const [rows, labels] = await Promise.all([
      this.db.query(
        `SELECT t.id, t.name, t.created_at, COALESCE(st.status, 'ACTIVE') AS status, s.plan_code, s.status AS subscription_status, p.name AS plan_name,
           s.trial_ends_on, s.renews_on, s.grace_ends_on, s.cancel_at,
           EXISTS (SELECT 1 FROM payment_checkouts c WHERE c.tenant_id = t.id AND c.status = 'CREATED' AND c.created_at >= ?) AS checkout_open,
           (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.is_active = 1) AS users,
           (SELECT COUNT(*) FROM legal_entities e WHERE e.tenant_id = t.id) AS entities
         FROM tenants t LEFT JOIN tenant_status st ON st.tenant_id = t.id LEFT JOIN tenant_subscriptions s ON s.tenant_id = t.id
         LEFT JOIN plans p ON p.code = s.plan_code ORDER BY t.name LIMIT 500`, [since],
      ),
      this.db.query(`SELECT code, label FROM status_labels WHERE domain = 'LIFECYCLE'`),
    ]);
    const label = new Map(labels.map((l) => [l.code, l.label]));
    return rows.map(({ checkout_open, ...r }) => {
      const state = r.subscription_status
        ? lifecycle(
          { status: r.subscription_status, trial_ends_on: r.trial_ends_on, renews_on: r.renews_on, grace_ends_on: r.grace_ends_on, cancel_at: r.cancel_at },
          { suspended: r.status === 'SUSPENDED', checkoutOpen: Boolean(Number(checkout_open)) },
        )
        : null;
      return { ...r, users: Number(r.users), entities: Number(r.entities), lifecycle: state, lifecycle_label: state ? label.get(state) ?? state : null };
    });
  }

  /** Counts, status and billing only. No query here selects from a ledger table beyond COUNT(*). */
  async tenant(id: string) {
    const tenant = await this.tenantOr404(id);
    const [usage, sub, admins, invoices, payments, requests] = await Promise.all([
      usageCounts(this.db, id), subscription(this.db, id),
      this.db.query(`SELECT u.name, u.email FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.tenant_id = ? AND r.role_code = 'ADMIN' AND u.is_active = 1 ORDER BY u.name`, [id]),
      this.db.query('SELECT * FROM subscription_invoices WHERE tenant_id = ? ORDER BY issued_at DESC LIMIT 50', [id]),
      this.db.query('SELECT id, invoice_id, method, gateway_code, mode, amount, currency, status, reference, created_at FROM subscription_payments WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50', [id]),
      this.db.query('SELECT * FROM plan_change_requests WHERE tenant_id = ? ORDER BY requested_at DESC LIMIT 20', [id]),
    ]);
    return { ...tenant, usage, subscription: sub && { ...sub, lifecycle: await tenantLifecycle(this.db, id, sub) }, admins, invoices, payments, requests };
  }

  async createTenant(operator: Operator, input: z.infer<typeof TenantBody>) {
    const email = input.adminEmail.toLowerCase();
    const [taken] = await this.db.query('SELECT id FROM users WHERE email = ?', [email]);
    if (taken) throw new ConflictException('An account with this email already exists.');
    return this.db.tx(async (tx) => {
      for (const [sql, value, message] of [
        ['SELECT code FROM jurisdictions WHERE code = ?', input.jurisdictionCode, 'Unknown jurisdiction.'],
        ['SELECT code FROM currencies WHERE code = ?', input.functionalCurrency, 'Unknown currency.'],
        ['SELECT code FROM accounting_standards WHERE code = ?', input.standardCode, 'Unknown accounting standard.'],
      ]) if (!(await tx.query(sql, [value])).length) throw new UnprocessableEntityException(message);
      const tenantId = await createTenant(tx, input.organisation);
      await applyAccountTemplate(tx, tenantId); // Runs Plugin.provision, which starts the default plan.
      const entityId = await createEntity(tx, tenantId, { ...input, name: input.entityName });
      await generatePeriods(tx, tenantId, entityId, fiscalYearStartFor(new Date(), input.fiscalYearStartMonth), input.fiscalYearStartMonth);
      const invitation = await this.security.createInvitation(tx, tenantId, operator.id, { email, name: input.adminName, roles: ['ADMIN'], allEntities: true, entityIds: [] }, async () => undefined);
      await operatorAudit(tx, operator, 'tenant.created', 'tenant', tenantId, { name: input.organisation, adminEmail: email });
      return { id: tenantId, invitation };
    });
  }

  async setStatus(operator: Operator, id: string, status: 'ACTIVE' | 'SUSPENDED', reason: string | null) {
    await this.tenantOr404(id);
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO tenant_status (tenant_id, status, reason, changed_by, changed_at) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status), reason = VALUES(reason), changed_by = VALUES(changed_by), changed_at = VALUES(changed_at)`,
        [id, status, reason, operator.id, timestamp()],
      );
      await operatorAudit(tx, operator, status === 'ACTIVE' ? 'tenant.reactivated' : 'tenant.suspended', 'tenant', id, { reason });
      await audit(tx, { id: operator.id, tenantId: id, name: `Platform operator ${operator.name}` }, status === 'ACTIVE' ? 'tenant.reactivated' : 'tenant.suspended', 'tenant', id, { reason });
    });
    return { ok: true };
  }

  async assignPlan(operator: Operator, id: string, input: z.infer<typeof AssignBody>) {
    await this.tenantOr404(id);
    const [plan] = await this.db.query('SELECT code FROM plans WHERE code = ?', [input.planCode]);
    if (!plan) throw new UnprocessableEntityException('Unknown plan.');
    await this.db.tx(async (tx) => {
      const sub = await lockSubscription(tx, id);
      if (!sub) throw new NotFoundException('Subscription not found.');
      await tx.run(
        'UPDATE tenant_subscriptions SET plan_code = ?, status = ?, trial_ends_on = ?, renews_on = ?, grace_ends_on = IF(? = status, grace_ends_on, NULL), updated_at = ? WHERE tenant_id = ?',
        [plan.code, input.status ?? sub.status, input.trialEndsOn === undefined ? sub.trial_ends_on : input.trialEndsOn, input.renewsOn === undefined ? sub.renews_on : input.renewsOn, input.status ?? sub.status, timestamp(), id],
      );
      await recordSubscriptionChange(tx, id, sub, 'ASSIGNED_BY_OPERATOR', 'OPERATOR', `Platform operator ${operator.name}`);
      await operatorAudit(tx, operator, 'tenant.plan_assigned', 'tenant', id, input);
    });
    return { ok: true };
  }

  async createPlan(operator: Operator, input: z.infer<typeof PlanBody>) {
    if ((await this.db.query('SELECT code FROM plans WHERE code = ?', [input.code])).length) throw new ConflictException('This plan code exists.');
    await this.db.tx(async (tx) => {
      if (input.isDefault) await tx.run('UPDATE plans SET is_default = 0');
      const limits = RESOURCES.map((r) => PLAN_LIMITS[r]);
      await tx.run(
        `INSERT INTO plans (code, name, description, price, currency, billing_period, is_sample_price, trial_days, ${limits.map((l) => l.column).join(', ')}, is_default, is_recommended, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${limits.map(() => '?').join(', ')}, ?, ?, ?)`,
        [input.code, input.name, input.description, input.price, input.currency, input.billingPeriod, input.isSamplePrice, input.trialDays,
          ...limits.map((l) => (input as Record<string, unknown>)[l.input] ?? null), input.isDefault, input.isRecommended, input.sortOrder],
      );
      await operatorAudit(tx, operator, 'plan.created', 'plan', input.code, input);
    });
    return { code: input.code };
  }

  async updatePlan(operator: Operator, code: string, input: z.infer<typeof PlanPatch>) {
    const [plan] = await this.db.query('SELECT * FROM plans WHERE code = ?', [code]);
    if (!plan) throw new NotFoundException('Plan not found.');
    if (input.isActive === false && plan.is_default) throw new ConflictException('Choose another default plan first.');
    await this.db.tx(async (tx) => {
      if (input.isDefault) await tx.run('UPDATE plans SET is_default = 0');
      const limits = RESOURCES.map((r) => PLAN_LIMITS[r]);
      // A limit left out keeps its value; null clears it to unlimited.
      const limitValue = (l: (typeof limits)[number]) => {
        const given = (input as Record<string, unknown>)[l.input];
        return given === undefined ? plan[l.column] : given;
      };
      await tx.run(
        `UPDATE plans SET name = ?, description = ?, price = ?, currency = ?, billing_period = ?, is_sample_price = ?, trial_days = ?,
           ${limits.map((l) => `${l.column} = ?`).join(', ')}, is_default = ?, is_recommended = ?, is_active = ?, sort_order = ? WHERE code = ?`,
        [input.name ?? plan.name, input.description ?? plan.description, input.price ?? plan.price, input.currency ?? plan.currency, input.billingPeriod ?? plan.billing_period,
          input.isSamplePrice ?? Boolean(plan.is_sample_price), input.trialDays ?? plan.trial_days, ...limits.map(limitValue),
          input.isDefault ?? Boolean(plan.is_default), input.isRecommended ?? Boolean(plan.is_recommended), input.isActive ?? Boolean(plan.is_active), input.sortOrder ?? plan.sort_order, code],
      );
      await operatorAudit(tx, operator, 'plan.updated', 'plan', code, input);
    });
    return { ok: true };
  }

  async setPlanModules(operator: Operator, code: string, modules: string[]) {
    if (!(await this.db.query('SELECT code FROM plans WHERE code = ?', [code])).length) throw new NotFoundException('Plan not found.');
    const all = await this.db.query('SELECT code, parent_code FROM modules');
    const unknown = modules.find((m) => !all.some((x) => x.code === m));
    if (unknown) throw new UnprocessableEntityException(`Unknown module ${unknown}.`);
    // A group stands for every feature in it; plans store features only.
    const features = [...new Set(modules.flatMap((m) => {
      const children = all.filter((x) => x.parent_code === m).map((x) => x.code as string);
      return children.length ? children : [m];
    }))];
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM plan_modules WHERE plan_code = ?', [code]);
      for (const m of features) await tx.run('INSERT INTO plan_modules (plan_code, module_code) VALUES (?, ?)', [code, m]);
      await operatorAudit(tx, operator, 'plan.modules_set', 'plan', code, { modules });
    });
    return { ok: true };
  }

  /** The operator is told which variable is missing, by name. Values are never read into a response. */
  async gateways() {
    const [rows, defaults] = await Promise.all([this.billing.gateways(), this.db.query('SELECT country_code, gateway_code FROM gateway_country_defaults ORDER BY country_code')]);
    return {
      gateways: rows.map((g) => {
        const state = gatewayState(g);
        return { ...publicGateway(g), adapter: g.adapter, problem: state.problem };
      }),
      countryDefaults: defaults,
    };
  }

  async createGateway(operator: Operator, input: z.infer<typeof GatewayBody>) {
    if ((await this.db.query('SELECT code FROM payment_gateways WHERE code = ?', [input.code])).length) throw new ConflictException('This gateway exists.');
    await this.db.tx(async (tx) => {
      if (input.isDefault) await tx.run('UPDATE payment_gateways SET is_default = 0');
      await tx.run(
        'INSERT INTO payment_gateways (code, display_name, adapter, mode, is_enabled, is_default, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [input.code, input.displayName, input.adapter, input.mode, input.isEnabled, input.isDefault, input.sortOrder],
      );
      await operatorAudit(tx, operator, 'gateway.created', 'gateway', input.code, input);
    });
    return { code: input.code };
  }

  async updateGateway(operator: Operator, code: string, input: z.infer<typeof GatewayPatch>) {
    const [row] = await this.db.query('SELECT * FROM payment_gateways WHERE code = ?', [code]);
    if (!row) throw new NotFoundException('Gateway not found.');
    await this.db.tx(async (tx) => {
      if (input.isDefault) await tx.run('UPDATE payment_gateways SET is_default = 0');
      await tx.run(
        'UPDATE payment_gateways SET display_name = ?, adapter = ?, mode = ?, is_enabled = ?, is_default = ?, sort_order = ? WHERE code = ?',
        [input.displayName ?? row.display_name, input.adapter ?? row.adapter, input.mode ?? row.mode, input.isEnabled ?? Boolean(row.is_enabled), input.isDefault ?? Boolean(row.is_default), input.sortOrder ?? row.sort_order, code],
      );
      await operatorAudit(tx, operator, 'gateway.updated', 'gateway', code, input);
    });
    return { ok: true };
  }

  async setGatewayCurrencies(operator: Operator, code: string, currencies: string[]) {
    if (!(await this.db.query('SELECT code FROM payment_gateways WHERE code = ?', [code])).length) throw new NotFoundException('Gateway not found.');
    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM gateway_currencies WHERE gateway_code = ?', [code]);
      for (const c of new Set(currencies.map((x) => x.toUpperCase()))) await tx.run('INSERT INTO gateway_currencies (gateway_code, currency) VALUES (?, ?)', [code, c]);
      await operatorAudit(tx, operator, 'gateway.currencies_set', 'gateway', code, { currencies });
    });
    return { ok: true };
  }

  async setCountryDefault(operator: Operator, country: string, gatewayCode: string | null) {
    const code = country.toUpperCase();
    await this.db.tx(async (tx) => {
      if (gatewayCode === null) await tx.run('DELETE FROM gateway_country_defaults WHERE country_code = ?', [code]);
      else {
        if (!(await tx.query('SELECT code FROM payment_gateways WHERE code = ?', [gatewayCode])).length) throw new UnprocessableEntityException('Unknown gateway.');
        await tx.run('INSERT INTO gateway_country_defaults (country_code, gateway_code) VALUES (?, ?) ON DUPLICATE KEY UPDATE gateway_code = VALUES(gateway_code)', [code, gatewayCode]);
      }
      await operatorAudit(tx, operator, 'gateway.country_default', 'country', code, { gatewayCode });
    });
    return { ok: true };
  }

  taxRules() { return this.db.query('SELECT * FROM invoice_tax_rules ORDER BY country_code'); }

  async createTaxRule(operator: Operator, input: z.infer<typeof TaxBody>) {
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO invoice_tax_rules (id, country_code, label, rate_percent, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, input.countryCode, input.label, input.ratePercent, input.isActive, timestamp()]);
      await operatorAudit(tx, operator, 'invoice_tax.created', 'invoice_tax_rule', id, input);
    });
    return { id };
  }

  async updateTaxRule(operator: Operator, id: string, input: z.infer<typeof TaxPatch>) {
    const [row] = await this.db.query('SELECT * FROM invoice_tax_rules WHERE id = ?', [id]);
    if (!row) throw new NotFoundException('Tax rule not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE invoice_tax_rules SET label = ?, rate_percent = ?, is_active = ? WHERE id = ?', [input.label ?? row.label, input.ratePercent ?? row.rate_percent, input.isActive ?? Boolean(row.is_active), id]);
      await operatorAudit(tx, operator, 'invoice_tax.updated', 'invoice_tax_rule', id, input);
    });
    return { ok: true };
  }

  labels() { return this.db.query('SELECT * FROM status_labels ORDER BY domain, code'); }

  async setLabel(operator: Operator, domain: string, code: string, input: z.infer<typeof LabelBody>) {
    const changed = await this.db.query('SELECT description FROM status_labels WHERE domain = ? AND code = ?', [domain, code]);
    if (!changed.length) throw new NotFoundException('Status not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE status_labels SET label = ?, description = ? WHERE domain = ? AND code = ?', [input.label, input.description ?? changed[0].description, domain, code]);
      await operatorAudit(tx, operator, 'status_label.updated', 'status_label', `${domain}:${code}`, input);
    });
    return { ok: true };
  }

  topics() { return this.db.query('SELECT * FROM notification_topics ORDER BY sort_order'); }

  async createTopic(operator: Operator, input: z.infer<typeof TopicBody>) {
    if ((await this.db.query('SELECT code FROM notification_topics WHERE code = ?', [input.code])).length) throw new ConflictException('This notification type exists.');
    await this.db.tx(async (tx) => {
      await tx.run('INSERT INTO notification_topics (code, label, description, default_on, sort_order) VALUES (?, ?, ?, ?, ?)', [input.code, input.label, input.description, input.defaultOn, input.sortOrder]);
      await operatorAudit(tx, operator, 'notification_topic.created', 'notification_topic', input.code, input);
    });
    return { code: input.code };
  }

  async updateTopic(operator: Operator, code: string, input: z.infer<typeof TopicPatch>) {
    const [row] = await this.db.query('SELECT * FROM notification_topics WHERE code = ?', [code]);
    if (!row) throw new NotFoundException('Notification type not found.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE notification_topics SET label = ?, description = ?, default_on = ?, sort_order = ? WHERE code = ?', [input.label ?? row.label, input.description ?? row.description, input.defaultOn ?? Boolean(row.default_on), input.sortOrder ?? row.sort_order, code]);
      await operatorAudit(tx, operator, 'notification_topic.updated', 'notification_topic', code, input);
    });
    return { ok: true };
  }

  settings() { return this.db.query('SELECT setting_key, value, description FROM platform_settings ORDER BY setting_key'); }

  async setSetting(operator: Operator, key: string, value: string) {
    const [row] = await this.db.query('SELECT value FROM platform_settings WHERE setting_key = ?', [key]);
    if (!row) throw new NotFoundException('Setting not found.');
    if (/^\d+$/.test(row.value) && !/^\d+$/.test(value)) throw new UnprocessableEntityException('This setting takes a whole number.');
    if (!value && !OPTIONAL_SETTINGS.has(key)) throw new UnprocessableEntityException('Enter a value.');
    if (value && EMAIL_SETTINGS.has(key) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new UnprocessableEntityException('Enter an email address.');
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE platform_settings SET value = ? WHERE setting_key = ?', [value, key]);
      await operatorAudit(tx, operator, 'setting.updated', 'setting', key, { from: row.value, to: value });
    });
    return { ok: true };
  }

  async reference() {
    const [modules, currencies, jurisdictions, standards, roles, permissions, integrations, kinds, taxTypes] = await Promise.all([
      this.db.query('SELECT code, parent_code, label, route, permission_code, always_included FROM modules ORDER BY sort_order'),
      this.db.query('SELECT code, name, minor_units FROM currencies WHERE is_active = 1 ORDER BY code'),
      this.db.query('SELECT code, name FROM jurisdictions WHERE is_active = 1 ORDER BY name'),
      this.db.query('SELECT code, name FROM accounting_standards WHERE is_active = 1 ORDER BY name'),
      this.db.query('SELECT code, name, description FROM roles ORDER BY name'),
      this.db.query('SELECT code, description FROM permissions ORDER BY code'),
      this.db.query('SELECT code, label, category, description FROM integration_catalog ORDER BY sort_order'),
      limitKinds(this.db),
      this.db.query('SELECT code, label FROM tax_types ORDER BY sort_order'),
    ]);
    // Each limit with the plan column holding it and the field that sets it, so forms list every limit without naming any.
    const limits = kinds.map((k) => ({ ...k, ...PLAN_LIMITS[k.code as keyof typeof PLAN_LIMITS] })).filter((k) => k.column)
      .map(({ count: _count, paths: _paths, ...k }) => k);
    return { modules, currencies, jurisdictions, standards, roles, permissions, integrations, limits, tax_types: taxTypes };
  }

  payments() {
    return this.db.query(
      `SELECT p.id, p.tenant_id, t.name AS tenant_name, p.invoice_id, i.number AS invoice_number, p.method, p.gateway_code, p.mode, p.amount, p.currency, p.status, p.reference, p.created_at
       FROM subscription_payments p JOIN tenants t ON t.id = p.tenant_id LEFT JOIN subscription_invoices i ON i.id = p.invoice_id ORDER BY p.created_at DESC LIMIT 500`,
    );
  }

  invoices() {
    return this.db.query(
      `SELECT i.id, i.number, i.tenant_id, t.name AS tenant_name, i.plan_code, i.period_start, i.period_end, i.subtotal, i.tax_label, i.tax_amount, i.amount, i.currency, i.status, i.issued_at
       FROM subscription_invoices i JOIN tenants t ON t.id = i.tenant_id ORDER BY i.issued_at DESC LIMIT 500`,
    );
  }

  async issueInvoice(operator: Operator, tenantId: string, input: z.infer<typeof InvoiceBody>) {
    await this.tenantOr404(tenantId);
    const sub = await subscription(this.db, tenantId);
    const [plan] = await this.db.query('SELECT * FROM plans WHERE code = ?', [input.planCode ?? sub.plan_code]);
    if (!plan) throw new UnprocessableEntityException('Unknown plan.');
    const quote = await this.billing.quote(this.db, tenantId, plan);
    return this.db.tx(async (tx) => {
      const start = today();
      const invoice = await this.billing.issueInvoice(tx, tenantId, plan.code, quote, start, addDays(addPeriod(start, plan.billing_period), -1), 'ISSUED');
      await operatorAudit(tx, operator, 'invoice.issued', 'invoice', invoice.id, { tenantId, number: invoice.number, total: quote.total });
      return invoice;
    });
  }

  async recordManualPayment(operator: Operator, invoiceId: string, reference: string) {
    return this.db.tx(async (tx) => {
      const [invoice] = await tx.query('SELECT * FROM subscription_invoices WHERE id = ? FOR UPDATE', [invoiceId]);
      if (!invoice) throw new NotFoundException('Invoice not found.');
      if (invoice.status !== 'ISSUED') throw new ConflictException(`An invoice that is ${invoice.status} cannot take a payment.`);
      // Credit notes reduce what the invoice asks for; the payment is for what is still due.
      const [{ due }] = await tx.query('SELECT CAST(? AS DECIMAL(19,4)) - COALESCE(SUM(amount), 0) AS due FROM subscription_credit_notes WHERE invoice_id = ?', [invoice.amount, invoiceId]);
      await tx.run(`UPDATE subscription_invoices SET status = 'PAID' WHERE id = ?`, [invoiceId]);
      const id = await this.billing.recordPayment(tx, {
        tenantId: invoice.tenant_id, invoiceId, method: 'MANUAL', amount: due, currency: invoice.currency, status: 'SUCCEEDED', reference, recordedBy: operator.id,
      });
      await this.billing.extend(tx, invoice.tenant_id, invoice.plan_code, null, {}, operator.name);
      await operatorAudit(tx, operator, 'payment.recorded_manually', 'invoice', invoiceId, { reference, amount: due, currency: invoice.currency });
      await audit(tx, { id: operator.id, tenantId: invoice.tenant_id, name: `Platform operator ${operator.name}` }, 'billing.payment_recorded_manually', 'invoice', invoiceId, { reference });
      return { id };
    });
  }

  requests() {
    return this.db.query(
      `SELECT r.*, t.name AS tenant_name FROM plan_change_requests r JOIN tenants t ON t.id = r.tenant_id ORDER BY r.status = 'PENDING' DESC, r.requested_at DESC LIMIT 200`,
    );
  }

  async decide(operator: Operator, id: string, input: z.infer<typeof DecisionBody>) {
    const [request] = await this.db.query(`SELECT * FROM plan_change_requests WHERE id = ? AND status = 'PENDING'`, [id]);
    if (!request) throw new NotFoundException('Request not found.');
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE plan_change_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'PENDING'`,
        [input.approve ? 'APPROVED' : 'REJECTED', operator.id, timestamp(), input.note ?? null, id],
      );
      if (input.approve) {
        const before = await lockSubscription(tx, request.tenant_id);
        await tx.run('UPDATE tenant_subscriptions SET plan_code = ?, updated_at = ? WHERE tenant_id = ?', [request.to_plan, timestamp(), request.tenant_id]);
        await recordSubscriptionChange(tx, request.tenant_id, before, 'PLAN_CHANGED', 'OPERATOR', `Platform operator ${operator.name}`, { request_id: id });
      }
      await operatorAudit(tx, operator, input.approve ? 'plan_change.approved' : 'plan_change.rejected', 'plan_change_request', id, { tenantId: request.tenant_id, to: request.to_plan });
    });
    return { ok: true };
  }

  auditLog(limit: number, offset: number) {
    return this.db.query('SELECT * FROM platform_audit_log ORDER BY seq DESC LIMIT ? OFFSET ?', [limit, offset]);
  }
}


@Public()
@Controller('platform/auth')
export class OperatorAuthController {
  constructor(@Inject(OperatorService) private operators: OperatorService) {}

  @Post('login') @HttpCode(200)
  login(@Res({ passthrough: true }) res: any, @Body() body: unknown) { return this.operators.login(res, parse(LoginBody, body)); }

  @UseGuards(OperatorGuard) @OperatorArea('self') @Get('me')
  me(@Req() req: any) { return req.operator; }

  @UseGuards(OperatorGuard) @OperatorArea('self') @Post('logout') @HttpCode(200)
  logout(@Req() req: any, @Res({ passthrough: true }) res: any) { return this.operators.logout(req, res); }
}

/** Public skips the tenant guard; OperatorGuard is what protects every route here. */
@Public()
@UseGuards(OperatorGuard)
@Controller('platform')
export class OperatorController {
  constructor(@Inject(OperatorService) private ops: OperatorService, @Inject(BillingService) private billing: BillingService) {}

  @OperatorArea('overview') @Get('dashboard') dashboard() { return this.ops.dashboard(); }
  @OperatorArea('tenants') @Get('tenants') tenants() { return this.ops.tenants(); }
  @OperatorArea('tenants') @Post('tenants') createTenant(@Req() r: any, @Body() b: unknown) { return this.ops.createTenant(r.operator, parse(TenantBody, b)); }
  @OperatorArea('tenants') @Get('tenants/:id') tenant(@Param('id') id: string) { return this.ops.tenant(id); }
  @OperatorArea('tenants') @Post('tenants/:id/suspend') @HttpCode(200) suspend(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.ops.setStatus(r.operator, id, 'SUSPENDED', parse(ReasonBody, b).reason); }
  @OperatorArea('tenants') @Post('tenants/:id/reactivate') @HttpCode(200) reactivate(@Req() r: any, @Param('id') id: string) { return this.ops.setStatus(r.operator, id, 'ACTIVE', null); }
  @OperatorArea('plans') @Post('tenants/:id/plan') @HttpCode(200) assign(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.ops.assignPlan(r.operator, id, parse(AssignBody, b)); }
  @OperatorArea('billing') @Post('tenants/:id/invoices') issue(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.ops.issueInvoice(r.operator, id, parse(InvoiceBody, b)); }

  @OperatorArea('plans') @Get('plans') plans() { return this.billing.plans(false); }
  @OperatorArea('plans') @Post('plans') createPlan(@Req() r: any, @Body() b: unknown) { return this.ops.createPlan(r.operator, parse(PlanBody, b)); }
  @OperatorArea('plans') @Patch('plans/:code') updatePlan(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.ops.updatePlan(r.operator, c, parse(PlanPatch, b)); }
  @OperatorArea('plans') @Put('plans/:code/modules') planModules(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.ops.setPlanModules(r.operator, c, parse(ModulesBody, b).modules); }

  @OperatorArea('billing') @Get('gateways') gateways() { return this.ops.gateways(); }
  @OperatorArea('billing') @Post('gateways') createGateway(@Req() r: any, @Body() b: unknown) { return this.ops.createGateway(r.operator, parse(GatewayBody, b)); }
  @OperatorArea('billing') @Patch('gateways/:code') updateGateway(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.ops.updateGateway(r.operator, c, parse(GatewayPatch, b)); }
  @OperatorArea('billing') @Put('gateways/:code/currencies') currencies(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.ops.setGatewayCurrencies(r.operator, c, parse(CurrenciesBody, b).currencies); }
  @OperatorArea('billing') @Put('gateway-countries/:country') country(@Req() r: any, @Param('country') c: string, @Body() b: unknown) { return this.ops.setCountryDefault(r.operator, c, parse(CountryBody, b).gatewayCode); }
  @OperatorArea('billing') @Delete('gateway-countries/:country') clearCountry(@Req() r: any, @Param('country') c: string) { return this.ops.setCountryDefault(r.operator, c, null); }

  @OperatorArea('billing') @Get('tax-rules') taxRules() { return this.ops.taxRules(); }
  @OperatorArea('billing') @Post('tax-rules') createTax(@Req() r: any, @Body() b: unknown) { return this.ops.createTaxRule(r.operator, parse(TaxBody, b)); }
  @OperatorArea('billing') @Patch('tax-rules/:id') updateTax(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.ops.updateTaxRule(r.operator, id, parse(TaxPatch, b)); }

  @OperatorArea('configuration') @Get('status-labels') labels() { return this.ops.labels(); }
  @OperatorArea('configuration') @Patch('status-labels/:domain/:code') setLabel(@Req() r: any, @Param('domain') d: string, @Param('code') c: string, @Body() b: unknown) { return this.ops.setLabel(r.operator, d, c, parse(LabelBody, b)); }

  @OperatorArea('configuration') @Get('notification-topics') topics() { return this.ops.topics(); }
  @OperatorArea('configuration') @Post('notification-topics') createTopic(@Req() r: any, @Body() b: unknown) { return this.ops.createTopic(r.operator, parse(TopicBody, b)); }
  @OperatorArea('configuration') @Patch('notification-topics/:code') updateTopic(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.ops.updateTopic(r.operator, c, parse(TopicPatch, b)); }

  @OperatorArea('configuration') @Get('settings') settings() { return this.ops.settings(); }
  @OperatorArea('configuration') @Patch('settings/:key') setSetting(@Req() r: any, @Param('key') k: string, @Body() b: unknown) { return this.ops.setSetting(r.operator, k, parse(SettingBody, b).value); }

  /** Lookups the forms need (countries, currencies and the like); nothing about any organisation. */
  @OperatorArea('self') @Get('reference') reference() { return this.ops.reference(); }

  @OperatorArea('billing') @Get('payments') payments() { return this.ops.payments(); }
  @OperatorArea('billing') @Get('invoices') invoices() { return this.ops.invoices(); }
  @OperatorArea('billing') @Post('invoices/:id/record-payment') @HttpCode(200) record(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.ops.recordManualPayment(r.operator, id, parse(ManualPayment, b).reference); }

  @OperatorArea('billing') @Get('change-requests') requests() { return this.ops.requests(); }
  @OperatorArea('billing') @Post('change-requests/:id/decide') @HttpCode(200) decide(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.ops.decide(r.operator, id, parse(DecisionBody, b)); }

  @OperatorArea('security') @Get('audit')
  auditLog(@Query('limit') limit?: string, @Query('offset') offset?: string) {
    return this.ops.auditLog(Math.min(Number(limit) || 100, 500), Number(offset) || 0);
  }
}
