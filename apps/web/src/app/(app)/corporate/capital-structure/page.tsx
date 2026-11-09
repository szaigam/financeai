'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, EmptyState, ErrorState, FinancialContext, Money, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function CapitalStructurePage() {
  const { entity, period } = useWorkspace();
  const report = useQuery<any>({
    queryKey: ['capital-structure', entity.id, period?.id], enabled: Boolean(period),
    queryFn: () => api(`/corporate/capital-structure?entityId=${entity.id}&periodId=${period!.id}`),
  });
  const d = report.data;
  return (
    <>
      <PageHeader title="Capital structure" description={d?.basis} />
      <FinancialContext />
      {!period && <Card><EmptyState title="Choose a period" /></Card>}
      {report.error && <Card><ErrorState error={report.error} onRetry={() => report.refetch()} /></Card>}
      {period && !d && !report.error && <Card><Skeleton rows={6} /></Card>}
      {d && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[['Total debt', d.total_debt], ['Cash', d.cash], ['Net debt', d.net_debt], ['Equity', d.equity]].map(([label, value]) => (
              <div key={label} className="rounded-card border border-line bg-surface p-4"><p className="text-[12px] text-ink-2">{label}</p><p className="mt-1 text-[20px] font-semibold tabular"><Money value={value} /></p></div>
            ))}
          </div>
          <Card title={`Leverage at ${d.as_of}`}>
            {d.ratios.length ? (
              <table className="fin-table">
                <thead><tr><th>Ratio</th><th className="num">Value</th><th className="num">Prior year</th><th>Formula</th></tr></thead>
                <tbody>{d.ratios.map((r: any) => <tr key={r.ratio_key}><td>{r.label}</td><td className="num">{r.value === null ? <span title={r.reason}>Not available</span> : `${r.value}${r.suffix}`}</td><td className="num">{r.comparative === null ? '—' : `${r.comparative}${r.suffix}`}</td><td className="text-[12px] text-ink-2">{r.formula}</td></tr>)}</tbody>
              </table>
            ) : <EmptyState title="No leverage ratios are defined" />}
          </Card>
        </>
      )}
    </>
  );
}
