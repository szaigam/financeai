'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownRight, ArrowUpRight, BarChart3, Building2, ChevronLeft, ChevronRight, DollarSign, Filter, Gauge,
  Layers, Percent, PieChart, Ruler, Search, Tag, Target, TrendingUp, Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Chart, SERIES_COLORS } from '@/components/chart';
import { pct, RangeBar, signedPct, Takeaways, times } from '@/components/corporate/figures';
import type { DashboardTab, ModelView } from '@/components/corporate/model-dashboard';
import { Donut } from '@/components/donut';
import { Metric, Panel, useMoney } from '@/components/finance';
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';

type Peer = Record<string, string | null>;
const PAGE_SIZE = 10;

/**
 * The saved result when every peer is in use; otherwise the engine recalculates on the peers kept, without saving, so
 * the statistics and implied values always describe exactly the set on screen.
 */
function useSubset(view: ModelView, keep: (peer: Peer, index: number) => boolean) {
  const named = ((view.assumptions.peers ?? []) as Record<string, string>[]).filter((p) => p.name?.trim());
  const saved = view.result.detail.peers as Peer[];
  const kept = named.filter((_, i) => keep(saved[i]!, i));
  const whole = kept.length === named.length;
  const query = useQuery<any>({
    queryKey: ['peer-subset', view.model.id, view.savedAt, kept.map((_, i) => i).join(), kept.map((p) => p.name).join('|')],
    enabled: !whole && kept.length > 0,
    queryFn: () => api('/corporate/calculate', { method: 'POST', body: { kind: view.model.kind_code, assumptions: { ...view.assumptions, peers: kept } } }),
  });
  return { result: whole ? view.result : query.data, error: query.error, empty: kept.length === 0, keptCount: kept.length };
}

function ImpliedTable({ result }: { result: any }) {
  const money = useMoney();
  const d = result.detail;
  return (
    <>
      <table className="fin-table text-[13px]">
        <thead><tr><th>Multiple (median)</th><th className="num">Target metric</th><th className="num">Implied EV</th></tr></thead>
        <tbody>
          {d.implied.map((x: any) => <tr key={x.code}><td>{x.label} ({times(x.multiple)})</td><td className="num tabular">{money.full(x.metric)}</td><td className="num tabular">{money.full(x.mid)}</td></tr>)}
          <tr className="bg-accent-soft font-semibold text-accent"><td colSpan={2}>Implied enterprise value (average)</td><td className="num tabular">{money.full(d.enterprise_value.mid)}</td></tr>
          <tr><td colSpan={2}>Less net debt</td><td className="num tabular">{money.full(d.net_debt)}</td></tr>
          <tr className="font-semibold"><td colSpan={2}>Implied equity value{d.per_share ? ` (${money.full(d.per_share)} a share)` : ''}</td><td className="num tabular">{money.full(d.equity_value.mid)}</td></tr>
        </tbody>
      </table>
    </>
  );
}

function StatsTable({ stats }: { stats: any[] }) {
  return (
    <table className="fin-table text-[13px]">
      <thead><tr><th>Multiple</th><th className="num" title="Peers with this multiple">n</th><th className="num">Min</th><th className="num">25th %</th><th className="num">Median</th><th className="num">75th %</th><th className="num">Max</th></tr></thead>
      <tbody>{stats.map((s) => (
        <tr key={s.code}><td className="whitespace-nowrap font-medium text-slate-800">{s.label}</td><td className="num tabular">{s.count}</td><td className="num tabular">{times(s.min)}</td><td className="num tabular">{times(s.q1)}</td>
          <td className="num tabular"><span className="rounded bg-accent-soft px-1.5 font-semibold text-accent">{times(s.median)}</span></td><td className="num tabular">{times(s.q3)}</td><td className="num tabular">{times(s.max)}</td></tr>
      ))}</tbody>
    </table>
  );
}

