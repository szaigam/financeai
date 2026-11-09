'use client';

import { useEffect, useRef, useState } from 'react';

/** Palette checked with the dataviz validator against the chart surface (categorical, light). */
// Series one is the palette's primary blue; navy is too close to it to tell two lines apart, so teal and purple stay.
export const SERIES_COLORS = ['#2563EB', '#0D9488', '#7C3AED', '#15803D', '#B45309'];
export const STATUS_COLORS = { positive: '#15803D', negative: '#B91C1C' };
const INK = '#64748B';
const GRID = '#EEF1F5';
// ECharts measures legend text itself, so it needs a real family name rather than 'inherit'.
const FONT = "'Inter Variable', system-ui, sans-serif";

export interface ChartSeries {
  name: string;
  values: (number | null)[];
  type: 'bar' | 'line';
  color?: string;
  area?: boolean;
  /** Colours each bar by sign, for measures where negative is meaningful. */
  polarity?: boolean;
  /** Line style, so series such as a plan or a forecast read apart from actuals without relying on colour. */
  dash?: 'dashed' | 'dotted';
}

interface Props {
  labels: string[];
  series: ChartSeries[];
  /** Plain-language summary for screen readers. */
  summary: string;
  format: (value: number) => string;
  /** Full value for the tooltip. */
  tooltipValue: (seriesIndex: number, dataIndex: number) => string;
  onSelect?: (dataIndex: number) => void;
  height?: number;
  /** Shades the categories from this index to the end, with a label, such as months that are forecast rather than actual. */
  shadeFrom?: { index: number; label: string };
}

export function Chart({ labels, series, summary, format, tooltipValue, onSelect, height = 240, shadeFrom }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    let disposed = false;
    let cleanup = () => {};

    // Tree-shaken and imported on demand so chart code never lands in the initial bundle.
    Promise.all([
      import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers'),
    ]).then(([core, charts, components, renderers]) => {
      if (disposed || !host.current) return;
      core.use([
        charts.BarChart, charts.LineChart, components.GridComponent, components.TooltipComponent,
        components.LegendComponent, components.AxisPointerComponent, components.MarkAreaComponent, renderers.SVGRenderer,
      ]);
      const chart = core.init(host.current, undefined, { renderer: 'svg' });
      chart.setOption({
        animation: false,
        textStyle: { fontFamily: FONT, color: INK, fontSize: 12 },
        grid: { left: 4, right: 8, top: series.length > 1 ? 30 : 10, bottom: 2, containLabel: true },
        legend: series.length > 1
          ? { top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 18, textStyle: { color: INK, fontFamily: FONT, fontSize: 12 } }
          : undefined,
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: series.some((s) => s.type === 'bar') ? 'shadow' : 'line' },
          borderColor: '#E2E8F0',
          textStyle: { color: '#172B4D', fontSize: 12 },
          formatter: (items: any[]) => {
            const rows = items.map((item) =>
              `<div style="display:flex;justify-content:space-between;gap:16px"><span>${item.marker}${item.seriesName}</span><b style="font-variant-numeric:tabular-nums">${tooltipValue(item.seriesIndex, item.dataIndex)}</b></div>`);
            return `<div style="font-weight:600;margin-bottom:4px">${items[0]?.axisValue ?? ''}</div>${rows.join('')}`;
          },
        },
        xAxis: {
          type: 'category', data: labels, axisTick: { show: false },
          axisLine: { lineStyle: { color: '#CBD5E1' } },
          axisLabel: { color: INK, hideOverlap: true, formatter: (v: string) => v.replace(/ \d{2}(\d{2})$/, " '$1") },
        },
        // Bars need a zero baseline; a truncated axis would exaggerate every movement.
        yAxis: {
          type: 'value', scale: false,
          splitLine: { lineStyle: { color: GRID } },
          axisLabel: { color: INK, formatter: format },
        },
        series: series.map((s, index) => ({
          name: s.name,
          type: s.type,
          data: s.polarity
            ? s.values.map((value) => ({
                value,
                itemStyle: {
                  color: (value ?? 0) < 0 ? STATUS_COLORS.negative : STATUS_COLORS.positive,
                  borderRadius: (value ?? 0) < 0 ? [0, 0, 4, 4] : [4, 4, 0, 0],
                },
              }))
            : s.values,
          color: s.color ?? SERIES_COLORS[index],
          barMaxWidth: 18,
          barGap: '12%',
          showSymbol: false,
          symbolSize: 8,
          connectNulls: false,
          lineStyle: { width: 2, type: s.dash ?? 'solid' },
          itemStyle: s.polarity ? undefined : { borderRadius: [4, 4, 0, 0] },
          areaStyle: s.area ? { opacity: 0.1 } : undefined,
          markArea: index === 0 && shadeFrom && shadeFrom.index < labels.length ? {
            silent: true, itemStyle: { color: 'rgba(147, 51, 234, 0.07)' },
            label: { show: true, position: 'insideTop', color: '#6b21a8', fontSize: 12, fontWeight: 600 },
            data: [[{ name: shadeFrom.label, xAxis: labels[shadeFrom.index] }, { xAxis: labels[labels.length - 1] }]],
          } : undefined,
        })),
      });
      if (onSelect) chart.on('click', (params) => onSelect(params.dataIndex));
      const observer = new ResizeObserver(() => chart.resize());
      observer.observe(host.current);
      cleanup = () => {
        observer.disconnect();
        chart.dispose();
      };
    }).catch(() => setFailed(true));

    return () => {
      disposed = true;
      cleanup();
    };
  }, [labels, series, format, tooltipValue, onSelect, shadeFrom]);

  if (failed) return <p className="p-4 text-[13px] text-negative">The chart could not be drawn.</p>;
  return (
    <figure className="m-0">
      <div ref={host} style={{ height }} role="img" aria-label={summary} />
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
