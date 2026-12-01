'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  HelpCircle,
  Minus,
  type LucideIcon,
  BarChart3,
  Calendar,
  ChevronDown,
} from 'lucide-react';
import { FinancialDataQualityIndicator, type FinancialDataQualityState } from './financial-data-quality-indicator';
import { currencySymbol } from '@/lib/financial-format';
import { headlineAmount, sparkScale, usesIndianSystem } from '@/lib/chart-format';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS, SERIES_PALETTE } from '@/lib/chart-theme';

export interface FinancialKpiCardProps {
  id: string;
  title: string;
  icon?: LucideIcon;
  currency?: string;
  unit?: string;
  value: number | string | null;
  previousValue?: number | string | null;
  /** The change from the previous value, as the engine worked it out; the card never subtracts. */
  change?: number | string | null;
  changePct?: number | string | null;
  varianceDirection?: 'up' | 'down' | 'flat' | 'none';
  sparkline?: (number | null)[];
  sparklineLabels?: string[];
  comparativeLabel?: string;
  status?: string;
  statusColor?: string;
  formula?: string;
  explanation?: string;
  sourceAccounts?: string[];
  isLowerBetter?: boolean;
  /** What a negative figure means, shown under the value ("Net cash position" for net debt below zero). */
  negativeLabel?: string;
  qualityState?: FinancialDataQualityState;
  qualityReason?: string;
  isSelected?: boolean;
  onClick?: () => void;
  onShowFormula?: () => void;
  accentColor?: string;
  accentTheme?: 'blue' | 'amber' | 'purple' | 'emerald' | 'violet' | 'orange';
  className?: string;
}

export const THEME_COLOR_MAP: Record<string, { color: string; borderHover: string; glow: string; iconBg: string }> = {
  blue: { color: CHART_TOKENS.accent, borderHover: 'hover:border-blue-300', glow: 'hover:shadow-blue-50/50', iconBg: 'bg-blue-50 text-blue-600' },
  amber: { color: CHART_TOKENS.warning, borderHover: 'hover:border-amber-300', glow: 'hover:shadow-amber-50/50', iconBg: 'bg-amber-50 text-amber-700' },
  purple: { color: SERIES_PALETTE[2], borderHover: 'hover:border-purple-300', glow: 'hover:shadow-purple-50/50', iconBg: 'bg-purple-50 text-purple-600' },
  emerald: { color: CHART_TOKENS.positive, borderHover: 'hover:border-emerald-300', glow: 'hover:shadow-emerald-50/50', iconBg: 'bg-emerald-50 text-emerald-700' },
  violet: { color: CHART_TOKENS.navy, borderHover: 'hover:border-slate-400', glow: 'hover:shadow-slate-50/50', iconBg: 'bg-slate-100 text-navy' },
  orange: { color: CHART_TOKENS.warning, borderHover: 'hover:border-orange-300', glow: 'hover:shadow-orange-50/50', iconBg: 'bg-orange-50 text-orange-600' },
};


/**
 * The KPI sparkline (FinancialSparkline): the figure's shape over recent periods, 50–60px tall. No date labels under it,
 * which would crowd; hovering shows the period and its exact figure, and the latest figure is marked. Drawn at the real
 * pixel width (measured), so points stay round at any card width. A missing period is a gap, never a zero; fewer than
 * two figures draw nothing.
 */
