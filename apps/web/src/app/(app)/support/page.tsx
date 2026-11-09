'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function Ticket({ id, onBack }: { id: string; onBack: () => void }) {
  const { user } = useWorkspace();
  const client = useQueryClient();
  const ticket = useQuery({ queryKey: ['support', id], queryFn: () => api(`/org/support/${id}`) });
  const [body, setBody] = useState('');
  const refresh = () => { client.invalidateQueries({ queryKey: ['support'] }); client.invalidateQueries({ queryKey: ['org-status'] }); };
  const reply = useMutation({ mutationFn: () => api(`/org/support/${id}/reply`, { method: 'POST', body: { body } }), onSuccess: () => { setBody(''); refresh(); } });
  const close = useMutation({ mutationFn: () => api(`/org/support/${id}/close`, { method: 'POST', body: {} }), onSuccess: refresh });
  if (ticket.error) return <ErrorState error={ticket.error} onRetry={() => ticket.refetch()} />;
  if (!ticket.data) return <Skeleton rows={5} />;
  const data = ticket.data;
  return (
    <Card title={data.subject} actions={<button className="text-[13px] text-accent hover:underline" onClick={onBack}>All requests</button>}>
      <ol className="grid gap-2 p-4 text-[13px]">
        {data.messages.map((m: any) => (
          <li key={m.id} className={`rounded-card p-3 ${m.author_kind === 'OPERATOR' ? 'bg-accent-soft' : 'bg-subtle'}`}>
            <p className="font-medium">{m.author_kind === 'OPERATOR' ? `${m.author_name}, FinanceAI support` : m.author_name} <span className="font-normal text-ink-2">{formatDate(m.created_at, user.locale, user.timeZone)}</span></p>
            <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ol>
      {data.status === 'CLOSED' ? <p className="p-4 pt-0 text-[13px] text-ink-2">This request is closed.</p> : (
        <div className="grid gap-2 p-4 pt-0">
          <Field label="Reply"><textarea className="field min-h-24 w-full" value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} /></Field>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={!body.trim() || reply.isPending} onClick={() => reply.mutate()}>Send</button>
            <button className="btn" onClick={() => close.mutate()}>Close request</button>
          </div>
          <FormError error={reply.error ?? close.error} />
        </div>
      )}
    </Card>
  );
}

export default function SupportPage() {
  const { user } = useWorkspace();
  const client = useQueryClient();
  const list = useQuery({ queryKey: ['support'], queryFn: () => api('/org/support') });
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState({ subject: '', categoryCode: '', body: '' });
  const create = useMutation({
    mutationFn: () => api('/org/support', { method: 'POST', body: form }),
    onSuccess: (r) => { setForm({ subject: '', categoryCode: '', body: '' }); client.invalidateQueries({ queryKey: ['support'] }); setOpen(r.id); },
  });
  return (
    <>
      <PageHeader title="Support" description="Ask the FinanceAI platform team for help. They can see your request and your plan, not your ledger, so describe what you need here." />
      {open ? <Ticket id={open} onBack={() => setOpen(null)} /> : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Card title="Your requests">
            {list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data ? <Skeleton rows={4} /> : list.data.tickets.length ? (
              <table className="fin-table">
                <thead><tr><th>Subject</th><th>Category</th><th>From</th><th>Status</th><th>Updated</th></tr></thead>
                <tbody>
                  {list.data.tickets.map((t: any, idx: number) => (
                    <tr key={t.id ? `${t.id}-${idx}` : `ticket-${idx}`}>
                      <td><button className="text-start text-accent hover:underline" onClick={() => setOpen(t.id)}>{t.subject}</button></td>
                      <td>{t.category}</td><td>{t.opened_by_name}</td><td>{t.status_label ?? t.status}</td><td className="tabular">{formatDate(t.updated_at, user.locale, user.timeZone)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <EmptyState title="No requests yet">Raise one here when you need help.</EmptyState>}
          </Card>
          <Card title="New request">
            <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
              <Field label="Subject"><input className="field w-full" required maxLength={160} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field>
              <Field label="Category">
                <select className="field w-full" required value={form.categoryCode} onChange={(e) => setForm({ ...form, categoryCode: e.target.value })}>
                  <option value="">Choose…</option>{list.data?.categories.map((c: any) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
              </Field>
              <Field label="What do you need?"><textarea className="field min-h-28 w-full" required maxLength={4000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
              <FormError error={create.error} />
              <button className="btn btn-primary justify-center" disabled={create.isPending}>Send to support</button>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
