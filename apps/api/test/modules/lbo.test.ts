import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const figure = (result: any, label: string) => result.summary.find((f: any) => f.label === label)?.value;
const deal = { entry_ebitda: '100', entry_multiple: '8', exit_multiple: '8', holding_years: '2', ebitda_growth: '10', tranches: [{ name: 'Senior', multiple: '4', rate: '10' }] };

before(async () => { w = await startWorld({ name: 'lbo', calcPort: 18141 }); });
after(async () => { await w.close(); });

describe('buyout model', () => {
  it('offers the revolver, PIK, distribution and covenant fields as data', async () => {
    const lbo = ok(await w.sessions.cfo.get('/corporate/kinds')).find((k: any) => k.code === 'lbo');
    const keys = lbo.fields.map((f: any) => f.key);
    for (const key of ['revolver_size', 'revolver_fee', 'minimum_cash', 'distribution_rate', 'max_net_leverage', 'min_interest_cover', 'entry_revenue']) assert.ok(keys.includes(key), key);
    assert.ok(lbo.fields.find((f: any) => f.key === 'tranches').columns.some((c: any) => c.key === 'pik_rate'));
  });

  it('calculates a deal worked by hand', async () => {
    // Debt 400, equity 400; debt 330 then 242; exit 968 - 242 = 726, IRR sqrt(1.815) - 1 = 34.72%.
    const result = ok(await w.sessions.cfo.post('/corporate/calculate', { kind: 'lbo', assumptions: deal }));
    assert.equal(figure(result, 'Exit equity'), '726.00');
    assert.equal(figure(result, 'Sponsor IRR'), '34.72');
    assert.equal(result.detail.entry_exit.irr[2][2], '34.72');
  });

  it('pays distributions and solves IRR on the equity cash flows', async () => {
    // Equity 300; distributions 40 and 60; exit equity 360. Flows -300, 40, 420 give 25.18%.
    const result = ok(await w.sessions.cfo.post('/corporate/calculate', {
      kind: 'lbo', assumptions: { ...deal, entry_multiple: '5', exit_multiple: '5', ebitda_growth: '0', cash_sweep: '0', distribution_rate: '50', tranches: [{ name: 'Senior', multiple: '2', rate: '10' }] },
    }));
    assert.deepEqual(result.detail.equity_flows, ['-300.00', '40.00', '420.00']);
    assert.equal(figure(result, 'Sponsor IRR'), '25.18');
  });

  it('explains a structure with no equity left', async () => {
    const res = await w.sessions.cfo.post('/corporate/calculate', { kind: 'lbo', assumptions: { ...deal, tranches: [{ name: 'Senior', multiple: '9', rate: '10' }] } });
    assert.equal(res.status, 422);
    assert.match(res.body.message, /no sponsor equity/);
  });
});
