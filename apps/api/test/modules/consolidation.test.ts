import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { loadActor } from '../../src/auth/auth.js';
import { DocumentBody, SubledgerService } from '../../src/subledger/subledger.service.js';
import { startWorld, type World } from '../harness.js';

describe('intercompany and consolidation', () => {
  let w: World;
  let tenantId: string;
  let groupId: string;
  const usd = () => w.entityId;
  const jpy = () => w.jpyEntityId;
  const report = (asOf: string, from = '2026-04-01', who = 'cfo') => w.sessions[who].get(`/consolidation/report?groupId=${groupId}&asOf=${asOf}&from=${from}`);
  const consolidated = (r: any, code: string) => r.rows.find((x: any) => x.code === code)?.consolidated;
  const total = (statement: any, key: string) => statement.rows.find((x: any) => x.key === key).current;
  const addRate = (from: string, to: string, date: string, rate: string) => w.db.run(
    `INSERT INTO exchange_rates (id, tenant_id, from_currency, to_currency, rate_date, rate, source, created_at) VALUES (UUID(), ?, ?, ?, ?, ?, 'Test', UTC_TIMESTAMP(3))`,
    [tenantId, from, to, date, rate],
  );
  const journalCount = async () => Number((await w.db.query('SELECT COUNT(*) AS n FROM journals'))[0].n);
  const transactions = async () => (await w.sessions.maker.get(`/consolidation/transactions?groupId=${groupId}`)).body;
  async function post(entityId: string, journalDate: string, narration: string, debit: string, credit: string, value: string, currency: string) {
    const created = await w.sessions.maker.post('/journals', {
      entityId, journalDate, narration,
      lines: [{ accountId: w.account[debit], currency, debit: value }, { accountId: w.account[credit], currency, credit: value }],
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal((await w.sessions.maker.post(`/journals/${created.body.id}/submit`)).status, 200);
    await w.approveAndPost(created.body.id);
  }

  before(async () => {
    w = await startWorld({ name: 'consolidation', calcPort: 18102 });
    tenantId = (await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]))[0].tenant_id;
    // Rates in the hand calculation: 0.0070 at acquisition; May average 0.0066; May closing 0.0064.
    await addRate('JPY', 'USD', '2026-04-01', '0.0070');
    await addRate('JPY', 'USD', '2026-05-01', '0.0068');
    await addRate('JPY', 'USD', '2026-05-31', '0.0064');
    await post(usd(), '2026-04-01', 'Capital', '1000', '3000', '1000000', 'USD');
    await post(usd(), '2026-04-01', 'Buy 80% of KK', '1680', '1000', '910000', 'USD');
    await post(jpy(), '2026-04-01', 'Capital', '1000', '3000', '150000000', 'JPY');
    await post(jpy(), '2026-05-15', 'Sales', '1000', '4000', '30000000', 'JPY');
    await post(jpy(), '2026-05-20', 'Rent', '6100', '1000', '15000000', 'JPY');
  });
  after(async () => { await w?.close(); });

  it('builds a dated group structure and refuses bad ones', async () => {
    const created = await w.sessions.maker.post('/consolidation/groups', { code: 'G1', name: 'Test Group', presentationCurrency: 'USD' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    groupId = created.body.id;
    const members = `/consolidation/groups/${groupId}/members`;
    const hold = await w.sessions.maker.post(members, { entityId: usd(), ownershipPercent: '100', effectiveFrom: '2026-01-01' });
    assert.equal(hold.status, 201, JSON.stringify(hold.body));
    assert.equal((await w.sessions.maker.post(members, { entityId: jpy(), holderEntityId: usd(), ownershipPercent: '180', effectiveFrom: '2026-04-01' })).status, 422);
    const sub = await w.sessions.maker.post(members, { entityId: jpy(), holderEntityId: usd(), ownershipPercent: '80', investmentCost: '910000', effectiveFrom: '2026-04-01' });
    assert.equal(sub.status, 201, JSON.stringify(sub.body));
    assert.equal((await w.sessions.maker.post(members, { entityId: jpy(), holderEntityId: usd(), ownershipPercent: '90', effectiveFrom: '2026-05-01' })).status, 409);
    assert.equal((await w.sessions.maker.post(members, { entityId: usd(), holderEntityId: jpy(), ownershipPercent: '10', effectiveFrom: '2027-01-01' })).status, 422);
  });

  it('enforces permission, tenant and entity scope', async () => {
    assert.equal((await w.sessions.auditor.post('/consolidation/groups', { code: 'X', name: 'X', presentationCurrency: 'USD' })).status, 403);
    assert.equal((await report('2026-05-31', '2026-04-01', 'stranger')).status, 404);
    assert.equal((await w.sessions.stranger.get(`/consolidation/transactions?groupId=${groupId}`)).status, 404);
    const narrow = await w.addUser('narrow', 'CONTROLLER', { allEntities: false, entityIds: [usd()] });
    assert.equal((await narrow.get(`/consolidation/report?groupId=${groupId}&asOf=2026-05-31&from=2026-04-01`)).status, 404);
    assert.deepEqual((await narrow.get('/consolidation/groups')).body, []);
    assert.equal((await w.sessions.stranger.post('/consolidation/revaluations/preview', { entityId: usd(), periodId: w.period['2026-05'] })).status, 404);
    assert.equal((await w.sessions.maker.get(`/consolidation/report?groupId=${groupId}&asOf=2026-05-15`)).status, 422, 'month ends only');
  });

  it('consolidates to the hand-checked figures, and leaves the ledgers alone', async () => {
    const count = await journalCount();
    const res = await report('2026-05-31');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const r = res.body;
    assert.equal(await journalCount(), count);
    assert.equal(r.balanced, true);
    assert.equal(consolidated(r, '1000'), '1146000.0000'); // 90,000 + 165m x 0.0064
    assert.equal(consolidated(r, '1690'), '64000.0000'); // JPY 10m goodwill x 0.0064
    assert.equal(consolidated(r, '3185'), '-211200.0000'); // 20% of 1,056,000
    assert.equal(consolidated(r, '3180'), '80400.0000'); // 80% of 93,000 + 6,000 on goodwill
    assert.equal(r.attribution.net_income, '99000.0000');
    assert.equal(r.attribution.nci, '19800.0000');
    assert.equal(total(r.balance_sheet, 'total_assets'), '1210000.0000');
    assert.equal(total(r.balance_sheet, 'liabilities_and_equity'), '1210000.0000');
    assert.ok(r.checks.every((c: any) => c.ok), JSON.stringify(r.checks));
    const kk = r.entities.find((e: any) => e.entity_id === jpy());
    assert.equal(kk.translation_difference, '93000.0000');
    assert.equal(kk.translation_proof, '93000.0000');
    const closing = r.changes_in_equity.rows.find((x: any) => x.key === 'closing');
    assert.equal(closing.total, total(r.balance_sheet, 'total_equity'));
    // Drill: the row carries each entity, and the investment disappears only in the elimination layer.
    const investment = r.rows.find((x: any) => x.code === '1680');
    assert.equal(investment.entities[usd()], '910000.0000');
    assert.equal(investment.eliminations, '-910000.0000');
    assert.equal(investment.consolidated, '0.0000');
    const rent = await w.db.query(`SELECT SUM(l.base_debit) AS d FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE j.entity_id = ? AND l.account_id = ?`, [jpy(), w.account['6100']]);
    assert.equal(rent[0].d, '15000000.0000', 'the entity ledger keeps its own figures');
  });

  it('gives a clear error when a rate is missing, and never substitutes one', async () => {
    const res = await report('2026-06-30');
    assert.equal(res.status, 422);
    assert.match(res.body.message, /No closing rate from JPY to USD/);
    assert.ok(res.body.missing.length >= 1);
    const ic = await w.sessions.maker.post('/consolidation/transactions', {
      groupId, typeCode: 'CHARGE', fromEntityId: usd(), toEntityId: jpy(), date: '2026-06-10', currency: 'JPY', amount: '100',
      fromAccountId: w.account['4890'], toAccountId: w.account['6490'], narration: 'No rate',
    });
    assert.equal(ic.status, 422);
    assert.match(ic.body.message, /rate from JPY to USD/);
  });

  let txn: any;
  it('raises paired journals in both entities through approval', async () => {
    const count = await journalCount();
    const res = await w.sessions.maker.post('/consolidation/transactions', {
      groupId, typeCode: 'CHARGE', fromEntityId: usd(), toEntityId: jpy(), date: '2026-05-10', currency: 'JPY', amount: '1000000',
      fromAccountId: w.account['4890'], toAccountId: w.account['6490'], narration: 'Management fee',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    txn = res.body;
    assert.equal(await journalCount(), count + 2);
    assert.equal(txn.from_rate, '0.0068000000');
    assert.equal((await w.sessions.maker.post(`/journals/${txn.from_journal_id}/approve`)).status, 403, 'the preparer cannot approve');
    const pending = (await report('2026-05-31')).body;
    assert.equal(pending.reconciliation.length, 0);
    assert.equal(pending.pending.length, 1);

    await w.approveAndPost(txn.from_journal_id);
    assert.equal((await transactions()).find((t: any) => t.id === txn.id).status, 'PART_POSTED');
    const oneSide = (await report('2026-05-31')).body;
    assert.equal(oneSide.reconciliation[0].receivable, '6800.0000');
    assert.equal(oneSide.reconciliation[0].payable, '0.0000');
    assert.equal(oneSide.reconciliation[0].reconciled, false);
    assert.equal(oneSide.balanced, true, 'a difference stays visible and the statement still balances');
    assert.equal(consolidated(oneSide, '1695'), '6800.0000');

    await w.approveAndPost(txn.to_journal_id);
    assert.equal((await transactions()).find((t: any) => t.id === txn.id).status, 'POSTED');
    await assert.rejects(w.db.run(`UPDATE intercompany_transactions SET amount = 1 WHERE id = ?`, [txn.id]), /cannot change/);
    await assert.rejects(w.db.run(`DELETE FROM intercompany_transactions WHERE id = ?`, [txn.id]), /cannot be deleted/);
  });

  it('shows the intercompany difference in reconciliation until the balance is revalued', async () => {
    const r = (await report('2026-05-31')).body;
    const rec = r.reconciliation[0];
    assert.equal(rec.receivable, '6800.0000');
    assert.equal(rec.payable, '6400.0000'); // JPY 1m x 0.0064
    assert.equal(rec.difference, '400.0000');
    assert.equal(rec.difference_txn, '0.0000');
    assert.equal(r.checks.find((c: any) => c.key === 'intercompany').ok, false);
    assert.equal(consolidated(r, '1695'), '400.0000');
    assert.equal(r.balanced, true);
  });

  it('revalues open monetary balances through approval', async () => {
    const body = { entityId: usd(), periodId: w.period['2026-05'] };
    assert.equal((await w.sessions.auditor.post('/consolidation/revaluations', body)).status, 403);
    const preview = await w.sessions.maker.post('/consolidation/revaluations/preview', body);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.lines.length, 1);
    assert.equal(preview.body.lines[0].adjustment, '-400.0000');
    assert.equal(preview.body.lines[0].foreign_balance, '1000000.0000');

    const first = await w.sessions.maker.post('/consolidation/revaluations', body);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal((await w.sessions.maker.post('/consolidation/revaluations', body)).status, 409, 'one run per period');
    await w.sessions.checker.post(`/journals/${first.body.journal_id}/reject`, { reason: 'Check the rate' });
    assert.equal((await w.db.query('SELECT COUNT(*) AS n FROM fx_revaluation_runs'))[0].n, 0);
    assert.equal((await w.db.query('SELECT COUNT(*) AS n FROM journals WHERE id = ?', [first.body.journal_id]))[0].n, 0);

    const run = await w.sessions.maker.post('/consolidation/revaluations', body);
    assert.equal(run.status, 201, JSON.stringify(run.body));
    assert.equal(run.body.net_gain, '-400.0000');
    await w.approveAndPost(run.body.journal_id);
    assert.equal((await w.sessions.maker.get(`/consolidation/revaluations?entityId=${usd()}`)).body[0].status, 'POSTED');
    const fx = await w.db.query('SELECT l.base_debit FROM journal_lines l WHERE l.journal_id = ? AND l.account_id = ?', [run.body.journal_id, w.account['7100']]);
    assert.equal(fx[0].base_debit, '400.0000');
    const again = await w.sessions.maker.post('/consolidation/revaluations/preview', body);
    assert.equal(again.body.lines[0].adjustment, '0.0000', 'a posted run is carried, so nothing is left to book');
  });

  it('eliminates to the final hand-checked consolidation', async () => {
    const r = (await report('2026-05-31')).body;
    assert.equal(r.reconciliation[0].difference, '0.0000');
    assert.ok(r.checks.every((c: any) => c.ok), JSON.stringify(r.checks));
    assert.equal(consolidated(r, '1180') ?? '0.0000', '0.0000');
    assert.equal(consolidated(r, '2180') ?? '0.0000', '0.0000');
    assert.equal(consolidated(r, '4890'), '0.0000');
    assert.equal(consolidated(r, '6490'), '0.0000');
    assert.equal(consolidated(r, '7100'), '200.0000'); // 400 loss less 200 rate gap on the eliminated charge
    assert.equal(r.attribution.net_income, '98800.0000'); // 6,400 + 92,400
    assert.equal(r.attribution.nci, '18480.0000'); // 20% of 92,400
    assert.equal(r.attribution.owners, '80320.0000');
    assert.equal(consolidated(r, '3185'), '-209920.0000'); // 20% of 1,049,600
    assert.equal(consolidated(r, '3180'), '80240.0000'); // 92,800 - 18,560 + 6,000
    assert.equal(consolidated(r, '1000'), '1146000.0000');
    assert.equal(total(r.balance_sheet, 'total_assets'), '1210000.0000');
    assert.equal(r.balance_sheet.balanced, true);
    const soce = Object.fromEntries(r.changes_in_equity.rows.map((x: any) => [x.key, x]));
    assert.equal(soce.closing.total, '1210000.0000');
    assert.equal(soce.closing.owners, '1000080.0000'); // 1,000,000 + 80,320 - 80,240
    assert.equal(soce.closing.nci, '209920.0000');
  });

  it('holds consolidation adjustments in their own layer, with maker-checker', async () => {
    const count = await journalCount();
    const bad = await w.sessions.maker.post('/consolidation/adjustments', {
      groupId, date: '2026-05-31', narration: 'x', lines: [{ accountId: w.account['6100'], debit: '10' }, { accountId: w.account['1000'], credit: '9' }],
    });
    assert.equal(bad.status, 422);
    const res = await w.sessions.maker.post('/consolidation/adjustments', {
      groupId, date: '2026-05-31', narration: 'Unrealised profit in stock', lines: [
        { accountId: w.account['5000'], entityId: usd(), debit: '1000' }, { accountId: w.account['1200'], entityId: jpy(), credit: '1000' },
      ],
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const id = res.body.id;
    assert.equal((await report('2026-05-31')).body.attribution.net_income, '98800.0000', 'pending has no effect');
    assert.equal((await w.sessions.maker.post(`/consolidation/adjustments/${id}/approve`)).status, 403);
    assert.equal((await w.sessions.auditor.post(`/consolidation/adjustments/${id}/approve`)).status, 403);
    assert.equal((await w.sessions.stranger.post(`/consolidation/adjustments/${id}/approve`)).status, 404);
    assert.equal((await w.sessions.checker.post(`/consolidation/adjustments/${id}/approve`)).status, 200);
    const r = (await report('2026-05-31')).body;
    assert.equal(r.attribution.net_income, '97800.0000');
    assert.equal(r.balance_sheet.balanced, true);
    assert.equal(r.rows.find((x: any) => x.code === '5000').adjustments, '1000.0000');
    assert.equal(r.rows.find((x: any) => x.code === '5000').aggregate, '0.0000');
    assert.equal(await journalCount(), count, 'nothing reached a ledger');
    await assert.rejects(w.db.run('UPDATE consolidation_adjustments SET total = 1 WHERE id = ?', [id]), /cannot change/);
    await assert.rejects(w.db.run('DELETE FROM consolidation_adjustment_lines WHERE adjustment_id = ?', [id]), /cannot be deleted/);
    assert.equal((await w.sessions.checker.post(`/consolidation/adjustments/${id}/void`, { reason: 'Superseded' })).status, 200);
    assert.equal((await report('2026-05-31')).body.attribution.net_income, '98800.0000');
    const audited = await w.db.query(`SELECT COUNT(*) AS n FROM audit_log WHERE subject_type = 'consolidation_adjustment' AND subject_id = ?`, [id]);
    assert.equal(Number(audited[0].n), 3);
  });

  it('takes the unposted partner down with a rejected side, and shows a posted partner as one-sided', async () => {
    await addRate('JPY', 'USD', '2026-06-01', '0.0065');
    await addRate('JPY', 'USD', '2026-06-30', '0.0065');
    const raise = async (narration: string) => {
      const res = await w.sessions.maker.post('/consolidation/transactions', {
        groupId, typeCode: 'CHARGE', fromEntityId: usd(), toEntityId: jpy(), date: '2026-06-10', currency: 'JPY', amount: '500000',
        fromAccountId: w.account['4890'], toAccountId: w.account['6490'], narration,
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body;
    };
    const first = await raise('To reject');
    await w.sessions.checker.post(`/journals/${first.from_journal_id}/approve`);
    await w.sessions.checker.post(`/journals/${first.to_journal_id}/reject`, { reason: 'Disputed' });
    assert.equal((await transactions()).find((t: any) => t.id === first.id).status, 'REJECTED');
    const left = await w.db.query('SELECT id FROM journals WHERE id IN (?, ?)', [first.from_journal_id, first.to_journal_id]);
    assert.equal(left.length, 0, 'neither journal is left to block the period');

    const second = await raise('One side posts');
    await w.approveAndPost(second.from_journal_id);
    await w.sessions.checker.post(`/journals/${second.to_journal_id}/reject`, { reason: 'Disputed' });
    assert.equal((await transactions()).find((t: any) => t.id === second.id).status, 'ONE_SIDED');
    const r = (await report('2026-06-30')).body;
    assert.ok(r.pending.some((p: any) => p.status === 'ONE_SIDED'));
    assert.equal(r.reconciliation.find((x: any) => x.currency === 'JPY').reconciled, false);
    assert.equal(r.balanced, true);
    const undone = await w.sessions.checker.post(`/journals/${second.from_journal_id}/reverse`, { journalDate: '2026-06-11', reason: 'Disputed' });
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
  });

  it('marks a reversed side and removes it from the reconciliation once both are reversed', async () => {
    const res = await w.sessions.maker.post('/consolidation/transactions', {
      groupId, typeCode: 'LOAN', fromEntityId: usd(), toEntityId: jpy(), date: '2026-06-12', currency: 'JPY', amount: '2000000',
      fromAccountId: w.account['1000'], toAccountId: w.account['1000'], narration: 'Loan',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    await w.approveAndPost(res.body.from_journal_id);
    await w.approveAndPost(res.body.to_journal_id);
    let r = (await report('2026-06-30')).body;
    const loan = r.reconciliation.find((x: any) => x.kind === 'LOAN');
    assert.equal(loan.receivable, '13000.0000');
    assert.equal(loan.payable, '13000.0000');
    assert.equal(r.balanced, true);
    for (const journal of [res.body.from_journal_id, res.body.to_journal_id]) {
      const reversed = await w.sessions.checker.post(`/journals/${journal}/reverse`, { journalDate: '2026-06-20', reason: 'Booked in error' });
      assert.equal(reversed.status, 200, JSON.stringify(reversed.body));
    }
    assert.equal((await transactions()).find((t: any) => t.id === res.body.id).status, 'REVERSED');
    r = (await report('2026-06-30')).body;
    assert.equal(r.reconciliation.find((x: any) => x.kind === 'LOAN'), undefined);
    assert.equal(r.balanced, true);
  });

  it('revalues foreign receivables from open documents without touching the control account', async () => {
    await addRate('EUR', 'USD', '2026-06-05', '1.10');
    await addRate('EUR', 'USD', '2026-06-30', '1.20');
    const [maker] = await w.db.query(`SELECT id FROM users WHERE email = 'maker@test.example'`);
    const actor = (await loadActor(w.db, maker.id))!;
    const subledger = w.app.get(SubledgerService);
    const party = await subledger.createParty(actor, 'AR', { code: 'EU-1', name: 'Euro customer', currency: 'EUR', paymentTermsDays: 30 });
    const doc = await subledger.createDocument(actor, DocumentBody.parse({
      entityId: usd(), partyId: party.id, typeCode: 'SALES_INVOICE', documentDate: '2026-06-05', narration: 'Export', currency: 'EUR', exchangeRate: '1.10',
      lines: [{ accountId: w.account['4100'], unitPrice: '1000' }],
    }));
    const sent = await subledger.submitDocument(actor, doc.id);
    await w.approveAndPost(sent.journal_id);

    const preview = await w.sessions.maker.post('/consolidation/revaluations/preview', { entityId: usd(), periodId: w.period['2026-06'] });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const line = preview.body.lines.find((l: any) => l.currency === 'EUR');
    assert.equal(line.account_id, w.account['1100']);
    assert.equal(line.posted_account_id, w.account['1195']);
    assert.equal(line.foreign_balance, '1000.0000');
    assert.equal(line.carrying, '1100.0000');
    assert.equal(line.revalued, '1200.0000');
    assert.equal(line.adjustment, '100.0000');
    const run = await w.sessions.maker.post('/consolidation/revaluations', { entityId: usd(), periodId: w.period['2026-06'] });
    assert.equal(run.status, 201, JSON.stringify(run.body));
    await w.approveAndPost(run.body.journal_id);
    const control = await w.db.query(
      `SELECT SUM(l.base_debit) AS d FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE j.entity_id = ? AND l.account_id = ? AND j.status = 'POSTED'`,
      [usd(), w.account['1100']],
    );
    assert.equal(control[0].d, '1100.0000', 'the control account still equals the aged documents');
  });

  it('reverses a revaluation only from the latest, which voids the run', async () => {
    const runs = (await w.sessions.maker.get(`/consolidation/revaluations?entityId=${usd()}`)).body;
    const [june, may] = runs.filter((r: any) => r.status === 'POSTED');
    const early = await w.sessions.checker.post(`/journals/${may.journal_id}/reverse`, { journalDate: '2026-06-30', reason: 'Wrong' });
    assert.equal(early.status, 409, JSON.stringify(early.body));
    const late = await w.sessions.checker.post(`/journals/${june.journal_id}/reverse`, { journalDate: '2026-06-30', reason: 'Wrong' });
    assert.equal(late.status, 200, JSON.stringify(late.body));
    const after = (await w.sessions.maker.get(`/consolidation/revaluations?entityId=${usd()}`)).body;
    assert.equal(after.find((r: any) => r.id === june.id).status, 'VOID');
  });
});
