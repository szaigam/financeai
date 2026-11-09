'use client';

import { useQuery } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import { Suspense } from 'react';
import type { DashboardTab } from '@/components/corporate/model-dashboard';
import { ModelDashboard } from '@/components/corporate/model-dashboard';
import type { ModelKind } from '@/components/corporate/model-workspace';
import { Card, ErrorState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';

/** A forecasting page over the company's saved three-statement models. */
export function ForecastPage(props: { title: string; icon: LucideIcon; description: string; tabs: DashboardTab[]; links: { href: string; label: string }[] }) {
  const kinds = useQuery<ModelKind[]>({ queryKey: ['model-kinds'], queryFn: () => api('/corporate/kinds') });
  const kind = kinds.data?.find((k) => k.code === 'projection');
  if (kinds.error) return <Card><ErrorState error={kinds.error} onRetry={() => kinds.refetch()} /></Card>;
  if (!kind) return <Card><Skeleton rows={8} /></Card>;
  return <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><ModelDashboard kind={kind} byDeal={false} {...props} /></Suspense>;
}
