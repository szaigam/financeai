'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function Calendar() {
  const { entity, period, can, jurisdictions } = useWorkspace();
  const regulatory = useSearchParams().get('view') === 'regulatory';
  const client = useQueryClient();
  const data = useQuery<any>({ queryKey: ['assurance-obligations', entity.id], queryFn: () => api(`/assurance/obligations?entityId=${entity.id}`) });
  const scheduleIii = useQuery<any>({
    queryKey: ['schedule-iii', entity.id, period?.id],
    enabled: Boolean(regulatory && period?.id),
    queryFn: () => api(`/assurance/schedule-iii?entityId=${entity.id}&periodId=${period!.id}`),
  });
  const sch = scheduleIii.data;
  const today = new Date().toISOString().slice(0, 10);
  const empty = { title: '', jurisdictionCode: entity.jurisdiction_code, authority: '', frequencyCode: '', nextDueOn: '', ownerName: '' };
  const [form, setForm] = useState(empty);
  const refresh = () => client.invalidateQueries({ queryKey: ['assurance-obligations'] });
  const add = useMutation({ mutationFn: () => api('/assurance/obligations', { method: 'POST', body: { ...form, entityId: entity.id, isRegulatoryReport: regulatory, authority: form.authority || null, ownerName: form.ownerName || null } }), onSuccess: () => { setForm(empty); refresh(); } });
  const complete = useMutation({
    mutationFn: (o: any) => {
      const evidenceReference = window.prompt(`Where is the evidence for ${o.title}?`);
      return evidenceReference ? api(`/assurance/obligations/${o.id}/complete`, { method: 'POST', body: { completedOn: today, evidenceReference } }) : Promise.resolve();
    },
    onSuccess: refresh,
  });
  const manage = can('compliance.manage');
  const d = data.data;
  const rows = d?.rows.filter((r: any) => (regulatory ? r.is_regulatory_report : true)) ?? [];
  return (
    <>
      <PageHeader title={regulatory ? 'Regulatory reporting' : 'Compliance calendar'} description="You maintain these obligations. The product holds no statutory calendar, so confirm dates with your advisers." />
      <FinancialContext />
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {!d && !data.error && <Card><Skeleton rows={6} /></Card>}
      {d && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-4">
            <Card title="Coming up">
              {rows.length ? (
                <div className="overflow-auto">
                  <table className="fin-table">
                    <thead><tr><th>Obligation</th><th>Jurisdiction</th><th>Frequency</th><th>Due</th><th>Owner</th><th><span className="sr-only">Action</span></th></tr></thead>
                    <tbody>{rows.map((o: any) => <tr key={o.id}><td>{o.title}{o.authority && <span className="block text-[12px] text-ink-2">{o.authority}</span>}</td><td>{o.jurisdiction}</td><td>{o.frequency}</td><td className={o.next_due_on < today ? 'font-medium text-negative' : ''}>{o.next_due_on}{o.next_due_on < today ? ' (overdue)' : ''}</td><td>{o.owner_name ?? '—'}</td><td className="text-end">{manage && <button className="text-accent hover:underline" onClick={() => complete.mutate(o)}>Mark done</button>}</td></tr>)}</tbody>
                  </table>
                </div>
              ) : <EmptyState title="Nothing recorded yet" />}
              <FormError error={complete.error} />
            </Card>
            {d.history.length > 0 && (
              <Card title="Completed">
                <table className="fin-table"><thead><tr><th>Obligation</th><th>Due</th><th>Done</th><th>Evidence</th><th>By</th></tr></thead>
                  <tbody>{d.history.map((h: any) => <tr key={h.id}><td>{h.title}</td><td>{h.due_on}</td><td>{h.completed_on}</td><td>{h.evidence_reference}</td><td>{h.completed_by_name}</td></tr>)}</tbody></table>
              </Card>
            )}
          </div>
          {manage && (
            <Card title="Add an obligation">
              <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
                <Field label="Title"><input required className="field w-full" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
                <Field label="Jurisdiction"><select required className="field w-full" value={form.jurisdictionCode} onChange={(e) => setForm({ ...form, jurisdictionCode: e.target.value })}>{jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}</select></Field>
                <Field label="Authority"><input className="field w-full" value={form.authority} onChange={(e) => setForm({ ...form, authority: e.target.value })} /></Field>
                <Field label="Frequency"><select required className="field w-full" value={form.frequencyCode} onChange={(e) => setForm({ ...form, frequencyCode: e.target.value })}><option value="">Choose…</option>{d.frequencies.map((f: any) => <option key={f.code} value={f.code}>{f.label}</option>)}</select></Field>
                <Field label="Next due"><input required type="date" className="field w-full" value={form.nextDueOn} onChange={(e) => setForm({ ...form, nextDueOn: e.target.value })} /></Field>
                <Field label="Owner"><input className="field w-full" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} /></Field>
                <FormError error={add.error} />
                <button className="btn btn-primary justify-center">Add</button>
              </form>
            </Card>
          )}
        </div>
      )}
      {regulatory && period?.id && (
        <div className="mt-4">
          <Card title="Schedule III Statutory Ratios (11 Ratios & >25% Variance Analysis)">
            {scheduleIii.error ? (
              <ErrorState error={scheduleIii.error} onRetry={() => scheduleIii.refetch()} />
            ) : !sch ? (
              <Skeleton rows={5} />
            ) : (
              <div className="overflow-auto p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-2">
                  <span>Period: <strong className="text-ink">{sch.period}</strong> · Currency: <strong className="text-ink">{sch.currency}</strong></span>
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-800 border border-amber-200">
                    &gt;25% Explanations Required: {sch.explain_count ?? 0}
                  </span>
                </div>
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Ratio</th>
                      <th className="num">Current</th>
                      <th className="num">Comparative</th>
                      <th className="num">Variance %</th>
                      <th>Statutory Flag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(sch.ratios ?? []).map((r: any) => {
                      const pct = r.variance_pct ?? r.change_pct;
                      const needsExplain = Boolean(r.explain_required ?? r.explain ?? (pct !== null && pct !== undefined && Math.abs(Number(pct)) > 25));
                      return (
                        <tr key={r.key}>
                          <td>
                            <div className="font-medium text-ink">{r.label ?? r.name ?? r.key}</div>
                            {r.formula && <span className="block text-[11px] text-ink-2">{r.formula}</span>}
                          </td>
                          <td className="num font-mono">{r.current ?? '—'}</td>
                          <td className="num font-mono">{r.comparative ?? '—'}</td>
                          <td className="num font-mono">{pct !== null && pct !== undefined ? `${Number(pct).toFixed(2)}%` : '—'}</td>
                          <td>
                            {needsExplain ? (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Explain (&gt;25%)</span>
                            ) : (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">Within threshold</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

export default function CompliancePage() {
  return <Suspense fallback={<Skeleton rows={6} />}><Calendar /></Suspense>;
}
