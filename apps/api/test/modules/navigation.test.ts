import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
let menu: any[];

const NAMESPACE: Record<string, string> = {
  dashboard: '/dashboard',
  data: '/data',
  accounting: '/accounting',
  'financial-statements': '/financial-statements',
  analysis: '/analysis',
  fpa: '/fpa',
  treasury: '/treasury',
  'corporate-finance': '/corporate-finance',
  'investment-banking': '/investment-banking',
  risk: '/risk',
  intelligence: '/intelligence',
  reports: '/reporting',
  admin: '/administration',
};

before(async () => {
  w = await startWorld({ name: 'navigation', calcPort: 18124 });
  menu = await w.db.query('SELECT code, parent_code, label, route, always_included FROM modules ORDER BY sort_order');
});
after(async () => { await w.close(); });

describe('navigation structure', () => {
  it('has the thirteen domains in the order of the finance workflow (migration 093)', async () => {
    const groups = (await w.db.query('SELECT label FROM modules WHERE parent_code IS NULL ORDER BY sort_order')).map((g: any) => g.label);
    assert.deepEqual(groups, [
      'Executive Dashboard',
      'Accounting & General Ledger',
      'Financial Statements',
      'Financial Analysis & Performance',
      'FP&A & Forecasting',
      'Treasury & Cash Management',
      'Corporate Finance',
      'Investment Banking & Valuation',
      'Risk & Compliance',
      'Data & Integrations',
      'Reports & Analytics',
      'AI Financial Intelligence',
      'Administration & Settings',
    ]);
  });

  it('gives every menu item its own address, in its module namespace', () => {
    const items = menu.filter((m) => m.parent_code);
    const routes = items.map((m) => m.route);
    assert.equal(new Set(routes).size, routes.length, `duplicate addresses: ${routes.filter((r, i) => routes.indexOf(r) !== i).join(', ')}`);
    for (const m of items) {
      const allowed = NAMESPACE[m.parent_code];
      const matches = m.route.startsWith(allowed) ||
        (m.parent_code === 'admin' && (m.route.startsWith('/admin') || m.route.startsWith('/workspace') || m.route.startsWith('/automation'))) ||
        (m.parent_code === 'accounting' && m.route.startsWith('/accounts')) ||
        (m.parent_code === 'risk' && m.route.startsWith('/risk-compliance')) ||
        (m.parent_code === 'data' && m.route.startsWith('/integrations')) ||
        (m.parent_code === 'intelligence' && m.route.startsWith('/analytics'));
      assert.ok(matches, `${m.code} at ${m.route} is outside ${allowed}`);
    }
  });

  it('merged repeated entries without taking a feature away from any plan', async () => {
    const gone = ['performance', 'business-performance', 'workflow', 'automation-history', 'bi', 'ai-insights'];
    assert.equal(menu.filter((m) => gone.includes(m.code)).length, 0);
    const plans = await w.db.query(`SELECT code FROM plans WHERE is_active = 1`);
    for (const { code } of plans) {
      const held = new Set((await w.db.query('SELECT module_code FROM plan_modules WHERE plan_code = ?', [code])).map((r: any) => r.module_code));
      for (const survivor of ['finance-overview', 'rules', 'jobs', 'custom-reports', 'ai-cfo']) assert.ok(held.has(survivor), `${code} lost ${survivor}`);
    }
    assert.equal((await w.db.query(`SELECT COUNT(*) AS n FROM module_api_prefixes WHERE module_code IN (?)`, [gone]))[0].n, 0);
  });

  it('files each feature where it belongs', () => {
    const parent = (code: string) => menu.find((m) => m.code === code)?.parent_code;
    assert.equal(parent('close-checklist'), 'accounting', 'close controls sit with the close, not with audit');
    assert.equal(parent('recurring-journals'), 'accounting');
    assert.equal(parent('statement-upload'), 'data', 'document ingestion sits with integrations and data');
    assert.equal(parent('scenarios'), 'fpa');
    assert.equal(parent('wacc'), 'corporate-finance');
    const dashboard = menu.filter((m) => m.parent_code === 'dashboard').map((m) => m.code).sort();
    assert.deepEqual(dashboard, ['exec-accounting', 'exec-cash', 'exec-finance', 'exec-insights', 'exec-performance', 'notifications', 'overview', 'recent-activity', 'tasks']);
    assert.equal(parent('account-mapping'), 'data', 'mapping is a data step, before the ledger');
    assert.equal(parent('reconciliation'), 'data');
    assert.equal(parent('modelling'), 'fpa', 'the three-statement model sits with planning');
    assert.equal(parent('rules'), 'admin', 'automation settings sit with administration');
  });

  it('groups the larger domains under section headings, in menu order', async () => {
    const rows = await w.db.query("SELECT code, nav_section FROM modules WHERE parent_code = 'accounting' ORDER BY sort_order");
    const sections = rows.map((r: any) => r.nav_section).filter((v: any, i: number, a: any[]) => v && a.indexOf(v) === i);
    assert.deepEqual(sections, ['General Ledger', 'Payables & Receivables', 'Banking & Tax', 'Assets, Inventory & Projects', 'Group & Currency', 'Period Close']);
    // A section never resumes after another has started, so each heading appears once in the sidebar.
    const runs = rows.map((r: any) => r.nav_section ?? '').filter((v: string, i: number, a: string[]) => i === 0 || v !== a[i - 1]);
    assert.equal(new Set(runs).size, runs.length);
  });

  it('offers one AI Finance Assistant, with the personas chosen on its page', async () => {
    const ai = menu.filter((m) => m.parent_code === 'intelligence').map((m) => m.code);
    assert.deepEqual(ai.sort(), ['ai-cfo', 'an-scores']);
    assert.equal((await w.db.query("SELECT COUNT(*) AS n FROM ai_personas"))[0].n > 1, true, 'the personas themselves remain');
  });

  it('gives every new view the plan entitlement of the page it shows, so no plan gains or loses a page', async () => {
    const pairs: [string, string][] = [['fs-balance-sheet', 'statements'], ['an-liquidity', 'ratios'], ['exec-finance', 'finance-overview'], ['tr-forecast', 'cash-flow-mgmt'], ['data-gl-import', 'data-imports']];
    for (const [view, source] of pairs) {
      const plans = async (code: string) => (await w.db.query('SELECT plan_code FROM plan_modules WHERE module_code = ? ORDER BY plan_code', [code])).map((r: any) => r.plan_code);
      assert.deepEqual(await plans(view), await plans(source), view);
    }
  });

  it('keeps plan enforcement on the API for a moved feature', async () => {
    const { moduleProblem } = await import('../../src/modules/platform/billing-rules.js');
    const [tenant] = await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]);
    assert.equal(await moduleProblem(w.db, tenant.tenant_id, '/api/assurance/close'), null, 'the close checklist stays open on a plan that has it');
    await w.db.run(`DELETE FROM plan_modules WHERE module_code = 'close-checklist' AND plan_code = (SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?)`, [tenant.tenant_id]);
    assert.ok(await moduleProblem(w.db, tenant.tenant_id, '/api/assurance/close'), 'and is refused on the API once the plan drops it');
  });
});

