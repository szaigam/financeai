'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, Eye, EyeOff, Plus, Printer } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useMemo, useState } from 'react';
import { Card, CheckBadge, EmptyState, ErrorState, FinancialContext, Money, PageHeader, Skeleton } from '@/components/ui';
import { AccountFormDrawer } from '@/components/account-form-drawer';
import { InlineEditableAmount } from '@/components/inline-editable-amount';
import { ModuleNavTabs, STATEMENTS_TABS } from '@/components/module-nav-tabs';
import {
  ProfitLossWaterfall,
  BalanceSheetComposition,
  CashFlowWaterfall,
} from '@/components/financial-ui';
import { api, formatDate } from '@/lib/api';
import { type Comparison, type ReportRange, useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

type Tab = 'income-statement' | 'balance-sheet' | 'cash-flow' | 'equity-changes';
const TABS: { id: Tab; label: string }[] = [
  { id: 'income-statement', label: 'Income statement' },
  { id: 'balance-sheet', label: 'Balance sheet' },
  { id: 'cash-flow', label: 'Cash flow' },
  { id: 'equity-changes', label: 'Changes in equity' },
];

/** Rows of the statement of changes in equity, each with a cell per equity column, accumulated results and total. */
function equityRows(data: any) {
  const label = data.labels as Record<string, string>;
  return [
    { key: 'opening', label: label.opening, row: data.opening, strong: false },
    { key: 'profit', label: label.profit, row: data.profit, strong: false },
    ...data.movements.map((m: any) => ({ key: m.journal_id, label: m.label, row: m, strong: false, journal: m.journal_id })),
    { key: 'closing', label: label.closing, row: data.closing, strong: true },
  ];
}

function EquityChanges({ data }: { data: any }) {
  const label = data.labels as Record<string, string>;
  return (
    <div className="overflow-x-auto">
      <table className="fin-table">
        <thead><tr>
          <th>{data.currency}</th>
          {data.columns.map((c: any) => <th key={c.account_id} className="num">{c.name}</th>)}
          <th className="num">{label.results}</th><th className="num">{label.total}</th>
        </tr></thead>
        <tbody>
          {equityRows(data).map((r) => (
            <tr key={r.key} className={r.strong ? 'subtotal grand' : ''}>
              <td>{r.journal ? <Link className="text-ink hover:text-accent hover:underline" href={`/accounts/journals/${r.journal}`}>{r.label}</Link> : r.label}</td>
              {data.columns.map((c: any) => <td key={c.account_id} className="num"><Money value={r.row.cells[c.account_id]} signed /></td>)}
              <td className="num"><Money value={r.row.results} signed /></td><td className="num"><Money value={r.row.total} signed /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AccountLink({ line, from, to }: { line: any; from?: string; to: string }) {
  if (!line.account_id) return <span className="font-medium text-ink">{line.name}</span>;
  const start = from ?? '1900-01-01';
  return (
    <Link
      className="text-accent hover:underline font-medium inline-flex items-center gap-1.5"
      href={`/accounts/ledger?account=${line.account_id}&from=${start}&to=${to}`}
      title={`Inspect general ledger entries for ${line.name}`}
    >
      <span>{line.name}</span>
      <span className="text-[11px] text-accent/70">↗</span>
    </Link>
  );
}

function TwoColumn({ data, currentLabel, comparativeLabel, from, to, entityId, periodId, isCumulative = false }: {
  data: any; currentLabel: string; comparativeLabel: string; from?: string; to: string;
  entityId?: string; periodId?: string; isCumulative?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="fin-table">
        <thead><tr><th>{data.currency}</th><th className="num">{currentLabel}</th><th className="num">{comparativeLabel}</th></tr></thead>
        <tbody>
          {data.rows.map((row: any) => row.kind === 'total' ? (
            <tr key={row.key} className={`subtotal ${row.emphasis ? 'grand' : ''}`}>
              <td>{row.label}</td>
              <td className="num"><Money value={row.current} signed /></td>
              <td className="num"><Money value={row.comparative} signed /></td>
            </tr>
          ) : row.lines.length > 0 && (
            <Fragment key={row.key}>
              <tr><td colSpan={3} className="pt-3 font-medium text-ink-2">{row.label}</td></tr>
              {row.lines.map((line: any) => (
                <tr key={line.account_id ?? line.name}>
                  <td className="ps-6"><AccountLink line={line} from={from} to={to} /></td>
                  <td className="num">
                    {line.account_id && entityId && periodId ? (
                      <InlineEditableAmount
                        entityId={entityId}
                        periodId={periodId}
                        accountId={line.account_id}
                        accountName={line.name}
                        accountCode={line.code}
                        currentAmount={line.current}
                        signed
                        isCumulative={isCumulative}
                      />
                    ) : (
                      <Money value={line.current} signed />
                    )}
                  </td>
                  <td className="num"><Money value={line.comparative} signed /></td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CashFlow({ data }: { data: any }) {
  const label = data.labels as Record<string, string>;
  const section = (title: string, lines: any[], total: string, totalLabel: string, leading?: any[]) => (
    <Fragment key={title}>
      <tr><td colSpan={2} className="pt-3 font-medium text-ink-2">{title}</td></tr>
      {leading?.map((l) => <tr key={l.name}><td className="ps-6">{l.name}</td><td className="num"><Money value={l.amount} signed /></td></tr>)}
      {lines.map((l) => (
        <tr key={l.account_id}>
          <td className="ps-6"><AccountLink line={l} from={data.range.from} to={data.range.to} /></td>
          <td className="num"><Money value={l.amount} signed /></td>
        </tr>
      ))}
      <tr className="subtotal"><td>{totalLabel}</td><td className="num"><Money value={total} signed /></td></tr>
    </Fragment>
  );
  return (
    <div className="overflow-x-auto">
      <table className="fin-table">
        <thead><tr><th>{data.currency} (indirect method)</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {section(label.operating_title, [...data.non_cash_adjustments, ...data.operating_lines], data.operating, label.operating, [{ name: label.net_income, amount: data.net_income }])}
          {section(label.investing_title, data.investing_lines, data.investing, label.investing)}
          {section(label.financing_title, data.financing_lines, data.financing, label.financing)}
          <tr className="subtotal"><td>{label.net_change}</td><td className="num"><Money value={data.net_change} signed /></td></tr>
          <tr><td>{label.opening_cash}</td><td className="num"><Money value={data.opening_cash} /></td></tr>
          <tr className="subtotal grand"><td>{label.closing_cash}</td><td className="num"><Money value={data.closing_cash} /></td></tr>
        </tbody>
      </table>
    </div>
  );
}

export default function StatementsPage() {
  // Range and comparison are the workspace's, shared with the analysis screens and kept across pages.
  const { entity, period, user, can, range: view, setRange, comparison: compare, setComparison } = useWorkspace();
  const [tab, setTab] = useState<Tab>('income-statement');
  const [showVisual, setShowVisual] = useState(true);
  const [editingAccount, setEditingAccount] = useState<any | null | undefined>(undefined);
  const query = useQuery({
    queryKey: ['statement', tab, entity.id, period?.id, view, compare],
    queryFn: ({ signal }) => api(`/reports/${tab}?entityId=${entity.id}&periodId=${period!.id}&view=${view}&compare=${compare}`, { signal }),
    enabled: Boolean(period),
  });
  const data = query.data;
  const range = (r: { from: string; to: string }) => `${formatDate(r.from, user.locale)} to ${formatDate(r.to, user.locale)}`;

  const plMetrics = useMemo(() => {
    if (!data || tab !== 'income-statement' || !data.rows) return null;
    const findRowVal = (nameRegex: RegExp) => {
      for (const r of data.rows) {
        if (r.kind === 'total' && nameRegex.test(r.label)) {
          return Number(r.current || 0);
        }
        if (r.lines) {
          for (const l of r.lines) {
            if (nameRegex.test(l.name)) return Number(l.current || 0);
          }
        }
      }
      return 0;
    };
    const getSectionSum = (keyRegex: RegExp) => {
      const sec = data.rows.find((r: any) => keyRegex.test(r.key || '') || keyRegex.test(r.label || ''));
      if (!sec || !sec.lines) return 0;
      return sec.lines.reduce((s: number, l: any) => s + Number(l.current || 0), 0);
    };

    const grossRevenue = getSectionSum(/revenue|sales/i) || findRowVal(/revenue|sales/i);
    const cogs = getSectionSum(/cost of sales|cogs/i);
    const salaries = findRowVal(/salary|salaries|employee/i);
    const rent = findRowVal(/rent/i);
    const marketing = findRowVal(/marketing/i);
    const depreciation = findRowVal(/depreciation|amortisation/i);
    const financeCosts = findRowVal(/finance cost|interest/i);
    const tax = findRowVal(/tax/i);
    const netIncome = Number(data.net_income ?? findRowVal(/net profit|net income/i));
    const totalOpex = getSectionSum(/operating expenses|opex/i);
    const adminExpenses = Math.max(0, totalOpex - (salaries + rent + marketing));

    return { grossRevenue, cogs, salaries, rent, marketing, adminExpenses, depreciation, financeCosts, tax, netIncome };
  }, [data, tab]);

  const bsMetrics = useMemo(() => {
    if (!data || tab !== 'balance-sheet' || !data.rows) return null;
    const getSectionSum = (keyRegex: RegExp) => {
      const sec = data.rows.find((r: any) => keyRegex.test(r.key || '') || keyRegex.test(r.label || ''));
      if (!sec || !sec.lines) return 0;
      return sec.lines.reduce((s: number, l: any) => s + Number(l.current || 0), 0);
    };

    const currentAssets = getSectionSum(/current.*asset/i);
    const nonCurrentAssets = getSectionSum(/non.*current.*asset|fixed.*asset/i);
    const currentLiabilities = getSectionSum(/current.*liabilit/i);
    const longTermDebt = getSectionSum(/non.*current.*liabilit|long.*term/i);
    const equity = getSectionSum(/equity|capital/i);
    const retainedEarnings = Number(data.accumulated_results ?? 0);

    return {
      currentAssets: currentAssets || getSectionSum(/asset/i),
      nonCurrentAssets,
      currentLiabilities: currentLiabilities || getSectionSum(/liabilit/i),
      longTermDebt,
      equity: equity || getSectionSum(/equity/i),
      retainedEarnings,
    };
  }, [data, tab]);

  const cfMetrics = useMemo(() => {
    if (!data || tab !== 'cash-flow') return null;
    return {
      openingCash: Number(data.opening_cash ?? 0),
      operatingFlow: Number(data.operating ?? 0),
      investingFlow: Number(data.investing ?? 0),
      financingFlow: Number(data.financing ?? 0),
      closingCash: Number(data.closing_cash ?? 0),
    };
  }, [data, tab]);

  const exportCsv = () => {
    if (tab === 'cash-flow') {
      const group = (rows: any[]) => rows.map((l) => [l.name, l.amount]);
      downloadCsv(`cash-flow-${period!.name}.csv`, [
        ['Line', 'Amount'], [data.labels.net_income, data.net_income], ...group(data.non_cash_adjustments), ...group(data.operating_lines),
        [data.labels.operating, data.operating], ...group(data.investing_lines),
        [data.labels.investing, data.investing], ...group(data.financing_lines),
        [data.labels.financing, data.financing], [data.labels.net_change, data.net_change],
        [data.labels.opening_cash, data.opening_cash], [data.labels.closing_cash, data.closing_cash],
      ]);
      return;
    }
    if (tab === 'equity-changes') {
      downloadCsv(`equity-changes-${period!.name}.csv`, [
        ['Line', ...data.columns.map((c: any) => c.name), data.labels.results, data.labels.total],
        ...equityRows(data).map((r) => [r.label, ...data.columns.map((c: any) => r.row.cells[c.account_id]), r.row.results, r.row.total]),
      ]);
      return;
    }
    downloadCsv(`${tab}-${period!.name}.csv`, [
      ['Line', 'Current', 'Comparative'],
      ...data.rows.flatMap((row: any) => row.kind === 'total'
        ? [[row.label, row.current, row.comparative]]
        : row.lines.map((l: any) => [l.name, l.current, l.comparative])),
    ]);
  };

  return (
    <>
      <ModuleNavTabs tabs={STATEMENTS_TABS} />
      <PageHeader
        title="Financial Statements"
        description="Official financial statements derived dynamically from posted double-entry journal records."
        actions={
          <>
            {can('journal.create') && (
              <Link className="btn btn-primary" href="/accounts/journals/new">
                <Plus size={15} aria-hidden /> Adjusting Journal
              </Link>
            )}
            {can('accounts.manage') && (
              <button className="btn" onClick={() => setEditingAccount(null)}>
                <Plus size={15} aria-hidden /> New Account
              </button>
            )}
            {data && (
              <>
                <button className="btn" onClick={exportCsv}>
                  <Download size={15} aria-hidden /> CSV
                </button>
                <button className="btn" onClick={() => window.print()}>
                  <Printer size={15} aria-hidden /> Print or PDF
                </button>
              </>
            )}
          </>
        }
      />
      <FinancialContext />
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Statement" className="inline-flex rounded-control border border-line bg-surface p-0.5">
          {TABS.map((t) => (
            <button
              key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === t.id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab !== 'balance-sheet' && (
          <select className="field" aria-label="Range" value={view} onChange={(e) => setRange(e.target.value as ReportRange)}>
            <option value="period">Period</option>
            <option value="ytd">Fiscal year to date</option>
            <option value="ltm">Last twelve months</option>
          </select>
        )}
        {tab === 'income-statement' && view === 'period' && (
          <select className="field" aria-label="Compare with" value={compare} onChange={(e) => setComparison(e.target.value as Comparison)}>
            <option value="year">Compare with same period last year</option>
            <option value="previous">Compare with previous period</option>
          </select>
        )}
        <div className="ms-auto flex items-center">
          <button
            type="button"
            onClick={() => setShowVisual(!showVisual)}
            className={`btn text-[12px] flex items-center gap-1.5 ${showVisual ? 'bg-indigo-50 border-indigo-200 text-indigo-700 font-medium' : 'text-slate-600'}`}
            title="Toggle interactive waterfall and composition visual analysis"
          >
            {showVisual ? <Eye size={14} /> : <EyeOff size={14} />}
            <span>{showVisual ? 'Visuals Enabled' : 'Visuals Hidden'}</span>
          </button>
        </div>
      </div>

      {/* Level 2: Visual Waterfall & Composition Intelligence */}
      {showVisual && data && (
        <div className="mb-4">
          {tab === 'income-statement' && plMetrics && plMetrics.grossRevenue > 0 && (
            <ProfitLossWaterfall
              grossRevenue={plMetrics.grossRevenue}
              cogs={plMetrics.cogs}
              salaries={plMetrics.salaries}
              rent={plMetrics.rent}
              marketing={plMetrics.marketing}
              adminExpenses={plMetrics.adminExpenses}
              depreciation={plMetrics.depreciation}
              financeCosts={plMetrics.financeCosts}
              tax={plMetrics.tax}
              netIncome={plMetrics.netIncome}
              currency={data.currency}
            />
          )}

          {tab === 'balance-sheet' && bsMetrics && (bsMetrics.currentAssets > 0 || bsMetrics.nonCurrentAssets > 0) && (
            <BalanceSheetComposition
              currentAssets={bsMetrics.currentAssets}
              nonCurrentAssets={bsMetrics.nonCurrentAssets}
              currentLiabilities={bsMetrics.currentLiabilities}
              longTermDebt={bsMetrics.longTermDebt}
              equity={bsMetrics.equity}
              retainedEarnings={bsMetrics.retainedEarnings}
              currency={data.currency}
            />
          )}

          {tab === 'cash-flow' && cfMetrics && (
            <CashFlowWaterfall
              openingCash={cfMetrics.openingCash}
              operatingFlow={cfMetrics.operatingFlow}
              investingFlow={cfMetrics.investingFlow}
              financingFlow={cfMetrics.financingFlow}
              closingCash={cfMetrics.closingCash}
              currency={data.currency}
            />
          )}
        </div>
      )}

      {/* Level 3: Detailed Multi-Column Accounting Evidence Table */}
      <Card>
        {!period && <EmptyState title="No accounting periods yet" />}
        {query.isPending && period && <Skeleton rows={14} />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {data && tab === 'income-statement' && (
          <TwoColumn
            data={data}
            currentLabel={range(data.current_range)}
            comparativeLabel={range(data.comparative_range)}
            from={data.current_range.from}
            to={data.current_range.to}
            entityId={entity.id}
            periodId={period!.id}
            isCumulative={false}
          />
        )}
        {data && tab === 'balance-sheet' && (
          <>
            <div className="border-b border-line px-4 py-2"><CheckBadge ok={data.balanced} good="Assets equal liabilities and equity" bad="Does not balance" /></div>
            <TwoColumn
              data={data}
              currentLabel={`At ${formatDate(data.as_of, user.locale)}`}
              comparativeLabel={`At ${formatDate(data.comparative_as_of, user.locale)}`}
              to={data.as_of}
              entityId={entity.id}
              periodId={period!.id}
              isCumulative
            />
          </>
        )}
        {data && tab === 'equity-changes' && (
          <>
            <div className="border-b border-line px-4 py-2 text-[13px]">
              <CheckBadge ok={data.balanced} good="Closing equity agrees with the balance sheet" bad={`Differs from the balance sheet by ${data.difference}`} />
              <span className="ms-3 text-ink-2">{range(data.range)}. Each journal that moved an equity account is listed; open it to see the entry.</span>
            </div>
            <EquityChanges data={data} />
          </>
        )}
        {data && tab === 'cash-flow' && (
          <>
            <div className="border-b border-line px-4 py-2"><CheckBadge ok={data.reconciled} good="Reconciles to cash accounts" bad="Does not reconcile to cash accounts" /></div>
            {data.notice && (
              <div role="note" className="border-b border-line bg-amber-50 px-4 py-2 text-[13px] text-amber-800">{data.notice}</div>
            )}
            <CashFlow data={data} />
          </>
        )}
      </Card>
      {editingAccount !== undefined && (
        <AccountFormDrawer account={editingAccount} onClose={() => setEditingAccount(undefined)} />
      )}
    </>
  );
}
