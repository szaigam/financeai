'use client';

import { ArrowDownRight, ArrowUpRight, type LucideIcon, Minus } from 'lucide-react';
import { type ReactNode, useCallback, useMemo } from 'react';
import { Explain } from '@/components/ui';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** Building blocks shared by the overview pages: panels, KPI cards, change badges and money formatting. */

export function Sparkline({ values, color = 'white' }: { values: (number | null)[]; color?: string }) {
  const points = values.map((v, i) => [i, v] as const).filter(([, v]) => v !== null) as [number, number][];
  if (points.length < 2) return null;
  const ys = points.map(([, v]) => v);
  const min = Math.min(...ys);
  const span = Math.max(...ys) - min || 1;
  const w = 200;
  const h = 30;
  const d = points.map(([i, v], n) => `${n ? 'L' : 'M'}${((i / (values.length - 1)) * w).toFixed(1)},${(h - 3 - ((v - min) / span) * (h - 6)).toFixed(1)}`).join(' ');
  // Stretches to the card's width under the amount; the stroke keeps its thickness however wide it is drawn.
  return <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden className="block"><path d={d} fill="none" stroke={color} strokeOpacity={0.9} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/** Long amounts step down in size so they always fit on one line of a card. */
export const amountSize = (text: string) => (text.length <= 12 ? 'text-[22px]' : text.length <= 16 ? 'text-[18px]' : 'text-[15px]');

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

/** Compact numbers for chart axes, full amounts in the company's minor units for everything read as a figure. */
export function useMoney() {
  const { user, entity } = useWorkspace();
  const compact = useMemo(() => new Intl.NumberFormat(user.locale, { notation: 'compact', maximumFractionDigits: 1 }), [user.locale]);
  const full = useCallback((v: string | null) => formatMoney(v, { locale: user.locale, minorUnits: entity.minor_units }), [user.locale, entity.minor_units]);
  // A headline figure: exact below a million, compact above (391.04B), so large companies stay readable; the exact
  // amount goes in the tooltip.
  const headline = useMemo(() => new Intl.NumberFormat(user.locale, { notation: 'compact', maximumFractionDigits: 2 }), [user.locale]);
  const kpi = useCallback((v: string | null) => (v === null ? 'Not available' : Math.abs(Number(v)) >= 1_000_000 ? headline.format(Number(v)) : full(v)), [headline, full]);
  return { compact: (v: number) => compact.format(v), full, kpi };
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
  const text = value === null ? 'Not available' : `${money.full(value)}`;
  // The currency is in the page's context line and in the title, so the amount keeps the whole width of the card.
  return (
    <div className="relative min-w-0 overflow-hidden rounded-[14px] border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(23,43,77,0.04)]"
      title={`${label}: ${value === null ? 'not available' : `${text} ${entity.functional_currency}`}${explain ? `. ${explain}` : ''}`}>
      <div className="flex items-start gap-3">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-[10px] ${tint}`}><Icon size={19} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-ink-2">{label}</p>
          <p className={`mt-0.5 whitespace-nowrap font-semibold tabular ${amountSize(text)}`}>{text}</p>
          <div className="mt-1.5">{change}</div>
        </div>
      </div>
      {trend && <div className="mt-2 opacity-70"><Sparkline values={trend} color="var(--color-accent)" /></div>}
    </div>
  );
}
