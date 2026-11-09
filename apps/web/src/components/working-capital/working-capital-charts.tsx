'use client';

import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  BarChart3,
  Calendar,
  Layers,
  LineChart as LineIcon,
  PieChart as PieIcon,
  TrendingUp,
} from 'lucide-react';
import { EChartBase, FINAI_CHART_COLORS, FINAI_THEME } from '@/components/charts/echart-base';
import { WaterfallChart, type WaterfallStep } from '@/components/charts/waterfall-chart';
import { Segmented } from '@/components/finance';
import { useWorkspace } from '@/lib/context';
import {
  formatCurrencyAmount,
  formatDays,
  formatShortCurrency,
  formatTwoDecimal,
  type TrendMonthItem,
  type WorkingCapitalReportData,
} from './types';

interface ChartsProps {
  data: WorkingCapitalReportData;
  trendMonths: TrendMonthItem[];
  trendQuarterly?: TrendMonthItem[];
  trendYearly?: TrendMonthItem[];
}

export function WorkingCapitalCharts({
  data,
  trendMonths,
  trendQuarterly = [],
  trendYearly = [],
}: ChartsProps) {
  const { user, entity } = useWorkspace();
  const currency = data.currency || entity.functional_currency;

  const [grain, setGrain] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');

  // Select the appropriate timeline rows based on grain
  const timelineRows = useMemo(() => {
    if (grain === 'quarterly' && trendQuarterly.length > 0) return trendQuarterly;
    if (grain === 'yearly' && trendYearly.length > 0) return trendYearly;
    return trendMonths.length > 0 ? trendMonths : [];
  }, [grain, trendMonths, trendQuarterly, trendYearly]);

  const xLabels = useMemo(() => timelineRows.map((r) => r.label), [timelineRows]);

  // -------------------------------------------------------------
  // CHART A: Working Capital Trend (DSO, DIO, DPO Multi-Series Line)
  // -------------------------------------------------------------
  const trendCycleOption: EChartsOption = useMemo(() => {
    const dsoVals = timelineRows.map((r) => (r.dso !== null && r.dso !== undefined ? Number(r.dso) : null));
    const dioVals = timelineRows.map((r) => (r.dio !== null && r.dio !== undefined ? Number(r.dio) : null));
    const dpoVals = timelineRows.map((r) => (r.dpo !== null && r.dpo !== undefined ? Number(r.dpo) : null));

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        formatter: (params: any) => {
          if (!Array.isArray(params) || !params.length) return '';
          const header = `<div class="font-semibold text-slate-800 mb-1 border-b pb-1">${params[0].name}</div>`;
          const rows = params.map(
            (p: any) =>
              `<div class="flex items-center justify-between gap-4 py-0.5 text-xs">
                <span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background:${p.color}"></span>${p.seriesName}</span>
                <span class="font-mono font-bold">${formatDays(p.value)}</span>
              </div>`
          );
          return `<div class="p-2">${header}${rows.join('')}</div>`;
        },
      },
      legend: {
        right: 0,
        top: 0,
        icon: 'circle',
        itemGap: 14,
        textStyle: { fontSize: 11, color: FINAI_THEME.textDark },
      },
      grid: { left: 8, right: 16, top: 32, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: xLabels,
        axisLine: { lineStyle: { color: FINAI_THEME.border } },
        axisLabel: { fontSize: 11, color: FINAI_THEME.textMuted },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          fontSize: 11,
          color: FINAI_THEME.textMuted,
          formatter: (v: number) => `${v.toFixed(0)}d`,
        },
        splitLine: { lineStyle: { color: FINAI_THEME.gridLine } },
      },
      series: [
        {
          name: 'DSO (Receivables)',
          type: 'line',
          smooth: true,
          data: dsoVals,
          itemStyle: { color: '#2563EB' },
          lineStyle: { width: 2.5 },
          showSymbol: false,
        },
        {
          name: 'DIO (Inventory)',
          type: 'line',
          smooth: true,
          data: dioVals,
          itemStyle: { color: '#0D9488' },
          lineStyle: { width: 2.5 },
          showSymbol: false,
        },
        {
          name: 'DPO (Payables)',
          type: 'line',
          smooth: true,
          data: dpoVals,
          itemStyle: { color: '#7C3AED' },
          lineStyle: { width: 2.5 },
          showSymbol: false,
        },
      ],
    };
  }, [timelineRows, xLabels]);

  // -------------------------------------------------------------
  // CHART B: Current Assets Composition (Interactive Doughnut)
  // -------------------------------------------------------------
  const currentAssetsDoughnutOption: EChartsOption = useMemo(() => {
    const m = data.measures || {};
    const cash = Number(m.cash || 0);
    const ar = Number(m.receivables || 0);
    const inv = Number(m.inventory || 0);
    const totalCa = Number(m.current_assets || 0);
    const other = Math.max(0, totalCa - (cash + ar + inv));

    const pieData = [
      { name: 'Cash & Equivalents', value: cash, itemStyle: { color: '#2563EB' } },
      { name: 'Trade Receivables', value: ar, itemStyle: { color: '#0D9488' } },
      { name: 'Inventory', value: inv, itemStyle: { color: '#7C3AED' } },
      { name: 'Other Current Assets', value: other, itemStyle: { color: '#F59E0B' } },
    ].filter((d) => d.value > 0);

    return {
      title: {
        text: formatShortCurrency(totalCa, currency),
        subtext: 'Current Assets',
        left: 'center',
        top: '38%',
        textStyle: { fontSize: 16, fontWeight: 700, color: FINAI_THEME.primaryNavy },
        subtextStyle: { fontSize: 11, fontWeight: 500, color: FINAI_THEME.textMuted },
      },
      tooltip: {
        trigger: 'item',
        formatter: (params: any) => {
          const pct = ((params.value / (totalCa || 1)) * 100).toFixed(2);
          return `<div class="p-1.5 text-xs">
            <div class="font-semibold text-slate-800">${params.name}</div>
            <div class="font-mono font-bold mt-1 text-indigo-600">${formatCurrencyAmount(params.value, currency)} (${pct}%)</div>
          </div>`;
        },
      },
      legend: {
        bottom: 2,
        left: 'center',
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        itemGap: 10,
        textStyle: { fontSize: 10.5, color: FINAI_THEME.textDark },
      },
      series: [
        {
          name: 'Current Assets',
          type: 'pie',
          radius: ['58%', '78%'],
          center: ['50%', '46%'],
          avoidLabelOverlap: false,
          label: { show: false },
          emphasis: {
            label: {
              show: false,
            },
          },
          labelLine: { show: false },
          data: pieData,
        },
      ],
    };
  }, [data.measures, currency]);

  // -------------------------------------------------------------
  // CHART C: Current Assets vs Current Liabilities (Grouped Bar + Net WC line)
  // -------------------------------------------------------------
  const assetsVsLiabOption: EChartsOption = useMemo(() => {
    const caVals = timelineRows.map((r) =>
      r.current_assets !== null && r.current_assets !== undefined ? Number(r.current_assets) : 0
    );
    const clVals = timelineRows.map((r) =>
      r.current_liabilities !== null && r.current_liabilities !== undefined ? Number(r.current_liabilities) : 0
    );
    const wcVals = timelineRows.map((r) =>
      r.working_capital !== null && r.working_capital !== undefined ? Number(r.working_capital) : 0
    );

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          if (!Array.isArray(params)) return '';
          const header = `<div class="font-semibold text-slate-800 mb-1 border-b pb-1">${params[0].name}</div>`;
          const rows = params.map(
            (p: any) =>
              `<div class="flex items-center justify-between gap-4 py-0.5 text-xs">
                <span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background:${p.color}"></span>${p.seriesName}</span>
                <span class="font-mono font-bold">${formatCurrencyAmount(p.value, currency)}</span>
              </div>`
          );
          return `<div class="p-2">${header}${rows.join('')}</div>`;
        },
      },
      legend: {
        right: 0,
        top: 0,
        icon: 'circle',
        itemGap: 14,
        textStyle: { fontSize: 11, color: FINAI_THEME.textDark },
      },
      grid: { left: 8, right: 16, top: 32, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: xLabels,
        axisLine: { lineStyle: { color: FINAI_THEME.border } },
        axisLabel: { fontSize: 11, color: FINAI_THEME.textMuted },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          fontSize: 11,
          color: FINAI_THEME.textMuted,
          formatter: (v: number) => {
            const abs = Math.abs(v);
            if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
            if (abs >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
            return String(v);
          },
        },
        splitLine: { lineStyle: { color: FINAI_THEME.gridLine } },
      },
      series: [
        {
          name: 'Current Assets',
          type: 'bar',
          barMaxWidth: 20,
          data: caVals,
          itemStyle: { color: '#3B82F6', borderRadius: [4, 4, 0, 0] },
        },
        {
          name: 'Current Liabilities',
          type: 'bar',
          barMaxWidth: 20,
          data: clVals,
          itemStyle: { color: '#F43F5E', borderRadius: [4, 4, 0, 0] },
        },
        {
          name: 'Net Working Capital',
          type: 'line',
          smooth: true,
          data: wcVals,
          itemStyle: { color: '#10B981' },
          lineStyle: { width: 2.5 },
          showSymbol: false,
        },
      ],
    };
  }, [timelineRows, xLabels, currency]);

  // -------------------------------------------------------------
  // CHART D: Working Capital Movement (Waterfall Steps)
  // -------------------------------------------------------------
  const waterfallSteps: WaterfallStep[] = useMemo(() => {
    const cur = data.measures || {};
    const prev = data.comparative_measures || {};

    const openWc = Number(prev.working_capital || 0);
    const closeWc = Number(cur.working_capital || 0);

    const deltaAr = Number(cur.receivables || 0) - Number(prev.receivables || 0);
    const deltaInv = Number(cur.inventory || 0) - Number(prev.inventory || 0);
    const deltaCash = Number(cur.cash || 0) - Number(prev.cash || 0);
    const deltaAp = Number(cur.payables || 0) - Number(prev.payables || 0);

    return [
      { step: 'Opening WC', amount: openWc, type: 'total' },
      { step: 'Δ Receivables', amount: deltaAr, type: deltaAr >= 0 ? 'addition' : 'reduction' },
      { step: 'Δ Inventory', amount: deltaInv, type: deltaInv >= 0 ? 'addition' : 'reduction' },
      { step: 'Δ Cash & Equiv.', amount: deltaCash, type: deltaCash >= 0 ? 'addition' : 'reduction' },
      { step: 'Δ Payables', amount: -deltaAp, type: deltaAp <= 0 ? 'addition' : 'reduction' },
      { step: 'Closing WC', amount: closeWc, type: 'final' },
    ];
  }, [data.measures, data.comparative_measures]);

  // -------------------------------------------------------------
  // CHART E: Cash Conversion Cycle Velocity (Area Trend)
  // -------------------------------------------------------------
  const cccVelocityOption: EChartsOption = useMemo(() => {
    const cccVals = timelineRows.map((r) =>
      r.cash_conversion_cycle !== null && r.cash_conversion_cycle !== undefined
        ? Number(r.cash_conversion_cycle)
        : null
    );

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'line' },
        formatter: (params: any) => {
          if (!Array.isArray(params) || !params.length) return '';
          const p = params[0];
          return `<div class="p-1.5 text-xs">
            <div class="font-semibold text-slate-800">${p.name}</div>
            <div class="font-mono font-bold mt-1 text-orange-600">CCC: ${formatDays(p.value)}</div>
          </div>`;
        },
      },
      grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: xLabels,
        axisLine: { lineStyle: { color: FINAI_THEME.border } },
        axisLabel: { fontSize: 11, color: FINAI_THEME.textMuted },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          fontSize: 11,
          color: FINAI_THEME.textMuted,
          formatter: (v: number) => `${v.toFixed(0)}d`,
        },
        splitLine: { lineStyle: { color: FINAI_THEME.gridLine } },
      },
      series: [
        {
          name: 'Cash Conversion Cycle',
          type: 'line',
          smooth: true,
          data: cccVals,
          itemStyle: { color: '#EA580C' },
          lineStyle: { width: 3 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(234, 88, 12, 0.35)' },
                { offset: 1, color: 'rgba(234, 88, 12, 0.02)' },
              ],
            },
          },
          markLine: {
            silent: true,
            lineStyle: { type: 'dashed', color: '#94A3B8' },
            data: [{ yAxis: 30, label: { formatter: 'Target 30d', position: 'end', fontSize: 10 } }],
          },
        },
      ],
    };
  }, [timelineRows, xLabels]);

  // -------------------------------------------------------------
  // CHART F: Working Capital Efficiency Benchmark (Comparative Horizontal Bars)
  // -------------------------------------------------------------
  const efficiencyBenchmarkOption: EChartsOption = useMemo(() => {
    const ratiosMap = new Map((data.ratios || []).map((r) => [r.ratio_key, r]));
    const dso = ratiosMap.get('dso');
    const dio = ratiosMap.get('dio');
    const dpo = ratiosMap.get('dpo');
    const ccc = ratiosMap.get('cash_conversion_cycle');

    const metrics = [
      { name: 'CCC (Turnaround)', cur: Number(ccc?.value || 0), prev: Number(ccc?.comparative || 0) },
      { name: 'DPO (Payables)', cur: Number(dpo?.value || 0), prev: Number(dpo?.comparative || 0) },
      { name: 'DIO (Inventory)', cur: Number(dio?.value || 0), prev: Number(dio?.comparative || 0) },
      { name: 'DSO (Receivables)', cur: Number(dso?.value || 0), prev: Number(dso?.comparative || 0) },
    ];

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          if (!Array.isArray(params)) return '';
          const header = `<div class="font-semibold text-slate-800 mb-1 border-b pb-1">${params[0].name}</div>`;
          const rows = params.map(
            (p: any) =>
              `<div class="flex items-center justify-between gap-4 py-0.5 text-xs">
                <span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background:${p.color}"></span>${p.seriesName}</span>
                <span class="font-mono font-bold">${formatDays(p.value)}</span>
              </div>`
          );
          return `<div class="p-2">${header}${rows.join('')}</div>`;
        },
      },
      legend: {
        right: 0,
        top: 0,
        icon: 'circle',
        itemGap: 14,
        textStyle: { fontSize: 11, color: FINAI_THEME.textDark },
      },
      grid: { left: 10, right: 20, top: 32, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: {
          fontSize: 11,
          color: FINAI_THEME.textMuted,
          formatter: (v: number) => `${v.toFixed(0)}d`,
        },
        splitLine: { lineStyle: { color: FINAI_THEME.gridLine } },
      },
      yAxis: {
        type: 'category',
        data: metrics.map((m) => m.name),
        axisLine: { lineStyle: { color: FINAI_THEME.border } },
        axisLabel: { fontSize: 11, color: FINAI_THEME.textDark, fontWeight: 500 },
      },
      series: [
        {
          name: 'Current Period',
          type: 'bar',
          data: metrics.map((m) => m.cur),
          itemStyle: { color: '#4F46E5', borderRadius: [0, 4, 4, 0] },
          barMaxWidth: 16,
        },
        {
          name: 'Comparative Period',
          type: 'bar',
          data: metrics.map((m) => m.prev),
          itemStyle: { color: '#CBD5E1', borderRadius: [0, 4, 4, 0] },
          barMaxWidth: 16,
        },
      ],
    };
  }, [data.ratios]);

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Grain Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-2">
          <Layers size={16} className="text-indigo-600" />
          <span className="text-[13px] font-semibold text-slate-800">
            Working Capital Visual Intelligence
          </span>
          <span className="text-[11px] text-slate-500">
            • 6 Interactive Apache ECharts visualisations
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Segmented
            label="Historical Grain"
            value={grain}
            onChange={setGrain}
            options={[
              { id: 'monthly', label: 'Monthly' },
              { id: 'quarterly', label: 'Quarterly' },
              { id: 'yearly', label: 'Annual' },
            ]}
          />
        </div>
      </div>

      {/* Grid Row 1: Cycle Trend + Assets Composition */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between">
          <div className="mb-2">
            <h4 className="text-[13px] font-semibold text-slate-800">
              Working Capital Cycle Trajectory
            </h4>
            <p className="text-[11px] text-slate-500">
              Operational turnaround days (DSO, DIO, DPO) across periods
            </p>
          </div>
          <EChartBase option={trendCycleOption} height={250} showToolbox={false} />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between">
          <div className="mb-2">
            <h4 className="text-[13px] font-semibold text-slate-800">
              Current Assets Composition
            </h4>
            <p className="text-[11px] text-slate-500">
              Breakdown of liquid assets, receivables, and inventory
            </p>
          </div>
          <EChartBase option={currentAssetsDoughnutOption} height={250} showToolbox={false} />
        </div>
      </div>

      {/* Grid Row 2: Assets vs Liabilities + Cash Conversion Velocity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between">
          <div className="mb-2">
            <h4 className="text-[13px] font-semibold text-slate-800">
              Current Assets vs Current Liabilities
            </h4>
            <p className="text-[11px] text-slate-500">
              Solvency buffer balance and net working capital overlay
            </p>
          </div>
          <EChartBase option={assetsVsLiabOption} height={250} showToolbox={false} />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between">
          <div className="mb-2">
            <h4 className="text-[13px] font-semibold text-slate-800">
              Cash Conversion Velocity (CCC)
            </h4>
            <p className="text-[11px] text-slate-500">
              Time span between cash outflow for operations and cash inflow from customers
            </p>
          </div>
          <EChartBase option={cccVelocityOption} height={250} showToolbox={false} />
        </div>
      </div>

      {/* Grid Row 3: Waterfall Movement + Efficiency Benchmark */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between">
          <div className="mb-2">
            <h4 className="text-[13px] font-semibold text-slate-800">
              Working Capital Movement (Waterfall)
            </h4>
            <p className="text-[11px] text-slate-500">
              Opening vs Closing Net Working Capital driven by operational assets and liabilities
            </p>
          </div>
          <WaterfallChart
            data={waterfallSteps}
            currency={currency}
            height={250}
          />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between">
          <div className="mb-2">
            <h4 className="text-[13px] font-semibold text-slate-800">
              Working Capital Efficiency Benchmark
            </h4>
            <p className="text-[11px] text-slate-500">
              Current vs comparative period turnaround velocity across operational metrics
            </p>
          </div>
          <EChartBase option={efficiencyBenchmarkOption} height={250} showToolbox={false} />
        </div>
      </div>
    </div>
  );
}
