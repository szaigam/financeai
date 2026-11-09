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
