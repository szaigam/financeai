'use client';

import { AlertTriangle, CheckCircle2, CircleDashed, Download, HelpCircle, Search, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Metric } from '@/components/finance';
import { Card, EmptyState, Money, ToolbarSelect } from '@/components/ui';
import { downloadCsv } from '@/lib/csv';

/** One check, as the API returns it for every data-quality page (expected, actual, difference, status, source, why, what to do). */
export interface QualityResult {
  area: string; label: string; status: 'PASS' | 'FAIL' | 'REVIEW' | 'NOT_CONFIGURED' | 'NO_DATA';
  expected: string | null; actual: string | null; difference: string | null;
  source: string; explanation: string; action: string; link: string | null;
}

const STATUS: Record<QualityResult['status'], { label: string; tone: string; icon: typeof CheckCircle2 }> = {
  FAIL: { label: 'Fails', tone: 'bg-negative-soft text-negative', icon: XCircle },
  REVIEW: { label: 'Review', tone: 'bg-warning-soft text-warning', icon: AlertTriangle },
  NOT_CONFIGURED: { label: 'Not set up', tone: 'bg-subtle text-ink-2', icon: HelpCircle },
  NO_DATA: { label: 'No data', tone: 'bg-subtle text-ink-2', icon: CircleDashed },
  PASS: { label: 'Passes', tone: 'bg-positive-soft text-positive', icon: CheckCircle2 },
};
const ORDER = ['FAIL', 'REVIEW', 'NOT_CONFIGURED', 'NO_DATA', 'PASS'] as const;

/** A figure is money unless it is a count (whole number without decimals, as the API sends counts). */
const Figure = ({ value }: { value: string | null }) => (value === null ? <span className="text-ink-3">—</span> : /^-?\d+$/.test(value) ? <>{value}</> : <Money value={value} />);

/** KPIs, filters, the results table with sorting by severity, and CSV export, for any list of data-quality results. */
export function QualityResults({ results, exportName }: { results: QualityResult[]; exportName: string }) {
  const [status, setStatus] = useState('ALL');
  const [area, setArea] = useState('ALL');
  const [q, setQ] = useState('');
  const areas = useMemo(() => [...new Set(results.map((r) => r.area))], [results]);
  const count = (s: QualityResult['status']) => results.filter((r) => r.status === s).length;
  const shown = results
    .filter((r) => (status === 'ALL' || r.status === status) && (area === 'ALL' || r.area === area) && (!q || `${r.label} ${r.explanation}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  const exportCsv = () => downloadCsv(exportName, [
    ['Area', 'Check', 'Status', 'Expected', 'Actual', 'Difference', 'Source', 'Explanation', 'Recommended action'],
    ...shown.map((r) => [r.area, r.label, STATUS[r.status].label, r.expected, r.actual, r.difference, r.source, r.explanation, r.action]),
  ]);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Failing" icon={XCircle} tint="bg-negative-soft text-negative" value={String(count('FAIL'))} sub="Records disagree" />
        <Metric label="To review" icon={AlertTriangle} tint="bg-warning-soft text-warning" value={String(count('REVIEW'))} sub="A person should look" />
        <Metric label="Could not run" icon={HelpCircle} tint="bg-subtle text-ink-2" value={String(count('NOT_CONFIGURED') + count('NO_DATA'))} sub="Not set up, or no data" />
        <Metric label="Passing" icon={CheckCircle2} tint="bg-positive-soft text-positive" value={String(count('PASS'))} sub={`of ${results.length} checks`} />
      </div>
      <Card
        title={`Checks (${shown.length})`}
        actions={<button className="btn" disabled={!shown.length} onClick={exportCsv}><Download size={15} aria-hidden /> Export</button>}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <label className="relative">
            <Search size={14} className="absolute start-2.5 top-2.5 text-ink-3" aria-hidden />
            <input aria-label="Search checks" className="field w-64 ps-8" placeholder="Search checks" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <ToolbarSelect label="Status" value={status} onChange={setStatus}>
            <option value="ALL">All</option>
            {ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
          </ToolbarSelect>
          <ToolbarSelect label="Area" value={area} onChange={setArea}>
            <option value="ALL">All</option>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </ToolbarSelect>
        </div>
        {!shown.length ? <EmptyState title="No check matches">Change the search or filters.</EmptyState> : (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Check</th><th>Status</th><th className="num">Expected</th><th className="num">Actual</th><th className="num">Difference</th><th>Explanation and action</th></tr></thead>
              <tbody>
                {shown.map((r, i) => {
                  const s = STATUS[r.status];
                  return (
                    <tr key={`${r.area}-${r.label}-${i}`}>
                      <td className="min-w-56">
                        <span className="block text-[11px] font-semibold uppercase tracking-wide text-ink-3">{r.area}</span>
                        {r.link ? <Link href={r.link} className="font-medium text-accent hover:underline">{r.label}</Link> : <span className="font-medium">{r.label}</span>}
                        <span className="block text-[11px] text-ink-3">{r.source}</span>
                      </td>
                      <td><span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold ${s.tone}`}><s.icon size={12} aria-hidden />{s.label}</span></td>
                      <td className="num"><Figure value={r.expected} /></td>
                      <td className="num"><Figure value={r.actual} /></td>
                      <td className={`num ${r.difference && Number(r.difference) !== 0 ? 'text-negative font-semibold' : ''}`}><Figure value={r.difference} /></td>
                      <td className="min-w-80 text-[13px]">{r.explanation}{r.action !== 'None.' && <span className="mt-0.5 block font-medium text-ink">{r.action}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
