'use client';

import { AlertCircle, BookCheck, Calculator, CircleDashed, FlaskConical, Info, TrendingUp, type LucideIcon } from 'lucide-react';

/**
 * Where a figure comes from, in words and an icon (never colour alone). One vocabulary for every screen:
 * - ACTUAL: from posted journals;
 * - DERIVED: calculated from actuals by the engine;
 * - ASSUMED: rests on a value the company entered as an assumption;
 * - FORECAST and ESTIMATED: projected, not recorded;
 * - MISSING: an input is absent;
 * - NOT_AVAILABLE: cannot be calculated, with its reason.
 */
export type SourceType = 'ACTUAL' | 'DERIVED' | 'ASSUMED' | 'FORECAST' | 'ESTIMATED' | 'MISSING' | 'NOT_AVAILABLE';

const KINDS: Record<SourceType, { label: string; icon: LucideIcon; tone: string; meaning: string }> = {
  ACTUAL: { label: 'Actual', icon: BookCheck, tone: 'bg-positive-soft text-positive', meaning: 'From posted journals.' },
  DERIVED: { label: 'Derived', icon: Calculator, tone: 'bg-accent-soft text-accent', meaning: 'Calculated by the engine from actual figures.' },
  ASSUMED: { label: 'Assumed', icon: FlaskConical, tone: 'bg-warning-soft text-warning', meaning: 'Rests on an assumption entered for the company, not a recorded figure.' },
  FORECAST: { label: 'Forecast', icon: TrendingUp, tone: 'bg-info-soft text-info', meaning: 'Projected for a future period.' },
  ESTIMATED: { label: 'Estimated', icon: Info, tone: 'bg-info-soft text-info', meaning: 'An estimate, not a recorded figure.' },
  MISSING: { label: 'Missing input', icon: CircleDashed, tone: 'bg-subtle text-ink-2', meaning: 'An input this figure needs is not recorded.' },
  NOT_AVAILABLE: { label: 'Not available', icon: AlertCircle, tone: 'bg-subtle text-ink-2', meaning: 'Cannot be calculated from what is recorded.' },
};

export function DataSourceBadge({ type, title }: { type: SourceType; title?: string }) {
  const k = KINDS[type];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${k.tone}`} title={title ?? k.meaning}>
      <k.icon size={11} aria-hidden />
      {k.label}
    </span>
  );
}

/**
 * The source of a ratio row from the ratio report, decided from what the engine says about it: not available with
 * its reason, assumed when any input rests on an assumption, otherwise derived from actuals.
 */
export function ratioSource(row: { status?: string; value?: unknown; source_basis?: string | null }): SourceType {
  if (row.status === 'NOT_AVAILABLE' || row.value === null || row.value === undefined) return 'NOT_AVAILABLE';
  if (row.source_basis && /ASSUMED/.test(row.source_basis)) return 'ASSUMED';
  // Purchases taken as cost of sales when inventory movement is unknown: an approximation, said so.
  if (row.source_basis && /FALLBACK/.test(row.source_basis)) return 'ESTIMATED';
  return 'DERIVED';
}
