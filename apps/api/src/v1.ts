/**
 * The versioned API: /api/v1/... reaches the same controllers as /api/..., under the platform's canonical resource names,
 * and every v1 answer comes in one envelope:
 *
 *   { success, data, metadata: { apiVersion, requestId, companyId, currency, pagination }, errors: [{ code, message, details }], warnings }
 *
 * The unversioned /api stays exactly as it was, so nothing that uses it changes. Authentication, permissions, tenant
 * isolation, validation and audit are the controllers' own: v1 only renames and wraps, it adds no second path to the data.
 */
interface Alias { from: string; to: string; method?: string; query?: Record<string, string> }

/** Canonical names (Prompt 3, section 3) and the routes that serve them. Longest match first. */
export const V1_ALIASES: Alias[] = [
  { from: '/companies', to: '/clients', method: 'GET' },
  { from: '/companies', to: '/entities' },
  { from: '/chart-of-accounts', to: '/accounts' },
  { from: '/trial-balance', to: '/reports/trial-balance' },
  { from: '/general-ledger', to: '/ledger' },
  { from: '/journal-entries', to: '/journals' },
  { from: '/financial-statements', to: '/reports' },
  { from: '/financial-analysis', to: '/analysis/statements' },
  { from: '/financial-ratios', to: '/analysis/ratios' },
  { from: '/financial-metrics', to: '/formulas/metrics' },
  { from: '/working-capital', to: '/analysis/working-capital' },
  { from: '/cash-flow', to: '/reports/cash-flow' },
  { from: '/budgets', to: '/planning/versions', method: 'GET', query: { kind: 'BUDGET' } },
  { from: '/forecasts', to: '/planning/versions', method: 'GET', query: { kind: 'FORECAST' } },
  { from: '/scenarios', to: '/planning/scenarios' },
  { from: '/valuation', to: '/corporate/valuation-summary', method: 'GET' },
  { from: '/integrations', to: '/connections' },
  { from: '/reconciliation', to: '/data-quality/reconciliation', method: 'GET' },
  { from: '/data-validation', to: '/data-quality/validation', method: 'GET' },
  { from: '/source-conflicts', to: '/data-quality/source-conflicts' },
  { from: '/import-history', to: '/data-quality/imports', method: 'GET' },
  { from: '/reports', to: '/report-builder' },
];

/** /api/v1/<path> → /api/<served path>, keeping the query string; an unaliased path keeps its own name. */
export function resolveV1(method: string, url: string): string {
  const [path, search = ''] = url.split('?');
  const rest = path.slice('/api/v1'.length) || '/';
  const alias = V1_ALIASES.filter((a) => (rest === a.from || rest.startsWith(`${a.from}/`)) && (!a.method || a.method === method))
    .sort((a, b) => b.from.length - a.from.length)[0];
  const served = alias ? alias.to + rest.slice(alias.from.length) : rest;
  const query = new URLSearchParams(search);
  for (const [k, v] of Object.entries(alias?.query ?? {})) if (!query.has(k)) query.set(k, v);
  const qs = query.toString();
  return `/api${served === '/' ? '' : served}${qs ? `?${qs}` : ''}`;
}

const ERROR_CODES: Record<number, string> = {
  400: 'INVALID_REQUEST', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT',
  413: 'TOO_LARGE', 422: 'UNPROCESSABLE', 429: 'RATE_LIMITED', 503: 'UNAVAILABLE',
};

/** The envelope for one v1 answer. */
export function envelope(status: number, body: any, req: { query: Record<string, any>; body?: any; requestId: string }) {
  const ok = status < 400;
  const data = ok ? body ?? null : null;
  const companyId = String(req.query.entityId ?? req.body?.entityId ?? (data && typeof data === 'object' && !Array.isArray(data) ? data.entityId ?? data.entity_id ?? '' : '')) || null;
  const currency = data && typeof data === 'object' && !Array.isArray(data) ? data.currency ?? data.entity?.functional_currency ?? null : null;
  const pagination = data && typeof data === 'object' && !Array.isArray(data) && typeof data.total === 'number'
    ? { total: data.total, limit: req.query.limit ? Number(req.query.limit) : null, offset: req.query.offset ? Number(req.query.offset) : 0 }
    : null;
  const message = body?.message;
  const errors = ok ? [] : [{
    code: String(body?.code ?? ERROR_CODES[status] ?? (status >= 500 ? 'SERVER_ERROR' : 'ERROR')),
    message: Array.isArray(message) ? message.join('; ') : String(message ?? 'The request failed.'),
    details: Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => !['statusCode', 'message', 'code', 'error'].includes(k))),
  }];
  const warnings = ok && data && typeof data === 'object' && Array.isArray(data.warnings) ? data.warnings : [];
  return { success: ok, data, metadata: { apiVersion: 'v1', requestId: req.requestId, companyId, currency, pagination }, errors, warnings };
}
