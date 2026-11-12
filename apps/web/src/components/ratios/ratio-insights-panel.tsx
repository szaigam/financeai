'use client';

import { AlertTriangle, CheckCircle2, Info, ListChecks } from 'lucide-react';
import { Panel } from '@/components/finance';

export interface RatioInsight {
  kind: 'REVIEW' | 'RATIO_CHANGE' | 'GROWTH' | 'NOT_AVAILABLE';
  severity: 'warning' | 'positive' | 'info';
  subject: string | null;
  label: string;
  text: string;
  formula: string | null;
  threshold?: string;
  period: string;
  comparative_period: string;
  source: string;
}

const TONE = {
  warning: { icon: AlertTriangle, className: 'text-amber-600', label: 'Needs attention' },
  positive: { icon: CheckCircle2, className: 'text-emerald-600', label: 'Favourable' },
  info: { icon: Info, className: 'text-slate-500', label: 'Not measured' },
} as const;

const ORDER = { warning: 0, positive: 1, info: 2 } as const;

/**
 * Findings worked out by the calculation engine from thresholds in the database. They are facts about the figures,
 * kept apart from the AI analyst, and each one names its figures, periods and formula.
 */
export function RatioInsightsPanel({ insights, onSelectRatio }: { insights: RatioInsight[] | undefined; onSelectRatio?: (key: string) => void }) {
  const items = [...(insights ?? [])].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return (
    <Panel
      title="Findings from the figures"
      icon={ListChecks}
      info="Calculated, not written by AI: a ratio outside its review limit, a ratio or measure that moved by more than its notable threshold, and anything that could not be measured. Thresholds are set per ratio and per measure."
    >
      {items.length === 0 ? (
        <p className="py-4 text-[13px] text-ink-2">Nothing crossed a review limit or moved by more than its notable threshold.</p>
      ) : (
        <ul className="divide-y divide-line/60">
          {items.map((x, i) => {
            const tone = TONE[x.severity];
            const clickable = x.subject && x.kind !== 'GROWTH' && onSelectRatio;
            return (
              <li key={`${x.kind}-${x.subject ?? i}`} className="flex gap-3 py-2.5">
                <tone.icon size={16} className={`mt-0.5 shrink-0 ${tone.className}`} aria-label={tone.label} />
                <div className="min-w-0 flex-1">
                  {clickable ? (
                    <button type="button" onClick={() => onSelectRatio!(x.subject!)} className="text-left text-[13px] text-slate-800 hover:text-indigo-700 hover:underline">
                      {x.text}
                    </button>
                  ) : (
                    <p className="text-[13px] text-slate-800">{x.text}</p>
                  )}
                  <p className="mt-0.5 text-[11px] text-ink-2">
                    {x.formula && <>Formula: {x.formula} · </>}
                    {x.threshold && x.kind !== 'NOT_AVAILABLE' && <>Threshold: {Number(x.threshold)}{x.kind === 'REVIEW' ? '' : '%'} · </>}
                    {x.source}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
