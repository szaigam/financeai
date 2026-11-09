'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from './echart-base';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export interface WaterfallStep {
  step: string;
  amount: string | number;
  type?: 'total' | 'subtotal' | 'reduction' | 'addition' | 'adjustment' | 'final' | string;
}

interface WaterfallChartProps {
  data: WaterfallStep[];
  title?: string;
  height?: number;
  currency?: string;
  className?: string;
}

export function WaterfallChart({
  data,
  title,
  height = 360,
  currency,
  className = '',
}: WaterfallChartProps) {
  const { user, entity } = useWorkspace();
  const activeCurrency = currency || entity.functional_currency;

  const chartOption: EChartsOption = useMemo(() => {
    if (!data || !data.length) {
      return {
        title: { text: 'No waterfall data available', left: 'center', top: 'center' },
      };
    }

    const categories = data.map((d) => d.step);
    const baseData: number[] = [];
    const changeData: { value: number; itemStyle: { color: string; borderRadius?: number[] } }[] = [];

    let running = 0;

    data.forEach((item) => {
      const amt = Number(item.amount);
      const isTotal = item.type === 'total' || item.type === 'subtotal' || item.type === 'final';

      if (isTotal) {
        // Summary bar: starts from 0 up to running or item amount
        baseData.push(0);
        changeData.push({
          value: Math.abs(amt),
          itemStyle: {
            color: amt >= 0 ? FINAI_THEME.primaryNavy : FINAI_THEME.dangerRed,
            borderRadius: [4, 4, 0, 0],
          },
        });
        running = amt;
      } else {
        // Incremental or decremental step
        if (amt >= 0) {
          baseData.push(running);
          changeData.push({
            value: amt,
            itemStyle: {
              color: FINAI_THEME.successGreen,
              borderRadius: [4, 4, 0, 0],
            },
          });
          running += amt;
        } else {
          running += amt; // decrease
          baseData.push(running);
          changeData.push({
            value: Math.abs(amt),
            itemStyle: {
              color: FINAI_THEME.dangerRed,
              borderRadius: [4, 4, 0, 0],
            },
          });
        }
      }
    });

    return {
      title: title ? { text: title, textStyle: { fontSize: 14, fontWeight: 'bold' } } : undefined,
      grid: {
        left: '2%',
        right: '4%',
        bottom: '12%',
        top: title ? '12%' : '8%',
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: categories,
        axisLine: { lineStyle: { color: FINAI_THEME.border } },
        axisLabel: {
          interval: 0,
          rotate: categories.length > 6 ? 28 : 0,
          color: FINAI_THEME.textMuted,
          fontSize: 11,
          formatter: (val: string) => {
            if (val.length > 15) return `${val.slice(0, 14)}…`;
            return val;
          },
        },
      },
      yAxis: {
        type: 'value',
        axisLine: { show: false },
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
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          const index = params[0]?.dataIndex;
          if (index === undefined || !data[index]) return '';
          const item = data[index];
          const amt = Number(item.amount);
          const isNegative = amt < 0;
          const formatted = formatMoney(String(amt), {
            locale: user.locale,
            minorUnits: entity.minor_units,
          });

          return `
            <div style="font-weight: 600; margin-bottom: 4px; color: ${FINAI_THEME.textDark};">
              ${item.step}
            </div>
            <div style="display: flex; justify-content: space-between; gap: 16px;">
              <span style="color: ${FINAI_THEME.textMuted};">Impact:</span>
              <span style="font-weight: 700; color: ${
                item.type === 'final' || item.type === 'total' || item.type === 'subtotal'
                  ? FINAI_THEME.primaryNavy
                  : isNegative
                  ? FINAI_THEME.dangerRed
                  : FINAI_THEME.successGreen
              };">
                ${formatted} ${activeCurrency}
              </span>
            </div>
          `;
        },
      },
      series: [
        {
          name: 'Placeholder',
          type: 'bar',
          stack: 'Total',
          itemStyle: {
            borderColor: 'transparent',
            color: 'transparent',
          },
          emphasis: {
            itemStyle: {
              borderColor: 'transparent',
              color: 'transparent',
            },
          },
          data: baseData,
        },
        {
          name: 'Movement',
          type: 'bar',
          stack: 'Total',
          data: changeData,
        },
      ],
    };
  }, [data, title, user.locale, entity.minor_units, activeCurrency]);

  return <EChartBase option={chartOption} height={height} className={className} />;
}