describe('favourites and recent pages (migration 086)', () => {
  it('pins and unpins a menu item per person, and repeats are harmless', async () => {
    const maker = w.sessions.maker;
    assert.deepEqual((await maker.get('/workspace/navigation')).body, { favourites: [], recent: [] });
    assert.deepEqual((await maker.put('/workspace/navigation/favourites/journals')).body.favourites, ['journals']);
    assert.deepEqual((await maker.put('/workspace/navigation/favourites/journals')).body.favourites, ['journals']);
    assert.deepEqual((await w.sessions.checker.get('/workspace/navigation')).body.favourites, [], 'another person does not see it');
    assert.deepEqual((await maker.delete('/workspace/navigation/favourites/journals')).body.favourites, []);
  });

  it('accepts only items the person can see in the menu', async () => {
    const maker = w.sessions.maker;
    assert.equal((await maker.put('/workspace/navigation/favourites/no-such-page')).status, 404);
    assert.equal((await maker.delete('/workspace/navigation/favourites/no-such-page')).status, 404, 'unpinning an unknown item is refused too');
    assert.equal((await maker.put('/workspace/navigation/favourites/accounting')).status, 404, 'a group header is not a page');
    assert.equal((await maker.put('/workspace/navigation/favourites/billing')).status, 404, 'needs billing.manage');
    await w.db.run(`UPDATE modules SET release_state_code = 'PLANNED' WHERE code = 'dimensions'`);
    assert.equal((await w.sessions.admin.put('/workspace/navigation/favourites/dimensions')).status, 404, 'not released to customers');
    await w.db.run(`UPDATE modules SET release_state_code = 'PUBLISHED' WHERE code = 'dimensions'`);
    const context = (await maker.get('/context')).body;
    assert.ok(context.modules.some((m: any) => m.code === 'journals' && 'description' in m), 'the menu carries descriptions for search');
  });

  it('keeps the newest recent pages up to the configured number', async () => {
    const admin = w.sessions.admin;
    await w.db.run(`UPDATE platform_settings SET value = '3' WHERE setting_key = 'nav_recent_limit'`);
    for (const code of ['journals', 'ledger', 'chart', 'trial-balance', 'ledger']) {
      assert.equal((await admin.post(`/workspace/navigation/recent/${code}`)).status, 200);
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.deepEqual((await admin.get('/workspace/navigation')).body.recent, ['ledger', 'trial-balance', 'chart']);
  });

  it('limits favourites to the configured number', async () => {
    const auditor = w.sessions.auditor;
    await w.db.run(`UPDATE platform_settings SET value = '2' WHERE setting_key = 'nav_favourite_limit'`);
    assert.equal((await auditor.put('/workspace/navigation/favourites/journals')).status, 200);
    assert.equal((await auditor.put('/workspace/navigation/favourites/ledger')).status, 200);
    assert.equal((await auditor.put('/workspace/navigation/favourites/chart')).status, 422);
  });
});
