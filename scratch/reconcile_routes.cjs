const fs = require('fs');
const path = require('path');

const appDir = path.resolve('apps/web/src/app');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const full = path.join(dir, file);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      results = results.concat(walk(full));
    } else if (file === 'page.tsx' || file === 'page.ts' || file === 'route.ts') {
      results.push(full);
    }
  }
  return results;
}

const files = walk(appDir);
console.log('Total page/route files in apps/web/src/app:', files.length);

const pages = [];
const apiRoutes = [];

for (const f of files) {
  const rel = path.relative(appDir, f).replace(/\\/g, '/');
  if (rel.endsWith('route.ts')) {
    apiRoutes.push(rel);
    continue;
  }
  let route = '/' + rel.replace(/\/page\.(tsx|ts)$/, '');
  if (route === '/page') route = '/';
  const urlPath = route.replace(/\/\([^)]+\)/g, '') || '/';
  const isDynamic = urlPath.includes('[');
  const isPlatform = urlPath.startsWith('/platform');
  const isAuth = rel.includes('(auth)');
  pages.push({ rel, route, urlPath, isDynamic, isPlatform, isAuth });
}

console.log('Total page.tsx files:', pages.length);
console.log('Total route.ts files (API handlers in web):', apiRoutes.length);

const dynamicPages = pages.filter(p => p.isDynamic);
const staticPages = pages.filter(p => !p.isDynamic);
const platformPages = pages.filter(p => p.isPlatform);
const authPages = pages.filter(p => p.isAuth);
const appPages = pages.filter(p => !p.isPlatform && !p.isAuth);

console.log('Static Pages:', staticPages.length);
console.log('Dynamic Pages:', dynamicPages.length);
console.log('Platform (Super Admin) Pages:', platformPages.length);
console.log('Auth Pages:', authPages.length);
console.log('App Pages:', appPages.length);

// Check Next.js build route aggregation
const uniqueUrls = new Map();
pages.forEach(p => {
  if (!uniqueUrls.has(p.urlPath)) uniqueUrls.set(p.urlPath, []);
  uniqueUrls.get(p.urlPath).push(p.rel);
});

console.log('Unique URL routes in Next.js:', uniqueUrls.size);
fs.writeFileSync('scratch/route_inventory.json', JSON.stringify({
  total_page_files: pages.length,
  total_api_handlers: apiRoutes.length,
  unique_url_routes: uniqueUrls.size,
  pages
}, null, 2));
