import { createHmac } from 'node:crypto';
import { safeEqual } from './crypto.js';

export type Mode = 'TEST' | 'LIVE';

export interface CheckoutRequest {
  checkoutId: string; tenantId: string; planName: string; amountMinor: string; currency: string; billingPeriod: string;
  successUrl: string; cancelUrl: string; customerEmail: string;
}
export interface CheckoutResult { url: string; providerRef: string }

export type NormalisedType = 'PAID' | 'RENEWED' | 'FAILED' | 'CANCELLED' | 'CHECKOUT_CANCELLED' | 'IGNORED';

export interface NormalisedEvent {
  eventId: string;
  eventType: string;
  type: NormalisedType;
  /** False when the provider says the event came from its test environment. Null when it does not say. */
  live: boolean | null;
  checkoutId?: string | null;
  providerRef?: string | null;
  subscriptionRef?: string | null;
  customerRef?: string | null;
  amountMinor?: string | null;
  currency?: string | null;
}

export interface GatewayAdapter {
  /** Environment variables this adapter needs in the given mode. Names only; values are never returned. */
  requiredEnv(mode: Mode): string[];
  /** Why a set of keys is unusable in this mode, such as a live key on a test gateway. */
  keyProblem?(mode: Mode, env: Record<string, string>): string | null;
  createCheckout(mode: Mode, env: Record<string, string>, input: CheckoutRequest): Promise<CheckoutResult>;
  /** Throws unless the signature over the exact raw bytes is valid and fresh. */
  verify(raw: Buffer, headers: Record<string, string | string[] | undefined>, env: Record<string, string>, toleranceSeconds: number, now?: number): void;
  parse(raw: Buffer, headers: Record<string, string | string[] | undefined>): NormalisedEvent;
}

const hmacHex = (secret: string, data: Buffer | string) => createHmac('sha256', secret).update(data).digest('hex');
const header = (headers: Record<string, string | string[] | undefined>, name: string) => {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
};

