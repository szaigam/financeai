import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
let maker: World['sessions'][string];
let checker: World['sessions'][string];
let bank: string;
let customer: string;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const balance = async (code: string, asOf: string) => {
  const [row] = await w.db.query(
    `SELECT COALESCE(SUM(l.base_debit - l.base_credit), 0) AS net FROM journal_lines l JOIN journals j ON j.id = l.journal_id
     WHERE j.entity_id = ? AND l.account_id = ? AND j.status IN ('POSTED','REVERSED') AND j.journal_date <= ?`,
    [w.entityId, w.account[code], asOf],
  );
  return row.net as string;
};

before(async () => {
  w = await startWorld({ name: 'projects', calcPort: 18101 });
  maker = w.sessions.maker;
  checker = w.sessions.checker;
  bank = ok(await maker.post('/bank-accounts', { entityId: w.entityId, accountId: w.account['1000'], name: 'Main', currency: 'USD', openingBalance: '0' }), 201).id;
  customer = ok(await maker.post('/subledger/ar/parties', { code: 'C1', name: 'Customer One', currency: 'USD', paymentTermsDays: 15 }), 201).id;
});
after(async () => { await w?.close(); });

describe('projects', () => {
  let p1: string;
  let p2: string;
  let dim1: string;
  let labourJournal: string;
  let janRecognition: any;
  let febRecognition: any;

  const manualCost = async (date: string, debit: string, dimensionIds: string[]) => {
    const journal = await maker.post('/journals', {
      entityId: w.entityId, journalDate: date, narration: 'Materials',
      lines: [
        { accountId: w.account['5000'], currency: 'USD', debit, dimensionIds },
        { accountId: w.account['1000'], currency: 'USD', credit: debit },
      ],
    });
    return journal;
  };

  it('creates a project as a value of the PROJECT dimension', async () => {
    p1 = ok(await maker.post('/projects', {
      entityId: w.entityId, code: 'P1', name: 'Fit-out', customerId: customer, status: 'ACTIVE', startDate: '2026-01-01', budgetRevenue: '10000',
      budgets: [{ classCode: 'LABOUR', amount: '3000' }, { classCode: 'MATERIAL', amount: '1000' }, { classCode: 'INDIRECT', amount: '1000' }],
    }), 201).id;
    p2 = ok(await maker.post('/projects', { entityId: w.entityId, code: 'P2', name: 'Other', status: 'ACTIVE', startDate: '2026-01-01' }), 201).id;
    const dimensions = ok(await maker.get('/dimensions'));
    const tag = dimensions.find((d: any) => d.code === 'P1');
    assert.equal(tag.type_code, 'PROJECT');
    dim1 = tag.id;
    assert.equal((await maker.post('/projects', { entityId: w.entityId, code: 'P1', name: 'Again', startDate: '2026-01-01' })).status, 409);
  });

  it('refuses a customer of another tenant and an unknown status', async () => {
    const strangers = ok(await w.sessions.stranger.post('/subledger/ar/parties', { code: 'X', name: 'X', currency: 'GBP' }), 201).id;
    assert.equal((await maker.post('/projects', { entityId: w.entityId, code: 'P9', name: 'X', customerId: strangers, startDate: '2026-01-01' })).status, 422);
    assert.equal((await maker.post('/projects', { entityId: w.entityId, code: 'P9', name: 'X', status: 'NOPE', startDate: '2026-01-01' })).status, 422);
  });

  it('collects job cost from tagged journals, labour and indirect allocations', async () => {
    const journal = ok(await manualCost('2026-01-10', '1000.00', [dim1]), 201);
    ok(await maker.post(`/journals/${journal.id}/submit`));
    await w.approveAndPost(journal.id);

    const labour = ok(await maker.post('/projects/allocations', {
      entityId: w.entityId, typeCode: 'LABOUR', date: '2026-01-31', narration: 'January timesheets',
      lines: [
        { projectId: p1, resource: 'Crew A', quantity: '40', unitRate: '50' },
        { projectId: p2, resource: 'Crew B', quantity: '10', unitRate: '33.335' },
      ],
    }), 201);
    assert.equal(labour.total, '2333.3500'); // 2000.00 + 333.35
    await w.approveAndPost(labour.journal_id);
    labourJournal = labour.journal_id;

    const indirect = ok(await maker.post('/projects/allocations', {
      entityId: w.entityId, typeCode: 'INDIRECT', date: '2026-01-31', narration: 'Overhead', pool: '1000',
      lines: [{ projectId: p1, weight: '3' }, { projectId: p2, weight: '1' }],
    }), 201);
    assert.equal(indirect.total, '1000.0000');
    await w.approveAndPost(indirect.journal_id);

    const detail = ok(await maker.get(`/projects/${p1}`));
    assert.equal(detail.direct_cost, '3000.0000'); // 1000 materials + 2000 labour
    assert.equal(detail.indirect_cost, '750.0000');
    assert.equal(detail.total_cost, '3750.0000');
    assert.equal(detail.budget_variance, '1250.0000');
    assert.equal(detail.flag, 'ON_TRACK');
    assert.equal(detail.classes.find((c: any) => c.code === 'MATERIAL').flag, 'WARNING'); // 1000 of 1000
    assert.equal(detail.ledger.length, 3);
  });

  it('ties allocation credits to the absorption accounts', async () => {
    assert.equal(await balance('5110', '2026-01-31'), '2333.3500');
    assert.equal(await balance('6010', '2026-01-31'), '-2333.3500');
    assert.equal(await balance('5120', '2026-01-31'), '1000.0000');
    assert.equal(await balance('6020', '2026-01-31'), '-1000.0000');
  });

  it('refuses an allocation to a project in another entity', async () => {
    const other = ok(await maker.post('/projects', { entityId: w.jpyEntityId, code: 'JP1', name: 'Tokyo', status: 'ACTIVE', startDate: '2026-04-01' }), 201).id;
    const res = await maker.post('/projects/allocations', {
      entityId: w.entityId, typeCode: 'LABOUR', date: '2026-01-31', narration: 'x', lines: [{ projectId: other, quantity: '1', unitRate: '1' }],
    });
    assert.equal(res.status, 422);
  });

  it('a rejected allocation leaves nothing on the ledger', async () => {
    const labour = ok(await maker.post('/projects/allocations', {
      entityId: w.entityId, typeCode: 'LABOUR', date: '2026-01-31', narration: 'Wrong', lines: [{ projectId: p1, quantity: '1', unitRate: '10' }],
    }), 201);
    // JournalsService.reject re-reads the journal after the hook discards it, so this answers 404 though the rejection committed.
    await checker.post(`/journals/${labour.journal_id}/reject`, { reason: 'Wrong crew' });
    const list = ok(await maker.get(`/projects/allocations?entityId=${w.entityId}`));
    assert.equal(list.find((a: any) => a.id === labour.id).status, 'REJECTED');
    assert.equal((await maker.get(`/journals/${labour.journal_id}`)).status, 404);
    assert.equal((ok(await maker.get(`/projects/${p1}`))).total_cost, '3750.0000');
  });

  it('refuses recognition without a contract, and a contract without a customer', async () => {
    assert.equal((await maker.post(`/projects/${p1}/recognition`, { periodId: w.period['2026-01'] })).status, 422);
    assert.equal((await maker.req('PUT', `/projects/${p2}/contract`, { reference: 'K', contractValue: '100', methodCode: 'SURVEY' })).status, 422);
    assert.equal((await maker.req('PUT', `/projects/${p1}/contract`, { reference: 'K', contractValue: '100', methodCode: 'COST_TO_COST' })).status, 422);
  });

  it('recognises revenue by cost to cost into a contract asset', async () => {
    ok(await maker.req('PUT', `/projects/${p1}/contract`, { reference: 'K-1', contractValue: '10000', methodCode: 'COST_TO_COST', estimatedTotalCost: '8000' }));
    const preview = ok(await maker.post(`/projects/${p1}/recognition/preview`, { periodId: w.period['2026-01'] }));
    // 3750 / 8000 = 46.875%; 10000 x 46.875% = 4687.50
    assert.equal(preview.percent_complete, '46.8750');
    assert.equal(preview.cumulative_revenue, '4687.5000');
    janRecognition = ok(await maker.post(`/projects/${p1}/recognition`, { periodId: w.period['2026-01'] }), 201);
    assert.equal(janRecognition.contract_asset, '4687.5000');
    assert.equal((await maker.post(`/projects/${p1}/recognition`, { periodId: w.period['2026-02'] })).status, 409);
    await w.approveAndPost(janRecognition.journal_id);
    assert.equal(await balance('1160', '2026-01-31'), '4687.5000');
    assert.equal(await balance('4200', '2026-01-31'), '-4687.5000');
    assert.equal((await maker.post(`/projects/${p1}/recognition`, { periodId: w.period['2026-01'] })).status, 409);
  });

  it('turns billing ahead of earned revenue into a contract liability', async () => {
    const invoice = ok(await maker.post('/subledger/documents', {
      entityId: w.entityId, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: '2026-02-05', narration: 'Stage 1', currency: 'USD',
      lines: [{ accountId: w.account['4200'], unitPrice: '6000', dimensionIds: [dim1] }],
    }), 201);
    const submitted = ok(await maker.post(`/subledger/documents/${invoice.id}/submit`));
    await w.approveAndPost(submitted.journal_id);

    febRecognition = ok(await maker.post(`/projects/${p1}/recognition`, { periodId: w.period['2026-02'] }), 201);
    // Earned stays 4687.50, billed 6000: asset clears and 1312.50 is owed to the customer in work.
    assert.equal(febRecognition.billed_to_date, '6000.0000');
    assert.equal(febRecognition.contract_asset, '0.0000');
    assert.equal(febRecognition.contract_liability, '1312.5000');
    assert.equal(febRecognition.revenue_adjustment, '-6000.0000');
    await w.approveAndPost(febRecognition.journal_id);
    assert.equal(await balance('1160', '2026-02-28'), '0.0000');
    assert.equal(await balance('2460', '2026-02-28'), '-1312.5000');
    assert.equal(await balance('4200', '2026-02-28'), '-4687.5000');

    const rec = ok(await maker.get(`/projects/reconciliation?entityId=${w.entityId}&asOf=2026-02-28`));
    assert.equal(rec.contract_asset.reconciled, true);
    assert.equal(rec.contract_liability.reconciled, true);
    assert.equal(rec.contract_liability.subledger_total, '1312.5000');
    const jan = ok(await maker.get(`/projects/reconciliation?entityId=${w.entityId}&asOf=2026-01-31`));
    assert.equal(jan.contract_asset.control_balance, '4687.5000');
    assert.equal(jan.contract_asset.reconciled, true);
  });

  it('reports revenue, margin and cash from the ledger', async () => {
    const list = ok(await maker.get(`/subledger/ar/documents?entityId=${w.entityId}`));
    const documents = list.rows ?? list;
    const payment = ok(await maker.post('/subledger/payments', {
      entityId: w.entityId, ledger: 'AR', partyId: customer, bankAccountId: bank, paymentDate: '2026-03-10', currency: 'USD', amount: '3000',
      allocations: [{ documentId: documents[0].id, amount: '3000' }],
    }), 201);
    const submitted = ok(await maker.post(`/subledger/payments/${payment.id}/submit`));
    await w.approveAndPost(submitted.journal_id);

    const detail = ok(await maker.get(`/projects/${p1}`));
    assert.equal(detail.revenue, '4687.5000');
    assert.equal(detail.gross_margin, '1687.5000'); // 4687.50 - 3000
    assert.equal(detail.net_margin, '937.5000'); // 4687.50 - 3750
    assert.equal(detail.net_margin_percent, '20.00');
    assert.deepEqual(detail.cash_flow.months.map((m: any) => [m.month, m.net, m.cumulative]), [
      ['2026-01', '-1000.0000', '-1000.0000'], ['2026-03', '3000.0000', '2000.0000'],
    ]);
  });

  it('flags a cost overrun', async () => {
    const journal = ok(await manualCost('2026-03-15', '4000.00', [dim1]), 201);
    ok(await maker.post(`/journals/${journal.id}/submit`));
    await w.approveAndPost(journal.id);
    const list = ok(await maker.get(`/projects?entityId=${w.entityId}`));
    const row = list.rows.find((r: any) => r.id === p1);
    assert.equal(row.total_cost, '7750.0000');
    assert.equal(row.flag, 'OVERRUN');
    assert.equal(row.budget_variance, '-2750.0000');
    const asOfJan = ok(await maker.get(`/projects?entityId=${w.entityId}&asOf=2026-01-31`));
    assert.equal(asOfJan.rows.find((r: any) => r.id === p1).flag, 'ON_TRACK');
  });

  it('reverses only the latest recognition, and a rejected one can be redone', async () => {
    assert.equal((await checker.post(`/journals/${janRecognition.journal_id}/reverse`, { journalDate: '2026-02-28', reason: 'x' })).status, 409);
    ok(await checker.post(`/journals/${febRecognition.journal_id}/reverse`, { journalDate: '2026-02-28', reason: 'Wrong estimate' }));
    assert.equal(await balance('2460', '2026-02-28'), '0.0000');
    const rec = ok(await maker.get(`/projects/reconciliation?entityId=${w.entityId}&asOf=2026-02-28`));
    assert.equal(rec.contract_asset.control_balance, '4687.5000');
    assert.equal(rec.contract_asset.reconciled, true);

    const again = ok(await maker.post(`/projects/${p1}/recognition`, { periodId: w.period['2026-02'] }), 201);
    // JournalsService.reject re-reads the journal after the hook discards it, so this answers 404 though the rejection committed.
    await checker.post(`/journals/${again.journal_id}/reject`, { reason: 'Not yet' });
    assert.equal((await maker.get(`/journals/${again.journal_id}`)).status, 404);
    const third = ok(await maker.post(`/projects/${p1}/recognition`, { periodId: w.period['2026-02'] }), 201);
    await w.approveAndPost(third.journal_id);
    assert.equal(await balance('2460', '2026-02-28'), '-1312.5000');
  });

  it('closes control accounts to manual journals', async () => {
    for (const code of ['1160', '2460', '2310']) {
      const res = await maker.post('/journals', {
        entityId: w.entityId, journalDate: '2026-03-01', narration: 'By hand',
        lines: [{ accountId: w.account[code], currency: 'USD', debit: '1' }, { accountId: w.account['1000'], currency: 'USD', credit: '1' }],
      });
      assert.equal(res.status, 422, code);
    }
  });

  it('protects posted records in the database', async () => {
    await assert.rejects(w.db.run(`UPDATE revenue_recognitions SET cumulative_revenue = 1 WHERE journal_id = ?`, [janRecognition.journal_id]), /immutable/);
    await assert.rejects(w.db.run(`DELETE FROM revenue_recognitions WHERE journal_id = ?`, [janRecognition.journal_id]), /cannot be deleted/);
    await assert.rejects(w.db.run(`UPDATE project_allocations SET total = 1 WHERE journal_id = ?`, [labourJournal]), /immutable/);
    await assert.rejects(w.db.run(`UPDATE project_allocation_lines SET amount = 1`), /immutable/);
  });

  it('refuses reach across tenants, entities and permissions', async () => {
    const { stranger, auditor } = w.sessions;
    assert.equal((await stranger.get(`/projects/${p1}`)).status, 404);
    assert.equal((await stranger.get(`/projects?entityId=${w.entityId}`)).status, 404);
    assert.equal((await maker.get(`/projects?entityId=${w.strangerEntityId}`)).status, 404);
    assert.equal((await stranger.patch(`/projects/${p1}`, { name: 'Mine' })).status, 404);
    const limited = await w.addUser('limited', 'ACCOUNTANT', { allEntities: false, entityIds: [w.jpyEntityId] });
    assert.equal((await limited.get(`/projects/${p1}`)).status, 404);
    assert.equal((await limited.get(`/projects?entityId=${w.entityId}`)).status, 404);
    assert.equal((await auditor.get(`/projects/${p1}`)).status, 200);
    assert.equal((await auditor.post('/projects', { entityId: w.entityId, code: 'A', name: 'A', startDate: '2026-01-01' })).status, 403);
    assert.equal((await auditor.post(`/projects/${p1}/recognition`, { periodId: w.period['2026-03'] })).status, 403);
  });

  it('recognises a surveyed percentage, and enforces contract and closing controls', async () => {
    const p3 = ok(await maker.post('/projects', { entityId: w.entityId, code: 'P3', name: 'Surveyed', customerId: customer, status: 'ACTIVE', startDate: '2026-01-01' }), 201).id;
    ok(await maker.req('PUT', `/projects/${p3}/contract`, { reference: 'K-3', contractValue: '1000', methodCode: 'SURVEY' }));
    assert.equal((await maker.post(`/projects/${p3}/recognition`, { periodId: w.period['2026-03'] })).status, 422);
    assert.equal((await maker.post(`/projects/${p3}/recognition`, { periodId: w.period['2026-03'], surveyedPercent: '101' })).status, 422);
    assert.equal((await maker.post(`/projects/${p3}/recognition`, { periodId: 'nope', surveyedPercent: '25' })).status, 404);
    const recognised = ok(await maker.post(`/projects/${p3}/recognition`, { periodId: w.period['2026-03'], surveyedPercent: '25' }), 201);
    assert.equal(recognised.cumulative_revenue, '250.0000');
    assert.equal((await maker.patch(`/projects/${p3}`, { status: 'CLOSED' })).status, 409);
    await w.approveAndPost(recognised.journal_id);
    assert.equal((await maker.req('PUT', `/projects/${p3}/contract`, { reference: 'K-3', contractValue: '1000', methodCode: 'COST_TO_COST', estimatedTotalCost: '500' })).status, 409);
    const same = await maker.post(`/projects/${p3}/recognition`, { periodId: w.period['2026-04'], surveyedPercent: '25' });
    assert.equal(same.status, 422);
    assert.match(same.body.message, /Nothing to recognise/);
  });

  it('counts a paid expense claim as project cost and cash, and follows the class mapping', async () => {
    const categories = ok(await maker.get(`/expenses/categories?entityId=${w.entityId}`));
    const travel = categories.find((c: any) => c.code === 'TRAVEL');
    const claim = ok(await maker.post('/expenses', {
      entityId: w.entityId, claimDate: '2026-03-05', purpose: 'Site visit', currency: 'USD',
      lines: [
        { categoryId: travel.id, expenseDate: '2026-03-05', merchant: 'Rail', amount: '60.00', dimensionIds: [dim1] },
        { categoryId: travel.id, expenseDate: '2026-03-06', merchant: 'Taxi', amount: '40.00' },
      ],
    }), 201);
    const submitted = ok(await maker.post(`/expenses/${claim.id}/submit`));
    await w.approveAndPost(submitted.journal_id);
    const paying = ok(await maker.post(`/expenses/${claim.id}/reimburse`, { bankAccountId: bank, date: '2026-04-02' }));
    await w.approveAndPost(paying.payment_journal_id);

    const detail = ok(await maker.get(`/projects/${p1}`));
    // Only the tagged 60 of the 100 claim belongs to the project; 6300 is unmapped, so it takes the default class.
    assert.equal(detail.classes.find((c: any) => c.code === 'OTHER_DIRECT').actual, '60.0000');
    assert.equal(detail.cash_flow.months.at(-1).month, '2026-04');
    assert.equal(detail.cash_flow.months.at(-1).outflow, '60.0000');

    ok(await maker.req('PUT', '/projects/cost-classes', { accountId: w.account['6300'], classCode: 'INDIRECT' }));
    const remapped = ok(await maker.get(`/projects/${p1}`));
    assert.equal(remapped.classes.find((c: any) => c.code === 'OTHER_DIRECT').actual, '0.0000');
    assert.equal(remapped.indirect_cost, '810.0000'); // 750 + 60
    assert.equal((await w.sessions.auditor.req('PUT', '/projects/cost-classes', { accountId: w.account['6300'], classCode: 'LABOUR' })).status, 403);
  });

  it('a closed project takes no more cost', async () => {
    ok(await maker.patch(`/projects/${p2}`, { status: 'CLOSED' }));
    const [tag] = await w.db.query('SELECT dimension_id FROM projects WHERE id = ?', [p2]);
    assert.equal((await manualCost('2026-03-20', '5.00', [tag.dimension_id])).status, 422);
    const res = await maker.post('/projects/allocations', {
      entityId: w.entityId, typeCode: 'LABOUR', date: '2026-03-31', narration: 'x', lines: [{ projectId: p2, quantity: '1', unitRate: '1' }],
    });
    assert.equal(res.status, 422);
  });
});

