/**
 * Short forms of figures for chart axes, KPI headlines and tooltips. Formatting only: nothing is calculated here, and a
 * missing figure is never shown as zero.
 *
 * Indian rupees use the Indian system (₹950, ₹12.5K, ₹4.2L, ₹2.45Cr, ₹1,250Cr); other currencies use the locale's own
 * compact notation with the currency symbol ($12.5K, $3.4M, €1.2B).
 */
import { currencySymbol } from './financial-format';

export type ChartUnit = 'money' | 'percent' | 'ratio' | 'days' | 'count';

const trim = (n: number, digits: number) => n.toFixed(digits).replace(/\.?0+$/, '');

/**
 * A figure from the API as a chart value: a number, or null when there is none. Number(null) is 0, which would draw a
 * missing figure as a real zero; every chart series converts through this instead.
 */
export const chartValue = (v: unknown): number | null =>
  v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v);

/** True when amounts in this currency and locale are read in lakhs and crores. */
export const usesIndianSystem = (currency?: string | null, locale?: string | null) => currency === 'INR' || /-IN$/i.test(locale ?? '');

/** An amount in short form: ₹2.45Cr, ₹4.2L, ₹12.5K or $3.4M. `digits` is the most decimals kept (trailing zeros dropped). */
export function compactAmount(value: number | string | null | undefined, opts: { currency?: string | null; locale?: string | null; digits?: number; symbol?: boolean } = {}): string {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const digits = opts.digits ?? 2;
  const symbol = opts.symbol === false ? '' : currencySymbol(opts.currency ?? undefined, opts.locale ?? undefined);
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (usesIndianSystem(opts.currency, opts.locale)) {
    const [div, suffix] = a >= 1e7 ? [1e7, 'Cr'] : a >= 1e5 ? [1e5, 'L'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
    const body = div === 1e7 && a >= 1e10
      ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(a / div)
      : trim(a / div, div === 1 ? Math.min(digits, 2) : digits);
    return `${sign}${symbol}${body}${suffix}`;
  }
  const body = new Intl.NumberFormat(opts.locale ?? 'en', { notation: 'compact', maximumFractionDigits: digits }).format(a);
  return `${sign}${symbol}${body}`;
}

/**
 * A headline amount for KPI cards and labels, as a finance reader writes it: ₹1,50,000 below a lakh, then ₹15.50 L and
 * ₹5.69 Cr with two decimals; $3.40M elsewhere. With `accounting`, a negative is bracketed around the whole amount,
 * symbol inside: (₹5.69 Cr). The underlying figure is never changed, only written.
 */
export function headlineAmount(value: number | string | null | undefined, opts: { currency?: string | null; locale?: string | null; accounting?: boolean } = {}): string {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const a = Math.abs(n);
  const symbol = currencySymbol(opts.currency ?? undefined, opts.locale ?? undefined);
  let body: string;
  if (usesIndianSystem(opts.currency, opts.locale)) {
    body = a >= 1e7 ? `${symbol}${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(a / 1e7)} Cr`
      : a >= 1e5 ? `${symbol}${(a / 1e5).toFixed(2)} L`
      : `${symbol}${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(a)}`;
  } else {
    body = a >= 1e6
      ? `${symbol}${new Intl.NumberFormat(opts.locale ?? 'en', { notation: 'compact', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(a)}`
      : `${symbol}${new Intl.NumberFormat(opts.locale ?? 'en', { maximumFractionDigits: 0 }).format(a)}`;
  }
  if (n >= 0) return body;
  return opts.accounting ? `(${body})` : `-${body}`;
}

/**
 * The vertical range a sparkline draws its figures in. Stretching the figures' own min and max to the full height would
 * draw a 2% drift as a cliff, so the range is at least a tenth of the figures' size, centred on them: a small change
 * looks small, a flat series sits mid-height, and a real swing still fills the card.
 */
export function sparkScale(values: number[]): { lo: number; hi: number } {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const size = Math.max(Math.abs(lo), Math.abs(hi));
  const floor = size * 0.1 || 1;
  if (hi - lo >= floor) return { lo, hi };
  const mid = (hi + lo) / 2;
  return { lo: mid - floor / 2, hi: mid + floor / 2 };
}

/** A figure in its unit, short enough for an axis: 29.5%, 1.42x, 45 days, 1.2K. */
export function compactUnit(value: number | null | undefined, unit: ChartUnit, opts: { currency?: string | null; locale?: string | null; digits?: number } = {}): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  switch (unit) {
    case 'money': return compactAmount(value, opts);
    case 'percent': return `${trim(value, opts.digits ?? 1)}%`;
    case 'ratio': return `${trim(value, opts.digits ?? 2)}x`;
    case 'days': return `${trim(value, 0)} days`;
    default: return new Intl.NumberFormat(opts.locale ?? 'en', { notation: 'compact', maximumFractionDigits: opts.digits ?? 1 }).format(value);
  }
}

