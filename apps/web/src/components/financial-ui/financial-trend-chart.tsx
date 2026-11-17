'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_CHART_COLORS, FINAI_THEME } from '@/components/charts/echart-base';
import { FinancialSourceLineage } from './financial-source-lineage';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { useWorkspace } from '@/lib/context';

export interface FinancialTrendSeries {
  name: string;
  data: (number | null)[];
  color?: string;
  type?: 'line' | 'bar';
  isForecast?: boolean;
}

export interface FinancialTrendChartProps {
  title: string;
  subtitle?: string;
  labels: string[];
  series: FinancialTrendSeries[];
  currency?: string;
  height?: number;
  metricId?: string;
  onPointClick?: (params: any) => void;
  className?: string;
}

export function FinancialTrendChart({
  title,
  subtitle,
  labels,
  series,
  currency: currencyProp,
  height = 280,
  metricId,
  onPointClick,
  className = '',
}: FinancialTrendChartProps) {
  const { entity } = useWorkspace();
  const currency = currencyProp ?? entity.functional_currency;
  const chartOption: EChartsOption = useMemo(() => {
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
      series: series.map((s, idx) => ({
        name: s.name,
        type: s.type || 'line',
        smooth: true,
        data: s.data,
        itemStyle: { color: s.color || FINAI_CHART_COLORS[idx % FINAI_CHART_COLORS.length] },
        lineStyle: { width: 2.5, type: s.isForecast ? 'dashed' : 'solid' },
        showSymbol: Boolean(s.isForecast),
      })),
    };
  }, [labels, series, currency]);

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="text-[13px] font-bold text-slate-800">{title}</h4>
          {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        {metricId && (
          <FinancialSourceLineage
            metricId={metricId}
            version="Historical Trace Validated"
          />
        )}
      </div>

      <EChartBase
        option={chartOption}
        height={height}
        showToolbox={false}
        onEvents={onPointClick ? { click: onPointClick } : undefined}
      />
    </div>
  );
}
