'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Check, CheckCircle2, CircleDot, ClipboardCheck, ClipboardList, Clock, Download, FileText, Filter, Flag, Layers, Lightbulb, ListChecks, MoreHorizontal, Plus, Printer, ShieldAlert, Sparkles, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Takeaways } from '@/components/corporate/figures';
import { Donut } from '@/components/donut';
import { Metric, Panel } from '@/components/finance';
import { Card, Drawer, EmptyState, ErrorState, Field, FormError, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

type Form = 'item' | 'finding' | 'action' | 'document';
const TABS = [['overview', 'Overview'], ['checklists', 'Checklists'], ['findings', 'Findings'], ['documents', 'Documents'], ['actions', 'Issues & Actions'], ['reports', 'Reports']] as const;
const RISK_TONE: Record<number, string> = {
  3: 'bg-rose-50 text-rose-700 border border-rose-200/60',
  2: 'bg-amber-50 text-amber-700 border border-amber-200/60',
  1: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60',
};

function Risk({ code, levels }: { code: string | null; levels: any[] }) {
  const level = levels.find((l) => l.code === code);
  if (!level) return <span className="text-[12px] text-slate-400">None open</span>;
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${RISK_TONE[Number(level.severity_rank)] ?? 'bg-slate-100 text-slate-700'}`}>
      {level.label}
    </span>
  );
}

function Bar({ pct }: { pct: number | null }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="h-2 w-28 rounded-full bg-slate-100 overflow-hidden" aria-hidden>
        <span className="block h-2 rounded-full bg-[#10b981] transition-all" style={{ width: `${pct ?? 0}%` }} />
      </span>
      <span className="tabular font-semibold text-[12px] text-slate-700">{pct === null ? '—' : `${pct}%`}</span>
    </span>
  );
}

function NewEntry({ kind, data, onClose }: { kind: Form; data: any; onClose: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState<Record<string, string>>({ areaCode: data.options.areas[0]?.code ?? '', riskCode: data.options.risk_levels.at(-1)?.code ?? '' });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const path = { item: 'tasks', finding: 'findings', action: 'actions', document: 'documents' }[kind];
  const body = {
    item: { areaCode: form.areaCode, title: form.title, ownerName: form.ownerName || null, dueOn: form.dueOn || null },
    finding: { areaCode: form.areaCode, title: form.title, detail: form.detail || null, riskCode: form.riskCode, ownerName: form.ownerName || null },
    action: { title: form.title, findingId: form.findingId || null, ownerName: form.ownerName || null, dueOn: form.dueOn || null },
    document: { areaCode: form.areaCode, title: form.title, location: form.location },
  }[kind];
  const save = useMutation({
    mutationFn: () => api(`/deals/${data.deal.id}/${path}`, { method: 'POST', body }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ['diligence', data.deal.id] }); client.invalidateQueries({ queryKey: ['deals'] }); onClose(); },
  });
  const title = { item: 'Add checklist item', finding: 'Log a finding', action: 'Create action', document: 'Add document' }[kind];
  const area = <Field label={kind === 'document' ? 'Category' : 'Area'}><select required className="field w-full" value={form.areaCode} onChange={set('areaCode')}>{data.options.areas.map((a: any) => <option key={a.code} value={a.code}>{a.label}</option>)}</select></Field>;
  return (
    <Drawer title={title} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {kind !== 'action' && area}
        <Field label={kind === 'document' ? 'Document name' : 'Title'}><input required className="field w-full" value={form.title ?? ''} onChange={set('title')} /></Field>
        {kind === 'finding' && <>
          <Field label="Risk"><select required className="field w-full" value={form.riskCode} onChange={set('riskCode')}>{data.options.risk_levels.map((l: any) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></Field>
          <Field label="Detail (optional)"><textarea className="field min-h-20 w-full" value={form.detail ?? ''} onChange={set('detail')} /></Field>
        </>}
        {kind === 'action' && data.findings.some((f: any) => !f.resolved_at) && (
          <Field label="For finding (optional)"><select className="field w-full" value={form.findingId ?? ''} onChange={set('findingId')}><option value="">None</option>{data.findings.filter((f: any) => !f.resolved_at).map((f: any) => <option key={f.id} value={f.id}>{f.title}</option>)}</select></Field>
        )}
        {kind === 'document' && <Field label="Where it is held" hint="A data-room path or link. The file stays in the data room."><input required className="field w-full" value={form.location ?? ''} onChange={set('location')} /></Field>}
        {kind !== 'document' && <Field label="Owner (optional)"><input className="field w-full" value={form.ownerName ?? ''} onChange={set('ownerName')} /></Field>}
        {(kind === 'item' || kind === 'action') && <Field label="Due (optional)"><input type="date" className="field w-full" value={form.dueOn ?? ''} onChange={set('dueOn')} /></Field>}
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{title}</button>
      </form>
    </Drawer>
  );
}

function Diligence() {
  const { entity, user, can } = useWorkspace();
  const client = useQueryClient();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const [checklistArea, setChecklistArea] = useState<string>('ALL');
  const [findingRisk, setFindingRisk] = useState<string>('ALL');
  const [findingStatus, setFindingStatus] = useState<string>('ALL');
  const [docArea, setDocArea] = useState<string>('ALL');
  const [adding, setAdding] = useState<Form | null>(null);
  const [resolving, setResolving] = useState<any>(null);
  const deals = useQuery<any[]>({ queryKey: ['deals', entity.id], queryFn: () => api(`/deals?entityId=${entity.id}`) });
  // Without a choice, the first open deal that has diligence under way, else the first open deal.
  const dealId = params.get('deal') ?? (deals.data?.find((d) => !d.is_closed && d.tasks > 0) ?? deals.data?.find((d) => !d.is_closed) ?? deals.data?.[0])?.id ?? null;
  const dd = useQuery<any>({ queryKey: ['diligence', dealId], enabled: Boolean(dealId), queryFn: () => api(`/deals/${dealId}/diligence`) });
  const refresh = () => client.invalidateQueries({ queryKey: ['diligence', dealId] });
  const patch = useMutation({ mutationFn: ({ url, body }: { url: string; body: object }) => api(url, { method: 'PATCH', body }), onSuccess: refresh });
  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    router.replace(`${path}?${next.toString()}`, { scroll: false });
  };
  const d = dd.data;
  const manage = can('deals.manage');
  const levels = d?.options.risk_levels ?? [];
  const areaLabel = (code: string) => d?.options.areas.find((a: any) => a.code === code)?.label ?? code;
  const statusLabel = (code: string) => d?.options.document_statuses.find((s: any) => s.code === code)?.label ?? code;
  const rank = (code: string) => Number(levels.find((l: any) => l.code === code)?.severity_rank ?? 0);
  const open = (d?.findings ?? []).filter((f: any) => !f.resolved_at).sort((a: any, b: any) => rank(b.risk_code) - rank(a.risk_code));
  const today = new Date().toISOString().slice(0, 10);
  const t = d?.totals;
  const insights = d ? [
    `${t.done} of ${t.items} checklist items are complete (${t.progress_pct ?? 0}%), with ${t.in_progress} in progress and ${t.not_started} not started.`,
    open.length ? `${open.length} finding${open.length === 1 ? ' is' : 's are'} open, ${t.high_risk_open} of them ${levels.find((l: any) => l.is_high)?.label.toLowerCase() ?? 'high'} risk.` : 'No finding is open.',
    ...d.areas.filter((a: any) => a.risk_code && levels.find((l: any) => l.code === a.risk_code)?.is_high).map((a: any) => `${a.label} carries a high-risk finding and is ${a.progress_pct ?? 0}% complete.`),
    ...(t.overdue_actions ? [`${t.overdue_actions} action${t.overdue_actions === 1 ? ' is' : 's are'} past due.`] : []),
    `${t.documents_reviewed} of ${t.documents} documents in the register have been reviewed.`,
  ] : [];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3.5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-50/90 text-[#2563eb] border border-blue-100/70 shadow-2xs">
            <ClipboardCheck size={22} aria-hidden />
          </span>
          <div>
            <div className="mb-1 text-[12px] font-medium text-slate-500">
              Investment Banking / Due Diligence
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Due Diligence</h1>
            <p className="mt-0.5 text-[13px] text-slate-500">
              Conduct, track and manage financial, legal, tax and operational due diligence for transactions.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1 text-[13px] shadow-xs">
            <span className="text-slate-500 font-medium">Deal</span>
            <select
              className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer"
              value={dealId ?? ''}
              onChange={(e) => go({ deal: e.target.value })}
            >
              {deals.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/60 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            In Progress
          </span>
          <button className="btn h-9 px-2.5 rounded-xl border-slate-200 text-slate-500 hover:text-slate-800" aria-label="More options">
            <MoreHorizontal size={16} />
          </button>
          {manage && d && (
            <button className="btn btn-primary h-9 rounded-xl px-4 font-semibold shadow-sm" onClick={() => setAdding('item')}>
              <Plus size={16} aria-hidden />
              New Due Diligence
            </button>
          )}
        </div>
      </div>
      <nav aria-label="Due diligence sections" className="mb-4 flex gap-2 overflow-x-auto border-b border-slate-200/80">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            aria-current={id === tab ? 'page' : undefined}
            onClick={() => go({ tab: id === 'overview' ? null : id })}
            className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 text-[14px] font-semibold transition-all ${
              id === tab
                ? 'border-[#2563eb] text-[#2563eb]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {(deals.error || dd.error) && <Card><ErrorState error={deals.error ?? dd.error} onRetry={() => { deals.refetch(); dd.refetch(); }} /></Card>}
      {deals.data && !deals.data.length && <Card><EmptyState title="No deals yet">Create a deal under Deal Management, then track its diligence here.</EmptyState></Card>}
      {dealId && !d && !dd.error && <Card><Skeleton rows={8} /></Card>}

      {d && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Metric label="Overall progress" icon={ClipboardList} tint="bg-blue-50 text-blue-600" value={t.progress_pct === null ? 'n/a' : `${t.progress_pct}%`} change={<Bar pct={t.progress_pct} />} />
            <Metric label="Completed items" icon={CheckCircle2} tint="bg-emerald-50 text-emerald-600" value={`${t.done} / ${t.items}`} />
            <Metric label="Open items" icon={Clock} tint="bg-purple-50 text-purple-600" value={String(t.open_items)} sub={`${t.in_progress} in progress`} />
            <Metric label="High risk findings" icon={AlertTriangle} tint="bg-rose-50 text-rose-600" value={String(t.high_risk_open)} sub={`${t.open_findings} open in all`} />
            <Metric label="Open actions" icon={Flag} tint="bg-amber-50 text-amber-600" value={String(t.open_actions)} sub={t.overdue_actions ? `${t.overdue_actions} overdue` : undefined} />
          </div>

          {tab === 'overview' && <>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
              <Panel title="Due Diligence Areas" icon={Layers} info="Progress is checklist items done over items listed. Risk is the most serious open finding in the area.">
                {d.areas.length ? (
                  <div className="overflow-x-auto">
                    <table className="fin-table text-[13px]">
                      <thead><tr><th>Area</th><th>Progress</th><th className="num">Items</th><th className="num">Open findings</th><th>Risk</th></tr></thead>
                      <tbody>{d.areas.map((a: any) => (
                        <tr key={a.code}><td className="font-medium">{a.label}</td><td><Bar pct={a.progress_pct} /></td><td className="num tabular">{a.done} / {a.items}</td><td className="num tabular">{a.open_findings}</td><td><Risk code={a.risk_code} levels={levels} /></td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <EmptyState title="No checklist yet">Add checklist items by area to track progress.</EmptyState>}
              </Panel>
              <div className="space-y-4">
                <Panel title="Due Diligence Progress" icon={CircleDot}>
                  <Donut caption="Checklist items by status" centre={<><span className="text-[20px] font-semibold tabular">{t.progress_pct ?? 0}%</span><span className="text-[11px] text-ink-2">Complete</span></>}
                    slices={[['Completed', t.done], ['In progress', t.in_progress], ['Not started', t.not_started]].map(([label, n]) => ({ label: label as string, value: n as number, display: `${n} (${t.items ? (((n as number) / t.items) * 100).toFixed(0) : 0}%)` }))} />
                </Panel>
                <Panel
                  title={`Key Findings (${open.length})`}
                  icon={AlertTriangle}
                  actions={open.length > 0 ? <button className="text-[13px] font-semibold text-[#2563eb] hover:underline flex items-center gap-1" onClick={() => go({ tab: 'findings' })}>View All →</button> : undefined}
                >
                  {open.length ? (
                    <ul className="divide-y divide-slate-100 text-[13px]">{open.slice(0, 3).map((f: any) => (
                      <li key={f.id} className="flex items-center justify-between gap-2 py-2.5">
                        <span className="flex items-center gap-2 text-slate-700 font-medium">
                          <AlertTriangle size={15} className="shrink-0 text-amber-500" aria-hidden />
                          {f.title}
                        </span>
                        <Risk code={f.risk_code} levels={levels} />
                      </li>
                    ))}</ul>
                  ) : <p className="text-[13px] text-slate-500">No open findings.</p>}
                </Panel>
                <Panel
                  title="AI Due Diligence Insights"
                  icon={Sparkles}
                  actions={<span className="rounded-full bg-[#2563eb] px-2.5 py-0.5 text-[11px] font-bold text-white uppercase tracking-wider">AI</span>}
                >
                  <ul className="space-y-3 text-[13px] text-slate-700">
                    {insights.map((insight, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#2563eb]" />
                        <span className="leading-snug">{insight}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
            </div>
            <Panel title={`Recent Documents (${d.documents.length})`} icon={FileText} actions={manage ? <button className="btn btn-primary h-8 px-3 text-xs" onClick={() => setAdding('document')}><Plus size={13} aria-hidden />Upload Documents</button> : undefined}>
              <DocumentTable rows={d.documents.slice(0, 5)} areaLabel={areaLabel} statusLabel={statusLabel} statuses={d.options.document_statuses} manage={false} onStatus={() => {}} />
            </Panel>
            <QuickActions onAdd={manage ? setAdding : null} />
          </>}

          {tab === 'checklists' && (() => {
            const filteredTasks = checklistArea === 'ALL' ? d.tasks : d.tasks.filter((x: any) => x.area_code === checklistArea);
            const areasWithTasks = d.options.areas.filter((a: any) => filteredTasks.some((x: any) => x.area_code === a.code));
            return (
              <Panel
                title="Checklists"
                icon={ListChecks}
                actions={manage ? <button className="btn btn-primary" onClick={() => setAdding('item')}><Plus size={14} aria-hidden />Add item</button> : undefined}
              >
                <div className="mb-4 flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
                  <button
                    onClick={() => setChecklistArea('ALL')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${checklistArea === 'ALL' ? 'bg-[#2563eb] text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    All Workstreams ({d.tasks.length})
                  </button>
                  {d.options.areas.map((a: any) => {
                    const count = d.tasks.filter((x: any) => x.area_code === a.code).length;
                    if (!count) return null;
                    return (
                      <button
                        key={a.code}
                        onClick={() => setChecklistArea(a.code)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${checklistArea === a.code ? 'bg-[#2563eb] text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                      >
                        {a.label} ({count})
                      </button>
                    );
                  })}
                </div>
                {filteredTasks.length ? areasWithTasks.map((a: any) => (
                  <div key={a.code} className="mb-4">
                    <h3 className="mb-1 text-[13px] font-semibold text-slate-800">{a.label}</h3>
                    <table className="fin-table text-[13px]">
                      <thead><tr><th>Item</th><th>Owner</th><th>Due</th><th>Evidence</th><th>Status</th></tr></thead>
                      <tbody>{filteredTasks.filter((x: any) => x.area_code === a.code).map((x: any) => (
                        <tr key={x.id}>
                          <td className="font-medium text-slate-800">{x.title}</td>
                          <td>{x.owner_name ?? '—'}</td>
                          <td className="tabular">{x.due_on ? formatDate(x.due_on, user.locale) : '—'}</td>
                          <td>{x.evidence_reference ?? '—'}</td>
                          <td>{manage ? (
                            <select
                              className="field"
                              aria-label={`Status of ${x.title}`}
                              value={x.is_done ? 'done' : x.started_at ? 'started' : 'new'}
                              onChange={(e) => patch.mutate({ url: `/deals/tasks/${x.id}`, body: e.target.value === 'done' ? { isDone: true } : { isDone: false, started: e.target.value === 'started' } })}
                            >
                              <option value="new">Not started</option>
                              <option value="started">In progress</option>
                              <option value="done">Completed</option>
                            </select>
                          ) : x.is_done ? 'Completed' : x.started_at ? 'In progress' : 'Not started'}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )) : <EmptyState title="No checklist items found for this workstream" />}
                <FormError error={patch.error} />
              </Panel>
            );
          })()}

          {tab === 'findings' && (() => {
            const filteredFindings = d.findings.filter((f: any) => {
              if (findingRisk !== 'ALL' && f.risk_code !== findingRisk) return false;
              if (findingStatus === 'OPEN' && f.resolved_at) return false;
              if (findingStatus === 'RESOLVED' && !f.resolved_at) return false;
              return true;
            });
            return (
              <Panel
                title="Findings"
                icon={AlertTriangle}
                actions={manage ? <button className="btn btn-primary" onClick={() => setAdding('finding')}><Plus size={14} aria-hidden />Log finding</button> : undefined}
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => setFindingRisk('ALL')}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${findingRisk === 'ALL' ? 'bg-[#2563eb] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                    >
                      All Severities ({d.findings.length})
                    </button>
                    {levels.map((l: any) => (
                      <button
                        key={l.code}
                        onClick={() => setFindingRisk(l.code)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${findingRisk === l.code ? 'bg-[#2563eb] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                      >
                        {l.label} ({d.findings.filter((f: any) => f.risk_code === l.code).length})
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                    <span>Status:</span>
                    <select
                      className="field h-8 px-2 py-0 text-xs font-semibold"
                      value={findingStatus}
                      onChange={(e) => setFindingStatus(e.target.value)}
                    >
                      <option value="ALL">All ({d.findings.length})</option>
                      <option value="OPEN">Open ({d.findings.filter((f: any) => !f.resolved_at).length})</option>
                      <option value="RESOLVED">Resolved ({d.findings.filter((f: any) => Boolean(f.resolved_at)).length})</option>
                    </select>
                  </div>
                </div>
                {filteredFindings.length ? (
                  <div className="overflow-x-auto">
                    <table className="fin-table text-[13px]">
                      <thead><tr><th>Finding</th><th>Area</th><th>Risk</th><th>Owner</th><th>Raised</th><th>Status</th><th /></tr></thead>
                      <tbody>{filteredFindings.map((f: any) => (
                        <tr key={f.id}>
                          <td className="font-semibold text-slate-800">{f.title}{f.detail && <span className="block font-normal text-[12px] text-slate-500">{f.detail}</span>}</td>
                          <td>{areaLabel(f.area_code)}</td>
                          <td><Risk code={f.risk_code} levels={levels} /></td>
                          <td>{f.owner_name ?? '—'}</td>
                          <td className="tabular">{formatDate(f.raised_at, user.locale)} by {f.raised_by_name}</td>
                          <td>{f.resolved_at ? <span className="text-emerald-700 font-semibold" title={f.resolution}>Resolved {formatDate(f.resolved_at, user.locale)}</span> : <span className="text-amber-700 font-semibold">Open</span>}</td>
                          <td>{manage && (f.resolved_at
                            ? <button className="text-[13px] text-accent hover:underline" onClick={() => patch.mutate({ url: `/deals/findings/${f.id}`, body: { resolved: false } })}>Reopen</button>
                            : <button className="text-[13px] text-accent hover:underline font-semibold" onClick={() => setResolving(f)}>Resolve</button>)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <EmptyState title="No findings match filter" />}
                <FormError error={patch.error} />
              </Panel>
            );
          })()}

          {tab === 'documents' && (() => {
            const filteredDocs = docArea === 'ALL' ? d.documents : d.documents.filter((x: any) => x.area_code === docArea);
            return (
              <Panel
                title={`Documents (${d.documents.length})`}
                icon={FileText}
                actions={manage ? <button className="btn btn-primary" onClick={() => setAdding('document')}><Plus size={14} aria-hidden />Add document</button> : undefined}
              >
                <div className="mb-4 flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
                  <button
                    onClick={() => setDocArea('ALL')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${docArea === 'ALL' ? 'bg-[#2563eb] text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    All Categories ({d.documents.length})
                  </button>
                  {d.options.areas.map((a: any) => {
                    const count = d.documents.filter((x: any) => x.area_code === a.code).length;
                    if (!count) return null;
                    return (
                      <button
                        key={a.code}
                        onClick={() => setDocArea(a.code)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${docArea === a.code ? 'bg-[#2563eb] text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                      >
                        {a.label} ({count})
                      </button>
                    );
                  })}
                </div>
                <DocumentTable
                  rows={filteredDocs}
                  areaLabel={areaLabel}
                  statusLabel={statusLabel}
                  statuses={d.options.document_statuses}
                  manage={manage}
                  onStatus={(id, statusCode) => patch.mutate({ url: `/deals/documents/${id}`, body: { statusCode } })}
                />
                <FormError error={patch.error} />
              </Panel>
            );
          })()}

          {tab === 'actions' && (
            <Panel title="Issues & Actions" icon={Flag} actions={manage ? <button className="btn btn-primary" onClick={() => setAdding('action')}><Plus size={14} aria-hidden />Create action</button> : undefined}>
              {d.actions.length ? (
                <div className="overflow-x-auto">
                  <table className="fin-table text-[13px]">
                    <thead><tr><th>Action</th><th>For finding</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead>
                    <tbody>{d.actions.map((x: any) => {
                      const overdue = !x.done_at && x.due_on && String(x.due_on).slice(0, 10) < today;
                      return (
                        <tr key={x.id}>
                          <td className="font-semibold text-slate-800">{x.title}</td>
                          <td>{d.findings.find((f: any) => f.id === x.finding_id)?.title ?? '—'}</td>
                          <td>{x.owner_name ?? '—'}</td>
                          <td className={`tabular ${overdue ? 'font-semibold text-rose-600' : ''}`}>{x.due_on ? formatDate(x.due_on, user.locale) : '—'}{overdue ? ' (overdue)' : ''}</td>
                          <td>{manage ? <input type="checkbox" aria-label={`Done: ${x.title}`} checked={Boolean(x.done_at)} onChange={(e) => patch.mutate({ url: `/deals/actions/${x.id}`, body: { done: e.target.checked } })} /> : x.done_at ? 'Done' : 'Pending'}</td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              ) : <EmptyState title="No actions yet">Create an action to remediate a finding.</EmptyState>}
              <FormError error={patch.error} />
            </Panel>
          )}

          {tab === 'reports' && (
            <div className="space-y-4">
              <Panel
                title="Executive Due Diligence Report"
                icon={FileText}
                actions={
                  <button
                    className="btn btn-primary h-8 px-3 text-xs flex items-center gap-1.5"
                    onClick={() => {
                      const rows = [
                        ['Due Diligence Executive Report', d.deal.name, d.deal.counterparty],
                        ['Generated On', today],
                        [],
                        ['Overall Status', `${t.progress_pct ?? 0}% Complete`, `Total Checklist Items: ${t.items}`, `Completed: ${t.done}`],
                        ['High Risk Open Findings', t.high_risk_open, 'Total Open Findings', t.open_findings, 'Overdue Actions', t.overdue_actions],
                        [],
                        ['Workstream Summary Matrix'],
                        ['Workstream', 'Tasks Total', 'Tasks Completed', 'Completion %', 'Open Findings', 'Worst Risk'],
                        ...d.areas.map((a: any) => [a.label, a.items, a.done, `${a.progress_pct ?? 0}%`, a.open_findings, a.risk_code ?? 'None']),
                        [],
                        ['Open Findings & Red Flags'],
                        ['Finding Title', 'Workstream', 'Risk Level', 'Owner', 'Raised On', 'Detail'],
                        ...open.map((f: any) => [f.title, areaLabel(f.area_code), f.risk_code, f.owner_name ?? 'Unassigned', formatDate(f.raised_at, user.locale), f.detail || '']),
                        [],
                        ['Issues & Remediation Actions'],
                        ['Action Title', 'Linked Finding', 'Owner', 'Due Date', 'Status'],
                        ...d.actions.map((x: any) => [x.title, d.findings.find((f: any) => f.id === x.finding_id)?.title ?? '—', x.owner_name || 'Unassigned', x.due_on || '—', x.done_at ? 'Completed' : 'Pending']),
                      ];
                      downloadCsv(`due-diligence-report-${d.deal.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`, rows);
                    }}
                  >
                    <Download size={13} aria-hidden /> Export Report CSV
                  </button>
                }
              >
                <div className="p-4 bg-slate-50 rounded-xl mb-4 border border-slate-200/60">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">{d.deal.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">Target / Counterparty: <span className="font-semibold text-slate-700">{d.deal.counterparty}</span> · Stage: <span className="font-semibold text-[#2563eb]">{d.deal.stage_code}</span></p>
                    </div>
                    <div className="flex gap-3 text-center">
                      <div className="rounded-lg bg-white p-2.5 border border-slate-200/80 min-w-24 shadow-2xs">
                        <span className="block text-[11px] text-slate-500 font-medium">Readiness</span>
                        <span className="text-lg font-bold text-[#15803d]">{t.progress_pct ?? 0}%</span>
                      </div>
                      <div className="rounded-lg bg-white p-2.5 border border-slate-200/80 min-w-24 shadow-2xs">
                        <span className="block text-[11px] text-slate-500 font-medium">Red Flags</span>
                        <span className={`text-lg font-bold ${t.high_risk_open > 0 ? 'text-rose-600' : 'text-slate-700'}`}>{t.high_risk_open}</span>
                      </div>
                      <div className="rounded-lg bg-white p-2.5 border border-slate-200/80 min-w-24 shadow-2xs">
                        <span className="block text-[11px] text-slate-500 font-medium">Open Findings</span>
                        <span className="text-lg font-bold text-amber-600">{t.open_findings}</span>
                      </div>
                      <div className="rounded-lg bg-white p-2.5 border border-slate-200/80 min-w-24 shadow-2xs">
                        <span className="block text-[11px] text-slate-500 font-medium">VDR Docs</span>
                        <span className="text-lg font-bold text-[#2563eb]">{t.documents}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mb-6">
                  <h4 className="text-[13px] font-bold text-slate-800 mb-2 uppercase tracking-wider">Workstream Risk & Readiness Matrix</h4>
                  <div className="overflow-x-auto">
                    <table className="fin-table text-[13px]">
                      <thead>
                        <tr>
                          <th>Workstream</th>
                          <th>Checklist Progress</th>
                          <th className="num">Tasks Done</th>
                          <th className="num">Open Findings</th>
                          <th>Worst Risk Level</th>
                          <th>Readiness Assessment</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.areas.map((a: any) => {
                          const isReady = (a.progress_pct ?? 0) >= 80 && a.open_findings === 0;
                          const hasHigh = a.risk_code && levels.find((l: any) => l.code === a.risk_code)?.is_high;
                          return (
                            <tr key={a.code}>
                              <td className="font-semibold text-slate-800">{a.label}</td>
                              <td><Bar pct={a.progress_pct} /></td>
                              <td className="num tabular font-medium">{a.done} / {a.items}</td>
                              <td className="num tabular font-medium">{a.open_findings}</td>
                              <td><Risk code={a.risk_code} levels={levels} /></td>
                              <td>
                                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${isReady ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' : hasHigh ? 'bg-rose-50 text-rose-700 border border-rose-200/60' : 'bg-amber-50 text-amber-700 border border-amber-200/60'}`}>
                                  {isReady ? 'Fully Cleared' : hasHigh ? 'High Risk Exposure' : 'Under Review'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mb-6">
                  <h4 className="text-[13px] font-bold text-slate-800 mb-2 uppercase tracking-wider">Critical Findings & Risk Registry ({open.length})</h4>
                  {open.length ? (
                    <div className="overflow-x-auto">
                      <table className="fin-table text-[13px]">
                        <thead>
                          <tr>
                            <th>Finding</th>
                            <th>Workstream</th>
                            <th>Risk Severity</th>
                            <th>Owner</th>
                            <th>Raised Date</th>
                            <th>Detail</th>
                          </tr>
                        </thead>
                        <tbody>
                          {open.map((f: any) => (
                            <tr key={f.id}>
                              <td className="font-semibold text-slate-800">{f.title}</td>
                              <td>{areaLabel(f.area_code)}</td>
                              <td><Risk code={f.risk_code} levels={levels} /></td>
                              <td>{f.owner_name ?? '—'}</td>
                              <td className="tabular">{formatDate(f.raised_at, user.locale)}</td>
                              <td className="text-slate-600 max-w-xs truncate">{f.detail ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="text-[13px] text-slate-500 py-2">No open findings on this deal.</p>}
                </div>

                <div>
                  <h4 className="text-[13px] font-bold text-slate-800 mb-2 uppercase tracking-wider">Remediation Action Items ({d.actions.length})</h4>
                  {d.actions.length ? (
                    <div className="overflow-x-auto">
                      <table className="fin-table text-[13px]">
                        <thead>
                          <tr>
                            <th>Action Item</th>
                            <th>Linked Finding</th>
                            <th>Owner</th>
                            <th>Due Date</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.actions.map((x: any) => {
                            const overdue = !x.done_at && x.due_on && String(x.due_on).slice(0, 10) < today;
                            return (
                              <tr key={x.id}>
                                <td className="font-semibold text-slate-800">{x.title}</td>
                                <td>{d.findings.find((f: any) => f.id === x.finding_id)?.title ?? '—'}</td>
                                <td>{x.owner_name ?? 'Unassigned'}</td>
                                <td className={`tabular ${overdue ? 'font-bold text-rose-600' : ''}`}>{x.due_on ? formatDate(x.due_on, user.locale) : '—'}{overdue ? ' (Overdue)' : ''}</td>
                                <td>
                                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${x.done_at ? 'bg-emerald-50 text-emerald-700' : overdue ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-700'}`}>
                                    {x.done_at ? 'Completed' : overdue ? 'Overdue' : 'Pending'}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="text-[13px] text-slate-500 py-2">No remediation action items logged.</p>}
                </div>
              </Panel>
            </div>
          )}
        </div>
      )}
      {adding && d && <NewEntry kind={adding} data={d} onClose={() => setAdding(null)} />}
      {resolving && <Resolve finding={resolving} onClose={() => setResolving(null)} onDone={refresh} />}
    </>
  );
}

const CAT_COLORS: Record<string, string> = {
  financial: 'bg-purple-50 text-purple-700 border-purple-200/60',
  tax: 'bg-rose-50 text-rose-700 border-rose-200/60',
  legal: 'bg-amber-50 text-amber-700 border-amber-200/60',
  commercial: 'bg-blue-50 text-blue-700 border-blue-200/60',
  operational: 'bg-indigo-50 text-indigo-700 border-indigo-200/60',
};

function DocumentTable({ rows, areaLabel, statusLabel, statuses, manage, onStatus }: {
  rows: any[]; areaLabel: (c: string) => string; statusLabel: (c: string) => string; statuses: any[]; manage: boolean; onStatus: (id: string, code: string) => void;
}) {
  const { user } = useWorkspace();
  if (!rows.length) return <EmptyState title="No documents yet">Add each document's data-room location to keep a register.</EmptyState>;
  return (
    <div className="overflow-x-auto">
      <table className="fin-table text-[13px]">
        <thead><tr><th>Document Name</th><th>Category</th><th className="num">Version</th><th>Uploaded By</th><th>Uploaded On</th><th>Status</th></tr></thead>
        <tbody>{rows.map((x) => {
          const cat = String(x.area_code || '').toLowerCase();
          const isReviewed = x.status_code === 'reviewed' || x.status_code === 'approved';
          return (
            <tr key={x.id}>
              <td>
                <span className="font-semibold text-slate-800">{x.title}</span>
                {x.location && <span className="block text-[11px] text-slate-400">{x.location}</span>}
              </td>
              <td>
                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${CAT_COLORS[cat] ?? 'bg-slate-50 text-slate-700 border-slate-200'}`}>
                  {areaLabel(x.area_code)}
                </span>
              </td>
              <td className="num tabular font-medium text-slate-600">v{x.version_no}.0</td>
              <td className="text-slate-700 font-medium">{x.added_by_name}</td>
              <td className="tabular text-slate-500">{formatDate(x.added_at, user.locale)}</td>
              <td>
                {manage ? (
                  <select className="field h-7 text-xs" aria-label={`Status of ${x.title}`} value={x.status_code} onChange={(e) => onStatus(x.id, e.target.value)}>
                    {statuses.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
                  </select>
                ) : (
                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    isReviewed ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' : 'bg-blue-50 text-blue-700 border border-blue-200/60'
                  }`}>
                    {statusLabel(x.status_code)}
                  </span>
                )}
              </td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function QuickActions({ onAdd }: { onAdd: ((k: Form) => void) | null }) {
  const router = useRouter();
  const items: [string, string, string, LucideIcon, () => void][] = [
    ['item', 'Run DD Checklist', 'Execute and update checklist', ListChecks, () => onAdd?.('item')],
    ['finding', 'Log a Finding', 'Record a new finding or issue', Flag, () => onAdd?.('finding')],
    ['action', 'Create Action', 'Assign and track remediation', CheckCircle2, () => onAdd?.('action')],
    ['report', 'Generate DD Report', 'Create a due diligence summary', FileText, () => onAdd?.('document')],
    ['ai', 'Ask FinanceAI', 'Get AI insights and next steps', Sparkles, () => router.push('/copilot')],
  ];
  return (
    <Panel title="Quick Actions" icon={Lightbulb}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {items.map(([key, label, text, Icon, action]) => (
          <button
            key={key}
            onClick={action}
            className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-start transition-all hover:border-[#2563eb]/50 hover:shadow-xs"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2563eb]">
              <Icon size={18} aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-bold text-slate-800 truncate">{label}</span>
              <span className="block text-[11px] text-slate-500 truncate">{text}</span>
            </span>
          </button>
        ))}
      </div>
    </Panel>
  );
}

function Resolve({ finding, onClose, onDone }: { finding: any; onClose: () => void; onDone: () => void }) {
  const [resolution, setResolution] = useState('');
  const save = useMutation({ mutationFn: () => api(`/deals/findings/${finding.id}`, { method: 'PATCH', body: { resolved: true, resolution } }), onSuccess: () => { onDone(); onClose(); } });
  return (
    <Drawer title={`Resolve: ${finding.title}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="How it was resolved"><textarea required className="field min-h-24 w-full" value={resolution} onChange={(e) => setResolution(e.target.value)} /></Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Resolve finding</button>
      </form>
    </Drawer>
  );
}

export default function DueDiligencePage() {
  return <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><Diligence /></Suspense>;
}