/**
 * The change between two figures for a tooltip or card: the absolute difference in the figure's unit and, for amounts
 * and counts, the change as a percentage of the earlier figure. Percentages and ratios change in points, never as a
 * percentage of a percentage. No change is worked out against a missing or zero earlier figure.
 */
export function change(current: number | null | undefined, previous: number | null | undefined, unit: ChartUnit) {
  if (current === null || current === undefined || previous === null || previous === undefined) return null;
  const diff = current - previous;
  const pct = (unit === 'money' || unit === 'count' || unit === 'days') && previous !== 0 ? (diff / Math.abs(previous)) * 100 : null;
  return { diff, pct };
}

/** "+₹5L (+12.5%)", "−1.2 pp", "+0.15x": a change written for people, sign always shown. */
export function describeChange(c: { diff: number; pct: number | null } | null, unit: ChartUnit, opts: { currency?: string | null; locale?: string | null } = {}): string {
  if (!c) return '';
  const plus = c.diff > 0 ? '+' : c.diff < 0 ? '−' : '±';
  const abs = Math.abs(c.diff);
  const body = unit === 'percent' ? `${trim(abs, 2)} pp` : unit === 'ratio' ? `${trim(abs, 2)}x` : unit === 'days' ? `${trim(abs, 0)} days` : unit === 'money' ? compactAmount(abs, opts) : trim(abs, 2);
  const pct = c.pct === null ? '' : ` (${c.pct > 0 ? '+' : c.pct < 0 ? '−' : ''}${trim(Math.abs(c.pct), 2)}%)`;
  return `${plus}${body}${pct}`;
}

/**
 * Period headings as people read them: an ISO month end becomes "Apr 2025", a financial year range "FY2021-22".
 * Anything else is kept as written, so a heading the API already words well is never changed.
 */
export function periodLabel(label: string): string {
  const iso = label.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (iso) return `${new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, 1)).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${iso[1]}`;
  const fy = label.match(/^(?:FY\s*)?(\d{4})\s*[-–/]\s*(\d{2}|\d{4})$/i);
  if (fy) return `FY${fy[1]}-${fy[2].slice(-2)}`;
  return label;
}

export function downloadBlob(blob: Blob, file: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileName = (s: string) => (s || 'chart').replace(/[^\w\s.-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'chart';

// ------------------------------------------------------------------------------------------------ the formatting API
// The names the design standard uses, over the one implementation above, so every module formats the same way.

type MoneyOpts = { currency?: string | null; locale?: string | null };

/** An exact amount with its symbol, grouped for the currency: ₹1,50,000.00, $150,000.00. */
export function formatCurrency(value: number | string | null | undefined, opts: MoneyOpts & { decimals?: number } = {}): string {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const symbol = currencySymbol(opts.currency ?? undefined, opts.locale ?? undefined);
  const digits = opts.decimals ?? 2;
  const body = new Intl.NumberFormat(usesIndianSystem(opts.currency, opts.locale) ? 'en-IN' : opts.locale ?? 'en', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(n));
  return `${n < 0 ? '-' : ''}${symbol}${body}`;
}

/** A number in Indian grouping, without a symbol: 1,50,00,000. */
export const formatIndianNumber = (value: number | null | undefined, decimals = 0) =>
  value === null || value === undefined || Number.isNaN(value) ? '—' : new Intl.NumberFormat('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);

/** 12.50% (a figure already in percent). */
export const formatPercentage = (value: number | null | undefined, decimals = 2) =>
  value === null || value === undefined || Number.isNaN(value) ? '—' : `${value.toFixed(decimals)}%`;

/** 2.45x. */
export const formatRatio = (value: number | null | undefined, decimals = 2) =>
  value === null || value === undefined || Number.isNaN(value) ? '—' : `${value.toFixed(decimals)}x`;

/** A period as people read it: "Apr 2025", "FY2021-22". */
export const formatFinancialPeriod = periodLabel;

/** A balance in accounting form: a negative bracketed with its symbol inside, (₹5.69 Cr). */
export const formatNegativeBalance = (value: number | string | null | undefined, opts: MoneyOpts = {}) => headlineAmount(value, { ...opts, accounting: true });

/** A short amount for axes and tight spaces: ₹4.2L, ₹2.5Cr, $3.4M. */
export const formatCompactValue = (value: number | string | null | undefined, opts: MoneyOpts & { digits?: number } = {}) => compactAmount(value, { digits: 1, ...opts });