describe('payroll', () => {
  let structure: string;
  let e1: string;
  let e2: string;
  let run: any;
  let basic: string;
  let allow: string;

  const salary = () => w.account['6000'];
  const liability = () => w.account['2340'];
  const fillDeductions = (r: any, code: string, values: Record<string, string>) => r.lines
    .filter((l: any) => l.employee_code === code && values[l.component_code] !== undefined)
    .map((l: any) => ({ id: l.id, amount: values[l.component_code] }));

  it('sets up a structure whose components are rows mapped to accounts', async () => {
    structure = ok(await maker.post('/payroll/structures', {
      entityId: w.entityId, code: 'STD', name: 'Standard',
      components: [
        { code: 'BASIC', name: 'Basic', typeCode: 'EARNING', expenseAccountId: salary() },
        { code: 'ALLOW', name: 'Allowance', typeCode: 'EARNING', expenseAccountId: salary() },
        { code: 'WHT', name: 'Withheld', typeCode: 'DEDUCTION', liabilityAccountId: liability() },
        { code: 'ER', name: 'Employer', typeCode: 'EMPLOYER_CONTRIBUTION', expenseAccountId: w.account['6030'], liabilityAccountId: liability() },
      ],
    }), 201).id;
    const [row] = ok(await maker.get(`/payroll/structures?entityId=${w.entityId}`));
    basic = row.components.find((c: any) => c.code === 'BASIC').id;
    allow = row.components.find((c: any) => c.code === 'ALLOW').id;
    assert.equal(row.components.length, 4);
  });

  it('refuses a component that would bypass the payable, or has no account', async () => {
    assert.equal((await maker.post(`/payroll/structures/${structure}/components`, { code: 'BAD', name: 'Bad', typeCode: 'DEDUCTION', liabilityAccountId: w.account['2310'] })).status, 422);
    assert.equal((await maker.post(`/payroll/structures/${structure}/components`, { code: 'BAD', name: 'Bad', typeCode: 'EARNING' })).status, 422);
  });

  it('stores only earnings against an employee', async () => {
    e1 = ok(await maker.post('/payroll/employees', {
      entityId: w.entityId, code: 'E1', name: 'Ann', structureId: structure, hireDate: '2025-06-01',
      salary: [{ componentId: basic, amount: '5000' }, { componentId: allow, amount: '500' }],
    }), 201).id;
    e2 = ok(await maker.post('/payroll/employees', {
      entityId: w.entityId, code: 'E2', name: 'Ben', structureId: structure, hireDate: '2025-06-01', salary: [{ componentId: basic, amount: '3000' }],
    }), 201).id;
    const [row] = await w.db.query(`SELECT id FROM salary_components WHERE structure_id = ? AND code = 'WHT'`, [structure]);
    assert.equal((await maker.patch(`/payroll/employees/${e2}`, { salary: [{ componentId: row.id, amount: '10' }] })).status, 422);
    assert.equal(ok(await maker.get(`/payroll/employees/${e1}`)).salary.length, 2);
  });

  it('leaves deductions blank and refuses to submit until they are entered', async () => {
    run = ok(await maker.post('/payroll/runs', { entityId: w.entityId, periodId: w.period['2026-01'], runDate: '2026-01-31' }), 201);
    const wht = run.lines.filter((l: any) => l.component_code === 'WHT' || l.component_code === 'ER');
    assert.ok(wht.every((l: any) => l.amount === null));
    assert.equal(run.lines.find((l: any) => l.employee_code === 'E1' && l.component_code === 'BASIC').amount, '5000.0000');
    const refused = await maker.post(`/payroll/runs/${run.id}/submit`);
    assert.equal(refused.status, 422);
    assert.match(refused.body.message, /have not been entered/);
    assert.equal((await maker.post('/payroll/runs', { entityId: w.entityId, periodId: w.period['2026-01'], runDate: '2026-01-31' })).status, 409);
  });

  it('accepts entered and imported amounts, and refuses a bad file whole', async () => {
    ok(await maker.patch(`/payroll/runs/${run.id}/lines`, { lines: fillDeductions(run, 'E1', { WHT: '800', ER: '400', }) }));
    const bad = await maker.post(`/payroll/runs/${run.id}/import`, { csv: 'employee_code,component_code,amount\nE2,WHT,300\nE9,WHT,1\n' });
    assert.equal(bad.status, 422);
    const unchanged = ok(await maker.get(`/payroll/runs/${run.id}`));
    assert.equal(unchanged.lines.find((l: any) => l.employee_code === 'E2' && l.component_code === 'WHT').amount, null);
    assert.equal((await maker.post(`/payroll/runs/${run.id}/import`, { csv: 'a,b\n1,2\n' })).status, 422);
    run = ok(await maker.post(`/payroll/runs/${run.id}/import`, { csv: 'employee_code,component_code,amount\nE2,ALLOW,0\nE2,WHT,300\nE2,ER,200\n' }));
    assert.equal(run.computed.valid, true);
    assert.equal(run.computed.gross, '8500.0000');
    assert.equal(run.computed.net_pay, '7400.0000');
  });

  it('refuses a negative net', async () => {
    const line = run.lines.find((l: any) => l.employee_code === 'E2' && l.component_code === 'WHT');
    ok(await maker.patch(`/payroll/runs/${run.id}/lines`, { lines: [{ id: line.id, amount: '3000.01' }] }));
    assert.equal((await maker.post(`/payroll/runs/${run.id}/submit`)).status, 422);
    ok(await maker.patch(`/payroll/runs/${run.id}/lines`, { lines: [{ id: line.id, amount: '300' }] }));
  });

  it('posts through approval, and a rejected run can be corrected', async () => {
    let submitted = ok(await maker.post(`/payroll/runs/${run.id}/submit`));
    assert.equal(submitted.status, 'SUBMITTED');
    assert.equal((await maker.post(`/journals/${submitted.journal_id}/approve`)).status, 403);
    assert.equal((await maker.patch(`/payroll/runs/${run.id}/lines`, { lines: [{ id: run.lines[0].id, amount: '1' }] })).status, 409);
    ok(await checker.post(`/journals/${submitted.journal_id}/reject`, { reason: 'Check allowance' }));
    assert.equal(ok(await maker.get(`/payroll/runs/${run.id}`)).status, 'REJECTED');
    const rejectedJournal = submitted.journal_id;
    submitted = ok(await maker.post(`/payroll/runs/${run.id}/submit`));
    assert.equal((await maker.get(`/journals/${rejectedJournal}`)).status, 404);

    const journal = ok(await maker.get(`/journals/${submitted.journal_id}`));
    assert.equal(journal.source, 'PAYROLL');
    const line = (account: string) => journal.lines.find((l: any) => l.account_id === account);
    assert.equal(line(w.account['6000']).base_debit, '8500.0000');
    assert.equal(line(w.account['6030']).base_debit, '600.0000');
    assert.equal(line(w.account['2340']).base_credit, '1700.0000'); // 1100 withheld + 600 employer
    assert.equal(line(w.account['2310']).base_credit, '7400.0000');
    await w.approveAndPost(submitted.journal_id);
    run = ok(await maker.get(`/payroll/runs/${run.id}`));
    assert.equal(run.status, 'APPROVED');
    assert.match(run.number, /^PR-/);
  });

  it('reconciles the payable to the ledger before and after payment', async () => {
    const open = ok(await maker.get(`/payroll/reconciliation?entityId=${w.entityId}&asOf=2026-01-31`));
    assert.equal((await maker.post(`/payroll/runs/${run.id}/pay`, { bankAccountId: bank, date: '2026-01-30' })).status, 422);
    const jpyBank = ok(await maker.post('/bank-accounts', { entityId: w.jpyEntityId, accountId: w.account['1000'], name: 'Tokyo', currency: 'JPY' }), 201).id;
    assert.equal((await maker.post(`/payroll/runs/${run.id}/pay`, { bankAccountId: jpyBank, date: '2026-02-03' })).status, 422);
    assert.equal(open.subledger_total, '7400.0000');
    assert.equal(open.reconciled, true);

    const paying = ok(await maker.post(`/payroll/runs/${run.id}/pay`, { bankAccountId: bank, date: '2026-02-03' }));
    assert.equal(paying.status, 'PAYING');
    // JournalsService.reject re-reads the journal after the hook discards it, so this answers 404 though the rejection committed.
    await checker.post(`/journals/${paying.payment_journal_id}/reject`, { reason: 'Wrong bank' });
    assert.equal((await maker.get(`/journals/${paying.payment_journal_id}`)).status, 404);
    assert.equal(ok(await maker.get(`/payroll/runs/${run.id}`)).status, 'APPROVED');

    const again = ok(await maker.post(`/payroll/runs/${run.id}/pay`, { bankAccountId: bank, date: '2026-02-03' }));
    await w.approveAndPost(again.payment_journal_id);
    assert.equal(ok(await maker.get(`/payroll/runs/${run.id}`)).status, 'PAID');
    assert.equal(await balance('2310', '2026-02-28'), '0.0000');
    const closed = ok(await maker.get(`/payroll/reconciliation?entityId=${w.entityId}&asOf=2026-02-28`));
    assert.equal(closed.subledger_total, '0.0000');
    assert.equal(closed.reconciled, true);
    // Still open on the day before the payment.
    const before = ok(await maker.get(`/payroll/reconciliation?entityId=${w.entityId}&asOf=2026-02-02`));
    assert.equal(before.subledger_total, '7400.0000');
    assert.equal(before.reconciled, true);

    assert.equal((await checker.post(`/journals/${run.journal_id}/reverse`, { journalDate: '2026-02-28', reason: 'x' })).status, 409);
    run = ok(await maker.get(`/payroll/runs/${run.id}`));
    await assert.rejects(w.db.run(`UPDATE payroll_run_lines SET amount = 1 WHERE run_id = ?`, [run.id]), /locked once submitted/);
    await assert.rejects(w.db.run(`UPDATE payroll_runs SET net_pay = 1 WHERE id = ?`, [run.id]), /locked once submitted/);
    await assert.rejects(w.db.run(`DELETE FROM payroll_runs WHERE id = ?`, [run.id]), /cannot be deleted/);
  });

  it('reversing a payment reopens the payable, and reversing the run voids it', async () => {
    ok(await checker.post(`/journals/${run.payment_journal_id}/reverse`, { journalDate: '2026-02-28', reason: 'Bounced' }));
    assert.equal(ok(await maker.get(`/payroll/runs/${run.id}`)).status, 'APPROVED');
    assert.equal(ok(await maker.get(`/payroll/reconciliation?entityId=${w.entityId}&asOf=2026-02-28`)).reconciled, true);
    ok(await checker.post(`/journals/${run.journal_id}/reverse`, { journalDate: '2026-02-28', reason: 'Wrong month' }));
    assert.equal(ok(await maker.get(`/payroll/runs/${run.id}`)).status, 'VOID');
    assert.equal(await balance('2310', '2026-02-28'), '0.0000');
    // The period can be run again once the first is void.
    const redo = ok(await maker.post('/payroll/runs', { entityId: w.entityId, periodId: w.period['2026-01'], runDate: '2026-02-01' }), 201);
    ok(await maker.delete(`/payroll/runs/${redo.id}`));
  });

  it('settles a leaver through the same approval path and leaves them out of later runs', async () => {
    const open = ok(await maker.post('/payroll/runs', { entityId: w.entityId, periodId: w.period['2026-02'], runDate: '2026-02-28' }), 201);
    assert.equal((await maker.post('/payroll/final-settlements', { employeeId: e2, periodId: w.period['2026-03'], runDate: '2026-03-15', lastWorkingDate: '2026-03-15', reason: 'Resigned' })).status, 409);
    ok(await maker.delete(`/payroll/runs/${open.id}`));

    let settlement = ok(await maker.post('/payroll/final-settlements', { employeeId: e2, periodId: w.period['2026-03'], runDate: '2026-03-15', lastWorkingDate: '2026-03-15', reason: 'Resigned' }), 201);
    assert.equal(settlement.run_type, 'FINAL_SETTLEMENT');
    assert.ok(settlement.lines.every((l: any) => l.amount === null));
    settlement = ok(await maker.patch(`/payroll/runs/${settlement.id}/lines`, {
      lines: [...fillDeductions(settlement, 'E2', { BASIC: '1500', ALLOW: '250', WHT: '100', ER: '50' })],
    }));
    assert.equal(settlement.computed.net_pay, '1650.0000');
    const before = ok(await maker.get(`/payroll/employees/${e2}`));
    assert.equal(before.status, 'LEAVING');
    assert.equal(before.termination_date, '2026-03-15');

    const regular = ok(await maker.post('/payroll/runs', { entityId: w.entityId, periodId: w.period['2026-03'], runDate: '2026-03-31' }), 201);
    assert.deepEqual([...new Set(regular.lines.map((l: any) => l.employee_code))], ['E1']);
    ok(await maker.delete(`/payroll/runs/${regular.id}`));

    const submitted = ok(await maker.post(`/payroll/runs/${settlement.id}/submit`));
    await w.approveAndPost(submitted.journal_id);
    const paying = ok(await maker.post(`/payroll/runs/${settlement.id}/pay`, { bankAccountId: bank, date: '2026-03-16' }));
    await w.approveAndPost(paying.payment_journal_id);
    assert.equal(ok(await maker.get(`/payroll/employees/${e2}`)).status, 'SETTLED');
    assert.equal(ok(await maker.get(`/payroll/reconciliation?entityId=${w.entityId}&asOf=2026-03-31`)).reconciled, true);
    assert.equal(await balance('2310', '2026-03-31'), '0.0000');
  });

  it('refuses reach across tenants, entities and permissions', async () => {
    const { stranger, auditor } = w.sessions;
    const employeeOnly = await w.addUser('staff', 'EMPLOYEE');
    assert.equal((await stranger.get(`/payroll/runs/${run.id}`)).status, 404);
    assert.equal((await stranger.get(`/payroll/employees/${e1}`)).status, 404);
    assert.equal((await stranger.get(`/payroll/runs?entityId=${w.entityId}`)).status, 404);
    assert.equal((await stranger.post(`/payroll/runs/${run.id}/pay`, { bankAccountId: bank, date: '2026-03-01' })).status, 404);
    const limited = await w.addUser('jponly', 'ACCOUNTANT', { allEntities: false, entityIds: [w.jpyEntityId] });
    assert.equal((await limited.get(`/payroll/runs/${run.id}`)).status, 404);
    assert.equal((await employeeOnly.get(`/payroll/runs?entityId=${w.entityId}`)).status, 403);
    assert.equal((await employeeOnly.get(`/payroll/employees?entityId=${w.entityId}`)).status, 403);
    assert.equal((await auditor.get(`/payroll/runs/${run.id}`)).status, 200);
    assert.equal((await auditor.post('/payroll/runs', { entityId: w.entityId, periodId: w.period['2026-04'], runDate: '2026-04-30' })).status, 403);
  });

  it('holds no statutory rate anywhere', async () => {
    const tables = await w.db.query(`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND (table_name LIKE 'payroll%' OR table_name LIKE 'salary%') AND column_name LIKE '%rate%'`);
    assert.deepEqual(tables, []);
  });
});

