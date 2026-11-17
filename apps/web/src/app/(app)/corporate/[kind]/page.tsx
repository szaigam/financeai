'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense, use } from 'react';
import { LBO_TABS } from '@/components/corporate/lbo-dashboard';
import { type DashboardTab, ModelDashboard } from '@/components/corporate/model-dashboard';
import { COMPS_TABS, PRECEDENTS_TABS } from '@/components/corporate/peers-dashboard';
import { type ModelKind, ModelResult } from '@/components/corporate/model-workspace';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** Model types with analysis tabs of their own. Every other type shows the engine's result under one Results tab. */
const CUSTOM_TABS: Record<string, DashboardTab[]> = { lbo: LBO_TABS, comps: COMPS_TABS, precedents: PRECEDENTS_TABS };
const RESULTS: DashboardTab[] = [{ id: 'results', label: 'Results', render: (view) => <ModelResult result={view.result} /> }];

/**
 * Every model type opens in the same frame: the page header from the menu, the deal and model pickers, the analysis
 * tabs and the assumptions editor. A model is chosen per deal when its menu item sits in the same menu group as Deal
 * Management (model_kinds.module_code); otherwise it belongs to the company.
 */
export default function ModelPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind: code } = use(params);
  const { modules } = useWorkspace();
  const kinds = useQuery<(ModelKind & { module_code: string | null })[]>({ queryKey: ['model-kinds'], queryFn: () => api('/corporate/kinds') });
  const kind = kinds.data?.find((k) => k.code === code);
  if (kinds.error) return <><PageHeader title="Financial model" /><Card><ErrorState error={kinds.error} onRetry={() => kinds.refetch()} /></Card></>;
  if (!kinds.data) return <Card><Skeleton rows={8} /></Card>;
  if (!kind) return <><PageHeader title="Financial model" /><Card><EmptyState title="This model type does not exist" /></Card></>;
  const group = modules.find((m) => m.code === kind.module_code)?.parent_code;
  const byDeal = Boolean(group) && group === modules.find((m) => m.code === 'deals')?.parent_code;
  return (
    <Suspense fallback={<Card><Skeleton rows={8} /></Card>}>
      <ModelDashboard key={kind.code} kind={kind} byDeal={byDeal} description={kind.description} tabs={CUSTOM_TABS[kind.code] ?? RESULTS} />
    </Suspense>
  );
}
