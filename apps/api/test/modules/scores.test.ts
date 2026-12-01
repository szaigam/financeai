import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { generatePeriods } from '../../src/admin/provision.js';
import { type Session, startWorld, type World } from '../harness.js';

let w: World;
let maker: Session;
let checker: Session;
let customer: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const post = async (date: string, debit: string, credit: string, amount: string) => {
  const j = ok(await maker.post('/journals', {
    entityId: w.entityId, journalDate: date, narration: 'Test',
    lines: [{ accountId: w.account[debit], currency: 'USD', debit: amount }, { accountId: w.account[credit], currency: 'USD', credit: amount }],
  }), 201);
  ok(await maker.post(`/journals/${j.id}/submit`));
  await w.approveAndPost(j.id);
};
const invoice = async (date: string, amount: string) => {
  const created = ok(await maker.post('/subledger/documents', {
    entityId: w.entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: date, narration: 'Sale', currency: 'USD',
    lines: [{ accountId: w.account['4000'], unitPrice: amount }],
  }), 201);
  ok(await maker.post(`/subledger/documents/${created.id}/submit`));
  const doc = ok(await maker.get(`/subledger/documents/${created.id}`));
  await w.approveAndPost(doc.journal_id);
};
const scores = (query = '') => checker.get(`/analysis/scores?entityId=${w.entityId}&periodId=${w.period['2026-12']}${query}`);
const score = (r: any, code: string) => r.scores.find((s: any) => s.code === code);
const part = (s: any, key: string) => s.components.find((c: any) => c.key === key);

before(async () => {
  w = await startWorld({ name: 'scores', calcPort: 18142 });
  maker = w.sessions.maker;
  checker = w.sessions.checker;
  const [entity] = await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]);
  await generatePeriods(w.db, entity.tenant_id, w.entityId, 2025, 1);
  customer = ok(await maker.post('/subledger/ar/parties', { code: 'C1', name: 'Customer', currency: 'USD', paymentTermsDays: 30 }), 201).id;
  // PP&E moves only through the asset register, so this company holds a software licence instead and its PP&E is a real zero.
  w.account['1700'] = ok(await w.sessions.admin.post('/accounts', { code: '1700', name: 'Software licence', subtype: 'NON_CURRENT_ASSET', cashFlowTag: 'INVESTING' }), 201).id;

  // 2025: funding 1,000; loan 500; licence 400. Revenue 1,000 (600 invoiced, 400 cash); cost of sales 500; salaries 200; amortisation 40.
  // Net income 260. At 2025-12-31: cash 800, receivables 600, licence 360 -> assets 1,760; loan 500; equity 1,260.
  await post('2025-01-01', '1000', '3000', '1000');
  await post('2025-01-05', '1000', '2500', '500');
  await post('2025-01-06', '1700', '1000', '400');
  await invoice('2025-06-10', '600');
  await post('2025-06-20', '1000', '4000', '400');
  await post('2025-07-01', '5000', '1000', '500');
  await post('2025-08-01', '6000', '1000', '200');
  await post('2025-12-31', '6900', '1700', '40');
  // 2026: revenue 1,200 (900 invoiced, 300 cash); cost of sales 600; salaries 240; amortisation 50; loan repaid 100. Net income 310.
  // At 2026-12-31: cash 160, receivables 1,500, licence 310 -> assets 1,970; loan 400; equity 1,000 + 260 + 310 = 1,570.
  await invoice('2026-03-10', '900');
  await post('2026-03-15', '1000', '4000', '300');
  await post('2026-04-01', '5000', '1000', '600');
  await post('2026-05-01', '6000', '1000', '240');
  await post('2026-09-01', '2500', '1000', '100');
  await post('2026-12-31', '6900', '1700', '50');
});
after(async () => { await w?.close(); });

