'use client';

import { pctText, useCompare } from '@/lib/compare';
import { Check, CheckCircle2, Sparkles } from 'lucide-react';
import { Panel } from '@/components/finance';

/** Formatting shared by the model dashboards. Engine figures arrive as exact decimal strings; null means no answer exists. */
export const pct = (v: string | null | undefined) => (v === null || v === undefined ? 'n/a' : `${v}%`);
export const times = (v: string | null | undefined) => (v === null || v === undefined ? 'n/a' : `${v}x`);
export const signedPct = (v: string | null | undefined) => (v === null || v === undefined ? 'n/a' : `${v.startsWith('-') ? '' : '+'}${v}%`);

export function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="divide-y divide-slate-100 text-[13px]">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 py-2">
          <dt className="text-slate-500">{k}</dt>
          <dd className="tabular font-semibold text-slate-800">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Statements built from the model's own figures, so each names the numbers it rests on. */
export function Takeaways({ items, title = 'Key Takeaways' }: { items: string[]; title?: string }) {
  return (
    <Panel title={title} icon={Sparkles} info="Read directly from this model's figures.">
      <ul className="space-y-3 text-[13px] text-slate-700">
        {items.map((t) => (
          <li key={t} className="flex items-start gap-2.5">
            <span className="mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <Check size={11} strokeWidth={3} aria-hidden />
            </span>
            <span className="leading-snug">{t}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Low, central and high values on one line, with the central one marked and the spread either side stated. */
export function RangeBar({ low, mid, high, format, midLabel }: { low: string; mid: string; high: string; format: (v: string) => string; midLabel: string }) {
  const [l, m, h] = [Number(low), Number(mid), Number(high)];
  const at = h > l ? Math.max(10, Math.min(90, ((m - l) / (h - l)) * 100)) : 50;
  // The spread of the low and high values around the central one, as the engine works it out.
  const spreads = useCompare([{ key: 'low', current: low, previous: mid }, { key: 'high', current: high, previous: mid }]);
  const spread = (key: 'low' | 'high') => pctText(spreads.get(key));
  return (
    <div className="px-3 pb-3 pt-12">
      <div className="relative h-2 rounded-full bg-blue-100">
        <div
          className="absolute -top-12 -translate-x-1/2 whitespace-nowrap rounded-xl border border-blue-200 bg-white px-3 py-1 text-center shadow-xs"
          style={{ left: `${at}%` }}
        >
          <span className="block text-[13px] font-bold tabular text-accent">{format(mid)}</span>
          <span className="block text-[10px] font-medium text-slate-500">({midLabel})</span>
        </div>
        <span
          className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-accent shadow-sm"
          style={{ left: `${at}%` }}
          aria-hidden
        />
      </div>
      <div className="mt-3.5 flex justify-between text-[12px]">
        <div>
          <span className="block font-bold tabular text-slate-800">{format(low)}</span>
          <span className="text-slate-500 font-medium">({spread('low')})</span>
        </div>
        <div className="text-end">
          <span className="block font-bold tabular text-slate-800">{format(high)}</span>
          <span className="text-slate-500 font-medium">({spread('high')})</span>
        </div>
      </div>
    </div>
  );
}
