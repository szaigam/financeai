'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  Gauge,
  Layers,
  Radar,
  Scale,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Chart, type ChartSeries, SERIES_COLORS } from '@/components/chart';
import { GaugeChart, RadarChart } from '@/components/charts';
import { Panel, Segmented, useMoney } from '@/components/finance';
import { Explain, Money, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Props {
  ratios: any[];
  currentMetrics: Record<string, any>;
  asOf: string;
  periodId?: string;
  healthScore?: any;
}

export function WorkingCapitalAndRatios({
  ratios,
  currentMetrics,
  asOf,
  periodId,
  healthScore,
}: Props) {
  const { entity } = useWorkspace();
  const money = useMoney();
  const [ratioCategory, setRatioCategory] = useState<'all' | 'liquidity' | 'profitability' | 'solvency' | 'efficiency'>('all');
  const [analysisView, setAnalysisView] = useState<'radar' | 'scores'>('radar');

  // Fetch AR Aging
  const arQuery = useQuery<any>({
    queryKey: ['subledger-aging-ar', entity.id, asOf],
    queryFn: () => api(`/subledger/AR/aging?entityId=${entity.id}&asOf=${asOf}`),
    staleTime: 60_000,
  });

  // Fetch AP Aging
  const apQuery = useQuery<any>({
    queryKey: ['subledger-aging-ap', entity.id, asOf],
    queryFn: () => api(`/subledger/AP/aging?entityId=${entity.id}&asOf=${asOf}`),
    staleTime: 60_000,
  });

  // Fetch Advanced Scores (Altman Z, Piotroski F, Beneish M) using real periodId
  const scoresQuery = useQuery<any>({
    queryKey: ['analysis-scores', entity.id, periodId ?? asOf],
    queryFn: () => api(`/analysis/scores?entityId=${entity.id}&periodId=${periodId ?? asOf}`),
    retry: false,
    staleTime: 120_000,
    enabled: Boolean(entity?.id && (periodId || asOf)),
  });

  const arData = arQuery.data;
  const apData = apQuery.data;
  const scoresData = scoresQuery.data;

  const buckets: string[] = arData?.buckets ?? apData?.buckets ?? ['Current', '1-30d', '31-60d', '61-90d', '90d+'];

  const agingSeries: ChartSeries[] = [
    {
      name: 'Receivables (A/R)',
      type: 'bar',
      values: buckets.map((b) => (arData?.totals?.[b] !== undefined ? Number(arData.totals[b]) : null)),
      color: '#2563EB',
    },
    {
      name: 'Payables (A/P)',
      type: 'bar',
      values: buckets.map((b) => (apData?.totals?.[b] !== undefined ? Number(apData.totals[b]) : null)),
      color: '#E11D48',
    },
  ];

  // 6-Dimension DuPont & Solvency Radar Data
  const radarIndicators = [
    { name: 'Liquidity (CR)', max: 5 },
    { name: 'Acid Test (QR)', max: 4 },
    { name: 'Profitability (NPM)', max: 50 },
    { name: 'Solvency (IC)', max: 100 },
    { name: 'Cash Margin', max: 20 },
    { name: 'Asset Turnover', max: 2 },
  ];

  // Drawn only when every axis has a figure from the engine; a missing measure is never filled in, and no benchmark is invented.
  const radarSeries = useMemo(() => {
    const keys: [string, number][] = [['current_ratio', 5], ['quick_ratio', 4], ['net_margin', 50], ['interest_cover', 100], ['operating_cash_margin', 20], ['asset_turnover', 2]];
    const values = keys.map(([k, max]) => (currentMetrics[k] === null || currentMetrics[k] === undefined ? null : Math.min(Number(currentMetrics[k]), max)));
    if (values.some((v) => v === null)) return null;
    return [{ name: 'Actual', value: values as number[], color: '#2563EB' }];
  }, [currentMetrics]);

  // Comprehensive Ratio Registry definitions
  const fullRatioList = [
    // Liquidity
    {
      key: 'current_ratio',
      name: 'Current Ratio',
      category: 'liquidity',
      formula: 'Current Assets / Current Liabilities',
      value: currentMetrics.current_ratio,
      suffix: 'x',
      benchmark: '> 1.5x',
      status: Number(currentMetrics.current_ratio ?? 0) >= 1.5 ? 'good' : 'warning',
    },
    {
      key: 'quick_ratio',
      name: 'Quick Ratio (Acid Test)',
      category: 'liquidity',
      formula: '(Current Assets - Inventory) / Current Liabilities',
      value: currentMetrics.quick_ratio,
      suffix: 'x',
      benchmark: '> 1.0x',
      status: Number(currentMetrics.quick_ratio ?? 0) >= 1.0 ? 'good' : 'warning',
    },
    {
      key: 'cash_ratio',
      name: 'Cash Ratio',
      category: 'liquidity',
      formula: 'Cash & Equivalents / Current Liabilities',
      value: currentMetrics.cash_ratio,
      suffix: 'x',
      benchmark: '> 0.5x',
      status: Number(currentMetrics.cash_ratio ?? 0) >= 0.5 ? 'good' : 'warning',
    },

    // Profitability
    {
      key: 'gross_margin',
      name: 'Gross Profit Margin',
      category: 'profitability',
      formula: '(Gross Profit / Net Revenue) × 100',
      value: currentMetrics.gross_margin,
      suffix: '%',
      benchmark: '> 40%',
      status: Number(currentMetrics.gross_margin ?? 0) >= 40 ? 'good' : 'neutral',
    },
    {
      key: 'ebitda_margin',
      name: 'EBITDA Margin',
      category: 'profitability',
      formula: '(EBITDA / Net Revenue) × 100',
      value: currentMetrics.ebitda_margin,
      suffix: '%',
      benchmark: '> 20%',
      status: Number(currentMetrics.ebitda_margin ?? 0) >= 20 ? 'good' : 'warning',
    },
    {
      key: 'ebit_margin',
      name: 'Operating (EBIT) Margin',
      category: 'profitability',
      formula: '(Operating Profit / Net Revenue) × 100',
      value: currentMetrics.ebit_margin,
      suffix: '%',
      benchmark: '> 15%',
      status: Number(currentMetrics.ebit_margin ?? 0) >= 15 ? 'good' : 'warning',
    },
    {
      key: 'net_margin',
      name: 'Net Profit Margin',
      category: 'profitability',
      formula: '(Net Profit / Net Revenue) × 100',
      value: currentMetrics.net_margin,
      suffix: '%',
      benchmark: '> 10%',
      status: Number(currentMetrics.net_margin ?? 0) >= 10 ? 'good' : 'warning',
    },

    // Solvency & Leverage
    {
      key: 'debt_to_equity',
      name: 'Debt to Equity',
      category: 'solvency',
      formula: 'Total Interest-bearing Debt / Total Equity',
      value: currentMetrics.debt_to_equity,
      suffix: 'x',
      benchmark: '< 1.5x',
      status: Number(currentMetrics.debt_to_equity ?? 0) <= 1.5 ? 'good' : 'warning',
    },
    {
      key: 'debt_to_assets',
      name: 'Debt to Assets',
      category: 'solvency',
      formula: 'Total Debt / Total Assets',
      value: currentMetrics.debt_to_assets,
      suffix: 'x',
      benchmark: '< 0.5x',
      status: Number(currentMetrics.debt_to_assets ?? 0) <= 0.5 ? 'good' : 'warning',
    },
    {
      key: 'interest_cover',
      name: 'Interest Coverage Ratio',
      category: 'solvency',
      formula: 'EBIT / Finance Costs',
      value: currentMetrics.interest_cover,
      suffix: 'x',
      benchmark: '> 3.0x',
      status: Number(currentMetrics.interest_cover ?? 0) >= 3.0 ? 'good' : 'warning',
    },

    // Efficiency & Working Capital Cycle
    {
      key: 'dso',
      name: 'Days Sales Outstanding (DSO)',
      category: 'efficiency',
      formula: '(Accounts Receivable / Net Revenue) × Period Days',
      value: currentMetrics.dso,
      suffix: ' days',
      benchmark: '< 60d',
      status: Number(currentMetrics.dso ?? 0) <= 60 ? 'good' : 'warning',
    },
    {
      key: 'dio',
      name: 'Days Inventory Outstanding (DIO)',
      category: 'efficiency',
      formula: '(Inventory / COGS) × Period Days',
      value: currentMetrics.dio,
      suffix: ' days',
      benchmark: '< 90d',
      status: Number(currentMetrics.dio ?? 0) <= 90 ? 'good' : 'neutral',
    },
    {
      key: 'dpo',
      name: 'Days Payable Outstanding (DPO)',
      category: 'efficiency',
      formula: '(Accounts Payable / COGS) × Period Days',
      value: currentMetrics.dpo,
      suffix: ' days',
      benchmark: '45-90d',
      status: 'neutral',
    },
    {
      key: 'cash_conversion_cycle',
      name: 'Cash Conversion Cycle (CCC)',
      category: 'efficiency',
      formula: 'DSO + DIO - DPO',
      value: currentMetrics.cash_conversion_cycle,
      suffix: ' days',
      benchmark: '< 90d',
      status: Number(currentMetrics.cash_conversion_cycle ?? 0) <= 90 ? 'good' : 'warning',
    },
  ];

  const filteredRatios = fullRatioList.filter((r) => {
    if (ratioCategory === 'all') return true;
    return r.category === ratioCategory;
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* 1. Working Capital & Subledger Aging Intelligence */}
      <Panel
        title="Working Capital & Subledger Aging Intelligence"
        icon={Clock}
        info="Granular overdue brackets for open customer invoices and vendor payables."
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/accounts/receivables"
              className="text-[12px] font-semibold text-[#2563EB] hover:underline"
            >
              Receivables Ledger
            </Link>
            <span className="text-[#64748B]">·</span>
            <Link
              href="/accounts/payables"
              className="text-[12px] font-semibold text-[#E11D48] hover:underline"
            >
              Payables Ledger
            </Link>
          </div>
        }
      >
        {/* Aging Summary Card Row */}
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3">
            <span className="text-[11px] font-semibold text-[#2563EB]">Total Receivables (A/R)</span>
            <p className="mt-1 text-[20px] font-bold text-[#172B4D] tabular">
              <Money value={arData?.total ?? currentMetrics.receivables ?? '0'} />
            </p>
            <span className="text-[11px] text-[#64748B]">
              Overdue: <b><Money value={arData?.overdue ?? '0'} /></b>
            </span>
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3">
            <span className="text-[11px] font-semibold text-[#E11D48]">Total Payables (A/P)</span>
            <p className="mt-1 text-[20px] font-bold text-[#172B4D] tabular">
              <Money value={apData?.total ?? currentMetrics.payables ?? '0'} />
            </p>
            <span className="text-[11px] text-[#64748B]">
              Overdue: <b><Money value={apData?.overdue ?? '0'} /></b>
            </span>
          </div>
        </div>

        {/* Aging Brackets Chart */}
        <Chart
          labels={buckets}
          series={agingSeries}
          height={200}
          summary="A/R and A/P aging buckets comparison."
          format={money.compact}
          tooltipValue={(sIdx, dIdx) => `${money.full(String(agingSeries[sIdx].values[dIdx] ?? 0))} ${entity.functional_currency}`}
        />
      </Panel>

      {/* 2. Centralised Financial Ratio Registry */}
      <Panel
        title="Centralised Financial Ratio Registry"
        icon={Scale}
        info="Verified financial ratios across Liquidity, Profitability, Solvency, and Efficiency."
        actions={
          <Segmented
            label="Category"
            value={ratioCategory}
            onChange={setRatioCategory}
            options={[
              { id: 'all', label: 'All' },
              { id: 'liquidity', label: 'Liquidity' },
              { id: 'profitability', label: 'Profit' },
              { id: 'solvency', label: 'Solvency' },
              { id: 'efficiency', label: 'Efficiency' },
            ]}
          />
        }
      >
        <div className="max-h-[300px] overflow-auto">
          <table className="fin-table">
            <thead>
              <tr>
                <th>Ratio Metric</th>
                <th>Formula</th>
                <th className="num">Calculated</th>
              </tr>
            </thead>
            <tbody>
              {filteredRatios.map((r) => {
                const hasVal = r.value !== null && r.value !== undefined;
                return (
                  <tr key={r.key}>
                    <td>
                      <span className="font-semibold text-[#172B4D]">{r.name}</span>
                    </td>
                    <td className="text-[11px] text-[#64748B] font-mono">{r.formula}</td>
                    <td className="num font-bold text-[#172B4D]">
                      {hasVal ? `${Number(r.value).toFixed(2)}${r.suffix}` : <span className="text-[#64748B]">Base Period</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* 3. Advanced Credit & Forensic Scorecards (Altman Z, Piotroski, Beneish, Radar) */}
      <div className="lg:col-span-2">
        <Panel
          title="Solvency Radar & Forensic Quality Intelligence"
          icon={ShieldAlert}
          info="Multi-factor econometric models and DuPont radar evaluating solvency, bankruptcy risk, and financial strength."
          actions={
            <div className="flex items-center gap-2">
              <Segmented
                label="Analysis"
                value={analysisView}
                onChange={setAnalysisView}
                options={[
                  { id: 'radar', label: 'DuPont Radar' },
                  { id: 'scores', label: 'Scorecards' },
                ]}
              />
              <Link
                href="/finance/ratios"
                className="text-[12px] font-semibold text-[#2563EB] hover:underline"
              >
                All Ratios
              </Link>
            </div>
          }
        >
          {analysisView === 'radar' ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="md:col-span-2">
                {radarSeries ? (
                  <RadarChart
                    indicators={radarIndicators}
                    series={radarSeries}
                    height={290}
                  />
                ) : (
                  <p className="flex h-[290px] items-center justify-center text-center text-[13px] text-ink-2">The radar needs all six measures for the period; at least one is not available.</p>
                )}
              </div>
              <div className="flex flex-col justify-center space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F7F9FC] p-4">
                <div className="flex items-center gap-2">
                  <span className="size-3 rounded-full bg-[#2563EB]" />
                  <span className="text-[13px] font-bold text-[#172B4D]">{entity.name}</span>
                </div>
                <div className="space-y-1.5 text-[12px] text-[#64748B]">
                  <p>• <b>Current ratio:</b> {currentMetrics.current_ratio === null || currentMetrics.current_ratio === undefined ? 'not available' : `${Number(currentMetrics.current_ratio).toFixed(2)}x`}</p>
                  <p>• <b>Net margin:</b> {currentMetrics.net_margin === null || currentMetrics.net_margin === undefined ? 'not available' : `${Number(currentMetrics.net_margin).toFixed(2)}%`}</p>
                  <p>• <b>Interest cover:</b> {currentMetrics.interest_cover === null || currentMetrics.interest_cover === undefined ? 'not available' : `${Number(currentMetrics.interest_cover).toFixed(2)}x`}</p>
                  <p>• <b>Cash:</b> <Money value={currentMetrics.cash ?? null} /> {entity.functional_currency}</p>
                </div>
              </div>
            </div>
          ) : (
            <div>
              {scoresQuery.isLoading ? (
                <Skeleton rows={4} />
              ) : scoresData?.scores?.length ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {scoresData.scores.map((s: any) => {
                    const isComplete = s.value !== null;
                    const toneBg =
                      s.zone?.tone === 'positive'
                        ? 'border-emerald-200 bg-emerald-50/50 text-[#15803D]'
                        : s.zone?.tone === 'warning'
                        ? 'border-amber-200 bg-amber-50/50 text-[#B45309]'
                        : 'border-rose-200 bg-rose-50/50 text-[#B91C1C]';

                    return (
                      <div
                        key={s.code}
                        className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] p-4 bg-white shadow-2xs"
                      >
                        <div>
                          <div className="flex items-start justify-between">
                            <div>
                              <p className="text-[14px] font-bold text-[#172B4D]">{s.label}</p>
                              <p className="text-[11px] text-[#64748B]">{s.applicability}</p>
                            </div>
                            {isComplete && s.zone && (
                              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${toneBg}`}>
                                {s.zone.label}
                              </span>
                            )}
                          </div>

                          <div className="mt-3">
                            {isComplete ? (
                              <p className="text-[28px] font-extrabold text-[#172B4D] tabular">
                                {s.value}
                              </p>
                            ) : (
                              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[12px] text-amber-900">
                                <span className="font-bold flex items-center gap-1">
                                  <AlertTriangle size={13} className="text-amber-700" /> Incomplete Inputs
                                </span>
                                <ul className="mt-1 list-disc ps-4 text-[11px] text-amber-800 space-y-0.5">
                                  {s.missing?.slice(0, 2).map((m: string, i: number) => (
                                    <li key={i}>{m}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 pt-2 border-t border-[#E2E8F0] text-[11px] text-[#64748B] flex justify-between">
                          <span>Source: {s.source?.split('(')[0]?.trim()}</span>
                          <Link href="/finance/ratios" className="text-[#2563EB] hover:underline flex items-center gap-0.5">
                            Details <ChevronRight size={12} />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-6 text-[13px] text-[#64748B]">
                  Score calculation requires two consecutive closed periods. Current period is base period.
                </div>
              )}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
