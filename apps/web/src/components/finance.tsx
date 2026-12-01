'use client';

import { ArrowDownRight, ArrowUpRight, type LucideIcon, Minus } from 'lucide-react';
import { type ReactNode, useCallback, useMemo } from 'react';
import { Explain } from '@/components/ui';
import { formatMoney } from '@/lib/api';
import { compactAmount, headlineAmount, sparkScale } from '@/lib/chart-format';
import { useWorkspace } from '@/lib/context';

/** Building blocks shared by the overview pages: panels, KPI cards, change badges and money formatting. */

/**
 * A small trend line under a KPI (FinancialSparkline): the shape of the figure over recent periods, with a soft fill and
 * the figures' own range. A gap in the figures stays a gap; fewer than two figures draw nothing rather than a flat line.
 */
export function Sparkline({ values, color = 'white', height = 30 }: { values: (number | null)[]; color?: string; height?: number }) {
  const points = values.map((v, i) => [i, v] as const).filter(([, v]) => v !== null) as [number, number][];
  if (points.length < 2) return null;
  const ys = points.map(([, v]) => v);
  const { lo: min, hi } = sparkScale(ys);
  const span = hi - min;
  const w = 200;
  const h = height;
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * w;
  const y = (v: number) => h - 4 - ((v - min) / span) * (h - 8);
  // Each run of figures without a gap is its own segment.
  const runs: [number, number][][] = [];
  values.forEach((v, i) => { if (v === null) return; if (i === 0 || values[i - 1] === null) runs.push([]); runs[runs.length - 1].push([i, v]); });
  const line = runs.map((r) => r.map(([i, v], n) => `${n ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')).join(' ');
  const area = runs.filter((r) => r.length > 1).map((r) => `M${x(r[0][0]).toFixed(1)},${h} ${r.map(([i, v]) => `L${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} L${x(r[r.length - 1][0]).toFixed(1)},${h} Z`).join(' ');
  // Stretches to the card's width under the amount; the stroke keeps its thickness however wide it is drawn.
  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden className="block overflow-visible">
      <path d={area} fill={color} fillOpacity={0.08} />
      <path d={line} fill="none" stroke={color} strokeOpacity={0.9} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Long amounts step down in size so they always fit on one line of a card. */
export const amountSize = (text: string) => (text.length <= 12 ? 'text-[26px]' : text.length <= 16 ? 'text-[22px]' : 'text-[18px]');

/**
 * A percentage change against something named, as a badge. `goodWhenUp` false is for costs, where a rise is adverse,
 * and null for figures where neither direction is good in itself; the arrow always shows the direction of the figure.
 */
export function Change({ pct, label, light = false, goodWhenUp = true, suffix = '%' }: { pct: string | null; label: string; light?: boolean; goodWhenUp?: boolean | null; suffix?: string }) {
  if (pct === null) return <span className={`text-[12px] ${light ? 'text-white/80' : 'text-ink-2'}`}>Nothing to compare in <span className="whitespace-nowrap">{label}</span></span>;
  const up = !pct.startsWith('-') && Number(pct) !== 0;
  const down = pct.startsWith('-');
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus;
  const good = goodWhenUp === null ? null : up ? goodWhenUp : down ? !goodWhenUp : null;
  const tone = light ? 'bg-white/20 text-white' : good === true ? 'bg-positive-soft text-positive' : good === false ? 'bg-negative-soft text-negative' : 'bg-subtle text-ink-2';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium ${tone}`}>
      <Icon size={12} aria-hidden />{up ? '+' : ''}{pct}{suffix}{label && <span className={`whitespace-nowrap font-normal ${light ? 'text-white/80' : 'text-ink-2'}`}> vs {label}</span>}
    </span>
  );
}

export function Panel({ title, icon: Icon, info, actions, children, className = '' }: {
  title: string; icon?: LucideIcon; info?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`min-w-0 rounded-2xl border border-slate-200/80 bg-surface shadow-xs transition-shadow hover:shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100/90 px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900">
          {Icon && <Icon size={17} className="text-slate-500" aria-hidden />}
          {title}
          {info && <Explain label={title}>{info}</Explain>}
        </h2>
        {actions}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex flex-wrap rounded-[10px] border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button key={o.id} role="tab" aria-selected={value === o.id} title={o.hint} onClick={() => onChange(o.id)}
          className={`rounded-[8px] px-3 py-1 text-[13px] font-medium ${value === o.id ? 'bg-accent text-white' : 'text-ink-2 hover:text-ink'}`}>{o.label}</button>
      ))}
    </div>
  );
}

