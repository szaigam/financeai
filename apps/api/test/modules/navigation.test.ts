import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

let w: World;
let menu: any[];

const NAMESPACE: Record<string, string> = {
  workspace: '/workspace/', accounts: '/accounts/', finance: '/finance/', corporate: '/corporate-finance', banking: '/investment-banking/',
  risk: '/risk-compliance/', analytics: '/analytics/', automation: '/automation', connectors: '/integrations', copilot: '/ai-copilot', admin: '/administration/',
};

before(async () => {
  w = await startWorld({ name: 'navigation', calcPort: 18124 });
  menu = await w.db.query('SELECT code, parent_code, label, route, always_included FROM modules ORDER BY sort_order');
});
after(async () => { await w.close(); });

describe('navigation structure', () => {
  it('has the eleven modules in order', async () => {
    const groups = (await w.db.query('SELECT label FROM modules WHERE parent_code IS NULL ORDER BY sort_order')).map((g: any) => g.label);
    assert.deepEqual(groups, ['Workspace', 'Accounts', 'Finance', 'Corporate Finance', 'Investment Banking', 'Risk & Compliance', 'Analytics & Intelligence', 'Automation', 'Integrations & Data', 'AI Financial Copilot', 'Administration']);
  });

  it('gives every menu item its own address, in its module namespace', () => {
    const items = menu.filter((m) => m.parent_code);
    const routes = items.map((m) => m.route);
    assert.equal(new Set(routes).size, routes.length, `duplicate addresses: ${routes.filter((r, i) => routes.indexOf(r) !== i).join(', ')}`);
    for (const m of items) assert.ok(m.route.startsWith(NAMESPACE[m.parent_code]), `${m.code} at ${m.route} is outside ${NAMESPACE[m.parent_code]}`);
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
    assert.equal(parent('close-checklist'), 'accounts', 'close controls sit with the close, not with audit');
    assert.equal(parent('recurring-journals'), 'accounts');
    assert.equal(parent('statement-upload'), 'connectors', 'document ingestion sits with integrations and data');
    assert.equal(parent('scenarios'), 'finance');
    assert.equal(parent('wacc'), 'corporate');
    const workspace = menu.filter((m) => m.parent_code === 'workspace').map((m) => m.code).sort();
    assert.deepEqual(workspace, ['account', 'clients', 'notifications', 'overview', 'recent-activity', 'support', 'tasks']);
  });

  it('keeps plan enforcement on the API for a moved feature', async () => {
    const { moduleProblem } = await import('../../src/modules/platform/billing-rules.js');
    const [tenant] = await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]);
    assert.equal(await moduleProblem(w.db, tenant.tenant_id, '/api/assurance/close'), null, 'the close checklist stays open on a plan that has it');
    await w.db.run(`DELETE FROM plan_modules WHERE module_code = 'close-checklist' AND plan_code = (SELECT plan_code FROM tenant_subscriptions WHERE tenant_id = ?)`, [tenant.tenant_id]);
    assert.ok(await moduleProblem(w.db, tenant.tenant_id, '/api/assurance/close'), 'and is refused on the API once the plan drops it');
  });
});
