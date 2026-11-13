'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertCircle,
  Download,
  Filter,
  Layers,
  LineChart as LineIcon,
  RefreshCw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { WorkingCapitalCharts } from './working-capital-charts';
import { WorkingCapitalDrawer } from './working-capital-drawer';
import { WorkingCapitalExportModal } from './working-capital-export-modal';
import { WorkingCapitalIntelligence } from './working-capital-intelligence';
import { WorkingCapitalKpiGrid } from './working-capital-kpi-grid';
import { WorkingCapitalCycle } from '@/components/financial-ui/working-capital-cycle';
import { WorkingCapitalReconciliation } from './working-capital-reconciliation';
import { WorkingCapitalTable } from './working-capital-table';
import type { OverviewReportData, WorkingCapitalReportData } from './types';

interface WorkingCapitalDashboardProps {
  view: string;
  compare: string;
  onBasisChange?: (basis: string) => void;
  onCompareChange?: (compare: string) => void;
}

export function WorkingCapitalDashboard({
  view,
  compare,
  onBasisChange,
  onCompareChange,
}: WorkingCapitalDashboardProps) {
  const { entity, period } = useWorkspace();
  const [selectedMetric, setSelectedMetric] = useState<string | null>(null);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [basisMode, setBasisMode] = useState<'entity' | 'average' | 'closing'>('entity');

  // 1. Fetch official working capital data
  const wcQuery = useQuery<WorkingCapitalReportData>({
    queryKey: ['analysis', 'working-capital', entity.id, period?.id, view, compare, basisMode],
    enabled: Boolean(period),
    queryFn: ({ signal }) =>
      api(
        `/analysis/working-capital?entityId=${entity.id}&periodId=${period!.id}&view=${view}&compare=${compare}${basisMode === 'entity' ? '' : `&basis=${basisMode}`}`,
        { signal }
      ),
    staleTime: 60_000,
  });

  // 2. Fetch monthly trend series for ECharts
  const overviewRange = view === 'period' ? 'MTD' : 'YTD';
  const overviewQuery = useQuery<OverviewReportData>({
    queryKey: ['reports', 'overview', entity.id, period?.id, overviewRange],
    enabled: Boolean(period),
    queryFn: ({ signal }) =>
      api(
        `/reports/overview?entityId=${entity.id}&periodId=${period!.id}&range=${overviewRange}`,
        { signal }
      ),
    staleTime: 60_000,
  });

  if (!period) {
    return (
      <Card>
        <EmptyState title="Please select an active accounting period" />
      </Card>
    );
  }

  if (wcQuery.isPending || overviewQuery.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton rows={6} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Skeleton rows={8} />
          <Skeleton rows={8} />
        </div>
      </div>
    );
  }

  if (wcQuery.error) {
    return (
      <Card>
        <ErrorState error={wcQuery.error} onRetry={() => wcQuery.refetch()} />
      </Card>
    );
  }

  const data = wcQuery.data;
  if (!data) {
    return (
      <Card>
        <EmptyState title="No working capital records found for this period" />
      </Card>
    );
  }

  const trendMonths = overviewQuery.data?.trend?.monthly || [];
  const trendQuarterly = overviewQuery.data?.trend?.quarterly || [];
  const trendYearly = overviewQuery.data?.trend?.yearly || [];

  const ratiosMap = new Map((data.ratios || []).map((r) => [r.ratio_key, r]));
  const dsoRatio = ratiosMap.get('dso');
  const dioRatio = ratiosMap.get('dio');
  const dpoRatio = ratiosMap.get('dpo');
  const cccRatio = ratiosMap.get('cash_conversion_cycle');

  return (
    <div className="space-y-6">
      {/* Executive Filter & Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <Activity size={18} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[14px] font-bold text-slate-900">
                Working Capital & Treasury Intelligence
              </h2>
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                Live DB
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Period: {data.period} ({data.current_range.from} to {data.current_range.to}) · Currency: {data.currency}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Period Range Basis */}
          <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-lg border border-slate-200">
            <span className="text-[11px] font-medium text-slate-500 ps-1.5">Basis:</span>
            <select
              value={view}
              onChange={(e) => onBasisChange?.(e.target.value)}
              className="h-7 rounded-md border-0 bg-transparent text-[12px] font-semibold text-slate-800 outline-none focus:ring-0 cursor-pointer"
            >
              <option value="period">This Period</option>
              <option value="ytd">Year to Date (YTD)</option>
              <option value="ltm">Last 12 Months (LTM)</option>
            </select>
          </div>

          {/* Comparison Period */}
          <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-lg border border-slate-200">
            <span className="text-[11px] font-medium text-slate-500 ps-1.5">Compare:</span>
            <select
              value={compare}
              onChange={(e) => onCompareChange?.(e.target.value)}
              className="h-7 rounded-md border-0 bg-transparent text-[12px] font-semibold text-slate-800 outline-none focus:ring-0 cursor-pointer"
            >
              <option value="year">Prior Year</option>
              <option value="previous">Prior Period</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-lg border border-slate-200">
            <span className="text-[11px] font-medium text-slate-500 ps-1.5">Turnover:</span>
            <select
              value={basisMode}
              onChange={(e) => setBasisMode(e.target.value as 'entity' | 'average' | 'closing')}
              className="h-7 rounded-md border-0 bg-transparent text-[12px] font-semibold text-slate-800 outline-none focus:ring-0 cursor-pointer"
            >
              <option value="entity">Default ({(data as any).basis_applied ?? 'average'})</option>
              <option value="average">Average</option>
              <option value="closing">Closing (Workbook)</option>
            </select>
          </div>

          {/* Export Button */}
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-[12px] font-semibold text-white shadow-sm hover:bg-indigo-700 transition"
          >
            <Download size={13} />
            <span>Export Report</span>
          </button>
        </div>
      </div>

      {/* 1. Executive KPI Cards (5 Cards with Sparklines & Change %) */}
      <WorkingCapitalKpiGrid
        data={data}
        trendMonths={trendMonths}
        selectedMetric={selectedMetric || undefined}
        onSelectMetric={(key) => setSelectedMetric(key)}
      />

      {/* 2. Dedicated Cash Conversion Cycle Infographic Flow */}
      <WorkingCapitalCycle
        dso={dsoRatio?.value ?? null}
        dio={dioRatio?.value ?? null}
        dpo={dpoRatio?.value ?? null}
        ccc={cccRatio?.value ?? null}
        dsoPrior={dsoRatio?.comparative ?? null}
        dioPrior={dioRatio?.comparative ?? null}
        dpoPrior={dpoRatio?.comparative ?? null}
        cccPrior={cccRatio?.comparative ?? null}
        currency={data.currency}
        onSelectComponent={(key) => setSelectedMetric(key === 'ccc' ? 'cash_conversion_cycle' : key)}
      />

      {/* 3. Visual Intelligence: 6 Interactive ECharts Visualisations */}
      <WorkingCapitalCharts
        data={data}
        trendMonths={trendMonths}
        trendQuarterly={trendQuarterly}
        trendYearly={trendYearly}
      />

      {/* 3. Subledger Control Account Reconciliation (AR & AP) */}
      <WorkingCapitalReconciliation
        receivablesCheck={data.receivables_check}
        payablesCheck={data.payables_check}
        currency={data.currency}
        asOf={data.as_of}
      />

      {/* 4. Financial Intelligence Diagnostic & CFO Insights */}
      <WorkingCapitalIntelligence data={data} />

      {/* 5. Comprehensive Working Capital Register (11 metrics) */}
      <WorkingCapitalTable
        data={data}
        onSelectMetric={(key) => setSelectedMetric(key)}
        onOpenExport={() => setIsExportOpen(true)}
      />

      {/* 6. Drill-down Drawer for Detailed Decomposition */}
      <WorkingCapitalDrawer
        metricKey={selectedMetric}
        onClose={() => setSelectedMetric(null)}
        data={data}
        trendMonths={trendMonths}
      />

      {/* 7. Export Modal */}
      <WorkingCapitalExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        data={data}
      />
    </div>
  );
}