export function TrendAreaSparkline({
  values,
  labels,
  color = CHART_TOKENS.accent,
  height = 56,
  format,
}: {
  values: (number | null)[];
  labels?: string[];
  color?: string;
  height?: number;
  /** Writes a figure for the hover label; plain numbers when left out. */
  format?: (v: number) => string;
}) {
  const gradId = useId().replace(/:/g, '');
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    observer.observe(host.current);
    return () => observer.disconnect();
    // The element exists only once there are two figures to draw.
  }, [values?.length]);

  const series = (values ?? []).map((v, i) => ({ i, v: v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v), label: labels?.[i] ?? '' }));
  const known = series.filter((p): p is { i: number; v: number; label: string } => p.v !== null);
  if (known.length < 2) return null;

  const padX = 5;
  const padY = 6;
  const w = Math.max(width, 40);
  const { lo: min, hi: max } = sparkScale(known.map((p) => p.v));
  const range = max - min;
  const x = (i: number) => padX + (series.length > 1 ? (i / (series.length - 1)) * (w - padX * 2) : (w - padX * 2) / 2);
  const y = (v: number) => padY + (1 - (v - min) / range) * (height - padY * 2);
  // A zero line when the figures cross zero, so a negative balance reads apart from a falling positive one.
  const zero = min < 0 && max > 0 ? y(0) : null;

  // One smooth path per unbroken run of figures (monotone-ish cubic: control points level with each end).
  const runs: { i: number; v: number }[][] = [];
  series.forEach((p, k) => { if (p.v === null) return; if (k === 0 || series[k - 1].v === null) runs.push([]); runs[runs.length - 1].push({ i: p.i, v: p.v }); });
  const path = (run: { i: number; v: number }[]) => run.map((p, k) => {
    if (!k) return `M${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`;
    const a = run[k - 1];
    const dx = (x(p.i) - x(a.i)) * 0.42;
    return `C${(x(a.i) + dx).toFixed(1)},${y(a.v).toFixed(1)} ${(x(p.i) - dx).toFixed(1)},${y(p.v).toFixed(1)} ${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`;
  }).join(' ');
  const last = known[known.length - 1];
  const shown = hover === null ? null : series[hover]?.v === null ? null : series[hover];
  const write = (v: number) => (format ? format(v) : v.toLocaleString(undefined, { maximumFractionDigits: 2 }));

  return (
    <div ref={host} className="relative w-full select-none" style={{ height }}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const k = Math.round(((e.clientX - r.left - padX) / Math.max(1, r.width - padX * 2)) * (series.length - 1));
        setHover(Math.max(0, Math.min(series.length - 1, k)));
      }}
      onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={w} height={height} className="block overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.16" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {zero !== null && <line x1={padX} x2={w - padX} y1={zero} y2={zero} stroke={CHART_TOKENS.axis} strokeDasharray="3 3" />}
          {runs.filter((r) => r.length > 1).map((r, k) => (
            <path key={`a${k}`} d={`${path(r)} L${x(r[r.length - 1].i).toFixed(1)},${height} L${x(r[0].i).toFixed(1)},${height} Z`} fill={`url(#${gradId})`} />
          ))}
          {runs.map((r, k) => <path key={`l${k}`} d={path(r)} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />)}
          <circle cx={x(last.i)} cy={y(last.v)} r={3.5} fill={color} stroke="#fff" strokeWidth={1.5} />
          {shown && (
            <>
              <line x1={x(shown.i)} x2={x(shown.i)} y1={0} y2={height} stroke={CHART_TOKENS.axis} />
              <circle cx={x(shown.i)} cy={y(shown.v!)} r={3.5} fill="#fff" stroke={color} strokeWidth={2} />
            </>
          )}
        </svg>
      )}
      {shown && (
        <div className="pointer-events-none absolute -top-7 z-10 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] shadow-sm tabular"
          style={x(shown.i) > w / 2 ? { right: Math.max(0, w - x(shown.i) - 8) } : { left: Math.max(0, x(shown.i) - 8) }}>
          <span className="text-ink-2">{shown.label ? `${shown.label}: ` : ''}</span><span className="font-semibold text-ink">{write(shown.v!)}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Reusable Key Metrics Header matching the executive overview style.
 */
export function KeyMetricsHeader({
  title = 'Key Metrics Overview',
  subtitle = 'Performance trends across key financial areas',
  periodLabel = 'Last 6 Months',
  onPeriodChange,
  actions,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  periodLabel?: string;
  onPeriodChange?: (label: string) => void;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 mb-4 ${className}`}>
      <div className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 shadow-2xs">
          <BarChart3 size={20} />
        </div>
        <div>
          <h2 className="text-[17px] font-bold text-slate-900 tracking-tight">{title}</h2>
          <p className="text-[12px] text-slate-500">{subtitle}</p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {actions}
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-700 shadow-2xs">
          <Calendar size={14} className="text-slate-400" />
          <span>{periodLabel}</span>
          <ChevronDown size={13} className="text-slate-400 ml-1" />
        </div>
      </div>
    </div>
  );
}

export function FinancialKpiCard({
  id,
  title,
  icon: Icon = BarChart3,
  currency,
  unit,
  value,
  previousValue,
  change,
  changePct,
  varianceDirection,
  sparkline = [],
  sparklineLabels,
  comparativeLabel,
  status,
  statusColor,
  formula,
  explanation,
  sourceAccounts = [],
  isLowerBetter = false,
  negativeLabel,
  qualityState = 'ACTUAL',
  qualityReason,
  isSelected = false,
  onClick,
  onShowFormula,
  accentColor,
  accentTheme,
  className = '',
}: FinancialKpiCardProps) {
  const { user } = useWorkspace();
  const locale = user.locale;
  // Theme styling
  const theme = accentTheme && THEME_COLOR_MAP[accentTheme] ? THEME_COLOR_MAP[accentTheme] : null;
  const resolvedColor = accentColor || theme?.color || CHART_TOKENS.accent;
  const resolvedIconBg = theme?.iconBg || 'bg-accent-soft text-accent';
  const resolvedBorderHover = theme?.borderHover || 'hover:border-blue-300';
  const resolvedGlow = theme?.glow || 'hover:shadow-md';

  // Determine formatted number
  const numVal =
    typeof value === 'number'
      ? value
      : value !== null && value !== undefined && value !== ''
      ? Number(String(value).replace(/,/g, ''))
      : null;
  const isNull = numVal === null || isNaN(numVal);

  const isPercentUnit = unit === '%' || unit === 'PERCENT';
  const exactNum = isNull ? '—' : Math.abs(numVal).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const isNegative = numVal !== null && numVal < 0;
  // An amount reads as finance writes it: ₹1,50,000, ₹15.50 L, ₹5.69 Cr, and a negative bracketed with its symbol inside,
  // (₹5.69 Cr). Percentages and ratios stay exact in their unit. The exact signed figure is in the title.
  const displayValue = isNull ? '—' : currency ? headlineAmount(numVal, { currency, locale, accounting: true }) : isNegative ? `(${exactNum})` : exactNum;
  const exactAmount = (n: number) => `${n < 0 ? '-' : ''}${currency ? currencySymbol(currency, locale) : ''}${Math.abs(n).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${unit && !currency ? ` ${unit}` : ''}`;

  // Prior formatted
  const priorNum =
    typeof previousValue === 'number'
      ? previousValue
      : previousValue !== null && previousValue !== undefined && previousValue !== ''
      ? Number(String(previousValue).replace(/,/g, ''))
      : null;

  // Absolute difference & delta formatting
  const absDiff = change === null || change === undefined || change === '' ? null : Number(change);
  const currSymbol = currencySymbol(currency);
  const formattedAbsDiff =
    absDiff !== null
      ? currency && Math.abs(absDiff) >= (usesIndianSystem(currency, locale) ? 1e5 : 1e6)
        ? headlineAmount(Math.abs(absDiff), { currency, locale })
        : `${currSymbol ? currSymbol : ''}${Math.abs(absDiff).toLocaleString(locale, {
          minimumFractionDigits: 2,
          // A small ratio change (1.132 → 1.130) would round to 0.00 and contradict "Decreased"; show enough digits.
          maximumFractionDigits: absDiff !== 0 && Math.abs(absDiff) < 0.01 ? 4 : 2,
        })}${unit && !currSymbol ? (isPercentUnit ? ' pp' : ` ${unit}`) : ''}`
      : null;

  // Variance direction and favorable coloring
  const numChange =
    typeof changePct === 'number'
      ? changePct
      : changePct
      ? Number(String(changePct).replace(/%/g, ''))
      : null;
  const dir =
    varianceDirection ||
    (numChange !== null ? (numChange > 0 ? 'up' : numChange < 0 ? 'down' : 'flat') : 'none');

  const isFavourable =
    dir === 'none' || dir === 'flat'
      ? null
      : isLowerBetter
      ? dir === 'down'
      : dir === 'up';
  // The trend line carries the same verdict as the badge: green when the move is good for this metric, red when bad.
  const sparkColor = isFavourable === true ? CHART_TOKENS.positive : isFavourable === false ? CHART_TOKENS.negative : resolvedColor;

  return (
    <div
      onClick={onClick}
      className={`group relative flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-xs transition-all duration-200 cursor-pointer ${
        isSelected
          ? 'border-accent ring-2 ring-accent/20 bg-accent-soft/30 shadow-sm'
          : `border-slate-200/90 ${resolvedBorderHover} ${resolvedGlow}`
      } ${className}`}
    >
      <div>
        {/* Top Header: Icon + Metric Title on Left, Change Badge Pill on Right */}
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 ${resolvedIconBg}`}
            >
              <Icon size={14} style={{ color: resolvedColor }} />
            </span>
            <span className="text-[13px] font-medium text-ink-2 truncate" title={title}>
              {title}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {numChange !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  isFavourable === true
                    ? 'bg-positive-soft text-positive'
                    : isFavourable === false
                    ? 'bg-negative-soft text-negative'
                    : 'bg-subtle text-ink-2'
                }`}
                title={isLowerBetter ? 'A fall in this figure is favourable.' : undefined}
              >
                {dir === 'up' && <ArrowUpRight size={12} strokeWidth={2.5} />}
                {dir === 'down' && <ArrowDownRight size={12} strokeWidth={2.5} />}
                {dir === 'flat' && <Minus size={12} />}
                <span className="tabular">
                  {isPercentUnit && absDiff !== null
                    ? `${absDiff >= 0 ? '+' : '−'}${Math.abs(absDiff).toFixed(2)} pp`
                    : `${numChange >= 0 ? '+' : '−'}${Math.abs(numChange).toFixed(1)}%`}
                </span>
              </span>
            ) : status ? (
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  statusColor || 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                {status}
              </span>
            ) : null}
          </div>
        </div>

        {/* Primary value: one string, written as finance writes it; a negative amount is bracketed with its symbol inside, (₹5.69 Cr). */}
        <div className="my-2 flex items-baseline gap-1.5 min-w-0 overflow-hidden tabular"
          title={isNull ? undefined : `${title}: ${exactAmount(numVal)}${priorNum !== null && !isNaN(priorNum) ? `\nPrevious period: ${exactAmount(priorNum)}` : ''}${formula ? `\nFormula: ${formula}` : ''}`}>
          {/* A negative figure keeps its sign and brackets; its colour says whether that is good for this metric. */}
          <span className={`text-[26px] leading-tight font-semibold tracking-tight truncate ${isNegative ? (isLowerBetter ? 'text-positive' : 'text-negative') : 'text-ink'}`}>
            {displayValue}
          </span>
          {unit && !currency && (
            <span className="text-[13px] font-medium text-ink-2 whitespace-nowrap shrink-0">
              {unit}
            </span>
          )}
        </div>
        {isNegative && negativeLabel && <p className="-mt-1 mb-1 text-[12px] text-ink-2">{negativeLabel}</p>}

        {/* Middle Area Chart with Gradient, Node Dots and Month Labels */}
        <div className="my-1">
          <TrendAreaSparkline
            values={sparkline}
            labels={sparklineLabels}
            color={sparkColor}
            height={56}
            format={(v) => (currency ? headlineAmount(v, { currency, locale, accounting: true }) : `${v.toLocaleString(locale, { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}`)}
          />
        </div>
      </div>

      {/* Card Footer: Comparison baseline and absolute variance */}
      <div className="pt-2.5 mt-2 border-t border-slate-100 flex flex-col gap-0.5 text-[11px]">
        <div className="flex items-center gap-1 text-slate-400 min-w-0">
          <span className="truncate">{comparativeLabel ?? ''}</span>
          <button
            type="button"
            onClick={(e) => {
              if (onShowFormula) {
                e.stopPropagation();
                onShowFormula();
              }
            }}
            className="cursor-pointer inline-flex items-center text-ink-3 hover:text-accent transition shrink-0 p-0.5 rounded"
            title={
              formula
                ? `Formula: ${formula}${sourceAccounts.length ? `\nAccounts: ${sourceAccounts.join(', ')}` : ''}\nClick for full calculation transparency.`
                : 'Derived dynamically from posted general ledger transactions. Click for details.'
            }
          >
            <HelpCircle size={11} />
          </button>
        </div>

        <div
          className={`text-[12px] font-medium flex items-center gap-1 truncate ${
            isFavourable === true
              ? 'text-positive'
              : isFavourable === false
              ? 'text-negative'
              : 'text-ink-2'
          }`}
        >
          {absDiff !== null ? (
            <span>
              {absDiff > 0 ? 'Increased by ' : absDiff < 0 ? 'Decreased by ' : 'Unchanged at '}
              {formattedAbsDiff}
              {numChange !== null && !isPercentUnit ? ` (${numChange >= 0 ? '+' : ''}${numChange.toFixed(1)}%)` : ''}
            </span>
          ) : explanation ? (
            <span className="text-slate-500 text-[11px] font-normal line-clamp-1" title={explanation}>
              {explanation}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
