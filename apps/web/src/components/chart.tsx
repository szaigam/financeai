'use client';

import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { type ChartHandle, ChartEmptyState, ChartToolbar } from '@/components/charts/chart-toolbar';
import { change, type ChartUnit, describeChange, periodLabel } from '@/lib/chart-format';
import { CHART_HEIGHT, CHART_TOKENS, SERIES_PALETTE, STATUS_PALETTE } from '@/lib/chart-theme';
import { useOptionalWorkspace } from '@/lib/context';

/** The shared palette (lib/chart-theme.ts): the validated categorical colours, then the extras for many-series charts. */
export const SERIES_COLORS: readonly string[] = SERIES_PALETTE;
export const STATUS_COLORS = STATUS_PALETTE;
const INK = CHART_TOKENS.inkMuted;
const GRID = CHART_TOKENS.grid;
const FONT = CHART_TOKENS.font;
/** Beyond this many periods the chart opens on the latest ones and can be zoomed and panned. */
const ZOOM_AFTER = 24;
/** Month steps a monthly axis may label at: every month, two, a quarter, a half-year, a year. */
const MONTH_STEPS = [1, 2, 3, 6, 12];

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
  /** Stacks bars of the same group on each other (a monthly expense split by kind). */
  stack?: string;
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
  /**
   * What the figures measure, so the tooltip states the change from the previous period correctly: amounts change by an
   * amount and a percentage, percentages and ratios by points. Read from the axis format when not given.
   */
  unit?: ChartUnit;
  /** Names exported files and the full-screen view; the summary is used when left out. */
  title?: string;
  /** Leaves out the comparison with the previous period in the tooltip, for categories that are not periods (ageing buckets). */
  noPeriodCompare?: boolean;
  /** Bars running across, categories down the side: for ageing buckets and categories with long names. */
  horizontal?: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A label as a calendar month ({ year, month 0–11 }) when it names one: "Apr 2025", "Apr-2025", "Apr '25", "2025-04-30". */
function monthOf(label: string): { year: number; month: number } | null {
  const t = label.trim().toLowerCase();
  let m = t.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (m) return { year: Number(m[1]), month: Number(m[2]) - 1 };
  m = t.match(/^([a-z]{3})[a-z]*[\s'’\-/]*(\d{4}|\d{2})$/);
  if (m && MONTHS.includes(m[1])) return { year: m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]), month: MONTHS.indexOf(m[1]) };
  return null;
}

/** "FY2025-26" for a month, with the year starting in `startMonth` (1–12); a calendar year when it starts in January. */
function fyOf(year: number, month: number, startMonth: number) {
  const start = startMonth - 1;
  if (start === 0) return `FY${year}`;
  const first = month >= start ? year : year - 1;
  return `FY${first}-${String((first + 1) % 100).padStart(2, '0')}`;
}

/** A label split at the space nearest its middle, for two-line axis labels ("Over 90 days" → "Over 90", "days"). */
function twoLines(label: string): string[] {
  const spaces = [...label.matchAll(/ /g)].map((m) => m.index!);
  if (!spaces.length) return [label];
  const at = spaces.reduce((best, s) => (Math.abs(s - label.length / 2) < Math.abs(best - label.length / 2) ? s : best));
  return [label.slice(0, at), label.slice(at + 1)];
}

/** Whether a set of labels is a sequence of periods, so comparing each with the one before it means something. */
const looksLikePeriods = (labels: string[]) => labels.length > 1 && labels.every((l) => /\b(19|20)\d{2}\b|^(FY|Q[1-4]|H[12])|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(l.trim()));

// ECharts is loaded once for the whole page and shared by every chart.
let modules: Promise<any> | null = null;
function loadECharts() {
  modules ??= Promise.all([import('echarts/core'), import('echarts/charts'), import('echarts/components'), import('echarts/renderers')])
    .then(([core, charts, components, renderers]) => {
      core.use([
        charts.BarChart, charts.LineChart, components.GridComponent, components.TooltipComponent, components.LegendComponent,
        components.AxisPointerComponent, components.MarkAreaComponent, components.MarkLineComponent, components.DataZoomComponent, renderers.SVGRenderer,
      ]);
      return core;
    });
  return modules;
}

