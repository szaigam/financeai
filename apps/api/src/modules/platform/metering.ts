import { type Queryable, timestamp } from '../../db/db.js';

// API requests are counted in memory and written in one statement per organisation every few seconds, instead of a
// database write (and a disk commit) on every request. Readers of usage flush first, so what they show is exact.
const FLUSH_MS = 5000;
const pending = new Map<string, number>();
let flushTimer: NodeJS.Timeout | null = null;
let flushDb: Queryable | null = null;

export function countApiRequest(db: Queryable, tenantId: string) {
  pending.set(tenantId, (pending.get(tenantId) ?? 0) + 1);
  flushDb = db;
  if (!flushTimer) {
    flushTimer = setTimeout(() => { flushTimer = null; void flushApiRequests().catch(() => undefined); }, FLUSH_MS);
    flushTimer.unref();
  }
}

/** Writes the counted requests. Safe to call any time; counts that fail to write are kept for the next flush. */
export async function flushApiRequests(db: Queryable | null = flushDb) {
  if (!db || !pending.size) return;
  const batch = [...pending.entries()];
  pending.clear();
  for (const [tenantId, n] of batch) {
    try {
      await recordUsage(db, tenantId, 'API_REQUESTS', n);
    } catch {
      pending.set(tenantId, (pending.get(tenantId) ?? 0) + n);
    }
  }
}

/**
 * Records one use of a meter: always into the day's counter, and also as an event when the meter keeps events.
 * Kept free of other platform imports, so any module can meter without pulling in the platform's controllers.
 */
export async function recordUsage(
  db: Queryable, tenantId: string, meter: string, quantity: number,
  context: { userId?: string | null; subjectType?: string | null; subjectId?: string | null } = {},
) {
  if (!(quantity > 0)) return;
  await db.run(
    `INSERT INTO usage_daily (tenant_id, meter_code, usage_day, quantity) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)`,
    [tenantId, meter, new Date().toISOString().slice(0, 10), quantity],
  );
  const [m] = await db.query('SELECT keeps_events FROM usage_meters WHERE code = ?', [meter]);
  if (m?.keeps_events) {
    await db.run(
      'INSERT INTO usage_events (id, tenant_id, meter_code, quantity, user_id, subject_type, subject_id, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), tenantId, meter, quantity, context.userId ?? null, context.subjectType ?? null, context.subjectId ?? null, timestamp()],
    );
  }
}
