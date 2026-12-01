'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Card, EmptyState, ErrorState, Explain, Field, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const MONEY = /debit|credit|current|comparative/;

function Table({ columns, rows }: { columns: string[]; rows: any[] }) {
  return (
    <div className="overflow-auto">
      <table className="fin-table">
        <thead><tr>{columns.map((c) => <th key={c} className={MONEY.test(c) ? 'text-end' : ''}>{humanize(c)}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{columns.map((c) => <td key={c} className={MONEY.test(c) ? 'text-end' : ''}>{MONEY.test(c) ? (r[c] === null ? '' : <Money value={r[c]} />) : r[c]}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Builder() {
  const { entity, period, can } = useWorkspace();
  const client = useQueryClient();
  const meta = useQuery<any>({ queryKey: ['report-sources'], queryFn: () => api('/report-builder/sources') });
  const list = useQuery<any[]>({ queryKey: ['report-definitions'], queryFn: () => api('/report-builder/definitions') });
  const [form, setForm] = useState({ name: '', sourceCode: 'TRIAL_BALANCE', columns: [] as string[], filterText: '', isTemplate: false });
  const [result, setResult] = useState<any>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['report-definitions'] });
  const source = meta.data?.sources.find((s: any) => s.code === form.sourceCode);
  const create = useMutation({
    mutationFn: () => api('/report-builder/definitions', { method: 'POST', body: { ...form, filterText: form.filterText || null } }),
    onSuccess: () => { setForm({ ...form, name: '', columns: [], filterText: '' }); refresh(); },
  });
  const run = useMutation({ mutationFn: (id: string) => api(`/report-builder/definitions/${id}/run?entityId=${entity.id}&periodId=${period!.id}`), onSuccess: setResult });
  const clone = useMutation({ mutationFn: (d: any) => api(`/report-builder/definitions/${d.id}/clone`, { method: 'POST', body: { name: `${d.name} copy` } }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api(`/report-builder/definitions/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const toggleColumn = (c: string) => setForm({ ...form, columns: form.columns.includes(c) ? form.columns.filter((x) => x !== c) : [...form.columns, c] });
  const query = period ? `entityId=${entity.id}&periodId=${period.id}` : '';

  return (
    <div className="grid gap-4">
      {can('reports.build') && (
        <Card title="New report">
          <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Name"><input required className="field w-56" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Source">
              <select className="field" value={form.sourceCode} onChange={(e) => setForm({ ...form, sourceCode: e.target.value, columns: [] })}>
                {meta.data?.sources.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}
              </select>
            </Field>
            <fieldset className="text-[13px]">
              <legend className="font-medium">Columns</legend>
              {source?.columns.map((c: string) => <label key={c} className="me-3 inline-flex items-center gap-1"><input type="checkbox" checked={form.columns.includes(c)} onChange={() => toggleColumn(c)} /> {humanize(c)}</label>)}
            </fieldset>
            <Field label="Only rows containing"><input className="field w-40" value={form.filterText} onChange={(e) => setForm({ ...form, filterText: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={form.isTemplate} onChange={(e) => setForm({ ...form, isTemplate: e.target.checked })} /> Save as template</label>
            <button className="btn btn-primary" disabled={!form.columns.length || create.isPending}>Save</button>
            <FormError error={create.error} />
          </form>
        </Card>
      )}
      <Card title="Saved reports and templates">
        {list.isPending && <Skeleton rows={3} />}
        {list.error && <ErrorState error={list.error} />}
        {list.data?.length === 0 && <EmptyState title="No saved reports yet" />}
        {Boolean(list.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Name</th><th>Source</th><th>Kind</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {list.data!.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td><td>{humanize(d.source_code)}</td><td>{d.is_template ? 'Template' : 'Report'}</td>
                  <td className="space-x-3 text-end">
                    <button className="text-accent hover:underline" disabled={!period} onClick={() => run.mutate(d.id)}>Run</button>
                    {period && <a className="text-accent hover:underline" href={`/api/report-builder/definitions/${d.id}/export?${query}&format=xlsx`}>Excel</a>}
                    {period && <a className="text-accent hover:underline" href={`/api/report-builder/definitions/${d.id}/export?${query}&format=csv`}>CSV</a>}
                    {period && <a className="text-accent hover:underline" href={`/api/report-builder/definitions/${d.id}/export?${query}&format=pdf`}>PDF</a>}
                    {period && <a className="text-accent hover:underline" href={`/api/report-builder/definitions/${d.id}/export?${query}&format=pptx`}>PowerPoint</a>}
                    {can('reports.build') && <button className="text-accent hover:underline" onClick={() => clone.mutate(d)}>Copy</button>}
                    {can('reports.build') && <button className="text-accent hover:underline" onClick={() => remove.mutate(d.id)}>Delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="px-4"><FormError error={run.error ?? remove.error ?? clone.error} /></div>
      </Card>
      {result && <Card title={result.name}><Table columns={result.columns} rows={result.rows} /></Card>}
    </div>
  );
}

function Packs() {
  const { entity, period, can } = useWorkspace();
  const client = useQueryClient();
  const meta = useQuery<any>({ queryKey: ['report-sources'], queryFn: () => api('/report-builder/sources') });
  const list = useQuery<any[]>({ queryKey: ['report-packs', entity.id], queryFn: () => api(`/report-builder/packs?entityId=${entity.id}`) });
  const [title, setTitle] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const pack = useQuery<any>({ queryKey: ['report-pack', openId], enabled: Boolean(openId), queryFn: () => api(`/report-builder/packs/${openId}`) });
  const create = useMutation({
    mutationFn: () => api('/report-builder/packs', {
      method: 'POST', body: { entityId: entity.id, periodId: period!.id, title, sections: meta.data.sources.filter((s: any) => s.code !== 'TRIAL_BALANCE').map((s: any) => ({ sourceCode: s.code })) },
    }),
    onSuccess: (r) => { setTitle(''); setOpenId(r.id); client.invalidateQueries({ queryKey: ['report-packs'] }); },
  });
  const comment = useMutation({
    mutationFn: (input: { id: string; commentary: string }) => api(`/report-builder/packs/${openId}/sections/${input.id}`, { method: 'PATCH', body: { commentary: input.commentary } }),
  });
  const finalise = useMutation({
    mutationFn: () => api(`/report-builder/packs/${openId}/finalise`, { method: 'POST', body: {} }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ['report-pack', openId] }); client.invalidateQueries({ queryKey: ['report-packs'] }); },
  });
  return (
    <div className="grid gap-4">
      {can('reports.build') && (
        <Card title="New management pack">
          <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Title"><input required className="field w-72" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <button className="btn btn-primary" disabled={!period || create.isPending}>Create for {period?.name ?? 'the period'}</button>
            <FormError error={create.error} />
          </form>
        </Card>
      )}
      <Card title="Packs">
        {list.data?.length === 0 && <EmptyState title="No packs yet" />}
        {Boolean(list.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Title</th><th>Period</th><th>Status</th><th><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{list.data!.map((p) => <tr key={p.id}><td>{p.title}</td><td>{p.period_name}</td><td><StatusBadge status={p.status} /></td><td className="text-end"><button className="text-accent hover:underline" onClick={() => setOpenId(p.id)}>Open</button></td></tr>)}</tbody>
          </table>
        )}
      </Card>
      {pack.data && (
        <Card
          title={pack.data.title}
          actions={(
            <div className="flex gap-2">
              <a className="btn" href={`/api/report-builder/packs/${openId}/export?format=xlsx`}>Excel</a>
              <a className="btn" href={`/api/report-builder/packs/${openId}/export?format=pdf`}>PDF</a>
              <a className="btn" href={`/api/report-builder/packs/${openId}/export?format=pptx`}>PowerPoint</a>
              <a className="btn" href={`/api/report-builder/packs/${openId}/export?format=csv`}>CSV</a>
              {pack.data.status === 'DRAFT' && can('reports.build') && <button className="btn btn-primary" onClick={() => finalise.mutate()}>Finalise</button>}
            </div>
          )}
        >
          {pack.data.sections.map((s: any) => (
            <section key={s.id} className="border-t border-line p-4">
              <h3 className="mb-2 font-medium">{s.label}</h3>
              {pack.data.status === 'DRAFT' && can('reports.build')
                ? <textarea aria-label={`Commentary on ${s.label}`} className="field mb-3 w-full" rows={3} defaultValue={s.commentary ?? ''} onBlur={(e) => comment.mutate({ id: s.id, commentary: e.target.value })} />
                : s.commentary && <p className="mb-3 text-[13px]">{s.commentary}</p>}
              <Table columns={s.columns} rows={s.rows} />
            </section>
          ))}
          <div className="px-4"><FormError error={comment.error ?? finalise.error} /></div>
        </Card>
      )}
    </div>
  );
}

function Schedules() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const meta = useQuery<any>({ queryKey: ['report-sources'], queryFn: () => api('/report-builder/sources') });
  const definitions = useQuery<any[]>({ queryKey: ['report-definitions'], queryFn: () => api('/report-builder/definitions') });
  const list = useQuery<any[]>({ queryKey: ['report-schedules'], queryFn: () => api('/report-builder/schedules') });
  const [form, setForm] = useState({ definitionId: '', frequencyCode: 'MONTHLY', recipients: '', nextRunOn: '' });
  const refresh = () => client.invalidateQueries({ queryKey: ['report-schedules'] });
  const create = useMutation({ mutationFn: () => api('/report-builder/schedules', { method: 'POST', body: { ...form, entityId: entity.id } }), onSuccess: refresh });
  const toggle = useMutation({ mutationFn: (s: any) => api(`/report-builder/schedules/${s.id}`, { method: 'PATCH', body: { isActive: !s.is_active } }), onSuccess: refresh });
  return (
    <div className="grid gap-4">
      <Card><p className="p-4 text-[13px]">Each hour, schedules that are due are sent as Excel files to their recipients, for the latest period that has ended, through the email provider set up in Super Admin. The next run date moves on only when the provider accepts the email; otherwise the reason shows under Last run and it is tried again a day later.</p></Card>
      {can('reports.build') && (
        <Card title="New schedule">
          <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Report">
              <select required className="field" value={form.definitionId} onChange={(e) => setForm({ ...form, definitionId: e.target.value })}>
                <option value="">Choose</option>{definitions.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="Frequency">
              <select className="field" value={form.frequencyCode} onChange={(e) => setForm({ ...form, frequencyCode: e.target.value })}>{meta.data?.frequencies.map((f: any) => <option key={f.code} value={f.code}>{f.label}</option>)}</select>
            </Field>
            <Field label="Recipients"><input required className="field w-64" value={form.recipients} onChange={(e) => setForm({ ...form, recipients: e.target.value })} /></Field>
            <Field label="Next run"><input required type="date" className="field" value={form.nextRunOn} onChange={(e) => setForm({ ...form, nextRunOn: e.target.value })} /></Field>
            <button className="btn btn-primary" disabled={create.isPending}>Save</button>
            <FormError error={create.error} />
          </form>
        </Card>
      )}
      <Card title="Schedules">
        {list.data?.length === 0 && <EmptyState title="No schedules yet" />}
        {Boolean(list.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Report</th><th>Entity</th><th>Frequency</th><th>Recipients</th><th>Next run</th><th>Status</th><th>Last run</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>
              {list.data!.map((s) => (
                <tr key={s.id}>
                  <td>{s.report_name}</td><td>{s.entity_name}</td><td>{s.frequency_label}</td><td>{s.recipients}</td><td className="tabular">{s.next_run_on}</td><td>{s.is_active ? 'Active' : 'Paused'}</td>
                  <td className="text-[12px]">{s.last_status ? (
                    <span title={s.last_detail ?? undefined} className={s.last_status === 'SENT' ? 'text-positive' : 'text-warning'}>
                      {s.last_status === 'SENT' ? 'Sent' : s.last_status === 'NOT_CONFIGURED' ? 'Not sent: email not set up' : 'Failed'}
                      {s.last_run_at ? ` · ${String(s.last_run_at).slice(0, 16)}` : ''}{s.last_status !== 'SENT' && s.last_detail ? ` · ${s.last_detail}` : ''}
                    </span>
                  ) : <span className="text-ink-3">Not run yet</span>}</td>
                  <td className="text-end">{can('reports.build') && <button className="text-accent hover:underline" onClick={() => toggle.mutate(s)}>{s.is_active ? 'Pause' : 'Resume'}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function Measures({ analytics }: { analytics: boolean }) {
  const { entity, period } = useWorkspace();
  const query = useQuery<any>({
    queryKey: ['dashboard', entity.id, period?.id], enabled: Boolean(period),
    queryFn: ({ signal }) => api(`/reports/dashboard?entityId=${entity.id}&periodId=${period!.id}`, { signal }),
  });
  if (query.isPending) return <Skeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  return (
    <div className="grid gap-4">
      <Card title="Measures for the period">
        <table className="fin-table">
          <thead><tr><th>Measure</th><th className="text-end">Current</th><th className="text-end">Previous</th></tr></thead>
          <tbody>
            {query.data.kpis.map((k: any) => (
              <tr key={k.key}>
                <td><Explain label={k.label}>{k.formula}</Explain></td>
                <td className="text-end">{k.kind === 'amount' ? <Money value={k.current} /> : <span className="tabular">{k.current ?? 'n/a'}</span>}</td>
                <td className="text-end">{k.kind === 'amount' ? <Money value={k.previous} /> : <span className="tabular">{k.previous ?? 'n/a'}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {analytics && (
        <Card title="Rule-based observations">
          {query.data.observations.length === 0 ? <EmptyState title="Nothing flagged for this period" /> : (
            <ul className="p-4 text-[13px]">{query.data.observations.map((o: any, i: number) => <li key={i} className="py-1">{o.title}: <span className="text-ink-2">{o.calculation}</span></li>)}</ul>
          )}
        </Card>
      )}
    </div>
  );
}

const TABS = [['reports', 'Reports'], ['packs', 'Management packs'], ['schedules', 'Schedules'], ['kpi', 'KPI monitoring'], ['analytics', 'Financial analytics']];

function Reports() {
  const params = useSearchParams();
  const initial = params.get('view');
  const [tab, setTab] = useState(initial === 'bi' || !initial ? 'reports' : initial);
  return (
    <>
      <PageHeader title="Reports" description="Saved definitions on top of your ledger reports. Figures come from the same statements you see elsewhere." />
      {initial === 'bi' && <Card className="mb-4"><p className="p-4 text-[13px]">Business intelligence here means your saved reports and measures. There is no separate analytics warehouse.</p></Card>}
      <div role="tablist" className="mb-4 flex flex-wrap gap-2">
        {TABS.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} className={`btn ${tab === key ? 'btn-primary' : ''}`} onClick={() => setTab(key)}>{label}</button>)}
      </div>
      {tab === 'reports' && <Builder />}
      {tab === 'packs' && <Packs />}
      {tab === 'schedules' && <Schedules />}
      {tab === 'kpi' && <Measures analytics={false} />}
      {tab === 'analytics' && <Measures analytics />}
    </>
  );
}

export default function ReportsPage() {
  return <Suspense><Reports /></Suspense>;
}
