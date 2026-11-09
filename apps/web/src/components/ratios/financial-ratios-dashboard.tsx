'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calculator,
  CalendarRange,
  CheckCircle2,
  Clock,
  Coins,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  Gauge,
  HelpCircle,
  Layers,
  LineChart as LineIcon,
  PieChart,
  Printer,
  RefreshCw,
  Scale,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import React, { useMemo, useState } from 'react';
import { Chart, type ChartSeries, SERIES_COLORS } from '@/components/chart';
import { GaugeChart, RadarChart, WaterfallChart } from '@/components/charts';
import { Change, Panel, Segmented, useMoney } from '@/components/finance';
import { Card, EmptyState, ErrorState, Money, Skeleton } from '@/components/ui';
import { FinancialRiskHeatmap, type RiskItem } from '@/components/financial-ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { DupontAnalysisView } from './dupont-analysis-view';
import { RatioAiAnalyst } from './ratio-ai-analyst';
import { RatioDetailDrawer } from './ratio-detail-drawer';
import { RatioExportModal } from './ratio-export-modal';
import { RatioKpiGrid } from './ratio-kpi-grid';
import { RatioRegisterTable } from './ratio-register-table';
import { RatioTrendCharts } from './ratio-trend-charts';

export type RatioSubTab =
  | 'overview'
  | 'liquidity'
  | 'solvency'
  | 'profitability'
  | 'efficiency'
  | 'working_capital'
  | 'earnings_quality'
  | 'returns_dupont'
  | 'detailed_analysis';

const SUB_TABS: { id: RatioSubTab; label: string; icon: typeof Scale }[] = [
  { id: 'overview', label: 'Overview', icon: BarChart3 },
  { id: 'liquidity', label: 'Liquidity', icon: Scale },
  { id: 'solvency', label: 'Solvency', icon: Layers },
  { id: 'profitability', label: 'Profitability', icon: Coins },
  { id: 'efficiency', label: 'Efficiency', icon: Gauge },
  { id: 'working_capital', label: 'Working Capital', icon: Calculator },
  { id: 'earnings_quality', label: 'Earnings Quality', icon: Sparkles },
  { id: 'returns_dupont', label: 'Returns & DuPont', icon: TrendingUp },
  { id: 'detailed_analysis', label: 'Detailed Analysis', icon: FileText },
];

export interface FinancialRatiosDashboardProps {
  view?: string;
  compare?: string;
  onBasisChange?: (basis: string) => void;
  onCompareChange?: (compare: string) => void;
}

