'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from '@/components/charts/echart-base';
import { FinancialSourceLineage } from './financial-source-lineage';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS, SERIES_PALETTE } from '@/lib/chart-theme';

export interface BudgetVarianceItem {
  periodLabel: string;
  actual: number | null;
  budget: number | null;
  forecast?: number | null;
  isLowerBetter?: boolean;
}

export interface BudgetVarianceChartProps {
  data: BudgetVarianceItem[];
  measureName?: string;
  currency?: string;
  height?: number;
  className?: string;
}

export function BudgetVarianceChart({
  data,
  measureName = 'Revenue',
  currency: currencyProp,
  height = 300,
  className = '',
}: BudgetVarianceChartProps) {
  const { entity } = useWorkspace();
  const currency = currencyProp ?? entity.functional_currency;
  const chartOption: EChartsOption = useMemo(() => {
    const labels = data.map((d) => d.periodLabel);
    const actuals = data.map((d) => (d.actual !== null ? Number(d.actual) : null));
    const budgets = data.map((d) => (d.budget !== null ? Number(d.budget) : null));
    const forecasts = data.map((d) => (d.forecast !== undefined && d.forecast !== null ? Number(d.forecast) : null));
    const hasForecast = forecasts.some((f) => f !== null);

    const series: any[] = [
      {
        name: 'Actuals',
        type: 'bar',
        barMaxWidth: 18,
        data: actuals,
        itemStyle: { color: CHART_TOKENS.accent, borderRadius: [4, 4, 0, 0] },
      },
      {
        name: 'Budget',
        type: 'bar',
        barMaxWidth: 18,
        data: budgets,
        itemStyle: { color: CHART_TOKENS.inkFaint, borderRadius: [4, 4, 0, 0] },
      },
    ];

    if (hasForecast) {
      series.push({
        name: 'Forecast',
        type: 'line',
        data: forecasts,
        itemStyle: { color: SERIES_PALETTE[2] },
        lineStyle: { width: 2.5, type: 'dashed' },
        showSymbol: true,
        symbolSize: 6,
      });
    }

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          if (!Array.isArray(params)) return '';
          const header = `<div class="font-semibold text-slate-800 mb-1 border-b pb-1">${params[0].name} (${measureName})</div>`;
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
        data: labels,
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
      series,
    };
  }, [data, measureName, currency]);

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="text-[13px] font-bold text-slate-800">
            {measureName}: Actual vs Budget vs Forecast
          </h4>
          <p className="text-[11px] text-slate-500">
            Performance tracking against approved operating plan and latest rolling forecasts.
          </p>
        </div>
        <FinancialSourceLineage
          metricId={`FPNA_VARIANCE_${measureName.toUpperCase().replace(/\s+/g, '_')}`}
          version="Approved Version Validated"
          formula="Actual − Budget (Favorable/Unfavorable)"
        />
      </div>

      <EChartBase option={chartOption} height={height} showToolbox={false} />
    </div>
  );
}
