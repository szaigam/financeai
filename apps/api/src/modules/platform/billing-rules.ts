import { ForbiddenException } from '@nestjs/common';
import { getSetting, type Queryable, timestamp } from '../../db/db.js';
import { lockSubscription, recordSubscriptionChange } from './subscription-events.js';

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
  // Exports are GET requests, so the export service checks this itself before writing the file.
  exports: { column: 'max_monthly_exports', input: 'maxMonthlyExports', paths: [],
    count: ((t, m) => [`SELECT COALESCE(SUM(quantity), 0) AS n FROM usage_daily WHERE tenant_id = ? AND meter_code = 'REPORT_EXPORTS' AND usage_day >= ?`, [t, m.slice(0, 10)]]) as Count },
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
  const limit = (await effectiveLimits(db, tenantId, sub))[resource].effective;
  if (limit === null) return null;
  const usage = await usageCounts(db, tenantId);
  if (usage[resource] + pending >= limit) {
    const [kind] = await db.query('SELECT noun FROM plan_limit_kinds WHERE code = ?', [resource]);
    return { code: 'PLAN_LIMIT', message: `Your subscription (${sub.plan_name} plan and add-ons) allows ${limit} ${kind?.noun ?? resource}. Change plan or add more under Subscription & Billing.` };
  }
  return null;
}

/** Why something is closed to an organisation, or null when it is open. */
export type ClosedReason = 'PLAN' | 'RELEASE' | 'DEPENDENCY' | 'OVERRIDE' | null;
export interface Access { label: string; open: boolean; parent: string | null; reason: ClosedReason }

/** What the organisation's active add-ons grant, summed over units: extra limits, and modules and capabilities opened. */
export async function addOnGrants(db: Queryable, tenantId: string) {
  const rows = await db.query(
    `SELECT g.grant_kind, g.target_code, g.quantity, t.quantity AS units FROM tenant_add_ons t
     JOIN add_on_grants g ON g.add_on_code = t.add_on_code
     WHERE t.tenant_id = ? AND t.status = 'ACTIVE' AND t.starts_on <= ? AND (t.ends_on IS NULL OR t.ends_on >= ?)`,
    [tenantId, today(), today()],
  );
  const limits = new Map<string, number>();
  const modules = new Set<string>();
  const capabilities = new Set<string>();
  for (const r of rows) {
    if (r.grant_kind === 'LIMIT') limits.set(r.target_code, (limits.get(r.target_code) ?? 0) + Number(r.quantity) * Number(r.units));
    else if (r.grant_kind === 'MODULE') modules.add(r.target_code);
    else capabilities.add(r.target_code);
  }
  return { limits, modules, capabilities };
}

/** The limit that applies: the plan's (NULL is unlimited) plus whatever active add-ons give. */
export async function effectiveLimits(db: Queryable, tenantId: string, sub?: any) {
  sub ??= await subscription(db, tenantId);
  const grants = await addOnGrants(db, tenantId);
  return Object.fromEntries(RESOURCES.map((r) => {
    const plan = sub ? sub[PLAN_LIMITS[r].column] : null;
    const extra = grants.limits.get(r) ?? 0;
    return [r, { plan: plan === null || plan === undefined ? null : Number(plan), add_ons: extra, effective: plan === null || plan === undefined ? null : Number(plan) + extra }];
  })) as Record<Resource, { plan: number | null; add_ons: number; effective: number | null }>;
}

/**
 * Whether each module is open to a tenant. A menu item is open when its release state lets customers have it, every
 * module it depends on is open, and it is always included, or an override on it or its group says so, or failing an
 * override the plan or an active add-on includes it. A group is open when any of its items is.
 */
// A page asks for about fifteen things at once, and every request checks module access. One calculation per
// organisation serves the burst: it is kept for ACCESS_TTL_MS, and any change that can alter access (an operator or
// billing write, see gate.ts) clears it at once, so a change applies on the next request.
const ACCESS_TTL_MS = 2000;
const accessCache = new Map<string, { at: number; value: Promise<Map<string, Access>> }>();

export function clearAccessCache() {
  accessCache.clear();
}

