export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: any) {
    super(message);
  }
}

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? 'GET',
    headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    signal: init?.signal,
    credentials: 'same-origin',
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // A proxy error page is not JSON; the status still tells the story.
  }
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.location.assign('/login?expired=1');
  }
  if (!res.ok) {
    const nested = body?.message;
    const message = typeof nested === 'string' ? nested : nested?.message ?? 'The request could not be completed.';
    throw new ApiError(res.status, message, typeof nested === 'object' ? nested : body);
  }
  return body as T;
}

/** The saved rate on or before a date, or null. Callers leave the rate empty when there is none. */
export async function savedRate(from: string, to: string, date: string): Promise<string | null> {
  const row = await api(`/exchange-rates/lookup?from=${from}&to=${to}&date=${date}`);
  return row ? String(Number(row.rate)) : null;
}

/** Decimal strings are formatted without passing through a JS number, so large values keep every digit. */
export function formatMoney(value: string | null | undefined, opts: { locale?: string; minorUnits?: number } = {}): string {
  if (value === null || value === undefined) return '—';
  const digits = opts.minorUnits ?? 2;
  const formatter = new Intl.NumberFormat(opts.locale ?? 'en', {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
  const negative = value.startsWith('-');
  const text = formatter.format((negative ? value.slice(1) : value) as unknown as number);
  return negative ? `(${text})` : text;
}

export function formatDate(date: string | null | undefined, locale = 'en', timeZone = 'UTC'): string {
  if (!date) return '—';
  const isDateOnly = date.length === 10;
  const parsed = new Date(isDateOnly ? `${date}T00:00:00Z` : `${date.replace(' ', 'T')}Z`);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    ...(isDateOnly ? { timeZone: 'UTC' } : { timeStyle: 'short', timeZone }),
  }).format(parsed);
}

export const humanize = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
