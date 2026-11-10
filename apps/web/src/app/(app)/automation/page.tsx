'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, Money, PageHeader, Skeleton } from '@/components/ui';
import { WorkflowEditor } from '@/components/workflow-editor';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const TABS: [string, string][] = [['exceptions', 'Exceptions'], ['rules', 'Rules'], ['approvals', 'Approval routing'], ['jobs', 'Jobs and history']];
const TONE: Record<string, string> = { positive: 'bg-positive-soft text-positive', warning: 'bg-warning-soft text-warning', negative: 'bg-negative-soft text-negative' };

function Rule({ check, rule, severities, manage, onChange }: { check: any; rule: any; severities: any[]; manage: boolean; onChange: (body: object) => void }) {
  const [threshold, setThreshold] = useState(String(rule?.threshold ?? check.default_threshold));
  const [severity, setSeverity] = useState(rule?.severity_code ?? severities[1]?.code ?? '');
  const active = Boolean(rule?.is_active);
  return (
    <tr>
      <td>{check.label}<span className="block text-[12px] text-ink-2">{check.description}</span></td>
      <td><label className="text-[12px] text-ink-2">{check.threshold_label}<input disabled={!manage} inputMode="numeric" className="field ms-2 w-20 text-end" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label></td>
      <td><select aria-label={`Severity of ${check.label}`} disabled={!manage} className="field" value={severity} onChange={(e) => setSeverity(e.target.value)}>{severities.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}</select></td>
      <td className="whitespace-nowrap text-end">{manage && <button className="btn" onClick={() => onChange({ checkCode: check.code, threshold, severityCode: severity, isActive: !active })}>{active ? 'Switch off' : 'Switch on'}</button>}{manage && active && <button className="btn ms-1" onClick={() => onChange({ checkCode: check.code, threshold, severityCode: severity, isActive: true })}>Save</button>}</td>
    </tr>
  );
}

