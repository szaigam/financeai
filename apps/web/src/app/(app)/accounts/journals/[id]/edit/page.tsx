'use client';

import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { JournalEditor } from '@/components/journal-editor';
import { ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';

const plain = (value: string) => (Number(value) === 0 ? '' : value);

export default function EditJournalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const query = useQuery({ queryKey: ['journal', id], queryFn: () => api(`/journals/${id}`) });
  const j = query.data;
  return (
    <>
      <PageHeader title="Edit journal" />
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} />}
      {j && (
        <JournalEditor
          initial={{
            id: j.id, journalDate: j.journal_date, reference: j.reference ?? '', narration: j.narration,
            lines: j.lines.map((l: any) => ({
              accountId: l.account_id, description: l.description ?? '', currency: l.txn_currency,
              debit: plain(l.txn_debit), credit: plain(l.txn_credit), exchangeRate: String(Number(l.exchange_rate)),
              dimensionIds: l.dimensions.map((d: any) => d.id),
            })),
          }}
        />
      )}
    </>
  );
}
