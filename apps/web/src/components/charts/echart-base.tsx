'use client';

import dynamic from 'next/dynamic';
import React, { useEffect, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { type ChartHandle, ChartEmptyState, ChartToolbar } from './chart-toolbar';
import { CHART_HEIGHT, CHART_TOKENS, SERIES_PALETTE } from '@/lib/chart-theme';

// The shared chart palette (lib/chart-theme.ts), under the names this module has always exported.
export const FINAI_THEME = {
  primaryNavy: CHART_TOKENS.navy,
  primaryBlue: CHART_TOKENS.accent,
  secondaryNavy: CHART_TOKENS.navyDark,
  successGreen: CHART_TOKENS.positiveFill,
  warningAmber: CHART_TOKENS.warningFill,
  dangerRed: CHART_TOKENS.negativeFill,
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
  /** Shows the export and full-screen toolbar. On by default for charts of a useful size. */
  showToolbox?: boolean;
  /** Names exported files and the full-screen view. */
  title?: string;
}

const asList = <T,>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** The standard look of every axis: subtle grid, quiet axis line, labels that never overlap. A chart's own settings win. */
function axisDefaults(axis: any, kind: 'x' | 'y') {
  if (!axis || typeof axis !== 'object') return axis;
  const category = axis.type === 'category';
  return {
    ...axis,
    axisLine: { lineStyle: { color: CHART_TOKENS.axis }, ...(axis.axisLine ?? {}) },
    axisTick: axis.axisTick ?? { show: false },
    splitLine: axis.splitLine ?? (category ? { show: false } : { lineStyle: { color: CHART_TOKENS.grid } }),
    axisLabel: { color: CHART_TOKENS.inkMuted, hideOverlap: true, ...(category && kind === 'x' ? { interval: 'auto' } : {}), ...(axis.axisLabel ?? {}) },
  };
}

/** Whether the option holds any figure to draw: a chart of nothing says so instead of drawing empty axes. */
function hasData(option: EChartsOption) {
  const series = asList(option.series as any);
  if (!series.length) return Boolean((option as any).dataset);
  return series.some((s: any) => {
    const d = s?.data ?? s?.links ?? s?.nodes;
    if (d === undefined) return s?.type === 'gauge' || Boolean((option as any).dataset);
    return Array.isArray(d) ? d.some((x: any) => x !== null && x !== undefined && (typeof x !== 'object' || x.value !== null)) : true;
  });
}

/** The figures behind a category chart, for the Excel download: one row per category, one column per series. */
function rowsOf(option: EChartsOption): (string | number | null)[][] | null {
  const series = asList(option.series as any).filter((s: any) => Array.isArray(s?.data));
  if (!series.length) return null;
  const x = asList(option.xAxis as any).find((a: any) => a?.type === 'category' && Array.isArray(a.data)) ?? asList(option.yAxis as any).find((a: any) => a?.type === 'category' && Array.isArray(a.data));
  const val = (p: any) => (p === null || p === undefined ? null : typeof p === 'object' ? (Array.isArray(p.value) ? p.value[p.value.length - 1] : p.value ?? null) : Array.isArray(p) ? p[p.length - 1] : p);
  if (x) {
    return [['Category', ...series.map((s: any, i: number) => s.name ?? `Series ${i + 1}`)],
      ...x.data.map((c: any, i: number) => [typeof c === 'object' ? c.value ?? c.name : c, ...series.map((s: any) => val(s.data[i]))])];
  }
  // Pie, treemap, funnel: name and value pairs.
  return [['Name', 'Value'], ...series.flatMap((s: any) => s.data.map((d: any) => [d?.name ?? '', val(d)]))];
}

export function EChartBase({
  option,
  height = CHART_HEIGHT.STANDARD,
  className = '',
  onEvents,
  showToolbox = true,
  title,
}: EChartBaseProps) {
  const frame = useRef<HTMLElement>(null);
  const chart = useRef<ChartHandle | null>(null);
  const [mounted, setMounted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    setMounted(true);
    const onChange = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const cartesian = option.xAxis !== undefined || option.yAxis !== undefined;
  // An axis chart is at least the standard height so its labels have room; gauges and donuts keep their size.
  const base = typeof height === 'number' && cartesian && height > 160 ? Math.max(height, CHART_HEIGHT.STANDARD) : height;
  const shown = fullscreen && typeof window !== 'undefined' ? window.innerHeight - 120 : base;
  const name = title ?? (typeof (option.title as any)?.text === 'string' ? (option.title as any).text : 'Chart');

  // Ensure grid has containLabel: true if grid is specified without it, preventing axis cutoff
  const safeGrid = Array.isArray(option.grid)
    ? option.grid.map((g) => ({ containLabel: true, ...g }))
    : option.grid
    ? { containLabel: true, ...option.grid }
    : undefined;
  const xAxis = Array.isArray(option.xAxis) ? option.xAxis.map((a) => axisDefaults(a, 'x')) : axisDefaults(option.xAxis, 'x');
  const yAxis = Array.isArray(option.yAxis) ? option.yAxis.map((a) => axisDefaults(a, 'y')) : axisDefaults(option.yAxis, 'y');

  // Merge default enterprise styling
  const mergedOption: EChartsOption = {
    textStyle: {
      fontFamily: FINAI_THEME.fontFamily,
      color: FINAI_THEME.textMuted,
      fontSize: 12,
    },
    ...option,
    toolbox: undefined,
    tooltip: {
      confine: true,
      backgroundColor: CHART_TOKENS.surface,
      borderColor: FINAI_THEME.border,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: {
        color: FINAI_THEME.textDark,
        fontFamily: FINAI_THEME.fontFamily,
        fontSize: 12,
      },
      extraCssText: 'box-shadow: 0 4px 12px rgba(23, 43, 77, 0.10); border-radius: 8px;',
      ...((option.tooltip as any) || {}),
    },
    ...(option.legend && !Array.isArray(option.legend) ? { legend: { type: 'scroll', textStyle: { color: FINAI_THEME.textMuted, fontSize: 12 }, ...option.legend } as any } : {}),
    ...(option.xAxis !== undefined ? { xAxis: xAxis as any } : {}),
    ...(option.yAxis !== undefined ? { yAxis: yAxis as any } : {}),
    ...(safeGrid ? { grid: safeGrid } : {}),
  };

  if (!mounted) {
    return (
      <div
        style={{ height: base }}
        className={`w-full animate-pulse rounded-xl bg-slate-100 ${className}`}
      />
    );
  }
  if (!hasData(option)) return <div className={className}><ChartEmptyState height={typeof base === 'number' ? base : CHART_HEIGHT.STANDARD} /></div>;

  const toolbar = showToolbox && (typeof base !== 'number' || base >= 160);
  return (
    <figure ref={frame} className={`group/chart relative m-0 w-full ${fullscreen ? 'bg-surface p-6' : ''} ${className}`}>
      {fullscreen && <p className="mb-3 text-[15px] font-semibold text-ink">{name}</p>}
      {toolbar && <ChartToolbar chart={chart} frame={frame} title={name} rows={rowsOf(option) ? () => rowsOf(option)! : undefined} />}
      <div style={{ height: shown }}>
        <ReactEChartsCore
          option={mergedOption}
          style={{ height: '100%', width: '100%' }}
          onEvents={onEvents}
          onChartReady={(instance: any) => { chart.current = instance; }}
          notMerge={true}
          lazyUpdate={true}
        />
      </div>
    </figure>
  );
}
