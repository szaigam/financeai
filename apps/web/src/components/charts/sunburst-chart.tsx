'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME, FINAI_CHART_COLORS } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS } from '@/lib/chart-theme';

export interface SunburstNode {
  name: string;
  value?: number;
  children?: SunburstNode[];
  itemStyle?: { color: string };
}

interface SunburstChartProps {
  data: SunburstNode[];
  title?: string;
  height?: number;
  className?: string;
}

export function SunburstChart({
  data,
  title,
  height = 360,
  className = '',
}: SunburstChartProps) {
  const { user, entity } = useWorkspace();

  const chartOption: EChartsOption = useMemo(() => {
    if (!data || !data.length) {
      return {
        title: { text: 'No hierarchical data available', left: 'center', top: 'center' },
      };
    }

    return {
      title: title ? { text: title, textStyle: { fontSize: 14, fontWeight: 'bold' } } : undefined,
      color: FINAI_CHART_COLORS,
      tooltip: {
        trigger: 'item',
        formatter: (params: any) => {
          const val = params.value
            ? formatMoney(String(params.value), {
                locale: user.locale,
                minorUnits: entity.minor_units,
              })
            : '';
          return `
            <div style="font-weight: 600;">${params.name}</div>
            ${val ? `<div style="color: ${FINAI_THEME.primaryBlue}; font-weight: 700;">${val} ${entity.functional_currency}</div>` : ''}
          `;
        },
      },
      series: [
        {
          type: 'sunburst',
          data: data,
          radius: ['15%', '85%'],
          label: {
            rotate: 'radial',
            fontSize: 10,
            color: FINAI_THEME.textDark,
          },
          itemStyle: {
            borderWidth: 1,
            borderColor: CHART_TOKENS.surface,
          },
          emphasis: {
            focus: 'ancestor',
          },
          levels: [
            {},
            {
              r0: '15%',
              r: '45%',
              itemStyle: { borderWidth: 2 },
              label: { rotate: 'tangential', fontWeight: 'bold' },
            },
            {
              r0: '45%',
              r: '72%',
              label: { align: 'right' },
            },
            {
              r0: '72%',
              r: '85%',
              label: { position: 'outside', padding: 3, silent: false },
              itemStyle: { borderWidth: 2 },
            },
          ],
        },
      ],
    };
  }, [data, title, user.locale, entity.minor_units, entity.functional_currency]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
