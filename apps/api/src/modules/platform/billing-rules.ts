import { ForbiddenException } from '@nestjs/common';
import { getSetting, type Queryable, timestamp } from '../../db/db.js';

/**
 * Every plan limit: the plans column holding it (NULL = unlimited), the API input naming it, the create routes it
 * guards, and how usage is counted. Its wording is plan_limit_kinds. Monthly counts run from the first of the month.
 */
type Count = (tenant: string, monthStart: string) => [string, unknown[]];

export const PLAN_LIMITS = {
  users: { column: 'max_users', input: 'maxUsers', paths: ['/api/users'],
    count: ((t) => ['SELECT COUNT(*) AS n FROM users WHERE tenant_id = ? AND is_active = 1', [t]]) as Count },
  entities: { column: 'max_entities', input: 'maxEntities', paths: ['/api/entities'],
    count: ((t) => ['SELECT COUNT(*) AS n FROM legal_entities WHERE tenant_id = ?', [t]]) as Count },
  journals: { column: 'max_monthly_journals', input: 'maxMonthlyJournals', paths: ['/api/journals'],
    count: ((t, m) => ['SELECT COUNT(*) AS n FROM journals WHERE tenant_id = ? AND created_at >= ?', [t, m]]) as Count },
  connections: { column: 'max_connections', input: 'maxConnections', paths: ['/api/connections'],
    count: ((t) => [`SELECT COUNT(*) AS n FROM connections WHERE tenant_id = ? AND status <> 'DISCONNECTED'`, [t]]) as Count },
  // Checked by the import services rather than by path, because connector syncs import through the same code.
  imports: { column: 'max_monthly_imports', input: 'maxMonthlyImports', paths: [],
    count: ((t, m) => [`SELECT (SELECT COUNT(*) FROM statement_imports WHERE tenant_id = ? AND created_at >= ?)
      + (SELECT COUNT(*) FROM import_batches WHERE tenant_id = ? AND created_at >= ?) AS n`, [t, m, t, m]]) as Count },
  ai_tokens: { column: 'max_monthly_ai_tokens', input: 'maxMonthlyAiTokens', paths: ['/api/copilot/ask'],
    count: ((t, m) => [`SELECT COALESCE(SUM(m.input_tokens + m.output_tokens), 0) AS n FROM ai_messages m
      JOIN ai_conversations c ON c.id = m.conversation_id WHERE c.tenant_id = ? AND m.created_at >= ?`, [t, m]]) as Count },
};

export type Resource = keyof typeof PLAN_LIMITS;
export const RESOURCES = Object.keys(PLAN_LIMITS) as Resource[];

/** The limit a POST to this path counts against, if any. */
export const resourceForPath = (path: string) => RESOURCES.find((r) => (PLAN_LIMITS[r].paths as readonly string[]).includes(path)) ?? null;

export async function textSetting(db: Queryable, key: string) {
  const [row] = await db.query('SELECT value FROM platform_settings WHERE setting_key = ?', [key]);
  if (!row) throw new Error(`Missing platform setting ${key}`);
  return String(row.value);
}