/** Menu items, by code, that the person can open, with the address the menu gives them, in the order asked for. */
export function useMenuItems(codes: string[]) {
  const { can, modules } = useWorkspace();
  return codes
    .map((code) => modules.find((m) => m.code === code && m.route && (!m.permission_code || can(m.permission_code))))
    .filter((m) => m !== undefined);
}

/**
 * Short amounts for chart axes and headline figures in the company's currency (₹2.45Cr, ₹4.2L, $3.4M), and full amounts
 * in its minor units for everything read as an exact figure.
 */
export function useMoney() {
  const { user, entity } = useWorkspace();
  const opts = useMemo(() => ({ currency: entity.functional_currency, locale: user.locale }), [entity.functional_currency, user.locale]);
  const compact = useCallback((v: number) => compactAmount(v, { ...opts, digits: 2 }), [opts]);
  const full = useCallback((v: string | null) => formatMoney(v, { locale: user.locale, minorUnits: entity.minor_units }), [user.locale, entity.minor_units]);
  // A headline figure as finance writes it (₹1,50,000, ₹15.50 L, ₹5.69 Cr, a negative as (₹5.69 Cr)); the exact amount
  // goes in the tooltip.
  const kpi = useCallback((v: string | null) => (v === null ? 'Not available' : headlineAmount(v, { ...opts, accounting: true })), [opts]);
  return { compact, full, kpi };
}

/** A KPI card for any figure already formatted by the caller: a count, a multiple, a rate or a compact amount, with an optional chip and change. */
export function Metric({ label, icon: Icon, tint, value, sub, change, title }: {
  label: string; icon: LucideIcon; tint: string; value: string; sub?: ReactNode; change?: ReactNode; title?: string;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-surface p-4.5 shadow-xs transition-shadow hover:shadow-sm" title={title}>
      <div className="flex items-start gap-3.5">
        <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon size={20} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-2">
            <span className={`whitespace-nowrap font-bold tracking-tight text-slate-900 tabular ${amountSize(value)}`}>{value}</span>
            {sub && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular text-slate-600">{sub}</span>}
          </p>
          {change && <div className="mt-1.5">{change}</div>}
        </div>
      </div>
    </div>
  );
}

/** A light KPI card: icon tile, label, the amount on one line, a change badge, and a sparkline under it when there is a trend. */
export function StatCard({ label, icon: Icon, tint, value, change, trend, explain }: {
  label: string; icon: LucideIcon; tint: string; value: string | null; change: ReactNode; trend?: (number | null)[]; explain?: string;
}) {
  const { entity } = useWorkspace();
  const money = useMoney();
  // The headline is short (₹2.45Cr); the exact amount, its currency and how it is worked out are in the tooltip.
  const text = money.kpi(value);
  return (
    <div className="relative flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(23,43,77,0.04)]"
      title={`${label}: ${value === null ? 'not available' : `${money.full(value)} ${entity.functional_currency}`}${explain ? `\n${explain}` : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-ink-2">{label}</p>
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-[9px] ${tint}`}><Icon size={16} aria-hidden /></span>
      </div>
      <p className={`mt-1 whitespace-nowrap font-semibold tracking-tight tabular text-ink ${amountSize(text)}`}>{text}</p>
      <div className="mt-1.5">{change}</div>
      {trend && trend.filter((v) => v !== null).length > 1 && <div className="mt-auto pt-3"><Sparkline values={trend} color="var(--color-accent)" height={48} /></div>}
    </div>
  );
}
