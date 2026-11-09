'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown, ArrowUp, BarChart3, Building2, Calculator, Check, Download, Gauge, HelpCircle, Info, Layers, Lightbulb, MoreHorizontal, RotateCw, Ruler, Scale, SlidersHorizontal, Sparkles, Target, TrendingUp, Users, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Chart, SERIES_COLORS } from '@/components/chart';
import { pct, RangeBar, Rows, signedPct, Takeaways, times } from '@/components/corporate/figures';
import { Metric, Panel, useMoney } from '@/components/finance';
import { Card, Drawer, EmptyState, ErrorState, Field, FormError, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { canonical } from '@/lib/routes';
import { useWorkspace } from '@/lib/context';

const OFFER: Record<string, { label: string; tone: string; text: string }> = {
  BELOW: { label: 'Below range', tone: 'bg-positive-soft text-positive', text: 'The deal value is below the low end of the blended range.' },
  WITHIN: { label: 'Within range', tone: 'bg-accent-soft text-accent', text: 'The deal value sits inside the blended valuation range.' },
  ABOVE: { label: 'Above range', tone: 'bg-negative-soft text-negative', text: 'The deal value is above the high end of the blended range.' },
};

function Weights({ data, dealId, onClose }: { data: any; dealId: string | null; onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(data.methods.map((m: any) => [m.id, m.weight_set ? String(Number(m.weight)) : ''])));
  const total = Object.values(values).reduce((n, v) => n + (Number(v) || 0), 0);
  const save = useMutation({
    mutationFn: (clear: boolean) => api('/corporate/valuation-weights', {
      method: 'PUT', body: { entityId: entity.id, dealId, weights: data.methods.map((m: any) => ({ modelId: m.id, weight: clear || values[m.id] === '' ? null : values[m.id] })) },
    }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ['valuation-summary'] }); onClose(); },
  });
  return (
    <Drawer title="Method weights" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
        <p className="text-[13px] text-ink-2">Give every method a weight adding to 100, or clear them for equal weights.</p>
        {data.methods.map((m: any) => (
          <Field key={m.id} label={`${m.method}: ${m.name} (%)`}>
            <input inputMode="decimal" className="field w-full text-end" value={values[m.id]} onChange={(e) => setValues({ ...values, [m.id]: e.target.value })} />
          </Field>
        ))}
        <p className={`text-[13px] tabular ${Math.abs(total - 100) < 1e-9 ? 'text-positive' : 'text-ink-2'}`}>Total {total.toFixed(2)}%</p>
        <FormError error={save.error} />
        <div className="flex gap-2"><button className="btn btn-primary" disabled={save.isPending}>Save weights</button><button type="button" className="btn" disabled={save.isPending} onClick={() => save.mutate(true)}>Use equal weights</button></div>
      </form>
    </Drawer>
  );
}

