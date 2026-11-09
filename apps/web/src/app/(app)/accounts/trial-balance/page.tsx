'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Download, Edit2, Plus, Printer, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { Card, CheckBadge, EmptyState, ErrorState, FinancialContext, Money, PageHeader, Skeleton } from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { AccountFormDrawer } from '@/components/account-form-drawer';
import { InlineEditableAmount } from '@/components/inline-editable-amount';
import { api, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

const COLUMNS = ['opening_debit', 'opening_credit', 'period_debit', 'period_credit', 'closing_debit', 'closing_credit'];

export default function TrialBalancePage() {
  const { entity, period, subtypes, can } = useWorkspace();
  const types = [...new Set(subtypes.map((s) => s.account_type))];
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editingAccount, setEditingAccount] = useState<any | null | undefined>(undefined);

  const query = useQuery({
    queryKey: ['trial-balance', entity.id, period?.id],
    queryFn: ({ signal }) => api(`/reports/trial-balance?entityId=${entity.id}&periodId=${period!.id}`, { signal }),
    enabled: Boolean(period),
  });

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api<any[]>('/accounts'),
    enabled: Boolean(can('accounts.manage')),
  });

  const data = query.data;

  const toggle = (type: string) =>
    setCollapsed((set) => {
      const next = new Set(set);
      if (!next.delete(type)) next.add(type);
      return next;
    });

  const exportCsv = () =>
    downloadCsv(`trial-balance-${period!.name}.csv`, [
      ['Code', 'Account', ...COLUMNS.map(humanize)],
      ...data.rows.map((r: any) => [r.code, r.name, ...COLUMNS.map((c) => r[c])]),
      ['', 'Total', ...COLUMNS.map((c) => data.totals[c])],
    ]);

  const onEdit = (row: any) => {
    const full = accountsQuery.data?.find((a) => a.id === row.account_id);
    setEditingAccount(full ?? { id: row.account_id, code: row.code, name: row.name });
  };

  const manageAccounts = can('accounts.manage');
  const canJournal = can('journal.create');

  return (
    <>
      <PageHeader
        title="Trial Balance"
        description="Verify financial equilibrium, inspect period activity, and manage ledger accounts."
        actions={
          <>
            {manageAccounts && (
              <button className="btn btn-primary" onClick={() => setEditingAccount(null)}>
                <Plus size={15} aria-hidden /> New Account
              </button>
            )}
            {canJournal && (
              <Link className="btn" href="/accounts/journals/new">
                <Plus size={15} aria-hidden /> New Journal
              </Link>
            )}
            {data && (
              <>
                <button className="btn" onClick={exportCsv}>
                  <Download size={15} aria-hidden /> CSV
                </button>
                <button className="btn" onClick={() => window.print()}>
                  <Printer size={15} aria-hidden /> Print
                </button>
              </>
            )}
          </>
        }
      />
      <FinancialContext />
      <Card>
        {!period && <EmptyState title="No accounting periods yet" />}
        {query.isPending && period && <Skeleton rows={12} />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {data && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2 text-[13px]">
              <div className="flex items-center gap-3">
                <CheckBadge ok={data.balanced} good="Debits equal credits" bad="Out of balance" />
                {!data.balanced && (
                  <span className="font-semibold text-negative">
                    Difference <Money value={data.difference} />
                  </span>
                )}
              </div>
              <span className="text-[12px] text-ink-2">Click any account code or name to inspect general ledger drilldown</span>
            </div>
            {data.rows.length === 0 ? (
              <EmptyState title="Nothing posted up to this period" />
            ) : (
              <div className="max-h-[70vh] overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="num">Opening debit</th>
                      <th className="num">Opening credit</th>
                      <th className="num">Period debit</th>
                      <th className="num">Period credit</th>
                      <th className="num">Closing debit</th>
                      <th className="num">Closing credit</th>
                      <th className="text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {types.map((type) => {
                      const rows = data.rows.filter((r: any) => r.type === type);
                      if (!rows.length) return null;
                      const open = !collapsed.has(type);
                      return (
                        <Fragment key={type}>
                          <tr>
                            <td colSpan={8} className="bg-canvas">
                              <button className="flex items-center gap-1 font-semibold" aria-expanded={open} onClick={() => toggle(type)}>
                                <ChevronDown size={14} className={open ? '' : '-rotate-90'} aria-hidden /> {humanize(type)}
                              </button>
                            </td>
                          </tr>
                          {open &&
                            rows.map((r: any) => {
                              const isZero =
                                Number(r.opening_debit) === 0 &&
                                Number(r.opening_credit) === 0 &&
                                Number(r.period_debit) === 0 &&
                                Number(r.period_credit) === 0 &&
                                Number(r.closing_debit) === 0 &&
                                Number(r.closing_credit) === 0;
                              return (
                                <tr key={r.account_id ?? r.name} className="hover:bg-subtle/40">
                                  <td>
                                    {r.account_id ? (
                                      <Link
                                        className="text-accent hover:underline font-medium"
                                        href={`/accounts/ledger?account=${r.account_id}&from=${period!.start_date}&to=${period!.end_date}`}
                                        title="View ledger transactions"
                                      >
                                        <span className="tabular">{r.code}</span> {r.name}
                                      </Link>
                                    ) : (
                                      r.name
                                    )}
                                  </td>
                                  {COLUMNS.map((c) => {
                                    const isClosing = c.includes('closing');
                                    const isPeriod = c.includes('period');
                                    const isOpening = c.includes('opening');
                                    const scope = isClosing ? 'closing' : isPeriod ? 'period' : 'opening';

                                    return (
                                      <td key={c} className="num">
                                        {r.account_id && period ? (
                                          <InlineEditableAmount
                                            entityId={entity.id}
                                            periodId={period.id}
                                            accountId={r.account_id}
                                            accountCode={r.code}
                                            accountName={r.name}
                                            currentAmount={r[c]}
                                            isCumulative={isClosing || isOpening}
                                            scope={scope}
                                          />
                                        ) : Number(r[c]) === 0 ? (
                                          <span className="text-ink-3">—</span>
                                        ) : (
                                          <Money value={r[c]} />
                                        )}
                                      </td>
                                    );
                                  })}
                                  <td className="space-x-2 whitespace-nowrap text-end">
                                    {r.account_id && manageAccounts && (
                                      <button
                                        type="button"
                                        className="inline-flex items-center gap-1 text-[12px] text-accent hover:underline font-medium"
                                        onClick={() => onEdit(r)}
                                        title="Edit account details"
                                      >
                                        Edit
                                      </button>
                                    )}
                                    {r.account_id && canJournal && (
                                      <Link
                                        className="inline-flex items-center gap-1 text-[12px] text-ink-2 hover:text-ink hover:underline"
                                        href={`/accounts/journals/new?account=${r.account_id}`}
                                        title="Post adjustment journal"
                                      >
                                        Adjust
                                      </Link>
                                    )}
                                    {r.account_id && manageAccounts && isZero && (
                                      <DeleteButton
                                        path={`/accounts/${r.account_id}`}
                                        name={`account ${r.code}`}
                                        invalidate={['trial-balance', 'accounts']}
                                      />
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                        </Fragment>
                      );
                    })}
                    <tr className="subtotal grand">
                      <td>Total</td>
                      {COLUMNS.map((c) => (
                        <td key={c} className="num">
                          <Money value={data.totals[c]} />
                        </td>
                      ))}
                      <td></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Card>
      {editingAccount !== undefined && (
        <AccountFormDrawer account={editingAccount} onClose={() => setEditingAccount(undefined)} />
      )}
    </>
  );
}
