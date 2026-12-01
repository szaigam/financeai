'use client';

import { chartValue } from '@/lib/chart-format';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight, BarChart3, Briefcase, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Download, FileText, Filter, Handshake, Hourglass, Layers, LineChart,
  Plus, Search, Calculator, Trophy, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { Chart, SERIES_COLORS } from '@/components/chart';
import { Donut } from '@/components/donut';
import { Change, Metric, Panel, Segmented, useMenuItems, useMoney } from '@/components/finance';
import { Card, Drawer, EmptyState, ErrorState, Field, FormError, Money, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

const PAGE_SIZE = 10;

function NewDeal({ onClose }: { onClose: () => void }) {
  const { entity } = useWorkspace();
  const router = useRouter();
  const client = useQueryClient();
  const options = useQuery<any>({ queryKey: ['deal-options'], queryFn: () => api('/deals/options') });
  const [form, setForm] = useState({ code: '', name: '', typeCode: '', counterparty: '', indicativeValue: '', targetCloseOn: '', probability: '' });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const save = useMutation<any>({
    mutationFn: () => api('/deals', {
      method: 'POST',
      body: { ...form, entityId: entity.id, indicativeValue: form.indicativeValue || null, targetCloseOn: form.targetCloseOn || null, probability: form.probability || null },
    }),
    onSuccess: (r) => { client.invalidateQueries({ queryKey: ['deals'] }); client.invalidateQueries({ queryKey: ['deal-pipeline'] }); router.push(`/deals/${r.id}`); },
  });
  return (
    <Drawer title="New deal" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Code"><input required className="field w-full" value={form.code} onChange={set('code')} /></Field>
        <Field label="Project name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <Field label="Type"><select required className="field w-full" value={form.typeCode} onChange={set('typeCode')}><option value="">Choose…</option>{options.data?.types.map((t: any) => <option key={t.code} value={t.code}>{t.label}</option>)}</select></Field>
        <Field label="Client or target"><input required className="field w-full" value={form.counterparty} onChange={set('counterparty')} /></Field>
        <Field label={`Deal value (${entity.functional_currency}, optional)`}><input inputMode="decimal" className="field w-full text-end" value={form.indicativeValue} onChange={set('indicativeValue')} /></Field>
        <Field label="Win probability % (optional)" hint="Leave empty to use the stage's probability."><input inputMode="decimal" className="field w-full text-end" value={form.probability} onChange={set('probability')} /></Field>
        <Field label="Target close (optional)"><input type="date" className="field w-full" value={form.targetCloseOn} onChange={set('targetCloseOn')} /></Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Create deal</button>
      </form>
    </Drawer>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');

function Board({ data, deals, mode }: { data: any; deals: any[]; mode: 'stage' | 'value' }) {
  const money = useMoney();
  const byId = new Map(deals.map((d) => [d.id, d]));
  // Lost deals leave the pipeline; the board shows the stages a deal moves through to completion.
  const columns = data.stages.filter((s: any) => !(s.is_closed && !s.is_won));
  const largest = Math.max(1, ...columns.map((s: any) => (mode === 'value' ? Number(s.value) : s.count)));
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {columns.map((s: any, i: number) => (
        <div key={s.code} className="flex min-w-48 flex-1 items-start gap-2">
          <div className="min-w-0 flex-1 rounded-[12px] border border-line bg-subtle/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold">{s.label}</span>
              <span className="rounded-full bg-accent-soft px-2 text-[12px] font-semibold text-accent">{s.count}</span>
            </div>
            <p className="mt-1 text-[18px] font-semibold tabular" title={`${money.full(s.value)} ${data.currency}`}>{money.compact(Number(s.value))}</p>
            <div className="mt-1 h-1.5 rounded-full bg-surface" aria-hidden><div className="h-1.5 rounded-full bg-accent" style={{ width: `${((mode === 'value' ? Number(s.value) : s.count) / largest) * 100}%` }} /></div>
            <ul className="mt-2 space-y-1 text-[12px]">
              {s.deal_ids.slice(0, 3).map((id: string) => {
                const d = byId.get(id);
                return d && (
                  <li key={id} className="flex justify-between gap-2">
                    <Link href={`/deals/${id}`} className="truncate hover:text-accent">{d.counterparty}</Link>
                    <span className="shrink-0 tabular text-ink-2">{d.indicative_value === null ? '—' : money.compact(Number(d.indicative_value))}</span>
                  </li>
                );
              })}
            </ul>
            {s.deal_ids.length > 3 && <p className="mt-1 text-[12px] text-ink-2">+{s.deal_ids.length - 3} more</p>}
          </div>
          {i < columns.length - 1 && <ArrowRight size={15} className="mt-4 shrink-0 text-ink-3" aria-hidden />}
        </div>
      ))}
    </div>
  );
}

function Funnel({ stages }: { stages: any[] }) {
  const open = stages.filter((s) => !(s.is_closed && !s.is_won));
  const largest = Math.max(1, ...open.map((s) => s.count));
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 160 130" className="w-40 shrink-0" role="img" aria-label={open.map((s) => `${s.label} ${s.count}`).join(', ')}>
        {open.map((s, i) => {
          const h = 130 / open.length;
          const w = 40 + (s.count / largest) * 120;
          // One hue, deeper for later stages: a sequence, not separate categories.
          return <rect key={s.code} x={(160 - w) / 2} y={i * h + 1} width={w} height={h - 2} rx="3" fill={SERIES_COLORS[0]} fillOpacity={0.35 + (0.65 * (i + 1)) / open.length} />;
        })}
      </svg>
      <ul className="min-w-40 flex-1 space-y-1.5 text-[13px]">
        {open.map((s) => <li key={s.code} className="flex justify-between gap-3"><span>{s.label}</span><span className="tabular text-ink-2">{s.count} ({s.share_pct ?? '0'}%)</span></li>)}
      </ul>
    </div>
  );
}

function DealsTable({ deals, options, view }: { deals: any[]; options: any; view: string | null }) {
  const { user } = useWorkspace();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [stage, setStage] = useState('');
  const [owner, setOwner] = useState('');
  const [page, setPage] = useState(0);
  const owners = useMemo(() => [...new Map(deals.map((d) => [d.owner_id, d.owner_name])).entries()], [deals]);
  const list = deals.filter((d) => (view === 'closed' ? d.is_closed : view === 'mna' ? !d.is_closed : true))
    .filter((d) => !type || d.type_code === type).filter((d) => !stage || d.stage_code === stage).filter((d) => !owner || d.owner_id === owner)
    .filter((d) => !search || `${d.name} ${d.code} ${d.counterparty}`.toLowerCase().includes(search.toLowerCase()));
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const rows = list.slice(at * PAGE_SIZE, at * PAGE_SIZE + PAGE_SIZE);
  const reset = (fn: (v: string) => void) => (e: { target: { value: string } }) => { fn(e.target.value); setPage(0); };
  return (
    <Panel title={`Deals (${list.length})`} icon={FileText}
      actions={<span className="flex flex-wrap items-center gap-2">
        <label className="relative"><Search size={14} className="absolute start-2.5 top-2.5 text-ink-3" aria-hidden /><input aria-label="Search deals" className="field ps-8 py-1.5 text-[13px]" placeholder="Search deals by name, client or code" value={search} onChange={reset(setSearch)} /></label>
        <select aria-label="Deal type" className="field py-1.5 text-[13px]" value={type} onChange={reset(setType)}><option value="">All deal types</option>{options.types.map((t: any) => <option key={t.code} value={t.code}>{t.label}</option>)}</select>
        <select aria-label="Stage" className="field py-1.5 text-[13px]" value={stage} onChange={reset(setStage)}><option value="">All stages</option>{options.stages.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}</select>
        <select aria-label="Owner" className="field py-1.5 text-[13px]" value={owner} onChange={reset(setOwner)}><option value="">All owners</option>{owners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </span>}>
      {list.length ? (
        <>
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Deal</th><th>Client / target</th><th>Type</th><th>Stage</th><th className="num">Deal value</th><th>Probability</th><th>Target close</th><th>Owner</th></tr></thead>
              <tbody>{rows.map((d) => (
                <tr key={d.id}>
                  <td><Link href={`/deals/${d.id}`} className="font-medium hover:text-accent">{d.name}</Link><span className="block text-[12px] text-ink-2">{d.code}{d.pending ? ' · approval waiting' : ''}</span></td>
                  <td>{d.counterparty}</td><td>{d.type_label}</td>
                  <td><span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${d.is_won ? 'bg-positive-soft text-positive' : d.is_closed ? 'bg-subtle text-ink-2' : 'bg-accent-soft text-accent'}`}>{d.stage_label}</span></td>
                  <td className="num">{d.indicative_value === null ? '—' : <Money value={d.indicative_value} />}</td>
                  <td>{d.probability === null ? <span className="text-ink-3">—</span> : (
                    <span className="flex items-center gap-2" title={d.probability_override === null ? 'From the stage' : 'Set for this deal'}>
                      <span className="h-1.5 w-16 rounded-full bg-subtle" aria-hidden><span className="block h-1.5 rounded-full bg-positive-fill" style={{ width: `${Number(d.probability)}%` }} /></span>
                      <span className="tabular text-[12px]">{Number(d.probability).toString()}%</span>
                    </span>
                  )}</td>
                  <td>{d.target_close_on ? formatDate(d.target_close_on, user.locale) : '—'}</td>
                  <td><span className="inline-flex size-7 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent" title={d.owner_name}>{initials(d.owner_name)}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className="text-ink-2">Showing {at * PAGE_SIZE + 1}–{at * PAGE_SIZE + rows.length} of {list.length} deals</span>
            <span className="flex items-center gap-1">
              <button className="btn px-2 py-1" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}><ChevronLeft size={14} aria-hidden /></button>
              {Array.from({ length: pages }, (_, i) => <button key={i} aria-current={i === at ? 'page' : undefined} className={`btn px-2.5 py-1 ${i === at ? 'btn-primary' : ''}`} onClick={() => setPage(i)}>{i + 1}</button>)}
              <button className="btn px-2 py-1" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight size={14} aria-hidden /></button>
            </span>
          </div>
        </>
      ) : <EmptyState title={deals.length ? 'No deals match these filters' : 'No deals yet'} />}
    </Panel>
  );
}

const QUICK: Record<string, { label: string; text: string; icon: LucideIcon }> = {
  valuation: { label: 'Build Valuation', text: 'Run valuation and scenario analysis', icon: Calculator },
  pitchbooks: { label: 'Create Pitchbook', text: 'Assemble a client-ready pitchbook', icon: FileText },
  'due-diligence': { label: 'Start Due Diligence', text: 'Track diligence by area', icon: ClipboardCheck },
  transactions: { label: 'Deal Reports', text: 'Completed and abandoned deals', icon: BarChart3 },
};

function DealsPageContent() {
  const { entity, period, can, user } = useWorkspace();
  const view = useSearchParams().get('view');
  const money = useMoney();
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState<'stage' | 'value'>('stage');
  const deals = useQuery<any[]>({ queryKey: ['deals', entity.id], queryFn: () => api(`/deals?entityId=${entity.id}`) });
  const options = useQuery<any>({ queryKey: ['deal-options'], queryFn: () => api('/deals/options') });
  const pipeline = useQuery<any>({
    queryKey: ['deal-pipeline', entity.id, period?.id], enabled: Boolean(period),
    queryFn: () => api(`/deals/pipeline?entityId=${entity.id}&periodId=${period!.id}`),
  });
  const quick = useMenuItems(Object.keys(QUICK));
  const p = pipeline.data;
  const exportCsv = () => downloadCsv(`deals-${entity.name}.csv`, [
    ['Code', 'Deal', 'Client / target', 'Type', 'Stage', 'Deal value', 'Probability %', 'Target close', 'Owner'],
    ...(deals.data ?? []).map((d) => [d.code, d.name, d.counterparty, d.type_label, d.stage_label, d.indicative_value, d.probability, d.target_close_on, d.owner_name]),
  ]);
  return (
    <>
      <PageHeader
        title="Deal Management"
        description={`Your deal pipeline, progress and transactions for ${entity.name}${p ? `, as at ${formatDate(p.as_of, user.locale)}` : ''}.`}
        icon={Briefcase}
        actions={(
          <>
            <button className="btn" disabled={!deals.data?.length} onClick={exportCsv}><Download size={15} aria-hidden />Export</button>
            {can('deals.manage') && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={15} aria-hidden />Create deal</button>}
          </>
        )}
      />
      {(deals.error || options.error || pipeline.error) && <Card><ErrorState error={deals.error ?? options.error ?? pipeline.error} onRetry={() => { deals.refetch(); pipeline.refetch(); }} /></Card>}
      {!period && <Card><EmptyState title="Choose a period">The pipeline is read as at the end of the period chosen at the top.</EmptyState></Card>}
      {period && (!deals.data || !options.data || !p) && !(deals.error || options.error || pipeline.error) && <Card><Skeleton rows={8} /></Card>}

      {deals.data && options.data && p && !deals.data.length && (
        <DealsStart view={view} stages={options.data.stages} onCreate={can('deals.manage') ? () => setAdding(true) : null} />
      )}

      {deals.data && options.data && p && deals.data.length > 0 && (
        <div className="space-y-4">
          <div className="kpi-grid">
            <Metric label="Total deals" icon={Layers} tint="bg-accent-soft text-accent" value={String(p.kpis.total.value)} change={<Change pct={p.kpis.total.change_pct} label="prior period" />} />
            <Metric label="Active pipeline" icon={Handshake} tint="bg-violet-soft text-violet" value={String(p.kpis.active.value)} sub={money.compact(Number(p.kpis.active.amount))} change={<Change pct={p.kpis.active.change_pct} label="prior period" />} />
            <Metric label="Closed and won" icon={CheckCircle2} tint="bg-positive-soft text-positive" value={String(p.kpis.won.value)} sub={money.compact(Number(p.kpis.won.amount))} change={<Change pct={p.kpis.won.change_pct} label="prior period" />} />
            <Metric label="Win rate" icon={Hourglass} tint="bg-warning-soft text-warning" value={p.kpis.win_rate.value === null ? 'n/a' : `${p.kpis.win_rate.value}%`}
              change={p.kpis.win_rate.value === null ? <span className="text-[12px] text-ink-2">No deal won or lost yet</span> : <Change pct={p.kpis.win_rate.change_pp} label="prior period" suffix=" pp" />} />
            <Metric label="Pipeline value" icon={Trophy} tint="bg-info-soft text-info" value={money.compact(Number(p.kpis.pipeline_value.value))}
              sub={`weighted ${money.compact(Number(p.kpis.pipeline_value.weighted))}`} change={<Change pct={p.kpis.pipeline_value.change_pct} label="prior period" />} />
          </div>
          {p.kpis.pipeline_value.unvalued > 0 && <p className="text-[12px] text-ink-2">{p.kpis.pipeline_value.unvalued} active deal{p.kpis.pipeline_value.unvalued === 1 ? ' has' : 's have'} no value yet and add nothing to the pipeline value.</p>}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
            <Panel title="Deal Pipeline" icon={Filter} info="Each deal's stage as at the end of the period, from its stage history. Lost deals leave the board."
              actions={<Segmented label="Show" value={mode} onChange={setMode} options={[{ id: 'stage', label: 'By stage' }, { id: 'value', label: 'By value' }]} />}>
              <Board data={{ ...p, stages: p.stages.map((s: any) => ({ ...s, ...options.data.stages.find((o: any) => o.code === s.code) })) }} deals={deals.data} mode={mode} />
            </Panel>
            <Panel title="Pipeline Analytics" icon={BarChart3} info="Share of deals by stage at the end of the period.">
              <Funnel stages={p.stages.map((s: any) => ({ ...s, ...options.data.stages.find((o: any) => o.code === s.code) }))} />
            </Panel>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
            <DealsTable deals={deals.data} options={options.data} view={view} />
            <div className="space-y-4">
              <Panel title="Deal Value Trend" icon={LineChart} info="At each month end: the value of open deals, and the value of deals won to date.">
                <Chart labels={p.trend.map((t: any) => t.label)} height={200} summary="Pipeline value and won value by month end." format={money.compact}
                  series={[
                    { name: 'Pipeline value', type: 'line', area: true, color: SERIES_COLORS[0], values: p.trend.map((t: any) => chartValue(t.pipeline_value)) },
                    { name: 'Won value', type: 'line', color: SERIES_COLORS[1], dash: 'dashed', values: p.trend.map((t: any) => chartValue(t.won_value)) },
                  ]}
                  tooltipValue={(s, i) => `${money.full(s === 0 ? p.trend[i].pipeline_value : p.trend[i].won_value)} ${p.currency}`} />
              </Panel>
              <Panel title="Deals by Type" icon={Layers}>
                {p.by_type.length ? (
                  <Donut caption="Deals by type" centre={<><span className="text-[22px] font-semibold tabular">{p.kpis.total.value}</span><span className="text-[11px] text-ink-2">deals</span></>}
                    slices={p.by_type.map((t: any) => ({ label: t.label, value: t.count, display: `${t.share_pct}% (${t.count})` }))} />
                ) : <p className="text-[13px] text-ink-2">No deals yet.</p>}
              </Panel>
            </div>
          </div>

          <section>
            <h2 className="mb-2 flex items-center gap-1.5 text-[15px] font-semibold">Quick Actions</h2>
            <div className="kpi-grid">
              {can('deals.manage') && (
                <button className="flex items-start gap-3 rounded-[14px] border border-line bg-surface p-4 text-start hover:border-accent" onClick={() => setAdding(true)}>
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-violet-soft text-violet"><Plus size={18} aria-hidden /></span>
                  <span className="text-[13px]"><span className="block font-semibold">Create Deal</span><span className="text-ink-2">Add a new deal to the pipeline</span></span>
                </button>
              )}
              {quick.map((m) => {
                const q = QUICK[m.code];
                return (
                  <Link key={m.code} href={m.route!} className="flex items-start gap-3 rounded-[14px] border border-line bg-surface p-4 hover:border-accent">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-violet-soft text-violet"><q.icon size={18} aria-hidden /></span>
                    <span className="text-[13px]"><span className="block font-semibold">{q.label}</span><span className="text-ink-2">{q.text}</span></span>
                  </Link>
                );
              })}
            </div>
          </section>
        </div>
      )}
      {adding && <NewDeal onClose={() => setAdding(false)} />}
    </>
  );
}

/** What each view of the deal pages tracks, for the start screen. */
const VIEW_TEXT: Record<string, { title: string; text: string }> = {
  pipeline: { title: 'Build the deal pipeline', text: 'Every mandate, acquisition, divestment or capital raise is a deal. Each moves through the stages below; the board, conversion funnel, pipeline value and win rate are worked out from the deals and their stage history.' },
  mna: { title: 'Track mergers and acquisitions', text: 'Acquisitions, mergers and divestments appear here with their target, indicative value and stage. Value each target with the DCF, comparable companies and precedent transaction tools, then model the combination in Merger Modelling.' },
  closed: { title: 'Analyse completed transactions', text: 'Deals that close, win or lose, appear here with their final value, timeline and outcome, so win rates, time to close and realised values can be compared across transactions.' },
};

/**
 * The deal pages with no deals yet: the stage flow every deal follows, what this view will show, and the first step. No
 * empty chart or row of zeros stands in for figures that do not exist.
 */
function DealsStart({ view, stages, onCreate }: { view: string | null; stages: any[]; onCreate: (() => void) | null }) {
  const text = VIEW_TEXT[view === 'mna' ? 'mna' : view === 'closed' ? 'closed' : 'pipeline'];
  const ordered = [...stages].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  return (
    <div className="space-y-4">
      <Card>
        <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div>
            <h2 className="text-[17px] font-semibold text-ink">{text.title}</h2>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-ink-2">{text.text}</p>
            <ol className="mt-5 flex flex-wrap items-center gap-2" aria-label="Deal stages">
              {ordered.map((s, i) => (
                <li key={s.code} className="flex items-center gap-2">
                  <span className="rounded-full border border-line bg-subtle px-3 py-1 text-[12px] font-medium text-ink">{i + 1}. {s.label}</span>
                  {i < ordered.length - 1 && <ArrowRight size={14} className="text-ink-3" aria-hidden />}
                </li>
              ))}
            </ol>
          </div>
          <div className="rounded-[12px] border border-line bg-canvas p-4 text-[13px]">
            <p className="font-semibold text-ink">First step</p>
            {onCreate ? (
              <>
                <p className="mt-1 text-ink-2">Create the first deal: its name, client or target, type, indicative value and expected close.</p>
                <button type="button" className="btn btn-primary mt-3" onClick={onCreate}><Plus size={15} aria-hidden /> Create deal</button>
              </>
            ) : (
              <EmptyState title="No deals yet" requires="deals.manage">Deals are created by people with deal rights.</EmptyState>
            )}
            <p className="mt-4 border-t border-line pt-3 text-ink-2">Meanwhile, the company&apos;s own valuation baseline is ready from its posted figures.</p>
            <Link href="/investment-banking/valuation" className="mt-2 inline-flex items-center gap-1 font-medium text-accent hover:underline">Open Valuation <ArrowRight size={13} aria-hidden /></Link>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default function DealsPage() {
  return <Suspense fallback={<Skeleton rows={6} />}><DealsPageContent /></Suspense>;
}
