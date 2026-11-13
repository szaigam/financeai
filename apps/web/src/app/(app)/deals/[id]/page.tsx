'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BarChart3,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Layers,
  PieChart,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function ExecutiveTile({
  label,
  value,
  icon: Icon = Building2,
  theme = 'blue',
  subtitle,
}: {
  label: string;
  value: React.ReactNode;
  icon?: any;
  theme?: 'blue' | 'amber' | 'purple' | 'emerald' | 'violet' | 'orange' | 'rose';
  subtitle?: string;
}) {
  const themes = {
    blue: { iconBg: 'bg-blue-50 text-blue-600', border: 'hover:border-blue-300' },
    amber: { iconBg: 'bg-amber-50 text-amber-600', border: 'hover:border-amber-300' },
    purple: { iconBg: 'bg-purple-50 text-purple-600', border: 'hover:border-purple-300' },
    emerald: { iconBg: 'bg-emerald-50 text-emerald-600', border: 'hover:border-emerald-300' },
    violet: { iconBg: 'bg-indigo-50 text-indigo-600', border: 'hover:border-indigo-300' },
    orange: { iconBg: 'bg-orange-50 text-orange-600', border: 'hover:border-orange-300' },
    rose: { iconBg: 'bg-rose-50 text-rose-600', border: 'hover:border-rose-300' },
  };
  const t = themes[theme] || themes.blue;

  return (
    <div className={`group relative rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-all duration-200 hover:shadow-md ${t.border}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[12px] font-semibold text-slate-700 truncate" title={label}>
          {label}
        </span>
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 ${t.iconBg}`}>
          <Icon size={14} />
        </span>
      </div>
      <div className="text-[20px] font-extrabold text-slate-900 tracking-tight font-mono">
        {value}
      </div>
      {subtitle && (
        <p className="mt-1 text-[11px] text-slate-500 truncate">{subtitle}</p>
      )}
    </div>
  );
}

