const mysql = require('mysql2/promise');
(async () => {
  const conn = await mysql.createConnection({ host: '127.0.0.1', port: 3306, user: 'root', database: 'financeai' });
  const [rows] = await conn.query(`
    SELECT l.id, j.journal_date AS date, j.number AS journal_no, j.narration, a.code AS account_code,
      (SELECT b.name FROM bank_accounts b WHERE b.account_id = a.id AND b.entity_id = j.entity_id LIMIT 1) AS bank_name,
      l.txn_debit, l.txn_credit, l.base_debit, l.base_credit, l.txn_currency AS currency
    FROM journal_lines l
    JOIN journals j ON j.id = l.journal_id
    JOIN accounts a ON a.id = l.account_id
    WHERE j.entity_id = '1498a818-094a-423e-9fbe-a923e79d04a6' AND a.cash_flow_tag = 'CASH' AND j.status = 'POSTED'
    ORDER BY j.journal_date DESC, j.created_at DESC LIMIT 50
  `);
  console.log('Test2 rows count:', rows.length);
  const ids = rows.map(r => r.id);
  const dupes = ids.filter((x, i) => ids.indexOf(x) !== i);
  console.log('Test2 dupes:', dupes);
  await conn.end();
})();
