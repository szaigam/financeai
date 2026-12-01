import {
  BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Req, ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { type Actor, CurrentActor, Public, RequirePermission } from '../../auth/auth.js';
import { CalcClient } from '../../calc.js';
import { DB, type Db, getSetting, type Queryable, timestamp } from '../../db/db.js';
import { parse } from '../../http.js';
import { audit } from '../../ledger/entities.js';
import {
  addDays, addPeriod, GATEWAY_ACTOR, lapsed, limitKinds, operatorAudit, PLAN_LIMITS, RESOURCES, type Resource, subscription, tenantLifecycle, textSetting, today, usageCounts, effectiveLimits } from './billing-rules.js';
import { adapters, gatewayEnv, gatewayState, type NormalisedEvent } from './gateways.js';
import { appUrl } from './security.js';
import { lockSubscription, recordSubscriptionChange } from './subscription-events.js';

const ChangeBody = z.object({ planCode: z.string().min(1), note: z.string().max(255).optional().nullable() });
const CheckoutBody = z.object({ planCode: z.string().min(1), gatewayCode: z.string().min(1).optional() });

export interface Quote {
  subtotal: string; tax_label: string | null; tax_rate: string; tax_amount: string; total: string; amount_minor: string; currency: string;
}

export const publicGateway = (g: any) => {
  const state = gatewayState(g);
  return {
    code: g.code, display_name: g.display_name, mode: g.mode, is_enabled: Boolean(g.is_enabled), is_default: Boolean(g.is_default), configured: state.configured,
    currencies: g.currencies ?? [],
  };
};

@Injectable()
export class BillingService {
  constructor(@Inject(DB) private db: Db, @Inject(CalcClient) private calc: CalcClient) {}

  async plans(activeOnly = true) {
    const [plans, modules] = await Promise.all([
      this.db.query(`SELECT * FROM plans ${activeOnly ? 'WHERE is_active = 1' : ''} ORDER BY sort_order`),
      this.db.query('SELECT pm.plan_code, pm.module_code, m.label FROM plan_modules pm JOIN modules m ON m.code = pm.module_code ORDER BY m.sort_order'),
    ]);
    return plans.map((p) => ({
      ...p, is_sample_price: Boolean(p.is_sample_price), is_default: Boolean(p.is_default), is_active: Boolean(p.is_active), is_recommended: Boolean(p.is_recommended),
      modules: modules.filter((m) => m.plan_code === p.code).map((m) => ({ code: m.module_code, label: m.label })),
    }));
  }

  async gateways(db: Queryable = this.db) {
    const [rows, currencies] = await Promise.all([
      db.query('SELECT * FROM payment_gateways ORDER BY sort_order'),
      db.query('SELECT gateway_code, currency FROM gateway_currencies ORDER BY currency'),
    ]);
    return rows.map((g): any => ({ ...g, currencies: currencies.filter((c) => c.gateway_code === g.code).map((c) => c.currency) }));
  }

  private async country(db: Queryable, tenantId: string): Promise<string | null> {
    const [org] = await db.query('SELECT billing_country FROM organisation_settings WHERE tenant_id = ?', [tenantId]);
    if (org?.billing_country) return org.billing_country;
    const [entity] = await db.query('SELECT jurisdiction_code FROM legal_entities WHERE tenant_id = ? ORDER BY created_at LIMIT 1', [tenantId]);
    return entity?.jurisdiction_code ?? null;
  }

  quote(db: Queryable, tenantId: string, plan: any): Promise<Quote> {
    return this.quoteSubtotal(db, tenantId, String(plan.price), plan.currency);
  }

  /** Tax and total for a subtotal, by the organisation's invoice tax rule. */
  async quoteSubtotal(db: Queryable, tenantId: string, subtotal: string, currencyCode: string): Promise<Quote> {
    const plan = { price: subtotal, currency: currencyCode };
    const country = await this.country(db, tenantId);
    const [rule] = await db.query(
      `SELECT label, rate_percent FROM invoice_tax_rules WHERE is_active = 1 AND (country_code = ? OR country_code IS NULL)
       ORDER BY country_code IS NULL LIMIT 1`, [country],
    );
    const [currency] = await db.query('SELECT minor_units FROM currencies WHERE code = ?', [plan.currency]);
    if (!currency) throw new UnprocessableEntityException(`Unknown currency ${plan.currency}.`);
    const totals = await this.calc.call('/v1/platform/invoice-total', {
      subtotal: String(plan.price), tax_rate_percent: String(rule?.rate_percent ?? '0'), minor_units: currency.minor_units,
    });
    return { ...totals, tax_label: rule?.label ?? null, tax_rate: String(rule?.rate_percent ?? '0'), currency: plan.currency };
  }

  async overview(actor: Actor) {
    const [sub, usage, plans, gateways, requests, invoices, payments, labels, warnPercent, kinds, [details], admins] = await Promise.all([
      subscription(this.db, actor.tenantId),
      usageCounts(this.db, actor.tenantId),
      this.plans(),
      this.gateways(),
      this.db.query('SELECT * FROM plan_change_requests WHERE tenant_id = ? ORDER BY requested_at DESC LIMIT 50', [actor.tenantId]),
      this.db.query('SELECT * FROM subscription_invoices WHERE tenant_id = ? ORDER BY issued_at DESC LIMIT 100', [actor.tenantId]),
      this.db.query('SELECT id, invoice_id, method, gateway_code, mode, amount, currency, status, reference, created_at FROM subscription_payments WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100', [actor.tenantId]),
      this.db.query('SELECT domain, code, label, description FROM status_labels'),
      getSetting(this.db, 'plan_warn_percent'),
      limitKinds(this.db),
      this.db.query(
        `SELECT t.name AS organisation, o.legal_name, o.contact_email, o.address, o.billing_country, j.name AS billing_country_name
         FROM tenants t LEFT JOIN organisation_settings o ON o.tenant_id = t.id LEFT JOIN jurisdictions j ON j.code = o.billing_country WHERE t.id = ?`,
        [actor.tenantId],
      ),
      this.db.query(
        `SELECT u.name, u.email FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role_code = 'ADMIN' WHERE u.tenant_id = ? AND u.is_active = 1 ORDER BY u.created_at LIMIT 1`,
        [actor.tenantId],
      ),
    ]);
    // Whole days left until the trial or paid-up period ends, counted from today in UTC.
    const ends = sub.status === 'TRIAL' ? sub.trial_ends_on : sub.renews_on;
    const daysLeft = ends ? Math.max(0, Math.round((Date.parse(`${ends}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000)) : null;
    const effective = await effectiveLimits(this.db, actor.tenantId, sub);
    const meter = (used: number, limit: number | null) => ({
      used, limit, at_limit: limit !== null && used >= limit, warning: limit !== null && used * 100 >= limit * warnPercent,
    });
    return {
      subscription: { ...sub, lapsed_reason: lapsed(sub), lifecycle: await tenantLifecycle(this.db, actor.tenantId, sub), days_left: daysLeft, period_ends_on: ends ?? null },
      billing: { ...details, contact_name: admins[0]?.name ?? null, contact_email: details.contact_email ?? admins[0]?.email ?? null },
      // The limit that applies is the plan's plus active add-ons, the same figure the gate enforces.
      usage: Object.fromEntries(RESOURCES.map((r) => [r, { ...meter(usage[r], effective[r].effective), plan_limit: effective[r].plan, add_ons: effective[r].add_ons }])),
      limits: kinds.map((k) => ({ ...k, column: PLAN_LIMITS[k.code as Resource]?.column })).filter((k) => k.column),
      plans, requests, invoices, payments, labels,
      gateways: gateways.filter((g) => g.is_enabled).map(publicGateway),
    };
  }

  async requestChange(actor: Actor, input: z.infer<typeof ChangeBody>) {
    const [plan] = await this.db.query('SELECT code FROM plans WHERE code = ? AND is_active = 1', [input.planCode]);
    if (!plan) throw new UnprocessableEntityException('This plan is not available.');
    const sub = await subscription(this.db, actor.tenantId);
    if (sub.plan_code === plan.code) throw new ConflictException('You are already on this plan.');
    const [open] = await this.db.query(`SELECT id FROM plan_change_requests WHERE tenant_id = ? AND status = 'PENDING'`, [actor.tenantId]);
    if (open) throw new ConflictException('A plan change request is already pending.');
    const id = crypto.randomUUID();
    await this.db.tx(async (tx) => {
      await tx.run(
        'INSERT INTO plan_change_requests (id, tenant_id, from_plan, to_plan, note, requested_by, requested_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, actor.tenantId, sub.plan_code, plan.code, input.note ?? null, actor.id, timestamp()],
      );
      await audit(tx, actor, 'billing.plan_change_requested', 'plan_change_request', id, input);
    });
    return { id };
  }

  /**
   * Stops the subscription renewing. It keeps working until the date it is paid or trialled to, or from today when
   * there is no such date, and the cancellation can be withdrawn until then. Paying again also withdraws it.
   */
  async scheduleCancellation(actor: Actor) {
    return this.db.tx(async (tx) => {
      const sub = await lockSubscription(tx, actor.tenantId);
      if (!sub || sub.status === 'CANCELLED') throw new ConflictException('The subscription is already cancelled.');
      if (sub.cancel_at) throw new ConflictException(`Cancellation is already scheduled for ${sub.cancel_at}.`);
      const until = sub.status === 'TRIAL' ? sub.trial_ends_on : sub.renews_on;
      const cancelAt = until && until > today() ? until : today();
      await tx.run('UPDATE tenant_subscriptions SET cancel_at = ?, cancel_requested_by = ?, cancel_requested_at = ?, updated_at = ? WHERE tenant_id = ?',
        [cancelAt, actor.id, timestamp(), timestamp(), actor.tenantId]);
      await recordSubscriptionChange(tx, actor.tenantId, sub, 'CANCELLATION_SCHEDULED', 'CUSTOMER', actor.name ?? 'Customer');
      await audit(tx, actor, 'billing.cancellation_scheduled', 'subscription', actor.tenantId, { cancelAt });
      return { cancelAt };
    });
  }

  async withdrawCancellation(actor: Actor) {
    return this.db.tx(async (tx) => {
      const sub = await lockSubscription(tx, actor.tenantId);
      if (!sub?.cancel_at) throw new ConflictException('No cancellation is scheduled.');
      if (sub.cancel_at <= today()) throw new ConflictException('The cancellation has already taken effect. Choose a plan to subscribe again.');
      await tx.run('UPDATE tenant_subscriptions SET cancel_at = NULL, cancel_requested_by = NULL, cancel_requested_at = NULL, updated_at = ? WHERE tenant_id = ?', [timestamp(), actor.tenantId]);
      await recordSubscriptionChange(tx, actor.tenantId, sub, 'CANCELLATION_WITHDRAWN', 'CUSTOMER', actor.name ?? 'Customer');
      await audit(tx, actor, 'billing.cancellation_withdrawn', 'subscription', actor.tenantId, { cancelAt: sub.cancel_at });
      return { ok: true };
    });
  }

  async cancelRequest(actor: Actor, id: string) {
    const changed = await this.db.run(`UPDATE plan_change_requests SET status = 'CANCELLED' WHERE id = ? AND tenant_id = ? AND status = 'PENDING'`, [id, actor.tenantId]);
    if (!changed) throw new NotFoundException('Request not found.');
    await audit(this.db, actor, 'billing.plan_change_cancelled', 'plan_change_request', id);
    return { ok: true };
  }

  private async chooseGateway(tenantId: string, currency: string, requested?: string) {
    const gateways = await this.gateways();
    if (requested) {
      const gateway = gateways.find((g) => g.code === requested);
      if (!gateway) throw new NotFoundException('Payment gateway not found.');
      return gateway;
    }
    const country = await this.country(this.db, tenantId);
    const [local] = await this.db.query('SELECT gateway_code FROM gateway_country_defaults WHERE country_code = ?', [country]);
    const supports = (g: any) => g.is_enabled && g.currencies.includes(currency);
    const gateway = gateways.find((g) => g.code === local?.gateway_code && supports(g)) ?? gateways.find((g) => g.is_default && supports(g)) ?? gateways.find(supports);
    if (!gateway) throw new UnprocessableEntityException(`No payment gateway accepts ${currency}.`);
    return gateway;
  }

  async checkout(actor: Actor, input: z.infer<typeof CheckoutBody>) {
    const [plan] = await this.db.query('SELECT * FROM plans WHERE code = ? AND is_active = 1', [input.planCode]);
    if (!plan) throw new UnprocessableEntityException('This plan is not available.');
    const gateway = await this.chooseGateway(actor.tenantId, plan.currency, input.gatewayCode);
    if (!gateway.is_enabled) throw new UnprocessableEntityException(`${gateway.display_name} is switched off.`);
    if (!gateway.currencies.includes(plan.currency)) throw new UnprocessableEntityException(`${gateway.display_name} does not accept ${plan.currency}.`);
    const state = gatewayState(gateway);
    if (!state.configured) throw new ServiceUnavailableException(`${gateway.display_name} is not configured, so no payment can be taken. Contact the platform operator.`);
    const quote = await this.quote(this.db, actor.tenantId, plan);
    if (quote.amount_minor === '0') throw new UnprocessableEntityException('This plan has nothing to pay. Request it as a plan change.');
    const adapter = adapters.get(gateway.adapter)!;
    const id = crypto.randomUUID();
    await this.db.run(
      `INSERT INTO payment_checkouts (id, tenant_id, plan_code, gateway_code, mode, subtotal, tax_label, tax_rate, tax_amount, amount, amount_minor, currency, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, actor.tenantId, plan.code, gateway.code, gateway.mode, quote.subtotal, quote.tax_label, quote.tax_rate, quote.tax_amount, quote.total, quote.amount_minor, quote.currency, actor.id, timestamp()],
    );

    let result: Awaited<ReturnType<typeof adapter.createCheckout>>;
    try {
      result = await adapter.createCheckout(gateway.mode, gatewayEnv(adapter, gateway.mode).env, {
        checkoutId: id, tenantId: actor.tenantId, planName: plan.name, amountMinor: quote.amount_minor, currency: quote.currency, billingPeriod: plan.billing_period,
        customerEmail: actor.email, successUrl: `${appUrl()}/admin/billing?checkout=${id}`, cancelUrl: `${appUrl()}/admin/billing?cancelled=${id}`,
      });
    } catch (error) {
      await this.db.run(`UPDATE payment_checkouts SET status = 'FAILED' WHERE id = ?`, [id]);
      throw new ServiceUnavailableException((error as Error).message);
    }
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE payment_checkouts SET provider_ref = ? WHERE id = ?', [result.providerRef, id]);
      await audit(tx, actor, 'billing.checkout_created', 'payment_checkout', id, { plan: plan.code, gateway: gateway.code, mode: gateway.mode, total: quote.total });
    });
    return { id, url: result.url, mode: gateway.mode, gateway: gateway.display_name };
  }

  /** What the return page polls. It reads and never changes anything: only a verified webhook activates a plan. */
  async checkoutStatus(actor: Actor, id: string) {
    const [row] = await this.db.query('SELECT id, plan_code, status, mode, amount, currency FROM payment_checkouts WHERE id = ? AND tenant_id = ?', [id, actor.tenantId]);
    if (!row) throw new NotFoundException('Checkout not found.');
    return row;
  }

  async issueInvoice(tx: Queryable, tenantId: string, planCode: string, quote: Pick<Quote, 'subtotal' | 'tax_label' | 'tax_rate' | 'tax_amount' | 'total' | 'currency'>, periodStart: string, periodEnd: string, status: 'ISSUED' | 'PAID') {
    const [prefix, padding] = await Promise.all([textSetting(tx, 'invoice_number_prefix'), getSetting(tx, 'invoice_number_padding')]);
    const [sequence] = await tx.query(`SELECT next_value FROM platform_sequences WHERE sequence_key = 'SUBSCRIPTION_INVOICE' FOR UPDATE`);
    const value = Number(sequence.next_value);
    await tx.run(`UPDATE platform_sequences SET next_value = ? WHERE sequence_key = 'SUBSCRIPTION_INVOICE'`, [value + 1]);
    const id = crypto.randomUUID();
    const number = `${prefix}-${String(value).padStart(padding, '0')}`;
    await tx.run(
      `INSERT INTO subscription_invoices (id, tenant_id, number, plan_code, period_start, period_end, amount, subtotal, tax_label, tax_rate, tax_amount, currency, status, issued_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, tenantId, number, planCode, periodStart, periodEnd, quote.total, quote.subtotal, quote.tax_label, quote.tax_rate, quote.tax_amount, quote.currency, status, timestamp()],
    );
    return { id, number };
  }

  async recordPayment(tx: Queryable, row: {
    tenantId: string; invoiceId: string | null; method: 'GATEWAY' | 'MANUAL'; gatewayCode?: string | null; mode?: string | null; providerRef?: string | null;
    amount: string; currency: string; status: 'SUCCEEDED' | 'FAILED'; reference?: string | null; recordedBy?: string | null;
  }) {
    const id = crypto.randomUUID();
    await tx.run(
      `INSERT INTO subscription_payments (id, tenant_id, invoice_id, method, gateway_code, mode, provider_ref, amount, currency, status, reference, recorded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, row.tenantId, row.invoiceId, row.method, row.gatewayCode ?? null, row.mode ?? null, row.providerRef ?? null, row.amount, row.currency, row.status, row.reference ?? null, row.recordedBy ?? null, timestamp()],
    );
    return id;
  }

  /** Moves the paid-through date forward. A grace window past it is what lapses a subscription that was never renewed. */
  async extend(
    tx: Queryable, tenantId: string, planCode: string, gateway: { code: string } | null, refs: { subscriptionRef?: string | null; customerRef?: string | null },
    operatorName?: string,
  ) {
    const sub = await lockSubscription(tx, tenantId);
    const [plan] = await tx.query('SELECT billing_period FROM plans WHERE code = ?', [planCode]);
    const start = sub.plan_code === planCode && sub.renews_on && sub.renews_on > today() ? sub.renews_on : today();
    const renews = addPeriod(start, plan.billing_period);
    const grace = addDays(renews, await getSetting(tx, 'payment_grace_days'));
    await tx.run(
      `UPDATE tenant_subscriptions SET plan_code = ?, status = 'ACTIVE', renews_on = ?, grace_ends_on = ?, trial_ends_on = NULL,
         cancel_at = NULL, cancel_requested_by = NULL, cancel_requested_at = NULL,
         gateway_code = COALESCE(?, gateway_code), provider_subscription_ref = COALESCE(?, provider_subscription_ref), provider_customer_ref = COALESCE(?, provider_customer_ref), updated_at = ?
       WHERE tenant_id = ?`,
      [planCode, renews, grace, gateway?.code ?? null, refs.subscriptionRef ?? null, refs.customerRef ?? null, timestamp(), tenantId],
    );
    await recordSubscriptionChange(tx, tenantId, sub, sub.status === 'ACTIVE' || sub.status === 'PAST_DUE' ? 'RENEWED' : 'ACTIVATED',
      gateway ? 'GATEWAY' : 'OPERATOR', gateway ? `Payment gateway ${gateway.code}` : `Platform operator ${operatorName ?? ''}`.trim());
    return { start, end: addDays(renews, -1) };
  }

  async webhook(code: string, raw: Buffer | undefined, headers: Record<string, string | string[] | undefined>) {
    const [gateway] = await this.db.query('SELECT * FROM payment_gateways WHERE code = ?', [code]);
    if (!gateway) throw new NotFoundException('Unknown gateway.');
    const state = gatewayState(gateway);
    if (!state.configured) throw new ServiceUnavailableException(`${gateway.display_name} is not configured.`);
    if (!raw?.length) throw new BadRequestException('Empty body.');
    const adapter = adapters.get(gateway.adapter)!;
    const tolerance = await getSetting(this.db, 'webhook_tolerance_seconds');
    let event: NormalisedEvent;
    try {
      adapter.verify(raw, headers, gatewayEnv(adapter, gateway.mode).env, tolerance);
      event = adapter.parse(raw, headers);
    } catch {
      await operatorAudit(this.db, GATEWAY_ACTOR, 'billing.webhook_rejected', 'payment_gateway', code);
      throw new BadRequestException('The webhook signature is not valid.');
    }
    if (event.live !== null && event.live !== (gateway.mode === 'LIVE')) {
      await operatorAudit(this.db, GATEWAY_ACTOR, 'billing.webhook_wrong_mode', 'payment_gateway', code, { event: event.eventId });
      throw new BadRequestException('This event is from a different gateway mode.');
    }
    return this.db.tx(async (tx) => {
      // The event row and its effects commit together, so a failure is retried and a replay does nothing.
      const fresh = await tx.run(
        `INSERT IGNORE INTO payment_events (gateway_code, event_id, event_type, outcome, received_at) VALUES (?, ?, ?, 'PROCESSING', ?)`,
        [code, event.eventId, event.eventType.slice(0, 64), timestamp()],
      );
      if (!fresh) return { received: true, duplicate: true };
      const { outcome, tenantId } = await this.apply(tx, gateway, event);
      await tx.run('UPDATE payment_events SET outcome = ?, tenant_id = ? WHERE gateway_code = ? AND event_id = ?', [outcome, tenantId ?? null, code, event.eventId]);
      await operatorAudit(tx, GATEWAY_ACTOR, `billing.webhook_${outcome.toLowerCase()}`, 'payment_event', event.eventId.slice(0, 64), { gateway: code, type: event.eventType, tenantId });
      return { received: true, outcome };
    });
  }

  private async tenantAudit(tx: Queryable, tenantId: string, action: string, subjectType: string, subjectId: string, detail: unknown) {
    await audit(tx, { id: tenantId, tenantId, name: GATEWAY_ACTOR.name }, action, subjectType, subjectId, detail);
  }

  private async lastCheckout(tx: Queryable, tenantId: string) {
    const [row] = await tx.query(`SELECT * FROM payment_checkouts WHERE tenant_id = ? AND status = 'COMPLETED' ORDER BY completed_at DESC LIMIT 1`, [tenantId]);
    return row;
  }

  private async apply(tx: Queryable, gateway: any, event: NormalisedEvent): Promise<{ outcome: string; tenantId?: string }> {
    if (event.type === 'IGNORED') return { outcome: 'IGNORED' };
    const checkout = event.checkoutId
      ? (await tx.query('SELECT * FROM payment_checkouts WHERE id = ? AND gateway_code = ? FOR UPDATE', [event.checkoutId, gateway.code]))[0] : undefined;
    const sub = event.subscriptionRef
      ? (await tx.query('SELECT * FROM tenant_subscriptions WHERE provider_subscription_ref = ? AND gateway_code = ? FOR UPDATE', [event.subscriptionRef, gateway.code]))[0] : undefined;

    if (event.type === 'PAID') {
      if (!checkout) return { outcome: 'UNMATCHED' };
      const tenantId = checkout.tenant_id;
      if (checkout.status !== 'CREATED') return { outcome: 'ALREADY_APPLIED', tenantId };
      if (event.amountMinor !== checkout.amount_minor || event.currency !== checkout.currency) {
        await this.tenantAudit(tx, tenantId, 'billing.payment_amount_mismatch', 'payment_checkout', checkout.id, { expected: checkout.amount_minor, received: event.amountMinor });
        return { outcome: 'AMOUNT_MISMATCH', tenantId };
      }
      await tx.run(`UPDATE payment_checkouts SET status = 'COMPLETED', completed_at = ?, provider_ref = COALESCE(?, provider_ref) WHERE id = ?`, [timestamp(), event.providerRef ?? null, checkout.id]);
      const period = await this.extend(tx, tenantId, checkout.plan_code, gateway, event);
      await this.settle(tx, tenantId, gateway, checkout, period, event);
      await this.tenantAudit(tx, tenantId, 'billing.plan_activated', 'tenant', tenantId, { plan: checkout.plan_code, gateway: gateway.code, mode: gateway.mode });
      return { outcome: 'ACTIVATED', tenantId };
    }
    if (event.type === 'RENEWED') {
      if (!sub) return { outcome: 'UNMATCHED' };
      const paid = await this.lastCheckout(tx, sub.tenant_id);
      if (!paid || event.amountMinor !== paid.amount_minor || event.currency !== paid.currency) {
        await this.tenantAudit(tx, sub.tenant_id, 'billing.payment_amount_mismatch', 'tenant', sub.tenant_id, { received: event.amountMinor });
        return { outcome: 'AMOUNT_MISMATCH', tenantId: sub.tenant_id };
      }
      const period = await this.extend(tx, sub.tenant_id, sub.plan_code, gateway, {});
      await this.settle(tx, sub.tenant_id, gateway, paid, period, event);
      await this.tenantAudit(tx, sub.tenant_id, 'billing.renewed', 'tenant', sub.tenant_id, { gateway: gateway.code });
      return { outcome: 'RENEWED', tenantId: sub.tenant_id };
    }
    if (event.type === 'FAILED') {
      if (checkout?.status === 'CREATED') await tx.run(`UPDATE payment_checkouts SET status = 'FAILED' WHERE id = ?`, [checkout.id]);
      const tenantId = sub?.tenant_id ?? checkout?.tenant_id;
      if (!tenantId) return { outcome: 'UNMATCHED' };
      const reference = sub ? await this.lastCheckout(tx, tenantId) : checkout;
      if (reference) {
        await this.recordPayment(tx, {
          tenantId, invoiceId: null, method: 'GATEWAY', gatewayCode: gateway.code, mode: gateway.mode, providerRef: event.providerRef, amount: reference.amount, currency: reference.currency, status: 'FAILED',
        });
      }
      // A first checkout that fails leaves the subscription as it was; only a failed charge on a running one is past due.
      if (sub && ['ACTIVE', 'PAST_DUE'].includes(sub.status)) {
        const grace = addDays(today(), await getSetting(tx, 'payment_grace_days'));
        const before = await lockSubscription(tx, tenantId);
        await tx.run(`UPDATE tenant_subscriptions SET status = 'PAST_DUE', grace_ends_on = IF(status = 'PAST_DUE', grace_ends_on, ?), updated_at = ? WHERE tenant_id = ?`, [grace, timestamp(), tenantId]);
        await recordSubscriptionChange(tx, tenantId, before, 'PAYMENT_FAILED', 'GATEWAY', `Payment gateway ${gateway.code}`);
        await this.tenantAudit(tx, tenantId, 'billing.past_due', 'tenant', tenantId, { graceEndsOn: grace });
        return { outcome: 'PAST_DUE', tenantId };
      }
      return { outcome: 'CHECKOUT_FAILED', tenantId };
    }
    if (event.type === 'CHECKOUT_CANCELLED') {
      if (!checkout) return { outcome: 'UNMATCHED' };
      await tx.run(`UPDATE payment_checkouts SET status = 'CANCELLED' WHERE id = ? AND status = 'CREATED'`, [checkout.id]);
      return { outcome: 'CHECKOUT_CANCELLED', tenantId: checkout.tenant_id };
    }
    if (!sub) return { outcome: 'UNMATCHED' };
    const before = await lockSubscription(tx, sub.tenant_id);
    await tx.run(`UPDATE tenant_subscriptions SET status = 'CANCELLED', updated_at = ? WHERE tenant_id = ?`, [timestamp(), sub.tenant_id]);
    await recordSubscriptionChange(tx, sub.tenant_id, before, 'CANCELLED', 'GATEWAY', `Payment gateway ${gateway.code}`);
    await this.tenantAudit(tx, sub.tenant_id, 'billing.cancelled', 'tenant', sub.tenant_id, { gateway: gateway.code });
    return { outcome: 'CANCELLED', tenantId: sub.tenant_id };
  }

  private async settle(tx: Queryable, tenantId: string, gateway: any, checkout: any, period: { start: string; end: string }, event: NormalisedEvent) {
    const invoice = await this.issueInvoice(tx, tenantId, checkout.plan_code, {
      subtotal: checkout.subtotal, tax_label: checkout.tax_label, tax_rate: checkout.tax_rate, tax_amount: checkout.tax_amount, total: checkout.amount, currency: checkout.currency,
    }, period.start, period.end, 'PAID');
    await this.recordPayment(tx, {
      tenantId, invoiceId: invoice.id, method: 'GATEWAY', gatewayCode: gateway.code, mode: gateway.mode, providerRef: event.providerRef,
      amount: checkout.amount, currency: checkout.currency, status: 'SUCCEEDED', reference: event.eventId.slice(0, 96),
    });
  }
}

@Controller('org/billing')
export class BillingController {
  constructor(@Inject(BillingService) private billing: BillingService) {}

  @Get() @RequirePermission('billing.manage')
  overview(@CurrentActor() actor: Actor) { return this.billing.overview(actor); }

  @Post('change-requests') @RequirePermission('billing.manage')
  request(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.billing.requestChange(actor, parse(ChangeBody, body)); }

  @Post('cancellation') @HttpCode(200) @RequirePermission('billing.manage')
  scheduleCancellation(@CurrentActor() actor: Actor) { return this.billing.scheduleCancellation(actor); }

  @Post('cancellation/withdraw') @HttpCode(200) @RequirePermission('billing.manage')
  withdrawCancellation(@CurrentActor() actor: Actor) { return this.billing.withdrawCancellation(actor); }

  @Post('change-requests/:id/cancel') @HttpCode(200) @RequirePermission('billing.manage')
  cancel(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.billing.cancelRequest(actor, id); }

  @Post('checkout') @RequirePermission('billing.manage')
  checkout(@CurrentActor() actor: Actor, @Body() body: unknown) { return this.billing.checkout(actor, parse(CheckoutBody, body)); }

  @Get('checkouts/:id') @RequirePermission('billing.manage')
  status(@CurrentActor() actor: Actor, @Param('id') id: string) { return this.billing.checkoutStatus(actor, id); }
}

@Controller('billing')
export class WebhookController {
  constructor(@Inject(BillingService) private billing: BillingService) {}

  /** Public because the provider calls it. The signature over the raw bytes is the authentication. */
  @Public() @Post('webhook/:gateway') @HttpCode(200)
  webhook(@Param('gateway') gateway: string, @Req() req: any) { return this.billing.webhook(gateway, req.rawBody, req.headers); }
}