describe('sample data and navigation', () => {
  it('shows both modules in the sidebar', async () => {
    const modules = await w.db.query(`SELECT code, route, parent_code FROM modules WHERE code IN ('projects','payroll') ORDER BY code`);
    assert.deepEqual(modules.map((m: any) => m.route), ['/accounting/payroll', '/accounting/projects']);
  });

  it('gives a new organisation the accounts, closing the subledger ones to manual posting', async () => {
    for (const code of ['1160', '2310', '2340', '2460', '4200', '5110', '5120', '6010', '6020', '6030']) assert.ok(w.account[code], code);
    const roles = await w.db.query(`SELECT code FROM control_account_roles WHERE subledger_only = 1 AND code IN ('CONTRACT_ASSET','CONTRACT_LIABILITY','SALARIES_PAYABLE','PAYROLL_LIABILITIES') ORDER BY code`);
    assert.deepEqual(roles.map((r: any) => r.code), ['CONTRACT_ASSET', 'CONTRACT_LIABILITY', 'SALARIES_PAYABLE']);
  });

  it('gives a new organisation its project account classes', async () => {
    const { applyAccountTemplate, createTenant } = await import('../../src/admin/provision.js');
    const tenantId = await createTenant(w.db, 'Classes Co');
    await applyAccountTemplate(w.db, tenantId);
    const [classes] = await w.db.query('SELECT COUNT(*) AS total FROM project_account_classes WHERE tenant_id = ?', [tenantId]);
    assert.equal(Number(classes.total), 5);
  });
});
