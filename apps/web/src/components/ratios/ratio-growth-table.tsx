'use client';

import { TrendingUp } from 'lucide-react';
import { Change, Panel } from '@/components/finance';
import { Money } from '@/components/ui';

interface GrowthRow { current: string | null; comparative: string | null; change: string | null; change_pct: string | null }
interface MeasureLabel { measure_key: string; label: string; in_growth: number | boolean }

/**
 * Year-on-year change of every measure the analysis_measures table marks for growth, from the same ledger figures as
 * the ratios. A change in percent is shown only where the earlier figure is positive; otherwise only the amount moves.
 * Whether a rise is good depends on the measure, so the chip stays neutral rather than guessing.
 */
export function RatioGrowthTable({ growth, labels, unavailable, currentLabel, previousLabel }: {
  growth: Record<string, GrowthRow> | undefined;
  labels: MeasureLabel[];
  unavailable?: Record<string, string>;
  currentLabel: string;
  previousLabel: string;
}) {
  const rows = labels.filter((m) => Number(m.in_growth) && growth?.[m.measure_key]);
  return (
    <Panel
      title="Growth, year on year"
      icon={TrendingUp}
      info="Each measure for the current range against the comparative range, from posted journals. The percentage is left out where the earlier figure is zero or negative, because a percentage of it would mislead."
    >
      {rows.length === 0 ? (
        <p className="py-4 text-[13px] text-ink-2">No measures to compare for these ranges.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <caption className="sr-only">Year-on-year growth of each measure</caption>
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-ink-2">
                <th scope="col" className="py-2 pr-3 font-semibold">Measure</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold">{currentLabel}</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold">{previousLabel}</th>
                <th scope="col" className="py-2 px-3 text-right font-semibold">Change</th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">Change %</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const g = growth![m.measure_key];
                const reason = unavailable?.[m.measure_key];
                return (
                  <tr key={m.measure_key} className="border-b border-line/60 last:border-0">
                    <th scope="row" className="py-2 pr-3 text-left font-medium text-slate-800">{m.label}</th>
                    {reason ? (
                      <td colSpan={4} className="py-2 pl-3 text-right text-[12px] text-ink-2">{reason}</td>
                    ) : (
                      <>
                        <td className="py-2 px-3 text-right"><Money value={g.current} /></td>
                        <td className="py-2 px-3 text-right"><Money value={g.comparative} /></td>
                        <td className="py-2 px-3 text-right"><Money value={g.change} signed /></td>
                        <td className="py-2 pl-3 text-right">
                          {g.change_pct === null
                            ? <span className="text-[12px] text-ink-2" title="The earlier figure is zero or negative">n/a</span>
                            : <Change pct={g.change_pct} label="" goodWhenUp={null} />}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
