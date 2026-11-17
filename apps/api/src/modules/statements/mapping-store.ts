import type { Actor } from '../../auth/auth.js';
import { type Queryable, timestamp } from '../../db/db.js';

export interface MappingChange {
  entityId: string;
  kindCode: string;
  lineKey: string;
  treatment: string;
  accountId: string | null;
  /** How the mapping was found (mapping_methods.code). A person's choice is MANUAL. */
  method: string;
  importId?: string | null;
}

/** Which mapping methods need a person to confirm them (mapping_methods.needs_review). */
export async function methodsNeedingReview(db: Queryable): Promise<Set<string>> {
  return new Set((await db.query('SELECT code FROM mapping_methods WHERE needs_review = 1')).map((m: any) => m.code as string));
}

/**
 * Saves the company's mapping for one statement line and records the change in statement_line_map_history. A method
 * that needs review leaves the mapping PENDING_REVIEW: it is a suggestion, and the upload cannot post until a person
 * confirms or changes it. A person's own choice (MANUAL) is approved by the choosing.
 */
export async function saveMapping(db: Queryable, actor: Actor, change: MappingChange, review: Set<string>) {
  const pending = review.has(change.method);
  const now = timestamp();
  await db.run(
    `INSERT INTO statement_line_maps (entity_id, kind_code, line_key, treatment, account_id, method_code, review_status, reviewed_by, reviewed_at, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE treatment = VALUES(treatment), account_id = VALUES(account_id), method_code = VALUES(method_code),
       review_status = VALUES(review_status), reviewed_by = VALUES(reviewed_by), reviewed_at = VALUES(reviewed_at),
       updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
    [change.entityId, change.kindCode, change.lineKey, change.treatment, change.accountId, change.method,
      pending ? 'PENDING_REVIEW' : 'APPROVED', pending ? null : actor.id, pending ? null : now, actor.id, now],
  );
  await history(db, actor, change, pending ? 'SUGGESTED' : change.method === 'MANUAL' ? 'CHANGED' : 'CONFIRMED', pending ? 'PENDING_REVIEW' : 'APPROVED', now);
}

/** Removes the company's mapping for a line, keeping the removal in the history. */
export async function clearMapping(db: Queryable, actor: Actor, change: Pick<MappingChange, 'entityId' | 'kindCode' | 'lineKey' | 'importId'>) {
  const [old] = await db.query('SELECT treatment, account_id, method_code FROM statement_line_maps WHERE entity_id = ? AND kind_code = ? AND line_key = ?',
    [change.entityId, change.kindCode, change.lineKey]);
  if (!old) return;
  await db.run('DELETE FROM statement_line_maps WHERE entity_id = ? AND kind_code = ? AND line_key = ?', [change.entityId, change.kindCode, change.lineKey]);
  await history(db, actor, { ...change, treatment: old.treatment, accountId: old.account_id, method: old.method_code }, 'CLEARED', null, timestamp());
}

/** Confirms suggested mappings as they stand: the person accepts the suggestion, which becomes APPROVED. */
export async function confirmMappings(db: Queryable, actor: Actor, entityId: string, lines: { kindCode: string; lineKey: string }[], importId: string | null) {
  let confirmed = 0;
  const now = timestamp();
  for (const l of lines) {
    const [row] = await db.query(
      `SELECT treatment, account_id, method_code FROM statement_line_maps WHERE entity_id = ? AND kind_code = ? AND line_key = ? AND review_status = 'PENDING_REVIEW'`,
      [entityId, l.kindCode, l.lineKey],
    );
    if (!row) continue;
    await db.run(
      `UPDATE statement_line_maps SET review_status = 'APPROVED', reviewed_by = ?, reviewed_at = ? WHERE entity_id = ? AND kind_code = ? AND line_key = ?`,
      [actor.id, now, entityId, l.kindCode, l.lineKey],
    );
    await history(db, actor, { entityId, kindCode: l.kindCode, lineKey: l.lineKey, treatment: row.treatment, accountId: row.account_id, method: row.method_code, importId }, 'CONFIRMED', 'APPROVED', now);
    confirmed++;
  }
  return confirmed;
}

async function history(db: Queryable, actor: Actor, c: Pick<MappingChange, 'entityId' | 'kindCode' | 'lineKey' | 'importId'> & Partial<MappingChange>, action: string, status: string | null, at: string) {
  await db.run(
    `INSERT INTO statement_line_map_history (tenant_id, entity_id, kind_code, line_key, action, treatment, account_id, method_code, review_status, import_id, changed_by, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [actor.tenantId, c.entityId, c.kindCode, c.lineKey, action, c.treatment ?? null, c.accountId ?? null, c.method ?? null, status, c.importId ?? null, actor.id, at],
  );
}
