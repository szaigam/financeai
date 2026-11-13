'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function AuditPage() {
  const { entity, period, can } = useWorkspace();
  const client = useQueryClient();
  const list = useQuery<any[]>({ queryKey: ['engagements', entity.id], queryFn: () => api(`/assurance/engagements?entityId=${entity.id}`) });
  const options = useQuery<any>({ queryKey: ['engagement-options'], queryFn: () => api('/assurance/engagements/options') });
  const evidence = useQuery<any>({ queryKey: ['evidence', entity.id, period?.id], enabled: Boolean(period), queryFn: () => api(`/assurance/evidence?entityId=${entity.id}&periodId=${period!.id}`) });
  const materiality = useQuery<any>({ queryKey: ['audit-materiality', entity.id, period?.id], enabled: Boolean(period), queryFn: () => api(`/assurance/audit-materiality?entityId=${entity.id}&periodId=${period!.id}`) });
  const empty = { code: '', name: '', typeCode: '', periodFrom: '', periodTo: '', leadName: '' };
  const [form, setForm] = useState(empty);
  const add = useMutation({ mutationFn: () => api('/assurance/engagements', { method: 'POST', body: { ...form, entityId: entity.id, leadName: form.leadName || null } }), onSuccess: () => { setForm(empty); client.invalidateQueries({ queryKey: ['engagements'] }); } });
  const e = evidence.data;
  const m = materiality.data;
  return (
    <>
      <PageHeader title="Audit" description="Workpapers and evidence are references to where a document is held, because file storage is not connected." actions={<Link className="btn" href="/audit/close">Close checklist</Link>} />
      <FinancialContext />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <Card title="Engagements">
            {list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data ? <Skeleton rows={4} /> : list.data.length ? (
              <table className="fin-table">
                <thead><tr><th>Engagement</th><th>Type</th><th>Period</th><th>Lead</th><th className="num">Open findings</th></tr></thead>
                <tbody>{list.data.map((x) => <tr key={x.id}><td><Link className="text-accent hover:underline" href={`/audit/${x.id}`}>{x.name}</Link><span className="block text-[12px] text-ink-2">{x.code}</span></td><td>{x.type_label}</td><td>{x.period_from} to {x.period_to}</td><td>{x.lead_name ?? '—'}</td><td className="num">{x.open_findings}</td></tr>)}</tbody>
              </table>
            ) : <EmptyState title="No engagements yet" />}
          </Card>
          {e && (
            <Card title={`Statement of evidence for ${e.period}`}>
              <dl className="grid gap-3 p-4 text-[13px] sm:grid-cols-4">
                <div><dt className="text-ink-2">Period status</dt><dd>{e.status}</dd></div>
                <div><dt className="text-ink-2">Close tasks prepared</dt><dd className="tabular">{e.tasks_prepared} of {e.tasks_total}</dd></div>
                <div><dt className="text-ink-2">Close tasks signed off</dt><dd className="tabular">{e.tasks_reviewed} of {e.tasks_total}</dd></div>
                <div><dt className="text-ink-2">Balances without support</dt><dd className="tabular">{e.accounts_unsupported}</dd></div>
              </dl>
              <p className="px-4 pb-4 text-[13px] text-ink-2">Journals: {e.journals.map((j: any) => `${j.count} ${j.status.toLowerCase().replace('_', ' ')}`).join(', ') || 'none'}. Findings on this period: {e.findings.length}.</p>
            </Card>
          )}
          {m && (
            <Card title="ISA 320 Audit Materiality & Analytical Findings">
              <div className="p-4 space-y-4">
                <dl className="grid gap-3 text-[13px] sm:grid-cols-4">
                  <div className="rounded-xl border border-line bg-subtle/40 p-3">
                    <dt className="text-[11px] uppercase tracking-wider text-ink-2">Overall Materiality</dt>
                    <dd className="mt-1 font-mono font-semibold text-ink">{m.overall_materiality ?? '—'} {m.currency}</dd>
                  </div>
                  <div className="rounded-xl border border-line bg-subtle/40 p-3">
                    <dt className="text-[11px] uppercase tracking-wider text-ink-2">Performance Materiality</dt>
                    <dd className="mt-1 font-mono font-semibold text-ink">{m.performance_materiality ?? '—'} {m.currency}</dd>
                  </div>
                  <div className="rounded-xl border border-line bg-subtle/40 p-3">
                    <dt className="text-[11px] uppercase tracking-wider text-ink-2">Adjusted Net Income</dt>
                    <dd className="mt-1 font-mono font-semibold text-ink">{m.adjusted_net_income ?? '—'} {m.currency}</dd>
                  </div>
                  <div className="rounded-xl border border-line bg-subtle/40 p-3">
                    <dt className="text-[11px] uppercase tracking-wider text-ink-2">Aggregate vs Materiality</dt>
                    <dd className="mt-1 font-semibold text-ink">{m.aggregate_vs_materiality ?? '—'}</dd>
                  </div>
                </dl>
                {Array.isArray(m.findings) && m.findings.length > 0 && (
                  <div className="overflow-auto">
                    <table className="fin-table">
                      <thead>
                        <tr>
                          <th>Analytical Finding</th>
                          <th className="num">Impact / Variance</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.findings.map((f: any, i: number) => (
                          <tr key={f.key ?? f.code ?? i}>
                            <td>
                              <div className="font-medium text-ink">{f.label ?? f.title ?? f.key}</div>
                              {(f.detail ?? f.description ?? f.note) && (
                                <span className="block text-[12px] text-ink-2">{f.detail ?? f.description ?? f.note}</span>
                              )}
                            </td>
                            <td className="num font-mono">{f.net_income_impact ?? f.amount ?? f.variance ?? '—'}</td>
                            <td>
                              <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-medium text-ink">{f.status ?? f.severity ?? 'Evaluated'}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
        {can('audit.record') && options.data && (
          <Card title="New engagement">
            <form className="grid gap-3 p-4" onSubmit={(ev) => { ev.preventDefault(); add.mutate(); }}>
              <Field label="Code"><input required className="field w-full" value={form.code} onChange={(ev) => setForm({ ...form, code: ev.target.value })} /></Field>
              <Field label="Name"><input required className="field w-full" value={form.name} onChange={(ev) => setForm({ ...form, name: ev.target.value })} /></Field>
              <Field label="Type"><select required className="field w-full" value={form.typeCode} onChange={(ev) => setForm({ ...form, typeCode: ev.target.value })}><option value="">Choose…</option>{options.data.types.map((t: any) => <option key={t.code} value={t.code}>{t.label}</option>)}</select></Field>
              <Field label="From"><input required type="date" className="field w-full" value={form.periodFrom} onChange={(ev) => setForm({ ...form, periodFrom: ev.target.value })} /></Field>
              <Field label="To"><input required type="date" className="field w-full" value={form.periodTo} onChange={(ev) => setForm({ ...form, periodTo: ev.target.value })} /></Field>
              <Field label="Lead"><input className="field w-full" value={form.leadName} onChange={(ev) => setForm({ ...form, leadName: ev.target.value })} /></Field>
              <FormError error={add.error} />
              <button className="btn btn-primary justify-center">Create</button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