describe('analysis scores', () => {
  it('reads twelve months against the twelve before and names the Altman variant used', async () => {
    const r = ok(await scores());
    assert.deepEqual(r.current_range, { from: '2026-01-01', to: '2026-12-31' });
    assert.deepEqual(r.comparative_range, { from: '2025-01-01', to: '2025-12-31' });
    assert.equal(r.history_start, '2025-01-01');
    assert.equal(r.profile.code, 'NON_MANUFACTURER');
    assert.equal(score(r, 'ALTMAN_Z_DOUBLE_PRIME').primary, true);
    assert.equal(score(r, 'ALTMAN_Z_PRIME').primary, false);
    assert.ok(score(r, 'ALTMAN_Z_PRIME').source.includes('Altman'));
  });

  it('computes Altman Z″ and Z′ by hand', async () => {
    const r = ok(await scores());
    // Working capital 1,660 (no current liabilities); retained earnings 0 + 570 unclosed profit; EBIT 310; equity 1,570; liabilities 400; assets 1,970.
    // Z″ = (6.56 × 1,660 + 3.26 × 570 + 6.72 × 310) / 1,970 + 1.05 × 1,570/400 = 7.528426 + 4.12125 = 11.649676
    const zpp = score(r, 'ALTMAN_Z_DOUBLE_PRIME');
    assert.equal(zpp.value, '11.6497');
    assert.equal(zpp.zone.code, 'SAFE');
    assert.equal(part(zpp, 'retained_earnings_to_assets').value, '0.2893');
    // Z′ = (0.717 × 1,660 + 0.847 × 570 + 3.107 × 310 + 0.998 × 1,200) / 1,970 + 0.420 × 3.925 = 1.946081 + 1.6485 = 3.594581
    assert.equal(score(r, 'ALTMAN_Z_PRIME').value, '3.5946');
  });

  it('never computes the original Z without a market value of equity', async () => {
    const z = score(ok(await scores()), 'ALTMAN_Z');
    assert.equal(z.value, null);
    assert.equal(z.status, 'INCOMPLETE');
    assert.match(part(z, 'market_equity_to_liabilities').reason, /market value of equity/);
  });

  it('reports Piotroski as incomplete, naming each missing input, with the signals it can test', async () => {
    const f = score(ok(await scores()), 'PIOTROSKI_F');
    assert.equal(f.value, null);
    assert.equal(f.status, 'INCOMPLETE');
    // Nothing is posted before 2025, so last year has no opening assets; there are no current liabilities in either year.
    assert.match(part(f, 'roa_improved').reason, /nothing is posted before 2025-01-01/);
    assert.match(part(f, 'liquidity_improved').reason, /Current liabilities at 2026-12-31 is zero/);
    assert.equal(part(f, 'roa_positive').point, 1); // 310 / 1,760
    assert.equal(part(f, 'cfo_positive').point, 0); // operating cash flow -540
    assert.equal(part(f, 'no_equity_issued').point, 1);
    assert.equal(part(f, 'margin_improved').point, 0); // 50% both years
    assert.equal(f.tested, 5); // ROA, CFO, accrual, equity, margin; leverage, turnover and ROA change need last year's opening assets
    assert.equal(f.points, 2);
  });

  it('computes Beneish M by hand', async () => {
    const m = score(ok(await scores()), 'BENEISH_M');
    // DSRI (1,500/1,200)/(600/1,000) = 2.083333  GMI 0.5/0.5 = 1  AQI (310/1,970)/(360/1,760) = 0.769318  SGI 1.2
    // DEPI (40/40)/(50/50) = 1 (no PP&E)  SGAI (240/1,200)/(200/1,000) = 1  LVGI (400/1,970)/(500/1,760) = 0.714721
    // TATA (310 + 540)/1,970 = 0.431472
    // M = -4.84 + 1.916667 + 0.528 + 0.310805 + 1.0704 + 0.115 - 0.172 + 2.018858 - 0.233714 = 0.714015
    assert.deepEqual(Object.fromEntries(m.components.map((c: any) => [c.key, c.value])), {
      dsri: '2.0833', gmi: '1.0000', aqi: '0.7693', sgi: '1.2000', depi: '1.0000', sgai: '1.0000', lvgi: '0.7147', tata: '0.4315',
    });
    assert.equal(m.value, '0.7140');
    assert.equal(m.zone.code, 'LIKELY');
    assert.deepEqual(m.missing, []);
  });

  it('gives quality of earnings and growth', async () => {
    const r = ok(await scores());
    const q = score(r, 'EARNINGS_QUALITY');
    // Operating cash flow 310 + 50 - 900 = -540. Accruals (310 + 540) / ((1,760 + 1,970) / 2) = 850 / 1,865 = 45.5764%.
    assert.equal(part(q, 'accruals_ratio').value, '45.5764');
    assert.equal(part(q, 'cash_conversion').value, '-1.7419');
    const g = score(r, 'GROWTH');
    assert.equal(part(g, 'revenue').value, '20.0000');
    assert.equal(part(g, 'net_income').value, '19.2308'); // 310 / 260 - 1
    assert.equal(part(g, 'revenue').years, 1);
  });

  it('switches the primary Altman variant by profile and refuses unknown profiles', async () => {
    const r = ok(await scores('&profile=MANUFACTURER'));
    assert.equal(score(r, 'ALTMAN_Z_PRIME').primary, true);
    assert.equal((await scores('&profile=NOPE')).status, 422);
  });

  it('keeps other organisations out', async () => {
    assert.equal((await w.sessions.stranger.get(`/analysis/scores?entityId=${w.entityId}&periodId=${w.period['2026-12']}`)).status, 404);
  });
});
