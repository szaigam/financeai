'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function Grid({ id, editable }: { id: string; editable: boolean }) {
  const client = useQueryClient();
  const reference = useQuery<any>({ queryKey: ['planning-reference'], queryFn: () => api('/planning/reference') });
  const [view, setView] = useState('');
  const [bucket, setBucket] = useState('MONTH');
  const [edits, setEdits] = useState<Record<string, string>>({});
  useEffect(() => { if (!view && reference.data?.views.length) setView(reference.data.views[0].code); }, [view, reference.data]);
  const grid = useQuery<any>({
    queryKey: ['plan-grid', id, view, bucket], enabled: Boolean(view),
    // Cells without a dimension are the ones a person types; "all" would add tagged lines into them.
    queryFn: () => api(`/planning/versions/${id}/grid?view=${view}&bucket=${bucket}&dimensionId=none`),
  });
  const d = grid.data;
  const save = useMutation({
    mutationFn: () => api(`/planning/versions/${id}/lines`, {
      method: 'PATCH',
      body: { lines: Object.entries(edits).map(([key, amount]) => { const [accountId, periodStart] = key.split('|'); return { accountId, periodStart, dimensionId: null, amount: amount === '' ? null : amount }; }) },
    }),
    onSuccess: () => { setEdits({}); client.invalidateQueries({ queryKey: ['plan-grid', id] }); client.invalidateQueries({ queryKey: ['plan-version', id] }); },
  });
  const typing = editable && d?.editable;
  const dirty = Object.keys(edits).length > 0;
  return (
    <Card
      title="Plan by account"
      actions={(
        <span className="flex flex-wrap gap-2">
          <select aria-label="View" className="field" value={view} onChange={(e) => setView(e.target.value)}>{reference.data?.views.map((v: any) => <option key={v.code} value={v.code}>{v.label}</option>)}</select>
          <select aria-label="Grouping" className="field" value={bucket} onChange={(e) => setBucket(e.target.value)}><option value="MONTH">Monthly</option><option value="QUARTER">Quarterly</option><option value="YEAR">Annual</option></select>
          {typing && <button className="btn btn-primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save changes'}</button>}
        </span>
      )}
    >
      <FormError error={save.error} />
      {grid.error && <ErrorState error={grid.error} onRetry={() => grid.refetch()} />}
      {!d && !grid.error && <Skeleton rows={8} />}
      {d && (d.rows.length ? (
        <div className="overflow-auto">
          <table className="fin-table">
            <thead><tr><th>Account</th>{d.buckets.map((b: string) => <th key={b} className="num whitespace-nowrap">{b}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>
              {d.rows.map((r: any) => (
                <tr key={r.account_id}>
                  <td className="whitespace-nowrap">{r.code} {r.name}</td>
                  {r.cells.map((value: string, i: number) => {
                    const key = `${r.account_id}|${d.periods[i]}`;
                    return (
                      <td key={d.buckets[i]} className="num">
                        {typing ? (
                          <input
                            aria-label={`${r.name} ${d.buckets[i]}`} inputMode="decimal" className="field tabular w-24 text-end"
                            value={edits[key] ?? (Number(value) === 0 ? '' : value)} onChange={(e) => setEdits({ ...edits, [key]: e.target.value })}
                            title={d.detail[key]?.trace ?? d.detail[key]?.source_label}
                          />
                        ) : <Money value={value} />}
                      </td>
                    );
                  })}
                  <td className="num font-medium"><Money value={r.total} /></td>
                </tr>
              ))}
              <tr className="font-medium"><td>Total</td>{d.totals.map((t: string, i: number) => <td key={d.buckets[i]} className="num"><Money value={t} /></td>)}<td className="num"><Money value={d.total} /></td></tr>
            </tbody>
          </table>
        </div>
      ) : <EmptyState title="No accounts in this view" />)}
      {d && editable && !d.editable && <p className="p-4 text-[13px] text-ink-2">Switch to Monthly to type figures.</p>}
    </Card>
  );
}

function Assumptions({ version, editable }: { version: any; editable: boolean }) {
  const client = useQueryClient();
  const empty = { code: '', name: '', value: '', unit: '', basis: '' };
  const [form, setForm] = useState(empty);
  const refresh = () => client.invalidateQueries({ queryKey: ['plan-version', version.id] });
  const add = useMutation({ mutationFn: () => api(`/planning/versions/${version.id}/assumptions`, { method: 'POST', body: { ...form, unit: form.unit || null, basis: form.basis || null } }), onSuccess: () => { setForm(empty); refresh(); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`/planning/assumptions/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  return (
    <Card title="Assumptions" className="mt-4">
      {version.assumptions.length ? (
        <table className="fin-table">
          <thead><tr><th>Code</th><th>Name</th><th className="num">Value</th><th>Unit</th><th>Basis</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{version.assumptions.map((a: any) => <tr key={a.id}><td className="tabular">{a.code}</td><td>{a.name}</td><td className="num">{a.value}</td><td>{a.unit ?? '—'}</td><td>{a.basis ?? '—'}</td><td className="text-end">{editable && <button className="text-accent hover:underline" onClick={() => remove.mutate(a.id)}>Remove</button>}</td></tr>)}</tbody>
        </table>
      ) : <EmptyState title="No assumptions yet">Assumptions feed the driver formulas below.</EmptyState>}
      {editable && (
        <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="Code"><input required className="field" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
          <Field label="Name"><input required className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Value"><input required inputMode="decimal" className="field text-end" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
          <Field label="Unit"><input className="field w-24" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
          <Field label="Basis"><input className="field" value={form.basis} onChange={(e) => setForm({ ...form, basis: e.target.value })} /></Field>
          <button className="btn">Add</button>
        </form>
      )}
      <FormError error={add.error ?? remove.error} />
    </Card>
  );
}

function Drivers({ version, editable }: { version: any; editable: boolean }) {
  const client = useQueryClient();
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const empty = { name: '', accountId: '', formula: '' };
  const [form, setForm] = useState(empty);
  const refresh = () => { client.invalidateQueries({ queryKey: ['plan-version', version.id] }); client.invalidateQueries({ queryKey: ['plan-grid', version.id] }); };
  const add = useMutation({ mutationFn: () => api(`/planning/versions/${version.id}/drivers`, { method: 'POST', body: form }), onSuccess: () => { setForm(empty); refresh(); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`/planning/drivers/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const apply = useMutation({ mutationFn: () => api(`/planning/versions/${version.id}/drivers/apply`, { method: 'POST', body: {} }), onSuccess: refresh });
  return (
    <Card title="Driver formulas" className="mt-4" actions={editable && version.drivers.length > 0 && <button className="btn" disabled={apply.isPending} onClick={() => apply.mutate()}>Apply to the plan</button>}>
      {version.drivers.length ? (
        <table className="fin-table">
          <thead><tr><th>Name</th><th>Account</th><th>Formula</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{version.drivers.map((d: any) => <tr key={d.id}><td>{d.name}</td><td>{d.account_code} {d.account_name}</td><td className="tabular">{d.formula}</td><td className="text-end">{editable && <button className="text-accent hover:underline" onClick={() => remove.mutate(d.id)}>Remove</button>}</td></tr>)}</tbody>
        </table>
      ) : <EmptyState title="No drivers yet">A driver computes an account from assumption codes.</EmptyState>}
      {editable && (
        <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="Name"><input required className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Account"><select required className="field max-w-64" value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}><option value="">Choose…</option>{accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></Field>
          <Field label="Formula" hint="Use assumption codes, such as HEADCOUNT * SALARY"><input required className="field w-64" value={form.formula} onChange={(e) => setForm({ ...form, formula: e.target.value })} /></Field>
          <button className="btn">Add</button>
        </form>
      )}
      <FormError error={add.error ?? remove.error ?? apply.error} />
    </Card>
  );
}

export default function PlanVersionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useWorkspace();
  const query = useQuery<any>({ queryKey: ['plan-version', id], queryFn: ({ signal }) => api(`/planning/versions/${id}`, { signal }) });
  const v = query.data;
  if (query.error) return <><PageHeader title="Plan version" /><Card><ErrorState error={query.error} onRetry={() => query.refetch()} /></Card></>;
  if (!v) return <><PageHeader title="Plan version" /><Card><Skeleton rows={10} /></Card></>;
  const editable = can('planning.edit') && Boolean(v.is_editable);
  const back = v.kind === 'BUDGET' ? '/planning/budgets' : '/planning/forecasts';
  return (
    <>
      <PageHeader
        title={v.name} description={`${v.plan_label}, ${v.plan_year}, ${v.months} months from ${v.start_month}. Plan figures are not actuals.`}
        actions={<><StatusBadge status={v.status} /><Link href={back} className="btn">Back</Link></>}
      />
      <Grid id={id} editable={editable} />
      <Assumptions version={v} editable={editable} />
      <Drivers version={v} editable={editable} />
    </>
  );
}
