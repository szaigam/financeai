'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card, EmptyState, ErrorState, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function CreditRiskPage() {
  const { entity, period, can } = useWorkspace();
  const client = useQueryClient();
  const asOf = period?.end_date ?? new Date().toISOString().slice(0, 10);
  const report = useQuery<any>({ queryKey: ['credit-risk', entity.id, asOf], queryFn: () => api(`/risk/credit?entityId=${entity.id}&asOf=${asOf}`) });
  const [rates, setRates] = useState<Record<number, string>>({});
  useEffect(() => { if (report.data) setRates(Object.fromEntries(report.data.buckets.map((b: any) => [b.sort_order, b.rate_percent]))); }, [report.data]);
  const refresh = () => client.invalidateQueries({ queryKey: ['credit-risk'] });
  const save = useMutation({ mutationFn: () => api('/risk/credit/rates', { method: 'PUT', body: { entityId: entity.id, rates: Object.entries(rates).map(([bucketOrder, ratePercent]) => ({ bucketOrder: Number(bucketOrder), ratePercent })) } }), onSuccess: refresh });
  const run = useMutation({ mutationFn: () => api('/risk/credit/allowance', { method: 'POST', body: { entityId: entity.id, asOf } }), onSuccess: refresh });
  const d = report.data;
  const manage = can('risk.manage');
  return (
    <>
      <PageHeader title="Credit risk" description={d ? `${d.exposure_basis} ${d.rates_basis}` : undefined} />
      <FinancialContext />
      {report.error && <Card><ErrorState error={report.error} onRetry={() => report.refetch()} /></Card>}
      {!d && !report.error && <Card><Skeleton rows={8} /></Card>}
      {d && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {[['Allowance required', d.required], ['Allowance on the ledger', d.existing], ['Adjustment needed', d.adjustment]].map(([label, value]) => (
              <div key={label} className="rounded-card border border-line bg-surface p-4"><p className="text-[12px] text-ink-2">{label}</p><p className="mt-1 text-[20px] font-semibold tabular"><Money value={value} /></p></div>
            ))}
          </div>
          <Card
            title={`Provision matrix at ${d.as_of}`}
            actions={manage && (
              <span className="flex gap-2">
                <button className="btn" disabled={save.isPending} onClick={() => save.mutate()}>Save rates</button>
                <button className="btn btn-primary" disabled={run.isPending || Number(d.adjustment) === 0} onClick={() => run.mutate()}>Send adjustment for approval</button>
              </span>
            )}
          >
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Aging</th><th className="num">Exposure</th><th className="num">Loss rate %</th><th className="num">Allowance</th></tr></thead>
                <tbody>{d.lines.map((l: any, i: number) => {
                  const bucket = d.buckets[i];
                  return (
                    <tr key={l.label}>
                      <td>{l.label}</td><td className="num"><Money value={l.exposure} /></td>
                      <td className="num">{manage ? <input aria-label={`Loss rate for ${l.label}`} inputMode="decimal" className="field tabular w-24 text-end" value={rates[bucket.sort_order] ?? ''} onChange={(e) => setRates({ ...rates, [bucket.sort_order]: e.target.value })} /> : l.rate_percent}</td>
                      <td className="num"><Money value={l.allowance} /></td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
            <FormError error={save.error ?? run.error} />
          </Card>
          <Card title={`Customer concentration. The top ${d.concentration.top_count} hold ${d.concentration.top_share_percent ?? 0}%.`}>
            {d.concentration.rows.length ? (
              <table className="fin-table"><thead><tr><th>Customer</th><th className="num">Owed</th><th className="num">Share %</th></tr></thead>
                <tbody>{d.concentration.rows.slice(0, 15).map((r: any) => <tr key={r.name}><td>{r.name}</td><td className="num"><Money value={r.amount} /></td><td className="num">{r.share_percent}</td></tr>)}</tbody></table>
            ) : <EmptyState title="Nothing is owed" />}
          </Card>
          <Card title="Allowance runs">
            {d.runs.length ? (
              <table className="fin-table"><thead><tr><th>At</th><th className="num">Required</th><th className="num">Adjustment</th><th>Status</th><th>Prepared by</th><th>Journal</th></tr></thead>
                <tbody>{d.runs.map((r: any) => <tr key={r.id}><td>{r.as_of}</td><td className="num"><Money value={r.required} /></td><td className="num"><Money value={r.adjustment} /></td><td><StatusBadge status={r.status} /></td><td>{r.created_by_name}</td><td>{r.journal_id ? <Link className="text-accent hover:underline" href={`/accounts/journals/${r.journal_id}`}>Open</Link> : '—'}</td></tr>)}</tbody></table>
            ) : <EmptyState title="No runs yet" />}
          </Card>
        </div>
      )}
    </>
  );
}
