'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME, FINAI_CHART_COLORS } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export interface BubblePoint {
  name: string;
  revenue: number;
  marginPct: number;
  volume: number;
  category?: string;
}

interface ScatterBubbleProps {
  data: BubblePoint[];
  title?: string;
  height?: number;
  className?: string;
}

export function ScatterBubbleChart({
  data,
  title,
  height = 360,
  className = '',
}: ScatterBubbleProps) {
  const { user, entity } = useWorkspace();

  const chartOption: EChartsOption = useMemo(() => {
    if (!data || !data.length) {
      return {
        title: { text: 'No bubble data available', left: 'center', top: 'center' },
      };
    }

    return {
      title: title ? { text: title, textStyle: { fontSize: 13, fontWeight: 'bold' } } : undefined,
      grid: {
        top: title ? '12%' : '8%',
        left: '4%',
        right: '4%',
        bottom: '10%',
        containLabel: true,
      },
      xAxis: {
        name: 'Revenue',
        nameLocation: 'middle',
        nameGap: 24,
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
      yAxis: {
        name: 'Margin (%)',
        nameLocation: 'middle',
        nameGap: 30,
        type: 'value',
        splitLine: { lineStyle: { color: FINAI_THEME.gridLine } },
        axisLabel: {
          color: FINAI_THEME.textMuted,
          formatter: '{value}%',
        },
      },
      tooltip: {
        formatter: (params: any) => {
          const pt: BubblePoint = params.data.raw;
          const rev = formatMoney(String(pt.revenue), {
            locale: user.locale,
            minorUnits: entity.minor_units,
          });
          return `
            <div style="font-weight: 700; margin-bottom: 4px;">${pt.name}</div>
            <div style="font-size: 11px;">Revenue: <b>${rev} ${entity.functional_currency}</b></div>
            <div style="font-size: 11px;">Margin: <b>${pt.marginPct.toFixed(1)}%</b></div>
            <div style="font-size: 11px;">Volume: <b>${pt.volume}</b></div>
          `;
        },
      },
      series: [
        {
          type: 'scatter',
          data: data.map((d, i) => ({
            value: [d.revenue, d.marginPct, d.volume],
            raw: d,
            itemStyle: {
              color: FINAI_CHART_COLORS[i % FINAI_CHART_COLORS.length],
              opacity: 0.8,
            },
          })),
          symbolSize: (val: any) => {
            const vol = val[2];
            return Math.min(Math.max(vol * 1.5, 12), 48);
          },
        },
      ],
    };
  }, [data, title, user.locale, entity.minor_units, entity.functional_currency]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
