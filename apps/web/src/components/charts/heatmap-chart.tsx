'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { SEQUENTIAL_BLUE } from '@/lib/chart-theme';

interface HeatmapChartProps {
  xLabels: string[]; // e.g. Months: ['Mar 2026', 'Apr 2026', ...]
  yLabels: string[]; // e.g. Metrics: ['Revenue', 'Gross Profit', 'Expenses', 'Net Income']
  data: [number, number, number][]; // [xIndex, yIndex, value]
  title?: string;
  height?: number;
  className?: string;
}

export function HeatmapChart({
  xLabels,
  yLabels,
  data,
  title,
  height = 280,
  className = '',
}: HeatmapChartProps) {
  const { user, entity } = useWorkspace();

  const chartOption: EChartsOption = useMemo(() => {
    if (!data || !data.length) {
      return {
        title: { text: 'No heatmap data available', left: 'center', top: 'center' },
      };
    }

    const values = data.map((d) => d[2]);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);

    return {
      title: title ? { text: title, textStyle: { fontSize: 14, fontWeight: 'bold' } } : undefined,
      grid: {
        top: title ? '16%' : '8%',
        bottom: '15%',
        left: '12%',
        right: '6%',
      },
      xAxis: {
        type: 'category',
        data: xLabels,
        splitArea: { show: true },
        axisLabel: { color: FINAI_THEME.textMuted, fontSize: 11 },
      },
      yAxis: {
        type: 'category',
        data: yLabels,
        splitArea: { show: true },
        axisLabel: { color: FINAI_THEME.textDark, fontWeight: 500, fontSize: 11 },
      },
      visualMap: {
        min: minVal,
        max: maxVal,
        calculable: true,
        orient: 'horizontal',
        left: 'center',
        bottom: '0%',
        inRange: {
          color: [SEQUENTIAL_BLUE[0], SEQUENTIAL_BLUE[2], SEQUENTIAL_BLUE[4], SEQUENTIAL_BLUE[5], SEQUENTIAL_BLUE[6]],
        },
        textStyle: {
          color: FINAI_THEME.textMuted,
          fontSize: 10,
        },
      },
      tooltip: {
        position: 'top',
        formatter: (params: any) => {
          const [xIdx, yIdx, val] = params.value;
          const formatted = formatMoney(String(val), {
            locale: user.locale,
            minorUnits: entity.minor_units,
          });
          return `
            <div style="font-size: 11px; color: ${FINAI_THEME.textMuted};">${xLabels[xIdx]}</div>
            <div style="font-weight: 700; color: ${FINAI_THEME.textDark};">
              ${yLabels[yIdx]}: ${formatted} ${entity.functional_currency}
            </div>
          `;
        },
      },
      series: [
        {
          type: 'heatmap',
          data: data,
          label: {
            show: true,
            formatter: (p: any) => {
              const v = p.value[2];
              if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
              if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
              return String(v);
            },
            fontSize: 10,
          },
          emphasis: {
            itemStyle: {
              shadowBlur: 10,
              shadowColor: 'rgba(0, 0, 0, 0.4)',
            },
          },
        },
      ],
    };
  }, [xLabels, yLabels, data, title, user.locale, entity.minor_units, entity.functional_currency]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
