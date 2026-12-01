/**
 * The one colour and type source for charts. Canvas charts (ECharts) cannot use Tailwind classes, so these mirror the
 * design tokens in app/globals.css (@theme); change a colour there and here together. Both chart wrappers
 * (components/chart.tsx and components/charts/echart-base.tsx) read from this file, so a series keeps its colour on
 * every page.
 */
export const CHART_TOKENS = {
  ink: '#172B4D', // --color-ink
  inkMuted: '#64748B', // --color-ink-2
  line: '#E2E8F0', // --color-line
  grid: '#E8EDF5', // --color-grid
  surface: '#FFFFFF', // --color-surface
  canvas: '#F7F9FC', // --color-canvas
  navy: '#163A5F', // --color-navy
  navyDark: '#0F2744', // --color-navy-dark
  accent: '#2563EB', // --color-accent
  teal: '#0D9488', // --color-teal
  positive: '#15803D', // --color-positive (text: passes contrast on white)
  negative: '#B91C1C', // --color-negative
  warning: '#B45309', // --color-warning
  // Marks (bars, dots, sparklines, status fills): brighter, read by area rather than as small text.
  positiveFill: '#16A34A', // --color-positive-fill
  negativeFill: '#DC2626', // --color-negative-fill
  warningFill: '#F59E0B', // --color-warning-fill
  negativeDeep: '#7F1D1D', // the oldest ageing bucket, darker than negative
  inkFaint: '#94A3B8', // --color-ink-3
  axis: '#CBD5E1', // axis lines and 'other' slices
  accentSoft: '#EFF6FF', // --color-accent-soft
  // ECharts measures legend text itself, so it needs a real family name rather than 'inherit'.
  font: "'Inter Variable', system-ui, sans-serif",
} as const;

/**
 * Categorical series, in order. The first five were checked with the dataviz validator against the chart surface
 * (light). Navy is too close to the primary blue to tell two lines apart, so teal and purple follow it. The last three
 * are only for charts with more than five categories (treemaps, sunbursts).
 */
export const SERIES_PALETTE = ['#2563EB', '#0D9488', '#7C3AED', '#15803D', '#B45309', '#06B6D4', '#EC4899', '#6366F1'] as const;

export const STATUS_PALETTE = { positive: CHART_TOKENS.positiveFill, negative: CHART_TOKENS.negativeFill } as const;

/** Chart heights in pixels, by kind (Phase 4 of the design standard). A chart taller than a sparkline is never shorter than STANDARD. */
export const CHART_HEIGHT = { SPARKLINE: 56, STANDARD: 300, ADVANCED: 380, FULL_WIDTH: 420 } as const;

/** One hue from light to dark, for heatmaps and for series that are steps of one measure (margins). */
export const SEQUENTIAL_BLUE = ['#EFF6FF', '#BFDBFE', '#93C5FD', '#60A5FA', '#3B82F6', '#1E40AF', '#172554'] as const;
