'use client';

import { useQuery } from '@tanstack/react-query';
import { type QualityResult, QualityResults } from '@/components/data-quality-results';
import { SourceConflicts } from '@/components/source-conflicts';
import { Card, EmptyState, ErrorState, FinancialContext, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** Checks on the ledger for the selected period: trial balance, suspense, wrong-side balances, duplicates, mapping, imports. */
export default function DataValidationPage() {
  const { entity, period } = useWorkspace();
  const data = useQuery<{ from: string; to: string; results: QualityResult[] }>({
    queryKey: ['data-validation', entity.id, period?.id], enabled: Boolean(period),
    queryFn: () => api(`/data-quality/validation?entityId=${entity.id}&periodId=${period!.id}`),
  });
  return (
    <>
      <PageHeader title="Data Validation" />
      <FinancialContext note={data.data ? `${data.data.from} to ${data.data.to}` : undefined} />
      {!period && <Card><EmptyState title="Choose a period">Checks run on the period chosen at the top.</EmptyState></Card>}
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {period && !data.data && !data.error && <Card><Skeleton rows={8} /></Card>}
      {data.data && <QualityResults results={data.data.results} exportName={`validation-${entity.name}-${data.data.to}.csv`} />}
      {period && <div className="mt-4"><SourceConflicts periodId={period.id} /></div>}
    </>
  );
}
