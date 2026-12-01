'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, BarChart3, Calculator, CheckCircle2, Coins, Download, FileText, Gauge, Layers, Printer, Scale, Sparkles, TrendingUp,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { GaugeChart, WaterfallChart } from '@/components/charts';
import { ChartEmptyState } from '@/components/charts/chart-toolbar';
import { Panel } from '@/components/finance';
import { Card, EmptyState, ErrorState, Money, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { DupontAnalysisView } from './dupont-analysis-view';
import { RatioAiAnalyst } from './ratio-ai-analyst';
import { RatioDetailDrawer } from './ratio-detail-drawer';
import { RatioExportModal } from './ratio-export-modal';
import { RatioGrowthTable } from './ratio-growth-table';
import { RatioInsightsPanel } from './ratio-insights-panel';
import { CalculationRunStatus } from '@/components/financial/calculation-run-status';
import { ReportControls } from '@/components/financial/report-controls';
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
  /** A ratio category from the address (?category=), which opens its tab. */
  initialCategory?: string | null;
  view?: string;
  compare?: string;
  onBasisChange?: (basis: string) => void;
  onCompareChange?: (compare: string) => void;
}

const CATEGORY_TABS: Record<string, RatioSubTab> = {
  LIQUIDITY: 'liquidity', SOLVENCY: 'solvency', PROFITABILITY: 'profitability', EFFICIENCY: 'efficiency',
  WORKING_CAPITAL: 'working_capital', EARNINGS_QUALITY: 'earnings_quality',
};

