'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, FileText, Info, Printer, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { DashboardFilters, type DashboardFilterState } from '@/components/dashboard-filters';
import { Change, Panel } from '@/components/finance';
import { ExportModal } from '@/components/overview/export-modal';
import { KpiScorecardPanel } from '@/components/overview/kpi-scorecard-panel';
import { PerformanceAnalytics } from '@/components/overview/performance-analytics';
import { Card, EmptyState, ErrorState, Money, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export type Range = 'MTD' | 'QTD' | 'YTD';
export const RANGES: { id: Range; label: string; hint: string }[] = [
  { id: 'MTD', label: 'Month', hint: 'This month against the month before' },
  { id: 'QTD', label: 'Quarter to date', hint: 'Fiscal quarter to date against the same months of the quarter before' },
  { id: 'YTD', label: 'Year to date', hint: 'Fiscal year to date against the same months a year earlier' },
];

export function useFinanceOverview(range: Range, targetCurrency?: string | null, dimensionId?: string | null) {
  const { entity, period } = useWorkspace();
  return useQuery<any>({
    queryKey: ['finance-overview', entity.id, period?.id, range, targetCurrency, dimensionId],
    enabled: Boolean(entity.id && period?.id),
    queryFn: ({ signal }) => {
      let url = `/reports/overview?entityId=${entity.id}&periodId=${period!.id}&range=${range}`;
      if (targetCurrency && targetCurrency !== entity.functional_currency) {
        url += `&targetCurrency=${encodeURIComponent(targetCurrency)}`;
      }
      if (dimensionId) {
        url += `&dimensionId=${encodeURIComponent(dimensionId)}`;
      }
      return api(url, { signal });
    },
  });
}

/** The statement summary as a CSV, exactly as calculated. */
export function summaryCsv(d: any): (string | null)[][] {
  return [
    ['Measure', d.current.label, d.previous.label, 'Variance', 'Change %'],
    ...d.summary.map((s: any) => [s.label, s.current, s.previous, s.change, s.change_pct]),
  ];
}


// ================= MODULAR GRID HELPER PANELS =================
function SummaryTable({ data }: { data: any }) {
  return (
    <Panel
      title="Financial Statement Movement & Variance"
      icon={FileText}
      info="Statement summary lines dynamically aggregated from posted double-entry journals for the active range against the comparison range."
    >
      <div className="overflow-auto">
        <table className="fin-table">
          <thead>
            <tr>
              <th>Measure</th>
              <th className="num">{data.current.label}</th>
              <th className="num">{data.previous.label}</th>
              <th className="num">Variance</th>
              <th className="num">Change %</th>
            </tr>
          </thead>
          <tbody>
            {data.summary.map((s: any) => (
              <tr key={s.measure}>
                <td>
                  <Link
                    href="/accounts/statements"
                    className="font-medium text-ink hover:text-accent hover:underline inline-flex items-center gap-1.5"
                    title={`Inspect underlying accounts for ${s.label}`}
                  >
                    <span>{s.label}</span>
                    <span className="text-[11px] text-ink-3">↗</span>
                  </Link>
                </td>
                <td className="num"><Money value={s.current} /></td>
                <td className="num"><Money value={s.previous} /></td>
                <td className="num"><Money value={s.change} /></td>
                <td className="num">
                  {s.change_pct === null ? (
                    <span className="text-ink-3">—</span>
                  ) : (
                    <Change pct={s.change_pct} label="" goodWhenUp={s.rise_is_good} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export interface FinanceOverviewProps {
  range?: Range;
  onRangeChange?: (range: Range) => void;
}

export function FinanceOverview({ range = 'MTD', onRangeChange }: FinanceOverviewProps) {
  const { entity, period, periods, setPeriodId } = useWorkspace();

  // Synchronized Filter State
  const [filters, setFilters] = useState<DashboardFilterState>({
    range,
    basis: 'actual',
    comparison: 'previous',
    dimensionId: null,
    targetCurrency: null,
    isConsolidated: false,
  });

  // Keep filters.range in sync with parent prop
  useEffect(() => {
    if (range && range !== filters.range) {
      setFilters((prev) => ({ ...prev, range }));
    }
  }, [range]);

  const handleFiltersChange = (next: DashboardFilterState) => {
    setFilters(next);
    if (next.range !== range && onRangeChange) {
      onRangeChange(next.range);
    }
  };

  const [isExportOpen, setIsExportOpen] = useState(false);

  // Queries
  const overviewQuery = useQuery<any>({
    queryKey: ['finance-overview', entity.id, period?.id, filters.range, filters.targetCurrency, filters.dimensionId],
    enabled: Boolean(entity.id && period?.id),
    queryFn: ({ signal }) => {
      let url = `/reports/overview?entityId=${entity.id}&periodId=${period!.id}&range=${filters.range}`;
      if (filters.targetCurrency && filters.targetCurrency !== entity.functional_currency) {
        url += `&targetCurrency=${encodeURIComponent(filters.targetCurrency)}`;
      }
      if (filters.dimensionId) {
        url += `&dimensionId=${encodeURIComponent(filters.dimensionId)}`;
      }
      return api(url, { signal });
    },
  });

    if (!period) {
    return (
      <Card>
        <EmptyState title="Choose a period to inspect the financial overview">
          Select an active accounting period from the top selector or upload financial records to begin.
        </EmptyState>
      </Card>
    );
  }

  if (overviewQuery.isPending) {
    return (
      <div className="space-y-4">
        <div className="h-12 animate-pulse rounded-[10px] bg-subtle" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-[120px] animate-pulse rounded-[12px] bg-subtle" />
          ))}
        </div>
        <Card className="mt-4"><Skeleton rows={10} /></Card>
      </div>
    );
  }

  if (overviewQuery.error) {
    return (
      <Card>
        <ErrorState error={overviewQuery.error} onRetry={() => overviewQuery.refetch()} />
      </Card>
    );
  }

  const o = overviewQuery.data;
  if (!o) return null;

  const prevLabel = o.previous?.label || 'prior period';

  const hasFigures = o.trend?.monthly?.some((m: any) =>
    [m.revenue, m.expenses, m.cash, m.total_assets].some((v) => v !== null && Number(v) !== 0),
  );

  if (!hasFigures) {
    const withFigures = (periods || []).filter((p) => p.id !== period.id);
    return (
      <div className="space-y-4">
        <DashboardFilters
          filters={filters}
          onChange={handleFiltersChange}
          conversionInfo={o.conversion}
        />
        <Card>
          <EmptyState title={`No posted figures for ${period.name}`}>
            {withFigures.length ? (
              <span className="flex flex-col items-center gap-2">
                Figures are posted in other periods. Switch to:
                <span className="flex flex-wrap justify-center gap-2 mt-2">
                  {withFigures.slice(0, 6).map((p) => (
                    <button key={p.id} className="btn" onClick={() => setPeriodId(p.id)}>
                      {p.name}
                    </button>
                  ))}
                </span>
              </span>
            ) : (
              <>
                Post journals or <Link className="text-accent hover:underline" href="/accounts/statements">view financial statements</Link> to populate the Command Centre.
              </>
            )}
          </EmptyState>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {(o.current as any)?.data_basis === 'ANNUAL_LUMP_SUM' && (
        <div
          role="note"
          className="no-print flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-[12.5px] text-amber-900"
        >
          <Info size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
          <div>
            <span className="font-semibold">Annual statement basis detected:</span> Income Statement balances for this period were imported as an annual total ({(o.current as any)?.period_days ?? 365}-day fiscal period). Monthly figures without underlying monthly transactions represent the annual posting rather than actual monthly activity.
          </div>
        </div>
      )}
      {/* Top Executive Controls Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-2.5 shadow-sm">
        <p className="text-[12px] text-ink-2">Statement figures and their movement, margins and KPI targets. The whole-company dashboards are under Executive Dashboard.</p>

        <div className="flex items-center gap-2">
          <button
            onClick={() => overviewQuery.refetch()}
            disabled={overviewQuery.isFetching}
            className="btn btn-sm inline-flex items-center gap-1.5 text-slate-700 hover:text-indigo-600"
            title="Refresh financial data"
          >
            <RefreshCw size={13} className={overviewQuery.isFetching ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <button
            onClick={() => setIsExportOpen(true)}
            className="btn btn-sm inline-flex items-center gap-1.5 font-medium"
            title="Export full financial overview"
          >
            <Download size={13} />
            <span>Export Report</span>
          </button>

          <button
            onClick={() => window.print()}
            className="btn btn-sm inline-flex items-center gap-1.5"
            title="Print or Save as PDF"
          >
            <Printer size={13} />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {/* 1. Global Unified Dashboard Filters */}
      <DashboardFilters
        filters={filters}
        onChange={handleFiltersChange}
        conversionInfo={o.conversion}
      />

      <div className="space-y-6">
        <section aria-label="Financial Performance Analytics">
          <PerformanceAnalytics
            trend={o.trend}
            margins={o.margins}
            waterfall={o.waterfall || []}
            expenseAnalytics={o.expense_analytics || { composition: {}, top_accounts: [] }}
            current={o.current}
            previousLabel={prevLabel}
          />
        </section>
        <section aria-label="Financial Movement and Statement Summary">
          <SummaryTable data={o} />
        </section>
        <section aria-label="KPI Target Scorecard">
          <KpiScorecardPanel periodId={period.id} />
        </section>
      </div>

      {/* Export Modal */}
      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        overviewData={o}
        range={filters.range}
      />
    </div>
  );
}
