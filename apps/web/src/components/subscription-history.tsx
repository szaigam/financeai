'use client';

import { formatDate } from '@/lib/api';

export interface SubscriptionEvent {
  id: string; event_code: string; label: string; description: string; from_status: string | null; to_status: string | null;
  from_plan: string | null; to_plan: string | null; source: string; actor_name: string; detail: Record<string, any> | null; occurred_at: string;
}

const DATE_FIELDS: Record<string, string> = { trial_ends_on: 'Trial ends', renews_on: 'Renews', grace_ends_on: 'Grace ends', cancel_at: 'Cancels' };

/** What changed in one event, read only from the event itself. */
function changes(e: SubscriptionEvent, locale: string) {
  const out: string[] = [];
  if (e.from_status && e.from_status !== e.to_status) out.push(`Status ${e.from_status} → ${e.to_status}`);
  if (e.from_plan && e.from_plan !== e.to_plan) out.push(`Plan ${e.from_plan} → ${e.to_plan}`);
  if (!e.from_status && e.to_status) out.push(`${e.to_status} on ${e.to_plan}`);
  for (const [key, label] of Object.entries(DATE_FIELDS)) {
    const d = e.detail?.[key];
    if (d && typeof d === 'object') out.push(`${label} ${formatDate(d.from, locale)} → ${formatDate(d.to, locale)}`);
  }
  return out;
}

/** The append-only history of a subscription: every status, plan and date change, who made it and from where. */
export function SubscriptionTimeline({ events, locale = 'en' }: { events: SubscriptionEvent[]; locale?: string }) {
  if (!events.length) return <p className="p-4 text-[13px] text-ink-2">No changes recorded yet.</p>;
  return (
    <ol className="divide-y divide-slate-100">
      {events.map((e) => (
        <li key={e.id} className="grid gap-0.5 px-4 py-2.5 text-[13px] sm:grid-cols-[10rem_1fr]">
          <time className="tabular text-ink-2" dateTime={e.occurred_at}>{formatDate(e.occurred_at, locale)}</time>
          <div className="min-w-0">
            <p className="font-medium text-slate-900" title={e.description}>{e.label}</p>
            {changes(e, locale).length > 0 && <p className="text-ink-2">{changes(e, locale).join(' · ')}</p>}
            <p className="text-[11px] text-ink-2">{e.actor_name} · {e.source.toLowerCase()}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
