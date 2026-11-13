'use client';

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

  const balanceCards = f
    ? [
        {
          id: 'revenue',
          title: `Revenue, ${period.name}`,
          icon: BarChart3,
          value: f.revenue !== undefined ? Number(f.revenue) : null,
          previousValue: prev?.revenue !== undefined ? Number(prev.revenue) : null,
          changePct:
            figures.data?.variance?.revenue !== undefined
              ? Number(figures.data.variance.revenue)
              : null,
          sparkline: getSpark('revenue'),
          href: '/accounts/statements',
          accentTheme: 'blue' as const,
        },
        {
          id: 'expenses',
          title: `Expenses, ${period.name}`,
          icon: Layers,
          value: f.expenses !== undefined ? Number(f.expenses) : null,
          previousValue: prev?.expenses !== undefined ? Number(prev.expenses) : null,
          changePct:
            figures.data?.variance?.expenses !== undefined
              ? Number(figures.data.variance.expenses)
              : null,
          sparkline: getSpark('expenses'),
          href: '/accounts/statements',
          isLowerBetter: true,
          accentTheme: 'amber' as const,
        },
        {
          id: 'net_income',
          title: `Net Profit, ${period.name}`,
          icon: Coins,
          value: f.net_income !== undefined ? Number(f.net_income) : null,
          previousValue: prev?.net_income !== undefined ? Number(prev.net_income) : null,
          changePct:
            figures.data?.variance?.net_income !== undefined
              ? Number(figures.data.variance.net_income)
              : null,
          sparkline: getSpark('net_income'),
          href: '/accounts/statements',
          accentTheme: 'emerald' as const,
        },
        {
          id: 'cash',
          title: 'Cash & Equivalents',
          icon: Wallet,
          value: f.cash !== undefined ? Number(f.cash) : null,
          previousValue: prev?.cash !== undefined ? Number(prev.cash) : null,
          changePct:
            figures.data?.variance?.cash !== undefined
              ? Number(figures.data.variance.cash)
              : null,
          sparkline: getSpark('cash'),
          href: '/accounts/banking',
          accentTheme: 'purple' as const,
        },
        {
          id: 'receivables',
          title: 'Trade Receivables',
          icon: CreditCard,
          value: f.receivables !== undefined ? Number(f.receivables) : null,
          previousValue: prev?.receivables !== undefined ? Number(prev.receivables) : null,
          changePct:
            figures.data?.variance?.receivables !== undefined
              ? Number(figures.data.variance.receivables)
              : null,
          sparkline: getSpark('receivables'),
          href: '/accounts/receivables',
          isLowerBetter: true,
          accentTheme: 'violet' as const,
        },
        {
          id: 'payables',
          title: 'Trade Payables',
          icon: Coins,
          value: f.payables !== undefined ? Number(f.payables) : null,
          previousValue: prev?.payables !== undefined ? Number(prev.payables) : null,
          changePct:
            figures.data?.variance?.payables !== undefined
              ? Number(figures.data.variance.payables)
              : null,
          sparkline: getSpark('payables'),
          href: '/accounts/payables',
          accentTheme: 'orange' as const,
        },
        {
          id: 'total_assets',
          title: 'Total Assets',
          icon: Scale,
          value: f.total_assets !== undefined ? Number(f.total_assets) : null,
          previousValue: prev?.total_assets !== undefined ? Number(prev.total_assets) : null,
          changePct:
            figures.data?.variance?.total_assets !== undefined
              ? Number(figures.data.variance.total_assets)
              : null,
          sparkline: getSpark('total_assets'),
          href: '/accounts/statements',
          accentTheme: 'blue' as const,
        },
        {
          id: 'total_liabilities',
          title: 'Total Liabilities',
          icon: Layers,
          value: f.total_liabilities !== undefined ? Number(f.total_liabilities) : null,
          previousValue:
            prev?.total_liabilities !== undefined ? Number(prev.total_liabilities) : null,
          changePct:
            figures.data?.variance?.total_liabilities !== undefined
              ? Number(figures.data.variance.total_liabilities)
              : null,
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
            title="Book Balances & Activity"
            subtitle="Current ledger position and multi-period trend from posted journal entries"
            periodLabel={trendMonthly.length >= 2 ? `Last ${trendMonthly.length} Months` : period.name}
          />
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {balanceCards.map((card) => (
              <FinancialKpiCard
                key={card.id}
                id={card.id}
                title={card.title}
                icon={card.icon}
                currency={entity.functional_currency}
                value={card.value}
                previousValue={card.previousValue}
                changePct={card.changePct}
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
                  {ops.data ? unmatched : '…'}
                </span>
              </Link>
            </li>
            <li>
              <Link
                href="/accounts/close"
                className="flex justify-between gap-2 px-4 py-2 hover:bg-subtle"
              >
                <span>Open periods</span>
                <span className="tabular font-semibold">{open.length}</span>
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
              Earliest open period: {open.length ? open[open.length - 1].name : 'none'}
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
