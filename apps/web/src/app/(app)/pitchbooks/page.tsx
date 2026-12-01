'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function PitchbooksPage() {
  const { entity, period, periods, can, user } = useWorkspace();
  const router = useRouter();
  const client = useQueryClient();
  const list = useQuery<any[]>({ queryKey: ['pitchbooks', entity.id], queryFn: () => api(`/pitchbooks?entityId=${entity.id}`) });
  const deals = useQuery<any[]>({ queryKey: ['deals', entity.id], queryFn: () => api(`/deals?entityId=${entity.id}`) });
  const [form, setForm] = useState({ title: '', preparedFor: '', periodId: period?.id ?? '', dealId: '' });
  const create = useMutation<any>({
    mutationFn: () => api('/pitchbooks', { method: 'POST', body: { ...form, entityId: entity.id, periodId: form.periodId || period?.id, dealId: form.dealId || null, preparedFor: form.preparedFor || null } }),
    onSuccess: (r) => { client.invalidateQueries({ queryKey: ['pitchbooks'] }); router.push(`/pitchbooks/${r.id}`); },
  });
  return (
    <>
      <PageHeader title="Pitchbooks" description="Client presentations assembled from this company's figures, valuations and deal. A final pitchbook keeps the figures it was approved with." />
      <FinancialContext />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Pitchbooks">
          {list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data ? <Skeleton rows={4} /> : list.data.length ? (
            <table className="fin-table">
              <thead><tr><th>Title</th><th>For</th><th>Figures at</th><th>Deal</th><th>Status</th><th>Updated</th></tr></thead>
              <tbody>{list.data.map((b) => <tr key={b.id}><td><button className="text-start text-accent hover:underline" onClick={() => router.push(`/pitchbooks/${b.id}`)}>{b.title}</button></td><td>{b.prepared_for ?? '—'}</td><td>{b.period}</td><td>{b.deal ?? '—'}</td><td><StatusBadge status={b.status} /></td><td>{formatDate(b.updated_at, user.locale, user.timeZone)}</td></tr>)}</tbody>
            </table>
          ) : (
            <EmptyState title="No pitchbooks yet" requires="deals.manage">
              A pitchbook assembles a client presentation from {entity.name}&apos;s posted figures for the period chosen: company profile,
              historical financials, the saved valuations (football field, DCF, comparables, precedents) and, when linked, the deal. Once approved
              as final it keeps the figures it was approved with.
              <span className="mt-3 flex flex-wrap justify-center gap-2">
                <a href="/investment-banking/valuation" className="btn btn-sm">Review the valuation first</a>
              </span>
            </EmptyState>
          )}
        </Card>
        {can('deals.manage') && (
          <Card title="New pitchbook">
            <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
              <Field label="Title"><input required className="field w-full" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
              <Field label="Prepared for (optional)"><input className="field w-full" value={form.preparedFor} onChange={(e) => setForm({ ...form, preparedFor: e.target.value })} /></Field>
              <Field label="Figures at the end of"><select required className="field w-full" value={form.periodId || period?.id || ''} onChange={(e) => setForm({ ...form, periodId: e.target.value })}>{periods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              <Field label="Deal (optional)"><select className="field w-full" value={form.dealId} onChange={(e) => setForm({ ...form, dealId: e.target.value })}><option value="">None</option>{deals.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
              <FormError error={create.error} />
              <button className="btn btn-primary justify-center" disabled={create.isPending}>Create</button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
