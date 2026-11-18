'use client';

import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { notFound, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, use, useState } from 'react';
import { Segmented } from '@/components/finance';
import { Card, EmptyState, ErrorState, FinancialContext, Money, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { type Comparison, type ReportRange, useWorkspace } from '@/lib/context';
import { ReportControls } from '@/components/financial/report-controls';
import { FinancialRatiosDashboard } from '@/components/ratios/financial-ratios-dashboard';
import { WorkingCapitalDashboard } from '@/components/working-capital/working-capital-dashboard';
import { FinanceOverview, RANGES, type Range, summaryCsv, useFinanceOverview } from './finance-overview';
import { Scores } from './scores';

const TABS: [string, string][] = [
  ['overview', 'Overview'], ['statements', 'Statement analysis'], ['ratios', 'Ratios'], ['working-capital', 'Working capital'], ['scores', 'Scores'],
];

function useReport(path: string, view: string, compare: string) {
  const { entity, period } = useWorkspace();
  return useQuery<any>({
    queryKey: ['analysis', path, entity.id, period?.id, view, compare], enabled: Boolean(period),
    queryFn: ({ signal }) => api(`/analysis/${path}?entityId=${entity.id}&periodId=${period!.id}&view=${view}&compare=${compare}`, { signal }),
  });
}

function Load({ query, children }: { query: any; children: (data: any) => React.ReactNode }) {
  const { period } = useWorkspace();
  if (!period) return <Card><EmptyState title="Choose a period" /></Card>;
  if (query.error) return <Card><ErrorState error={query.error} onRetry={() => query.refetch()} /></Card>;
  if (!query.data) return <Card><Skeleton rows={8} /></Card>;
  return <>{children(query.data)}</>;
}

/**
 * Statement analysis as the engine returns it: each line with current and comparative figures, the change, the change %
 * and its common-size share. A mode only chooses which of those columns a reader needs:
 * horizontal (change between periods), common-size (share of revenue or total assets), movement (lines ranked by the size
 * of the engine's change), or all of them. Nothing is worked out here; a figure the engine leaves out shows as a dash.
 */
type Mode = 'all' | 'horizontal' | 'common-size' | 'movement';
const MODES: Record<Mode, { title: string; description: string }> = {
  all: { title: 'Financial Analysis', description: 'Every line of the income statement and balance sheet against the comparative period, with change and common size.' },
  horizontal: { title: 'Horizontal Analysis', description: 'Each line against the comparative period: the change and the change %. No percentage is given from a zero base or across a change of sign.' },
  'common-size': { title: 'Vertical & Common-size Analysis', description: 'Each income statement line as a share of revenue, and each balance sheet line as a share of total assets.' },
  movement: { title: 'Movement & Variance', description: 'The lines that moved most between the two periods, ranked by the size of the change.' },
};

function StatementTable({ title, rows, mode }: { title: string; rows: any[]; mode: Mode }) {
  const pct = (v: string | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);
  const show = { change: mode !== 'common-size', common: mode !== 'horizontal' };
  const line = (r: any, key: string, strong: boolean) => (
    <tr key={key} className={strong ? 'font-medium' : ''}>
      <td className={strong ? '' : 'ps-6'}>{r.label ?? r.name}</td><td className="num"><Money value={r.current} /></td>
      {mode !== 'common-size' && <td className="num"><Money value={r.comparative} /></td>}
      {show.change && <><td className="num"><Money value={r.change} /></td><td className="num">{pct(r.change_pct)}</td></>}
      {show.common && <td className="num">{pct(r.common_size)}</td>}
    </tr>
  );
  return (
    <Card title={title} className="mb-4">
      <div className="overflow-auto">
        <table className="fin-table">
          <thead><tr><th>Line</th><th className="num">Current</th>{mode !== 'common-size' && <th className="num">Comparative</th>}
            {show.change && <><th className="num">Change</th><th className="num">Change %</th></>}{show.common && <th className="num">Common size</th>}</tr></thead>
          <tbody>{rows.map((r, i) => <Fragment key={i}>{line(r, 'head', true)}{r.lines?.map((l: any, j: number) => line(l, `l${j}`, false))}</Fragment>)}</tbody>
        </table>
      </div>
    </Card>
  );
}

/** Lines ranked by the size of the engine's change; a line without a change figure is left out, not treated as zero. */
function Movements({ income, balance }: { income: any[]; balance: any[] }) {
  const lines = [...income.map((r) => ['Income statement', r] as const), ...balance.map((r) => ['Balance sheet', r] as const)]
    .flatMap(([statement, r]) => (r.lines ?? []).map((l: any) => ({ statement, section: r.label, ...l })))
    .filter((l) => l.change !== null && l.change !== undefined && l.change !== '0.0000');
  const size = (v: string) => v.replace('-', '');
  // Compared as decimal strings by length then text, so the ranking needs no arithmetic and keeps every digit.
  const byMagnitude = (a: string, b: string) => {
    const [ai, af = ''] = size(a).split('.'); const [bi, bf = ''] = size(b).split('.');
    return bi.length - ai.length || bi.localeCompare(ai) || bf.localeCompare(af);
  };
  const ranked = [...lines].sort((a, b) => byMagnitude(a.change, b.change)).slice(0, 40);
  if (!ranked.length) return <Card><EmptyState title="No movements">Neither statement changed between the two periods, or there is no comparative period with figures.</EmptyState></Card>;
  return (
    <Card title="Largest movements between the periods" className="mb-4">
      <div className="overflow-auto">
        <table className="fin-table">
          <thead><tr><th>Line</th><th>Statement</th><th className="num">Current</th><th className="num">Comparative</th><th className="num">Change</th><th className="num">Change %</th></tr></thead>
          <tbody>{ranked.map((l, i) => (
            <tr key={i}><td>{l.name}<span className="block text-[11px] text-ink-3">{l.section}</span></td><td className="text-[12px] text-ink-2">{l.statement}</td>
              <td className="num"><Money value={l.current} /></td><td className="num"><Money value={l.comparative} /></td><td className="num"><Money value={l.change} /></td>
              <td className="num">{l.change_pct === null || l.change_pct === undefined ? '—' : `${l.change_pct}%`}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </Card>
  );
}

function Statements({ view, compare, mode }: { view: string; compare: string; mode: Mode }) {
  const query = useReport('statements', view, compare);
  return (
    <Load query={query}>{(d) => (mode === 'movement'
      ? <Movements income={d.income} balance={d.balance} />
      : <>
        <StatementTable mode={mode} title={mode === 'horizontal' ? 'Income statement' : 'Income statement. Common size against revenue.'} rows={d.income} />
        <StatementTable mode={mode} title={mode === 'horizontal' ? 'Balance sheet' : 'Balance sheet. Common size against total assets.'} rows={d.balance} />
      </>)}</Load>
  );
}

function OverviewExport({ range }: { range: Range }) {
  const { entity } = useWorkspace();
  const query = useFinanceOverview(range);
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button className="btn" aria-expanded={open} disabled={!query.data} onClick={() => setOpen((v) => !v)}><Download size={15} aria-hidden /> Export</button>
      {open && query.data && (
        <div className="absolute end-0 z-20 mt-1 w-56 rounded-[10px] border border-line bg-surface p-1 text-[13px] shadow-lg">
          <button className="block w-full rounded-[8px] px-3 py-2 text-start hover:bg-subtle" onClick={() => { downloadCsv(`finance-overview-${entity.name}-${query.data.current.label}.csv`, summaryCsv(query.data)); setOpen(false); }}>Statement summary (CSV)</button>
          <button className="block w-full rounded-[8px] px-3 py-2 text-start hover:bg-subtle" onClick={() => { setOpen(false); window.print(); }}>Print or save as PDF</button>
        </div>
      )}
    </div>
  );
}

export default function AnalysisPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = use(params);
  return <Suspense><Analysis view={view} /></Suspense>;
}

function Analysis({ view }: { view: string }) {
  const search = useSearchParams();
  const requested = search.get('mode') as Mode | null;
  const mode: Mode = requested && requested in MODES ? requested : 'all';
  const category = search.get('category');
  // Range and comparison are the workspace's, shared by every analysis screen and kept across pages.
  const { range: basis, setRange: setBasis, comparison: compare, setComparison: setCompare } = useWorkspace();
  const [range, setRange] = useState<Range>('YTD');
  const tab = TABS.find(([key]) => key === view);
  if (!tab) notFound();
  return (
    <>
      <PageHeader
        title={
          view === 'overview'
            ? 'Finance Overview'
            : view === 'ratios'
            ? 'Financial Ratios & Intelligence'
            : view === 'working-capital'
            ? 'Working Capital & Treasury Intelligence'
            : view === 'statements'
            ? MODES[mode].title
            : tab[1]
        }
        description={
          view === 'overview'
            ? 'Your organisation’s financial performance, position and cash flow, from posted journals.'
            : view === 'ratios'
            ? 'Enterprise financial ratio analysis, liquidity, solvency, profitability, efficiency, and DuPont decomposition.'
            : view === 'working-capital'
            ? 'Working capital optimization, cash conversion cycle, receivables, inventory, payables, and subledger reconciliation.'
            : view === 'scores'
            ? 'Published distress, strength, manipulation and earnings-quality models, applied to the posted ledger.'
            : view === 'statements'
            ? MODES[mode].description
            : undefined
        }
        actions={view === 'scores' || view === 'ratios' || view === 'working-capital' ? undefined : view === 'overview' ? (
          <>
            <OverviewExport range={range} />
            <Segmented label="Period comparison" value={range} onChange={setRange} options={RANGES} />
          </>
        ) : (
          <>
            <ReportControls />
          </>
        )}
      />
      <FinancialContext />
      {view === 'overview' && <FinanceOverview range={range} onRangeChange={setRange} />}
      {view === 'statements' && <Statements view={basis} compare={compare} mode={mode} />}
      {view === 'ratios' && (
        <FinancialRatiosDashboard
          initialCategory={category}
          view={basis}
          compare={compare}
          onBasisChange={(v) => setBasis(v as ReportRange)}
          onCompareChange={(v) => setCompare(v as Comparison)}
        />
      )}
      {view === 'working-capital' && (
        <WorkingCapitalDashboard
          view={basis}
          compare={compare}
          onBasisChange={(v) => setBasis(v as ReportRange)}
          onCompareChange={(v) => setCompare(v as Comparison)}
        />
      )}
      {view === 'scores' && <Scores />}
    </>
  );
}