export const today = () => new Date().toISOString().slice(0, 10);

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function addPeriod(date: string, period: string) {
  const months = ({ MONTHLY: 1, QUARTERLY: 3, ANNUAL: 12 } as Record<string, number>)[period] ?? 1;
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Counts only. Nothing here reads a journal's or a conversation's content, so the operator can see it too. */
export async function usageCounts(db: Queryable, tenantId: string): Promise<Record<Resource, number>> {
  const monthStart = `${today().slice(0, 7)}-01 00:00:00`;
  const counts = await Promise.all(RESOURCES.map(async (r) => {
    const [row] = await db.query(...PLAN_LIMITS[r].count(tenantId, monthStart));
    return [r, Number(row.n)] as const;
  }));
  return Object.fromEntries(counts) as Record<Resource, number>;
}

/** Wording for each limit, in display order. */
export const limitKinds = (db: Queryable) => db.query('SELECT code, label, noun, description FROM plan_limit_kinds ORDER BY sort_order');

export async function subscription(db: Queryable, tenantId: string): Promise<any> {
  const [row] = await db.query(
    `SELECT s.*, p.name AS plan_name, ${RESOURCES.map((r) => `p.${PLAN_LIMITS[r].column}`).join(', ')}
     FROM tenant_subscriptions s JOIN plans p ON p.code = s.plan_code WHERE s.tenant_id = ?`,
    [tenantId],
  );
  return row;
}

interface SubscriptionFacts {
  status: string; trial_ends_on: string | null; renews_on?: string | null; grace_ends_on: string | null; cancel_at?: string | null;
}

/** A subscription stops being in good standing when its trial or grace period ends, or it is cancelled. */
export function lapsed(sub: SubscriptionFacts, on = today()) {
  if (sub.status === 'CANCELLED') return 'The subscription has been cancelled.';
  if (sub.cancel_at && sub.cancel_at <= on) return `The subscription was cancelled from ${sub.cancel_at}.`;
  if (sub.status === 'TRIAL' && sub.trial_ends_on && sub.trial_ends_on < on) return `The trial ended on ${sub.trial_ends_on}.`;
  if (['ACTIVE', 'PAST_DUE'].includes(sub.status) && sub.grace_ends_on && sub.grace_ends_on < on) return `The payment grace period ended on ${sub.grace_ends_on}.`;
  return null;
}

export type Lifecycle = 'TRIAL' | 'ACTIVE' | 'PAYMENT_PENDING' | 'GRACE_PERIOD' | 'PAST_DUE' | 'CANCEL_SCHEDULED' | 'CANCELLED' | 'EXPIRED' | 'SUSPENDED';

/**
 * The one state to show for a subscription, worked out from what is stored: the organisation's status, the
 * subscription's status and dates, and whether a checkout is open. The first rule that applies wins, so a suspended
 * organisation reads as suspended whatever its billing says.
 */
export function lifecycle(sub: SubscriptionFacts, facts: { suspended: boolean; checkoutOpen: boolean }, on = today()): Lifecycle {
  if (facts.suspended) return 'SUSPENDED';
  if (sub.status === 'CANCELLED' || (sub.cancel_at && sub.cancel_at <= on)) return 'CANCELLED';
  if (lapsed(sub, on)) return 'EXPIRED';
  if (sub.status === 'PAST_DUE') return sub.grace_ends_on ? 'GRACE_PERIOD' : 'PAST_DUE';
  if (sub.status === 'ACTIVE' && sub.renews_on && sub.renews_on < on) return 'GRACE_PERIOD';
  if (sub.cancel_at) return 'CANCEL_SCHEDULED';
  if (facts.checkoutOpen) return 'PAYMENT_PENDING';
  return sub.status === 'TRIAL' ? 'TRIAL' : 'ACTIVE';
}

/** lifecycle() for one organisation, reading the facts it needs. */
export async function tenantLifecycle(db: Queryable, tenantId: string, sub?: any): Promise<Lifecycle | null> {
  sub ??= await subscription(db, tenantId);
  if (!sub) return null;
  const hours = await getSetting(db, 'checkout_pending_hours');
  const since = new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 23).replace('T', ' ');
  const [[status], [checkout]] = await Promise.all([
    db.query('SELECT status FROM tenant_status WHERE tenant_id = ?', [tenantId]),
    db.query(`SELECT id FROM payment_checkouts WHERE tenant_id = ? AND status = 'CREATED' AND created_at >= ? LIMIT 1`, [tenantId, since]),
  ]);
  return lifecycle(sub, { suspended: status?.status === 'SUSPENDED', checkoutOpen: Boolean(checkout) });
}

/** Refuses with the same body PlatformGate sends, for limits checked inside a service. */
export async function assertWithinLimit(db: Queryable, tenantId: string, resource: Resource) {
  const problem = await limitProblem(db, tenantId, resource);
  if (problem) throw new ForbiddenException({ statusCode: 403, ...problem });
}

export async function limitProblem(db: Queryable, tenantId: string, resource: Resource, pending = 0) {
  const sub = await subscription(db, tenantId);
  if (!sub) return null;
  const reason = lapsed(sub);
  if (reason) return { code: 'SUBSCRIPTION_LAPSED', message: `${reason} Renew under Subscription & Billing to add more.` };
  const limit = sub[PLAN_LIMITS[resource].column];
  if (limit === null) return null;
  const usage = await usageCounts(db, tenantId);
  if (usage[resource] + pending >= limit) {
    const [kind] = await db.query('SELECT noun FROM plan_limit_kinds WHERE code = ?', [resource]);
    return { code: 'PLAN_LIMIT', message: `The ${sub.plan_name} plan allows ${limit} ${kind?.noun ?? resource}. Change plan under Subscription & Billing to add more.` };
  }
  return null;
}

