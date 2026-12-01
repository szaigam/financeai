import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PASSWORD, type Session, startWorld, type World } from '../harness.js';

let w: World;
let admin: Session;
let maker: Session;

const ok = (res: { status: number; body: any }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const tenantOf = async (entityId: string) => (await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [entityId]))[0].tenant_id;
const userId = async (email: string) => (await w.db.query('SELECT id FROM users WHERE email = ?', [email]))[0].id;

async function company(name: string, extra: Record<string, unknown> = {}) {
  return ok(await admin.post('/entities', { name, jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS', ...extra }), 201).id as string;
}

async function waitJob(id: string, by = admin) {
  for (let i = 0; i < 600; i++) {
    const job = ok(await by.get(`/company-deletion-jobs/${id}`));
    if (job.is_final) return job;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('deletion job did not finish');
}

async function remove(entityId: string, name: string) {
  const started = ok(await admin.post(`/companies/${entityId}/deletion-jobs`, { confirmName: name, acknowledged: true, password: PASSWORD }), 202);
  return waitJob(started.id);
}

async function postedJournal(entityId: string, date = '2026-03-15', amount = '250.00') {
  const created = ok(await maker.post('/journals', {
    entityId, journalDate: date, narration: 'Sale', lines: [
      { accountId: w.account['1000'], currency: 'USD', debit: amount }, { accountId: w.account['4000'], currency: 'USD', credit: amount },
    ],
  }), 201);
  ok(await maker.post(`/journals/${created.id}/submit`));
  await w.approveAndPost(created.id);
  return created.id as string;
}

/** Every row anywhere that still names the company through a company column. */
async function leftovers(entityId: string) {
  const columns = await w.db.query(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME REGEXP '(^|_)entity_id$'`,
  );
  const found: string[] = [];
  for (const { t, c } of columns) {
    const [{ n }] = await w.db.query(`SELECT COUNT(*) AS n FROM \`${t}\` WHERE \`${c}\` = ?`, [entityId]);
    if (Number(n)) found.push(`${t}.${c}: ${n}`);
  }
  const [{ n }] = await w.db.query('SELECT COUNT(*) AS n FROM legal_entities WHERE id = ?', [entityId]);
  if (Number(n)) found.push('legal_entities');
  return found;
}

before(async () => {
  w = await startWorld({ name: 'companies', calcPort: 18151 });
  ({ admin, maker } = w.sessions);
  // Many companies are created here; the plan's company limit has its own tests in plan-limits.test.ts.
  await w.db.run('UPDATE plans SET max_entities = NULL');
});
after(async () => { await w?.close(); });

describe('company lifecycle', () => {
  let created: string;

  it('creates a company with its profile and access, and refuses a duplicate registration number', async () => {
    const restricted = await w.addUser('restricted', 'ACCOUNTANT', { allEntities: false, entityIds: [w.entityId] });
    assert.ok(restricted);
    const restrictedId = await userId('restricted@test.example');
    created = await company('Lifecycle Ltd', {
      legalName: 'Lifecycle Limited', registrationNumber: 'REG-001', companyTypeCode: 'PRIVATE_LIMITED', industryCode: 'TECHNOLOGY',
      city: 'Austin', contactEmail: 'finance@lifecycle.example', timeZone: 'America/Chicago',
      userIds: [restrictedId], companyRoles: [{ userId: restrictedId, roleCode: 'CONTROLLER' }],
    });
    const profile = ok(await admin.get(`/companies/${created}`));
    assert.equal(profile.company.legal_name, 'Lifecycle Limited');
    assert.equal(profile.company.industry, 'Information technology and software');
    assert.equal(profile.company.status_code, 'ACTIVE');
    assert.ok(profile.periods.total >= 12, 'periods are generated');
    assert.ok(profile.users.some((u: any) => u.id === restrictedId && u.company_roles.length === 1));
    const listed = ok(await admin.get('/clients')).find((c: any) => c.id === created);
    assert.equal(listed.registration_number, 'REG-001');
    assert.ok(listed.team.some((u: any) => u.id === restrictedId));
    const duplicate = await admin.post('/entities', { name: 'Copy', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS', registrationNumber: 'REG-001' });
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.body.message, /Lifecycle Ltd already has registration number/);
    assert.equal((await admin.post('/entities', { name: 'Bad', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS', industryCode: 'NOPE' })).status, 422);
    assert.equal((await maker.post('/entities', { name: 'No', jurisdictionCode: 'US', functionalCurrency: 'USD', fiscalYearStartMonth: 1, standardCode: 'IFRS' })).status, 403);
  });

  it('edits the profile, and changes the currency only while there are no journals', async () => {
    ok(await admin.patch(`/entities/${created}`, { name: 'Lifecycle Holdings', city: 'Dallas', functionalCurrency: 'EUR' }));
    const profile = ok(await admin.get(`/companies/${created}`)).company;
    assert.equal(profile.name, 'Lifecycle Holdings');
    assert.equal(profile.city, 'Dallas');
    assert.equal(profile.functional_currency, 'EUR');
    ok(await admin.patch(`/entities/${created}`, { functionalCurrency: 'USD', legalName: '' }));
    assert.equal(ok(await admin.get(`/companies/${created}`)).company.legal_name, null, 'an empty value clears a field');
    await postedJournal(created);
    const refused = await admin.patch(`/entities/${created}`, { functionalCurrency: 'GBP' });
    assert.equal(refused.status, 422);
    assert.match(refused.body.message, /cannot change once the company has journals/);
    assert.equal((await w.sessions.stranger.get(`/companies/${created}`)).status, 404, 'another organisation cannot see it');
  });

  it('archives a company so it takes no new transactions, and restores it', async () => {
    assert.equal((await maker.post(`/companies/${created}/archive`, {})).status, 403);
    ok(await admin.post(`/companies/${created}/archive`, { reason: 'Dormant' }));
    const listed = ok(await admin.get('/clients')).find((c: any) => c.id === created);
    assert.equal(listed.status_code, 'ARCHIVED');
    assert.equal(listed.is_default_listed, false);
    const refused = await maker.post('/journals', {
      entityId: created, journalDate: '2026-03-20', narration: 'Late', lines: [
        { accountId: w.account['1000'], currency: 'USD', debit: '1' }, { accountId: w.account['4000'], currency: 'USD', credit: '1' },
      ],
    });
    assert.equal(refused.status, 422);
    assert.match(refused.body.message, /archived/);
    assert.ok(ok(await admin.get(`/companies/${created}`)).stats.posted_journals >= 1, 'history stays readable');
    ok(await admin.post(`/companies/${created}/restore`));
    await postedJournal(created, '2026-03-21', '10.00');
  });
});

describe('permanent company deletion', () => {
  it('deletes a company with no records, and it is gone from every list and address', async () => {
    const id = await company('Empty Co');
    const impact = ok(await admin.get(`/companies/${id}/deletion-impact`));
    assert.equal(impact.can_delete, true);
    assert.equal(impact.categories.find((c: any) => c.code === 'PROFILE').count, 1);
    assert.equal((await admin.post(`/companies/${id}/deletion-jobs`, { confirmName: 'Wrong', acknowledged: true, password: PASSWORD })).status, 422);
    assert.equal((await admin.post(`/companies/${id}/deletion-jobs`, { confirmName: 'Empty Co', acknowledged: true, password: 'not it' })).status, 403);
    assert.equal((await admin.post(`/companies/${id}/deletion-jobs`, { confirmName: 'Empty Co', acknowledged: false, password: PASSWORD })).status, 400);
    const job = await remove(id, 'Empty Co');
    assert.equal(job.status_code, 'COMPLETED', job.error);
    assert.equal(job.report.verified, true);
    assert.deepEqual(await leftovers(id), []);
    assert.equal((await admin.get(`/companies/${id}`)).status, 404);
    assert.ok(!ok(await admin.get('/clients')).some((c: any) => c.id === id));
    assert.ok(!ok(await admin.get('/context')).entities.some((e: any) => e.id === id));
    assert.equal((await admin.get(`/periods?entityId=${id}`)).status, 404, 'old API requests find nothing');
    const audit = await w.db.query(`SELECT action FROM audit_log WHERE subject_id = ? ORDER BY created_at`, [id]);
    assert.ok(audit.some((a: any) => a.action === 'entity.deleted'), 'the deletion is in the audit log');
  });

  it('refuses people without the delete permission and other organisations', async () => {
    const id = await company('Guarded Co');
    assert.equal((await maker.get(`/companies/${id}/deletion-impact`)).status, 403);
    assert.equal((await maker.post(`/companies/${id}/deletion-jobs`, { confirmName: 'Guarded Co', acknowledged: true, password: PASSWORD })).status, 403);
    assert.equal((await w.sessions.cfo.get(`/companies/${id}/deletion-impact`)).status, 403);
    assert.equal((await w.sessions.stranger.get(`/companies/${id}/deletion-impact`)).status, 403);
    assert.equal((await admin.get(`/companies/${w.strangerEntityId}/deletion-impact`)).status, 404, 'no company of another organisation is reachable');
    assert.equal(ok(await admin.get(`/companies/${id}/deletion-impact`)).can_delete, true);
  });

  it('deletes every record of a company with books, keeps shared data, and leaves other companies untouched', async () => {
    const id = await company('Books Co', { registrationNumber: 'BOOKS-1' });
    const tenantId = await tenantOf(id);
    const restrictedId = await userId('restricted@test.example');
    ok(await admin.patch(`/users/${restrictedId}`, { allEntities: false, entityIds: [w.entityId, id] }));
    // Ledger, receivables, bank, budget, statement upload, task, integration and an invitation naming the company.
    await postedJournal(id, '2026-02-10');
    await postedJournal(id, '2026-03-10', '75.50');
    const customer = ok(await maker.post('/subledger/ar/parties', { code: 'BC1', name: 'Shared Customer', currency: 'USD', paymentTermsDays: 30 }), 201).id;
    const invoice = ok(await maker.post('/subledger/documents', {
      entityId: id, partyId: customer, typeCode: 'SALES_INVOICE', documentDate: '2026-03-01', narration: 'Sale', currency: 'USD', lines: [{ accountId: w.account['4000'], unitPrice: '500' }],
    }), 201);
    ok(await maker.post(`/subledger/documents/${invoice.id}/submit`));
    await w.approveAndPost(ok(await maker.get(`/subledger/documents/${invoice.id}`)).journal_id);
    ok(await maker.post('/bank-accounts', { entityId: id, accountId: w.account['1000'], name: 'Books bank', currency: 'USD', openingBalance: '0' }), 201);
    const budget = ok(await maker.post('/planning/versions', { entityId: id, kind: 'BUDGET', name: 'Books budget', fiscalYear: 2026 }), 201).id;
    ok(await maker.patch(`/planning/versions/${budget}/lines`, { lines: [{ accountId: w.account['4000'], periodStart: '2026-01-01', amount: '1000' }] }));
    ok(await maker.post('/statement-imports', { entityId: id, title: 'Books upload' }), 201);
    ok(await admin.post('/tasks', { title: 'Close March', entityId: id }), 201);
    ok(await admin.post('/connections', { connectorCode: 'FILES', name: 'Books files', settings: {}, entityId: id }), 201);
    await w.db.run(
      `INSERT INTO invitations (id, tenant_id, email, name, roles, all_entities, entity_ids, company_roles, token_hash, expires_at, created_by, created_at)
       VALUES (UUID(), ?, 'invitee@test.example', 'Invitee', 'ACCOUNTANT', 0, ?, ?, REPEAT('a', 64), '2099-01-01', ?, NOW())`,
      [tenantId, `${w.entityId},${id}`, JSON.stringify([{ entityId: id, roleCode: 'CONTROLLER' }, { entityId: w.entityId, roleCode: 'AUDITOR' }]), restrictedId],
    );
    // Over the batch size, so deletion works in chunks.
    const [period] = await w.db.query(`SELECT id FROM accounting_periods WHERE entity_id = ? AND start_date = '2026-04-01'`, [id]);
    const drafts: unknown[][] = [];
    for (let i = 0; i < 1200; i++) drafts.push([`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, tenantId, id, period.id, '2026-04-15', `Draft ${i}`, 'MANUAL', 'DRAFT', restrictedId]);
    for (let i = 0; i < drafts.length; i += 300) {
      await w.db.run(
        `INSERT INTO journals (id, tenant_id, entity_id, period_id, journal_date, narration, source, status, created_by, created_at, updated_at)
         VALUES ${drafts.slice(i, i + 300).map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())').join(', ')}`, drafts.slice(i, i + 300).flat(),
      );
    }

    const before = {
      otherJournals: Number((await w.db.query('SELECT COUNT(*) AS n FROM journals WHERE entity_id <> ?', [id]))[0].n),
      otherLines: Number((await w.db.query('SELECT COUNT(*) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE j.entity_id <> ?', [id]))[0].n),
      accounts: Number((await w.db.query('SELECT COUNT(*) AS n FROM accounts WHERE tenant_id = ?', [tenantId]))[0].n),
      parties: Number((await w.db.query('SELECT COUNT(*) AS n FROM parties WHERE tenant_id = ?', [tenantId]))[0].n),
      users: Number((await w.db.query('SELECT COUNT(*) AS n FROM users WHERE tenant_id = ?', [tenantId]))[0].n),
    };

    const impact = ok(await admin.get(`/companies/${id}/deletion-impact`));
    assert.equal(impact.can_delete, true, JSON.stringify(impact.blockers));
    const count = (code: string) => impact.categories.find((c: any) => c.code === code)?.count ?? 0;
    assert.ok(count('LEDGER') >= 1200 + 3, `ledger ${count('LEDGER')}`);
    for (const code of ['SUBLEDGER', 'BANK', 'PLANNING', 'IMPORTS', 'TASKS', 'INTEGRATIONS', 'ACCESS', 'PERIODS']) assert.ok(count(code) > 0, code);
    assert.equal(impact.lists_updated, 2, 'both id lists in the invitation are rewritten');

    const job = await remove(id, 'Books Co');
    assert.equal(job.status_code, 'COMPLETED', job.error);
    assert.equal(job.report.total, impact.total, 'the report counts what the preview showed');
    assert.deepEqual(await leftovers(id), []);
    const orphans = await w.db.query('SELECT COUNT(*) AS n FROM journal_lines l LEFT JOIN journals j ON j.id = l.journal_id WHERE j.id IS NULL');
    assert.equal(Number(orphans[0].n), 0);

    assert.equal(Number((await w.db.query('SELECT COUNT(*) AS n FROM journals WHERE entity_id <> ?', [id]))[0].n), before.otherJournals, 'other companies keep every journal');
    assert.equal(Number((await w.db.query('SELECT COUNT(*) AS n FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE j.entity_id <> ?', [id]))[0].n), before.otherLines);
    assert.equal(Number((await w.db.query('SELECT COUNT(*) AS n FROM accounts WHERE tenant_id = ?', [tenantId]))[0].n), before.accounts, 'the chart of accounts is shared and kept');
    assert.equal(Number((await w.db.query('SELECT COUNT(*) AS n FROM parties WHERE tenant_id = ?', [tenantId]))[0].n), before.parties, 'parties are shared and kept');
    assert.equal(Number((await w.db.query('SELECT COUNT(*) AS n FROM users WHERE tenant_id = ?', [tenantId]))[0].n), before.users, 'people are kept');
    const access = await w.db.query('SELECT entity_id FROM user_entities WHERE user_id = ?', [restrictedId]);
    assert.deepEqual(access.map((a: any) => a.entity_id), [w.entityId], 'the person keeps access to the other company only');
    const [invite] = await w.db.query(`SELECT entity_ids, company_roles FROM invitations WHERE email = 'invitee@test.example'`);
    assert.equal(invite.entity_ids, w.entityId);
    assert.deepEqual(JSON.parse(invite.company_roles), [{ entityId: w.entityId, roleCode: 'AUDITOR' }]);

    // The guards that keep posted records unchangeable still hold everywhere else.
    const [kept] = await w.db.query(`SELECT id FROM journals WHERE entity_id = ? AND status = 'POSTED' LIMIT 1`, [w.entityId]);
    if (kept) await assert.rejects(w.db.run('DELETE FROM journals WHERE id = ?', [kept.id]), /posted journals cannot be deleted/);
    // The registration number is free again.
    await company('Books Co again', { registrationNumber: 'BOOKS-1' });
  });

  it('is blocked by a legal hold until it is lifted', async () => {
    const id = await company('Held Co');
    assert.equal((await maker.put(`/companies/${id}/legal-hold`, { hold: true })).status, 403);
    ok(await admin.put(`/companies/${id}/legal-hold`, { hold: true, reason: 'Pending dispute' }));
    const impact = ok(await admin.get(`/companies/${id}/deletion-impact`));
    assert.equal(impact.can_delete, false);
    assert.match(impact.blockers.find((b: any) => b.code === 'LEGAL_HOLD').message, /Pending dispute/);
    const refused = await admin.post(`/companies/${id}/deletion-jobs`, { confirmName: 'Held Co', acknowledged: true, password: PASSWORD });
    assert.equal(refused.status, 409);
    assert.ok(refused.body.blockers.some((b: any) => b.code === 'LEGAL_HOLD'));
    ok(await admin.put(`/companies/${id}/legal-hold`, { hold: false }));
    assert.equal((await remove(id, 'Held Co')).status_code, 'COMPLETED');
  });

  it('is blocked while statutory retention applies to posted records', async () => {
    const id = await company('Retained Co');
    await postedJournal(id);
    await w.db.run(`UPDATE jurisdictions SET record_retention_years = 8 WHERE code = 'US'`);
    try {
      const impact = ok(await admin.get(`/companies/${id}/deletion-impact`));
      const blocker = impact.blockers.find((b: any) => b.code === 'RETENTION');
      assert.ok(blocker, JSON.stringify(impact.blockers));
      assert.match(blocker.message, /kept until 2034-03-15/);
    } finally {
      await w.db.run(`UPDATE jurisdictions SET record_retention_years = NULL WHERE code = 'US'`);
    }
    assert.equal(ok(await admin.get(`/companies/${id}/deletion-impact`)).can_delete, true);
  });

  it('is blocked when another company depends on it in a consolidation group', async () => {
    const id = await company('Parent Co');
    const group = ok(await maker.post('/consolidation/groups', { code: 'DEL', name: 'Deletion group', presentationCurrency: 'USD' }), 201).id;
    ok(await maker.post(`/consolidation/groups/${group}/members`, { entityId: id, ownershipPercent: '100', effectiveFrom: '2026-01-01' }), 201);
    ok(await maker.post(`/consolidation/groups/${group}/members`, { entityId: w.jpyEntityId, ownershipPercent: '80', effectiveFrom: '2026-01-01', holderEntityId: id }), 201);
    const impact = ok(await admin.get(`/companies/${id}/deletion-impact`));
    assert.equal(impact.can_delete, false);
    assert.ok(impact.blockers.some((b: any) => b.table === 'group_members'), JSON.stringify(impact.blockers));
    assert.equal((await admin.post(`/companies/${id}/deletion-jobs`, { confirmName: 'Parent Co', acknowledged: true, password: PASSWORD })).status, 409);
  });

  it('retries a failed job safely', async () => {
    const id = await company('Retry Co');
    await postedJournal(id);
    const jobId = crypto.randomUUID();
    const [actor] = await w.db.query(`SELECT id, name FROM users WHERE email = 'admin@test.example'`);
    await w.db.run(
      `INSERT INTO company_deletion_jobs (id, tenant_id, deleted_company_id, company_name, status_code, stage, error_text, attempts, requested_by, requested_by_name, created_at)
       VALUES (?, ?, ?, 'Retry Co', 'FAILED', 'Rolled back; nothing was deleted', 'Lost connection', 1, ?, ?, NOW())`,
      [jobId, await tenantOf(id), id, actor.id, actor.name],
    );
    assert.equal((await admin.get(`/companies/${id}`)).status, 200, 'a failed job leaves the company in place');
    assert.equal((await admin.post(`/company-deletion-jobs/${jobId}/retry`, { password: 'wrong' })).status, 403);
    ok(await admin.post(`/company-deletion-jobs/${jobId}/retry`, { password: PASSWORD }), 202);
    const job = await waitJob(jobId);
    assert.equal(job.status_code, 'COMPLETED', job.error);
    assert.equal(job.attempts, 2);
    assert.deepEqual(await leftovers(id), []);
    assert.equal((await admin.post(`/company-deletion-jobs/${jobId}/retry`, { password: PASSWORD })).status, 409, 'a completed job cannot run again');
    assert.ok(ok(await admin.get('/company-deletion-jobs')).some((j: any) => j.id === jobId));
  });
});
