'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export interface FanChartDataPoint {
  period: string; // e.g. 'Oct 2026'
  actual?: number | null;
  forecast?: number | null;
  lower95?: number | null;
  lower80?: number | null;
  upper80?: number | null;
  upper95?: number | null;
}

interface FanChartForecastProps {
  data: FanChartDataPoint[];
  title?: string;
  metricLabel?: string;
  height?: number;
  className?: string;
}

export function FanChartForecast({
  data,
  title,
  metricLabel = 'Revenue',
  height = 360,
  className = '',
}: FanChartForecastProps) {
  const { user, entity } = useWorkspace();

  const chartOption: EChartsOption = useMemo(() => {
    if (!data || !data.length) {
      return {
        title: { text: 'No forecast data available', left: 'center', top: 'center' },
      };
    }

    const periods = data.map((d) => d.period);
    const actuals = data.map((d) => (d.actual !== undefined ? d.actual : null));
    const forecasts = data.map((d) => (d.forecast !== undefined ? d.forecast : null));

    // Area bands for confidence intervals
    // Base 95: lower95
    // Delta 95 to 80: lower80 - lower95
    // Delta 80 to upper80: upper80 - lower80
    // Delta upper80 to upper95: upper95 - upper80
    const lower95Base = data.map((d) => d.lower95 ?? null);
    const band80Span = data.map((d) =>
      d.upper80 !== undefined && d.lower80 !== undefined && d.upper80 !== null && d.lower80 !== null
        ? d.upper80 - d.lower80
        : null
    );
    const band95Span = data.map((d) =>
      d.upper95 !== undefined && d.lower95 !== undefined && d.upper95 !== null && d.lower95 !== null
        ? d.upper95 - d.lower95
        : null
    );

    return {
      title: title ? { text: title, textStyle: { fontSize: 14, fontWeight: 'bold' } } : undefined,
      legend: {
        top: 0,
        data: ['Historical Actual', 'Forecast Model', '80% Confidence Interval', '95% Confidence Interval'],
        textStyle: { color: FINAI_THEME.textMuted, fontSize: 11 },
      },
      grid: {
        top: '12%',
        bottom: '10%',
        left: '2%',
        right: '4%',
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: periods,
        axisLine: { lineStyle: { color: FINAI_THEME.border } },
        axisLabel: { color: FINAI_THEME.textMuted, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: FINAI_THEME.gridLine } },
        axisLabel: {
          color: FINAI_THEME.textMuted,
          formatter: (v: number) => {
            if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
            if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
            return String(v);
          },
        },
      },
      tooltip: {
        trigger: 'axis',
        formatter: (params: any) => {
          const list = Array.isArray(params) ? params : [params];
          const idx = list[0]?.dataIndex;
          const p = data[idx];
          if (!p) return '';
          let html = `<div style="font-weight: 600; margin-bottom: 4px;">${p.period}</div>`;
          if (p.actual !== null && p.actual !== undefined) {
            const val = formatMoney(String(p.actual), { locale: user.locale, minorUnits: entity.minor_units });
            html += `<div style="display:flex; justify-content:space-between; gap:16px;"><span>Actual:</span><b>${val} ${entity.functional_currency}</b></div>`;
          }
          if (p.forecast !== null && p.forecast !== undefined) {
            const val = formatMoney(String(p.forecast), { locale: user.locale, minorUnits: entity.minor_units });
            html += `<div style="display:flex; justify-content:space-between; gap:16px; color:#2563EB;"><span>Forecast:</span><b>${val} ${entity.functional_currency}</b></div>`;
          }
          if (p.lower80 && p.upper80) {
            const l80 = formatMoney(String(p.lower80), { locale: user.locale, minorUnits: entity.minor_units });
            const u80 = formatMoney(String(p.upper80), { locale: user.locale, minorUnits: entity.minor_units });
            html += `<div style="font-size:11px; color:#64748B; margin-top:4px;">80% CI: ${l80} - ${u80}</div>`;
          }
          return html;
        },
      },
      series: [
        {
          name: 'Historical Actual',
          type: 'line',
          data: actuals,
          symbol: 'circle',
          symbolSize: 6,
          itemStyle: { color: FINAI_THEME.primaryNavy },
          lineStyle: { width: 3 },
        },
        {
          name: 'Forecast Model',
          type: 'line',
          data: forecasts,
          symbol: 'diamond',
          symbolSize: 6,
          itemStyle: { color: FINAI_THEME.primaryBlue },
          lineStyle: { width: 2.5, type: 'dashed' },
        },
        {
          name: '95% CI Lower Base',
          type: 'line',
          data: lower95Base,
          lineStyle: { opacity: 0 },
          stack: 'confidence-95',
          symbol: 'none',
        },
        {
          name: '95% Confidence Interval',
          type: 'line',
          data: band95Span,
          lineStyle: { opacity: 0 },
          areaStyle: { color: 'rgba(37, 99, 235, 0.12)' },
          stack: 'confidence-95',
          symbol: 'none',
        },
      ],
    };
  }, [data, title, metricLabel, user.locale, entity.minor_units, entity.functional_currency]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
