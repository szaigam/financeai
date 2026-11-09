import jwt from 'jsonwebtoken';
import mysql from 'mysql2/promise';

async function main() {
  const url = process.env.MYSQL_URL || 'mysql://root@127.0.0.1:3306/financeai';
  const c = await mysql.createConnection(url);
  const [users] = await c.query("SELECT u.id, u.email FROM users u WHERE u.email = 'szaigam91@gmail.com'");
  const user = users[0];
  const entityId = '892147c3-5232-483a-adc5-e8854134ec65'; // syed abc
  const [periods] = await c.query('SELECT p.id, p.name FROM accounting_periods p WHERE p.entity_id = ? AND p.name IN (\'Mar 2025\', \'Mar 2026\')', [entityId]);
  console.log('Periods for syed abc:', periods);
  await c.end();

  const secret = process.env.JWT_SECRET;
  const token = jwt.sign({ sub: user.id }, secret, { algorithm: 'HS256' });
  const headers = { 'Cookie': `fin_session=${token}` };

  for (const p of periods) {
    console.log(`\n=================== TESTING FOR ${p.name} (${p.id}) ===================`);
    
    // 1. Overview
    const oRes = await fetch(`http://127.0.0.1:4000/api/reports/overview?entityId=${entityId}&periodId=${p.id}&range=YTD`, { headers });
    const oData = await oRes.json();
    console.log('Overview revenue:', oData.current?.revenue, 'net_income:', oData.current?.net_income, 'assets:', oData.current?.total_assets);

    // 2. Statements
    const sRes = await fetch(`http://127.0.0.1:4000/api/analysis/statements?entityId=${entityId}&periodId=${p.id}&view=ytd&compare=year`, { headers });
    const sData = await sRes.json();
    console.log('Statements income rows:', sData.income?.length, 'balance rows:', sData.balance?.length);

    // 3. Ratios
    const rRes = await fetch(`http://127.0.0.1:4000/api/analysis/ratios?entityId=${entityId}&periodId=${p.id}&view=ytd&compare=year`, { headers });
    const rData = await rRes.json();
    console.log('Ratios count:', rData.ratios?.length, 'dupont:', rData.dupont?.length);
    if (rData.ratios?.length) {
      console.log('Sample ratios:', rData.ratios.slice(0, 5).map(x => `${x.label}: ${x.value}`));
    }

    // 4. Working Capital
    const wcRes = await fetch(`http://127.0.0.1:4000/api/analysis/working-capital?entityId=${entityId}&periodId=${p.id}&view=ytd&compare=year`, { headers });
    const wcData = await wcRes.json();
    console.log('Working capital as_of:', wcData.as_of, 'ratios count:', wcData.ratios?.length);
  }
}

main().catch(console.error);