/**
 * Whether each module is open to a tenant. A feature is open when it is always included, or when an override on it
 * or on its group says so, or failing both when the plan lists it. A group is open when any of its features is.
 */
export async function moduleAccess(db: Queryable, tenantId: string): Promise<Map<string, { label: string; open: boolean; parent: string | null }>> {
  const [modules, [sub], overrides] = await Promise.all([
    db.query('SELECT code, parent_code, label, always_included FROM modules'),
    db.query('SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]),
    db.query('SELECT module_code, is_enabled FROM tenant_module_overrides WHERE tenant_id = ?', [tenantId]),
  ]);
  const inPlan = new Set(sub ? (await db.query('SELECT module_code FROM plan_modules WHERE plan_code = ?', [sub.plan_code])).map((r) => r.module_code as string) : []);
  const override = new Map(overrides.map((o) => [o.module_code as string, Boolean(o.is_enabled)]));
  const access = new Map<string, { label: string; open: boolean; parent: string | null }>();
  const group = (code: string) => modules.find((m) => m.code === code);
  for (const m of modules.filter((x) => x.parent_code)) {
    const parent = group(m.parent_code);
    const open = !sub || Boolean(m.always_included || parent?.always_included) || (override.get(m.code) ?? override.get(m.parent_code) ?? inPlan.has(m.code));
    access.set(m.code, { label: m.label, open, parent: m.parent_code });
  }
  for (const m of modules.filter((x) => !x.parent_code)) {
    const children = [...access.values()].filter((c) => c.parent === m.code);
    const open = !sub || Boolean(m.always_included) || (children.length ? children.some((c) => c.open) : (override.get(m.code) ?? inPlan.has(m.code)));
    access.set(m.code, { label: m.label, open, parent: null });
  }
  return access;
}

/** Groups and features outside a tenant's plan. */
export async function lockedModules(db: Queryable, tenantId: string): Promise<{ code: string; label: string }[]> {
  return [...(await moduleAccess(db, tenantId)).entries()].filter(([, a]) => !a.open).map(([code, a]) => ({ code, label: a.label }));
}

const problemFor = (label: string) => ({ code: 'PLAN_MODULE', message: `${label} is not included in your plan. Change plan under Subscription & Billing.` });

/** The plan problem with a feature, or null. */
export async function featureProblem(db: Queryable, tenantId: string, moduleCode: string | null) {
  if (!moduleCode) return null;
  const feature = (await moduleAccess(db, tenantId)).get(moduleCode);
  return feature && !feature.open ? problemFor(feature.label) : null;
}

/** The plan problem with an API path, or null. Only paths listed in module_api_prefixes belong to a plan feature. */
export async function moduleProblem(db: Queryable, tenantId: string, path: string) {
  const rows = await db.query(
    `SELECT path_prefix, module_code FROM module_api_prefixes WHERE ? = path_prefix OR ? LIKE CONCAT(path_prefix, '/%') ORDER BY LENGTH(path_prefix) DESC`, [path, path],
  );
  if (!rows.length) return null;
  const owners = rows.filter((r) => r.path_prefix === rows[0].path_prefix).map((r) => r.module_code as string);
  const access = await moduleAccess(db, tenantId);
  if (owners.some((code) => access.get(code)?.open ?? true)) return null;
  return problemFor(access.get(owners[0])!.label);
}

export async function startSubscription(db: Queryable, tenantId: string) {
  const [plan] = await db.query('SELECT code, trial_days FROM plans WHERE is_default = 1 AND is_active = 1 ORDER BY sort_order LIMIT 1');
  if (!plan) throw new Error('No default plan is set.');
  const start = today();
  await db.run(
    `INSERT IGNORE INTO tenant_subscriptions (tenant_id, plan_code, status, trial_ends_on, updated_at) VALUES (?, ?, ?, ?, ?)`,
    [tenantId, plan.code, plan.trial_days > 0 ? 'TRIAL' : 'ACTIVE', plan.trial_days > 0 ? addDays(start, plan.trial_days) : null, timestamp()],
  );
}

export async function operatorAudit(db: Queryable, operator: { id: string | null; name: string }, action: string, subjectType: string, subjectId: string, detail?: unknown) {
  await db.run(
    `INSERT INTO platform_audit_log (operator_id, operator_name, action, subject_type, subject_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [operator.id, operator.name, action, subjectType, subjectId, detail === undefined ? null : JSON.stringify(detail), timestamp()],
  );
}

export const GATEWAY_ACTOR = { id: null, name: 'Payment gateway webhook' };
