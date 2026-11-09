'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Line { accountId: string; debit: string; credit: string }
const blank: Line = { accountId: '', debit: '', credit: '' };

export default function RecurringJournalsPage() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const templates = useQuery<any[]>({ queryKey: ['recurring', entity.id], queryFn: () => api(`/assurance/recurring?entityId=${entity.id}`) });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const options = useQuery<any>({ queryKey: ['assurance-obligations', entity.id], queryFn: () => api(`/assurance/obligations?entityId=${entity.id}`) });
  const empty = { name: '', narration: '', frequencyCode: '', nextRunOn: '', endsOn: '' };
  const [form, setForm] = useState(empty);
  const [lines, setLines] = useState<Line[]>([blank, blank]);
  const refresh = () => client.invalidateQueries({ queryKey: ['recurring'] });
  const add = useMutation({
    mutationFn: () => api('/assurance/recurring', {
      method: 'POST',
      body: { ...form, entityId: entity.id, endsOn: form.endsOn || null, lines: lines.map((l) => ({ accountId: l.accountId, ...(l.debit ? { debit: l.debit } : {}), ...(l.credit ? { credit: l.credit } : {}) })) },
    }),
    onSuccess: () => { setForm(empty); setLines([blank, blank]); refresh(); },
  });
  const run = useMutation<any, Error, string>({ mutationFn: (id) => api(`/assurance/recurring/${id}/run`, { method: 'POST', body: {} }), onSuccess: refresh });
  const stop = useMutation({ mutationFn: (id: string) => api(`/assurance/recurring/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const manage = can('compliance.manage');
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <>
      <PageHeader title="Recurring journals" description="Each run creates a journal for a second person to approve, under the normal rules." />
      <FinancialContext />
      <div className="space-y-4">
        <Card title="Schedules">
          {templates.error ? <ErrorState error={templates.error} onRetry={() => templates.refetch()} /> : !templates.data ? <Skeleton rows={4} /> : templates.data.length ? (
            <table className="fin-table">
              <thead><tr><th>Name</th><th>Frequency</th><th>Next run</th><th>Ends</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{templates.data.map((t, idx) => <tr key={t.id ? `${t.id}-${idx}` : `tpl-${idx}`}><td>{t.name}<span className="block text-[12px] text-ink-2">{t.narration}</span></td><td>{t.frequency}</td><td>{t.next_run_on}</td><td>{t.ends_on ?? '—'}</td><td>{t.is_active ? 'Active' : 'Stopped'}</td>
                <td className="space-x-2 whitespace-nowrap text-end">{manage && t.is_active && <><button className="text-accent hover:underline" onClick={() => run.mutate(t.id)}>Run now</button><button className="text-accent hover:underline" onClick={() => stop.mutate(t.id)}>Stop</button></>}</td></tr>)}</tbody>
            </table>
          ) : <EmptyState title="No recurring journals yet" />}
          <FormError error={run.error ?? stop.error} />
          {run.data && <p role="status" className="px-4 pb-3 text-[13px]">Journal created for approval. <Link className="text-accent hover:underline" href={`/accounts/journals/${run.data.journal_id}`}>Open it</Link>.</p>}
        </Card>
        {manage && (
          <Card title="New schedule">
            <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Name"><input required className="field w-full" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                <Field label="Narration"><input required className="field w-full" value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
                <Field label="Frequency"><select required className="field w-full" value={form.frequencyCode} onChange={(e) => setForm({ ...form, frequencyCode: e.target.value })}><option value="">Choose…</option>{options.data?.frequencies.map((f: any) => <option key={f.code} value={f.code}>{f.label}</option>)}</select></Field>
                <Field label="First run"><input required type="date" className="field w-full" value={form.nextRunOn} onChange={(e) => setForm({ ...form, nextRunOn: e.target.value })} /></Field>
                <Field label="Ends (optional)"><input type="date" className="field w-full" value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} /></Field>
              </div>
              <table className="w-full text-[13px]">
                <thead><tr className="text-ink-2"><th className="text-start font-normal">Account</th><th className="text-end font-normal">Debit</th><th className="text-end font-normal">Credit</th><th><span className="sr-only">Remove</span></th></tr></thead>
                <tbody>{lines.map((l, i) => (
                  <tr key={i}>
                    <td className="py-0.5 pe-1"><select required aria-label={`Account ${i + 1}`} className="field w-full" value={l.accountId} onChange={(e) => setLine(i, { accountId: e.target.value })}><option value="">Choose…</option>{accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></td>
                    <td className="py-0.5 pe-1"><input aria-label={`Debit ${i + 1}`} inputMode="decimal" className="field w-full text-end" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value })} /></td>
                    <td className="py-0.5 pe-1"><input aria-label={`Credit ${i + 1}`} inputMode="decimal" className="field w-full text-end" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value })} /></td>
                    <td><button type="button" aria-label={`Remove line ${i + 1}`} className="p-1 text-ink-3 hover:text-negative" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={14} aria-hidden /></button></td>
                  </tr>
                ))}</tbody>
              </table>
              <div className="flex gap-2"><button type="button" className="btn" onClick={() => setLines([...lines, blank])}><Plus size={14} aria-hidden /> Add a line</button><button className="btn btn-primary">Save schedule</button></div>
              <FormError error={add.error} />
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
