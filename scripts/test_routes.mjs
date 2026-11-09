import http from 'http';

const routes = [
  '/accounts/overview',
  '/accounts/chart',
  '/accounts/ledger',
  '/accounts/journals',
  '/accounts/trial-balance',
  '/accounts/payables',
  '/accounts/purchase-orders',
  '/accounts/receivables',
  '/accounts/collections',
  '/accounts/banking',
  '/accounts/fixed-assets',
  '/accounts/inventory',
  '/accounts/expenses',
  '/accounts/tax',
  '/accounts/intercompany',
  '/accounts/currency-revaluation',
  '/accounts/consolidated-statements',
  '/accounts/projects',
  '/accounts/payroll',
  '/accounts/close',
  '/accounts/close-checklist',
  '/accounts/recurring-journals',
  '/accounts/statements'
];

async function checkRoute(route) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3000,
        path: route,
        method: 'GET',
        headers: { 'Accept': 'text/html' }
      },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          resolve({ route, statusCode: res.statusCode, location: res.headers.location });
        });
      }
    );
    req.on('error', (err) => resolve({ route, error: err.message }));
    req.setTimeout(15000, () => {
      req.destroy();
      resolve({ route, error: 'Timeout' });
    });
    req.end();
  });
}

async function run() {
  console.log(`Testing all ${routes.length} accounting routes...`);
  for (const r of routes) {
    const res = await checkRoute(r);
    console.log(`${res.route.padEnd(35)} => Status: ${res.statusCode || res.error} ${res.location ? `(Redirect: ${res.location})` : ''}`);
  }
}

run();
