'use client';

import { useQuery } from '@tanstack/react-query';
import { type QualityResult, QualityResults } from '@/components/data-quality-results';
import { Card, EmptyState, ErrorState, FinancialContext, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** Every sub-ledger and register against its control account, as at the end of the selected period. */
export default function ReconciliationCentrePage() {
  const { entity, period } = useWorkspace();
  const data = useQuery<{ as_of: string; results: QualityResult[] }>({
    queryKey: ['reconciliation-centre', entity.id, period?.id], enabled: Boolean(period),
    queryFn: () => api(`/data-quality/reconciliation?entityId=${entity.id}&periodId=${period!.id}`),
  });
  return (
    <>
      <PageHeader title="Reconciliation Centre" />
      <FinancialContext note={data.data ? `As at ${data.data.as_of}` : undefined} />
      {!period && <Card><EmptyState title="Choose a period">Reconciliations are as at the end of the period chosen at the top.</EmptyState></Card>}
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {period && !data.data && !data.error && <Card><Skeleton rows={8} /></Card>}
      {data.data && <QualityResults results={data.data.results} exportName={`reconciliation-${entity.name}-${data.data.as_of}.csv`} />}
    </>
  );
}