export default function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user, can } = useWorkspace();
  const client = useQueryClient();
  const deal = useQuery<any>({ queryKey: ['deal', id], queryFn: () => api(`/deals/${id}`) });
  const options = useQuery<any>({ queryKey: ['deal-options'], queryFn: () => api('/deals/options') });
  const [stage, setStage] = useState('');
  const [note, setNote] = useState('');
  const [task, setTask] = useState({ areaCode: '', title: '', ownerName: '', dueOn: '' });

  const refresh = () => {
    client.invalidateQueries({ queryKey: ['deal', id] });
    client.invalidateQueries({ queryKey: ['deals'] });
  };

  const move = useMutation({
    mutationFn: () => api(`/deals/${id}/stage`, { method: 'POST', body: { stageCode: stage, note: note || null } }),
    onSuccess: () => { setStage(''); setNote(''); refresh(); },
  });

  const decide = useMutation({
    mutationFn: ({ requestId, approve }: { requestId: string; approve: boolean }) =>
      api(`/deals/requests/${requestId}/decide`, { method: 'POST', body: { approve } }),
    onSuccess: refresh,
  });

  const addTask = useMutation({
    mutationFn: () => api(`/deals/${id}/tasks`, { method: 'POST', body: { ...task, ownerName: task.ownerName || null, dueOn: task.dueOn || null } }),
    onSuccess: () => { setTask({ areaCode: '', title: '', ownerName: '', dueOn: '' }); refresh(); },
  });

  const update = useMutation({
    mutationFn: ({ taskId, ...body }: any) => api(`/deals/tasks/${taskId}`, { method: 'PATCH', body }),
    onSuccess: refresh,
  });

  const d = deal.data;
  if (deal.error) return <><PageHeader title="Deal" /><Card><ErrorState error={deal.error} onRetry={() => deal.refetch()} /></Card></>;
  if (!d) return <><PageHeader title="Deal" /><Card><Skeleton rows={8} /></Card></>;

  const manage = can('deals.manage');
  const allStages: any[] = options.data?.stages || [];
  const currentStageIndex = allStages.findIndex((s) => s.code === d.stage_code);
  const currentStageObj = allStages[currentStageIndex];
  const stageLabel = currentStageObj?.label ?? d.stage_code;
  const pending = (d.requests || []).filter((r: any) => r.status === 'PENDING');

  const totalTasks = (d.tasks || []).length;
  const doneTasks = (d.tasks || []).filter((t: any) => t.is_done).length;
  const readinessPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
  // The deal's own probability, else its stage's; with neither, none is shown rather than an assumed one.
  const stated = d.probability ?? currentStageObj?.win_probability;
  const winProb = stated === null || stated === undefined ? null : Number(stated);

  return (
    <>
      <PageHeader
        title={d.name}
        description={`${d.code} • ${d.counterparty} • Current Stage: ${stageLabel}`}
        actions={
          <div className="flex items-center gap-2">
            <Link className="btn btn-secondary" href="/deals">
              Pipeline Funnel
            </Link>
            <Link className="btn btn-primary" href={`/deals/diligence?deal=${id}`}>
              <ShieldCheck size={14} className="mr-1 inline" /> Due Diligence Room
            </Link>
          </div>
        }
      />
      <FinancialContext />

      {/* Cross-Module Integration Actions Bar */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-xs">
        <span className="text-[12px] font-bold text-slate-500 uppercase tracking-wider px-2">Valuation & Analysis Suite:</span>
        <Link
          href={`/deals/diligence?deal=${id}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12px] font-semibold text-slate-800 transition-all hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700"
        >
          <FileText size={14} className="text-blue-600" /> Due Diligence Hub
        </Link>
        <Link
          href={`/corporate/football-field?deal=${id}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12px] font-semibold text-slate-800 transition-all hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700"
        >
          <BarChart3 size={14} className="text-emerald-600" /> Football Field Valuation
        </Link>
        <Link
          href={`/corporate/lbo?deal=${id}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12px] font-semibold text-slate-800 transition-all hover:border-purple-400 hover:bg-purple-50 hover:text-purple-700"
        >
          <PieChart size={14} className="text-purple-600" /> LBO Returns Model
        </Link>
        <Link
          href={`/corporate/comps?deal=${id}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12px] font-semibold text-slate-800 transition-all hover:border-amber-400 hover:bg-amber-50 hover:text-amber-700"
        >
          <Layers size={14} className="text-amber-600" /> Trading Comparables
        </Link>
        <Link
          href={`/corporate/precedents?deal=${id}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12px] font-semibold text-slate-800 transition-all hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700"
        >
          <Building2 size={14} className="text-indigo-600" /> Precedent M&A Deals
        </Link>
      </div>

      {/* Executive Tiles */}
      <div className="mb-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        <ExecutiveTile
          label="Indicative Deal Value"
          value={d.indicative_value === null ? '—' : <Money value={d.indicative_value} />}
          icon={DollarSign}
          theme="blue"
          subtitle={`Stated valuation (${d.currency})`}
        />
        <ExecutiveTile
          label="Win Probability"
          value={winProb === null ? 'Not set' : `${winProb}%`}
          icon={TrendingUp}
          theme={winProb === null ? 'blue' : winProb >= 70 ? 'emerald' : winProb >= 40 ? 'amber' : 'purple'}
          subtitle={d.probability != null ? 'Set on the deal' : winProb !== null ? 'From the deal stage' : 'Set a probability on the deal or its stage'}
        />
        <ExecutiveTile
          label="Target Close Date"
          value={d.target_close_on ? formatDate(d.target_close_on, user.locale) : 'TBD'}
          icon={Calendar}
          theme="emerald"
          subtitle="Target definitive agreement date"
        />
        <ExecutiveTile
          label="Due Diligence Progress"
          value={`${readinessPct}%`}
          icon={ShieldCheck}
          theme={readinessPct === 100 ? 'emerald' : readinessPct >= 50 ? 'blue' : 'amber'}
          subtitle={`${doneTasks} of ${totalTasks} tasks verified`}
        />
        <ExecutiveTile
          label="Deal Lead & Team"
          value={d.owner_name ?? user.name}
          icon={UserCheck}
          theme="violet"
          subtitle="Assigned transaction sponsor"
        />
      </div>

      {/* Visual Milestone Progression Tracker */}
      {allStages.length > 0 && (
        <Card title="Deal Lifecycle & Stage Progression Tracker" className="mb-4">
          <div className="p-4 overflow-x-auto">
            <div className="flex items-center justify-between min-w-[650px] relative">
              {/* Connecting Background Line */}
              <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 h-1 bg-slate-200 z-0" />

              {allStages.map((stg: any, idx: number) => {
                const isPast = currentStageIndex > idx;
                const isCurrent = currentStageIndex === idx;
                const isFuture = currentStageIndex < idx;

                return (
                  <div key={stg.code} className="flex flex-col items-center relative z-10 px-2 text-center group">
                    <div
                      className={`flex size-10 items-center justify-center rounded-full font-bold text-[13px] transition-all ${
                        isCurrent
                          ? 'bg-blue-600 text-white ring-4 ring-blue-100 shadow-md scale-110'
                          : isPast
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-white border-2 border-slate-300 text-slate-500'
                      }`}
                    >
                      {isPast ? <Check size={18} strokeWidth={3} /> : idx + 1}
                    </div>
                    <div className="mt-2 font-semibold text-[12px] text-slate-900 whitespace-nowrap">
                      {stg.label}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      {stg.win_probability ? `${stg.win_probability}% prob.` : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* Main Grid: Left Column Details & DD; Right Column Approvals & History */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <Card title="Target Profile & Commercial Terms">
            <dl className="grid gap-4 p-4 text-[13px] sm:grid-cols-3">
              <div>
                <dt className="text-slate-500 text-[12px] font-medium">Counterparty Legal Name</dt>
                <dd className="font-semibold text-slate-900 mt-0.5">{d.counterparty}</dd>
              </div>
              <div>
                <dt className="text-slate-500 text-[12px] font-medium">Deal Type</dt>
                <dd className="font-semibold text-slate-900 mt-0.5">{d.type_label ?? d.type_code}</dd>
              </div>
              <div>
                <dt className="text-slate-500 text-[12px] font-medium">Indicative Enterprise Value</dt>
                <dd className="font-semibold text-blue-700 font-mono mt-0.5">
                  {d.indicative_value === null ? '—' : <><Money value={d.indicative_value} /> {d.currency}</>}
                </dd>
              </div>
              <div className="sm:col-span-3 pt-2 border-t border-slate-100">
                <dt className="text-slate-500 text-[12px] font-medium">Target Business Profile & Strategic Rationale</dt>
                <dd className="text-slate-800 leading-relaxed mt-1 bg-slate-50/60 p-3 rounded-xl border border-slate-200/80">
                  {d.counterparty_profile ?? 'No commercial profile or strategic briefing added yet.'}
                </dd>
              </div>
            </dl>
          </Card>

          <Card
            title="Due Diligence Workstreams & Action Items"
            actions={
              <Link
                href={`/deals/diligence?deal=${id}`}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-blue-600 hover:text-blue-800 hover:underline"
              >
                Open Virtual Data Room <ExternalLink size={12} />
              </Link>
            }
          >
            <p className="px-4 pt-3 text-[13px] text-slate-600">
              Cross-functional audit tasks across financial, legal, tax, commercial, technology, and environmental workstreams.
            </p>
            <FormError error={update.error} />
            {d.tasks.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th className="w-10">Done</th>
                      <th>Workstream</th>
                      <th>Checklist Task</th>
                      <th>Owner</th>
                      <th>Due Date</th>
                      <th>Evidence / VDR Ref</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.tasks.map((t: any, idx: number) => (
                      <tr key={t.id ? `${t.id}-${idx}` : `task-${idx}`} className={t.is_done ? 'bg-slate-50/50 opacity-80' : ''}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Done: ${t.title}`}
                            disabled={!manage}
                            checked={t.is_done}
                            onChange={(e) => update.mutate({ taskId: t.id, isDone: e.target.checked })}
                            className="size-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </td>
                        <td>
                          <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {t.area_label}
                          </span>
                        </td>
                        <td className="font-medium text-slate-900">
                          <span className={t.is_done ? 'line-through text-slate-500' : ''}>{t.title}</span>
                        </td>
                        <td className="text-slate-700">{t.owner_name ?? '—'}</td>
                        <td className="font-mono text-slate-600 text-[12px]">{t.due_on ?? '—'}</td>
                        <td>
                          <input
                            aria-label={`Evidence for ${t.title}`}
                            className="field w-44 text-[12px] font-mono py-1 px-2"
                            disabled={!manage}
                            placeholder="e.g. VDR-FIN-04"
                            defaultValue={t.evidence_reference ?? ''}
                            onBlur={(e) => {
                              if (e.target.value !== (t.evidence_reference ?? '')) {
                                update.mutate({ taskId: t.id, evidenceReference: e.target.value || null });
                              }
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No due diligence tasks scheduled yet" />
            )}

            {manage && options.data && (
              <form className="flex flex-wrap items-end gap-2 p-4 border-t border-slate-100 bg-slate-50/40" onSubmit={(e) => { e.preventDefault(); addTask.mutate(); }}>
                <Field label="Workstream">
                  <select required className="field" value={task.areaCode} onChange={(e) => setTask({ ...task, areaCode: e.target.value })}>
                    <option value="">Choose…</option>
                    {options.data.areas.map((a: any) => <option key={a.code} value={a.code}>{a.label}</option>)}
                  </select>
                </Field>
                <Field label="Task Title"><input required className="field" placeholder="e.g. QoE Normalized EBITDA Review" value={task.title} onChange={(e) => setTask({ ...task, title: e.target.value })} /></Field>
                <Field label="Owner"><input className="field" placeholder="e.g. Sarah Jenkins" value={task.ownerName} onChange={(e) => setTask({ ...task, ownerName: e.target.value })} /></Field>
                <Field label="Due Date"><input type="date" className="field" value={task.dueOn} onChange={(e) => setTask({ ...task, dueOn: e.target.value })} /></Field>
                <button className="btn btn-primary" disabled={addTask.isPending}>Add Checklist Item</button>
              </form>
            )}
            <FormError error={addTask.error} />
          </Card>
        </div>

        {/* Right Sidebar: Approvals, Stage Control & Timeline */}
        <div className="space-y-4">
          {pending.length > 0 && (
            <Card title="Dual-Control Approval Queue">
              {pending.map((r: any) => (
                <div key={r.id} className="p-4 text-[13px] border-b last:border-b-0 border-slate-100">
                  <div className="flex items-start gap-2 mb-2">
                    <Clock size={16} className="text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-slate-900">{r.requested_by_name}</span> requested to advance deal to <span className="font-bold text-blue-700">{r.to_label}</span>.
                    </div>
                  </div>
                  {r.note && <p className="text-[12px] text-slate-600 bg-slate-50 p-2 rounded-lg italic">"{r.note}"</p>}
                  {can('deals.approve') && r.requested_by !== user.id && (
                    <div className="mt-3 flex gap-2">
                      <button className="btn btn-primary text-[12px] py-1 px-3" onClick={() => decide.mutate({ requestId: r.id, approve: true })}>
                        Approve Stage Move
                      </button>
                      <button className="btn btn-secondary text-[12px] py-1 px-3" onClick={() => decide.mutate({ requestId: r.id, approve: false })}>
                        Decline
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <FormError error={decide.error} />
            </Card>
          )}

          {manage && options.data && (
            <Card title="Advance Deal Lifecycle Stage">
              <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); move.mutate(); }}>
                <Field label="Target Stage">
                  <select required className="field w-full" value={stage} onChange={(e) => setStage(e.target.value)}>
                    <option value="">Select Next Stage…</option>
                    {options.data.stages.filter((s: any) => s.code !== d.stage_code).map((s: any) => (
                      <option key={s.code} value={s.code}>
                        {s.label}{s.needs_approval ? ' (Requires Governance Approval)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Justification Note">
                  <input className="field w-full" placeholder="e.g. Phase 2 confirmatory diligence completed" value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <FormError error={move.error} />
                <button className="btn btn-primary justify-center" disabled={move.isPending || !stage}>
                  {move.isPending ? 'Transitioning…' : 'Advance Stage'}
                </button>
              </form>
            </Card>
          )}

          <Card title="Activity & Governance Audit Trail">
            {d.timeline.length ? (
              <ol className="divide-y divide-slate-100 text-[13px] max-h-96 overflow-auto">
                {d.timeline.map((t: any, i: number) => (
                  <li key={i} className="px-4 py-3 hover:bg-slate-50/50 transition-colors">
                    <div className="font-semibold text-slate-800 capitalize">
                      {t.action.replace('deal.', '').replace(/_/g, ' ')}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {t.actor_name} • {formatDate(t.created_at, user.locale, user.timeZone)}
                    </div>
                    {t.detail && (
                      <div className="text-[11px] text-slate-600 mt-1 font-mono truncate">
                        {typeof t.detail === 'object' ? JSON.stringify(t.detail) : t.detail}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState title="No activity recorded" />
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