export function moduleAccess(db: Queryable, tenantId: string): Promise<Map<string, Access>> {
  const hit = accessCache.get(tenantId);
  if (hit && Date.now() - hit.at < ACCESS_TTL_MS) return hit.value;
  const value = computeModuleAccess(db, tenantId);
  accessCache.set(tenantId, { at: Date.now(), value });
  value.catch(() => accessCache.delete(tenantId));
  return value;
}

async function computeModuleAccess(db: Queryable, tenantId: string): Promise<Map<string, Access>> {
  const [modules, [sub], overrides, dependencies, grants] = await Promise.all([
    db.query(`SELECT m.code, m.parent_code, m.label, m.always_included, s.is_customer_available FROM modules m
              JOIN module_release_states s ON s.code = m.release_state_code`),
    db.query('SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]),
    db.query('SELECT module_code, is_enabled FROM tenant_module_overrides WHERE tenant_id = ?', [tenantId]),
    db.query('SELECT module_code, depends_on_code FROM module_dependencies'),
    addOnGrants(db, tenantId),
  ]);
  const inPlan = new Set(sub ? (await db.query('SELECT module_code FROM plan_modules WHERE plan_code = ?', [sub.plan_code])).map((r) => r.module_code as string) : []);
  const override = new Map(overrides.map((o) => [o.module_code as string, Boolean(o.is_enabled)]));
  const access = new Map<string, Access>();
  const group = (code: string) => modules.find((m) => m.code === code);
  for (const m of modules.filter((x) => x.parent_code)) {
    const parent = group(m.parent_code);
    let reason: ClosedReason = null;
    if (!m.is_customer_available || !parent?.is_customer_available) reason = 'RELEASE';
    else if (sub && !(m.always_included || parent?.always_included)) {
      const set = override.get(m.code) ?? override.get(m.parent_code);
      if (set === false) reason = 'OVERRIDE';
      else if (set === undefined && !inPlan.has(m.code) && !grants.modules.has(m.code) && !grants.modules.has(m.parent_code)) reason = 'PLAN';
    }
    access.set(m.code, { label: m.label, open: reason === null, parent: m.parent_code, reason });
  }
  // A dependency closes a module whatever else opens it; repeated until nothing changes, so chains resolve.
  for (let changed = true; changed;) {
    changed = false;
    for (const d of dependencies) {
      const a = access.get(d.module_code);
      const on = access.get(d.depends_on_code);
      if (a?.open && on && !on.open) { a.open = false; a.reason = 'DEPENDENCY'; changed = true; }
    }
  }
  for (const m of modules.filter((x) => !x.parent_code)) {
    const children = [...access.values()].filter((c) => c.parent === m.code);
    let reason: ClosedReason = null;
    if (!m.is_customer_available) reason = 'RELEASE';
    else if (sub && !m.always_included) {
      const open = children.length ? children.some((c) => c.open) : (override.get(m.code) ?? (inPlan.has(m.code) || grants.modules.has(m.code)));
      if (!open) reason = children.length ? (children.every((c) => c.reason === 'RELEASE') ? 'RELEASE' : 'PLAN') : 'PLAN';
    }
    access.set(m.code, { label: m.label, open: reason === null, parent: null, reason });
  }
  return access;
}

/**
 * Whether each capability is open. It needs its module open and its own release state available; then an
 * organisation override decides, failing which the plan or an active add-on must include it.
 */
export async function capabilityAccess(db: Queryable, tenantId: string, modules?: Map<string, Access>) {
  modules ??= await moduleAccess(db, tenantId);
  const [caps, [sub], overrides, grants] = await Promise.all([
    db.query(`SELECT c.code, c.module_code, c.label, s.is_customer_available FROM module_capabilities c
              JOIN module_release_states s ON s.code = c.release_state_code ORDER BY c.sort_order`),
    db.query('SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?', [tenantId]),
    db.query('SELECT capability_code, is_enabled FROM tenant_capability_overrides WHERE tenant_id = ?', [tenantId]),
    addOnGrants(db, tenantId),
  ]);
  const inPlan = new Set(sub ? (await db.query('SELECT capability_code FROM plan_capabilities WHERE plan_code = ?', [sub.plan_code])).map((r) => r.capability_code as string) : []);
  const override = new Map(overrides.map((o) => [o.capability_code as string, Boolean(o.is_enabled)]));
  const access = new Map<string, Access>();
  for (const c of caps) {
    const module = modules.get(c.module_code);
    let reason: ClosedReason = null;
    if (!c.is_customer_available) reason = 'RELEASE';
    else if (!module?.open) reason = module?.reason ?? 'PLAN';
    else if (sub) {
      const set = override.get(c.code);
      if (set === false) reason = 'OVERRIDE';
      else if (set === undefined && !inPlan.has(c.code) && !grants.capabilities.has(c.code)) reason = 'PLAN';
    }
    access.set(c.code, { label: c.label, open: reason === null, parent: c.module_code, reason });
  }
  return access;
}

/** A capability rule matches a path when each pattern segment equals the path's (or is *), and the method agrees. */
export function ruleMatches(pattern: string, ruleMethod: string, method: string, path: string) {
  if (ruleMethod !== '*' && ruleMethod !== method) return false;
  const want = pattern.split('/').filter(Boolean);
  const have = path.split('/').filter(Boolean);
  if (have.length < want.length) return false;
  return want.every((segment, i) => segment === '*' || segment === have[i]);
}

/** The plan problem with a request's capability, or null. Paths no capability rule claims are not checked here. */
export async function capabilityProblem(db: Queryable, tenantId: string, method: string, path: string) {
  const rules = (await db.query('SELECT capability_code, http_method, path_pattern FROM capability_api_rules'))
    .filter((r) => ruleMatches(r.path_pattern, r.http_method, method, path));
  if (!rules.length) return null;
  const access = await capabilityAccess(db, tenantId);
  const closed = rules.map((r) => access.get(r.capability_code)).find((a) => a && !a.open);
  return closed ? { code: 'PLAN_CAPABILITY', message: `${closed.label} is not included in your plan. Change plan under Subscription & Billing.` } : null;
}

/** Everything an organisation may use, and why not where it may not: one answer for the gate, the customer and the operator. */
export async function entitlements(db: Queryable, tenantId: string) {
  const sub = await subscription(db, tenantId);
  const [state, limits, usage, kinds, modules, addOns] = await Promise.all([
    tenantLifecycle(db, tenantId, sub), effectiveLimits(db, tenantId, sub), usageCounts(db, tenantId), limitKinds(db), moduleAccess(db, tenantId),
    db.query(
      `SELECT t.id, t.add_on_code, a.name, t.quantity, t.status, t.starts_on, t.ends_on, t.source, t.note, t.created_by, t.created_at
       FROM tenant_add_ons t JOIN add_ons a ON a.code = t.add_on_code WHERE t.tenant_id = ? ORDER BY t.created_at DESC`, [tenantId],
    ),
  ]);
  const capabilities = await capabilityAccess(db, tenantId, modules);
  const list = (m: Map<string, Access>) => [...m.entries()].map(([code, a]) => ({ code, ...a }));
  return {
    plan: sub ? { code: sub.plan_code, name: sub.plan_name } : null,
    status: sub?.status ?? null,
    lifecycle: state,
    standing: sub ? (lapsed(sub) ?? 'In good standing') : 'No subscription',
    limits: kinds.map((k: any) => ({ code: k.code, label: k.label, noun: k.noun, ...limits[k.code as Resource], used: usage[k.code as Resource] })),
    modules: list(modules),
    capabilities: list(capabilities),
    add_ons: addOns,
  };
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
  const inserted = await db.run(
    `INSERT IGNORE INTO tenant_subscriptions (tenant_id, plan_code, status, trial_ends_on, updated_at) VALUES (?, ?, ?, ?, ?)`,
    [tenantId, plan.code, plan.trial_days > 0 ? 'TRIAL' : 'ACTIVE', plan.trial_days > 0 ? addDays(start, plan.trial_days) : null, timestamp()],
  );
  if (inserted) await recordSubscriptionChange(db, tenantId, null, 'STARTED', 'SYSTEM', 'Sign-up', { plan: plan.code, trial_days: plan.trial_days });
}

export async function operatorAudit(db: Queryable, operator: { id: string | null; name: string }, action: string, subjectType: string, subjectId: string, detail?: unknown) {
  await db.run(
    `INSERT INTO platform_audit_log (operator_id, operator_name, action, subject_type, subject_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [operator.id, operator.name, action, subjectType, subjectId, detail === undefined ? null : JSON.stringify(detail), timestamp()],
  );
}

export const GATEWAY_ACTOR = { id: null, name: 'Payment gateway webhook' };
