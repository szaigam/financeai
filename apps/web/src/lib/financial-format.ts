'use client';

import { useCallback, useMemo } from 'react';
import { formatMoney } from './api';
import { useWorkspace } from './context';

/**
 * One way to show every financial figure. Amounts follow the company's reporting scale (units to billions, with
 * lakhs and crores, from the reporting_scales table), and ratios follow their unit. Formatting only: no figure is
 * calculated here, and a missing figure is never shown as zero.
 */
export interface Scale { code: string; label: string; divisor: string; suffix: string }
export type Unit = 'CURRENCY' | 'PERCENT' | 'TIMES' | 'DAYS' | 'PER_SHARE' | 'COUNT';

export const NOT_AVAILABLE = 'Not available';
const UNITS: Scale = { code: 'UNITS', label: 'Units', divisor: '1', suffix: '' };

const isMissing = (v: unknown): v is null | undefined | '' => v === null || v === undefined || v === '';

/** An amount in a scale: exact (decimal string, every digit kept) in units, else divided and given the scale suffix. */
export function formatAmount(
  value: string | number | null | undefined,
  opts: { locale?: string; minorUnits?: number; scale?: Scale; currency?: string; signed?: boolean } = {},
): string {
  if (isMissing(value)) return NOT_AVAILABLE;
  const scale = opts.scale ?? UNITS;
  const prefix = opts.currency ? `${opts.currency} ` : '';
  const text = String(value);
  if (scale.divisor === '1') {
    const body = formatMoney(text, { locale: opts.locale, minorUnits: opts.minorUnits });
    return opts.signed && !text.startsWith('-') && Number(text) !== 0 ? `${prefix}+${body}` : `${prefix}${body}`;
  }
  const n = Number(text) / Number(scale.divisor);
  const body = new Intl.NumberFormat(opts.locale ?? 'en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));
  const sign = n < 0 ? '(' : opts.signed && n > 0 ? '+' : '';
  return `${prefix}${sign}${body}${n < 0 ? ')' : ''} ${scale.suffix}`.trimEnd();
}

/** A ratio or measure in its unit: 53.96%, 12.07x, 55.21 days. */
export function formatUnit(value: string | number | null | undefined, unit: Unit | string, opts: { locale?: string; digits?: number; currency?: string } = {}): string {
  if (isMissing(value)) return NOT_AVAILABLE;
  const n = Number(value);
  const digits = opts.digits ?? (unit === 'PER_SHARE' ? 4 : unit === 'COUNT' ? 0 : 2);
  const body = new Intl.NumberFormat(opts.locale ?? 'en', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  switch (unit) {
    case 'PERCENT': return `${body}%`;
    case 'TIMES': return `${body}x`;
    case 'DAYS': return `${body} days`;
    case 'PER_SHARE': return opts.currency ? `${opts.currency} ${body}` : body;
    default: return body;
  }
}

/** Formatting bound to the selected company: its currency, minor units, reporting scale and the person's locale. */
export function useFinancialFormat() {
  const { entity, user, reportingScales } = useWorkspace();
  const scale = useMemo<Scale>(
    () => reportingScales?.find((s) => s.code === (entity.reporting_scale ?? 'UNITS')) ?? UNITS,
    [reportingScales, entity.reporting_scale],
  );
  const locale = user.locale;
  const amount = useCallback(
    (v: string | number | null | undefined, o: { scaled?: boolean; currency?: boolean; signed?: boolean } = {}) =>
      formatAmount(v, { locale, minorUnits: entity.minor_units, scale: o.scaled === false ? UNITS : scale, currency: o.currency ? entity.functional_currency : undefined, signed: o.signed }),
    [locale, entity.minor_units, entity.functional_currency, scale],
  );
  const unit = useCallback(
    (v: string | number | null | undefined, u: Unit | string, digits?: number) => formatUnit(v, u, { locale, digits, currency: entity.functional_currency }),
    [locale, entity.functional_currency],
  );
  /** For chart axes and table headers: "INR lakhs", or the currency alone in units. */
  const scaleNote = scale.code === 'UNITS' ? entity.functional_currency : `${entity.functional_currency} ${scale.label.toLowerCase()}`;
  return { scale, amount, unit, scaleNote, currency: entity.functional_currency };
}

/** The symbol a locale uses for an ISO currency (₹, $, €, or the code itself), from the browser's own data. */
export function currencySymbol(code: string | null | undefined, locale?: string): string {
  if (!code) return '';
  try {
    const part = new Intl.NumberFormat(locale ?? 'en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0)
      .find((p) => p.type === 'currency');
    return part?.value ?? code;
  } catch {
    return code;
  }
}
