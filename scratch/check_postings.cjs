const mysql = require('mysql2/promise');
(async () => {
  const conn = await mysql.createConnection({ host: '127.0.0.1', port: 3306, user: 'root', database: 'financeai' });
  const [entities] = await conn.query('SELECT id, name FROM legal_entities WHERE tenant_id = ?', ['4cee0b7c-77a5-469e-a1a4-89276758e200']);
  for (const e of entities) {
    const [rows] = await conn.query(`
      SELECT p.id, p.name, p.start_date, p.end_date, p.status,
        EXISTS (SELECT 1 FROM journals j WHERE j.period_id = p.id AND j.status IN ('POSTED','REVERSED')) AS has_postings
      FROM accounting_periods p WHERE p.tenant_id = ? AND p.entity_id = ? ORDER BY p.start_date DESC
    `, ['4cee0b7c-77a5-469e-a1a4-89276758e200', e.id]);
    const withPostings = rows.filter(r => Number(r.has_postings) > 0);
    console.log(e.name, 'total periods:', rows.length, 'with postings:', withPostings.map(p => p.name));
  }
  await conn.end();
})();
