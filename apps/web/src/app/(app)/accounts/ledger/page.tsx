'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Edit2, Plus, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Card, ConfirmDialog, Drawer, EmptyState, ErrorState, FinancialContext, Money, PageHeader, Pagination, Skeleton, StatusBadge } from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { AccountFormDrawer } from '@/components/account-form-drawer';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

const LIMIT = 50;

function JournalDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { user, can } = useWorkspace();
  const client = useQueryClient();
  const [reversing, setReversing] = useState(false);
  const [reason, setReason] = useState('');
  const [reversalDate, setReversalDate] = useState(new Date().toISOString().slice(0, 10));

  const query = useQuery({ queryKey: ['journal', id], queryFn: () => api(`/journals/${id}`) });
  const j = query.data;

  const reverse = useMutation({
    mutationFn: () => api(`/journals/${id}/reverse`, { method: 'POST', body: { reason, journalDate: reversalDate } }),
    onSuccess: () => {
      client.invalidateQueries();
      setReversing(false);
      onClose();
    },
  });

  return (
    <Drawer title={j?.number ?? 'Journal Details'} onClose={onClose}>
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} />}
      {j && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <StatusBadge status={j.status} />
              <span className="text-[13px] text-ink-2">{formatDate(j.journal_date, user.locale)}</span>
            </div>
            <span className="text-[12px] text-ink-2 font-mono">{j.reference || 'No reference'}</span>
          </div>
          <p className="text-[14px] font-medium">{j.narration}</p>
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th className="num">Debit</th>
                  <th className="num">Credit</th>
                </tr>
              </thead>
              <tbody>
                {j.lines.map((l: any) => (
                  <tr key={l.id}>
                    <td>
                      <span className="tabular font-medium">{l.account_code}</span> {l.account_name}
                    </td>
                    <td className="num">
                      <Money value={l.base_debit} />
                    </td>
                    <td className="num">
                      <Money value={l.base_credit} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[12px] text-ink-2">
            Prepared by {j.prepared_by_name}
            {j.approved_by_name ? `, approved by ${j.approved_by_name}` : ''}
            {j.posted_by_name ? `, posted by ${j.posted_by_name}` : ''}.
          </p>
          <div className="flex flex-wrap gap-2 pt-2 border-t border-line">
            <Link className="btn" href={`/accounts/journals/${j.id}`}>
              Full Journal Page
            </Link>
            {['DRAFT', 'REJECTED'].includes(j.status) && can('journal.create') && (
              <>
                <Link className="btn btn-primary" href={`/accounts/journals/${j.id}/edit`}>
                  Edit Draft
                </Link>
                <DeleteButton path={`/journals/${j.id}`} name="draft journal" invalidate={['journals', 'ledger']} onDeleted={onClose} />
              </>
            )}
            {j.status === 'POSTED' && !j.reversal_of_id && can('journal.reverse') && (
              <button className="btn btn-danger" onClick={() => setReversing(true)}>
                <RotateCcw size={14} className="me-1 inline" /> Reverse Entry
              </button>
            )}
          </div>
          {reversing && (
            <ConfirmDialog
              title="Reverse Journal Entry"
              confirmLabel="Post Reversal"
              danger
              pending={reverse.isPending}
              error={reverse.error}
              onCancel={() => setReversing(false)}
              onConfirm={() => reverse.mutate()}
            >
              <div className="space-y-3 pt-2">
                <p className="text-[13px] text-ink-2">
                  Reversing generates an exact reciprocal entry with inverted debits and credits, preserving full audit traceability.
                </p>
                <div>
                  <label className="block text-[12px] font-medium text-ink-2">Reversal Date</label>
                  <input
                    type="date"
                    required
                    className="field w-full mt-1"
                    value={reversalDate}
                    onChange={(e) => setReversalDate(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-ink-2">Reason for Reversal</label>
                  <input
                    required
                    placeholder="e.g. Inadvertent duplicate or accrual correction"
                    className="field w-full mt-1"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </div>
              </div>
            </ConfirmDialog>
          )}
        </div>
      )}
    </Drawer>
  );
}

function Ledger() {
  const { entity, period, user, can } = useWorkspace();
  const params = useSearchParams();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/accounts') });
  const [accountId, setAccountId] = useState(params.get('account') ?? '');
  const [from, setFrom] = useState(params.get('from') ?? period?.start_date ?? '');
  const [to, setTo] = useState(params.get('to') ?? period?.end_date ?? '');
  const [dimensionId, setDimensionId] = useState('');
  const dimensions = useQuery<any[]>({ queryKey: ['dimensions'], queryFn: () => api('/dimensions') });
  const [offset, setOffset] = useState(0);
  const [openJournal, setOpenJournal] = useState<string | null>(null);
  const [editingAccount, setEditingAccount] = useState<any | null | undefined>(undefined);

  // The ledger opens on the first account that moved in the selected period (from its trial balance), else on one that
  // holds postings at all, never on an unused account of the standard chart.
  const periodTb = useQuery<any>({
    queryKey: ['ledger-default-account', entity.id, period?.id],
    queryFn: () => api(`/reports/trial-balance?entityId=${entity.id}&periodId=${period!.id}`),
    enabled: Boolean(period && !params.get('account')),
  });
  useEffect(() => {
    if (accountId || !accounts.data?.length) return;
    if (period && !params.get('account') && periodTb.isPending) return;
    const moved = periodTb.data?.rows?.find((r: any) => Number(r.period_debit) || Number(r.period_credit));
    setAccountId(moved?.account_id ?? (accounts.data.find((a: any) => Number(a.has_postings)) ?? accounts.data[0]).id);
  }, [accounts.data, accountId, periodTb.data, periodTb.isPending]); // eslint-disable-line react-hooks/exhaustive-deps
  // A link may name the account by its code (account=1100) rather than its id: resolve it once the chart has loaded, so
  // the query never asks the server for an id that does not exist.
  useEffect(() => {
    if (!accountId || !accounts.data?.length || accounts.data.some((a: any) => a.id === accountId)) return;
    const byCode = accounts.data.find((a: any) => a.code === accountId);
    if (byCode) setAccountId(byCode.id);
  }, [accounts.data, accountId]);
  useEffect(() => setOffset(0), [accountId, from, to, dimensionId, entity.id]);

  const followed = useRef(period?.id);
  useEffect(() => {
    if (!period || followed.current === period.id) return;
    followed.current = period.id;
    setFrom(period.start_date);
    setTo(period.end_date);
  }, [period]);

  const query = useQuery<any>({
    queryKey: ['ledger', entity.id, accountId, from, to, dimensionId, offset],
    queryFn: ({ signal }) =>
      api(
        `/ledger?entityId=${entity.id}&accountId=${accountId}&from=${from}&to=${to}&limit=${LIMIT}&offset=${offset}${
          dimensionId ? `&dimensionId=${dimensionId}` : ''
        }`,
        { signal }
      ),
    // Waits for an account the chart knows, so a code from a link is resolved before the first request.
    enabled: Boolean(accountId && from && to && accounts.data
      && !(accounts.data.every((a: any) => a.id !== accountId) && accounts.data.some((a: any) => a.code === accountId))),
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  const currentAccount = accounts.data?.find((a: any) => a.id === accountId);

  const exportCsv = () =>
    downloadCsv(`ledger-${data.account.code}-${from}-${to}.csv`, [
      ['Date', 'Journal', 'Reference', 'Narration', 'Currency', 'Debit', 'Credit', 'Balance'],
      ...data.rows.map((r: any) => [
        r.journal_date,
        r.number,
        r.reference,
        r.narration,
        entity.functional_currency,
        r.base_debit,
        r.base_credit,
        r.balance,
      ]),
    ]);

  return (
    <>
      <PageHeader
        title="General Ledger"
        description="Posted ledger movements with continuous running balances, reversal tracking, and journal drilldown."
        actions={
          <>
            {can('journal.create') && (
              <Link className="btn btn-primary" href={`/accounts/journals/new?account=${accountId}`}>
                <Plus size={15} aria-hidden /> New Journal
              </Link>
            )}
            {data?.rows.length ? (
              <button className="btn" onClick={exportCsv}>
                <Download size={15} aria-hidden /> CSV
              </button>
            ) : null}
          </>
        }
      />
      <FinancialContext />
      <div className="no-print mb-3 flex flex-wrap items-end gap-2 text-[12px] text-ink-2">
        <label className="flex flex-col gap-1">
          Account
          <div className="flex items-center gap-1.5">
            <select className="field w-72" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.data?.map((a: any) => (
                <option key={a.id} value={a.id}>
                  {a.code} {a.name}
                </option>
              ))}
            </select>
            {currentAccount && can('accounts.manage') && (
              <button
                type="button"
                className="btn px-2.5 py-1 text-[12px]"
                onClick={() => setEditingAccount(currentAccount)}
                title="Edit this account"
              >
                <Edit2 size={13} className="inline me-1" /> Edit
              </button>
            )}
          </div>
        </label>
        <label className="flex flex-col gap-1">
          From
          <input type="date" className="field" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          To
          <input type="date" className="field" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        {Boolean(dimensions.data?.length) && (
          <label className="flex flex-col gap-1">
            Dimension
            <select className="field w-56" value={dimensionId} onChange={(e) => setDimensionId(e.target.value)}>
              <option value="">All</option>
              {dimensions.data?.map((d: any) => (
                <option key={d.id} value={d.id}>
                  {d.type_label}: {d.code} {d.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {data && (
          <>
            <div className="flex justify-between border-b border-line px-4 py-2 text-[13px]">
              <span className="text-ink-2">Opening balance at {formatDate(from, user.locale)} (debit positive)</span>
              <span className="font-semibold tabular">
                <Money value={data.opening_balance} />
              </span>
            </div>
            {data.rows.length === 0 ? (
              <EmptyState title="No posted movements in this range" />
            ) : (
              <div className="max-h-[62vh] overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Journal</th>
                      <th>Reference</th>
                      <th>Narration</th>
                      <th>Status</th>
                      <th className="num">Debit</th>
                      <th className="num">Credit</th>
                      <th className="num">Balance</th>
                      <th className="text-end">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r: any) => (
                      <tr key={r.id} className="hover:bg-subtle/40">
                        <td className="whitespace-nowrap">{formatDate(r.journal_date, user.locale)}</td>
                        <td className="whitespace-nowrap">
                          <button
                            className="tabular text-accent hover:underline font-medium"
                            onClick={() => setOpenJournal(r.journal_id)}
                          >
                            {r.number ?? 'Unnumbered'}
                          </button>
                        </td>
                        <td>{r.reference ?? '—'}</td>
                        <td>{r.narration}</td>
                        <td>
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="num">
                          {Number(r.base_debit) ? <Money value={r.base_debit} /> : <span className="text-ink-3">—</span>}
                        </td>
                        <td className="num">
                          {Number(r.base_credit) ? <Money value={r.base_credit} /> : <span className="text-ink-3">—</span>}
                        </td>
                        <td className="num font-semibold tabular">
                          <Money value={r.balance} />
                        </td>
                        <td className="whitespace-nowrap text-end">
                          <button
                            className="text-[12px] text-accent hover:underline font-medium"
                            onClick={() => setOpenJournal(r.journal_id)}
                          >
                            Inspect / Reverse
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination total={data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
          </>
        )}
      </Card>
      {openJournal && <JournalDrawer id={openJournal} onClose={() => setOpenJournal(null)} />}
      {editingAccount !== undefined && (
        <AccountFormDrawer account={editingAccount} onClose={() => setEditingAccount(undefined)} />
      )}
    </>
  );
}

export default function LedgerPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Ledger />
    </Suspense>
  );
}
