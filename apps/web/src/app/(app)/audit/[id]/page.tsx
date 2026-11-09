'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function EngagementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, user } = useWorkspace();
  const client = useQueryClient();
  const detail = useQuery<any>({ queryKey: ['engagement', id], queryFn: () => api(`/assurance/engagements/${id}`) });
  const options = useQuery<any>({ queryKey: ['engagement-options'], queryFn: () => api('/assurance/engagements/options') });
  const refresh = () => client.invalidateQueries({ queryKey: ['engagement', id] });
  const [sample, setSample] = useState({ size: '25', seed: '' });
  const emptyFinding = { title: '', detail: '', severityCode: '', correctiveAction: '', actionOwner: '', dueOn: '' };
  const [finding, setFinding] = useState(emptyFinding);
  const [paper, setPaper] = useState({ title: '', evidenceReference: '' });
  const draw = useMutation({ mutationFn: () => api(`/assurance/engagements/${id}/samples`, { method: 'POST', body: sample }), onSuccess: refresh });
  const addFinding = useMutation({
    mutationFn: () => api(`/assurance/engagements/${id}/findings`, { method: 'POST', body: { ...finding, correctiveAction: finding.correctiveAction || null, actionOwner: finding.actionOwner || null, dueOn: finding.dueOn || null } }),
    onSuccess: () => { setFinding(emptyFinding); refresh(); },
  });
  const close = useMutation({ mutationFn: (fid: string) => api(`/assurance/findings/${fid}/close`, { method: 'POST', body: {} }), onSuccess: refresh });
  const addPaper = useMutation({ mutationFn: () => api(`/assurance/engagements/${id}/workpapers`, { method: 'POST', body: paper }), onSuccess: () => { setPaper({ title: '', evidenceReference: '' }); refresh(); } });
  const d = detail.data;
  const record = can('audit.record');
  if (detail.error) return <><PageHeader title="Engagement" /><Card><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></Card></>;
  if (!d) return <><PageHeader title="Engagement" /><Card><Skeleton rows={8} /></Card></>;
  return (
    <>
      <PageHeader title={d.name} description={`${d.code}, ${d.period_from} to ${d.period_to}`} actions={<Link className="btn" href="/audit">All engagements</Link>} />
      <div className="space-y-4">
        <Card title="Findings">
          {d.findings.length ? (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Finding</th><th>Severity</th><th>Corrective action</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead>
                <tbody>{d.findings.map((f: any) => (
                  <tr key={f.id}><td>{f.title}<span className="block text-[12px] text-ink-2">{f.detail}</span></td><td>{f.severity}</td><td>{f.corrective_action ?? '—'}</td><td>{f.action_owner ?? '—'}</td><td>{f.due_on ?? '—'}</td>
                    <td>{f.closed_at ? 'Closed' : record && f.created_by !== user.id ? <button className="text-accent hover:underline" onClick={() => close.mutate(f.id)}>Close</button> : 'Open'}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState title="No findings recorded" />}
          <FormError error={close.error} />
          {record && options.data && (
            <form className="grid gap-3 border-t border-line p-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); addFinding.mutate(); }}>
              <Field label="Title"><input required className="field w-full" value={finding.title} onChange={(e) => setFinding({ ...finding, title: e.target.value })} /></Field>
              <Field label="Severity"><select required className="field w-full" value={finding.severityCode} onChange={(e) => setFinding({ ...finding, severityCode: e.target.value })}><option value="">Choose…</option>{options.data.severities.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}</select></Field>
              <Field label="Due"><input type="date" className="field w-full" value={finding.dueOn} onChange={(e) => setFinding({ ...finding, dueOn: e.target.value })} /></Field>
              <div className="sm:col-span-3"><Field label="What was found"><textarea required className="field min-h-16 w-full" value={finding.detail} onChange={(e) => setFinding({ ...finding, detail: e.target.value })} /></Field></div>
              <Field label="Corrective action"><input className="field w-full" value={finding.correctiveAction} onChange={(e) => setFinding({ ...finding, correctiveAction: e.target.value })} /></Field>
              <Field label="Action owner"><input className="field w-full" value={finding.actionOwner} onChange={(e) => setFinding({ ...finding, actionOwner: e.target.value })} /></Field>
              <div className="flex items-end"><button className="btn btn-primary">Record finding</button></div>
              <div className="sm:col-span-3"><FormError error={addFinding.error} /></div>
            </form>
          )}
        </Card>
        <Card title="Samples of posted journals">
          <p className="px-4 pt-3 text-[13px] text-ink-2">The seed is stored, so anyone can reproduce a selection from the same population.</p>
          {record && (
            <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); draw.mutate(); }}>
              <Field label="Items"><input required inputMode="numeric" className="field w-24" value={sample.size} onChange={(e) => setSample({ ...sample, size: e.target.value })} /></Field>
              <Field label="Seed"><input required className="field" value={sample.seed} onChange={(e) => setSample({ ...sample, seed: e.target.value })} /></Field>
              <button className="btn">Draw sample</button>
            </form>
          )}
          <FormError error={draw.error} />
          {d.samples.map((s: any) => (
            <details key={s.id} className="border-t border-line px-4 py-2 text-[13px]">
              <summary>{s.journals.length} of {s.population_size} journals, seed {s.seed}, by {s.created_by_name}</summary>
              <p className="mt-1 text-ink-2">{s.method}</p>
              <ul className="mt-1">{s.journals.map((j: any) => <li key={j.id}><Link className="text-accent hover:underline" href={`/accounts/journals/${j.id}`}>{j.number ?? j.id.slice(0, 8)}</Link> {j.journal_date} {j.narration}</li>)}</ul>
            </details>
          ))}
        </Card>
        <Card title="Workpapers">
          {d.workpapers.length ? <ul className="divide-y divide-line text-[13px]">{d.workpapers.map((w: any) => <li key={w.id} className="px-4 py-2">{w.title}<span className="block text-[12px] text-ink-2">{w.evidence_reference}, {w.created_by_name}</span></li>)}</ul> : <EmptyState title="No workpapers yet" />}
          {record && (
            <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); addPaper.mutate(); }}>
              <Field label="Title"><input required className="field" value={paper.title} onChange={(e) => setPaper({ ...paper, title: e.target.value })} /></Field>
              <Field label="Where it is held"><input required className="field w-64" value={paper.evidenceReference} onChange={(e) => setPaper({ ...paper, evidenceReference: e.target.value })} /></Field>
              <button className="btn">Add</button>
            </form>
          )}
          <FormError error={addPaper.error} />
        </Card>
      </div>
    </>
  );
}
