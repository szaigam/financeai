'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS } from '@/lib/chart-theme';

export interface TornadoItem {
  driver: string;
  variance: number; // positive = favorable, negative = unfavorable
}

interface TornadoChartProps {
  data: TornadoItem[];
  title?: string;
  height?: number;
  className?: string;
}

export function TornadoChart({
  data,
  title,
  height = 320,
  className = '',
}: TornadoChartProps) {
  const { user, entity } = useWorkspace();

  const chartOption: EChartsOption = useMemo(() => {
    if (!data || !data.length) {
      return {
        title: { text: 'No variance driver data available', left: 'center', top: 'center' },
      };
    }

    // Sort by absolute variance ascending so largest magnitude is at top in horizontal bar
    const sorted = [...data].sort((a, b) => Math.abs(a.variance) - Math.abs(b.variance));
    const categories = sorted.map((d) => d.driver);
    const seriesData = sorted.map((d) => ({
      value: d.variance,
      itemStyle: {
        color: d.variance >= 0 ? FINAI_THEME.successGreen : FINAI_THEME.dangerRed,
        borderRadius: d.variance >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4],
      },
    }));

    return {
      title: title ? { text: title, textStyle: { fontSize: 13, fontWeight: 'bold' } } : undefined,
      grid: {
        top: title ? '12%' : '6%',
        bottom: '8%',
        left: '2%',
        right: '4%',
        containLabel: true,
      },
      xAxis: {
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
        type: 'category',
        data: categories,
        axisLine: { lineStyle: { color: FINAI_THEME.border } },
        axisLabel: {
          color: FINAI_THEME.textDark,
          fontSize: 11,
          fontWeight: 500,
        },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          const item = params[0];
          const val = item.value;
          const isFav = val >= 0;
          const formatted = formatMoney(String(val), {
            locale: user.locale,
            minorUnits: entity.minor_units,
          });
          return `
            <div style="font-weight: 600;">${item.name}</div>
            <div style="color: ${isFav ? FINAI_THEME.successGreen : FINAI_THEME.dangerRed}; font-weight: 700;">
              ${isFav ? 'Favorable: +' : 'Unfavorable: '}${formatted} ${entity.functional_currency}
            </div>
          `;
        },
      },
      series: [
        {
          type: 'bar',
          data: seriesData,
          label: {
            show: true,
            position: 'inside',
            formatter: (p: any) => {
              const v = p.value;
              if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
              if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
              return String(v);
            },
            color: CHART_TOKENS.surface,
            fontSize: 10,
            fontWeight: 'bold',
          },
        },
      ],
    };
  }, [data, title, user.locale, entity.minor_units, entity.functional_currency]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
