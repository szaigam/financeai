'use client';

import dynamic from 'next/dynamic';
import React, { useEffect, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';

// FinAI Official Palette Design Tokens
export const FINAI_THEME = {
  primaryNavy: '#163A5F',
  primaryBlue: '#2563EB',
  secondaryNavy: '#0F2744',
  successGreen: '#15803D',
  warningAmber: '#B45309',
  dangerRed: '#B91C1C',
  purple: '#7C3AED',
  teal: '#0D9488',
  cyan: '#06B6D4',
  textDark: '#172B4D',
  textMuted: '#64748B',
  border: '#E2E8F0',
  gridLine: '#F1F5F9',
  cardBg: '#FFFFFF',
  surface: '#F7F9FC',
  fontFamily: "'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
};

export const FINAI_CHART_COLORS = [
  '#2563EB', // Blue
  '#15803D', // Green
  '#7C3AED', // Purple
  '#0D9488', // Teal
  '#B45309', // Amber
  '#06B6D4', // Cyan
  '#EC4899', // Pink
  '#6366F1', // Indigo
];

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
      backgroundColor: '#FFFFFF',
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
