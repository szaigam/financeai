'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function OperationalRiskPage() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const events = useQuery<any[]>({ queryKey: ['risk-events', entity.id], queryFn: () => api(`/risk/events?entityId=${entity.id}`) });
  const empty = { title: '', occurredOn: new Date().toISOString().slice(0, 10), estimatedLoss: '', actionTaken: '' };
  const [form, setForm] = useState(empty);
  const refresh = () => client.invalidateQueries({ queryKey: ['risk-events'] });
  const add = useMutation({ mutationFn: () => api('/risk/events', { method: 'POST', body: { ...form, entityId: entity.id, estimatedLoss: form.estimatedLoss || null, actionTaken: form.actionTaken || null } }), onSuccess: () => { setForm(empty); refresh(); } });
  const close = useMutation({ mutationFn: (id: string) => api(`/risk/events/${id}/close`, { method: 'POST', body: {} }), onSuccess: refresh });
  const manage = can('risk.manage');
  return (
    <>
      <PageHeader title="Operational risk" description="Events and estimated losses recorded by your team." />
      <FinancialContext note="Manual entry" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Events">
          {events.error ? <ErrorState error={events.error} onRetry={() => events.refetch()} /> : !events.data ? <Skeleton rows={5} /> : events.data.length ? (
            <table className="fin-table">
              <thead><tr><th>Event</th><th>Date</th><th className="num">Estimated loss</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
              <tbody>{events.data.map((e) => <tr key={e.id}><td>{e.title}{e.action_taken && <span className="block text-[12px] text-ink-2">{e.action_taken}</span>}</td><td>{e.occurred_on}</td><td className="num">{e.estimated_loss === null ? '—' : <Money value={e.estimated_loss} />}</td><td>{e.is_open ? 'Open' : 'Closed'}</td><td className="text-end">{manage && e.is_open && <button className="text-accent hover:underline" onClick={() => close.mutate(e.id)}>Close</button>}</td></tr>)}</tbody>
            </table>
          ) : <EmptyState title="No events recorded" />}
          <FormError error={close.error} />
        </Card>
        {manage && (
          <Card title="Record an event">
            <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
              <Field label="What happened"><input required className="field w-full" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
              <Field label="Date"><input required type="date" className="field w-full" value={form.occurredOn} onChange={(e) => setForm({ ...form, occurredOn: e.target.value })} /></Field>
              <Field label="Estimated loss (optional)"><input inputMode="decimal" className="field w-full text-end" value={form.estimatedLoss} onChange={(e) => setForm({ ...form, estimatedLoss: e.target.value })} /></Field>
              <Field label="Action taken (optional)"><textarea className="field min-h-16 w-full" value={form.actionTaken} onChange={(e) => setForm({ ...form, actionTaken: e.target.value })} /></Field>
              <FormError error={add.error} />
              <button className="btn btn-primary justify-center">Record</button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
