import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let op: Session;
let tenantId: string;

const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };

before(async () => {
  w = await startWorld({ name: 'erasure', calcPort: 18163 });
  tenantId = (await w.sessions.stranger.get('/context')).body.tenant.id;
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'erasure@ops.example', name: 'Erasure', password: PASSWORD });
  op = new Session();
  ok(await op.post('/platform/auth/login', { email: 'erasure@ops.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) }));
});
after(async () => { await w?.close(); });

describe('organisation erasure requests', () => {
  it('suspend the organisation and say plainly that nothing was deleted', async () => {
    const companiesBefore = Number((await w.db.query('SELECT COUNT(*) AS n FROM legal_entities WHERE tenant_id = ?', [tenantId]))[0].n);
    const { id } = ok(await op.post('/platform/compliance/deletion-requests', { tenantId, reason: 'Article 17 request from the customer', legalHold: false }), 201);
    const result = ok(await op.post(`/platform/compliance/deletion-requests/${id}/suspend`));
    assert.equal(result.status, 'SUSPENDED');
    assert.equal(result.deleted, false);
    assert.equal(result.still_held.companies, companiesBefore);
    assert.equal(Number((await w.db.query('SELECT COUNT(*) AS n FROM legal_entities WHERE tenant_id = ?', [tenantId]))[0].n), companiesBefore);
    assert.equal((await w.db.query('SELECT status FROM tenant_status WHERE tenant_id = ?', [tenantId]))[0].status, 'SUSPENDED');
    const [log] = await w.db.query(`SELECT action FROM compliance_audit_log WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1`, [tenantId]);
    assert.equal(log.action, 'ERASURE_SUSPENDED');
    assert.equal((await op.post(`/platform/compliance/deletion-requests/${id}/suspend`)).status, 409, 'only once');
  });

  it('refuse while a legal hold applies', async () => {
    const { id } = ok(await op.post('/platform/compliance/deletion-requests', { tenantId, reason: 'Request under litigation hold', legalHold: true }), 201);
    assert.equal((await op.post(`/platform/compliance/deletion-requests/${id}/suspend`)).status, 403);
  });
});
