'use client';

import React, { useMemo } from 'react';
import type { EChartsOption } from 'echarts';
import { EChartBase, FINAI_THEME } from '@/components/charts/echart-base';
import { FinancialSourceLineage } from './financial-source-lineage';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { CheckCircle2, AlertTriangle, Scale } from 'lucide-react';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS, SERIES_PALETTE } from '@/lib/chart-theme';

export interface BalanceSheetCompositionProps {
  currentAssets: number;
  nonCurrentAssets: number;
  currentLiabilities: number;
  longTermDebt: number;
  equity: number;
  retainedEarnings: number;
  currency?: string;
  height?: number;
  className?: string;
}

export function BalanceSheetComposition({
  currentAssets,
  nonCurrentAssets,
  currentLiabilities,
  longTermDebt,
  equity,
  retainedEarnings,
  currency: currencyProp,
  height = 280,
  className = '',
}: BalanceSheetCompositionProps) {
  const { entity } = useWorkspace();
  const currency = currencyProp ?? entity.functional_currency;
  const totalAssets = currentAssets + nonCurrentAssets;
  const totalLiabEquity = currentLiabilities + longTermDebt + equity + retainedEarnings;
  const isBalanced = Math.abs(totalAssets - totalLiabEquity) < 1;

  const chartOption: EChartsOption = useMemo(() => {
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          if (!Array.isArray(params)) return '';
          const header = `<div class="font-semibold text-slate-800 mb-1 border-b pb-1">${params[0].name}</div>`;
          const rows = params.map(
            (p: any) =>
              `<div class="flex items-center justify-between gap-4 py-0.5 text-xs">
                <span class="flex items-center gap-1.5"><span class="size-2 rounded-full" style="background:${p.color}"></span>${p.seriesName}</span>
                <span class="font-mono font-bold">${formatCurrencyAmount(p.value, currency)}</span>
              </div>`
          );
          return `<div class="p-2">${header}${rows.join('')}</div>`;
        },
      },
      legend: {
        right: 0,
        top: 0,
        icon: 'circle',
        itemGap: 12,
        textStyle: { fontSize: 11, color: FINAI_THEME.textDark },
      },
      grid: { left: 10, right: 20, top: 32, bottom: 8, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: {
          fontSize: 11,
          color: FINAI_THEME.textMuted,
          formatter: (v: number) => {
            const abs = Math.abs(v);
            if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
            if (abs >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
            return String(v);
          },
        },
        splitLine: { lineStyle: { color: FINAI_THEME.gridLine } },
      },
      yAxis: {
        type: 'category',
        data: ['Liabilities & Equity', 'Total Assets'],
        axisLine: { lineStyle: { color: FINAI_THEME.border } },
        axisLabel: { fontSize: 11, color: FINAI_THEME.textDark, fontWeight: 600 },
      },
      series: [
        // Assets series
        {
          name: 'Current Assets',
          type: 'bar',
          stack: 'assets',
          data: [0, currentAssets],
          itemStyle: { color: CHART_TOKENS.accent, borderRadius: [4, 0, 0, 4] },
          barMaxWidth: 24,
        },
        {
          name: 'Non-Current Assets',
          type: 'bar',
          stack: 'assets',
          data: [0, nonCurrentAssets],
          itemStyle: { color: CHART_TOKENS.teal, borderRadius: [0, 4, 4, 0] },
          barMaxWidth: 24,
        },
        // Liabilities & Equity series
        {
          name: 'Current Liabilities',
          type: 'bar',
          stack: 'liab',
          data: [currentLiabilities, 0],
          itemStyle: { color: CHART_TOKENS.negative, borderRadius: [4, 0, 0, 4] },
          barMaxWidth: 24,
        },
        {
          name: 'Long-Term Debt',
          type: 'bar',
          stack: 'liab',
          data: [longTermDebt, 0],
          itemStyle: { color: CHART_TOKENS.warning },
          barMaxWidth: 24,
        },
        {
          name: 'Shareholders Equity',
          type: 'bar',
          stack: 'liab',
          data: [equity + retainedEarnings, 0],
          itemStyle: { color: SERIES_PALETTE[2], borderRadius: [0, 4, 4, 0] },
          barMaxWidth: 24,
        },
      ],
    };
  }, [currentAssets, nonCurrentAssets, currentLiabilities, longTermDebt, equity, retainedEarnings, currency]);

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="text-[13px] font-bold text-slate-800 flex items-center gap-2">
            <Scale size={15} className="text-indigo-600" />
            Balance Sheet Composition & Equilibrium
          </h4>
          <p className="text-[11px] text-slate-500">
            Structural balance of capital employed against funding sources.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold border ${
              isBalanced
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {isBalanced ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
            {isBalanced ? 'Balanced: Assets = L + E' : 'Balance Sheet Out of Balance'}
          </span>
          <FinancialSourceLineage
            metricId="BS_EQUILIBRIUM"
            version="General Ledger Verified"
            formula="Assets = Liabilities + Equity"
          />
        </div>
      </div>

      <EChartBase option={chartOption} height={height} showToolbox={false} />
    </div>
  );
}
