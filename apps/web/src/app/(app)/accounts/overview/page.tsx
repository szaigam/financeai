'use client';

import { chartValue } from '@/lib/chart-format';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Coins,
  CreditCard,
  Layers,
  Scale,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, EmptyState, ErrorState, FinancialContext, Money, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { FinancialKpiCard, KeyMetricsHeader } from '@/components/financial-ui';

const STATUSES: [string, string, string][] = [
  ['DRAFT', 'Drafts', 'Not yet sent for approval'],
  ['PENDING_APPROVAL', 'Awaiting approval', 'A second person approves'],
  ['APPROVED', 'Approved, not posted', 'Ready to post'],
  ['REJECTED', 'Rejected', 'Sent back for correction'],
];

/** The accounting workbench's own overview: the state of the books, not business performance (that is the executive Overview). */
export default function AccountingOverviewPage() {
  const router = useRouter();
  const { entity, period, periods, user } = useWorkspace();
  const q = period ? `entityId=${entity.id}&periodId=${period.id}` : '';
  const figures = useQuery<any>({
    queryKey: ['overview', entity.id, period?.id, 'YTD'],
    queryFn: () => api(`/reports/overview?${q}&range=YTD`),
    enabled: Boolean(period),
  });
  const tb = useQuery<any>({
    queryKey: ['trial-balance', entity.id, period?.id],
    queryFn: () => api(`/reports/trial-balance?${q}`),
    enabled: Boolean(period),
  });
  const ops = useQuery<any>({
    queryKey: ['workspace-overview', entity.id],
    queryFn: () => api(`/workspace/overview?entityId=${entity.id}`),
  });
  const counts = useQueries({
    queries: STATUSES.map(([status]) => ({
      queryKey: ['journals', entity.id, status, 'count'],
      queryFn: () => api<any>(`/journals?entityId=${entity.id}&status=${status}&limit=1`),
    })),
  });
  const open = periods.filter((p) => p.status === 'OPEN');
  // Periods that have ended but are still open are the close backlog; future periods are open by nature.
  const asOf = period?.end_date ?? new Date().toISOString().slice(0, 10);
  const openEnded = open.filter((p) => p.end_date <= asOf);
  const f = figures.data?.current;
  const prev = figures.data?.previous;
  const unmatched = ops.data?.banks.reduce((n: number, b: any) => n + b.unmatched, 0) ?? 0;

  // Monthly trends from reports overview
  const trendMonthly = figures.data?.trend?.monthly || [];
  const monthLabels = trendMonthly.map((m: any) => {
    if (m.name || m.label || m.month) {
      const val = String(m.name || m.label || m.month);
      return val.split(' ')[0].slice(0, 3);
    }
    return 'M';
  });

  const getSpark = (key: string) =>
    trendMonthly.map((m: any) =>
      m[key] !== undefined && m[key] !== null ? Number(m[key]) : null
    );

  if (!period)
    return (
      <>
        <PageHeader title="Accounting Overview" />
        <Card>
          <EmptyState title="No accounting periods yet">
            Generate a financial year under Financial Close.
          </EmptyState>
        </Card>
      </>
    );

  // The change against the previous period: the engine's own percentage where it gives one (kpis), else worked out from
  // the engine's current and previous figures. Nothing is shown when either figure is missing.
  const variance = (key: string) => {
    const cur = chartValue(f?.[key]);
    const before = chartValue(prev?.[key]);
    const engine = chartValue(figures.data?.kpis?.[key]?.change_pct);
    if (cur === null || before === null) return { diff: null, pct: engine };
    return { diff: cur - before, pct: engine ?? (before !== 0 ? ((cur - before) / Math.abs(before)) * 100 : null) };
  };

  const balanceCards = f
    ? [
        {
          id: 'revenue',
          title: `Revenue, ${period.name}`,
          icon: BarChart3,
          value: chartValue(f.revenue),
          previousValue: chartValue(prev?.revenue),
          changePct: variance('revenue').pct,
          change: variance('revenue').diff,
          sparkline: getSpark('revenue'),
          href: '/accounts/statements',
          accentTheme: 'blue' as const,
        },
        {
          id: 'expenses',
          title: `Expenses, ${period.name}`,
          icon: Layers,
          value: chartValue(f.expenses),
          previousValue: chartValue(prev?.expenses),
          changePct: variance('expenses').pct,
          change: variance('expenses').diff,
          sparkline: getSpark('expenses'),
          href: '/accounts/statements',
          isLowerBetter: true,
          accentTheme: 'amber' as const,
        },
        {
          id: 'net_income',
          title: `Net Profit, ${period.name}`,
          icon: Coins,
          value: chartValue(f.net_income),
          previousValue: chartValue(prev?.net_income),
          changePct: variance('net_income').pct,
          change: variance('net_income').diff,
          sparkline: getSpark('net_income'),
          href: '/accounts/statements',
          accentTheme: 'emerald' as const,
        },
        {
          id: 'cash',
          title: 'Cash & Equivalents',
          icon: Wallet,
          value: chartValue(f.cash),
          previousValue: chartValue(prev?.cash),
          changePct: variance('cash').pct,
          change: variance('cash').diff,
          sparkline: getSpark('cash'),
          href: '/accounts/banking',
          accentTheme: 'purple' as const,
        },
        {
          id: 'receivables',
          title: 'Trade Receivables',
          icon: CreditCard,
          value: chartValue(f.receivables),
          previousValue: chartValue(prev?.receivables),
          changePct: variance('receivables').pct,
          change: variance('receivables').diff,
          sparkline: getSpark('receivables'),
          href: '/accounts/receivables',
          isLowerBetter: true,
          accentTheme: 'violet' as const,
        },
        {
          id: 'payables',
          title: 'Trade Payables',
          icon: Coins,
          value: chartValue(f.payables),
          previousValue: chartValue(prev?.payables),
          changePct: variance('payables').pct,
          change: variance('payables').diff,
          sparkline: getSpark('payables'),
          href: '/accounts/payables',
          accentTheme: 'orange' as const,
        },
        {
          id: 'total_assets',
          title: 'Total Assets',
          icon: Scale,
          value: chartValue(f.total_assets),
          previousValue: chartValue(prev?.total_assets),
          changePct: variance('total_assets').pct,
          change: variance('total_assets').diff,
          sparkline: getSpark('total_assets'),
          href: '/accounts/statements',
          accentTheme: 'blue' as const,
        },
        {
          id: 'total_liabilities',
          title: 'Total Liabilities',
          icon: Layers,
          value: chartValue(f.total_liabilities),
          previousValue:
            prev?.total_liabilities !== undefined ? Number(prev.total_liabilities) : null,
          changePct: variance('total_liabilities').pct,
          change: variance('total_liabilities').diff,
          sparkline: getSpark('total_liabilities'),
          href: '/accounts/statements',
          isLowerBetter: true,
          accentTheme: 'amber' as const,
        },
      ]
    : [];

  return (
    <>
      <PageHeader
        title="Accounting Overview"
        description="The state of the books: balances, what is waiting to post, reconciliations and open periods."
        actions={
          <>
            <Link className="btn" href="/accounts/journals/new">
              New journal
            </Link>
            <Link className="btn btn-primary" href="/accounts/trial-balance">
              Trial balance
            </Link>
          </>
        }
      />
      <FinancialContext
        note={`${period.status === 'OPEN' ? 'Period open' : 'Period closed'}, posted journals only`}
      />

      {figures.error ? (
        <Card>
          <ErrorState error={figures.error} onRetry={() => figures.refetch()} />
        </Card>
      ) : !f ? (
        <Card>
          <Skeleton rows={3} />
        </Card>
      ) : (
        <section aria-label="Accounting Balances" className="mt-4">
          <KeyMetricsHeader
            title="Control Account Balances"
            subtitle="The balances the books reconcile to: bank, receivables and payables ledgers. Revenue, profit and the balance sheet totals are on the Executive Overview and the statements."
            periodLabel={trendMonthly.length >= 2 ? `Last ${trendMonthly.length} Months` : period.name}
          />
          <div className="kpi-grid">
            {/* Only the control accounts: the other figures have one owner each (metric_owners) and are not repeated here. */}
            {balanceCards.filter((card) => ['cash', 'receivables', 'payables'].includes(card.id)).map((card) => (
              <FinancialKpiCard
                key={card.id}
                id={card.id}
                title={card.title}
                icon={card.icon}
                currency={entity.functional_currency}
                value={card.value}
                previousValue={card.previousValue}
                changePct={card.changePct}
                change={card.change}
                sparkline={card.sparkline}
                sparklineLabels={monthLabels}
                comparativeLabel="vs. prior period"
                isLowerBetter={card.isLowerBetter}
                accentTheme={card.accentTheme}
                onClick={() => router.push(card.href)}
              />
            ))}
          </div>
        </section>
      )}

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Books in balance">
          <div className="p-4 text-[13px]">
            {tb.error ? (
              <ErrorState error={tb.error} onRetry={() => tb.refetch()} />
            ) : !tb.data ? (
              <Skeleton rows={2} />
            ) : (
              <>
                <p className="flex items-center gap-2 font-medium">
                  {tb.data.balanced ? (
                    <CheckCircle2 size={16} className="text-positive" aria-hidden />
                  ) : (
                    <AlertTriangle size={16} className="text-negative" aria-hidden />
                  )}
                  {tb.data.balanced ? (
                    'The trial balance balances'
                  ) : (
                    <>
                      Out of balance by <Money value={tb.data.difference} />
                    </>
                  )}
                </p>
                <p className="mt-1 text-ink-2">
                  Closing debits <Money value={tb.data.totals.closing_debit} />, credits{' '}
                  <Money value={tb.data.totals.closing_credit} />.
                </p>
                <Link
                  className="mt-2 inline-block text-accent hover:underline"
                  href="/accounts/trial-balance"
                >
                  Open the trial balance
                </Link>
              </>
            )}
          </div>
        </Card>
        <Card title="Journals waiting">
          <ul className="divide-y divide-line text-[13px]">
            {STATUSES.map(([status, label, note], i) => (
              <li key={status}>
                <Link
                  href={`/accounts/journals?status=${status}`}
                  className="flex items-center justify-between gap-2 px-4 py-2 hover:bg-subtle"
                >
                  <span>
                    {label}
                    <span className="block text-[12px] text-ink-2">{note}</span>
                  </span>
                  <span className="tabular font-semibold">
                    {counts[i].data
                      ? counts[i].data.total
                      : counts[i].error
                      ? '!'
                      : '…'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Reconciliation and periods">
          <ul className="divide-y divide-line text-[13px]">
            <li>
              <Link
                href="/accounts/banking"
                className="flex justify-between gap-2 px-4 py-2 hover:bg-subtle"
              >
                <span>Unmatched bank lines</span>
                <span
                  className={`tabular font-semibold ${
                    unmatched ? 'text-warning' : ''
                  }`}
                >
                  {/* With no bank account there is nothing to reconcile: say so rather than show a clean zero. */}
                  {!ops.data ? '…' : ops.data.banks.length ? unmatched : 'No bank account'}
                </span>
              </Link>
            </li>
            <li>
              <Link
                href="/accounts/close"
                className="flex justify-between gap-2 px-4 py-2 hover:bg-subtle"
              >
                <span>Ended periods not yet closed</span>
                <span className={`tabular font-semibold ${openEnded.length > 1 ? 'text-warning' : ''}`}>{openEnded.length}</span>
              </Link>
            </li>
            <li>
              <Link
                href="/accounts/close-checklist"
                className="flex justify-between gap-2 px-4 py-2 hover:bg-subtle"
              >
                <span>Close checklist</span>
                <span className="text-ink-2">Open</span>
              </Link>
            </li>
            <li className="px-4 py-2 text-ink-2">
              Earliest open period: {openEnded.length ? openEnded[openEnded.length - 1].name : 'none'}
              {open.length > openEnded.length ? ` · ${open.length - openEnded.length} future period${open.length - openEnded.length > 1 ? 's' : ''} open` : ''}
            </li>
          </ul>
        </Card>
      </div>

      <Card
        title="Recently posted"
        className="mt-4"
        actions={
          <Link
            className="text-[12px] text-accent hover:underline"
            href="/accounts/journals"
          >
            All journals
          </Link>
        }
      >
        {ops.error ? (
          <ErrorState error={ops.error} onRetry={() => ops.refetch()} />
        ) : !ops.data ? (
          <Skeleton rows={4} />
        ) : ops.data.recent_journals.length ? (
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Journal</th>
                  <th>Date</th>
                  <th>Narration</th>
                  <th>Source</th>
                  <th className="num">{entity.functional_currency}</th>
                </tr>
              </thead>
              <tbody>
                {ops.data.recent_journals.map((j: any) => (
                  <tr key={j.id}>
                    <td>
                      <Link
                        className="text-accent hover:underline"
                        href={`/accounts/journals/${j.id}`}
                      >
                        {j.number}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap">
                      {formatDate(String(j.journal_date).slice(0, 10), user.locale)}
                    </td>
                    <td>{j.narration}</td>
                    <td>{j.source}</td>
                    <td className="num">
                      <Money value={j.amount} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="Nothing posted yet" />
        )}
      </Card>
    </>
  );
}
