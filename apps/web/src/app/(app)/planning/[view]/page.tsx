'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { notFound, useSearchParams } from 'next/navigation';
import { use, useEffect, useMemo, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { BudgetVarianceChart, type BudgetVarianceItem } from '@/components/financial-ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { FpaDashboard } from './fpa-dashboard';

function useVersions(kind?: string) {
  const { entity } = useWorkspace();
  return useQuery<any[]>({ queryKey: ['planning-versions', entity.id, kind ?? 'ALL'], queryFn: () => api(`/planning/versions?entityId=${entity.id}${kind ? `&kind=${kind}` : ''}`) });
}
const useReference = () => useQuery<any>({ queryKey: ['planning-reference'], queryFn: () => api('/planning/reference') });

function VersionPicker({ versions, value, onChange }: { versions: any[]; value: string; onChange: (id: string) => void }) {
  return (
    <select aria-label="Version" className="field" value={value} onChange={(e) => onChange(e.target.value)}>
      {versions.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.status_label})</option>)}
    </select>
  );
}

const DIRECTION: Record<string, string> = { FAVOURABLE: 'text-positive', ADVERSE: 'text-negative', ON_PLAN: 'text-ink-2' };

function Variance() {
  const { entity } = useWorkspace();
  const versions = useVersions();
  const [id, setId] = useState('');
  const [bucket, setBucket] = useState('MONTH');
  const list = versions.data ?? [];
  useEffect(() => { if (!id && list.length) setId(list[0].id); }, [id, list]);
  const report = useQuery<any>({ queryKey: ['variance', id, bucket], enabled: Boolean(id), queryFn: () => api(`/planning/versions/${id}/variance?bucket=${bucket}`) });
  if (versions.error) return <Card><ErrorState error={versions.error} onRetry={() => versions.refetch()} /></Card>;
  if (versions.data && !list.length) return <Card><EmptyState title="Nothing to compare yet"><Link className="text-accent hover:underline" href="/planning/budgets">Create a budget</Link> first.</EmptyState></Card>;
  const d = report.data;

  const varianceChartData: BudgetVarianceItem[] = (!d || !d.rows || !d.rows.length)
    ? []
    : d.rows.slice(0, 8).map((r: any) => ({
        periodLabel: r.code ? `${r.code} ${r.name}`.slice(0, 18) : r.name.slice(0, 18),
        actual: Number(r.actual || 0),
        budget: Number(r.plan || 0),
        isLowerBetter: Boolean(r.classification?.toLowerCase().includes('expense') || r.classification?.toLowerCase().includes('cost')),
      }));

  return (
    <Card
      title={d ? `Variance by account: ${d.plan_label} against ${d.actual_label}, through ${d.through ?? 'no closed month'}` : 'Variance by account'}
      actions={<span className="flex gap-2"><VersionPicker versions={list} value={id} onChange={setId} /><select aria-label="Grouping" className="field" value={bucket} onChange={(e) => setBucket(e.target.value)}><option value="MONTH">Monthly</option><option value="QUARTER">Quarterly</option><option value="YEAR">Annual</option></select></span>}
    >
      {report.error && <ErrorState error={report.error} onRetry={() => report.refetch()} />}
      {!d && !report.error && <Skeleton rows={7} />}
      {d && (d.rows.length ? (
        <>
          {varianceChartData.length > 0 && (
            <div className="p-4 border-b border-line bg-slate-50/50">
              <BudgetVarianceChart
                data={varianceChartData}
                measureName="Plan vs Actual Variance"
                currency={entity.functional_currency}
                height={260}
              />
            </div>
          )}
          <p className={`px-4 pt-3 text-[13px] font-medium ${DIRECTION[d.net_direction]}`}>Net effect on result: <Money value={d.net_impact} /></p>
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Account</th><th className="num">Plan</th><th className="num">Actual</th><th className="num">Variance</th><th className="num">%</th></tr></thead>
              <tbody>{d.rows.map((r: any) => (
                <tr key={r.key}><td>{r.code} {r.name}<span className="block text-[12px] text-ink-2">{r.classification}</span></td><td className="num"><Money value={r.plan} /></td><td className="num"><Money value={r.actual} /></td>
                  <td className={`num ${DIRECTION[r.direction]}`}><Money value={r.variance} /></td><td className="num">{r.variance_percent === null ? '—' : `${r.variance_percent}%`}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </>
      ) : <EmptyState title="No months to compare yet">Variance appears once a month of this version has passed.</EmptyState>)}
    </Card>
  );
}

function Forecasts() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const versions = useVersions('FORECAST');
  const reference = useReference();
  const [id, setId] = useState('');
  const list = versions.data ?? [];
  useEffect(() => { if (!id && list.length) setId(list[0].id); }, [id, list]);
  const today = new Date();
  const [form, setForm] = useState({ name: '', startMonth: `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, '0')}-01`, months: '12', isRolling: false });
  const [run, setRun] = useState({ method: '', view: '', window: '', confidence: '' });
  const refresh = () => { client.invalidateQueries({ queryKey: ['planning-versions'] }); client.invalidateQueries({ queryKey: ['forecast-accuracy'] }); };
  const create = useMutation({
    mutationFn: () => api('/planning/versions', { method: 'POST', body: { entityId: entity.id, kind: 'FORECAST', name: form.name, startMonth: form.startMonth, months: Number(form.months), isRolling: form.isRolling } }),
    onSuccess: (r) => { setForm({ ...form, name: '' }); setId(r.id); refresh(); },
  });
  const statistical = useMutation<any>({
    mutationFn: () => api(`/planning/versions/${id}/statistical`, { method: 'POST', body: { method: run.method, view: run.view, window: run.window || null, confidence: run.confidence || null } }),
    onSuccess: refresh,
  });
  const accuracy = useQuery<any>({ queryKey: ['forecast-accuracy', id], enabled: Boolean(id), queryFn: () => api(`/planning/versions/${id}/accuracy`) });
  const current = list.find((v) => v.id === id);
  const method = reference.data?.methods.find((m: any) => m.code === run.method);
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div>
        <Card title="Forecast versions">
          {versions.error && <ErrorState error={versions.error} onRetry={() => versions.refetch()} />}
          {list.length ? (
            <table className="fin-table">
              <thead><tr><th>Name</th><th>Start</th><th className="num">Months</th><th className="num">Lines</th><th>Status</th></tr></thead>
              <tbody>{list.map((v) => <tr key={v.id} aria-selected={v.id === id}><td><Link href={`/planning/budgets/${v.id}`} className="text-accent hover:underline">{v.name}</Link></td><td>{v.start_month}</td><td className="num">{v.months}</td><td className="num">{v.line_count}</td><td><StatusBadge status={v.status} /></td></tr>)}</tbody>
            </table>
          ) : !versions.isPending && <EmptyState title="No forecasts yet" />}
        </Card>
        {id && (
          <Card title="Forecast accuracy against actuals" className="mt-4" actions={<VersionPicker versions={list} value={id} onChange={setId} />}>
            {accuracy.error && <ErrorState error={accuracy.error} onRetry={() => accuracy.refetch()} />}
            {accuracy.data && (accuracy.data.overall ? (
              <dl className="grid gap-3 p-4 text-[13px] sm:grid-cols-4">
                {[['Accuracy', accuracy.data.overall.accuracy_percent, '%'], ['Weighted error', accuracy.data.overall.wape_percent, '%'], ['Average error', accuracy.data.overall.mape_percent, '%'], ['Bias', accuracy.data.overall.bias, '']].map(([k, v, s]) => (
                  <div key={k}><dt className="text-ink-2">{k}</dt><dd className="tabular text-lg font-medium">{v === null ? 'Not available' : `${v}${s}`}</dd></div>
                ))}
              </dl>
            ) : <EmptyState title="No months to score yet">Accuracy appears once forecast months have passed.</EmptyState>)}
          </Card>
        )}
      </div>
      {can('planning.edit') && (
        <div className="space-y-4">
          <Card title="New forecast">
            <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
              <Field label="Name"><input required className="field w-full" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="First month" hint="The first day of a month."><input required type="date" className="field w-full" value={form.startMonth} onChange={(e) => setForm({ ...form, startMonth: e.target.value })} /></Field>
              <Field label="Months"><input required inputMode="numeric" className="field w-full" value={form.months} onChange={(e) => setForm({ ...form, months: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={form.isRolling} onChange={(e) => setForm({ ...form, isRolling: e.target.checked })} /> Rolling forecast</label>
              <FormError error={create.error} />
              <button className="btn btn-primary justify-center" disabled={create.isPending}>Create</button>
            </form>
          </Card>
          {current?.is_editable && reference.data && (
            <Card title={`Fill ${current.name}`}>
              <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); statistical.mutate(); }}>
                <Field label="Method"><select required className="field w-full" value={run.method} onChange={(e) => setRun({ ...run, method: e.target.value })}><option value="">Choose…</option>{reference.data.methods.map((m: any) => <option key={m.code} value={m.code}>{m.label}</option>)}</select></Field>
                {method && <p className="text-[12px] text-ink-2">{method.description} {method.formula}</p>}
                <Field label="Accounts"><select required className="field w-full" value={run.view} onChange={(e) => setRun({ ...run, view: e.target.value })}><option value="">Choose…</option>{reference.data.views.map((v: any) => <option key={v.code} value={v.code}>{v.label}</option>)}</select></Field>
                {method?.uses_window ? <Field label={method.window_label ?? 'Window'}><input inputMode="numeric" className="field w-full" placeholder={String(method.default_window ?? '')} value={run.window} onChange={(e) => setRun({ ...run, window: e.target.value })} /></Field> : null}
                {method?.supports_interval ? <Field label="Confidence %"><select className="field w-full" value={run.confidence} onChange={(e) => setRun({ ...run, confidence: e.target.value })}><option value="">Default</option>{reference.data.confidence.map((c: any) => <option key={c.percent} value={c.percent}>{c.percent}</option>)}</select></Field> : null}
                <FormError error={statistical.error} />
                {statistical.data && <p role="status" className="text-[13px]">Wrote {statistical.data.written} figures from posted history. {statistical.data.skipped.length} accounts lacked the history and stayed empty.</p>}
                <button className="btn justify-center" disabled={statistical.isPending}>Run</button>
              </form>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function Scenarios() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const versions = useVersions();
  const reference = useReference();
  const scenarios = useQuery<any[]>({ queryKey: ['planning-scenarios', entity.id], queryFn: () => api(`/planning/scenarios?entityId=${entity.id}`) });
  const [form, setForm] = useState({ name: '', typeCode: '', baseVersionId: '', viewCode: '', percent: '' });
  const [chosen, setChosen] = useState<string[]>([]);
  const refresh = () => client.invalidateQueries({ queryKey: ['planning-scenarios'] });
  const create = useMutation({
    mutationFn: () => api('/planning/scenarios', {
      method: 'POST',
      body: { entityId: entity.id, baseVersionId: form.baseVersionId, typeCode: form.typeCode, name: form.name, adjustments: form.viewCode && form.percent ? [{ viewCode: form.viewCode, percent: form.percent }] : [] },
    }),
    onSuccess: () => { setForm({ ...form, name: '', percent: '' }); refresh(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`/planning/scenarios/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const comparison = useQuery<any>({
    queryKey: ['planning-compare', chosen.join(',')], enabled: chosen.length > 0,
    queryFn: () => api(`/planning/scenarios/compare?ids=${chosen.join(',')}`),
  });
  const toggle = (id: string, on: boolean) => setChosen(on ? [...chosen, id] : chosen.filter((c) => c !== id));
  const d = comparison.data;
  return (
    <>
      <Card title="Scenarios">
        <p className="px-4 pt-3 text-[13px] text-ink-2">Scenario figures are assumptions, not actuals. Tick scenarios on the same base version to compare them.</p>
        {scenarios.error && <ErrorState error={scenarios.error} onRetry={() => scenarios.refetch()} />}
        {scenarios.data?.length ? (
          <table className="fin-table">
            <thead><tr><th><span className="sr-only">Compare</span></th><th>Name</th><th>Type</th><th>Base version</th><th>Adjustments</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>{scenarios.data.map((s) => (
              <tr key={s.id}>
                <td><input type="checkbox" aria-label={`Compare ${s.name}`} checked={chosen.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} /></td>
                <td>{s.name}</td><td>{s.type_label}</td><td>{s.base_version_name}</td>
                <td>{s.adjustments.map((a: any) => `${a.view_label ?? a.account_name} ${a.percent}%`).join(', ') || '—'}</td>
                <td className="text-end">{can('planning.edit') && <button className="text-accent hover:underline" onClick={() => remove.mutate(s.id)}>Remove</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : !scenarios.isPending && <EmptyState title="No scenarios yet" />}
        <FormError error={remove.error} />
      </Card>
      {comparison.error && <Card className="mt-4"><ErrorState error={comparison.error} /></Card>}
      {d && (
        <Card title={`Comparison on ${d.version.name}`} className="mt-4">
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Group</th><th className="num">Base</th>{d.scenarios.map((s: any) => <th key={s.id} className="num">{s.name}</th>)}</tr></thead>
              <tbody>
                {d.groups.map((g: string, i: number) => <tr key={g}><td>{g}</td><td className="num"><Money value={d.base.groups[i].amount} /></td>{d.scenarios.map((s: any) => <td key={s.id} className="num"><Money value={s.groups[i].amount} /></td>)}</tr>)}
                <tr className="font-medium"><td>Net result</td><td className="num"><Money value={d.base.net_result} /></td>{d.scenarios.map((s: any) => <td key={s.id} className="num"><Money value={s.net_result} /></td>)}</tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {can('planning.edit') && reference.data && versions.data && (
        <Card title="New scenario" className="mt-4">
          <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Name"><input required className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Type"><select required className="field" value={form.typeCode} onChange={(e) => setForm({ ...form, typeCode: e.target.value })}><option value="">Choose…</option>{reference.data.scenarioTypes.map((t: any) => <option key={t.code} value={t.code}>{t.label}</option>)}</select></Field>
            <Field label="Base version"><select required className="field" value={form.baseVersionId} onChange={(e) => setForm({ ...form, baseVersionId: e.target.value })}><option value="">Choose…</option>{versions.data.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
            <Field label="Adjust view"><select className="field" value={form.viewCode} onChange={(e) => setForm({ ...form, viewCode: e.target.value })}><option value="">None</option>{reference.data.views.map((v: any) => <option key={v.code} value={v.code}>{v.label}</option>)}</select></Field>
            <Field label="By %"><input inputMode="decimal" className="field w-24 text-end" value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} /></Field>
            <button className="btn">Add</button>
          </form>
          <FormError error={create.error} />
        </Card>
      )}
    </>
  );
}

const VIEWS: Record<string, [string, () => React.ReactNode]> = { variance: ['Variance analysis', Variance], forecasts: ['Forecasts', Forecasts], scenarios: ['Scenarios', Scenarios] };

export default function PlanningViewPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = use(params);
  const focus = useSearchParams().get('focus');
  const screen = VIEWS[view];
  if (!screen) notFound();
  const [title, View] = screen;
  // FP&A opens on the dashboard, with the account-by-account variance under it; ?focus=variance (Budget vs Actual &
  // Variance in the menu) shows the variance alone.
  if (view === 'variance' && focus === 'variance') {
    return (
      <>
        <PageHeader title="Budget vs Actual & Variance" description="Account by account against the budget, favourable or adverse by the account's nature. No percentage is given on a zero budget." />
        <FinancialContext />
        <Variance />
      </>
    );
  }
  if (view === 'variance') {
    return (
      <>
        <FpaDashboard />
        <div id="variance-detail" className="mt-4 scroll-mt-4"><Variance /></div>
      </>
    );
  }
  return (
    <>
      <PageHeader title={title} actions={<Link className="btn" href="/planning">Planning home</Link>} />
      <FinancialContext />
      <View />
    </>
  );
}
