import mysql from 'mysql2/promise';

async function main() {
  const url = process.env.MYSQL_URL || 'mysql://root@127.0.0.1:3306/financeai';
  const c = await mysql.createConnection(url);

  const keywords = ['risk', 'plan', 'budget', 'forecast', 'credit', 'operat', 'payroll', 'invoice', 'bill', 'bank', 'asset', 'audit'];

  for (const kw of keywords) {
    const [rows] = await c.query(`SHOW TABLES LIKE '%${kw}%'`);
    console.log(`Keyword '${kw}':`, rows.map(r => Object.values(r)[0]));
  }

  await c.end();
}

main().catch(console.error);