/**
 * The standard chart for every module: bars and lines over periods, on one design.
 *
 * Axis: monthly series show short months at a step chosen from the chart's width and the periods in view (every month,
 * two, a quarter, a half-year or a year), aligned to the company's financial year, with the financial year marked where
 * one starts; labels are thinned, never turned, and the step is worked out again on resize and zoom. Other periods
 * (years, quarters) are thinned the same way; only categories that are not periods turn when they would collide.
 *
 * Figures: a missing figure is a gap, never a zero; a series that crosses zero gets a visible zero line; the tooltip
 * gives each figure with the previous period and the change. Long series open on the latest periods with zoom.
 *
 * Performance: a chart is drawn only when it comes near the screen, and redrawn only when its figures change.
 */
export function Chart({ labels, series, summary, format, tooltipValue, onSelect, height = CHART_HEIGHT.STANDARD, shadeFrom, unit, title, noPeriodCompare, horizontal }: Props) {
  const workspace = useOptionalWorkspace();
  const fyStart = Number(workspace?.entity?.fiscal_year_start_month ?? 4) || 4;
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLElement>(null);
  const chartRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  // The caller's functions change on every render; the chart reads the latest through refs instead of redrawing.
  const live = useRef({ format, tooltipValue, onSelect });
  live.current = { format, tooltipValue, onSelect };

  // A chart taller than a sparkline is at least the standard height, so axes and legends have room.
  const drawn = height <= 160 ? height : Math.max(height, CHART_HEIGHT.STANDARD);
  const shown = fullscreen ? Math.max(drawn, typeof window === 'undefined' ? drawn : window.innerHeight - 120) : drawn;
  const empty = !labels.length || series.every((s) => s.values.every((v) => v === null || v === undefined));
  const resolvedUnit: ChartUnit = unit ?? (/%$/.test(format(12.5)) ? 'percent' : /x$/.test(format(1.5)) ? 'ratio' : 'money');
  const name = title ?? summary.replace(/\.$/, '');
  // What the chart draws, as one value: the chart is redrawn when this changes and at no other time.
  const content = useMemo(() => JSON.stringify({ labels, series, shadeFrom, noPeriodCompare, horizontal, unit: resolvedUnit, fyStart }), [labels, series, shadeFrom, noPeriodCompare, horizontal, resolvedUnit, fyStart]);

  const axis = useMemo(() => {
    const months = labels.map(monthOf);
    const monthly = labels.length > 1 && months.every(Boolean);
    const periods = !noPeriodCompare && (monthly || looksLikePeriods(labels));
    const full = labels.map((l, i) => {
      const m = months[i];
      return monthly && m ? `${MONTH_NAMES[m.month]} ${m.year} · ${fyOf(m.year, m.month, fyStart)}` : periodLabel(l);
    });
    return { months, monthly, periods, full, short: labels.map(periodLabel) };
  }, [labels, noPeriodCompare, fyStart]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Drawn only once it comes within a screen of view: a long analysis page does not build every chart up front.
  useEffect(() => {
    if (!host.current || visible) return;
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect(); } }, { rootMargin: '400px 0px' });
    io.observe(host.current);
    return () => io.disconnect();
  }, [visible, empty]);

  // The chart instance: created once, resized with its box, disposed with the component.
  useEffect(() => {
    if (!visible || empty || !host.current) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;
    loadECharts().then((core) => {
      if (disposed || !host.current) return;
      const chart = core.init(host.current, undefined, { renderer: 'svg' });
      chartRef.current = chart;
      chart.on('click', (p: any) => live.current.onSelect?.(p.dataIndex));
      observer = new ResizeObserver(() => { chart.resize(); chart.__relabel?.(); });
      observer.observe(host.current);
      setReady(true);
    }).catch(() => setFailed(true));
    return () => {
      disposed = true;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
      setReady(false);
    };
  }, [visible, empty]);

  // The figures: set when they change. Labels are chosen again whenever the width or the zoom changes.
  useEffect(() => {
    const chart = chartRef.current;
    if (!ready || !chart) return;
    const n = labels.length;
    const long = n > ZOOM_AFTER;
    const start = long ? Math.round((1 - ZOOM_AFTER / n) * 100) : 0;
    const window_ = { start, end: 100 };
    const negative = series.some((s) => s.values.some((v) => v !== null && v !== undefined && v < 0));

    // Which labels show: enough room for each, at a step that keeps months aligned to the financial year.
    const labelPlan = () => {
      // The plot is narrower than the chart by the value axis beside it (about 48px of labels).
      const width = Math.max(120, (host.current?.clientWidth ?? 600) - 48);
      const inView = Math.max(1, Math.round(((window_.end - window_.start) / 100) * n));
      // 12px Inter measures about 6.2px a character (measured: "31–60 days" is 61px), plus a gap between labels.
      const textWidth = (chars: number) => chars * 6.2 + 10;
      if (axis.monthly) {
        const room = Math.max(2, Math.floor(width / 52));
        const step = MONTH_STEPS.find((s) => Math.ceil(inView / s) <= room) ?? 12;
        return { rotate: 0, show: (i: number) => { const m = axis.months[i]!; return ((m.month - (fyStart - 1) + 12) % 12) % step === 0; } };
      }
      const widest = textWidth(Math.max(...axis.short.map((l) => l.length)));
      const room = Math.max(1, Math.floor(width / widest));
      if (axis.periods || inView <= room) {
        const step = Math.max(1, Math.ceil(inView / room));
        return { rotate: 0, show: (i: number) => (n - 1 - i) % step === 0 };
      }
      // Categories that are not periods (peer names, ageing buckets) keep every label: first on two lines where that
      // fits ("31–60 / days"), turned only when even that would collide.
      const wrapped = textWidth(Math.max(...axis.short.map((l) => Math.max(...twoLines(l).map((p) => p.length)))));
      if (wrapped * inView <= width) return { rotate: 0, wrap: true, show: () => true };
      return { rotate: 35, show: () => true };
    };
    let plan: { rotate: number; wrap?: boolean; show: (i: number) => boolean } = labelPlan();
    const label = (value: string, i: number) => {
      if (plan.wrap) return twoLines(value).join('\n');
      if (!axis.monthly) return value.replace(/ \d{2}(\d{2})$/, " '$1");
      const m = axis.months[i]!;
      const short = MONTHS[m.month][0].toUpperCase() + MONTHS[m.month].slice(1);
      // The first month of a financial year carries the year under it; so does the first label, so the axis is never yearless.
      return m.month === fyStart - 1 || i === 0 ? `${short}\n{fy|${fyOf(m.year, m.month, fyStart)}}` : short;
    };

    const tooltip = (items: any[]) => {
      const i = items[0]?.dataIndex ?? 0;
      const rows = items.map((item) => {
        const values = series[item.seriesIndex]?.values ?? [];
        const current = values[i];
        const previous = i > 0 ? values[i - 1] : null;
        const c = axis.periods && current !== null && current !== undefined ? change(current, previous ?? null, resolvedUnit) : null;
        const compare = c
          ? `<div style="display:flex;justify-content:space-between;gap:16px;color:${INK};font-size:11px;padding-left:14px"><span>vs ${axis.full[i - 1].split(' · ')[0]}: ${live.current.tooltipValue(item.seriesIndex, i - 1)}</span><span style="color:${c.diff > 0 ? CHART_TOKENS.positive : c.diff < 0 ? CHART_TOKENS.negative : INK};font-variant-numeric:tabular-nums">${describeChange(c, resolvedUnit)}</span></div>`
          : '';
        const value = current === null || current === undefined ? '<span style="color:#94A3B8">No figure</span>' : live.current.tooltipValue(item.seriesIndex, i);
        return `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:2px"><span>${item.marker}${item.seriesName}</span><b style="font-variant-numeric:tabular-nums">${value}</b></div>${compare}`;
      });
      return `<div style="font-weight:600;margin-bottom:4px">${axis.full[i] ?? ''}</div>${rows.join('')}`;
    };

    chart.setOption({
      animation: false,
      textStyle: { fontFamily: FONT, color: INK, fontSize: 12 },
      grid: { left: 4, right: 12, top: series.length > 1 ? 36 : 30, bottom: long ? 34 : 4, containLabel: true },
      legend: series.length > 1
        ? { type: 'scroll', top: 0, left: 0, right: 80, icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 18, textStyle: { color: INK, fontFamily: FONT, fontSize: 12 }, pageIconSize: 10 }
        : undefined,
      tooltip: {
        trigger: 'axis', confine: true,
        axisPointer: { type: series.some((s) => s.type === 'bar') ? 'shadow' : 'line', lineStyle: { color: CHART_TOKENS.axis } },
        backgroundColor: CHART_TOKENS.surface, borderColor: CHART_TOKENS.line, padding: [8, 12],
        textStyle: { color: CHART_TOKENS.ink, fontSize: 12, fontFamily: FONT },
        extraCssText: 'box-shadow:0 4px 12px rgba(23,43,77,0.10);border-radius:8px;min-width:200px;',
        formatter: tooltip,
      },
      dataZoom: long ? [
        { type: 'inside', start, end: 100, zoomOnMouseWheel: 'shift' },
        { type: 'slider', start, end: 100, height: 16, bottom: 4, borderColor: CHART_TOKENS.line, fillerColor: 'rgba(37,99,235,0.08)', handleSize: 14, showDetail: false, brushSelect: false },
      ] : undefined,
      xAxis: {
        type: 'category', data: axis.short, axisTick: { show: false },
        // Labels stay at the bottom even when figures go below zero; the zero line is drawn separately.
        axisLine: { onZero: false, lineStyle: { color: CHART_TOKENS.axis } },
        axisLabel: {
          color: INK, fontSize: 12, margin: 10, rotate: plan.rotate, hideOverlap: plan.rotate !== 0,
          interval: (i: number) => plan.show(i), formatter: label, lineHeight: 15,
          rich: { fy: { color: CHART_TOKENS.inkFaint, fontSize: 11, lineHeight: 15 } },
        },
      },
      // Bars need a zero baseline; a truncated axis would exaggerate every movement.
      yAxis: {
        type: 'value', scale: false, splitNumber: 4,
        splitLine: { lineStyle: { color: GRID } },
        axisLabel: { color: INK, fontSize: 12, formatter: (v: number) => live.current.format(v), hideOverlap: true },
      },
      series: series.map((s, index) => ({
        name: s.name,
        type: s.type,
        stack: s.stack,
        data: s.polarity
          ? s.values.map((value) => ({
              value,
              itemStyle: {
                color: (value ?? 0) < 0 ? STATUS_COLORS.negative : STATUS_COLORS.positive,
                borderRadius: (value ?? 0) < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0],
              },
            }))
          : s.values,
        color: s.color ?? SERIES_COLORS[index],
        barMaxWidth: n <= 6 ? 40 : 22,
        barGap: '18%',
        // Points show where there are few, so a single period or a gap still reads; the latest point always shows.
        showSymbol: n <= 12,
        symbolSize: 6,
        connectNulls: false,
        smooth: s.type === 'line' && n > 12 ? 0.25 : false,
        lineStyle: { width: 2.25, type: s.dash ?? 'solid' },
        itemStyle: s.polarity ? undefined : { borderRadius: s.stack ? 0 : (s.values.some((v) => (v ?? 0) < 0) ? 2 : [3, 3, 0, 0]) },
        areaStyle: s.area ? { opacity: 0.12, origin: 'start' } : undefined,
        emphasis: { focus: 'series' },
        markLine: index === 0 && negative ? {
          silent: true, symbol: 'none', label: { show: false },
          lineStyle: { color: CHART_TOKENS.inkFaint, width: 1, type: 'solid' }, data: [{ yAxis: 0 }],
        } : undefined,
        markArea: index === 0 && shadeFrom && shadeFrom.index < n ? {
          silent: true, itemStyle: { color: 'rgba(124, 58, 237, 0.06)' },
          label: { show: true, position: 'insideTop', color: SERIES_PALETTE[2], fontSize: 12, fontWeight: 600 },
          data: [[{ name: shadeFrom.label, xAxis: axis.short[shadeFrom.index] }, { xAxis: axis.short[n - 1] }]],
        } : undefined,
      })),
    }, { notMerge: true });
    // Horizontal bars (ageing buckets, expense categories): the categories down the side, first at the top, every label
    // shown on its own line so none can collide; amounts across, from zero.
    if (horizontal) {
      chart.setOption({
        grid: { left: 4, right: 16, top: series.length > 1 ? 36 : 8, bottom: 4, containLabel: true },
        xAxis: { type: 'value', scale: false, splitNumber: 3, splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: INK, fontSize: 12, formatter: (v: number) => live.current.format(v), hideOverlap: true } },
        yAxis: { type: 'category', data: axis.short, inverse: true, axisTick: { show: false }, axisLine: { lineStyle: { color: CHART_TOKENS.axis } }, axisLabel: { color: INK, fontSize: 12, interval: 0 } },
        series: series.map(() => ({ itemStyle: { borderRadius: [0, 3, 3, 0] }, barMaxWidth: 16 })),
      }, { replaceMerge: ['xAxis', 'yAxis'] });
    }

    // On resize or zoom, the labels are chosen again for the new room.
    const relabel = () => {
      if (horizontal) return;
      const next = labelPlan();
      plan = next;
      chart.setOption({ xAxis: { axisLabel: { rotate: next.rotate, hideOverlap: next.rotate !== 0, interval: (i: number) => plan.show(i) } } });
    };
    chart.__relabel = relabel;
    chart.off('datazoom');
    chart.on('datazoom', () => {
      const z = chart.getOption().dataZoom?.[0];
      if (z) { window_.start = z.start; window_.end = z.end; }
      setZoomed(Boolean(z && (Math.round(z.start) !== start || Math.round(z.end) !== 100)));
      relabel();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, content]);

  if (failed) return <p className="p-4 text-[13px] text-negative">The chart could not be drawn.</p>;
  if (empty) return <ChartEmptyState height={drawn} />;
  return (
    <figure ref={frame} className={`group/chart relative m-0 ${fullscreen ? 'bg-surface p-6' : ''}`}>
      {fullscreen && <p className="mb-3 text-[15px] font-semibold text-ink">{name}</p>}
      <ChartToolbar chart={chartRef as RefObject<ChartHandle | null>} frame={frame} title={name} zoomed={zoomed}
        onResetZoom={() => { chartRef.current?.dispatchAction({ type: 'dataZoom', start: labels.length > ZOOM_AFTER ? Math.round((1 - ZOOM_AFTER / labels.length) * 100) : 0, end: 100 }); setZoomed(false); }}
        rows={() => [['Period', ...series.map((s) => s.name)], ...labels.map((l, i) => [axis.full[i] ?? l, ...series.map((s) => s.values[i] ?? null)])]} />
      <div ref={host} style={{ height: shown }} role="img" aria-label={summary} className={onSelect ? 'cursor-pointer' : undefined} />
      <figcaption className="sr-only">{summary}{onSelect ? ' Select a period to see its detail.' : ''}</figcaption>
    </figure>
  );
}
