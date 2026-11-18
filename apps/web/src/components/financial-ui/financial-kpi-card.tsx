'use client';

import React, { useId } from 'react';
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
 * Beautiful SVG Trend Area Sparkline with gradient fill, circular node points,
 * and aligned X-axis month labels matching executive financial dashboards.
 */
export function TrendAreaSparkline({
  values,
  labels,
  color = CHART_TOKENS.accent,
  height = 64,
}: {
  values: (number | null)[];
  labels?: string[];
  color?: string;
  height?: number;
}) {
  const gradId = useId().replace(/:/g, '');

  // Only periods that have a value are drawn, under their own labels: no invented months, and a missing value is a gap,
  // never a zero. Fewer than two points is no trend, so nothing is drawn.
  const points = (values ?? []).map((v, i) => ({ v: v === null || v === undefined || isNaN(Number(v)) ? null : Number(v), label: labels?.[i] ?? '' }))
    .filter((p): p is { v: number; label: string } => p.v !== null);
  if (points.length < 2) return null;
  const monthLabels = points.map((p) => p.label);
  const count = points.length;
  const clean: number[] = points.map((p) => p.v);

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = max - min;

  // Chart coordinates
  const width = 240;
  const padX = 14;
  const padTop = 6;
  const padBot = 20;
  const usableW = width - padX * 2;
  const usableH = height - padTop - padBot;

  const coords = clean.map((v, i) => {
    const x = padX + (count > 1 ? (i / (count - 1)) * usableW : usableW / 2);
    const y = padTop + (range === 0 ? usableH / 2 : (1 - (v - min) / range) * usableH);
    return { x, y };
  });

  // Smooth cubic bezier curve
  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const p0 = coords[i - 1];
    const p1 = coords[i];
    const dx = p1.x - p0.x;
    const cp1x = p0.x + dx * 0.45;
    const cp1y = p0.y;
    const cp2x = p1.x - dx * 0.45;
    const cp2y = p1.y;
    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)} ${cp2x.toFixed(1)} ${cp2y.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  const areaBottom = height - padBot;
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${areaBottom} L ${coords[0].x.toFixed(1)} ${areaBottom} Z`;

  return (
    <div className="w-full relative select-none" style={{ height: `${height}px` }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full overflow-visible"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Gradient Area Fill */}
        <path d={areaPath} fill={`url(#${gradId})`} />

        {/* Smooth Curved Line */}
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Circle Nodes on Points */}
        {coords.map((c, i) => (
          <circle
            key={i}
            cx={c.x}
            cy={c.y}
            r="3.2"
            fill="#ffffff"
            stroke={color}
            strokeWidth="2.2"
            className="transition-transform duration-200 hover:scale-125"
          />
        ))}

        {/* Month Labels on X-axis */}
        {coords.map((c, i) => (
          <text
            key={i}
            x={c.x}
            y={height - 3}
            textAnchor="middle"
            className="text-[9.5px] font-medium fill-slate-400 select-none"
          >
            {monthLabels[i]}
          </text>
        ))}
      </svg>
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
  const resolvedIconBg = theme?.iconBg || 'bg-slate-50 text-indigo-600';
  const resolvedBorderHover = theme?.borderHover || 'hover:border-indigo-300';
  const resolvedGlow = theme?.glow || 'hover:shadow-md';

  // Determine formatted number
  const numVal =
    typeof value === 'number'
      ? value
      : value !== null && value !== undefined && value !== ''
      ? Number(String(value).replace(/,/g, ''))
      : null;
  const isNull = numVal === null || isNaN(numVal);

  const formattedNum = isNull
    ? '—'
    : Math.abs(numVal).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const isNegative = numVal !== null && numVal < 0;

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
      ? `${currSymbol ? currSymbol : ''}${Math.abs(absDiff).toLocaleString(locale, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}${unit && !currSymbol ? (unit === '%' ? ' pp' : ` ${unit}`) : ''}`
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

  return (
    <div
      onClick={onClick}
      className={`group relative flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-xs transition-all duration-200 cursor-pointer ${
        isSelected
          ? 'border-indigo-600 ring-2 ring-indigo-500/20 bg-indigo-50/10 shadow-sm'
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
            <span className="text-[13px] font-bold text-slate-800 truncate" title={title}>
              {title}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {numChange !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                  isFavourable === true
                    ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                    : isFavourable === false
                    ? 'bg-rose-50 text-rose-600 border-rose-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                {dir === 'up' && <ArrowUpRight size={12} strokeWidth={2.5} />}
                {dir === 'down' && <ArrowDownRight size={12} strokeWidth={2.5} />}
                {dir === 'flat' && <Minus size={12} />}
                <span>
                  {numChange >= 0 ? '+' : ''}
                  {numChange.toFixed(1)}%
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

        {/* Primary Metric Value */}
        <div className="my-2 flex items-baseline gap-1 font-mono min-w-0 overflow-hidden">
          {currSymbol && (
            <span className="text-[17px] sm:text-[19px] font-bold text-slate-800 tracking-tight shrink-0">
              {currSymbol}
            </span>
          )}
          <span
            className={`text-[21px] sm:text-[24px] xl:text-[26px] font-extrabold tracking-tight text-slate-900 truncate ${
              isNegative ? 'text-rose-600' : ''
            }`}
            title={formattedNum}
          >
            {isNegative ? `(${formattedNum})` : formattedNum}
          </span>
          {unit && (
            <span className="text-[12px] sm:text-[13px] font-medium text-slate-500 whitespace-nowrap ml-1 shrink-0">
              {unit}
            </span>
          )}
        </div>

        {/* Middle Area Chart with Gradient, Node Dots and Month Labels */}
        <div className="my-1">
          <TrendAreaSparkline
            values={sparkline}
            labels={sparklineLabels}
            color={resolvedColor}
            height={60}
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
            className="cursor-pointer inline-flex items-center text-slate-400 hover:text-indigo-600 transition shrink-0 p-0.5 rounded"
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
          className={`text-[11.5px] sm:text-[12px] font-semibold flex items-center gap-1 truncate ${
            isFavourable === true
              ? 'text-emerald-600'
              : isFavourable === false
              ? 'text-rose-600'
              : 'text-slate-600'
          }`}
        >
          {absDiff !== null ? (
            <span>
              {absDiff > 0 ? 'Increased by ' : absDiff < 0 ? 'Decreased by ' : 'Unchanged at '}
              {formattedAbsDiff}
              {numChange !== null ? ` (${numChange >= 0 ? '+' : ''}${numChange.toFixed(1)}%)` : ''}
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
