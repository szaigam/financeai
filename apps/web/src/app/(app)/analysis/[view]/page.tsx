'use client';

import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Fragment, use, useState } from 'react';
import { Segmented } from '@/components/finance';
import { Card, CheckBadge, EmptyState, ErrorState, FinancialContext, Money, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { canonical } from '@/lib/routes';
import { useWorkspace } from '@/lib/context';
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

const shown = (value: string | null, suffix: string, reason?: string | null) => (value === null ? <span title={reason ?? undefined}>Not available</span> : `${value}${suffix}`);

function RatioTable({ rows, categories }: { rows: any[]; categories?: any[] }) {
  const groups = categories?.length ? categories.map((c) => ({ ...c, rows: rows.filter((r) => r.category_code === c.code) })).filter((g) => g.rows.length) : [{ code: 'ALL', label: '', rows }];
  return (
    <div className="overflow-auto">
      <table className="fin-table">
        <thead><tr><th>Ratio</th><th className="num">Current</th><th className="num">Comparative</th><th className="num">Change</th><th>Formula</th></tr></thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.code}>
              {g.label && <tr><td colSpan={5} className="bg-subtle font-medium">{g.label}</td></tr>}
              {g.rows.map((r: any) => (
                <tr key={r.ratio_key}>
                  <td>{r.label}{r.review && <span className="ms-2 rounded bg-warning-soft px-1 text-[11px] text-warning">Review</span>}</td>
                  <td className="num">{shown(r.value, r.suffix, r.reason)}</td><td className="num">{shown(r.comparative, r.suffix)}</td><td className="num">{r.change ?? '—'}</td>
                  <td className="text-[12px] text-ink-2">{r.formula}</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatementTable({ title, rows }: { title: string; rows: any[] }) {
  const pct = (v: string | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);
  const line = (r: any, key: string, strong: boolean) => (
    <tr key={key} className={strong ? 'font-medium' : ''}>
      <td className={strong ? '' : 'ps-6'}>{r.label ?? r.name}</td><td className="num"><Money value={r.current} /></td><td className="num"><Money value={r.comparative} /></td>
      <td className="num"><Money value={r.change} /></td><td className="num">{pct(r.change_pct)}</td><td className="num">{pct(r.common_size)}</td>
    </tr>
  );
  return (
    <Card title={title} className="mb-4">
      <div className="overflow-auto">
        <table className="fin-table">
          <thead><tr><th>Line</th><th className="num">Current</th><th className="num">Comparative</th><th className="num">Change</th><th className="num">Change %</th><th className="num">Common size</th></tr></thead>
          <tbody>{rows.map((r, i) => <Fragment key={i}>{line(r, 'head', true)}{r.lines?.map((l: any, j: number) => line(l, `l${j}`, false))}</Fragment>)}</tbody>
        </table>
      </div>
    </Card>
  );
}

function Statements({ view, compare }: { view: string; compare: string }) {
  const query = useReport('statements', view, compare);
  return <Load query={query}>{(d) => <><StatementTable title="Income statement. Common size against revenue." rows={d.income} /><StatementTable title="Balance sheet. Common size against total assets." rows={d.balance} /></>}</Load>;
}

function Ratios({ view, compare }: { view: string; compare: string }) {
  const query = useReport('ratios', view, compare);
  return (
    <Load query={query}>{(d) => (
      <>
        <Card title={`Ratios for ${d.current_range.from} to ${d.current_range.to}`} className="mb-4"><RatioTable rows={d.ratios} categories={d.categories} /></Card>
        {d.dupont.map((m: any) => (
          <Card key={m.code} title={m.label} className="mb-4">
            <table className="fin-table"><thead><tr><th>Step</th><th className="num">Value</th><th>Formula</th></tr></thead>
              <tbody>
                {m.steps.map((s: any) => <tr key={s.step_no}><td>{s.label}</td><td className="num">{s.value ?? 'Not available'}</td><td className="text-[12px] text-ink-2">{s.formula}</td></tr>)}
                <tr className="font-medium"><td>Result</td><td className="num">{m.result_percent === null ? 'Not available' : `${m.result_percent}%`}</td><td className="text-[12px] text-ink-2">{m.reason}</td></tr>
              </tbody></table>
          </Card>
        ))}
      </>
    )}</Load>
  );
}

function WorkingCapital({ view, compare }: { view: string; compare: string }) {
  const query = useReport('working-capital', view, compare);
  return (
    <Load query={query}>{(d) => (
      <Card title={`Working capital at ${d.as_of}`}>
        <RatioTable rows={d.ratios} />
        <div className="flex flex-wrap gap-3 p-4 text-[13px]">
          <CheckBadge ok={d.receivables_check.reconciled} good="Receivables tie to open invoices" bad={`Receivables differ by ${d.receivables_check.difference}`} />
          <CheckBadge ok={d.payables_check.reconciled} good="Payables tie to open bills" bad={`Payables differ by ${d.payables_check.difference}`} />
        </div>
      </Card>
    )}</Load>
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
  const [basis, setBasis] = useState('period');
  const [compare, setCompare] = useState('year');
  const [range, setRange] = useState<Range>('MTD');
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
            : undefined
        }
        actions={view === 'scores' || view === 'ratios' || view === 'working-capital' ? undefined : view === 'overview' ? (
          <>
            <OverviewExport range={range} />
            <Segmented label="Period comparison" value={range} onChange={setRange} options={RANGES} />
          </>
        ) : (
          <>
            <select aria-label="Range" className="field" value={basis} onChange={(e) => setBasis(e.target.value)}><option value="period">This period</option><option value="ytd">Year to date</option><option value="ltm">Last twelve months</option></select>
            <select aria-label="Comparison" className="field" value={compare} onChange={(e) => setCompare(e.target.value)}><option value="year">Prior year</option><option value="previous">Prior period</option></select>
          </>
        )}
      />
      <FinancialContext />
      <nav aria-label="Analysis" className="mb-4 flex flex-wrap gap-1">
        {TABS.map(([key, label]) => <Link key={key} href={canonical(`/analysis/${key}`)} aria-current={key === view ? 'page' : undefined} className={`btn ${key === view ? 'btn-primary' : ''}`}>{label}</Link>)}
      </nav>
      {view === 'overview' && <FinanceOverview range={range} onRangeChange={setRange} />}
      {view === 'statements' && <Statements view={basis} compare={compare} />}
      {view === 'ratios' && (
        <FinancialRatiosDashboard
          view={basis}
          compare={compare}
          onBasisChange={setBasis}
          onCompareChange={setCompare}
        />
      )}
      {view === 'working-capital' && (
        <WorkingCapitalDashboard
          view={basis}
          compare={compare}
          onBasisChange={setBasis}
          onCompareChange={setCompare}
        />
      )}
      {view === 'scores' && <Scores />}
    </>
  );
}
