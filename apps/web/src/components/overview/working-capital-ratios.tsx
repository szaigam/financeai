'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Clock, Scale, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Chart, type ChartSeries } from '@/components/chart';
import { Panel, Segmented, useMoney } from '@/components/finance';
import { Money, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS } from '@/lib/chart-theme';

interface Props {
  asOf: string;
  periodId?: string;
}

/**
 * Working capital, the ratio register and the published scores, each read from the engine: receivable and payable
 * ageing from the sub-ledgers, ratios with their formulas and review flags from the ratio report (limits held per ratio
 * in ratio_definitions), and Altman, Piotroski and Beneish with their zones. A figure the engine could not produce is
 * shown as not available with its reason, never as zero, and nothing is judged against a number written here.
 */
export function WorkingCapitalAndRatios({ asOf, periodId }: Props) {
  const { entity } = useWorkspace();
  const money = useMoney();
  const [category, setCategory] = useState<string>('ALL');

  const ar = useQuery<any>({ queryKey: ['subledger-aging-ar', entity.id, asOf], queryFn: () => api(`/subledger/AR/aging?entityId=${entity.id}&asOf=${asOf}`), staleTime: 60_000 });
  const ap = useQuery<any>({ queryKey: ['subledger-aging-ap', entity.id, asOf], queryFn: () => api(`/subledger/AP/aging?entityId=${entity.id}&asOf=${asOf}`), staleTime: 60_000 });
  const ratios = useQuery<any>({
    queryKey: ['analysis-ratios', entity.id, periodId, 'ytd', 'year', 'entity'], enabled: Boolean(periodId),
    queryFn: ({ signal }) => api(`/analysis/ratios?entityId=${entity.id}&periodId=${periodId}&view=ytd&compare=year`, { signal }),
  });
  const scores = useQuery<any>({
    queryKey: ['analysis-scores', entity.id, periodId], enabled: Boolean(periodId), retry: false, staleTime: 120_000,
    queryFn: () => api(`/analysis/scores?entityId=${entity.id}&periodId=${periodId}`),
  });

  const buckets: string[] = ar.data?.buckets ?? ap.data?.buckets ?? [];
  const series: ChartSeries[] = [
    { name: 'Receivables', type: 'bar', values: buckets.map((b) => (ar.data?.totals?.[b] === undefined ? null : Number(ar.data.totals[b]))), color: CHART_TOKENS.accent },
    { name: 'Payables', type: 'bar', values: buckets.map((b) => (ap.data?.totals?.[b] === undefined ? null : Number(ap.data.totals[b]))), color: CHART_TOKENS.negative },
  ];
  const categories: { code: string; label: string }[] = ratios.data?.categories ?? [];
  const rows: any[] = (ratios.data?.ratios ?? []).filter((r: any) => category === 'ALL' || r.category_code === category);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Panel
        title="Receivables and payables ageing" icon={Clock} info="Open customer invoices and vendor bills by how long they are overdue, from the sub-ledgers."
        actions={<span className="flex items-center gap-2 text-[12px]"><Link href="/accounting/receivables" className="font-semibold text-accent hover:underline">Receivables</Link><span className="text-ink-3">·</span><Link href="/accounting/payables" className="font-semibold text-accent hover:underline">Payables</Link></span>}
      >
        <div className="mb-3 grid grid-cols-2 gap-3">
          {[['Receivables', ar.data], ['Payables', ap.data]].map(([label, d]: any) => (
            <div key={label} className="rounded-control border border-line bg-canvas p-3">
              <span className="text-[11px] font-semibold text-ink-2">{label}</span>
              <p className="mt-1 text-[20px] font-bold tabular text-ink">{d ? <Money value={d.total} /> : <span className="text-[13px] font-normal text-ink-2">Not available</span>}</p>
              <span className="text-[11px] text-ink-2">Overdue: {d ? <b><Money value={d.overdue} /></b> : 'not available'}</span>
            </div>
          ))}
        </div>
        {buckets.length ? (
          <Chart horizontal noPeriodCompare labels={buckets} series={series} height={200} summary="Receivables and payables by ageing bucket." format={money.compact}
            tooltipValue={(si, di) => (series[si].values[di] === null ? 'No figure' : `${money.full(String(series[si].values[di]))} ${entity.functional_currency}`)} />
        ) : <p className="py-10 text-center text-[13px] text-ink-2">No open invoices or bills in the sub-ledgers at {asOf}.</p>}
      </Panel>

      <Panel
        title="Ratio register" icon={Scale} info="Every ratio the engine calculates, with its formula. Flagged ratios are outside the review limits set for them."
        actions={categories.length ? <Segmented label="Category" value={category} onChange={setCategory} options={[{ id: 'ALL', label: 'All' }, ...categories.map((c) => ({ id: c.code, label: c.label }))]} /> : undefined}
      >
        {!ratios.data ? <Skeleton rows={6} /> : (
          <div className="max-h-[320px] overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Ratio</th><th>Formula</th><th className="num">Value</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ratio_key}>
                    <td><span className="font-semibold text-ink">{r.label}</span>{r.review && <span className="ms-1.5 rounded-full bg-warning-soft px-1.5 text-[10.5px] font-semibold text-warning">Review</span>}</td>
                    <td className="font-mono text-[11px] text-ink-2">{r.formula}</td>
                    <td className="num font-semibold">{r.value === null || r.value === undefined ? <span className="text-[12px] font-normal text-ink-2" title={r.reason ?? undefined}>Not available</span> : `${r.value}${r.suffix ?? ''}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="lg:col-span-2">
        <Panel title="Distress, strength and earnings-quality scores" icon={ShieldAlert} info="Published models applied to the posted ledger; zones as held for each model."
          actions={<Link href="/intelligence/financial-health" className="text-[12px] font-semibold text-accent hover:underline">Financial Health Analysis</Link>}>
          {scores.isLoading ? <Skeleton rows={4} /> : scores.data?.scores?.length ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {scores.data.scores.map((s: any) => (
                <div key={s.code} className="flex flex-col justify-between rounded-control border border-line bg-surface p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div><p className="text-[14px] font-bold text-ink">{s.label}</p><p className="text-[11px] text-ink-2">{s.applicability}</p></div>
                      {s.value !== null && s.zone && (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${s.zone.tone === 'positive' ? 'bg-positive-soft text-positive' : s.zone.tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-negative-soft text-negative'}`}>{s.zone.label}</span>
                      )}
                    </div>
                    {s.value !== null ? <p className="mt-3 text-[28px] font-extrabold tabular text-ink">{s.value}</p> : (
                      <div className="mt-3 rounded-lg bg-warning-soft p-2.5 text-[12px] text-warning">
                        <span className="flex items-center gap-1 font-bold"><AlertTriangle size={13} aria-hidden />Missing inputs</span>
                        <ul className="mt-1 list-disc space-y-0.5 ps-4 text-[11px]">{s.missing?.slice(0, 3).map((m: string) => <li key={m}>{m}</li>)}</ul>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex justify-between border-t border-line pt-2 text-[11px] text-ink-2">
                    <span>{s.source}</span>
                    <Link href="/intelligence/financial-health" className="flex items-center gap-0.5 text-accent hover:underline">Details <ChevronRight size={12} aria-hidden /></Link>
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="py-6 text-center text-[13px] text-ink-2">{scores.error ? 'The scores could not be loaded.' : 'The engine returned no scores for this period.'}</p>}
        </Panel>
      </div>
    </div>
  );
}
