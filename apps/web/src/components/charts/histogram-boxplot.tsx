'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS } from '@/lib/chart-theme';

interface BoxPlotData {
  category: string;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  outliers?: number[];
}

interface BoxPlotChartProps {
  data: BoxPlotData[];
  title?: string;
  height?: number;
  className?: string;
}

export function BoxPlotChart({
  data,
  title,
  height = 340,
  className = '',
}: BoxPlotChartProps) {
  const { user, entity } = useWorkspace();

  const chartOption: EChartsOption = useMemo(() => {
    if (!data || !data.length) {
      return {
        title: { text: 'No distribution data available', left: 'center', top: 'center' },
      };
    }

    const categories = data.map((d) => d.category);
    const boxData = data.map((d) => [d.min, d.q1, d.median, d.q3, d.max]);

    return {
      title: title ? { text: title, textStyle: { fontSize: 13, fontWeight: 'bold' } } : undefined,
      grid: {
        top: title ? '12%' : '8%',
        left: '3%',
        right: '4%',
        bottom: '10%',
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: categories,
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
        trigger: 'item',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          const item = data[params.dataIndex];
          if (!item) return '';
          return `
            <div style="font-weight: 600; margin-bottom: 4px;">${item.category}</div>
            <div style="font-size: 11px;">Max: ${formatMoney(String(item.max), { locale: user.locale, minorUnits: entity.minor_units })}</div>
            <div style="font-size: 11px;">Q3 (75%): ${formatMoney(String(item.q3), { locale: user.locale, minorUnits: entity.minor_units })}</div>
            <div style="font-size: 11px; font-weight: bold; color: ${FINAI_THEME.primaryBlue};">Median: ${formatMoney(String(item.median), { locale: user.locale, minorUnits: entity.minor_units })}</div>
            <div style="font-size: 11px;">Q1 (25%): ${formatMoney(String(item.q1), { locale: user.locale, minorUnits: entity.minor_units })}</div>
            <div style="font-size: 11px;">Min: ${formatMoney(String(item.min), { locale: user.locale, minorUnits: entity.minor_units })}</div>
          `;
        },
      },
      series: [
        {
          name: 'Boxplot',
          type: 'boxplot',
          data: boxData,
          itemStyle: {
            color: CHART_TOKENS.accentSoft,
            borderColor: FINAI_THEME.primaryBlue,
            borderWidth: 1.5,
          },
        },
      ],
    };
  }, [data, title, user.locale, entity.minor_units]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
