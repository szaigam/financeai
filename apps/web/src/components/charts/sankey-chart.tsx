'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export interface SankeyNode {
  name: string;
  itemStyle?: { color: string };
}

export interface SankeyLink {
  source: string;
  target: string;
  value: number;
}

interface SankeyChartProps {
  nodes?: SankeyNode[];
  links?: SankeyLink[];
  height?: number;
  className?: string;
  title?: string;
}

export function SankeyChart({
  nodes,
  links,
  height = 380,
  className = '',
  title,
}: SankeyChartProps) {
  const { user, entity } = useWorkspace();

  const chartOption: EChartsOption = useMemo(() => {
    if (!links || !links.length) {
      return {
        title: { text: 'No flow data available', left: 'center', top: 'center' },
      };
    }

    return {
      title: title ? { text: title, textStyle: { fontSize: 14, fontWeight: 'bold' } } : undefined,
      tooltip: {
        trigger: 'item',
        triggerOn: 'mousemove',
        formatter: (params: any) => {
          if (params.dataType === 'edge') {
            const val = formatMoney(String(params.data.value), {
              locale: user.locale,
              minorUnits: entity.minor_units,
            });
            return `
              <div style="font-weight: 600;">${params.data.source} → ${params.data.target}</div>
              <div style="color: ${FINAI_THEME.primaryBlue}; font-weight: 700; margin-top: 4px;">
                ${val} ${entity.functional_currency}
              </div>
            `;
          }
          return `<div style="font-weight: 600;">${params.name}</div>`;
        },
      },
      series: [
        {
          type: 'sankey',
          layout: 'none',
          emphasis: { focus: 'adjacency' },
          nodeAlign: 'justify',
          orient: 'horizontal',
          draggable: false,
          data: nodes,
          links: links,
          lineStyle: {
            color: 'gradient',
            curveness: 0.5,
            opacity: 0.45,
          },
          label: {
            color: FINAI_THEME.textDark,
            fontFamily: FINAI_THEME.fontFamily,
            fontSize: 11,
            fontWeight: 500,
          },
          itemStyle: {
            borderWidth: 1,
            borderColor: FINAI_THEME.border,
          },
        },
      ],
    };
  }, [nodes, links, title, user.locale, entity.minor_units, entity.functional_currency]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
