'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const TONE: Record<string, string> = { positive: 'bg-positive-soft text-positive', warning: 'bg-warning-soft text-warning', negative: 'bg-negative-soft text-negative' };
const SCALE = [1, 2, 3, 4, 5];

function Heatmap({ rows, ratings }: { rows: any[]; ratings: any[] }) {
  const open = rows.filter((r) => r.is_open);
  const toneOf = (score: number) => ratings.find((r) => score >= r.from_score && score <= r.to_score)?.tone ?? 'warning';
  return (
    <Card title="Heatmap of open risks">
      <div className="overflow-auto p-4">
        <table className="mx-auto text-[13px]">
          <caption className="sr-only">Open risks by likelihood and impact</caption>
          <thead><tr><th className="pe-2 text-end font-normal text-ink-2">Impact</th>{SCALE.map((l) => <th key={l} className="w-14 pb-1 font-normal text-ink-2">{l}</th>)}</tr></thead>
          <tbody>
            {[...SCALE].reverse().map((impact) => (
              <tr key={impact}>
                <th className="pe-2 text-end font-normal text-ink-2">{impact}</th>
                {SCALE.map((likelihood) => {
                  const count = open.filter((r) => r.likelihood === likelihood && r.impact === impact).length;
                  return <td key={likelihood} className={`h-11 w-14 border border-surface text-center font-medium ${TONE[toneOf(likelihood * impact)]}`}>{count || ''}</td>;
                })}
              </tr>
            ))}
            <tr><th /><th colSpan={5} className="pt-1 font-normal text-ink-2">Likelihood</th></tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function RiskPage() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const data = useQuery<any>({ queryKey: ['risks', entity.id], queryFn: () => api(`/risk/register?entityId=${entity.id}`) });
  const empty = { code: '', title: '', categoryCode: '', likelihood: '3', impact: '3', ownerName: '', mitigation: '' };
  const [form, setForm] = useState(empty);
  const refresh = () => client.invalidateQueries({ queryKey: ['risks'] });
  const add = useMutation({ mutationFn: () => api('/risk/register', { method: 'POST', body: { ...form, entityId: entity.id, ownerName: form.ownerName || null, mitigation: form.mitigation || null } }), onSuccess: () => { setForm(empty); refresh(); } });
  const toggle = useMutation({ mutationFn: (r: any) => api(`/risk/register/${r.id}`, { method: 'PATCH', body: { isOpen: !r.is_open } }), onSuccess: refresh });
  const manage = can('risk.manage');
  const d = data.data;
  return (
    <>
      <PageHeader title="Risk register" description="Scores are your judgement: likelihood times impact." />
      <FinancialContext note="Manual entry" />
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {!d && !data.error && <Card><Skeleton rows={8} /></Card>}
      {d && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <Card title="Risks">
            {d.rows.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Risk</th><th>Category</th><th className="num">Score</th><th>Rating</th><th>Owner</th><th><span className="sr-only">Action</span></th></tr></thead>
                  <tbody>{d.rows.map((r: any) => (
                    <tr key={r.id} className={r.is_open ? '' : 'text-ink-3'}>
                      <td>{r.title}<span className="block text-[12px] text-ink-2">{r.code}{r.mitigation ? `. ${r.mitigation}` : ''}</span></td><td>{r.category}</td><td className="num">{r.score}</td>
                      <td><span className={`rounded px-1.5 py-0.5 text-[12px] ${TONE[r.tone] ?? ''}`}>{r.rating}</span></td><td>{r.owner_name ?? '—'}</td>
                      <td className="text-end">{manage && <button className="text-accent hover:underline" onClick={() => toggle.mutate(r)}>{r.is_open ? 'Close' : 'Reopen'}</button>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <EmptyState title="No risks recorded yet" />}
            <FormError error={toggle.error} />
          </Card>
          <div className="space-y-4">
            <Heatmap rows={d.rows} ratings={d.ratings} />
            {manage && (
              <Card title="Add a risk">
                <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
                  <Field label="Code"><input required className="field w-full" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
                  <Field label="Title"><input required className="field w-full" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
                  <Field label="Category"><select required className="field w-full" value={form.categoryCode} onChange={(e) => setForm({ ...form, categoryCode: e.target.value })}><option value="">Choose…</option>{d.categories.map((c: any) => <option key={c.code} value={c.code}>{c.label}</option>)}</select></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Likelihood"><select className="field w-full" value={form.likelihood} onChange={(e) => setForm({ ...form, likelihood: e.target.value })}>{SCALE.map((n) => <option key={n}>{n}</option>)}</select></Field>
                    <Field label="Impact"><select className="field w-full" value={form.impact} onChange={(e) => setForm({ ...form, impact: e.target.value })}>{SCALE.map((n) => <option key={n}>{n}</option>)}</select></Field>
                  </div>
                  <Field label="Owner"><input className="field w-full" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} /></Field>
                  <Field label="Mitigation"><textarea className="field min-h-16 w-full" value={form.mitigation} onChange={(e) => setForm({ ...form, mitigation: e.target.value })} /></Field>
                  <FormError error={add.error} />
                  <button className="btn btn-primary justify-center" disabled={add.isPending}>Add risk</button>
                </form>
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}
