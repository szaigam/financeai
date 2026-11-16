import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Actor } from '../auth/auth.js';
import { type Queryable, timestamp } from '../db/db.js';

export const canAccessEntity = (actor: Actor, entityId: string) =>
  actor.entityIds === null || actor.entityIds.includes(entityId);

/** Entities the actor cannot reach are reported as missing, so their existence is not revealed. */
export async function loadEntity(db: Queryable, actor: Actor, entityId: string) {
  const [entity] = await db.query(
    `SELECT e.*, c.minor_units, s.name AS accounting_standard
     FROM legal_entities e
     JOIN currencies c ON c.code = e.functional_currency
     JOIN accounting_standards s ON s.code = e.standard_code
     WHERE e.id = ? AND e.tenant_id = ?`,
    [entityId, actor.tenantId],
  );
  if (!entity || !canAccessEntity(actor, entity.id)) throw new NotFoundException('Entity not found.');
  return entity;
}

export async function controlAccount(db: Queryable, tenantId: string, role: string): Promise<string> {
  const [row] = await db.query('SELECT account_id FROM control_accounts WHERE tenant_id = ? AND role_code = ?', [tenantId, role]);
  if (!row) throw new UnprocessableEntityException(`No account is set for ${role}.`);
  return row.account_id;
}

/** Gapless numbering per entity and series. The row lock holds until the transaction commits. */
export async function nextSequence(tx: Queryable, entityId: string, key: string, prefix: string) {
  await tx.run('INSERT IGNORE INTO document_sequences (entity_id, sequence_key, next_value) VALUES (?, ?, 1)', [entityId, key]);
  const [row] = await tx.query('SELECT next_value FROM document_sequences WHERE entity_id = ? AND sequence_key = ? FOR UPDATE', [entityId, key]);
  const value = Number(row.next_value);
  await tx.run('UPDATE document_sequences SET next_value = ? WHERE entity_id = ? AND sequence_key = ?', [value + 1, entityId, key]);
  return `${prefix}-${String(value).padStart(6, '0')}`;
}

/** In a support session the audit trail names the operator acting, not only the customer whose session it is. */
function actorLabel(actor: Pick<Actor, 'name'> & { impersonation?: Actor['impersonation'] }) {
  const op = actor.impersonation?.isImpersonated ? actor.impersonation.operatorName : null;
  return (op ? `${actor.name} (support session by operator ${op})` : actor.name).slice(0, 160);
}

export async function audit(
  db: Queryable, actor: Pick<Actor, 'id' | 'tenantId' | 'name'>, action: string, subjectType: string, subjectId: string, detail?: unknown,
) {
  await db.run(
    `INSERT INTO audit_log (id, tenant_id, actor_id, actor_name, action, subject_type, subject_id, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), actor.tenantId, actor.id, actorLabel(actor), action, subjectType, subjectId,
      detail === undefined ? null : JSON.stringify(detail), timestamp()],
  );
}
