const mysql = require('mysql2/promise');

(async () => {
  const conn = await mysql.createConnection('mysql://root@127.0.0.1:3306/financeai');
  const [tables] = await conn.query("SHOW TABLES LIKE '%module%'");
  console.log('Module tables:', tables);
  const tableName = 'modules';
  const [modules] = await conn.query(`SELECT code, parent_code, label, route, sort_order FROM ${tableName} ORDER BY sort_order`);
  console.log('All modules:');
  for (const m of modules) {
    if (m.code?.includes('finance') || m.code?.includes('overview') || m.route?.includes('overview') || m.route?.includes('finance') || !m.parent_code) {
      console.log(m);
    }
  }
  await conn.end();
})();
