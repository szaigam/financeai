'use client';

import { SERIES_COLORS } from '@/components/chart';
import { CHART_TOKENS } from '@/lib/chart-theme';

/** Neutral for the folded "Other" slice; categorical hues come only from the validated palette. */
const OTHER = CHART_TOKENS.axis;

export interface Slice { label: string; value: number; display: string }

/**
 * A donut with a legend. The palette has three validated hues, so beyond three slices the smallest fold into "Other"
 * rather than inventing colours. Values only size the arcs; every figure shown is the caller's own text.
 */
export function Donut({ slices, centre, caption, otherLabel = 'Other' }: { slices: Slice[]; centre: React.ReactNode; caption: string; otherLabel?: string }) {
  const sorted = [...slices].sort((a, b) => b.value - a.value);
  const shown = sorted.length > SERIES_COLORS.length ? sorted.slice(0, SERIES_COLORS.length - 1) : sorted;
  const rest = sorted.slice(shown.length);
  const parts = [
    ...shown.map((s, i) => ({ ...s, color: SERIES_COLORS[i] })),
    ...(rest.length ? [{ label: `${otherLabel} (${rest.length})`, value: rest.reduce((n, s) => n + s.value, 0), display: rest.map((s) => `${s.label}: ${s.display}`).join(', '), color: OTHER }] : []),
  ];
  const total = parts.reduce((n, p) => n + p.value, 0) || 1;
  const r = 44;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative size-[132px] shrink-0">
        <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={caption}>
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-subtle)" strokeWidth="14" />
          {parts.map((p) => {
            const length = (p.value / total) * c;
            // A 2-unit gap of surface between slices keeps neighbours apart without relying on colour.
            const dash = <circle key={p.label} cx="60" cy="60" r={r} fill="none" stroke={p.color} strokeWidth="14" strokeDasharray={`${Math.max(0, length - 2)} ${c}`} strokeDashoffset={-offset} />;
            offset += length;
            return dash;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{centre}</div>
      </div>
      <ul className="min-w-40 flex-1 space-y-1.5 text-[13px]">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center justify-between gap-3" title={p.display}>
            <span className="flex items-center gap-2"><span className="size-2.5 shrink-0 rounded-sm" style={{ background: p.color }} aria-hidden />{p.label}</span>
            <span className="tabular text-ink-2">{p.display}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
