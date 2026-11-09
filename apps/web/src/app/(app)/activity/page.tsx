'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const PAGE = 50;

/** What an action did, in words: "journal.posted" reads as "Posted", with the record type alongside. */
const describe = (action: string) => humanize(action.split('.').slice(1).join(' ') || action);

export default function ActivityPage() {
  const { user, can } = useWorkspace();
  const [type, setType] = useState('');
  const [actorId, setActorId] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const filters = `${type ? `&type=${encodeURIComponent(type)}` : ''}${actorId ? `&actorId=${actorId}` : ''}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`;
  const data = useInfiniteQuery({
    queryKey: ['activity', type, actorId, q],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api(`/workspace/activity?facets=1&limit=${PAGE}${filters}${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (last: any) => (last.rows.length === PAGE ? last.rows[last.rows.length - 1].seq : undefined),
  });
  const first = data.data?.pages[0];
  const rows = useMemo(() => data.data?.pages.flatMap((p: any) => p.rows) ?? [], [data.data]);
  const days = useMemo(() => {
    const groups = new Map<string, any[]>();
    for (const r of rows) {
      const day = String(r.created_at).slice(0, 10);
      groups.set(day, [...(groups.get(day) ?? []), r]);
    }
    return [...groups.entries()];
  }, [rows]);
  return (
    <>
      <PageHeader title="Recent Activity" description={can('audit.read') ? 'Everything done across your organisation, newest first.' : 'Everything you have done, newest first.'} />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <select aria-label="Record type" className="field" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Every record type</option>{first?.types?.map((t: string) => <option key={t} value={t}>{humanize(t)}</option>)}
          </select>
          {first?.scope === 'organisation' && (
            <select aria-label="Person" className="field" value={actorId} onChange={(e) => setActorId(e.target.value)}>
              <option value="">Everyone</option>{first.people.map((p: any) => <option key={p.actor_id} value={p.actor_id}>{p.actor_name}</option>)}
            </select>
          )}
          <input aria-label="Search activity" placeholder="Search actions and details" className="field w-64" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {data.error && <ErrorState error={data.error} onRetry={() => data.refetch()} />}
        {data.isPending && <Skeleton rows={8} />}
        {data.data && (rows.length ? (
          <div className="p-4">
            {days.map(([day, items]) => (
              <section key={day} className="mb-5 last:mb-0">
                <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-3">{formatDate(day, user.locale)}</h2>
                <ol className="space-y-0 border-s border-line">
                  {items.map((a: any) => (
                    <li key={a.seq} className="relative ps-4">
                      <span className="absolute -start-[4.5px] top-2.5 size-2 rounded-full bg-accent" aria-hidden />
                      <button className="w-full rounded-[5px] px-2 py-1.5 text-start text-[13px] hover:bg-subtle" onClick={() => setOpen(open === a.seq ? null : a.seq)} aria-expanded={open === a.seq}>
                        <span className="font-medium">{a.actor_name}</span> · {describe(a.action)} <span className="text-ink-2">{humanize(a.subject_type)}</span>
                        <span className="block text-[12px] text-ink-2">{formatDate(a.created_at, user.locale, user.timeZone)}</span>
                      </button>
                      {open === a.seq && (
                        <pre className="mx-2 mb-2 overflow-x-auto rounded-card bg-subtle p-2 text-[12px]">{a.detail ? JSON.stringify(JSON.parse(a.detail), null, 2) : 'No further detail recorded.'}{`\nRecord ${a.subject_id}`}</pre>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
            {data.hasNextPage && <button className="btn" disabled={data.isFetchingNextPage} onClick={() => data.fetchNextPage()}>{data.isFetchingNextPage ? 'Loading…' : 'Show older'}</button>}
          </div>
        ) : <EmptyState title="Nothing matches" />)}
      </Card>
    </>
  );
}
