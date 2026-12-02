'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Card, EmptyState, ErrorState, Explain, Field, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const MONEY = /debit|credit|current|comparative/;
const OPS: [string, string][] = [['eq', '='], ['ne', '≠'], ['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'], ['contains', 'contains'], ['blank', 'is blank'], ['not_blank', 'is not blank']];

function Table({ columns, rows, numeric, labels = {}, drill }: { columns: string[]; rows: any[]; numeric?: string[]; labels?: Record<string, string>; drill?: (string | null)[] }) {
  const isMoney = (c: string) => (numeric ? numeric.includes(c) : MONEY.test(c)) && c !== 'line_count';
  return (
    <div className="overflow-auto">
      <table className="fin-table">
        <thead><tr>{columns.map((c) => <th key={c} className={isMoney(c) ? 'text-end' : ''}>{labels[c] ?? humanize(c)}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{columns.map((c, j) => {
              const value = isMoney(c) ? (r[c] === null || r[c] === undefined ? '' : <Money value={r[c]} />) : r[c];
              // The first column opens the line's source (the account's ledger, the journal, the document list) where there is one.
              return <td key={c} className={isMoney(c) ? 'text-end' : ''}>{j === 0 && drill?.[i] ? <a className="text-accent hover:underline" href={drill[i]!}>{value}</a> : value}</td>;
            })}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const EMPTY = { name: '', sourceCode: 'TRIAL_BALANCE', columns: [] as string[], filterText: '', isTemplate: false };
const EMPTY_CONFIG = {
  calculatedText: '', filters: [] as { column: string; op: string; value: string }[], groupBy: '', sortColumn: '', sortDirection: 'asc', comparative: '', entityIds: [] as string[],
};

function Builder() {
  const { entity, entities, period, can } = useWorkspace();
  const client = useQueryClient();
  const meta = useQuery<any>({ queryKey: ['report-sources'], queryFn: () => api('/report-builder/sources') });
  const list = useQuery<any[]>({ queryKey: ['report-definitions'], queryFn: () => api('/report-builder/definitions') });
  const [form, setForm] = useState(EMPTY);
  const [cfg, setCfg] = useState(EMPTY_CONFIG);
  const [result, setResult] = useState<any>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['report-definitions'] });
  const source = meta.data?.sources.find((s: any) => s.code === form.sourceCode);
  // One calculated field per line: key = expression, using the source's amount columns, + - * / and brackets.
  const calculated = cfg.calculatedText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [key, ...rest] = l.split('=');
    const k = key.trim();
    return { key: k, label: humanize(k), expression: rest.join('=').trim() };
  });
  const amounts: string[] = [...(source?.numeric ?? []), ...calculated.map((c) => c.key)];
  const available: string[] = [
    ...(source?.columns ?? []), ...calculated.map((c) => c.key),
    ...(cfg.comparative ? amounts.flatMap((n) => [n + '_cmp', n + '_change']) : []), ...(cfg.groupBy ? ['line_count'] : []),
  ];
  const config = {
    calculated, filters: cfg.filters.filter((f) => f.column), groupBy: cfg.groupBy || null,
    sort: cfg.sortColumn ? [{ column: cfg.sortColumn, direction: cfg.sortDirection }] : [], comparative: cfg.comparative || null, entityIds: cfg.entityIds,
  };
  const create = useMutation({
    mutationFn: () => api('/report-builder/definitions', { method: 'POST', body: { ...form, filterText: form.filterText || null, config } }),
    onSuccess: () => { setForm({ ...form, name: '', columns: [], filterText: '' }); setCfg(EMPTY_CONFIG); refresh(); },
  });
  const run = useMutation({ mutationFn: (id: string) => api(`/report-builder/definitions/${id}/run?entityId=${entity.id}&periodId=${period!.id}`), onSuccess: setResult });
  const clone = useMutation({ mutationFn: (d: any) => api(`/report-builder/definitions/${d.id}/clone`, { method: 'POST', body: { name: `${d.name} copy` } }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api(`/report-builder/definitions/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const toggleColumn = (c: string) => setForm({ ...form, columns: form.columns.includes(c) ? form.columns.filter((x) => x !== c) : [...form.columns, c] });
  const setFilter = (i: number, patch: object) => setCfg({ ...cfg, filters: cfg.filters.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const query = period ? 'entityId=' + entity.id + '&periodId=' + period.id : '';
  const resultSource = meta.data?.sources.find((s: any) => s.code === result?.source);
  const resultNumeric = resultSource ? (() => {
    const base = [...resultSource.numeric, ...Object.keys(result.labels ?? {})];
    return [...base, ...base.flatMap((n: string) => [n + '_cmp', n + '_change'])];
  })() : undefined;

  return (
    <div className="grid gap-4">
      {can('reports.build') && (
        <Card title="New report">
          <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Name"><input required className="field w-56" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Source">
                <select className="field" value={form.sourceCode} onChange={(e) => { setForm({ ...form, sourceCode: e.target.value, columns: [] }); setCfg(EMPTY_CONFIG); }}>
                  {meta.data?.sources.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}
                </select>
              </Field>
              <Field label="Compare with">
                <select className="field" value={cfg.comparative} disabled={!source?.key} onChange={(e) => setCfg({ ...cfg, comparative: e.target.value })}>
                  <option value="">No comparative</option><option value="PREVIOUS_PERIOD">Previous period</option><option value="PREVIOUS_YEAR">Same period last year</option>
                </select>
              </Field>
              <Field label="Group by">
                <select className="field" value={cfg.groupBy} onChange={(e) => setCfg({ ...cfg, groupBy: e.target.value })}>
                  <option value="">No grouping</option>{(source?.columns ?? []).filter((c: string) => !amounts.includes(c)).map((c: string) => <option key={c} value={c}>{humanize(c)}</option>)}
                </select>
              </Field>
              <Field label="Sort by">
                <span className="flex gap-1">
                  <select className="field" value={cfg.sortColumn} onChange={(e) => setCfg({ ...cfg, sortColumn: e.target.value })}>
                    <option value="">Source order</option>{available.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
                  </select>
                  <select className="field" value={cfg.sortDirection} onChange={(e) => setCfg({ ...cfg, sortDirection: e.target.value })}><option value="asc">Ascending</option><option value="desc">Descending</option></select>
                </span>
              </Field>
            </div>
            <Field label="Calculated fields (one per line: key = expression, e.g. net = closing_debit - closing_credit)">
              <textarea rows={2} className="field w-full font-mono text-[12px]" value={cfg.calculatedText} onChange={(e) => setCfg({ ...cfg, calculatedText: e.target.value })}
                placeholder={source?.numeric?.length ? source.numeric.slice(0, 2).join(' - ') : ''} />
            </Field>
            <fieldset className="text-[13px]">
              <legend className="font-medium">Filters</legend>
              {cfg.filters.map((f, i) => (
                <div key={i} className="mb-1 flex flex-wrap gap-1">
                  <select className="field" value={f.column} onChange={(e) => setFilter(i, { column: e.target.value })}><option value="">Column…</option>{available.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</select>
                  <select className="field" value={f.op} onChange={(e) => setFilter(i, { op: e.target.value })}>{OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  {!['blank', 'not_blank'].includes(f.op) && <input className="field w-36" value={f.value} onChange={(e) => setFilter(i, { value: e.target.value })} />}
                  <button type="button" className="btn btn-sm" onClick={() => setCfg({ ...cfg, filters: cfg.filters.filter((_, j) => j !== i) })}>Remove</button>
                </div>
              ))}
              {cfg.filters.length < 10 && <button type="button" className="btn btn-sm" onClick={() => setCfg({ ...cfg, filters: [...cfg.filters, { column: '', op: 'eq', value: '' }] })}>Add filter</button>}
            </fieldset>
            {entities.length > 1 && source?.key && (
              <fieldset className="text-[13px]">
                <legend className="font-medium">Add in other companies (same currency and dates, line by line; no eliminations)</legend>
                {entities.filter((e) => e.id !== entity.id).map((e) => (
                  <label key={e.id} className="me-3 inline-flex items-center gap-1">
                    <input type="checkbox" checked={cfg.entityIds.includes(e.id)} onChange={() => setCfg({ ...cfg, entityIds: cfg.entityIds.includes(e.id) ? cfg.entityIds.filter((x) => x !== e.id) : [...cfg.entityIds, e.id] })} /> {e.name} ({e.functional_currency})
                  </label>
                ))}
              </fieldset>
            )}
            <fieldset className="text-[13px]">
              <legend className="font-medium">Columns</legend>
              {available.map((c) => <label key={c} className="me-3 inline-flex items-center gap-1"><input type="checkbox" checked={form.columns.includes(c)} onChange={() => toggleColumn(c)} /> {humanize(c)}</label>)}
            </fieldset>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Only rows containing"><input className="field w-40" value={form.filterText} onChange={(e) => setForm({ ...form, filterText: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={form.isTemplate} onChange={(e) => setForm({ ...form, isTemplate: e.target.checked })} /> Save as template</label>
              <button type="submit" className="btn btn-primary" disabled={!form.columns.length || create.isPending}>Save</button>
              <FormError error={create.error} />
            </div>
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
                    <button type="button" className="text-accent hover:underline" disabled={!period} onClick={() => run.mutate(d.id)}>Run</button>
                    {period && ['xlsx', 'csv', 'pdf', 'pptx'].map((f) => (
                      <a key={f} className="text-accent hover:underline" href={'/api/report-builder/definitions/' + d.id + '/export?' + query + '&format=' + f}>{({ xlsx: 'Excel', csv: 'CSV', pdf: 'PDF', pptx: 'PowerPoint' } as Record<string, string>)[f]}</a>
                    ))}
                    {can('reports.build') && <button type="button" className="text-accent hover:underline" onClick={() => clone.mutate(d)}>Copy</button>}
                    {can('reports.build') && <button type="button" className="text-accent hover:underline" onClick={() => remove.mutate(d.id)}>Delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="px-4"><FormError error={run.error ?? remove.error ?? clone.error} /></div>
      </Card>
      {result && (
        <Card title={result.name}>
          <p className="px-4 pt-3 text-[12px] text-ink-2">
            {result.companies.join(' + ')}, {result.period.start} to {result.period.end}
            {result.comparative_period ? ', compared with ' + result.comparative_period : ''}{result.grouped_by ? ', grouped by ' + humanize(result.grouped_by) : ''}. {result.rows.length} line(s).
          </p>
          <Table columns={result.columns} rows={result.rows} numeric={resultNumeric} labels={result.labels} drill={result.drill} />
        </Card>
      )}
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
