'use client';

import { useQuery } from '@tanstack/react-query';
import { Calculator, Database, Handshake, Users } from 'lucide-react';
import Link from 'next/link';
import { Suspense, use } from 'react';
import { LBO_TABS } from '@/components/corporate/lbo-dashboard';
import { type DashboardTab, ModelDashboard } from '@/components/corporate/model-dashboard';
import { COMPS_TABS, PRECEDENTS_TABS } from '@/components/corporate/peers-dashboard';
import { type ModelKind, ModelResult, ModelWorkspace } from '@/components/corporate/model-workspace';
import { Card, EmptyState, ErrorState, FinancialContext, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';

/** Model types with a dashboard of their own; every other type opens the assumptions workspace directly. */
const DASHBOARDS: Record<string, { tabs: DashboardTab[]; icon: typeof Database; description: string; title: string }> = {
  lbo: { title: 'LBO Modelling (Leveraged Buyout)', tabs: LBO_TABS, icon: Database, description: 'Acquisition returns, financing structure and investor outcomes, from the assumptions saved for the deal.' },
  dcf: { title: 'DCF Analysis', tabs: [{ id: 'valuation', label: 'Valuation', render: (view) => <ModelResult result={view.result} /> }], icon: Calculator, description: 'Discounted cash flow value of the business, from the forecast and rates saved for the deal.' },
  comps: { title: 'Comparable Companies', tabs: COMPS_TABS, icon: Users, description: 'Peer company trading multiples applied to the target to give a valuation benchmark.' },
  precedents: { title: 'Precedent Transactions', tabs: PRECEDENTS_TABS, icon: Handshake, description: 'Multiples paid in past transactions, and the value they imply for the target.' },
};

export default function ModelPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind: code } = use(params);
  const kinds = useQuery<ModelKind[]>({ queryKey: ['model-kinds'], queryFn: () => api('/corporate/kinds') });
  const kind = kinds.data?.find((k) => k.code === code);
  const dashboard = DASHBOARDS[code];
  if (dashboard && kind) return <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><ModelDashboard kind={kind} {...dashboard} /></Suspense>;
  return (
    <>
      <PageHeader title={kind?.label ?? 'Financial model'} description={kind?.description} actions={<Link className="btn" href="/corporate">All models</Link>} />
      <FinancialContext note="A model, not actuals" />
      {kinds.error && <Card><ErrorState error={kinds.error} onRetry={() => kinds.refetch()} /></Card>}
      {!kinds.data && !kinds.error && <Card><Skeleton rows={8} /></Card>}
      {kinds.data && !kind && <Card><EmptyState title="This model type does not exist" /></Card>}
      {kind && <ModelWorkspace key={kind.code} kind={kind} />}
    </>
  );
}
