'use client';

import { op, Section, TableState, useAct, useData } from './shared';

/** Enquiries sent from the public website's contact form, newest first, with whether staff were emailed. */
export function WebsiteEnquiries() {
  const list = useData<any[]>('enquiries', '/enquiries');
  const setStatus = useAct((x: { id: string; status: string }) => op(`/enquiries/${x.id}`, 'PATCH', { status: x.status }));
  return (
    <Section title="Website enquiries">
      <p className="px-4 pt-3 text-[13px] text-ink-2">From the contact form on the public site. &ldquo;Emailed&rdquo; shows whether a copy reached the inbox set in Platform settings (contact_inbox_email).</p>
      <TableState query={list} empty="No enquiries yet." />
      {Boolean(list.data?.length) && (
        <div className="overflow-auto">
          <table className="fin-table">
            <thead><tr><th>Received</th><th>Type</th><th>From</th><th>Subject and message</th><th>Emailed</th><th>Status</th></tr></thead>
            <tbody>
              {list.data!.map((q) => (
                <tr key={q.id}>
                  <td className="whitespace-nowrap text-[12px]">{String(q.created_at).slice(0, 16).replace('T', ' ')}</td>
                  <td>{q.type_label}</td>
                  <td><div className="font-medium">{q.name}</div><a className="text-[12px] text-accent" href={`mailto:${q.email}`}>{q.email}</a>{q.company && <div className="text-[12px] text-ink-2">{q.company}</div>}</td>
                  <td className="max-w-md"><div className="font-medium">{q.subject}</div><p className="whitespace-pre-wrap text-[12px] text-ink-2">{q.message}</p></td>
                  <td className="text-[12px]">{q.notification_status === 'SENT' ? 'Yes' : q.notification_status === 'NOT_CONFIGURED' ? 'No inbox set' : q.notification_status}</td>
                  <td>
                    <select className="field text-[12px]" value={q.status} onChange={(e) => setStatus.mutate({ id: q.id, status: e.target.value })} aria-label={`Status of ${q.subject}`}>
                      <option value="NEW">New</option><option value="RESPONDED">Responded</option><option value="CLOSED">Closed</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
