'use client';

import { useQuery } from '@tanstack/react-query';
import { BookOpen, Info } from 'lucide-react';
import { WaterfallChart } from '@/components/charts';
import { Panel } from '@/components/finance';
import { ErrorState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { useFinancialFormat } from '@/lib/financial-format';
import { DataSourceBadge, type SourceType } from './data-source-badge';
import { ReportControls } from './report-controls';

export type LedgerSectionKey = 'payables' | 'receivables' | 'inventory' | 'fixed_assets' | 'expenses' | 'tax' | 'cash';
interface Row { key: string; label: string; unit: string; current: string | null; comparative: string | null; change: string | null; formula: string; source: SourceType; note?: string | null }
interface Section { key: string; title: string; rows: Row[]; roll_forward: { title: string; rows: { label: string; amount: string | null; source: SourceType; note?: string | null; opening?: string | null; closing?: string | null }[] } | null; missing: string[] }

/** One request for every accounting page; the pages share it through the query cache. */
export function useLedgerSections() {
  const { entity, period, range, comparison } = useWorkspace();
  return useQuery<{ sections: Record<string, Section>; current_range: { from: string; to: string }; comparative_range: { from: string; to: string } }>({
    queryKey: ['ledger-sections', entity.id, period?.id, range, comparison],
    enabled: Boolean(period),
    queryFn: ({ signal }) => api(`/analysis/ledger-sections?entityId=${entity.id}&periodId=${period!.id}&view=${range}&compare=${comparison}`, { signal }),
  });
}

// Sections that carry a roll-forward when an opening balance exists.
const ROLLS = new Set<LedgerSectionKey>(['payables', 'receivables', 'inventory', 'fixed_assets']);

const span = (r: { from: string; to: string }) => (r.from.slice(0, 4) === r.to.slice(0, 4) && r.from.slice(5) === '01-01' && r.to.slice(5) === '12-31' ? r.to.slice(0, 4) : `${r.from} to ${r.to}`);

/**
 * What the general ledger says for one accounting area, the way the reference workbook lays it out: the key figures
 * against the comparative range, every metric with its formula and source, the roll-forward as a bridge, and what
 * needs transaction-level records. Shown on each accounting page, so a company with balances but no invoices, bills
 * or registers (uploaded statements) still sees a full analysis, and nothing is estimated in its place.
 */
export function LedgerAnalysis(props: { section: LedgerSectionKey; highlights: string[] }) {
  const { can } = useWorkspace();
  // The ledger analysis reads reports; without that permission the page shows its own records only.
  return can('reports.read') ? <LedgerAnalysisPanel {...props} /> : null;
}

function LedgerAnalysisPanel({ section, highlights }: { section: LedgerSectionKey; highlights: string[] }) {
  const query = useLedgerSections();
  const f = useFinancialFormat();
  if (query.isPending) return <Panel title="From the general ledger" icon={BookOpen}><Skeleton rows={6} /></Panel>;
  if (query.error) return <Panel title="From the general ledger" icon={BookOpen}><ErrorState error={query.error} onRetry={() => query.refetch()} /></Panel>;
  const s = query.data.sections[section];
  if (!s) return null;
  const now = span(query.data.current_range);
  const before = span(query.data.comparative_range);
  const show = (v: string | null, unit: string) => (unit === 'CURRENCY' ? f.amount(v) : f.unit(v, unit));
  // The engine works out each change (currency difference, percentage points, or difference in the row's unit).
  const change = (r: Row) => {
    if (r.change === null) return null;
    if (r.unit === 'CURRENCY') return f.amount(r.change, { signed: true });
    const sign = Number(r.change) > 0 ? '+' : '';
    return r.unit === 'PERCENT' ? `${sign}${r.change} pp` : `${sign}${f.unit(r.change, r.unit)}`;
  };
  const tiles = highlights.map((k) => s.rows.find((r) => r.key === k)).filter((r): r is Row => Boolean(r));
  const roll = s.roll_forward;
  const bridge = roll && roll.rows.length >= 3 && /^Opening/.test(roll.rows[0].label);

  return (
    <Panel
      title={s.title} icon={BookOpen}
      info="Calculated from posted balances only. Actual: a posted balance or total. Derived: worked out from posted figures by the formula shown. Nothing here is estimated; what needs transaction records is listed at the end."
      actions={<ReportControls />}
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((r) => (
            <div key={r.key} className="rounded-[10px] border border-line p-3" title={r.formula}>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[12px] text-ink-2">{r.label}</span>
                <DataSourceBadge type={r.source} title={r.formula} />
              </div>
              <div className="mt-1 text-[20px] font-semibold tabular">{show(r.current, r.unit)}</div>
              <div className="text-[12px] text-ink-2 tabular">
                {before}: {show(r.comparative, r.unit)}{change(r) ? ` · ${change(r)}` : ''}
              </div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
            <table className="fin-table">
              <caption className="sr-only">{s.title}, {now} against {before}</caption>
              <thead>
                <tr><th scope="col">Metric</th><th scope="col" className="num">{before}</th><th scope="col" className="num">{now}</th><th scope="col" className="num">Change</th></tr>
              </thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={r.key}>
                    <th scope="row" className="text-left font-normal">
                      <span className="flex flex-wrap items-center gap-1.5">{r.label} <DataSourceBadge type={r.source} title={r.formula} /></span>
                      <span className="block max-w-[40rem] text-[11px] text-ink-3">{r.formula}{r.note ? ` · ${r.note}` : ''}</span>
                    </th>
                    <td className="num tabular text-ink-2">{r.comparative === null ? '—' : show(r.comparative, r.unit)}</td>
                    <td className="num tabular font-medium">{r.current === null ? '—' : show(r.current, r.unit)}</td>
                    <td className="num tabular text-ink-2">{change(r) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-3">
            {roll ? (
              <>
                <h3 className="text-[13px] font-semibold">{roll.title} <span className="font-normal text-ink-2">({now})</span></h3>
                {bridge && (
                  <WaterfallChart height={220} data={roll.rows.map((r, i) => ({
                    // Short step names keep the axis readable; the table below gives the full wording.
                    step: i === 0 ? 'Opening' : i === roll.rows.length - 1 ? 'Closing' : (r.label.replace(/^(Add|Less): /, '').split(' ')[0].replace(/^./, (c) => c.toUpperCase())),
                    amount: r.amount ?? '0',
                    type: i === 0 ? 'total' : i === roll.rows.length - 1 ? 'final' : Number(r.amount) < 0 ? 'reduction' : 'addition',
                  }))} />
                )}
                <table className="fin-table">
                  <tbody>
                    {roll.rows.map((r) => (
                      <tr key={r.label}>
                        <th scope="row" className="text-left font-normal">
                          <span className="flex flex-wrap items-center gap-1.5">{r.label} <DataSourceBadge type={r.source} title={r.note ?? undefined} /></span>
                          {r.note && <span className="block text-[11px] text-ink-3">{r.note}</span>}
                          {r.opening !== null && r.opening !== undefined && <span className="block text-[11px] text-ink-3 tabular">Opening {f.amount(r.opening)}, closing {f.amount(r.closing ?? null)}</span>}
                        </th>
                        <td className="num tabular">{f.amount(r.amount, { signed: !bridge })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : ROLLS.has(section) && (
              <p className="text-[12px] text-ink-2">A roll-forward needs a balance before {query.data.current_range.from}; this range starts the company's records.</p>
            )}
          </div>
          <div>
            {s.missing.length > 0 && (
              <div role="note" className="flex gap-2 rounded-[10px] bg-canvas p-3 text-[12px] text-ink-2">
                <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
                <div>
                  <p className="font-medium text-ink">Needs transaction records</p>
                  {s.missing.map((m) => <p key={m}>{m}</p>)}
                </div>
              </div>
            )}
          </div>
        </div>

      </div>
    </Panel>
  );
}
