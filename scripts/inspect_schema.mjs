import mysql from 'mysql2/promise';

async function main() {
  const c = await mysql.createConnection({ host: '127.0.0.1', port: 3306, user: 'root', database: 'financeai' });
  const [matching] = await c.query("SHOW TABLES LIKE '%budget%'");
  console.log('BUDGET TABLES:', matching);
  const [planning] = await c.query("SHOW TABLES LIKE '%plan%'");
  console.log('PLANNING TABLES:', planning);
  const [fpa] = await c.query("SHOW TABLES LIKE '%fpa%'");
  console.log('FPA TABLES:', fpa);
  await c.end();
}
main().catch(console.error);
