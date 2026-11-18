/**
 * The route registry: every address in a module namespace and the page that serves it. The web app rewrites each address to
 * its page, so no page is duplicated, and redirects each page's old address to the new one, so bookmarks keep working.
 * Menu items read their addresses from the database; this file only says where those addresses are served.
 *
 * Order matters for redirects: a specific old path (/corporate/dcf) must come before a pattern that would also match it.
 */
export interface RouteAlias {
  /** The address people see, in its module namespace. */
  path: string;
  /** The page that serves it, which was also its old address. */
  page: string;
  /** Leave the old address alone (no redirect), when another alias already claims it. */
  noRedirect?: boolean;
}

export const ROUTE_ALIASES: RouteAlias[] = [
  // Menu addresses (modules.route, migrations 084 and 086), each served by the page that implements it. Listed first,
  // so canonical() and the redirects prefer them over the older addresses below.
  // Addresses introduced with the 13-domain menu (migration 093), first so canonical() and the redirects prefer them.
  { path: '/fpa/rolling-forecast', page: '/planning/forecasts' },
  { path: '/fpa/three-statement-model', page: '/corporate/projection' },
  { path: '/treasury/position', page: '/treasury/position', noRedirect: true },
  { path: '/treasury/forecast', page: '/treasury/forecast', noRedirect: true },
  { path: '/treasury/holdings', page: '/treasury/holdings', noRedirect: true },
  { path: '/treasury/exposure', page: '/treasury/exposure', noRedirect: true },
  { path: '/treasury/debt-covenants', page: '/treasury/covenants' },
  { path: '/data/mapping', page: '/accounts/account-mapping' },
  { path: '/data/reconciliation', page: '/accounts/reconciliation' },
  { path: '/accounting/projects', page: '/projects' },
  { path: '/accounting/payroll', page: '/payroll' },
  { path: '/reporting', page: '/reports' },
  { path: '/intelligence/financial-health', page: '/analysis/scores' },
  // Dashboard (/dashboard)
  { path: '/dashboard', page: '/overview' },
  { path: '/dashboard/overview', page: '/overview' },
  { path: '/dashboard/tasks', page: '/tasks' },
  { path: '/dashboard/notifications', page: '/notifications' },
  { path: '/dashboard/activity', page: '/activity' },
  // Data & Integrations (/data)
  { path: '/data', page: '/integrations' },
  { path: '/data/overview', page: '/integrations' },
  { path: '/data/statements', page: '/accounts/upload' },
  { path: '/data/pdf', page: '/integrations/pdf' },
  { path: '/data/zoho', page: '/integrations/zoho-books' },
  { path: '/data/tally', page: '/integrations/tally' },
  { path: '/data/sap', page: '/integrations/sap' },
  { path: '/data/sheets', page: '/integrations/google-sheets' },
  { path: '/data/power-bi', page: '/integrations/power-bi' },
  { path: '/data/market-data', page: '/integrations/market-data' },
  { path: '/data/quickbooks', page: '/integrations/quickbooks' },
  { path: '/data/xero', page: '/integrations/xero' },
  { path: '/data/import-history', page: '/integrations/import-history' },
  { path: '/data/validation', page: '/integrations/validation' },
  // Accounting (/accounting)
  { path: '/accounting', page: '/accounts/overview' },
  { path: '/accounting/overview', page: '/accounts/overview' },
  { path: '/accounting/chart', page: '/accounts/chart' },
  { path: '/accounting/ledger', page: '/accounts/ledger' },
  { path: '/accounting/journals', page: '/accounts/journals' },
  { path: '/accounting/journals/new', page: '/accounts/journals/new' },
  { path: '/accounting/journals/:id', page: '/accounts/journals/:id' },
  { path: '/accounting/journals/:id/edit', page: '/accounts/journals/:id/edit' },
  { path: '/accounting/trial-balance', page: '/accounts/trial-balance' },
  { path: '/accounting/payables', page: '/ledgers/ap' },
  { path: '/accounting/purchase-orders', page: '/purchasing' },
  { path: '/accounting/receivables', page: '/ledgers/ar' },
  { path: '/accounting/collections', page: '/collections' },
  { path: '/accounting/banking', page: '/banking' },
  { path: '/accounting/fixed-assets', page: '/assets' },
  { path: '/accounting/inventory', page: '/inventory' },
  { path: '/accounting/expenses', page: '/expenses' },
  { path: '/accounting/tax', page: '/tax' },
  { path: '/accounting/intercompany', page: '/consolidation' },
  { path: '/accounting/currency-revaluation', page: '/consolidation/revaluation' },
  { path: '/accounting/close', page: '/accounts/close' },
  { path: '/accounting/account-mapping', page: '/accounts/account-mapping' },
  { path: '/accounting/reconciliation', page: '/accounts/reconciliation' },
  { path: '/accounting/close-checklist', page: '/audit/close' },
  { path: '/accounting/recurring-journals', page: '/audit/recurring' },
  // Financial Statements (/financial-statements)
  { path: '/financial-statements', page: '/accounts/statements' },
  { path: '/financial-statements/overview', page: '/accounts/statements' },
  { path: '/financial-statements/consolidated', page: '/consolidation/statements' },
  // Financial Analysis (/analysis): /analysis/:view is served by its own page
  { path: '/analysis', page: '/analysis/overview' },
  // FP&A & Forecasting (/fpa)
  { path: '/fpa', page: '/planning/variance' },
  { path: '/fpa/budgets', page: '/planning/budgets' },
  { path: '/fpa/budgets/:id', page: '/planning/budgets/:id' },
  { path: '/fpa/forecasts', page: '/forecasting' },
  { path: '/fpa/planning', page: '/planning' },
  { path: '/fpa/scenarios', page: '/planning/scenarios' },
  // Treasury (/treasury): /treasury/:view is served by its own page
  { path: '/treasury/cash-flow-forecast', page: '/forecasting/cash' },
  // Corporate Finance (/corporate-finance)
  { path: '/corporate-finance/overview', page: '/corporate' },
  { path: '/corporate-finance/debt-financing', page: '/treasury/facilities' },
  { path: '/corporate-finance/debt-financing/:id', page: '/treasury/facilities/:id' },
  { path: '/corporate-finance/investment-analysis', page: '/corporate/portfolio' },
  // Investment Banking (/investment-banking)
  { path: '/investment-banking', page: '/deals' },
  // Risk & Compliance (/risk): /risk, /risk/credit and /risk/operational are pages
  { path: '/risk/financial', page: '/risk' },
  { path: '/risk/market', page: '/corporate/value-at-risk' },
  { path: '/risk/compliance', page: '/compliance' },
  { path: '/risk/audit', page: '/audit' },
  { path: '/risk/audit/:id', page: '/audit/:id' },
  { path: '/risk/anomalies', page: '/anomalies' },
  // Analytics & Intelligence (/intelligence): views come from the menu route (?view=, ?persona=)
  { path: '/intelligence', page: '/reports' },
  { path: '/intelligence/reports', page: '/reports' },
  { path: '/intelligence/assistant', page: '/copilot' },
  // Administration (/administration)
  { path: '/administration', page: '/admin/organisation' },
  { path: '/administration/clients', page: '/clients' },
  { path: '/administration/clients/:id', page: '/clients/:id' },
  { path: '/administration/support', page: '/support' },
  // Menu addresses served by a page at the same path. Listed so that no redirect ever leaves a menu address
  // (an older alias such as /finance/overview -> /analysis/overview would otherwise redirect the menu item away).
  { path: '/analysis/overview', page: '/analysis/overview', noRedirect: true },
  { path: '/analysis/statements', page: '/analysis/statements', noRedirect: true },
  { path: '/analysis/working-capital', page: '/analysis/working-capital', noRedirect: true },
  { path: '/analysis/ratios', page: '/analysis/ratios', noRedirect: true },
  { path: '/treasury', page: '/treasury', noRedirect: true },
  { path: '/risk', page: '/risk', noRedirect: true },
  { path: '/risk/credit', page: '/risk/credit', noRedirect: true },
  { path: '/risk/operational', page: '/risk/operational', noRedirect: true },
  { path: '/automation', page: '/automation', noRedirect: true },
  { path: '/integrations/files', page: '/integrations/files', noRedirect: true },

  // Older addresses, kept so bookmarks and links keep working.
  // Workspace
  { path: '/workspace/overview', page: '/overview' },
  { path: '/workspace/tasks', page: '/tasks' },
  { path: '/workspace/clients', page: '/clients' },
  { path: '/workspace/clients/:id', page: '/clients/:id' },
  { path: '/workspace/notifications', page: '/notifications' },
  { path: '/workspace/activity', page: '/activity' },
  { path: '/workspace/account', page: '/account' },
  { path: '/workspace/support', page: '/support' },

  // Accounts
  { path: '/accounts/payables', page: '/ledgers/ap' },
  { path: '/accounts/receivables', page: '/ledgers/ar' },
  { path: '/accounts/purchase-orders', page: '/purchasing' },
  { path: '/accounts/collections', page: '/collections' },
  { path: '/accounts/banking', page: '/banking' },
  { path: '/accounts/fixed-assets', page: '/assets' },
  { path: '/accounts/inventory', page: '/inventory' },
  { path: '/accounts/expenses', page: '/expenses' },
  { path: '/accounts/tax', page: '/tax' },
  { path: '/accounts/intercompany', page: '/consolidation' },
  { path: '/accounts/currency-revaluation', page: '/consolidation/revaluation' },
  { path: '/accounts/consolidated-statements', page: '/consolidation/statements' },
  { path: '/accounts/projects', page: '/projects' },
  { path: '/accounts/payroll', page: '/payroll' },
  { path: '/accounts/close-checklist', page: '/audit/close' },
  { path: '/accounts/recurring-journals', page: '/audit/recurring' },

  // Finance
  { path: '/finance/overview', page: '/analysis/overview' },
  { path: '/finance/analysis', page: '/analysis/statements' },
  { path: '/finance/ratios', page: '/analysis/ratios' },
  { path: '/finance/working-capital', page: '/analysis/working-capital' },
  { path: '/finance/fpa', page: '/planning/variance' },
  { path: '/finance/budgets', page: '/planning/budgets' },
  { path: '/finance/budgets/:id', page: '/planning/budgets/:id' },
  { path: '/finance/forecasts', page: '/forecasting' },
  { path: '/finance/forecast-versions', page: '/planning/forecasts' },
  { path: '/finance/scenarios', page: '/planning/scenarios' },
  { path: '/finance/planning', page: '/planning' },
  { path: '/finance/modelling', page: '/corporate/projection', noRedirect: true },
  { path: '/finance/cash-flow-forecast', page: '/forecasting/cash' },
  { path: '/finance/cash-forecast-13-weeks', page: '/treasury/forecast' },
  { path: '/finance/treasury', page: '/treasury/position' },
  { path: '/finance/treasury-investments', page: '/treasury/holdings' },
  { path: '/finance/fx-exposure', page: '/treasury/exposure' },

  // Corporate Finance
  { path: '/corporate-finance', page: '/corporate' },
  { path: '/corporate-finance/capital-structure', page: '/corporate/capital-structure' },
  { path: '/corporate-finance/capital-budgeting', page: '/corporate/capital-budget' },
  { path: '/corporate-finance/wacc', page: '/corporate/wacc' },
  { path: '/corporate-finance/investments', page: '/corporate/portfolio' },
  { path: '/corporate-finance/modelling', page: '/corporate/projection' },
  { path: '/corporate-finance/financing', page: '/treasury/facilities' },
  { path: '/corporate-finance/financing/:id', page: '/treasury/facilities/:id' },
  { path: '/corporate-finance/covenants', page: '/treasury/covenants' },

  // Investment Banking
  { path: '/investment-banking/due-diligence', page: '/deals/diligence' },
  { path: '/investment-banking/deals', page: '/deals' },
  { path: '/investment-banking/deals/:id', page: '/deals/:id' },
  { path: '/investment-banking/valuation', page: '/corporate/football-field' },
  { path: '/investment-banking/dcf', page: '/corporate/dcf' },
  { path: '/investment-banking/comparables', page: '/corporate/comps' },
  { path: '/investment-banking/precedents', page: '/corporate/precedents' },
  { path: '/investment-banking/lbo', page: '/corporate/lbo' },
  { path: '/investment-banking/merger', page: '/corporate/merger' },
  { path: '/investment-banking/pitchbooks', page: '/pitchbooks' },
  { path: '/investment-banking/pitchbooks/:id', page: '/pitchbooks/:id' },

  // Risk & Compliance
  { path: '/risk-compliance/financial-risk', page: '/risk' },
  { path: '/risk-compliance/credit-risk', page: '/risk/credit' },
  { path: '/risk-compliance/operational-risk', page: '/risk/operational' },
  { path: '/risk-compliance/market-risk', page: '/corporate/value-at-risk' },
  { path: '/risk-compliance/liquidity-risk', page: '/treasury/stress' },
  { path: '/risk-compliance/compliance', page: '/compliance' },
  { path: '/risk-compliance/regulatory', page: '/compliance' },
  { path: '/risk-compliance/audit', page: '/audit' },
  { path: '/risk-compliance/audit/:id', page: '/audit/:id' },
  { path: '/risk-compliance/anomalies', page: '/anomalies' },

  // Remaining corporate models, reached from the corporate overview; after the specific ones above.
  { path: '/corporate-finance/models/:kind', page: '/corporate/:kind' },

  // Analytics & Intelligence
  { path: '/analytics/reports', page: '/reports' },

  // Integrations & Data
  { path: '/integrations/statements', page: '/accounts/upload' },

  // Super Admin: the platform console, apart from every organisation's workspace.
  { path: '/super-admin', page: '/platform' },

  // AI Financial Copilot
  { path: '/ai-copilot', page: '/copilot' },

  // Administration
  { path: '/administration/:section', page: '/admin/:section' },
];
/** The address for an old page path, keeping any query string: '/deals?view=mna' becomes '/investment-banking/deals?view=mna'. */
export function canonical(href: string): string {
  const [path, query] = href.split('?');
  for (const a of ROUTE_ALIASES) {
    const params = match(a.page, path);
    if (params) return `${fill(a.path, params)}${query ? `?${query}` : ''}`;
  }
  return href;
}

function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/');
  const s = path.split('/');
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = s[i];
    else if (p[i] !== s[i]) return null;
  }
  return params;
}

function fill(pattern: string, params: Record<string, string>) {
  return pattern.split('/').map((part) => (part.startsWith(':') ? params[part.slice(1)] : part)).join('/');
}


/**
 * Redirects from a page's own path to its menu address, so the menu and breadcrumbs know where the person is. One per
 * page (the first alias wins), never from a path that is itself an address, and never for an alias carrying a query.
 */
export function redirectRules() {
  const addresses = new Set(ROUTE_ALIASES.map((a) => a.path));
  const seen = new Set<string>();
  const rules: { source: string; destination: string; permanent: false }[] = [];
  for (const a of ROUTE_ALIASES) {
    if (a.noRedirect || a.page.includes('?') || a.page === a.path || addresses.has(a.page) || seen.has(a.page)) continue;
    seen.add(a.page);
    rules.push({ source: a.page, destination: a.path, permanent: false });
  }
  return rules;
}
