'use client';

import { useQuery } from '@tanstack/react-query';
import { BarChart3, GitBranch, Plus, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface PlanVersion {
  id: string;
  kind: 'BUDGET' | 'FORECAST';
  name: string;
  status: string;
  plan_year: number;
  start_month: string;
  months: number;
  created_by_name: string;
  created_at: string;
}

export default function PlanningPage() {
  const { entity, user, can } = useWorkspace();

  const budgetsQuery = useQuery<PlanVersion[]>({
    queryKey: ['planning-versions', entity.id, 'BUDGET'],
    queryFn: ({ signal }) => api(`/planning/versions?entityId=${entity.id}&kind=BUDGET`, { signal }),
    enabled: can('planning.read') || can('planning.edit'),
  });

  const forecastsQuery = useQuery<PlanVersion[]>({
    queryKey: ['planning-versions', entity.id, 'FORECAST'],
    queryFn: ({ signal }) => api(`/planning/versions?entityId=${entity.id}&kind=FORECAST`, { signal }),
    enabled: can('planning.read') || can('planning.edit'),
  });

  const budgets = budgetsQuery.data ?? [];
  const forecasts = forecastsQuery.data ?? [];

  const approvedBudgets = budgets.filter((b) => b.status === 'APPROVED' || b.status === 'LOCKED');
  const activeForecasts = forecasts.filter((f) => f.status !== 'REJECTED');

  // Last 5 across both kinds by created_at
  const recent = [...budgets, ...forecasts]
    .sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
    .slice(0, 8);

  const isLoading = budgetsQuery.isPending || forecastsQuery.isPending;
  const isError = budgetsQuery.error || forecastsQuery.error;

  const quickLinks = [
    { href: '/planning/budgets', label: 'Budgets', description: 'Create and manage annual budgets', icon: BarChart3, color: 'text-accent' },
    { href: '/planning/forecasts', label: 'Forecasts', description: 'Rolling and statistical forecasts', icon: TrendingUp, color: 'text-positive' },
    { href: '/planning/scenarios', label: 'Scenario comparison', description: 'Compare versions side-by-side', icon: GitBranch, color: 'text-info' },
    { href: '/planning/variance', label: 'Variance analysis', description: 'Budget vs actual reporting', icon: BarChart3, color: 'text-warning' },
  ];

  return (
    <>
      <PageHeader
        title="Planning"
        description="Budgets, forecasts, and variance analysis for financial planning."
        actions={
          can('planning.edit') ? (
            <>
              <Link className="btn" href="/planning/forecasts">
                <Plus size={15} aria-hidden /> New forecast
              </Link>
              <Link className="btn btn-primary" href="/planning/budgets">
                <Plus size={15} aria-hidden /> New budget
              </Link>
            </>
          ) : undefined
        }
      />

      {/* Summary cards */}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-card border border-line bg-surface p-4">
          <p className="text-[13px] text-ink-2">Total budget versions</p>
          <p className="mt-1 text-[28px] font-semibold tabular">{isLoading ? '—' : budgets.length}</p>
        </div>
        <div className="rounded-card border border-line bg-surface p-4">
          <p className="text-[13px] text-ink-2">Approved budgets</p>
          <p className="mt-1 text-[28px] font-semibold tabular text-positive">{isLoading ? '—' : approvedBudgets.length}</p>
        </div>
        <div className="rounded-card border border-line bg-surface p-4">
          <p className="text-[13px] text-ink-2">Active forecasts</p>
          <p className="mt-1 text-[28px] font-semibold tabular text-accent">{isLoading ? '—' : activeForecasts.length}</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        {/* Recent versions */}
        <div className="xl:col-span-2">
          <Card title="Recent versions">
            {isLoading && <Skeleton rows={6} />}
            {isError && <ErrorState error={budgetsQuery.error ?? forecastsQuery.error} onRetry={() => { budgetsQuery.refetch(); forecastsQuery.refetch(); }} />}
            {!isLoading && !isError && recent.length === 0 && (
              <EmptyState title="No planning versions yet" requires="planning.edit">
                Create your first budget or forecast to get started.
              </EmptyState>
            )}
            {!isLoading && !isError && recent.length > 0 && (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Kind</th>
                      <th>Fiscal year</th>
                      <th>Status</th>
                      <th>Created by</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <Link
                            href={`/planning/budgets/${v.id}`}
                            className="text-accent hover:underline"
                          >
                            {v.name}
                          </Link>
                        </td>
                        <td>
                          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[12px] font-medium ${v.kind === 'BUDGET' ? 'bg-accent-soft text-accent' : 'bg-positive-soft text-positive'}`}>
                            {v.kind === 'BUDGET' ? 'Budget' : 'Forecast'}
                          </span>
                        </td>
                        <td className="tabular">{v.plan_year}</td>
                        <td><StatusBadge status={v.status} /></td>
                        <td>{v.created_by_name}</td>
                        <td className="whitespace-nowrap">{formatDate(v.created_at, user.locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* Quick links */}
        <div>
          <Card title="Quick links">
            <ul className="divide-y divide-line">
              {quickLinks.map(({ href, label, description, icon: Icon, color }) => (
                <li key={href}>
                  <Link href={href} className="flex items-start gap-3 px-4 py-3 hover:bg-surface-2 transition-colors">
                    <Icon size={18} className={`mt-0.5 shrink-0 ${color}`} aria-hidden />
                    <div>
                      <p className="text-[14px] font-medium">{label}</p>
                      <p className="text-[12px] text-ink-2">{description}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
