'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME, FINAI_CHART_COLORS } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS } from '@/lib/chart-theme';

export interface TreemapItem {
  name: string;
  value: number;
  children?: TreemapItem[];
  itemStyle?: { color?: string };
}

interface TreemapChartProps {
  data: TreemapItem[];
  title?: string;
  height?: number;
  className?: string;
}

export function TreemapChart({
  data,
  title,
  height = 360,
  className = '',
}: TreemapChartProps) {
  const { user, entity } = useWorkspace();

  const chartOption: EChartsOption = useMemo(() => {
    if (!data || !data.length) {
      return {
        title: { text: 'No treemap data available', left: 'center', top: 'center' },
      };
    }

    return {
      title: title ? { text: title, textStyle: { fontSize: 14, fontWeight: 'bold' } } : undefined,
      tooltip: {
        formatter: (info: any) => {
          const val = formatMoney(String(info.value), {
            locale: user.locale,
            minorUnits: entity.minor_units,
          });
          const treePathInfo = info.treePathInfo || [];
          const path = treePathInfo.map((p: any) => p.name).filter(Boolean).join(' / ');

          return `
            <div style="font-size: 11px; color: ${FINAI_THEME.textMuted}; margin-bottom: 2px;">
              ${path || info.name}
            </div>
            <div style="font-weight: 700; color: ${FINAI_THEME.textDark};">
              ${info.name}: <span style="color: ${FINAI_THEME.primaryBlue};">${val} ${entity.functional_currency}</span>
            </div>
          `;
        },
      },
      series: [
        {
          type: 'treemap',
          visibleMin: 300,
          label: {
            show: true,
            formatter: '{b}',
            fontSize: 12,
            fontFamily: FINAI_THEME.fontFamily,
          },
          upperLabel: {
            show: true,
            height: 24,
            color: FINAI_THEME.textDark,
            fontFamily: FINAI_THEME.fontFamily,
            fontWeight: 600,
          },
          itemStyle: {
            borderColor: CHART_TOKENS.surface,
            borderWidth: 2,
            gapWidth: 2,
          },
          levels: [
            {
              itemStyle: {
                borderColor: CHART_TOKENS.surface,
                borderWidth: 3,
                gapWidth: 3,
              },
            },
            {
              color: FINAI_CHART_COLORS,
              colorMappingBy: 'id',
              itemStyle: {
                gapWidth: 1,
              },
            },
          ],
          data: data,
        },
      ],
    };
  }, [data, title, user.locale, entity.minor_units, entity.functional_currency]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
