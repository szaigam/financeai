'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckSquare, Cog, Gauge, LifeBuoy, Plug, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** The categories notifications are filed under. Security has none yet: sign-in alerts are not generated. */
const CATEGORIES = [
  { id: 'APPROVAL', label: 'Approvals', icon: ShieldCheck },
  { id: 'TASK', label: 'Tasks', icon: CheckSquare },
  { id: 'INTEGRATION', label: 'Integrations', icon: Plug },
  { id: 'AUTOMATION', label: 'Automation', icon: Cog },
  { id: 'BILLING', label: 'Usage and billing', icon: Gauge },
  { id: 'SYSTEM', label: 'Support and system', icon: LifeBuoy },
];

export default function NotificationsPage() {
  const { user } = useWorkspace();
  const client = useQueryClient();
  const [category, setCategory] = useState<string | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const data = useQuery<any>({ queryKey: ['notifications'], queryFn: () => api('/workspace/notifications') });
  const read = useMutation({ mutationFn: (keys: string[]) => api('/workspace/notifications/read', { method: 'POST', body: { keys } }), onSuccess: () => client.invalidateQueries({ queryKey: ['notifications'] }) });
  const all: any[] = data.data?.items ?? [];
  const items = all.filter((i) => (!category || i.category === category) && (!unreadOnly || !i.read));
  const unread = items.filter((i) => !i.read).map((i) => i.key);
  const count = (id: string) => all.filter((i) => i.category === id && !i.read).length;
  return (
    <>
      <PageHeader title="Notifications" description="What needs your attention: approvals, tasks, failed syncs, exceptions and support replies."
        actions={<>
          {unread.length > 0 && <button className="btn" onClick={() => read.mutate(unread.slice(0, 200))}>Mark {category ? 'these' : 'all'} read</button>}
          <Link className="btn" href="/account">Preferences</Link>
        </>} />
      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        <Card className="self-start">
          <nav aria-label="Categories" className="p-2 text-[13px]">
            <button onClick={() => setCategory(null)} className={`flex w-full justify-between rounded-[5px] px-2 py-1.5 ${!category ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-subtle'}`}>
              All <span className="tabular">{all.filter((i) => !i.read).length || ''}</span>
            </button>
            {CATEGORIES.map((c) => (
              <button key={c.id} onClick={() => setCategory(c.id)} className={`flex w-full items-center gap-2 rounded-[5px] px-2 py-1.5 ${category === c.id ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-subtle'}`}>
                <c.icon size={14} aria-hidden /> <span className="flex-1 text-start">{c.label}</span> <span className="tabular">{count(c.id) || ''}</span>
              </button>
            ))}
            <label className="mt-2 flex items-center gap-2 border-t border-line px-2 pt-2"><input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /> Unread only</label>
          </nav>
        </Card>
        <Card>
          {data.error ? <ErrorState error={data.error} onRetry={() => data.refetch()} /> : !data.data ? <Skeleton rows={6} /> : items.length ? (
            <ul className="divide-y divide-line text-[13px]">
              {items.map((i) => {
                const Icon = CATEGORIES.find((c) => c.id === i.category)?.icon ?? AlertTriangle;
                return (
                  <li key={i.key} className={i.read ? 'text-ink-2' : ''}>
                    <Link href={i.link} onClick={() => { if (!i.read) read.mutate([i.key]); }} className="flex items-start gap-3 px-4 py-2.5 hover:bg-subtle">
                      <Icon size={15} className={`mt-0.5 shrink-0 ${i.read ? 'text-ink-3' : 'text-accent'}`} aria-hidden />
                      <span className="flex-1">
                        <span className={i.read ? '' : 'font-medium'}>{i.topic}</span>{i.title ? `: ${i.title}` : ''}
                        <span className="block text-[12px] text-ink-2">{formatDate(i.at, user.locale, user.timeZone)}</span>
                      </span>
                      {!i.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-label="Unread" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <EmptyState title={all.length ? 'Nothing in this view' : 'You are up to date'} />}
        </Card>
      </div>
    </>
  );
}