async function provider(url: string, init: RequestInit, name: string) {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  const body: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${name} refused the checkout (${res.status}).`);
  return body;
}

/** https://docs.stripe.com/webhooks#verify-manually: v1 is HMAC-SHA256 of "<t>.<raw body>". */
export function stripeSignature(secret: string, raw: Buffer | string, timestamp: number) {
  return `t=${timestamp},v1=${hmacHex(secret, Buffer.concat([Buffer.from(`${timestamp}.`), Buffer.from(raw)]))}`;
}

const stripe: GatewayAdapter = {
  requiredEnv: (mode) => [`STRIPE_${mode}_SECRET_KEY`, `STRIPE_${mode}_WEBHOOK_SECRET`],
  keyProblem(mode, env) {
    const key = env[`STRIPE_${mode}_SECRET_KEY`];
    const prefix = mode === 'LIVE' ? 'sk_live_' : 'sk_test_';
    return key.startsWith(prefix) || key.startsWith(prefix.replace('sk_', 'rk_')) ? null : `the secret key is not a ${mode.toLowerCase()} key`;
  },
  async createCheckout(mode, env, input) {
    const interval = ({ MONTHLY: ['month', '1'], QUARTERLY: ['month', '3'], ANNUAL: ['year', '1'] } as Record<string, string[]>)[input.billingPeriod];
    const form = new URLSearchParams({
      mode: 'subscription',
      client_reference_id: input.checkoutId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      customer_email: input.customerEmail,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': input.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': input.amountMinor,
      'line_items[0][price_data][product_data][name]': input.planName,
      'line_items[0][price_data][recurring][interval]': interval[0],
      'line_items[0][price_data][recurring][interval_count]': interval[1],
      'metadata[checkout_id]': input.checkoutId,
      'subscription_data[metadata][checkout_id]': input.checkoutId,
    });
    const body = await provider('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST', body: form,
      headers: { authorization: `Bearer ${env[`STRIPE_${mode}_SECRET_KEY`]}`, 'content-type': 'application/x-www-form-urlencoded' },
    }, 'Stripe');
    return { url: body.url, providerRef: body.id };
  },
  verify(raw, headers, env, toleranceSeconds, now = Date.now()) {
    const signature = header(headers, 'stripe-signature');
    if (!signature) throw new Error('Missing signature');
    const pairs = signature.split(',').map((p) => p.split('='));
    const t = pairs.find(([k]) => k === 't')?.[1];
    const signatures = pairs.filter(([k]) => k === 'v1').map(([, v]) => v);
    if (!t || !/^\d+$/.test(t) || !signatures.length) throw new Error('Malformed signature');
    const secret = env.STRIPE_LIVE_WEBHOOK_SECRET ?? env.STRIPE_TEST_WEBHOOK_SECRET;
    const expected = stripeSignature(secret, raw, Number(t)).split('v1=')[1];
    if (!signatures.some((s) => safeEqual(s, expected))) throw new Error('Bad signature');
    if (Math.abs(Math.floor(now / 1000) - Number(t)) > toleranceSeconds) throw new Error('Stale signature');
  },
  parse(raw) {
    const event = JSON.parse(raw.toString('utf8'));
    const object = event.data?.object ?? {};
    const base = { eventId: String(event.id), eventType: String(event.type), live: typeof event.livemode === 'boolean' ? event.livemode : null };
    const money = { amountMinor: object.amount_total ?? object.amount_paid ?? object.amount_due, currency: object.currency?.toUpperCase() };
    // Newer Stripe API versions move the subscription id under parent.subscription_details.
    const invoiceSubscription = object.subscription ?? object.parent?.subscription_details?.subscription;
    const minor = money.amountMinor === undefined || money.amountMinor === null ? null : String(money.amountMinor);
    switch (event.type) {
      case 'checkout.session.completed':
        if (object.payment_status !== 'paid') return { ...base, type: 'IGNORED' };
        return {
          ...base, type: 'PAID', checkoutId: object.metadata?.checkout_id ?? object.client_reference_id,
          providerRef: object.id, subscriptionRef: object.subscription, customerRef: object.customer, amountMinor: minor, currency: money.currency,
        };
      case 'checkout.session.expired':
        return { ...base, type: 'CHECKOUT_CANCELLED', checkoutId: object.metadata?.checkout_id ?? object.client_reference_id };
      case 'invoice.paid':
        // The first invoice of a subscription is the checkout itself, handled above.
        if (object.billing_reason !== 'subscription_cycle') return { ...base, type: 'IGNORED' };
        return { ...base, type: 'RENEWED', providerRef: object.id, subscriptionRef: invoiceSubscription, amountMinor: minor, currency: money.currency };
      case 'invoice.payment_failed':
        return { ...base, type: 'FAILED', providerRef: object.id, subscriptionRef: invoiceSubscription, amountMinor: minor, currency: money.currency };
      case 'customer.subscription.deleted':
        return { ...base, type: 'CANCELLED', subscriptionRef: object.id };
      default:
        return { ...base, type: 'IGNORED' };
    }
  },
};

/** https://razorpay.com/docs/webhooks/validate-test/: hex HMAC-SHA256 of the raw body. The scheme carries no timestamp. */
export const razorpaySignature = (secret: string, raw: Buffer | string) => hmacHex(secret, raw);

const razorpay: GatewayAdapter = {
  requiredEnv: (mode) => [`RAZORPAY_${mode}_KEY_ID`, `RAZORPAY_${mode}_KEY_SECRET`, `RAZORPAY_${mode}_WEBHOOK_SECRET`],
  keyProblem(mode, env) {
    const prefix = mode === 'LIVE' ? 'rzp_live_' : 'rzp_test_';
    return env[`RAZORPAY_${mode}_KEY_ID`].startsWith(prefix) ? null : `the key id is not a ${mode.toLowerCase()} key`;
  },
  async createCheckout(mode, env, input) {
    const auth = Buffer.from(`${env[`RAZORPAY_${mode}_KEY_ID`]}:${env[`RAZORPAY_${mode}_KEY_SECRET`]}`).toString('base64');
    const body = await provider('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        amount: Number(input.amountMinor), currency: input.currency, reference_id: input.checkoutId.replaceAll('-', '').slice(0, 40), description: input.planName,
        customer: { email: input.customerEmail }, callback_url: input.successUrl, callback_method: 'get',
        notes: { checkout_id: input.checkoutId },
      }),
    }, 'Razorpay');
    return { url: body.short_url, providerRef: body.id };
  },
  verify(raw, headers, env) {
    const signature = header(headers, 'x-razorpay-signature');
    if (!signature) throw new Error('Missing signature');
    const secret = env.RAZORPAY_LIVE_WEBHOOK_SECRET ?? env.RAZORPAY_TEST_WEBHOOK_SECRET;
    if (!safeEqual(signature, razorpaySignature(secret, raw))) throw new Error('Bad signature');
  },
  parse(raw, headers) {
    const event = JSON.parse(raw.toString('utf8'));
    const payload = event.payload ?? {};
    const link = payload.payment_link?.entity;
    const payment = payload.payment?.entity;
    const subscription = payload.subscription?.entity;
    const id = header(headers, 'x-razorpay-event-id') ?? '';
    if (!id) throw new Error('Missing event id');
    const base = { eventId: id, eventType: String(event.event), live: null };
    const money = { amountMinor: payment?.amount === undefined ? null : String(payment.amount), currency: payment?.currency ?? null };
    switch (event.event) {
      case 'payment_link.paid':
        return { ...base, ...money, type: 'PAID', checkoutId: link?.notes?.checkout_id, providerRef: link?.id, customerRef: link?.customer_id ?? null };
      case 'payment_link.cancelled':
      case 'payment_link.expired':
        return { ...base, type: 'CHECKOUT_CANCELLED', checkoutId: link?.notes?.checkout_id };
      case 'payment.failed':
        return { ...base, ...money, type: 'FAILED', checkoutId: payment?.notes?.checkout_id ?? null, providerRef: payment?.id };
      case 'subscription.charged':
        return { ...base, ...money, type: 'RENEWED', providerRef: payment?.id, subscriptionRef: subscription?.id };
      case 'subscription.cancelled':
        return { ...base, type: 'CANCELLED', subscriptionRef: subscription?.id };
      default:
        return { ...base, type: 'IGNORED' };
    }
  },
};

/** Behaviour lives here; which gateway uses which adapter is data in payment_gateways. */
export const adapters = new Map<string, GatewayAdapter>([['stripe', stripe], ['razorpay', razorpay]]);

export function gatewayEnv(adapter: GatewayAdapter, mode: Mode) {
  const names = adapter.requiredEnv(mode);
  const missing = names.filter((n) => !process.env[n]);
  const env = Object.fromEntries(names.filter((n) => process.env[n]).map((n) => [n, process.env[n] as string]));
  return { env, missing };
}

/** The result of asking whether a gateway can be used. Holds env variable names, never their values. */
export function gatewayState(row: any) {
  const adapter = adapters.get(row.adapter);
  if (!adapter) return { configured: false, problem: `no ${row.adapter} adapter is installed`, missing: [] as string[] };
  const { env, missing } = gatewayEnv(adapter, row.mode);
  if (missing.length) return { configured: false, problem: `missing ${missing.join(', ')}`, missing };
  const problem = adapter.keyProblem?.(row.mode, env) ?? null;
  return { configured: !problem, problem, missing };
}