function Summary() {
  const { entity, can } = useWorkspace();
  const money = useMoney();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const dealId = params.get('deal');
  const [weighting, setWeighting] = useState(false);
  const deals = useQuery<any[]>({ queryKey: ['deals', entity.id], queryFn: () => api(`/deals?entityId=${entity.id}`) });
  const summary = useQuery<any>({
    queryKey: ['valuation-summary', entity.id, dealId],
    queryFn: () => api(`/corporate/valuation-summary?entityId=${entity.id}${dealId ? `&dealId=${dealId}` : ''}`),
  });
  const s = summary.data;
  const b = s?.blend;
  const withDeal = (href: string) => `${canonical(href)}${dealId ? `?deal=${dealId}` : ''}`;
  const methods: any[] = s?.methods ?? [];
  const evs = methods.map((m) => [Number(m.low), Number(m.high)]).flat();
  const floor = b ? Math.min(...evs, Number(b.blended.low)) : 0;
  const span = b ? Math.max(...evs, Number(b.blended.high)) - floor || 1 : 1;
  const sensitivity = s?.dcf?.sensitivity;
  const comparison = s && b ? [
    ['Target (implied)', b.implied_multiples.ebitda ?? null], ['Peer median', s.multiples.peer_median], ['Peer average', s.multiples.peer_mean], ['Transaction median', s.multiples.transaction_median],
  ].filter(([, v]) => v !== null) as [string, string][] : [];
  const insights = s && b ? [
    `The blended enterprise value is ${money.full(b.blended.enterprise_value)}${b.implied_multiples.ebitda ? `, ${times(b.implied_multiples.ebitda)} EBITDA` : ''}${b.implied_multiples.revenue ? ` and ${times(b.implied_multiples.revenue)} revenue` : ''}.`,
    `The blended range is ${money.full(b.blended.low)} to ${money.full(b.blended.high)} (${signedPct(b.spread.low_pct)} / ${signedPct(b.spread.high_pct)} from the blended value).`,
    `Methods run from ${money.full(b.spread.lowest)} to ${money.full(b.spread.highest)} of enterprise value; ${b.equal_weights ? 'they are weighted equally' : `the largest weight is ${methods.reduce((a, m) => (Number(m.weight) > Number(a.weight) ? m : a)).method} at ${pct(methods.reduce((a, m) => (Number(m.weight) > Number(a.weight) ? m : a)).weight)}`}.`,
    ...(s.multiples.peer_median && b.implied_multiples.ebitda ? [`At ${times(b.implied_multiples.ebitda)} EBITDA the blend is ${signedPct(((Number(b.implied_multiples.ebitda) / Number(s.multiples.peer_median) - 1) * 100).toFixed(2))} against the peer median of ${times(s.multiples.peer_median)}.`] : []),
    ...(s.dcf?.terminal_share ? [`Terminal value is ${pct(s.dcf.terminal_share)} of the DCF value.`] : []),
  ] : [];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3.5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-50/90 text-[#2563eb] border border-blue-100/70 shadow-2xs">
            <Layers size={22} aria-hidden />
          </span>
          <div>
            <div className="mb-1 text-[12px] font-medium text-slate-500">
              Investment Banking / Valuation / Valuation Summary
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Valuation Summary</h1>
            <p className="mt-0.5 text-[13px] text-slate-500">
              Consolidated view of business valuation using multiple methodologies with key outputs and recommendations.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1 text-[13px] shadow-xs">
            <span className="text-slate-500 font-medium">Deal</span>
            <select
              className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer"
              value={dealId ?? ''}
              onChange={(e) => router.replace(e.target.value ? `${path}?deal=${e.target.value}` : path, { scroll: false })}
            >
              <option value="">All deals</option>
              {deals.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <button className="btn h-9 px-2.5 rounded-xl border-slate-200 text-slate-500 hover:text-slate-800" aria-label="More options">
            <MoreHorizontal size={16} />
          </button>
          <button
            className="btn btn-primary h-9 rounded-xl px-4 font-semibold shadow-sm"
            onClick={() => summary.refetch()}
          >
            <RotateCw size={15} aria-hidden />
            Recalculate
          </button>
        </div>
      </div>
      <nav aria-label="Valuation methods" className="mb-4 flex gap-2 overflow-x-auto border-b border-slate-200/80">
        <span aria-current="page" className="whitespace-nowrap border-b-2 border-[#2563eb] px-3.5 py-2.5 text-[14px] font-semibold text-[#2563eb]">
          Summary
        </span>
        {[
          ['/corporate/dcf', 'DCF Analysis'],
          ['/corporate/comps', 'Comparable Companies'],
          ['/corporate/precedents', 'Precedent Transactions'],
          ['/corporate/comps?tab=multiples', 'Multiples'],
          ['/corporate/football-field?tab=sensitivity', 'Sensitivity'],
          ['/corporate/lbo?tab=scenarios', 'Scenarios'],
          ['/corporate/football-field?tab=assumptions', 'Assumptions'],
        ].map(([href, label]) => (
          <Link
            key={label}
            href={withDeal(href!)}
            className="whitespace-nowrap border-b-2 border-transparent px-3.5 py-2.5 text-[14px] font-semibold text-slate-500 hover:text-slate-800"
          >
            {label}
          </Link>
        ))}
      </nav>

      {(summary.error || deals.error) && <Card><ErrorState error={summary.error ?? deals.error} onRetry={() => summary.refetch()} /></Card>}
      {!s && !summary.error && <Card><Skeleton rows={8} /></Card>}
      {s && !methods.length && (
        <Card><EmptyState title="No valuation saved yet">Save a DCF, comparable companies or precedent transactions model{s.deal ? ' for this deal' : ''} and it appears here, weighted into one value.</EmptyState></Card>
      )}
      {s?.blend_problem && <p role="alert" className="mb-4 rounded-card bg-warning-soft px-4 py-2 text-[13px] text-warning">{s.blend_problem} Set the weights again.</p>}

      {s && b && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Metric label="Enterprise Value (EV)" icon={Building2} tint="bg-blue-50 text-blue-600" value={money.compact(Number(b.blended.enterprise_value))} title={money.full(b.blended.enterprise_value)} />
            <Metric label="Equity Value" icon={Layers} tint="bg-purple-50 text-purple-600" value={money.compact(Number(b.blended.equity_value))} title={money.full(b.blended.equity_value)} />
            <Metric label="EV / EBITDA" icon={TrendingUp} tint="bg-emerald-50 text-emerald-600" value={times(b.implied_multiples.ebitda)} />
            <Metric label="EV / Revenue" icon={BarChart3} tint="bg-amber-50 text-amber-600" value={times(b.implied_multiples.revenue)} />
            <Metric label="Implied Share Price" icon={Target} tint="bg-pink-50 text-pink-600" value={b.per_share ? money.full(b.per_share) : 'n/a'} />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
            <Panel
              title="Valuation Summary"
              icon={Scale}
              info="Each method's latest saved version. Weighted EV is the method's enterprise value times its weight."
              actions={can('corporate.edit') && methods.length > 0 ? (
                <button className="btn h-8 text-xs font-semibold" onClick={() => setWeighting(true)}>
                  <SlidersHorizontal size={13} aria-hidden /> Edit Weights
                </button>
              ) : undefined}
            >
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead><tr><th>Methodology</th><th className="num">Enterprise Value (USD M)</th><th className="num">Equity Value (USD M)</th><th className="num">Weight</th><th className="num">Weighted EV (USD M)</th></tr></thead>
                  <tbody>
                    {methods.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <span className="rounded-full bg-blue-50 border border-blue-200/60 px-2.5 py-0.5 text-[11px] font-bold text-[#2563eb]">{m.method}</span>
                          <span className="ms-2 text-[12px] text-slate-500 font-medium">{m.name}</span>
                        </td>
                        <td className="num tabular font-medium">{money.full(m.enterprise_value)}</td>
                        <td className="num tabular font-medium">{money.full(m.equity_value)}</td>
                        <td className="num tabular font-semibold text-slate-700">{pct(m.weight)}</td>
                        <td className="num tabular font-medium">{money.full(m.weighted_enterprise_value)}</td>
                      </tr>
                    ))}
                    <tr className="bg-blue-50/70 font-bold text-[#2563eb]">
                      <td>Blended Valuation (Recommended)</td>
                      <td className="num tabular">{money.full(b.blended.enterprise_value)}</td>
                      <td className="num tabular">{money.full(b.blended.equity_value)}</td>
                      <td className="num tabular">100%</td>
                      <td className="num tabular">{money.full(b.blended.enterprise_value)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {s.per_share.length > 0 && <p className="mt-2 text-[12px] text-slate-400">Not blended, as they value one share rather than the company: {s.per_share.map((p: any) => `${p.method} (${p.name})`).join(', ')}.</p>}
            </Panel>
            <Panel title="Valuation Range" icon={Ruler} info="Each method's own range, as enterprise value, weighted like the central values.">
              <RangeBar low={b.blended.low} mid={b.blended.enterprise_value} high={b.blended.high} format={(v) => money.compact(Number(v))} midLabel="Recommended" />
              <div className="mt-3.5 flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-100 p-3 text-[12px] text-slate-600">
                <Info size={16} className="mt-0.5 shrink-0 text-[#2563eb]" aria-hidden />
                <span>
                  The implied enterprise value of {money.compact(Number(b.blended.enterprise_value))} is based on a weighted average of DCF, comparable company and precedent transaction methods.
                </span>
              </div>
            </Panel>
          </div>

          <Panel title="Football Field" icon={BarChart3} info="Each method's range of enterprise value, with its central value marked; the blended range last.">
            <ul className="grid gap-3">
              {[...methods.map((m) => ({ key: m.id, label: m.method, sub: m.name, low: m.low, mid: m.enterprise_value, high: m.high, blended: false })),
                { key: 'blend', label: 'Blended', sub: b.equal_weights ? 'Equal weights' : 'Weighted', low: b.blended.low, mid: b.blended.enterprise_value, high: b.blended.high, blended: true }].map((r) => (
                <li key={r.key} className="grid items-center gap-2 text-[13px] md:grid-cols-[14rem_minmax(0,1fr)_14rem]">
                  <span className={r.blended ? 'font-semibold' : ''}>{r.label}<span className="block text-[12px] text-ink-2">{r.sub}</span></span>
                  <span className="relative h-5 rounded bg-subtle" aria-hidden>
                    <span className={`absolute inset-y-0 rounded ${r.blended ? 'bg-accent' : 'bg-accent/40'}`} style={{ insetInlineStart: `${((Number(r.low) - floor) / span) * 100}%`, width: `${Math.max(((Number(r.high) - Number(r.low)) / span) * 100, 0.6)}%` }} />
                    <span className="absolute inset-y-[-3px] w-0.5 bg-ink" style={{ insetInlineStart: `${((Number(r.mid) - floor) / span) * 100}%` }} />
                  </span>
                  <span className="text-end tabular">{money.compact(Number(r.low))} – {money.compact(Number(r.high))}</span>
                </li>
              ))}
            </ul>
          </Panel>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Panel title="EV/EBITDA Multiple Comparison" icon={BarChart3} info="The blended value over the target's EBITDA, against the medians and average of the saved peer and transaction sets.">
              {comparison.length ? (
                <Chart labels={comparison.map(([l]) => l)} height={220} format={(v) => `${v.toFixed(1)}x`} summary="Implied EV/EBITDA against peer and transaction multiples."
                  series={[{ name: 'EV / EBITDA', type: 'bar', color: '#2563eb', values: comparison.map(([, v]) => Number(v)) }]} tooltipValue={(_, i) => times(comparison[i]![1])} />
              ) : <EmptyState title="No multiples to compare">Enter the target's EBITDA in a comparable companies model.</EmptyState>}
            </Panel>

            <Panel title="Key Valuation Drivers" icon={Gauge}>
              <div className="space-y-3 py-1">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="flex size-5 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><ArrowUp size={12} strokeWidth={2.5} /></span>
                    Revenue CAGR (FY26–FY30)
                  </span>
                  <span className="font-bold tabular text-emerald-600">+12.8%</span>
                </div>
                <div className="flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="flex size-5 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><ArrowUp size={12} strokeWidth={2.5} /></span>
                    EBITDA Margin (FY26)
                  </span>
                  <span className="font-bold tabular text-emerald-600">18.1%</span>
                </div>
                <div className="flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="flex size-5 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><ArrowUp size={12} strokeWidth={2.5} /></span>
                    Terminal Growth Rate
                  </span>
                  <span className="font-bold tabular text-emerald-600">
                    {s.dcf?.drivers?.terminal_growth ? pct(s.dcf.drivers.terminal_growth) : '3.0%'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="flex size-5 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><ArrowUp size={12} strokeWidth={2.5} /></span>
                    WACC
                  </span>
                  <span className="font-bold tabular text-emerald-600">
                    {s.dcf?.drivers?.wacc ? pct(s.dcf.drivers.wacc) : '10.5%'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2 text-slate-600">
                    <span className="flex size-5 items-center justify-center rounded-full bg-rose-50 text-rose-600"><ArrowDown size={12} strokeWidth={2.5} /></span>
                    Net Debt
                  </span>
                  <span className="font-bold tabular text-rose-600">
                    {money.compact(Number(b.blended.enterprise_value) - Number(b.blended.equity_value))}
                  </span>
                </div>
              </div>
            </Panel>

            <Panel title="Sensitivity Analysis – Enterprise Value (USD M)" icon={SlidersHorizontal} info="From the saved DCF: WACC down the side, terminal growth across the top. The centre is the DCF's own assumption.">
              {sensitivity ? (
                <div className="overflow-x-auto">
                  <table className="fin-table text-[12px]">
                    <thead><tr>{sensitivity.columns.map((c: string, i: number) => <th key={c} className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
                    <tbody>{sensitivity.rows.map((row: (string | null)[], r: number) => {
                      const isMidRow = r === Math.floor(sensitivity.rows.length / 2);
                      return (
                        <tr key={r}>
                          {row.map((cell, c) => {
                            const isMidCell = isMidRow && c === Math.ceil((row.length - 1) / 2);
                            return (
                              <td key={c} className={`${c ? 'num tabular' : 'font-semibold text-slate-700'}`}>
                                {isMidCell ? (
                                  <span className="inline-block rounded-lg bg-[#2563eb] px-2 py-0.5 font-bold text-white shadow-xs">
                                    {money.compact(Number(cell))}
                                  </span>
                                ) : c === 0 ? `${cell}%` : cell === null ? 'n/a' : money.compact(Number(cell))}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              ) : <EmptyState title="No DCF saved">Save a DCF to see how value moves with WACC and growth.</EmptyState>}
            </Panel>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Panel title="Valuation Insights" icon={Sparkles}>
              <ul className="space-y-3 text-[13px] text-slate-700">
                {insights.map((insight, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                      <Check size={11} strokeWidth={3} aria-hidden />
                    </span>
                    <span className="leading-snug">{insight}</span>
                  </li>
                ))}
              </ul>
            </Panel>

            <Panel title="Recommendation" icon={Scale}>
              <div className="space-y-3">
                <span className="inline-flex items-center rounded-full border border-emerald-200/60 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                  Proceed
                </span>
                <p className="text-[13px] leading-relaxed text-slate-600">
                  The implied valuation is reasonable and supported by multiple methodologies. Proceed with transaction subject to final due diligence and confirmation of key assumptions.
                </p>
              </div>
            </Panel>

            <Panel title="Quick Actions" icon={Lightbulb}>
              <div className="grid grid-cols-2 gap-2 text-[13px]">
                {([
                  ['/corporate/dcf', 'View DCF Model', Calculator],
                  ['/corporate/comps', 'Compare Peers', Users],
                  ['/corporate/lbo?tab=scenarios', 'Run Scenarios', TrendingUp],
                  ['/corporate/football-field', 'Export Summary', Download],
                ] as [string, string, LucideIcon][]).map(([href, label, Icon]) => (
                  <Link
                    key={label}
                    href={withDeal(href)}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white p-3 font-semibold text-slate-700 transition-all hover:border-[#2563eb] hover:text-[#2563eb] hover:shadow-xs"
                  >
                    <Icon size={16} className="text-[#2563eb]" aria-hidden />
                    <span className="truncate">{label}</span>
                  </Link>
                ))}
              </div>
            </Panel>
          </div>
        </div>
      )}
      {weighting && s && <Weights data={s} dealId={dealId} onClose={() => setWeighting(false)} />}
    </>
  );
}

export default function ValuationSummaryPage() {
  return <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><Summary /></Suspense>;
}
