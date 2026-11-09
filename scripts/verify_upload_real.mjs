import fs from 'node:fs';
import mysql from 'mysql2/promise';

async function main() {
  const conn = await mysql.createConnection('mysql://root@127.0.0.1:3306/financeai');
  const [tenants] = await conn.query("SELECT id, name FROM tenants WHERE name LIKE '%ABC Demo%' LIMIT 1");
  if (!tenants.length) {
    console.error('Tenant not found');
    // Check preview
  const preview = await statementsService.preview(actor, createRes.id);
  console.log('\n--- PREVIEW POSTING PLAN ---');
  console.log('Problems:', preview.problems);
  console.log('Periods count:', preview.periods.length);
  for (const p of preview.periods) {
    console.log(`Period ${p.period_end}: Profit=${p.profit}, BalancingToRetained=${p.balancing_to_retained}, CashAgrees=${p.cash_agrees}, LinesCount=${p.lines.length}`);
  }

  // Test Analyse and Post
  console.log('\n--- EXECUTING ANALYSE & POST ---');
  const analyseRes = await statementsService.analyse(actor, createRes.id);
  console.log('Analyse result:', analyseRes);

  await conn.end();
    return;
  }
  const tenantId = tenants[0].id;
  const [entities] = await conn.query('SELECT id, name, functional_currency, fiscal_year_start_month FROM legal_entities WHERE tenant_id = ? LIMIT 1', [tenantId]);
  const entity = entities[0];
  console.log('Using tenant:', tenantId, 'Entity:', entity.id, entity.name);

  // Read the uploaded excel file
  const filePath = 'C:/Users/SYED/.gemini/antigravity/brain/a9b24f62-6d5c-4ad7-8cb6-13765e9a632e/.user_uploaded/media_1793862518891_44341468.xlsx';
  const fileBuf = fs.readFileSync(filePath);
  const base64 = fileBuf.toString('base64');

  // Let's import StatementsService from compiled dist
  const { StatementsService } = await import('../apps/api/dist/src/modules/statements/statements.js');
  const { CalcClient } = await import('../apps/api/dist/src/calc.js');
  const { JournalsService } = await import('../apps/api/dist/src/ledger/journals.service.js');

  const dbWrapper = {
    query: (sql, params) => conn.query(sql, params).then(([rows]) => rows),
    run: (sql, params) => conn.query(sql, params).then(([result]) => result),
    tx: async (fn) => {
      await conn.beginTransaction();
      try {
        const txObj = {
          query: (sql, params) => conn.query(sql, params).then(([rows]) => rows),
          run: (sql, params) => conn.query(sql, params).then(([result]) => result),
        };
        const res = await fn(txObj);
        await conn.commit();
        return res;
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    },
  };

  const calc = new CalcClient('http://127.0.0.1:8001');
  const journals = new JournalsService(dbWrapper, calc);
  const statementsService = new StatementsService(dbWrapper, calc, journals);

  const actor = {
    id: 'test-admin',
    tenantId,
    roles: ['admin', 'owner'],
    email: 'admin@abcdemo.com',
    name: 'Admin',
    locale: 'en-IN',
    entityIds: null,
    permissions: ['accounts.manage', 'statements.import'],
  };

  // Create an import
  const createRes = await statementsService.create(actor, {
    entityId: entity.id,
    title: 'CA Complete Upload Verification',
    frequencyCode: 'ANNUAL',
    expensesNegative: false,
  });
  console.log('Created import ID:', createRes.id);

  // Call addFile
  const uploadRes = await statementsService.addFile(actor, createRes.id, {
    kindCode: 'AUTO',
    fileName: 'FinAI_CA_Complete_Financial_Upload_Template.xlsx',
    content: base64,
    encoding: 'base64',
  });

  console.log('\n--- UPLOAD RESULT SUMMARY ---');
  console.log('Kind code:', uploadRes.kind_code);
  console.log('Detected trial balance:', uploadRes.detected_trial_balance);
  console.log('Lines:', uploadRes.lines, 'Columns:', uploadRes.columns);
  console.log('Balanced:', uploadRes.balanced);
  console.log('Sheets reported count:', uploadRes.sheets.length);

  console.log('\n--- ALL REPORTED SHEETS ---');
  let errCount = 0;
  for (const s of uploadRes.sheets) {
    const isError = !s.kind_code && s.skipped;
    if (isError) errCount++;
    console.log(`${s.sheet.padEnd(25)} kind=${s.kind_code || 'null'} lines=${s.lines} cols=${s.columns} skipped=${s.skipped || 'NONE'}`);
  }

  console.log('\nTotal error sheets:', errCount);

  // Check upload details
  const getRes = await statementsService.get(actor, createRes.id);
  console.log('\n--- GET STATEMENT IMPORT ---');
  console.log('Lines count in import:', getRes.lines.length);
  for (const l of getRes.lines.slice(0, 5)) {
    console.log('Line:', l.label, 'Amounts:', l.amounts, 'Treatment:', l.treatment, 'Account:', l.account_id);
  }
  console.log('Columns in import:', getRes.columns);

  // Check preview
  const preview = await statementsService.preview(actor, createRes.id);
  console.log('\n--- PREVIEW POSTING PLAN ---');
  console.log('Problems:', preview.problems);
  console.log('Periods count:', preview.periods.length);
  for (const p of preview.periods) {
    console.log(`Period ${p.period_end}: Profit=${p.profit}, BalancingToRetained=${p.balancing_to_retained}, CashAgrees=${p.cash_agrees}, LinesCount=${p.lines.length}`);
  }

  // Test Analyse and Post
  console.log('\n--- EXECUTING ANALYSE & POST ---');
  const analyseRes = await statementsService.analyse(actor, createRes.id);
  console.log('Analyse result:', analyseRes);

  await conn.end();
}

main().catch(console.error);
