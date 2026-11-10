import { type Queryable, timestamp } from '../../db/db.js';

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