/** Minimum to maximum as whiskers, the interquartile range as the box and the median marked, all on one multiple scale. */
function BoxPlot({ stats }: { stats: any[] }) {
  const top = Math.max(1, ...stats.map((s) => Number(s.max))) * 1.1;
  const w = 360;
  const h = 300;
  const pad = { l: 40, r: 8, t: 24, b: 30 };
  const y = (v: number) => pad.t + (h - pad.t - pad.b) * (1 - v / top);
  const step = (w - pad.l - pad.r) / (stats.length || 1);
  const ticks = Array.from({ length: 6 }, (_, i) => (top / 5) * i);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={stats.map((s) => `${s.label}: median ${s.median}x, interquartile ${s.q1}x to ${s.q3}x, range ${s.min}x to ${s.max}x`).join('; ')}>
      {ticks.map((t) => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="#EEF1F5" /><text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#64748B">{t.toFixed(1)}x</text></g>)}
      {stats.map((s, i) => {
        const cx = pad.l + step * i + step / 2;
        const bw = Math.min(70, step * 0.45);
        return (
          <g key={s.code}>
            <title>{`${s.label}: min ${s.min}x, 25th ${s.q1}x, median ${s.median}x, 75th ${s.q3}x, max ${s.max}x`}</title>
            <line x1={cx} x2={cx} y1={y(Number(s.max))} y2={y(Number(s.min))} stroke={SERIES_COLORS[2]} strokeWidth="2" />
            {[s.min, s.max].map((v: string) => <line key={v} x1={cx - bw / 4} x2={cx + bw / 4} y1={y(Number(v))} y2={y(Number(v))} stroke={SERIES_COLORS[2]} strokeWidth="2" />)}
            <rect x={cx - bw / 2} width={bw} y={y(Number(s.q3))} height={Math.max(2, y(Number(s.q1)) - y(Number(s.q3)))} rx="4" fill={SERIES_COLORS[2]} fillOpacity="0.2" stroke={SERIES_COLORS[2]} strokeWidth="1.5" />
            <line x1={cx - bw / 2} x2={cx + bw / 2} y1={y(Number(s.median))} y2={y(Number(s.median))} stroke={SERIES_COLORS[2]} strokeWidth="2.5" />
            <circle cx={cx} cy={y(Number(s.median))} r="4.5" fill={SERIES_COLORS[2]} stroke="white" strokeWidth="2" />
            <text x={cx} y={y(Number(s.max)) - 8} textAnchor="middle" fontSize="12" fontWeight="600" fill="currentColor">{s.median}x</text>
            <text x={cx} y={h - 10} textAnchor="middle" fontSize="12" fill="#64748B">{s.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

const AVATAR_COLORS = [
  'bg-blue-100 text-blue-700',
  'bg-amber-100 text-amber-700',
  'bg-emerald-100 text-emerald-700',
  'bg-purple-100 text-purple-700',
  'bg-indigo-100 text-indigo-700',
  'bg-rose-100 text-rose-700',
  'bg-cyan-100 text-cyan-700',
  'bg-teal-100 text-teal-700',
];

function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[13px] text-slate-500">
      <span>Showing {page * PAGE_SIZE + 1}–{Math.min(total, (page + 1) * PAGE_SIZE)} of {total} transactions</span>
      <div className="flex items-center gap-1.5">
        <button
          className="btn h-8 px-2.5 rounded-lg border-slate-200"
          aria-label="Previous page"
          disabled={page === 0}
          onClick={() => onPage(page - 1)}
        >
          ‹
        </button>
        {Array.from({ length: pages }, (_, i) => {
          const isActive = i === page;
          return (
            <button
              key={i}
              onClick={() => onPage(i)}
              className={`h-8 w-8 rounded-lg text-xs font-semibold transition-all ${
                isActive ? 'bg-[#2563eb] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {i + 1}
            </button>
          );
        })}
        <button
          className="btn h-8 px-2.5 rounded-lg border-slate-200"
          aria-label="Next page"
          disabled={page >= pages - 1}
          onClick={() => onPage(page + 1)}
        >
          ›
        </button>
      </div>
    </div>
  );
}

function rangeSentence(d: any, full: (v: string) => string) {
  return `Applying the peer medians implies an enterprise value of ${full(d.enterprise_value.mid)}, within an interquartile range of ${full(d.enterprise_value.low)} to ${full(d.enterprise_value.high)}, and equity of ${full(d.equity_value.mid)} after net debt.`;
}

// ---- Dynamic Sensitivity Matrix for Valuation Impact ----
function ValuationSensitivityMatrix({ d, money }: { d: any; money: ReturnType<typeof useMoney> }) {
  const shifts = [-0.20, -0.10, 0, 0.10, 0.20];
  const netDebtNum = Number(d.net_debt || 0);
  const sharesNum = Number(d.shares_outstanding || d.shares || 0);

  return (
    <div className="space-y-4">
      <Panel title="Valuation Sensitivity Matrix (Multiple Expansion / Contraction)" icon={TrendingUp} info="Calculates implied Enterprise Value, Equity Value, and implied per-share price across ±10% and ±20% shifts in median peer multiples.">
        <div className="overflow-x-auto">
          <table className="fin-table text-[13px]">
            <thead>
              <tr>
                <th>Multiple Applied</th>
                {shifts.map((s) => (
                  <th key={s} className="num text-center">
                    {s === 0 ? <span className="text-[#2563eb] font-bold">Base (Median)</span> : `${s > 0 ? '+' : ''}${(s * 100).toFixed(0)}%`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.implied.map((x: any) => {
                const baseMultiple = Number(x.multiple || 0);
                const targetMetric = Number(x.metric || 0);
                return (
                  <tr key={x.code}>
                    <td className="font-semibold text-slate-800">
                      {x.label} <span className="text-slate-500 font-normal">({times(x.multiple)})</span>
                    </td>
                    {shifts.map((s) => {
                      const shiftedMultiple = baseMultiple * (1 + s);
                      const impliedEV = targetMetric * shiftedMultiple;
                      const impliedEquity = Math.max(0, impliedEV - netDebtNum);
                      const perShare = sharesNum > 0 ? impliedEquity / sharesNum : null;
                      return (
                        <td key={s} className={`num tabular ${s === 0 ? 'bg-blue-50/60 font-bold text-[#2563eb]' : ''}`}>
                          <div className="text-[13px] font-semibold">{money.compact(impliedEV)}</div>
                          <div className="text-[11px] text-slate-500">Eq: {money.compact(impliedEquity)}{perShare ? ` · ${money.full(String(perShare.toFixed(2)))}/sh` : ''}</div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              <tr className="bg-slate-50 font-bold border-t-2 border-slate-200">
                <td className="text-[#2563eb]">Composite Implied EV</td>
                {shifts.map((s) => {
                  const baseEV = Number(d.enterprise_value.mid || 0);
                  const shiftedEV = baseEV * (1 + s);
                  const shiftedEq = Math.max(0, shiftedEV - netDebtNum);
                  return (
                    <td key={s} className={`num tabular ${s === 0 ? 'bg-blue-100/70 font-extrabold text-[#2563eb]' : 'text-slate-900'}`}>
                      <div className="text-[14px]">{money.compact(shiftedEV)}</div>
                      <div className="text-[11px] text-slate-600">Eq: {money.compact(shiftedEq)}</div>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

// ---- Comparable Companies (Comps) ----

function Comps({ view, tab = 'summary' }: { view: ModelView; tab?: string }) {
  const money = useMoney();
  const all = view.result.detail.peers as Peer[];
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const subset = useSubset(view, (_, i) => !excluded.has(i));
  const toggle = (i: number) => setExcluded((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const r = subset.result;
  const d = r?.detail;
  const median = (code: string) => d?.stats.find((s: any) => s.code === code)?.median ?? null;
  const takeaways = d ? [
    ...d.comparison.filter((c: any) => c.vs_median !== null).map((c: any) => `The target is at ${times(c.target)} ${c.label} against a peer median of ${times(c.median)} (${signedPct(c.vs_median)}).`),
    rangeSentence(d, money.full),
    `${subset.keptCount} of ${all.length} peers are in use; untick a company to see the effect of leaving it out.`,
  ] : [];

  if (subset.empty) return <Card><p className="p-4 text-[13px]">Tick at least one peer to value the target.</p></Card>;
  if (subset.error) return <Card><ErrorState error={subset.error} /></Card>;
  if (!r && !subset.error) return <Card><Skeleton rows={6} /></Card>;
  if (!d) return null;

  const peerTable = (
    <Panel
      title={`Comparable Companies Set (${subset.keptCount} of ${all.length})`}
      icon={Building2}
      actions={
        <div className="flex gap-2">
          <button className="btn h-8 text-xs font-semibold" onClick={() => setExcluded(new Set())}>Select All</button>
          <button className="btn h-8 text-xs font-semibold" onClick={() => setExcluded(new Set(all.map((_, i) => i)))}>Deselect All</button>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="fin-table text-[13px]">
          <thead>
            <tr>
              <th className="w-8"><span className="sr-only">Use</span></th>
              <th>Company</th>
              <th>Ticker</th>
              <th className="num">Market Cap</th>
              <th className="num">EV</th>
              <th className="num">EV / EBITDA</th>
              <th className="num">EV / Revenue</th>
              <th className="num">P / E</th>
              <th className="num">EBITDA Margin</th>
            </tr>
          </thead>
          <tbody>
            {all.map((p, i) => {
              const avatarColor = AVATAR_COLORS[i % AVATAR_COLORS.length];
              const initial = p.name ? p.name.trim().charAt(0).toUpperCase() : '•';
              const isChecked = !excluded.has(i);
              return (
                <tr key={i} className={!isChecked ? 'opacity-40' : ''}>
                  <td>
                    <input
                      type="checkbox"
                      className="rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb]"
                      aria-label={`Use ${p.name}`}
                      checked={isChecked}
                      onChange={() => toggle(i)}
                    />
                  </td>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <span className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${avatarColor}`}>
                        {initial}
                      </span>
                      <span className="font-semibold text-slate-800">{p.name}</span>
                    </div>
                  </td>
                  <td className="font-medium text-slate-600">{p.ticker || '—'}</td>
                  <td className="num tabular font-medium">{p.equity_value ? money.compact(Number(p.equity_value)) : '—'}</td>
                  <td className="num tabular font-medium">{p.enterprise_value ? money.compact(Number(p.enterprise_value)) : '—'}</td>
                  <td className="num tabular font-semibold text-slate-800">{times(p.ev_ebitda)}</td>
                  <td className="num tabular">{times(p.ev_revenue)}</td>
                  <td className="num tabular">{times(p.pe)}</td>
                  <td className="num tabular font-medium text-emerald-600">{pct(p.ebitda_margin)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );

  // Tab 1: Summary
  if (tab === 'summary') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="Selected Peers" icon={Users} tint="bg-blue-50 text-blue-600" value={String(subset.keptCount)} />
          <Metric label="Median EV / EBITDA" icon={Layers} tint="bg-purple-50 text-purple-600" value={times(median('ev_ebitda'))} />
          <Metric label="Median EV / Revenue" icon={BarChart3} tint="bg-emerald-50 text-emerald-600" value={times(median('ev_revenue'))} />
          <Metric label="Median P / E" icon={Tag} tint="bg-amber-50 text-amber-600" value={times(median('pe'))} />
          <Metric label="Implied EV (Target)" icon={Target} tint="bg-pink-50 text-pink-600" value={money.compact(Number(d.enterprise_value.mid))} title={money.full(d.enterprise_value.mid)} />
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_28rem]">
          <Panel title="Trading Multiples Comparison" icon={BarChart3} info="Target multiples compared to peer medians.">
            <Chart labels={d.stats.map((s: any) => s.label)} height={260} format={(v) => `${v.toFixed(1)}x`} summary="Target multiples against the peer median."
              series={[
                ...(d.comparison.length ? [{ name: 'Target Company', type: 'bar' as const, color: '#3b82f6', values: d.stats.map((s: any) => { const c = d.comparison.find((x: any) => x.code === s.code); return c?.target ? Number(c.target) : null; }) }] : []),
                { name: 'Peer Median', type: 'bar', color: '#2563eb', values: d.stats.map((s: any) => Number(s.median)) },
              ]}
              tooltipValue={(si, i) => {
                const s = d.stats[i];
                if (d.comparison.length && si === 0) return times(d.comparison.find((x: any) => x.code === s.code)?.target);
                return `${times(s.median)} (25th ${times(s.q1)}, 75th ${times(s.q3)})`;
              }} />
          </Panel>
          <div className="space-y-4">
            <Panel title="Implied Valuation (Trading Multiples)" icon={Gauge}><ImpliedTable result={r} /></Panel>
            <Panel title="Valuation Range (Based on Peer Multiples)" icon={Ruler} info="The average of the values implied at the 25th and 75th percentile multiples.">
              <RangeBar low={d.enterprise_value.low} mid={d.enterprise_value.mid} high={d.enterprise_value.high} format={(v) => money.compact(Number(v))} midLabel="Base" />
            </Panel>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_28rem]">
          {peerTable}
          <Takeaways items={takeaways} />
        </div>
      </div>
    );
  }

  // Tab 2: Trading Multiples
  if (tab === 'multiples') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Median EV / EBITDA" icon={Layers} tint="bg-purple-50 text-purple-600" value={times(median('ev_ebitda'))} />
          <Metric label="Median EV / Revenue" icon={BarChart3} tint="bg-emerald-50 text-emerald-600" value={times(median('ev_revenue'))} />
          <Metric label="Median EV / EBIT" icon={Gauge} tint="bg-indigo-50 text-indigo-600" value={times(median('ev_ebit'))} />
          <Metric label="Median P / E" icon={Tag} tint="bg-amber-50 text-amber-600" value={times(median('pe'))} />
        </div>
        <Panel title="Trading Multiples Comparison (Target vs Peer Median)" icon={BarChart3}>
          <Chart labels={d.stats.map((s: any) => s.label)} height={260} format={(v) => `${v.toFixed(1)}x`} summary="Target multiples against the peer median."
            series={[
              ...(d.comparison.length ? [{ name: 'Target Company', type: 'bar' as const, color: '#3b82f6', values: d.stats.map((s: any) => { const c = d.comparison.find((x: any) => x.code === s.code); return c?.target ? Number(c.target) : null; }) }] : []),
              { name: 'Peer Median', type: 'bar', color: '#2563eb', values: d.stats.map((s: any) => Number(s.median)) },
            ]}
            tooltipValue={(si, i) => {
              const s = d.stats[i];
              if (d.comparison.length && si === 0) return times(d.comparison.find((x: any) => x.code === s.code)?.target);
              return `${times(s.median)} (25th ${times(s.q1)}, 75th ${times(s.q3)})`;
            }} />
        </Panel>
        {peerTable}
      </div>
    );
  }

  // Tab 3: Financials
  if (tab === 'financials') {
    const marginSorted = [...all].filter((p) => p.ebitda_margin !== null).sort((a, b) => Number(b.ebitda_margin || 0) - Number(a.ebitda_margin || 0));
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Target Revenue" icon={BarChart3} tint="bg-blue-50 text-blue-600" value={money.compact(Number(d.target?.revenue || 0))} title={money.full(d.target?.revenue)} />
          <Metric label="Target EBITDA" icon={Layers} tint="bg-purple-50 text-purple-600" value={money.compact(Number(d.target?.ebitda || 0))} title={money.full(d.target?.ebitda)} />
          <Metric label="Peer Median EBITDA Margin" icon={Percent} tint="bg-emerald-50 text-emerald-600" value={pct(d.stats.find((s: any) => s.code === 'ebitda_margin')?.median ?? '0')} />
          <Metric label="Target Net Debt" icon={DollarSign} tint="bg-amber-50 text-amber-600" value={money.compact(Number(d.net_debt || 0))} title={money.full(d.net_debt)} />
        </div>
        <Panel title="Peer Financial Metrics & Margins" icon={BarChart3}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Ticker</th>
                  <th className="num">Revenue</th>
                  <th className="num">EBITDA</th>
                  <th className="num">EBITDA Margin</th>
                  <th className="num">Net Income</th>
                  <th className="num">Net Margin</th>
                </tr>
              </thead>
              <tbody>
                {all.map((p, i) => {
                  const rev = Number(p.revenue || 0);
                  const net = Number(p.net_income || 0);
                  const netMargin = rev > 0 ? (net / rev) * 100 : null;
                  return (
                    <tr key={i}>
                      <td className="font-semibold text-slate-800">{p.name}</td>
                      <td className="font-medium text-slate-600">{p.ticker || '—'}</td>
                      <td className="num tabular font-medium">{p.revenue ? money.compact(Number(p.revenue)) : '—'}</td>
                      <td className="num tabular font-medium">{p.ebitda ? money.compact(Number(p.ebitda)) : '—'}</td>
                      <td className="num tabular font-semibold text-emerald-600">{pct(p.ebitda_margin)}</td>
                      <td className="num tabular">{p.net_income ? money.compact(Number(p.net_income)) : '—'}</td>
                      <td className="num tabular font-medium">{netMargin !== null ? `${netMargin.toFixed(1)}%` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
        {marginSorted.length > 0 && (
          <Panel title="EBITDA Margin Benchmarking (%)" icon={Percent}>
            <Chart
              labels={marginSorted.map((p) => p.name || '—')}
              height={260}
              format={(v) => `${v.toFixed(1)}%`}
              summary="EBITDA margin comparison across comparable companies."
              series={[{ name: 'EBITDA Margin %', type: 'bar', color: '#10b981', values: marginSorted.map((p) => Number(p.ebitda_margin || 0)) }]}
              tooltipValue={(_, i) => `${Number(marginSorted[i].ebitda_margin || 0).toFixed(1)}%`}
            />
          </Panel>
        )}
      </div>
    );
  }

  // Tab 4: Multiples Analysis (Box Plot, Stats, Outlier Toggles)
  if (tab === 'analysis') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="EV / EBITDA (25th)" icon={Layers} tint="bg-slate-50 text-slate-600" value={times(d.stats.find((s: any) => s.code === 'ev_ebitda')?.q1)} />
          <Metric label="EV / EBITDA (Median)" icon={Layers} tint="bg-purple-50 text-purple-600" value={times(median('ev_ebitda'))} />
          <Metric label="EV / EBITDA (75th)" icon={Layers} tint="bg-slate-50 text-slate-600" value={times(d.stats.find((s: any) => s.code === 'ev_ebitda')?.q3)} />
          <Metric label="EV / Rev (Median)" icon={BarChart3} tint="bg-emerald-50 text-emerald-600" value={times(median('ev_revenue'))} />
          <Metric label="P / E (Median)" icon={Tag} tint="bg-amber-50 text-amber-600" value={times(median('pe'))} />
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
          <Panel title="Multiples Distribution (Whiskers & IQR)" icon={BarChart3} info="Whiskers run from min to max; the box is the 25th to 75th percentile; the circle is median.">
            <BoxPlot stats={d.stats} />
          </Panel>
          <Panel title="Comprehensive Multiple Statistics" icon={Gauge}>
            <div className="overflow-x-auto">
              <StatsTable stats={d.stats} />
            </div>
            <div className="mt-4 p-3 bg-slate-50 rounded-xl text-xs text-slate-600 leading-relaxed">
              <b>Statistical Note:</b> Multiples are computed strictly on positive denominator metrics. Outliers can be excluded below to normalize the sample set and ensure robust valuation conclusions.
            </div>
          </Panel>
        </div>
        {peerTable}
      </div>
    );
  }

  // Tab 5: Charts
  if (tab === 'charts') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel title="Target vs Peer Median Multiples" icon={BarChart3}>
            <Chart labels={d.stats.map((s: any) => s.label)} height={260} format={(v) => `${v.toFixed(1)}x`} summary="Target multiples against peer median."
              series={[
                ...(d.comparison.length ? [{ name: 'Target Company', type: 'bar' as const, color: '#3b82f6', values: d.stats.map((s: any) => { const c = d.comparison.find((x: any) => x.code === s.code); return c?.target ? Number(c.target) : null; }) }] : []),
                { name: 'Peer Median', type: 'bar', color: '#2563eb', values: d.stats.map((s: any) => Number(s.median)) },
              ]}
              tooltipValue={(si, i) => {
                const s = d.stats[i];
                if (d.comparison.length && si === 0) return times(d.comparison.find((x: any) => x.code === s.code)?.target);
                return `${times(s.median)} (25th ${times(s.q1)}, 75th ${times(s.q3)})`;
              }} />
          </Panel>
          <Panel title="Multiple Dispersion (Box Plot)" icon={BarChart3}>
            <BoxPlot stats={d.stats} />
          </Panel>
        </div>
        <Panel title="Valuation Range (Football Field)" icon={Ruler}>
          <RangeBar low={d.enterprise_value.low} mid={d.enterprise_value.mid} high={d.enterprise_value.high} format={(v) => money.compact(Number(v))} midLabel="Base Implied EV" />
        </Panel>
      </div>
    );
  }

  // Tab 6: Valuation Impact
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Implied Enterprise Value" icon={Target} tint="bg-blue-50 text-blue-600" value={money.compact(Number(d.enterprise_value.mid))} title={money.full(d.enterprise_value.mid)} />
        <Metric label="Less: Net Debt" icon={DollarSign} tint="bg-amber-50 text-amber-600" value={money.compact(Number(d.net_debt || 0))} title={money.full(d.net_debt)} />
        <Metric label="Implied Equity Value" icon={Gauge} tint="bg-emerald-50 text-emerald-600" value={money.compact(Number(d.equity_value.mid))} title={money.full(d.equity_value.mid)} />
        <Metric label="Implied Per Share" icon={Tag} tint="bg-purple-50 text-purple-600" value={d.per_share ? money.full(d.per_share) : '—'} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_28rem]">
        <Panel title="Implied Valuation by Multiple" icon={Gauge}><ImpliedTable result={r} /></Panel>
        <Panel title="Implied Enterprise Value Range" icon={Ruler} info="Low (25th percentile) to High (75th percentile) based on peer group.">
          <RangeBar low={d.enterprise_value.low} mid={d.enterprise_value.mid} high={d.enterprise_value.high} format={(v) => money.compact(Number(v))} midLabel="Median EV" />
          <div className="mt-4 p-3 bg-slate-50 rounded-xl text-xs text-slate-600">
            {rangeSentence(d, money.full)}
          </div>
        </Panel>
      </div>
      <ValuationSensitivityMatrix d={d} money={money} />
    </div>
  );
}

// ---- Precedent Transactions ----

const DEAL_TYPE_COLORS: Record<string, string> = {
  acquisition: 'bg-blue-50 text-blue-700 border-blue-200/60',
  merger: 'bg-purple-50 text-purple-700 border-purple-200/60',
  'strategic investment': 'bg-emerald-50 text-emerald-700 border-emerald-200/60',
  'buyout (lbo)': 'bg-amber-50 text-amber-700 border-amber-200/60',
  lbo: 'bg-amber-50 text-amber-700 border-amber-200/60',
};

function DealTypeBadge({ type }: { type: string | null | undefined }) {
  if (!type) return <span className="text-slate-400">—</span>;
  const key = type.toLowerCase();
  const cls = DEAL_TYPE_COLORS[key] ?? 'bg-slate-100 text-slate-700';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}>
      {type}
    </span>
  );
}

function Precedents({ view, tab = 'summary' }: { view: ModelView; tab?: string }) {
  const money = useMoney();
  const all = view.result.detail.peers as Peer[];
  const [sector, setSector] = useState('');
  const [region, setRegion] = useState('');
  const [since, setSince] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  const choices = useMemo(() => ({
    sectors: [...new Set(all.map((p) => p.sector).filter(Boolean))].sort() as string[],
    regions: [...new Set(all.map((p) => p.region).filter(Boolean))].sort() as string[],
    years: [...new Set(all.map((p) => p.date?.slice(0, 4)).filter((y) => y && /^\d{4}$/.test(y)))].sort().reverse() as string[],
  }), [all]);

  const keep = (p: Peer) => {
    if (sector && p.sector !== sector) return false;
    if (region && p.region !== region) return false;
    if (since && (p.date ?? '') < since) return false;
    if (search) {
      const q = search.toLowerCase();
      const match = (p.name || '').toLowerCase().includes(q) || (p.acquirer || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  };

  const subset = useSubset(view, keep);
  const shown = all.filter(keep);
  const r = subset.result;
  const d = r?.detail;
  const median = (code: string) => d?.stats.find((s: any) => s.code === code)?.median ?? null;
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const types = Object.entries(shown.reduce<Record<string, number>>((n, p) => ({ ...n, [p.deal_type || 'Not given']: (n[p.deal_type || 'Not given'] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const values = shown.map((p) => Number(p.enterprise_value)).filter((v) => v > 0);
  const sizes = (() => {
    if (!values.length) return [];
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    if (lo === hi) return [{ label: money.compact(lo), count: values.length }];
    const width = (hi - lo) / 4;
    return Array.from({ length: 4 }, (_, k) => ({
      label: `${money.compact(lo + width * k)} – ${money.compact(lo + width * (k + 1))}`,
      count: values.filter((v) => (k === 3 ? v >= lo + width * k : v >= lo + width * k && v < lo + width * (k + 1))).length,
    }));
  })();

  const evStat = d?.stats.find((s: any) => s.code === 'ev_ebitda') ?? d?.stats[0];
  const takeaways = d ? [
    ...(evStat ? [`The median ${evStat.label} across ${evStat.count} transactions is ${times(evStat.median)}, ranging from ${times(evStat.min)} to ${times(evStat.max)}.`] : []),
    rangeSentence(d, money.full),
    ...(types[0] ? [`${types[0][1]} of ${shown.length} transactions (${((types[0][1] / shown.length) * 100).toFixed(0)}%) were ${types[0][0].toLowerCase()}.`] : []),
    ...(values.length ? [`Deal values run from ${money.full(String(Math.min(...values)))} to ${money.full(String(Math.max(...values)))}.`] : []),
  ] : [];

  const filterBar = (
    <div className="flex flex-wrap items-center gap-2 mb-3">
      {choices.sectors.length > 0 && (
        <label className="text-[12px] text-slate-500 font-medium">Sector:
          <select className="field ms-1 h-8 px-2 py-0 text-xs font-semibold" value={sector} onChange={(e) => { setSector(e.target.value); setPage(0); }}>
            <option value="">All Sectors</option>
            {choices.sectors.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      )}
      {choices.regions.length > 0 && (
        <label className="text-[12px] text-slate-500 font-medium">Region:
          <select className="field ms-1 h-8 px-2 py-0 text-xs font-semibold" value={region} onChange={(e) => { setRegion(e.target.value); setPage(0); }}>
            <option value="">All Regions</option>
            {choices.regions.map((rg) => <option key={rg} value={rg}>{rg}</option>)}
          </select>
        </label>
      )}
      {choices.years.length > 0 && (
        <label className="text-[12px] text-slate-500 font-medium">Period:
          <select className="field ms-1 h-8 px-2 py-0 text-xs font-semibold" value={since} onChange={(e) => { setSince(e.target.value); setPage(0); }}>
            <option value="">All Time</option>
            {choices.years.map((y) => <option key={y} value={`${y}-01-01`}>Since {y}</option>)}
          </select>
        </label>
      )}
      <div className="ms-auto flex items-center gap-1.5">
        <input
          type="search"
          placeholder="Search target or acquirer…"
          className="field h-8 px-2.5 py-0 text-xs w-48 font-normal"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(0); }}
        />
      </div>
    </div>
  );

  const transactionsTable = (
    <Panel
      title={`Precedent Transactions (${shown.length})`}
      icon={Building2}
      actions={filterBar}
    >
      <div className="overflow-x-auto">
        <table className="fin-table text-[13px]">
          <thead>
            <tr>
              <th>Target</th>
              <th>Acquirer</th>
              <th>Date</th>
              <th className="num">EV</th>
              <th className="num">EV / EBITDA</th>
              <th className="num">EV / Revenue</th>
              <th className="num">P / E</th>
              <th>Deal Type</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE).map((p, i) => (
              <tr key={`${p.name}-${i}`}>
                <td className="font-semibold text-slate-800">{p.name}</td>
                <td className="text-slate-600">{p.acquirer || '—'}</td>
                <td className="tabular text-slate-500">{p.date || '—'}</td>
                <td className="num tabular font-medium">{p.enterprise_value ? money.compact(Number(p.enterprise_value)) : '—'}</td>
                <td className="num tabular font-semibold text-slate-800">{times(p.ev_ebitda)}</td>
                <td className="num tabular">{times(p.ev_revenue)}</td>
                <td className="num tabular">{times(p.pe)}</td>
                <td><DealTypeBadge type={p.deal_type} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={at} pages={pages} total={shown.length} onPage={setPage} />
    </Panel>
  );

  if (subset.empty) return <Card><p className="p-4 text-[13px]">No transaction matches these filters.</p></Card>;
  if (subset.error) return <Card><ErrorState error={subset.error} /></Card>;
  if (!r && !subset.error) return <Card><Skeleton rows={6} /></Card>;
  if (!d) return null;

  // Tab 1: Summary
  if (tab === 'summary') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="Total Transactions" icon={Layers} tint="bg-blue-50 text-blue-600" value={String(subset.keptCount)} />
          <Metric label="Median EV / EBITDA" icon={Layers} tint="bg-purple-50 text-purple-600" value={times(median('ev_ebitda'))} />
          <Metric label="Median EV / Revenue" icon={BarChart3} tint="bg-emerald-50 text-emerald-600" value={times(median('ev_revenue'))} />
          <Metric label="Median P / E" icon={Tag} tint="bg-amber-50 text-amber-600" value={times(median('pe'))} />
          <Metric label="Implied EV (Target)" icon={Target} tint="bg-pink-50 text-pink-600" value={money.compact(Number(d.enterprise_value.mid))} title={money.full(d.enterprise_value.mid)} />
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)_22rem]">
          <Panel title="Trading Multiples Distribution" icon={BarChart3} info="Whiskers run from min to max; box is 25th to 75th percentile; dot is median.">
            <BoxPlot stats={d.stats} />
          </Panel>
          <div className="space-y-4">
            <Panel title="Key Multiple Statistics" icon={Gauge}><div className="overflow-x-auto"><StatsTable stats={d.stats} /></div></Panel>
            <Panel title="Implied Valuation (Precedent Transactions)" icon={Target}><ImpliedTable result={r} /></Panel>
          </div>
          <div className="space-y-4">
            <Panel title="Transaction Mix" icon={PieChart}>
              <Donut caption="Transactions by deal type" centre={<><span className="text-[20px] font-semibold tabular">{shown.length}</span><span className="text-[11px] text-slate-500">Transactions</span></>}
                slices={types.map(([label, count]) => ({ label, value: count, display: `${count} (${((count / shown.length) * 100).toFixed(0)}%)` }))} />
            </Panel>
            <Panel title="Transaction Size (EV)" icon={Ruler}>
              <ul className="space-y-2.5 text-[13px]">
                {sizes.map((s) => (
                  <li key={s.label} className="grid grid-cols-[9rem_1fr_4.5rem] items-center gap-2">
                    <span className="tabular font-medium text-slate-700">{s.label}</span>
                    <span className="h-2 rounded-full bg-slate-100 overflow-hidden"><span className="block h-2 rounded-full bg-[#2563eb]" style={{ width: `${(s.count / values.length) * 100}%` }} /></span>
                    <span className="text-end tabular text-slate-500 font-medium">{s.count} ({((s.count / values.length) * 100).toFixed(0)}%)</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
          {transactionsTable}
          <Takeaways items={takeaways} />
        </div>
      </div>
    );
  }

  // Tab 2: Transactions
  if (tab === 'transactions') {
    return <div className="space-y-4">{transactionsTable}</div>;
  }

  // Tab 3: Multiples Analysis
  if (tab === 'analysis') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Transactions Analyzed" icon={Layers} tint="bg-blue-50 text-blue-600" value={String(shown.length)} />
          <Metric label="Median EV / EBITDA" icon={Layers} tint="bg-purple-50 text-purple-600" value={times(median('ev_ebitda'))} />
          <Metric label="Median EV / Revenue" icon={BarChart3} tint="bg-emerald-50 text-emerald-600" value={times(median('ev_revenue'))} />
          <Metric label="Median P / E" icon={Tag} tint="bg-amber-50 text-amber-600" value={times(median('pe'))} />
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
          <Panel title="Precedent Multiples Dispersion" icon={BarChart3}>
            <BoxPlot stats={d.stats} />
          </Panel>
          <Panel title="Key Precedent Statistics" icon={Gauge}>
            <div className="overflow-x-auto"><StatsTable stats={d.stats} /></div>
            <div className="mt-4 p-3 bg-slate-50 rounded-xl text-xs text-slate-600 leading-relaxed border border-slate-200/60">
              <span className="font-bold text-slate-800">Control Premium Insight:</span> Precedent transaction multiples typically carry a 20%–35% control premium over undisturbed public trading comparables due to control value, anticipated operational synergies, and cost rationalization.
            </div>
          </Panel>
        </div>
        {transactionsTable}
      </div>
    );
  }

  // Tab 4: Transaction Details
  if (tab === 'details') {
    return (
      <div className="space-y-4">
        <Panel title="Comprehensive Transaction Structure & Metadata" icon={Building2} actions={filterBar}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead>
                <tr>
                  <th>Target Company</th>
                  <th>Acquirer</th>
                  <th>Date</th>
                  <th>Sector</th>
                  <th>Region</th>
                  <th>Deal Structure</th>
                  <th className="num">EV</th>
                  <th className="num">EV / EBITDA</th>
                  <th className="num">EV / Revenue</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p, i) => (
                  <tr key={i}>
                    <td className="font-semibold text-slate-800">{p.name}</td>
                    <td className="text-slate-600">{p.acquirer || '—'}</td>
                    <td className="tabular text-slate-500">{p.date || '—'}</td>
                    <td><span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600 font-medium">{p.sector || 'General'}</span></td>
                    <td><span className="text-slate-600 text-xs font-medium">{p.region || 'Global'}</span></td>
                    <td><DealTypeBadge type={p.deal_type} /></td>
                    <td className="num tabular font-medium">{p.enterprise_value ? money.compact(Number(p.enterprise_value)) : '—'}</td>
                    <td className="num tabular font-bold text-slate-800">{times(p.ev_ebitda)}</td>
                    <td className="num tabular">{times(p.ev_revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    );
  }

  // Tab 5: Charts
  if (tab === 'charts') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel title="Precedent Multiples Box Plot" icon={BarChart3}>
            <BoxPlot stats={d.stats} />
          </Panel>
          <Panel title="Transaction Types & Structure" icon={PieChart}>
            <Donut caption="Transactions by deal type" centre={<><span className="text-[20px] font-semibold tabular">{shown.length}</span><span className="text-[11px] text-slate-500">Deals</span></>}
              slices={types.map(([label, count]) => ({ label, value: count, display: `${count} (${((count / shown.length) * 100).toFixed(0)}%)` }))} />
          </Panel>
        </div>
        <Panel title="Transaction Size Distribution (Enterprise Value)" icon={Ruler}>
          <ul className="space-y-2.5 text-[13px] p-2">
            {sizes.map((s) => (
              <li key={s.label} className="grid grid-cols-[10rem_1fr_5rem] items-center gap-3">
                <span className="tabular font-medium text-slate-700">{s.label}</span>
                <span className="h-2 rounded-full bg-slate-100 overflow-hidden"><span className="block h-2 rounded-full bg-[#2563eb]" style={{ width: `${(s.count / values.length) * 100}%` }} /></span>
                <span className="text-end tabular text-slate-500 font-semibold">{s.count} ({((s.count / values.length) * 100).toFixed(0)}%)</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    );
  }

  // Tab 6: Valuation Impact
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Implied Enterprise Value" icon={Target} tint="bg-blue-50 text-blue-600" value={money.compact(Number(d.enterprise_value.mid))} title={money.full(d.enterprise_value.mid)} />
        <Metric label="Less: Net Debt" icon={DollarSign} tint="bg-amber-50 text-amber-600" value={money.compact(Number(d.net_debt || 0))} title={money.full(d.net_debt)} />
        <Metric label="Implied Equity Value" icon={Gauge} tint="bg-emerald-50 text-emerald-600" value={money.compact(Number(d.equity_value.mid))} title={money.full(d.equity_value.mid)} />
        <Metric label="Implied Per Share" icon={Tag} tint="bg-purple-50 text-purple-600" value={d.per_share ? money.full(d.per_share) : '—'} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_28rem]">
        <Panel title="Implied Valuation from Precedent Multiples" icon={Gauge}><ImpliedTable result={r} /></Panel>
        <Panel title="Implied Enterprise Value Range" icon={Ruler} info="Low (25th percentile) to High (75th percentile) based on precedent M&A deals.">
          <RangeBar low={d.enterprise_value.low} mid={d.enterprise_value.mid} high={d.enterprise_value.high} format={(v) => money.compact(Number(v))} midLabel="Median EV" />
          <div className="mt-4 p-3 bg-slate-50 rounded-xl text-xs text-slate-600">
            {rangeSentence(d, money.full)}
          </div>
        </Panel>
      </div>
      <ValuationSensitivityMatrix d={d} money={money} />
    </div>
  );
}

export const COMPS_TABS: DashboardTab[] = [
  { id: 'summary', label: 'Summary', render: (view) => <Comps view={view} tab="summary" /> },
  { id: 'multiples', label: 'Trading Multiples', render: (view) => <Comps view={view} tab="multiples" /> },
  { id: 'financials', label: 'Financials', render: (view) => <Comps view={view} tab="financials" /> },
  { id: 'analysis', label: 'Multiples Analysis', render: (view) => <Comps view={view} tab="analysis" /> },
  { id: 'charts', label: 'Charts', render: (view) => <Comps view={view} tab="charts" /> },
  { id: 'impact', label: 'Valuation Impact', render: (view) => <Comps view={view} tab="impact" /> },
];

export const PRECEDENTS_TABS: DashboardTab[] = [
  { id: 'summary', label: 'Summary', render: (view) => <Precedents view={view} tab="summary" /> },
  { id: 'transactions', label: 'Transactions', render: (view) => <Precedents view={view} tab="transactions" /> },
  { id: 'analysis', label: 'Multiples Analysis', render: (view) => <Precedents view={view} tab="analysis" /> },
  { id: 'details', label: 'Transaction Details', render: (view) => <Precedents view={view} tab="details" /> },
  { id: 'charts', label: 'Charts', render: (view) => <Precedents view={view} tab="charts" /> },
  { id: 'impact', label: 'Valuation Impact', render: (view) => <Precedents view={view} tab="impact" /> },
];
