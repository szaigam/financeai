'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, PageHeader, Pagination, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const LIMIT = 50;

export default function AuditPage() {
  const { user } = useWorkspace();
  const [offset, setOffset] = useState(0);
  const query = useQuery<any>({
    queryKey: ['audit', offset],
    queryFn: ({ signal }) => api(`/audit?limit=${LIMIT}&offset=${offset}`, { signal }),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader title="Security & Audit" description="Append-only record of every financial action in this organisation." />
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.rows.length === 0 && <EmptyState title="No activity recorded yet" />}
        {query.data?.rows.length > 0 && (
          <div className="max-h-[72vh] overflow-auto">
            <table className="fin-table">
              <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
              <tbody>
                {query.data.rows.map((r: any) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">{formatDate(r.created_at, user.locale, user.timeZone)}</td>
                    <td className="whitespace-nowrap">{r.actor_name}</td>
                    <td className="whitespace-nowrap font-medium">{r.action}</td>
                    <td className="break-all text-[12px] text-ink-2">{r.detail ?? '—'}</td>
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
