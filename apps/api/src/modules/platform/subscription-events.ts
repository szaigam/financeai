import { UnprocessableEntityException } from '@nestjs/common';
import { type Queryable, timestamp } from '../../db/db.js';

export type SubscriptionSource = 'OPERATOR' | 'GATEWAY' | 'CUSTOMER' | 'SYSTEM';

/** The subscription row, locked for the rest of the transaction, as it was before a change. */
export async function lockSubscription(tx: Queryable, tenantId: string) {
  const [row] = await tx.query('SELECT plan_code, status, trial_ends_on, renews_on, grace_ends_on, cancel_at FROM tenant_subscriptions WHERE tenant_id = ? FOR UPDATE', [tenantId]);
  return row ?? null;
}

/**
 * Called after a change to a subscription, inside the same transaction. A change of stored status must be one that
 * subscription_transitions allows from this source, or the whole transaction is refused. Every change, including
 * plan and date changes, is added to subscription_events.
 */
export async function recordSubscriptionChange(
  tx: Queryable, tenantId: string, before: any, event: string, source: SubscriptionSource, actorName: string, detail?: unknown,
) {
  const after = await lockSubscription(tx, tenantId);
  if (!after) return;
  if (before && before.status !== after.status) {
    const [rule] = await tx.query('SELECT allowed_sources FROM subscription_transitions WHERE from_status = ? AND to_status = ?', [before.status, after.status]);
    const allowed = String(rule?.allowed_sources ?? '').split(',').map((s) => s.trim());
    if (!allowed.includes(source)) {
      throw new UnprocessableEntityException(`A subscription cannot move from ${before.status} to ${after.status}${rule ? ` by ${source.toLowerCase()} action` : ''}.`);
    }
  }
  const changed = (k: string) => String(before?.[k] ?? '') !== String(after[k] ?? '');
  const dates = ['trial_ends_on', 'renews_on', 'grace_ends_on', 'cancel_at'].filter(changed);
  await tx.run(
    `INSERT INTO subscription_events (id, tenant_id, event_code, from_status, to_status, from_plan, to_plan, source, actor_name, detail, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), tenantId, event, before?.status ?? null, after.status, before?.plan_code ?? null, after.plan_code, source, actorName.slice(0, 160),
      JSON.stringify({ ...(detail && typeof detail === 'object' ? detail : {}), ...Object.fromEntries(dates.map((d) => [d, { from: before?.[d] ?? null, to: after[d] ?? null }])) }), timestamp()],
  );
}

export function subscriptionEvents(db: Queryable, tenantId: string, limit = 100) {
  return db.query(
    `SELECT e.id, e.event_code, t.label, t.description, e.from_status, e.to_status, e.from_plan, e.to_plan, e.source, e.actor_name, e.detail, e.occurred_at
     FROM subscription_events e JOIN subscription_event_types t ON t.code = e.event_code
     WHERE e.tenant_id = ? ORDER BY e.occurred_at DESC LIMIT ?`, [tenantId, limit],
  ).then((rows) => rows.map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null })));
}