export function FinancialRatiosDashboard({
  view = 'ytd',
  compare = 'year',
  onBasisChange,
  onCompareChange,
}: FinancialRatiosDashboardProps) {
  const { entity, period, periods, setPeriodId } = useWorkspace();
  const money = useMoney();

  const [activeTab, setActiveTab] = useState<RatioSubTab>('overview');
  const [selectedRatioKey, setSelectedRatioKey] = useState<string | null>(null);
  const [isExportOpen, setIsExportOpen] = useState(false);

  // 1. Primary Ratios API
  const ratiosQuery = useQuery<any>({
    queryKey: ['analysis-ratios', entity.id, period?.id, view, compare],
    enabled: Boolean(entity.id && period?.id),
    queryFn: ({ signal }) =>
      api(`/analysis/ratios?entityId=${entity.id}&periodId=${period!.id}&view=${view}&compare=${compare}`, { signal }),
  });

  // 2. Trend & Historical Overview API
  const overviewQuery = useQuery<any>({
    queryKey: ['reports-overview-ratios', entity.id, period?.id, 'MTD'],
    enabled: Boolean(entity.id && period?.id),
    queryFn: ({ signal }) =>
      api(`/reports/overview?entityId=${entity.id}&periodId=${period!.id}&range=MTD`, { signal }),
  });

  // 3. Working Capital Subledger Reconciliation API
  const wcQuery = useQuery<any>({
    queryKey: ['analysis-working-capital', entity.id, period?.id, view, compare],
    enabled: Boolean(entity.id && period?.id && activeTab === 'working_capital'),
    queryFn: ({ signal }) =>
      api(`/analysis/working-capital?entityId=${entity.id}&periodId=${period!.id}&view=${view}&compare=${compare}`, { signal }),
  });

  if (!period) {
    return (
      <Card>
        <EmptyState title="Choose an accounting period">
          Select an active financial period to calculate and inspect financial ratios.
        </EmptyState>
      </Card>
    );
  }

  if (ratiosQuery.isPending || overviewQuery.isPending) {
    return (
      <div className="space-y-4">
        <div className="h-10 animate-pulse rounded-lg bg-subtle" />
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-subtle" />
          ))}
        </div>
        <Card className="mt-4"><Skeleton rows={10} /></Card>
      </div>
    );
  }

  if (ratiosQuery.error || overviewQuery.error) {
    return (
      <Card>
        <ErrorState
          error={ratiosQuery.error || overviewQuery.error}
          onRetry={() => {
            ratiosQuery.refetch();
            overviewQuery.refetch();
          }}
        />
      </Card>
    );
  }

  const rData = ratiosQuery.data;
  const oData = overviewQuery.data;
  if (!rData) return null;

  const ratios: any[] = rData.ratios || [];
  const trendMonths: any[] = oData?.trend?.monthly || [];
  const trendQuarterly: any[] = oData?.trend?.quarterly || [];
  const trendYearly: any[] = oData?.trend?.yearly || [];
  const measures: Record<string, any> = rData.measures || {};
  const prevLabel = rData.comparative_range
    ? `${rData.comparative_range.from} to ${rData.comparative_range.to}`
    : 'Prior period';

  // Helper map for quick lookup
  const ratioByKey = (key: string) => ratios.find((r) => r.ratio_key === key);

  // Financial Health Score data from overview
  const health = oData?.health;
  const healthScore = health?.score ? Number(health.score) : null;

  // Radar chart data for DuPont / Returns
  const radarIndicators = [
    { name: 'Operating Margin', max: 50 },
    { name: 'Asset Turnover', max: 3 },
    { name: 'Equity Multiplier', max: 5 },
    { name: 'Current Ratio', max: 4 },
    { name: 'Cash Conversion', max: 2 },
  ];
  const radarValues = [
    Math.max(0, Math.min(50, Number(ratioByKey('ebit_margin')?.value ?? 0))),
    Math.max(0, Math.min(3, Number(ratioByKey('asset_turnover')?.value ?? 0))),
    Math.max(0, Math.min(5, Number(measures.total_equity ? Number(measures.total_assets) / Number(measures.total_equity) : 1))),
    Math.max(0, Math.min(4, Number(ratioByKey('current_ratio')?.value ?? 0))),
    Math.max(0, Math.min(2, Number(ratioByKey('cash_conversion')?.value ?? 1))),
  ];

  // Deterministic Financial Risk Heatmap derived from MariaDB & Python Calc Engine
  const cr = Number(ratioByKey('current_ratio')?.value ?? 0);
  const de = Number(ratioByKey('debt_to_equity')?.value ?? 0);
  const ic = Number(ratioByKey('interest_cover')?.value ?? 0);
  const cc = Number(ratioByKey('cash_conversion')?.value ?? 1);

  const riskItems: RiskItem[] = [
    {
      category: 'Liquidity Exposure',
      name: 'Short-Term Liquidity Buffer',
      score: cr >= 1.5 ? 92 : cr >= 1.0 ? 68 : 35,
      level: (cr >= 1.5 ? 'LOW' : cr >= 1.0 ? 'MEDIUM' : 'HIGH') as 'LOW' | 'MEDIUM' | 'HIGH',
      valueDisplay: `${cr > 0 ? cr.toFixed(2) : '—'}x CR`,
      thresholdDisplay: '> 1.50x',
      rationale:
        cr >= 1.5
          ? 'Adequate current assets buffer to meet maturing short-term obligations.'
          : 'Liquidity buffer under pressure; monitor receivables collection pacing.',
    },
    {
      category: 'Solvency & Leverage',
      name: 'Capital Leverage Risk',
      score: de <= 1.5 ? 88 : de <= 2.5 ? 55 : 28,
      level: (de <= 1.5 ? 'LOW' : de <= 2.5 ? 'MEDIUM' : 'HIGH') as 'LOW' | 'MEDIUM' | 'HIGH',
      valueDisplay: `${de > 0 ? de.toFixed(2) : '—'}x D/E`,
      thresholdDisplay: '< 1.50x',
      rationale:
        de <= 1.5
          ? 'Conservative debt-to-equity leverage protecting balance sheet resilience.'
          : 'Elevated debt relative to equity base; review long-term borrowing terms.',
    },
    {
      category: 'Debt Service',
      name: 'Operating Interest Coverage',
      score: ic >= 3.0 ? 95 : ic >= 1.5 ? 70 : 30,
      level: (ic >= 3.0 ? 'LOW' : ic >= 1.5 ? 'MEDIUM' : 'HIGH') as 'LOW' | 'MEDIUM' | 'HIGH',
      valueDisplay: `${ic > 0 ? ic.toFixed(1) : '—'}x EBIT/Int`,
      thresholdDisplay: '> 3.0x',
      rationale:
        ic >= 3.0
          ? 'Operating earnings comfortably cover debt servicing obligations.'
          : 'Earnings margin provides thin cushion against recurring finance charges.',
    },
    {
      category: 'Cash Quality',
      name: 'Operating Cash Conversion',
      score: cc >= 0.9 ? 90 : cc >= 0.6 ? 65 : 40,
      level: (cc >= 0.9 ? 'LOW' : cc >= 0.6 ? 'MEDIUM' : 'HIGH') as 'LOW' | 'MEDIUM' | 'HIGH',
      valueDisplay: `${cc > 0 ? cc.toFixed(2) : '—'}x Cash/NI`,
      thresholdDisplay: '> 0.85x',
      rationale:
        cc >= 0.9
          ? 'Operating cash generation aligns closely with reported accounting net income.'
          : 'Working capital absorption creates a drag between net income and cash realization.',
    },
  ];

  return (
    <div className="space-y-6 pb-12">
      {/* 1. Header Toolbar with Selectors, Currency, and Actions */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-[13px] text-slate-500 font-medium">
            <span className="font-semibold text-slate-900">{entity.name}</span> · {period.name} ·{' '}
            <span className="font-mono text-slate-700">{entity.functional_currency}</span> ·{' '}
            <span className="text-slate-500">{entity.accounting_standard}</span>
          </div>

          <div className="h-4 w-px bg-slate-200" />

          {/* Basis selector */}
          <div className="flex items-center gap-1.5 text-[12px]">
            <span className="text-slate-500 font-medium">Reporting Basis:</span>
            <select
              value={view}
              onChange={(e) => onBasisChange?.(e.target.value)}
              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 text-[12px] font-medium text-slate-800 outline-none focus:border-indigo-500"
            >
              <option value="period">This Period</option>
              <option value="ytd">Fiscal Year to Date (YTD)</option>
              <option value="ltm">Last Twelve Months (LTM)</option>
            </select>
          </div>

          {/* Compare selector */}
          <div className="flex items-center gap-1.5 text-[12px]">
            <span className="text-slate-500 font-medium">Compare:</span>
            <select
              value={compare}
              onChange={(e) => onCompareChange?.(e.target.value)}
              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 text-[12px] font-medium text-slate-800 outline-none focus:border-indigo-500"
            >
              <option value="year">Prior Year</option>
              <option value="previous">Prior Period</option>
            </select>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              ratiosQuery.refetch();
              overviewQuery.refetch();
            }}
            disabled={ratiosQuery.isFetching}
            className="btn btn-sm inline-flex items-center gap-1.5 text-slate-700 hover:text-indigo-600"
            title="Refresh ratio calculations"
          >
            <RefreshCw size={13} className={ratiosQuery.isFetching ? 'animate-spin' : ''} />
            <span>Recalculate</span>
          </button>

          <button
            onClick={() => setIsExportOpen(true)}
            className="btn btn-sm inline-flex items-center gap-1.5 font-medium"
            title="Export full ratio analysis"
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
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* 2. Sub-Navigation Tabs */}
      <div className="no-print flex flex-wrap gap-1 border-b border-line pb-2">
        {SUB_TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition ${
              activeTab === tab.id
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <tab.icon size={13} />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* 3. Executive KPI Cards (Always visible on Overview, or clickable on other tabs) */}
      <section aria-label="Executive Financial Ratio KPIs">
        <RatioKpiGrid
          ratios={ratios}
          trendMonths={trendMonths}
          previousLabel={prevLabel}
          selectedRatioKey={selectedRatioKey || undefined}
          onSelectRatio={(key) => setSelectedRatioKey(key)}
        />
      </section>

      {/* 4. Tab Views Content */}
      <div className="space-y-6">
        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <RatioTrendCharts
              trend={{
                monthly: trendMonths,
                quarterly: trendQuarterly,
                yearly: trendYearly,
              }}
            />

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Financial Health Score Gauge */}
              <Panel
                title="Financial Health Assessment Score"
                icon={Gauge}
                info="Weighted multi-factor score synthesized across Liquidity, Solvency, Profitability, and Efficiency."
              >
                <div className="flex flex-wrap items-center gap-6 py-2">
                  <div className="size-36 shrink-0">
                    <GaugeChart
                      value={healthScore ?? 0}
                      title="Health Index"
                      height={140}
                    />
                  </div>
                  <div className="flex-1 min-w-[200px] space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[18px] font-bold text-slate-900">
                        {health?.band || 'Scored Index'}
                      </span>
                      <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                        {healthScore !== null ? `${healthScore}/100 Points` : 'Pending'}
                      </span>
                    </div>
                    <p className="text-[12px] text-slate-600 leading-relaxed">
                      Evaluated deterministically from posted double-entry journal records. Demonstrates baseline balance sheet solvency and operating margin retention.
                    </p>
                  </div>
                </div>
              </Panel>

              {/* DuPont ROE Decomposition Radar */}
              <Panel
                title="Capital Efficiency & Multi-Ratio Radar"
                icon={TrendingUp}
                info="Visualizes relative strength across margins, turnover, leverage, and liquidity."
              >
                <div className="h-[220px] w-full">
                  <RadarChart
                    indicators={radarIndicators}
                    series={[
                      {
                        name: 'Current Metric Position',
                        value: radarValues,
                      },
                    ]}
                    height={220}
                  />
                </div>
              </Panel>
            </div>

            {/* Financial Risk Heatmap */}
            <FinancialRiskHeatmap risks={riskItems} />

            {/* AI Ratio Intelligence Analyst */}
            <RatioAiAnalyst
              ratios={ratios}
              dupont={rData.dupont}
              health={health}
              measures={measures}
              previousLabel={prevLabel}
            />
          </div>
        )}

        {/* TAB 2: LIQUIDITY */}
        {activeTab === 'liquidity' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {['current_ratio', 'quick_ratio', 'cash_ratio'].map((k) => {
                const r = ratioByKey(k);
                return (
                  <div
                    key={k}
                    onClick={() => setSelectedRatioKey(k)}
                    className="p-4 rounded-xl border border-line bg-white shadow-xs cursor-pointer hover:border-indigo-400 transition"
                  >
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">{r?.label || k}</div>
                    <div className="mt-1 text-[26px] font-bold font-mono text-slate-900">
                      {r?.value ? `${Number(r.value).toFixed(2)}${r.suffix}` : 'n/a'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-mono">{r?.formula}</div>
                  </div>
                );
              })}
            </div>

            <Panel title="Current Assets vs. Current Liabilities" icon={Scale} info="Direct comparison of short-term resources against short-term obligations.">
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-100">
                    <span className="text-[11px] font-semibold text-emerald-800">Current Assets</span>
                    <div className="text-[20px] font-bold font-mono text-emerald-950 mt-0.5">
                      <Money value={measures.current_assets} /> {entity.functional_currency}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-100">
                    <span className="text-[11px] font-semibold text-rose-800">Current Liabilities</span>
                    <div className="text-[20px] font-bold font-mono text-rose-950 mt-0.5">
                      <Money value={measures.current_liabilities} /> {entity.functional_currency}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-100">
                    <span className="text-[11px] font-semibold text-indigo-800">Net Working Capital</span>
                    <div className="text-[20px] font-bold font-mono text-indigo-950 mt-0.5">
                      <Money value={measures.working_capital} signed /> {entity.functional_currency}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-[12px] text-slate-700">
                  <div className="font-semibold text-slate-900 mb-1">Liquidity Assessment Summary</div>
                  <p className="leading-relaxed text-slate-600">
                    Current assets cover short-term liabilities by {ratioByKey('current_ratio')?.value ?? 'n/a'}x.
                    Excluding illiquid inventory, quick liquid assets provide {ratioByKey('quick_ratio')?.value ?? 'n/a'}x coverage.
                    Immediate cash and cash equivalents stand at {ratioByKey('cash_ratio')?.value ?? 'n/a'}x.
                  </p>
                </div>
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 3: SOLVENCY */}
        {activeTab === 'solvency' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {['debt_to_equity', 'debt_to_assets', 'debt_service_cover'].map((k) => {
                const r = ratioByKey(k);
                return (
                  <div
                    key={k}
                    onClick={() => setSelectedRatioKey(k)}
                    className="p-4 rounded-xl border border-line bg-white shadow-xs cursor-pointer hover:border-indigo-400 transition"
                  >
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">{r?.label || k}</div>
                    <div className="mt-1 text-[26px] font-bold font-mono text-slate-900">
                      {r?.value ? `${Number(r.value).toFixed(2)}${r.suffix}` : 'n/a'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-mono">{r?.formula}</div>
                  </div>
                );
              })}
            </div>

            <Panel title="Capital Structure & Leverage Profile" icon={Layers} info="Solvency measures evaluating long-term capital sustainability and debt obligations.">
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-[11px] font-semibold text-slate-600">Total Outstanding Debt</span>
                    <div className="text-[20px] font-bold font-mono text-slate-900 mt-0.5">
                      <Money value={measures.debt} /> {entity.functional_currency}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-100">
                    <span className="text-[11px] font-semibold text-indigo-800">Total Shareholders Equity</span>
                    <div className="text-[20px] font-bold font-mono text-indigo-950 mt-0.5">
                      <Money value={measures.total_equity} /> {entity.functional_currency}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-100">
                    <span className="text-[11px] font-semibold text-emerald-800">Total Asset Base</span>
                    <div className="text-[20px] font-bold font-mono text-emerald-950 mt-0.5">
                      <Money value={measures.total_assets} /> {entity.functional_currency}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-[12px] text-slate-700">
                  <div className="font-semibold text-slate-900 mb-1">Leverage & Solvency Diagnostic</div>
                  <p className="leading-relaxed text-slate-600">
                    Total financial debt represents {ratioByKey('debt_to_equity')?.value ?? 'n/a'}x of total equity and {ratioByKey('debt_to_assets')?.value ?? 'n/a'}x of total assets.
                    Debt service capacity is reinforced by operating earnings (EBIT) before finance costs.
                  </p>
                </div>
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 4: PROFITABILITY */}
        {activeTab === 'profitability' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {['gross_margin', 'ebitda_margin', 'ebit_margin', 'net_margin'].map((k) => {
                const r = ratioByKey(k);
                return (
                  <div
                    key={k}
                    onClick={() => setSelectedRatioKey(k)}
                    className="p-4 rounded-xl border border-line bg-white shadow-xs cursor-pointer hover:border-indigo-400 transition"
                  >
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">{r?.label || k}</div>
                    <div className="mt-1 text-[26px] font-bold font-mono text-slate-900">
                      {r?.value ? `${Number(r.value).toFixed(2)}%` : 'n/a'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-mono">{r?.formula}</div>
                  </div>
                );
              })}
            </div>

            {/* Profitability Waterfall */}
            <Panel title="Profitability Value Bridge (Waterfall)" icon={Coins} info="Retention of top-line revenue into operating and net bottom-line earnings.">
              <div className="h-[280px] w-full">
                <WaterfallChart
                  title="Revenue to Net Income Cascade"
                  data={[
                    { step: 'Gross Revenue', amount: Number(measures.revenue || 0), type: 'total' },
                    { step: 'Cost of Sales', amount: -Math.abs(Number(measures.cogs || 0)), type: 'reduction' },
                    { step: 'Gross Profit', amount: Number(measures.gross_profit || 0), type: 'subtotal' },
                    { step: 'Operating Expenses', amount: -Math.abs(Number(measures.opex || 0)), type: 'reduction' },
                    { step: 'EBITDA', amount: Number(measures.ebitda || 0), type: 'subtotal' },
                    { step: 'Depreciation & Amortisation', amount: -Math.abs(Number(measures.depreciation || 0)), type: 'reduction' },
                    { step: 'Net Profit', amount: Number(measures.net_income || 0), type: 'final' },
                  ]}
                  currency={entity.functional_currency}
                  height={280}
                />
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 5: EFFICIENCY */}
        {activeTab === 'efficiency' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {['asset_turnover', 'receivables_turnover', 'inventory_turnover', 'payables_turnover'].map((k) => {
                const r = ratioByKey(k);
                return (
                  <div
                    key={k}
                    onClick={() => setSelectedRatioKey(k)}
                    className="p-4 rounded-xl border border-line bg-white shadow-xs cursor-pointer hover:border-indigo-400 transition"
                  >
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">{r?.label || k}</div>
                    <div className="mt-1 text-[26px] font-bold font-mono text-slate-900">
                      {r?.value ? `${Number(r.value).toFixed(2)}${r.suffix}` : 'n/a'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-mono">{r?.formula}</div>
                  </div>
                );
              })}
            </div>

            <Panel title="Operational Asset Turnover & Velocity" icon={Gauge} info="Measures how rapidly balance sheet assets generate sales turnover.">
              <div className="p-4 space-y-3 text-[12px] text-slate-700">
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="font-medium">Total Asset Velocity</span>
                  <span className="font-mono font-bold text-slate-900">{ratioByKey('asset_turnover')?.value ?? 'n/a'}x</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="font-medium">Receivables Collection Velocity</span>
                  <span className="font-mono font-bold text-slate-900">{ratioByKey('receivables_turnover')?.value ?? 'n/a'}x</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="font-medium">Inventory Turnover Velocity</span>
                  <span className="font-mono font-bold text-slate-900">{ratioByKey('inventory_turnover')?.value ?? 'n/a'}x</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="font-medium">Payables Settlement Velocity</span>
                  <span className="font-mono font-bold text-slate-900">{ratioByKey('payables_turnover')?.value ?? 'n/a'}x</span>
                </div>
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 6: WORKING CAPITAL */}
        {activeTab === 'working_capital' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { k: 'dso', label: 'Days Sales Outstanding (DSO)' },
                { k: 'dio', label: 'Days Inventory Outstanding (DIO)' },
                { k: 'dpo', label: 'Days Payables Outstanding (DPO)' },
                { k: 'cash_conversion_cycle', label: 'Cash Conversion Cycle (CCC)' },
              ].map(({ k, label }) => {
                const r = ratioByKey(k);
                return (
                  <div
                    key={k}
                    onClick={() => setSelectedRatioKey(k)}
                    className="p-4 rounded-xl border border-line bg-white shadow-xs cursor-pointer hover:border-indigo-400 transition"
                  >
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">{label}</div>
                    <div className="mt-1 text-[26px] font-bold font-mono text-slate-900">
                      {r?.value ? `${Number(r.value).toFixed(1)} days` : 'n/a'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-mono">{r?.formula}</div>
                  </div>
                );
              })}
            </div>

            {wcQuery.data && (
              <div className="flex flex-wrap gap-3 p-4 rounded-xl border border-line bg-white shadow-xs text-[13px]">
                <div className="flex items-center gap-2">
                  {wcQuery.data.receivables_check?.reconciled ? (
                    <span className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                      <CheckCircle2 size={16} /> Receivables tie out to open invoice ledger
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-amber-700 font-semibold">
                      <AlertTriangle size={16} /> Receivables differ by {wcQuery.data.receivables_check?.difference}
                    </span>
                  )}
                </div>
                <div className="h-4 w-px bg-slate-200" />
                <div className="flex items-center gap-2">
                  {wcQuery.data.payables_check?.reconciled ? (
                    <span className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                      <CheckCircle2 size={16} /> Payables tie out to open bill ledger
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-amber-700 font-semibold">
                      <AlertTriangle size={16} /> Payables differ by {wcQuery.data.payables_check?.difference}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 7: EARNINGS QUALITY */}
        {activeTab === 'earnings_quality' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {['cash_conversion', 'accruals_ratio', 'free_cash_to_income', 'non_operating_share'].map((k) => {
                const r = ratioByKey(k);
                return (
                  <div
                    key={k}
                    onClick={() => setSelectedRatioKey(k)}
                    className="p-4 rounded-xl border border-line bg-white shadow-xs cursor-pointer hover:border-indigo-400 transition"
                  >
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">{r?.label || k}</div>
                    <div className="mt-1 text-[26px] font-bold font-mono text-slate-900">
                      {r?.value ? `${Number(r.value).toFixed(2)}${r.suffix}` : 'n/a'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-mono">{r?.formula}</div>
                  </div>
                );
              })}
            </div>

            <Panel title="Earnings Quality Diagnostic" icon={Sparkles} info="Evaluates whether reported accounting profits are backed by actual operating cash flow.">
              <div className="p-4 space-y-3 text-[12px] text-slate-700">
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="font-medium">Cash Conversion of Net Income</span>
                  <span className="font-mono font-bold text-slate-900">{ratioByKey('cash_conversion')?.value ?? 'n/a'}x</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="font-medium">Accruals Ratio (Lower is Better)</span>
                  <span className="font-mono font-bold text-slate-900">{ratioByKey('accruals_ratio')?.value ?? 'n/a'}%</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="font-medium">Free Cash Flow to Net Income</span>
                  <span className="font-mono font-bold text-slate-900">{ratioByKey('free_cash_to_income')?.value ?? 'n/a'}x</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="font-medium">Other / Non-Operating Income Share of Profit</span>
                  <span className="font-mono font-bold text-slate-900">{ratioByKey('non_operating_share')?.value ?? 'n/a'}%</span>
                </div>
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 8: RETURNS & DUPONT */}
        {activeTab === 'returns_dupont' && (
          <div className="space-y-6">
            <DupontAnalysisView
              dupontModels={rData.dupont || []}
              comparativeModels={rData.dupont_comparative || []}
              reportedRoe={ratioByKey('return_on_equity')?.value}
              onSelectRatio={(key) => setSelectedRatioKey(key)}
            />
          </div>
        )}

        {/* TAB 9: DETAILED ANALYSIS (COMPLETE RATIO REGISTER) */}
        {activeTab === 'detailed_analysis' && (
          <div className="space-y-6">
            <RatioRegisterTable
              ratios={ratios}
              categories={rData.categories || []}
              onSelectRatio={(key) => setSelectedRatioKey(key)}
            />
          </div>
        )}
      </div>

      {/* Slide-over Detail Drawer */}
      <RatioDetailDrawer
        ratioKey={selectedRatioKey}
        ratios={ratios}
        measures={measures}
        onClose={() => setSelectedRatioKey(null)}
      />

      {/* Export Modal */}
      <RatioExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        ratios={ratios}
        dupontModels={rData.dupont || []}
        viewMode={view}
        compareMode={compare}
      />
    </div>
  );
}
