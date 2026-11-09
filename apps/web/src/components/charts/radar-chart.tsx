'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from './echart-base';

export interface RadarIndicator {
  name: string;
  max: number;
}

export interface RadarSeriesItem {
  name: string;
  value: number[];
  color?: string;
}

interface RadarChartProps {
  indicators: RadarIndicator[];
  series: RadarSeriesItem[];
  title?: string;
  height?: number;
  className?: string;
}

export function RadarChart({
  indicators,
  series,
  title,
  height = 340,
  className = '',
}: RadarChartProps) {
  const chartOption: EChartsOption = useMemo(() => {
    if (!indicators || !indicators.length || !series || !series.length) {
      return {
        title: { text: 'No radar metrics available', left: 'center', top: 'center' },
      };
    }

    return {
      title: title ? { text: title, textStyle: { fontSize: 14, fontWeight: 'bold' } } : undefined,
      legend: {
        bottom: 0,
        data: series.map((s) => s.name),
        textStyle: { color: FINAI_THEME.textMuted, fontSize: 11 },
      },
      tooltip: {
        trigger: 'item',
      },
      radar: {
        indicator: indicators.map((ind) => ({
          name: ind.name,
          max: ind.max,
          color: FINAI_THEME.textDark,
        })),
        shape: 'polygon',
        splitNumber: 4,
        axisName: {
          color: FINAI_THEME.textDark,
          fontSize: 11,
          fontWeight: 600,
        },
        splitLine: {
          lineStyle: {
            color: [
              'rgba(226, 232, 240, 0.4)',
              'rgba(226, 232, 240, 0.6)',
              'rgba(226, 232, 240, 0.8)',
              'rgba(226, 232, 240, 1)',
            ],
          },
        },
        splitArea: {
          show: true,
          areaStyle: {
            color: ['#FFFFFF', '#F8FAFC', '#F1F5F9', '#E2E8F0'].map((c) => `${c}33`),
          },
        },
        axisLine: {
          lineStyle: { color: FINAI_THEME.border },
        },
      },
      series: [
        {
          type: 'radar',
          data: series.map((s) => ({
            name: s.name,
            value: s.value,
            itemStyle: { color: s.color || FINAI_THEME.primaryBlue },
            areaStyle: {
              color: `${s.color || FINAI_THEME.primaryBlue}33`,
            },
            lineStyle: {
              width: 2,
            },
          })),
        },
      ],
    };
  }, [indicators, series, title]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
