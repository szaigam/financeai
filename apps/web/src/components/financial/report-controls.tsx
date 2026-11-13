'use client';

import { type CalculationBasis, type Comparison, type ReportRange, useWorkspace } from '@/lib/context';

const RANGES: { value: ReportRange; label: string }[] = [
  { value: 'period', label: 'This period' }, { value: 'ytd', label: 'Year to date' }, { value: 'ltm', label: 'Last twelve months' },
];
const COMPARISONS: { value: Comparison; label: string }[] = [{ value: 'year', label: 'Prior year' }, { value: 'previous', label: 'Prior period' }];
const BASES: { value: CalculationBasis; label: string }[] = [
  { value: 'default', label: 'Company setting' }, { value: 'closing', label: 'Closing balances' }, { value: 'average', label: 'Average balances' },
];

/**
 * The range, comparison and (where ratios use balances) calculation basis, read from and written to the shared
 * workspace context, so every analysis screen shows the same choice and keeps it across pages.
 */
export function ReportControls({ showBasis = false, showRange = true, showComparison = true }: { showBasis?: boolean; showRange?: boolean; showComparison?: boolean }) {
  const { range, setRange, comparison, setComparison, basis, setBasis, entity } = useWorkspace();
  const companyBasis = entity.ratio_basis ? `${entity.ratio_basis} balances` : "each ratio's own";
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-[12px]">
      {showRange && (
        <label className="inline-flex items-center gap-1.5">
          <span className="text-ink-2">Range</span>
          <select className="field h-8" value={range} onChange={(e) => setRange(e.target.value as ReportRange)}>
            {RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </label>
      )}
      {showComparison && (
        <label className="inline-flex items-center gap-1.5">
          <span className="text-ink-2">Compared with</span>
          <select className="field h-8" value={comparison} onChange={(e) => setComparison(e.target.value as Comparison)}>
            {COMPARISONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      )}
      {showBasis && (
        <label className="inline-flex items-center gap-1.5" title="Which balances balance-based ratios (turnovers, returns, days) use. Flow ratios such as margins are not affected.">
          <span className="text-ink-2">Ratio basis</span>
          <select className="field h-8" value={basis} onChange={(e) => setBasis(e.target.value as CalculationBasis)}>
            {BASES.map((b) => <option key={b.value} value={b.value}>{b.value === 'default' ? `${b.label} (${companyBasis})` : b.label}</option>)}
          </select>
        </label>
      )}
    </span>
  );
}
