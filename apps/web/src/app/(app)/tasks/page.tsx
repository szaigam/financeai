'use client';

import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card, Drawer, EmptyState, ErrorState, Field, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const VIEWS = [{ id: 'assigned', label: 'Assigned to me' }, { id: 'created', label: 'Created by me' }, { id: 'all', label: 'Everything I can see' }];
const DUE = [{ id: 'open', label: 'Open' }, { id: 'today', label: 'Due today' }, { id: 'overdue', label: 'Overdue' }, { id: 'upcoming', label: 'Upcoming' }, { id: 'completed', label: 'Completed' }];
const PRIORITY_TONE: Record<string, string> = { URGENT: 'bg-negative-soft text-negative', HIGH: 'bg-warning-soft text-warning', NORMAL: 'bg-subtle text-ink-2', LOW: 'bg-subtle text-ink-3' };

function Segmented({ items, value, onChange, label }: { items: { id: string; label: string }[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex flex-wrap rounded-control border border-line bg-surface p-0.5">
      {items.map((i) => (
        <button key={i.id} role="tab" aria-selected={value === i.id} onClick={() => onChange(i.id)}
          className={`rounded-[5px] px-3 py-1 text-[13px] ${value === i.id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>{i.label}</button>
      ))}
    </div>
  );
}

function TaskForm({ options, initial, onSaved, submitLabel, path, method }: { options: any; initial: any; onSaved: (t: any) => void; submitLabel: string; path: string; method: 'POST' | 'PATCH' }) {
  const { entities } = useWorkspace();
  const [form, setForm] = useState(initial);
  const people = options.people.filter((p: any) => !form.entityId || p.all_entities || p.entity_ids.includes(form.entityId));
  const save = useMutation<any, Error>({
    mutationFn: () => api(path, { method, body: { ...form, assigneeId: form.assigneeId || null, dueDate: form.dueDate || null, entityId: form.entityId || null, link: form.link || null, description: form.description || null } }),
    onSuccess: onSaved,
  });
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="sm:col-span-2"><Field label="Title"><input required maxLength={200} className="field w-full" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field></div>
      <div className="sm:col-span-2"><Field label="Details"><textarea className="field h-24 w-full py-2" value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div>
      <Field label="Company">
        <select className="field w-full" value={form.entityId ?? ''} onChange={(e) => setForm({ ...form, entityId: e.target.value })}>
          <option value="">Not about one company</option>{entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </Field>
      <Field label="Assigned to">
        <select className="field w-full" value={form.assigneeId ?? ''} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
          <option value="">Nobody yet</option>{people.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="Priority">
        <select className="field w-full" value={form.priorityCode} onChange={(e) => setForm({ ...form, priorityCode: e.target.value })}>
          {options.priorities.map((p: any) => <option key={p.code} value={p.code}>{p.label}</option>)}
        </select>
      </Field>
      <Field label="Due"><input type="date" className="field w-full" value={form.dueDate ?? ''} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
      <div className="sm:col-span-2"><Field label="Related page" hint="Optional, for example /banking or a journal's address"><input className="field w-full" placeholder="/accounts/journals/…" value={form.link ?? ''} onChange={(e) => setForm({ ...form, link: e.target.value })} /></Field></div>
      <div className="sm:col-span-2 flex items-center gap-2"><button className="btn btn-primary" disabled={save.isPending}>{submitLabel}</button><FormError error={save.error} /></div>
    </form>
  );
}

function TaskDetail({ id, options, onChanged }: { id: string; options: any; onChanged: () => void }) {
  const { user } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any>({ queryKey: ['task', id], queryFn: () => api(`/tasks/${id}`) });
  const refresh = (t: any) => { client.setQueryData(['task', id], t); onChanged(); };
  const status = useMutation<any, Error, string>({ mutationFn: (statusCode) => api(`/tasks/${id}`, { method: 'PATCH', body: { statusCode } }), onSuccess: refresh });
  const [comment, setComment] = useState('');
  const addComment = useMutation<any, Error>({ mutationFn: () => api(`/tasks/${id}/comments`, { method: 'POST', body: { body: comment } }), onSuccess: (t) => { setComment(''); refresh(t); } });
  const [ref, setRef] = useState({ label: '', location: '' });
  const attach = useMutation<any, Error>({ mutationFn: () => api(`/tasks/${id}/attachments`, { method: 'POST', body: ref }), onSuccess: (t) => { setRef({ label: '', location: '' }); refresh(t); } });
  const detach = useMutation<any, Error, string>({ mutationFn: (aid) => api(`/tasks/${id}/attachments/${aid}`, { method: 'DELETE' }), onSuccess: refresh });
  const [editing, setEditing] = useState(false);
  const t = query.data;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!t) return <Skeleton rows={8} />;
  const mayEdit = t.created_by === user.id || t.assignee_id === user.id;
  const when = (d: string) => formatDate(d, user.locale, user.timeZone);
  return (
    <div className="space-y-5 text-[13px]">
      {editing ? (
        <TaskForm options={options} path={`/tasks/${id}`} method="PATCH" submitLabel="Save changes" onSaved={(r) => { setEditing(false); refresh(r); }}
          initial={{ title: t.title, description: t.description ?? '', entityId: t.entity_id ?? '', assigneeId: t.assignee_id ?? '', priorityCode: t.priority_code, dueDate: t.due_date ? String(t.due_date).slice(0, 10) : '', link: t.link ?? '' }} />
      ) : (
        <>
          <div>
            <p className="text-[16px] font-semibold">{t.title}</p>
            {t.description && <p className="mt-1 whitespace-pre-wrap text-ink-2">{t.description}</p>}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            <dt className="text-ink-2">Status</dt><dd>{t.status_label}</dd>
            <dt className="text-ink-2">Priority</dt><dd>{t.priority_label}</dd>
            <dt className="text-ink-2">Assigned to</dt><dd>{t.assignee_name ?? 'Nobody yet'}</dd>
            <dt className="text-ink-2">Due</dt><dd>{t.due_date ? formatDate(String(t.due_date).slice(0, 10), user.locale) : 'No date'}</dd>
            <dt className="text-ink-2">Company</dt><dd>{t.entity_name ?? '—'}</dd>
            <dt className="text-ink-2">Created by</dt><dd>{t.created_by_name}, {when(t.created_at)}</dd>
            {t.link && <><dt className="text-ink-2">Related page</dt><dd><Link className="text-accent hover:underline" href={t.link}>{t.link}</Link></dd></>}
          </dl>
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-1.5">Move to
              <select className="field" value={t.status_code} onChange={(e) => status.mutate(e.target.value)} disabled={status.isPending}>
                {options.statuses.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}
              </select>
            </label>
            {mayEdit && <button className="btn" onClick={() => setEditing(true)}>Edit</button>}
          </div>
          <FormError error={status.error} />
        </>
      )}
      <section>
        <h3 className="mb-2 font-semibold">Comments</h3>
        {t.comments.length ? <ul className="space-y-2">{t.comments.map((c: any) => (
          <li key={c.id} className="rounded-card bg-subtle p-3"><p className="whitespace-pre-wrap">{c.body}</p><p className="mt-1 text-[12px] text-ink-2">{c.author_name}, {when(c.created_at)}</p></li>
        ))}</ul> : <p className="text-ink-2">No comments yet.</p>}
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); addComment.mutate(); }}>
          <input className="field flex-1" placeholder="Add a comment" value={comment} onChange={(e) => setComment(e.target.value)} />
          <button className="btn" disabled={!comment.trim() || addComment.isPending}>Post</button>
        </form>
        <FormError error={addComment.error} />
      </section>
      <section>
        <h3 className="mb-1 font-semibold">Attachments</h3>
        <p className="mb-2 text-[12px] text-ink-2">File storage is not connected, so record where the document is kept, such as a SharePoint or drive path.</p>
        {t.attachments.map((a: any) => (
          <p key={a.id} className="flex items-start justify-between gap-2 border-b border-line py-1.5">
            <span>{a.label}<span className="block break-all text-[12px] text-ink-2">{a.location} · {a.added_by_name}</span></span>
            <button className="text-negative hover:underline" onClick={() => detach.mutate(a.id)}>Remove</button>
          </p>
        ))}
        <form className="mt-2 grid gap-2 sm:grid-cols-[1fr_1.5fr_auto]" onSubmit={(e) => { e.preventDefault(); attach.mutate(); }}>
          <input className="field" placeholder="Name" value={ref.label} onChange={(e) => setRef({ ...ref, label: e.target.value })} />
          <input className="field" placeholder="Where it is kept" value={ref.location} onChange={(e) => setRef({ ...ref, location: e.target.value })} />
          <button className="btn" disabled={!ref.label.trim() || !ref.location.trim() || attach.isPending}>Add</button>
        </form>
        <FormError error={attach.error ?? detach.error} />
      </section>
      <section>
        <h3 className="mb-2 font-semibold">History</h3>
        <ol className="space-y-1.5 border-s border-line ps-3">
          {t.history.map((h: any, i: number) => (
            <li key={i}>
              <span className="font-medium">{humanize(h.action.replace('task.', ''))}</span> by {h.actor_name}
              <span className="block text-[12px] text-ink-2">
                {when(h.created_at)}
                {h.detail && h.action === 'task.updated' ? ` · ${Object.keys(h.detail).join(', ')} changed` : ''}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/** Journal work waiting on the reader, kept from the original My Tasks screen. */
function JournalQueues() {
  const { entity, user, can } = useWorkspace();
  const queues = [
    { title: 'Journals awaiting your approval', status: 'PENDING_APPROVAL', show: can('journal.approve'), mine: false },
    { title: 'Approved journals ready to post', status: 'APPROVED', show: can('journal.post'), mine: false },
    { title: 'Your draft journals', status: 'DRAFT', show: can('journal.create'), mine: true },
    { title: 'Rejected journals to correct', status: 'REJECTED', show: can('journal.create'), mine: true },
  ].filter((q) => q.show);
  const results = useQueries({ queries: queues.map((q) => ({ queryKey: ['journals', entity.id, q.status, 'tasks'], queryFn: () => api(`/journals?entityId=${entity.id}&status=${q.status}&limit=50`) })) });
  if (!queues.length) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {queues.map((q, index) => {
        const result = results[index];
        const rows = (result.data?.rows ?? []).filter((r: any) => (q.mine ? r.created_by === user.id : r.created_by !== user.id || q.status === 'APPROVED'));
        return (
          <Card key={q.status} title={`${q.title}${result.data ? ` (${rows.length})` : ''}`}>
            {result.isPending && <Skeleton rows={2} />}
            {result.error && <ErrorState error={result.error} onRetry={() => result.refetch()} />}
            {result.data && rows.length === 0 && <p className="px-4 py-3 text-[13px] text-ink-2">Nothing here.</p>}
            {rows.length > 0 && (
              <div className="max-h-72 overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Date</th><th>Narration</th><th>Status</th><th className="num">{entity.functional_currency}</th></tr></thead>
                  <tbody>{rows.map((r: any) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap">{formatDate(r.journal_date, user.locale)}</td>
                      <td><Link className="text-accent hover:underline" href={`/accounts/journals/${r.id}`}>{r.narration}</Link><span className="block text-[12px] text-ink-2">{r.prepared_by}</span></td>
                      <td><StatusBadge status={r.status} /></td><td className="num"><Money value={r.total} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

export default function TasksPage() {
  const { user } = useWorkspace();
  const client = useQueryClient();
  const [view, setView] = useState('assigned');
  const [due, setDue] = useState('open');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => setOpen(new URLSearchParams(window.location.search).get('task')), []);
  const options = useQuery<any>({ queryKey: ['task-options'], queryFn: () => api('/tasks/options') });
  const summary = useQuery<any>({ queryKey: ['task-summary'], queryFn: () => api('/tasks/summary') });
  const list = useQuery<any[]>({ queryKey: ['tasks', view, due, q], queryFn: () => api(`/tasks?view=${view}&due=${due}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`) });
  const refresh = () => { for (const k of ['tasks', 'task-summary', 'notifications']) client.invalidateQueries({ queryKey: [k] }); };
  const s = summary.data;
  const tiles = [
    { label: 'Assigned to me, open', value: s?.assigned_open, onClick: () => { setView('assigned'); setDue('open'); } },
    { label: 'Due today', value: s?.due_today, onClick: () => { setView('assigned'); setDue('today'); } },
    { label: 'Overdue', value: s?.overdue, tone: s?.overdue ? 'text-negative' : '', onClick: () => { setView('assigned'); setDue('overdue'); } },
    { label: 'Created by me, open', value: s?.created_open, onClick: () => { setView('created'); setDue('open'); } },
  ];
  return (
    <>
      <PageHeader title="My Tasks" description="Work given to you and by you, with the journals waiting on your role."
        actions={<button className="btn btn-primary" onClick={() => setCreating(true)} disabled={!options.data}>New task</button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <button key={t.label} onClick={t.onClick} className="rounded-card border border-line bg-surface p-3.5 text-start hover:border-accent">
            <span className="text-[12px] text-ink-2">{t.label}</span>
            <span className={`mt-1 block text-[22px] font-semibold tabular ${t.tone ?? ''}`}>{t.value ?? '—'}</span>
          </button>
        ))}
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Segmented label="Whose tasks" items={VIEWS} value={view} onChange={setView} />
          <Segmented label="When" items={DUE} value={due} onChange={setDue} />
          <input aria-label="Search tasks" placeholder="Search tasks" className="field ms-auto w-56" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
        {!list.data && !list.error && <Skeleton rows={5} />}
        {list.data && (list.data.length ? (
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead><tr><th>Task</th><th>Priority</th><th>Status</th><th>Due</th><th>Assigned to</th><th>Company</th></tr></thead>
              <tbody>{list.data.map((t, idx) => (
                <tr key={t.id ? `${t.id}-${idx}` : `task-${idx}`} className="cursor-pointer hover:bg-subtle" onClick={() => setOpen(t.id)}>
                  <td className="font-medium">{t.title}{t.comments > 0 && <span className="ms-2 inline-flex items-center gap-0.5 text-[12px] font-normal text-ink-2"><MessageSquare size={12} aria-hidden />{t.comments}</span>}</td>
                  <td><span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${PRIORITY_TONE[t.priority_code] ?? PRIORITY_TONE.NORMAL}`}>{t.priority_label}</span></td>
                  <td>{t.status_label}</td>
                  <td className={t.overdue ? 'font-medium text-negative' : ''}>{t.due_date ? formatDate(String(t.due_date).slice(0, 10), user.locale) : '—'}{t.overdue ? ', overdue' : ''}</td>
                  <td>{t.assignee_name ?? '—'}</td><td>{t.entity_name ?? '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <EmptyState title="No tasks here">{due === 'open' && view === 'assigned' ? 'Nothing is waiting on you.' : 'Try another filter.'}</EmptyState>)}
      </Card>
      <h2 className="mb-2 mt-6 text-[15px] font-semibold">Journal work</h2>
      <JournalQueues />
      {creating && options.data && (
        <Drawer title="New task" onClose={() => setCreating(false)}>
          <TaskForm options={options.data} path="/tasks" method="POST" submitLabel="Create task" onSaved={(t) => { setCreating(false); refresh(); setOpen(t.id); }}
            initial={{ title: '', description: '', entityId: '', assigneeId: '', priorityCode: 'NORMAL', dueDate: '', link: '' }} />
        </Drawer>
      )}
      {open && options.data && <Drawer title="Task" onClose={() => setOpen(null)}><TaskDetail id={open} options={options.data} onChanged={refresh} /></Drawer>}
    </>
  );
}
