'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { ChartEmptyState } from './chart-toolbar';
import { EChartBase, FINAI_THEME } from './echart-base';

interface GaugeChartProps {
  /** 0 to 100; null when the score could not be worked out, which shows as missing rather than a needle at zero. */
  value: number | null;
  title?: string;
  subtitle?: string;
  height?: number;
  className?: string;
}

export function GaugeChart({
  value,
  title,
  subtitle,
  height = 280,
  className = '',
}: GaugeChartProps) {
  const chartOption: EChartsOption = useMemo(() => {
    return {
      title: title
        ? {
            text: title,
            subtext: subtitle,
            left: 'center',
            top: '4%',
            textStyle: { fontSize: 13, fontWeight: 'bold', color: FINAI_THEME.textDark },
            subtextStyle: { fontSize: 11, color: FINAI_THEME.textMuted },
          }
        : undefined,
      series: [
        {
          type: 'gauge',
          startAngle: 180,
          endAngle: 0,
          min: 0,
          max: 100,
          splitNumber: 5,
          radius: '90%',
          center: ['50%', '70%'],
          axisLine: {
            lineStyle: {
              width: 14,
              color: [
                [0.4, FINAI_THEME.dangerRed],
                [0.7, FINAI_THEME.warningAmber],
                [1, FINAI_THEME.successGreen],
              ],
            },
          },
          pointer: {
            icon: 'path://M12.8,0.7l12,40.1H0.7L12.8,0.7z',
            length: '65%',
            width: 8,
            offsetCenter: [0, '-10%'],
            itemStyle: {
              color: FINAI_THEME.primaryNavy,
            },
          },
          axisTick: {
            length: 6,
            lineStyle: { color: 'auto', width: 1 },
          },
          splitLine: {
            length: 12,
            lineStyle: { color: 'auto', width: 2 },
          },
          axisLabel: {
            color: FINAI_THEME.textMuted,
            fontSize: 10,
            distance: -28,
            formatter: (v: number) => {
              if (v === 0) return '0';
              if (v === 50) return '50';
              if (v === 100) return '100';
              return '';
            },
          },
          title: {
            offsetCenter: [0, '20%'],
            fontSize: 12,
            color: FINAI_THEME.textMuted,
          },
          detail: {
            fontSize: 26,
            offsetCenter: [0, '-10%'],
            valueAnimation: true,
            formatter: '{value}',
            color: FINAI_THEME.textDark,
            fontFamily: FINAI_THEME.fontFamily,
            fontWeight: 'bold',
          },
          data: [
            {
              value: Number(value ?? 0),
              name: 'Health Score',
            },
          ],
        },
      ],
    };
  }, [value, title, subtitle]);

  if (value === null || value === undefined || Number.isNaN(Number(value))) return <div className={className}><ChartEmptyState height={height}>No score for this period</ChartEmptyState></div>;
  return <EChartBase option={chartOption} height={height} className={className} />;
}