function Automation() {
  const { can, user } = useWorkspace();
  const view = useSearchParams().get('view') ?? 'exceptions';
  const client = useQueryClient();
  const data = useQuery<any>({ queryKey: ['automation'], queryFn: () => api('/automation') });
  const refresh = () => client.invalidateQueries({ queryKey: ['automation'] });
  const run = useMutation<any>({ mutationFn: () => api('/automation/run', { method: 'POST', body: {} }), onSuccess: refresh });
  const setRule = useMutation({ mutationFn: (body: object) => api('/automation/rules', { method: 'PUT', body }), onSuccess: refresh });
  const dismiss = useMutation({
    mutationFn: (id: string) => { const note = window.prompt('Why dismiss this?'); return note ? api(`/automation/exceptions/${id}/dismiss`, { method: 'POST', body: { note } }) : Promise.resolve(); },
    onSuccess: refresh,
  });
  const [route, setRoute] = useState({ minAmount: '', roleCode: '' });
  const addRoute = useMutation({ mutationFn: () => api('/automation/approval-rules', { method: 'POST', body: route }), onSuccess: () => { setRoute({ minAmount: '', roleCode: '' }); refresh(); } });
  const removeRoute = useMutation({ mutationFn: (id: string) => api(`/automation/approval-rules/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const manage = can('automation.manage');
  const d = data.data;
  return (
    <>
      <PageHeader title="Automation" description="Checks read your real records and open exceptions. Nothing here posts to the ledger." actions={manage && <button className="btn btn-primary" disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? 'Running…' : 'Run checks now'}</button>} />
      <nav aria-label="Automation" className="mb-4 flex flex-wrap gap-1">{TABS.map(([key, label]) => <Link key={key} href={`/automation?view=${key}`} aria-current={view === key ? 'page' : undefined} className={`btn ${view === key ? 'btn-primary' : ''}`}>{label}</Link>)}</nav>
      <FormError error={run.error} />
      {run.data && <p role="status" className="mb-3 text-[13px]">{run.data.checks} checks ran and found {run.data.found} items.</p>}
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {!d && !data.error && <Card><Skeleton rows={6} /></Card>}
      {d && view === 'exceptions' && (
        <Card title="Exceptions">
          {d.exceptions.length ? (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Exception</th><th>Check</th><th>Severity</th><th>Last seen</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
                <tbody>{d.exceptions.map((e: any) => (
                  <tr key={e.id}><td>{e.link ? <Link className="text-accent hover:underline" href={e.link}>{e.title}</Link> : e.title}{e.resolution_note && <span className="block text-[12px] text-ink-2">{e.resolution_note}</span>}</td><td>{e.check_label}</td><td><span className={`rounded px-1.5 py-0.5 text-[12px] ${TONE[e.tone] ?? ''}`}>{e.severity}</span></td><td className="whitespace-nowrap">{formatDate(e.last_seen_at, user.locale, user.timeZone)}</td><td>{e.status}</td>
                    <td className="text-end">{manage && e.status === 'OPEN' && <button className="text-accent hover:underline" onClick={() => dismiss.mutate(e.id)}>Dismiss</button>}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState title="No exceptions">Switch on a rule and run the checks.</EmptyState>}
          <FormError error={dismiss.error} />
        </Card>
      )}
      {d && view === 'rules' && (
        <Card title="Rules">
          <table className="fin-table"><thead><tr><th>Check</th><th>Threshold</th><th>Severity</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{d.checks.map((c: any) => <Rule key={c.code} check={c} rule={d.rules.find((r: any) => r.check_code === c.code)} severities={d.severities} manage={manage} onChange={(body) => setRule.mutate(body)} />)}</tbody></table>
          <FormError error={setRule.error} />
        </Card>
      )}
      {d && view === 'approvals' && (
        <Card title="Approval routing">
          <p className="px-4 pt-3 text-[13px] text-ink-2">Adds a required role above an amount in the functional currency. The rule that a preparer cannot approve their own journal always applies as well.</p>
          {d.approvals.length ? (
            <table className="fin-table"><thead><tr><th className="num">From amount</th><th>Must be approved by</th><th><span className="sr-only">Action</span></th></tr></thead>
              <tbody>{d.approvals.map((r: any) => <tr key={r.id}><td className="num"><Money value={r.min_amount} /></td><td>{r.role_name}</td><td className="text-end">{manage && <button className="text-accent hover:underline" onClick={() => removeRoute.mutate(r.id)}>Remove</button>}</td></tr>)}</tbody></table>
          ) : <EmptyState title="No routing rules" />}
          {manage && (
            <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); addRoute.mutate(); }}>
              <Field label="From amount"><input required inputMode="decimal" className="field text-end" value={route.minAmount} onChange={(e) => setRoute({ ...route, minAmount: e.target.value })} /></Field>
              <Field label="Role"><select required className="field" value={route.roleCode} onChange={(e) => setRoute({ ...route, roleCode: e.target.value })}><option value="">Choose…</option>{d.roles.map((r: any) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></Field>
              <button className="btn">Add</button>
            </form>
          )}
          <FormError error={addRoute.error ?? removeRoute.error} />
        </Card>
      )}
      {d && view === 'approvals' && <div className="mt-4"><WorkflowEditor /></div>}
      {d && view === 'jobs' && (
        <div className="space-y-4">
          <Card title="Scheduled jobs">
            <p className="px-4 pt-3 text-[13px] text-ink-2">These run inside one API instance. Running several instances would need a shared lock, which is not built.</p>
            <table className="fin-table"><thead><tr><th>Job</th><th className="num">Every (minutes)</th><th>Last run</th><th>Status</th></tr></thead>
              <tbody>{d.jobs.map((j: any) => <tr key={j.code}><td>{j.label}</td><td className="num">{j.interval_minutes}</td><td>{formatDate(j.last_run_at, user.locale, user.timeZone)}</td><td>{j.is_active ? 'On' : 'Off'}</td></tr>)}</tbody></table>
          </Card>
          <Card title="Automation history">
            {d.runs.length ? <table className="fin-table"><thead><tr><th>Started</th><th>Status</th><th>Result</th></tr></thead><tbody>{d.runs.map((r: any) => <tr key={r.id}><td className="whitespace-nowrap">{formatDate(r.started_at, user.locale, user.timeZone)}</td><td>{r.status}</td><td>{r.summary ?? '—'}</td></tr>)}</tbody></table> : <EmptyState title="Nothing has run yet" />}
          </Card>
        </div>
      )}
    </>
  );
}

export default function AutomationPage() {
  return <Suspense fallback={<Skeleton rows={6} />}><Automation /></Suspense>;
}
