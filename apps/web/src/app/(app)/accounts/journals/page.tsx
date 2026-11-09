'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card, EmptyState, ErrorState, Money, PageHeader, Pagination, Skeleton, StatusBadge } from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { api, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const LIMIT = 25;
const STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'REJECTED', 'REVERSED'];

export default function JournalsPage() {
  const { entity, user, can } = useWorkspace();
  const [status, setStatus] = useState('');
  // ?status=PENDING_APPROVAL opens the list already filtered, so overviews can link straight to what is waiting.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('status');
    if (wanted && STATUSES.includes(wanted)) setStatus(wanted);
  }, []);
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [status, entity.id]);
  const query = useQuery<any>({
    queryKey: ['journals', entity.id, status, offset],
    queryFn: ({ signal }) => api(`/journals?entityId=${entity.id}&limit=${LIMIT}&offset=${offset}${status ? `&status=${status}` : ''}`, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Journal Entries"
        description={`${entity.name}. Amounts in ${entity.functional_currency}.`}
        actions={<>
          <select className="field" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
          {can('journal.create') && <Link className="btn btn-primary" href="/accounts/journals/new"><Plus size={15} aria-hidden /> New journal</Link>}
        </>}
      />
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.rows.length === 0 && <EmptyState title="No journals match">Change the status filter, or create a journal.</EmptyState>}
        {query.data?.rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Number</th><th>Date</th><th>Narration</th><th>Prepared by</th><th>Status</th><th className="num">Amount</th><th className="text-end">Actions</th></tr></thead>
              <tbody>
                {query.data.rows.map((r: any) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap"><Link className="tabular text-accent hover:underline" href={`/accounts/journals/${r.id}`}>{r.number ?? 'Unnumbered'}</Link></td>
                    <td className="whitespace-nowrap">{formatDate(r.journal_date, user.locale)}</td>
                    <td>{r.narration}</td>
                    <td className="whitespace-nowrap">{r.prepared_by}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="num"><Money value={r.total} /></td>
                    <td className="space-x-3 whitespace-nowrap text-end">
                      {['DRAFT', 'REJECTED'].includes(r.status) && (
                        <>
                          <Link className="text-accent hover:underline font-medium" href={`/accounts/journals/${r.id}/edit`}>Edit</Link>
                          <DeleteButton path={`/journals/${r.id}`} name="draft journal" invalidate={['journals']} />
                        </>
                      )}
                      {r.status === 'POSTED' && (
                        <Link className="text-negative hover:underline font-medium" href={`/accounts/journals/${r.id}`}>Reverse</Link>
                      )}
                      <Link className="text-ink-2 hover:text-ink hover:underline" href={`/accounts/journals/${r.id}`}>View</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {query.data && <Pagination total={query.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />}
      </Card>
    </>
  );
}
