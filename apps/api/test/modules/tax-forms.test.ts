import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { base32Decode, totp, totpStep } from '../../src/modules/platform/crypto.js';
import { PASSWORD, Session, startWorld, type World } from '../harness.js';

let w: World;
let op: Session;
let country: string;

const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body)); return res.body; };
const boxes = (net = 'Net tax') => [
  { boxCode: '1', label: 'Tax on sales', kind: 'SUM', measure: 'TAX', ledger: 'AR' },
  { boxCode: '2', label: 'Tax on purchases', kind: 'SUM', measure: 'TAX', ledger: 'AP' },
  { boxCode: '3', label: net, kind: 'FORMULA', terms: [{ boxCode: '1', sign: 1 }, { boxCode: '2', sign: -1 }] },
];

before(async () => {
  w = await startWorld({ name: 'taxforms', calcPort: 18167 });
  [{ jurisdiction_code: country }] = await w.db.query('SELECT jurisdiction_code FROM legal_entities WHERE id = ?', [w.entityId]);
  const { createOperator } = await import('../../src/modules/platform/operator.js');
  const created = await createOperator(w.db, { email: 'forms@ops.example', name: 'Forms', password: PASSWORD });
  op = new Session();
  ok(await op.post('/platform/auth/login', { email: 'forms@ops.example', password: PASSWORD, code: totp(base32Decode(created.secret), totpStep()) }));
});
after(async () => { await w?.close(); });

describe('statutory tax forms', () => {
  let v1: string;
  let v2: string;
  const form = { code: 'TEST-RET', jurisdictionCode: '', taxType: 'VAT', name: 'Test return', authority: 'Test authority', sourceNote: 'Test layout, not a real form' };

  it('are drafted with their boxes, and refuse a formula naming a box not on the form', async () => {
    form.jurisdictionCode = country;
    const bad = await op.post('/platform/tax-forms', { ...form, effectiveFrom: '2026-01-01', boxes: [boxes()[0], { ...boxes()[2], terms: [{ boxCode: '9', sign: 1 }] }] });
    assert.equal(bad.status, 422);
    v1 = ok(await op.post('/platform/tax-forms', { ...form, effectiveFrom: '2026-01-01', boxes: boxes() }), 201).id;
    assert.equal(ok(await op.get(`/platform/tax-forms/${v1}`)).boxes.length, 3);
    assert.equal((await op.post('/platform/tax-forms', { ...form, effectiveFrom: '2026-02-01', boxes: boxes() })).status, 409, 'one draft at a time');
  });

  it('check formulas with the engine before publishing', async () => {
    ok(await op.put(`/platform/tax-forms/${v1}`, { ...form, effectiveFrom: '2026-01-01', boxes: [
      { boxCode: 'A', label: 'A', kind: 'FORMULA', terms: [{ boxCode: 'B', sign: 1 }] }, { boxCode: 'B', label: 'B', kind: 'FORMULA', terms: [{ boxCode: 'A', sign: 1 }] },
    ] }));
    const loop = await op.post(`/platform/tax-forms/${v1}/publish`);
    assert.equal(loop.status, 422);
    assert.match(JSON.stringify(loop.body), /depends on itself/);
    ok(await op.put(`/platform/tax-forms/${v1}`, { ...form, effectiveFrom: '2026-01-01', boxes: boxes() }));
    ok(await op.post(`/platform/tax-forms/${v1}/publish`));
  });

  it('cannot change once published; a new version replaces it from its start date', async () => {
    assert.equal((await op.put(`/platform/tax-forms/${v1}`, { ...form, effectiveFrom: '2026-01-01', boxes: boxes('Changed') })).status, 409);
    await assert.rejects(w.db.run(`UPDATE tax_form_boxes SET label = 'x' WHERE form_id = ?`, [v1]), /cannot change/);
    await assert.rejects(w.db.run('DELETE FROM tax_forms WHERE id = ?', [v1]), /cannot be deleted/);
    const early = ok(await op.post('/platform/tax-forms', { ...form, effectiveFrom: '2025-06-01', boxes: boxes('Net, version 2') }), 201);
    assert.equal(early.version, 2);
    assert.equal((await op.post(`/platform/tax-forms/${early.id}/publish`)).status, 422, 'must start after version 1');
    ok(await op.put(`/platform/tax-forms/${early.id}`, { ...form, effectiveFrom: '2026-07-01', boxes: boxes('Net, version 2') }));
    ok(await op.post(`/platform/tax-forms/${early.id}/publish`));
    v2 = early.id;
    const list = ok(await op.get('/platform/tax-forms'));
    const first = list.find((f: any) => f.id === v1);
    assert.equal(first.effective_to, '2026-06-30');
  });

  it('show an organisation the version in force for its registered tax, by date', async () => {
    assert.equal(ok(await w.sessions.admin.get(`/tax/forms?entityId=${w.entityId}&on=2026-03-01`)).forms.length, 0, 'no VAT registration yet');
    await w.db.run(
      `INSERT INTO tax_registrations (id, tenant_id, entity_id, tax_type, jurisdiction_code, registration_number, filing_frequency, effective_from, created_at)
       VALUES (UUID(), (SELECT tenant_id FROM legal_entities WHERE id = ?), ?, 'VAT', ?, 'TEST-1', (SELECT code FROM tax_filing_frequencies ORDER BY sort_order LIMIT 1), '2026-01-01', NOW(3))`,
      [w.entityId, w.entityId, country],
    );
    const march = ok(await w.sessions.admin.get(`/tax/forms?entityId=${w.entityId}&on=2026-03-01`));
    assert.deepEqual(march.forms.map((f: any) => f.version), [1]);
    const august = ok(await w.sessions.admin.get(`/tax/forms?entityId=${w.entityId}&on=2026-08-01`));
    assert.equal(august.forms[0].id, v2);
    assert.equal(august.forms[0].boxes[2].label, 'Net, version 2');
    assert.equal((await w.sessions.stranger.get(`/tax/forms?entityId=${w.entityId}`)).status, 404, 'another organisation cannot read this company');
  });

  it('are managed only by operators, and retire without leaving their periods', async () => {
    assert.equal((await w.sessions.admin.get('/platform/tax-forms')).status, 401);
    ok(await op.post(`/platform/tax-forms/${v2}/retire`));
    const march = ok(await w.sessions.admin.get(`/tax/forms?entityId=${w.entityId}&on=2026-03-01`));
    assert.equal(march.forms[0].id, v1, 'returns for earlier periods still use their version');
  });
});
