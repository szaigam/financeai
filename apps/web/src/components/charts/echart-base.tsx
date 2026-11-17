'use client';

import dynamic from 'next/dynamic';
import React, { useEffect, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { CHART_TOKENS, SERIES_PALETTE } from '@/lib/chart-theme';

// The shared chart palette (lib/chart-theme.ts), under the names this module has always exported.
export const FINAI_THEME = {
  primaryNavy: CHART_TOKENS.navy,
  primaryBlue: CHART_TOKENS.accent,
  secondaryNavy: CHART_TOKENS.navyDark,
  successGreen: CHART_TOKENS.positive,
  warningAmber: CHART_TOKENS.warning,
  dangerRed: CHART_TOKENS.negative,
  purple: SERIES_PALETTE[2],
  teal: CHART_TOKENS.teal,
  cyan: SERIES_PALETTE[5],
  textDark: CHART_TOKENS.ink,
  textMuted: CHART_TOKENS.inkMuted,
  border: CHART_TOKENS.line,
  gridLine: CHART_TOKENS.grid,
  cardBg: CHART_TOKENS.surface,
  surface: CHART_TOKENS.canvas,
  fontFamily: CHART_TOKENS.font,
};

export const FINAI_CHART_COLORS: string[] = [...SERIES_PALETTE];

// Dynamically import ReactECharts to prevent SSR canvas issues
const ReactEChartsCore = dynamic(
  () => import('echarts-for-react'),
  { ssr: false, loading: () => <div className="h-full w-full animate-pulse rounded-xl bg-slate-100" /> }
);

export interface EChartBaseProps {
  option: EChartsOption;
  height?: number | string;
  className?: string;
  onEvents?: Record<string, (params: any) => void>;
  showToolbox?: boolean;
}

export function EChartBase({
  option,
  height = 320,
  className = '',
  onEvents,
  showToolbox = false,
}: EChartBaseProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Ensure grid has containLabel: true if grid is specified without it, preventing axis cutoff
  const safeGrid = Array.isArray(option.grid)
    ? option.grid.map((g) => ({ containLabel: true, ...g }))
    : option.grid
    ? { containLabel: true, ...option.grid }
    : undefined;

  // Merge default enterprise styling
  const mergedOption: EChartsOption = {
    textStyle: {
      fontFamily: FINAI_THEME.fontFamily,
      color: FINAI_THEME.textMuted,
      fontSize: 12,
    },
    toolbox:
      showToolbox && (typeof height !== 'number' || height >= 180)
        ? {
            feature: {
              saveAsImage: {
                title: 'Export PNG',
                pixelRatio: 2,
                iconStyle: { borderColor: FINAI_THEME.textMuted },
              },
              dataView: {
                title: 'Data View',
                lang: ['Data View', 'Close', 'Refresh'],
                readOnly: true,
                iconStyle: { borderColor: FINAI_THEME.textMuted },
              },
              restore: {
                title: 'Reset',
                iconStyle: { borderColor: FINAI_THEME.textMuted },
              },
            },
            right: 12,
            top: 0,
            itemSize: 13,
            itemGap: 10,
          }
        : undefined,
    tooltip: {
      backgroundColor: CHART_TOKENS.surface,
      borderColor: FINAI_THEME.border,
      borderWidth: 1,
      padding: [10, 14],
      textStyle: {
        color: FINAI_THEME.textDark,
        fontFamily: FINAI_THEME.fontFamily,
        fontSize: 12,
      },
      extraCssText: 'box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08); border-radius: 8px;',
      ...((option.tooltip as any) || {}),
    },
    ...option,
    ...(safeGrid ? { grid: safeGrid } : {}),
  };

  if (!mounted) {
    return (
      <div
        style={{ height }}
        className={`w-full animate-pulse rounded-xl bg-slate-100 ${className}`}
      />
    );
  }

  return (
    <div ref={containerRef} className={`w-full relative ${className}`} style={{ height }}>
      <ReactEChartsCore
        option={mergedOption}
        style={{ height: '100%', width: '100%' }}
        onEvents={onEvents}
        notMerge={true}
        lazyUpdate={true}
      />
    </div>
  );
}