export function FinancialRatiosDashboard({
  initialCategory = null,
  view = 'ytd',
  compare = 'year',
  onBasisChange,
  onCompareChange,
}: FinancialRatiosDashboardProps) {
  const { entity, period, basis } = useWorkspace();

  const [activeTab, setActiveTab] = useState<RatioSubTab>(CATEGORY_TABS[initialCategory ?? ''] ?? 'overview');
  useEffect(() => { setActiveTab(CATEGORY_TABS[initialCategory ?? ''] ?? 'overview'); }, [initialCategory]);
  const [selectedRatioKey, setSelectedRatioKey] = useState<string | null>(null);
  const [isExportOpen, setIsExportOpen] = useState(false);
  // 'default' sends no basis, so the API applies the company's setting; closing or average override it.
  const basisMode = basis === 'default' ? 'entity' : basis;

  // 1. Primary Ratios API
  const ratiosQuery = useQuery<any>({
    queryKey: ['analysis-ratios', entity.id, period?.id, view, compare, basisMode],
    enabled: Boolean(entity.id && period?.id),
    queryFn: ({ signal }) =>
      api(`/analysis/ratios?entityId=${entity.id}&periodId=${period!.id}&view=${view}&compare=${compare}${basisMode === 'entity' ? '' : `&basis=${basisMode}`}`, { signal }),
  });

  // 2. Trend & Historical Overview API
  const overviewRange = view === 'period' ? 'MTD' : 'YTD';
  const overviewQuery = useQuery<any>({
    queryKey: ['reports-overview-ratios', entity.id, period?.id, overviewRange],
    enabled: Boolean(entity.id && period?.id),
    queryFn: ({ signal }) =>
      api(`/reports/overview?entityId=${entity.id}&periodId=${period!.id}&range=${overviewRange}`, { signal }),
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

  // Ratios the engine flags as outside the review limits held for each ratio in ratio_definitions. The limit shown is
  // the engine's; nothing here is scored or judged against a number of its own.
  const outsideLimits = ratios.filter((r) => r.review && r.value !== null && r.value !== undefined);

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

          {/* Range, comparison and ratio basis: the workspace's, shared with every analysis screen. */}
          <ReportControls showBasis />

          {rData.debt_service_basis === 'ASSUMED_POLICY' && (
            <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-medium text-amber-800" title="Debt Service uses scheduled LTD repayment from Entity Assumptions">
              Debt Service: Policy Assumption
            </span>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <CalculationRunStatus refresh={[['analysis-ratios'], ['reports-overview-ratios'], ['analysis-working-capital']]} />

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

      {/* Key ratio cards are shown under the page header, from the calculation engine with their status, formula and
          change (module_metrics); the tables below give every ratio. */}

      {/* 4. Tab Views Content */}
      <div className="space-y-6">
        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <Panel title="Market Valuation Multiples" icon={TrendingUp} info="Computed dynamically from ledger earnings/book value and Entity Financial Assumptions (Share Price & Shares Outstanding).">
              {rData.valuation_multiples?.status === 'AVAILABLE' ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {[
                    ['Share price', `${rData.currency} ${Number(rData.valuation_multiples.share_price).toLocaleString()}`],
                    ['Shares outstanding', Number(rData.valuation_multiples.shares_outstanding).toLocaleString()],
                    ['Market cap', <Money key="mc" value={rData.valuation_multiples.market_cap} />],
                    ['Enterprise value', <Money key="ev" value={rData.valuation_multiples.enterprise_value} />],
                    ['EPS', rData.valuation_multiples.eps ?? 'n/a'],
                    ['BVPS', rData.valuation_multiples.bvps ?? 'n/a'],
                    ['P/E ratio', rData.valuation_multiples.pe_ratio ? `${rData.valuation_multiples.pe_ratio}x` : 'n/a'],
                    ['P/B ratio', rData.valuation_multiples.pb_ratio ? `${rData.valuation_multiples.pb_ratio}x` : 'n/a'],
                    ['Earnings yield', rData.valuation_multiples.earnings_yield_pct ? `${rData.valuation_multiples.earnings_yield_pct}%` : 'n/a'],
                    ['EV / EBITDA', rData.valuation_multiples.ev_ebitda ? `${rData.valuation_multiples.ev_ebitda}x` : 'n/a'],
                  ].map(([label, val]) => (
                    <div key={String(label)} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                      <p className="text-[11px] font-medium text-slate-500">{label}</p>
                      <p className="mt-0.5 font-mono text-[14px] font-bold text-slate-900">{val}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-slate-600">
                  {rData.valuation_multiples?.reason}{' '}
                  <Link href="/admin/entities" className="font-medium text-accent hover:underline">
                    Configure in Entity Assumptions
                  </Link>
                </p>
              )}
            </Panel>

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
                  {healthScore !== null && (
                    <div className="size-36 shrink-0">
                      <GaugeChart value={healthScore} title="Health Index" height={140} />
                    </div>
                  )}
                  <div className="flex-1 min-w-[200px] space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[18px] font-bold text-slate-900">
                        {health?.band || 'Not scored'}
                      </span>
                      <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                        {healthScore !== null ? `${healthScore}/100 Points` : 'Too little measured'}
                      </span>
                    </div>
                    {health?.reason && <p className="text-[12px] text-slate-600 leading-relaxed">{health.reason}</p>}
                    {Array.isArray(health?.components) && (
                      <ul className="space-y-1 text-[12px]">
                        {health.components.map((c: any) => (
                          <li key={c.key} className="flex justify-between gap-3">
                            <span className="text-slate-600">{c.label}</span>
                            <span className="tabular text-slate-800">
                              {c.score === null ? <span className="text-ink-2">Not measured</span> : `${c.score} of ${c.weight}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </Panel>

              <Panel
                title="Ratios outside their review limits"
                icon={TrendingUp}
                info="The limits are set per ratio under Formula Management (ratio definitions). A ratio outside its limit is a reason to look, not a finding."
              >
                {outsideLimits.length === 0 ? (
                  <p className="py-8 text-center text-[13px] text-ink-2">Every calculated ratio is within its review limits, or no limits are set.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {outsideLimits.map((r) => {
                      return (
                        <li key={r.ratio_key}>
                          <button type="button" className="flex w-full items-center justify-between gap-3 py-2 text-start hover:bg-subtle/60" onClick={() => setSelectedRatioKey(r.ratio_key)}>
                            <span className="text-[13px] font-medium text-ink">{r.label}</span>
                            <span className="text-end text-[12px] text-ink-2">
                              <span className="font-semibold tabular text-warning">{r.value}{r.suffix ?? ''}</span>
                              <span className="block">
                                Review limit: {[r.review_below != null ? `below ${r.review_below}${r.suffix ?? ""}` : null, r.review_above != null ? `above ${r.review_above}${r.suffix ?? ""}` : null].filter(Boolean).join(" or ")}
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            </div>

            <RatioInsightsPanel insights={rData.insights} onSelectRatio={(key) => setSelectedRatioKey(key)} />

            <RatioGrowthTable
              growth={rData.growth}
              labels={rData.measure_labels || []}
              unavailable={rData.unavailable}
              currentLabel={rData.current_range ? `${rData.current_range.from} to ${rData.current_range.to}` : 'Current'}
              previousLabel={prevLabel}
            />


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
              <div className="min-h-[280px] w-full">
                {['revenue', 'cogs', 'gross_profit', 'opex', 'ebitda', 'depreciation', 'net_income'].some((k) => measures[k] === null || measures[k] === undefined || measures[k] === '') ? (
                  <ChartEmptyState height={280}>The bridge needs revenue, cost of sales, operating expenses, depreciation and net profit for this period</ChartEmptyState>
                ) : (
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
                )}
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
        currentLabel={rData.current_range ? `${rData.current_range.from} to ${rData.current_range.to}` : 'Current'}
        comparativeLabel={prevLabel}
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
