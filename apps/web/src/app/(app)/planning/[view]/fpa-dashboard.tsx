'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight, BarChart3, CalendarRange, Check, ChevronDown, Coins, Download, FileText, FlaskConical, Info, Layers, LineChart, Lightbulb, Network, Plus, Scale,
  Target, TrendingDown, TrendingUp, Trophy, Users,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Chart, SERIES_COLORS } from '@/components/chart';
import { Change, Panel, Segmented, StatCard, useMenuItems, useMoney } from '@/components/finance';
import { FpaModelingSuite } from '@/components/planning/fpa-modeling-suite';
import { Card, EmptyState, ErrorState, FormError, Money, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

type Range = 'MTD' | 'YTD';
const RANGES: { id: Range; label: string; hint: string }[] = [
  { id: 'MTD', label: 'Month', hint: 'This month against the budget for this month' },
  { id: 'YTD', label: 'Year to date', hint: 'The fiscal year to date against the budget for the same months' },
];

const CARD_STYLE: Record<string, { icon: typeof Coins; tint: string }> = {
  revenue: { icon: Layers, tint: 'bg-accent-soft text-accent' },
  gross_profit: { icon: BarChart3, tint: 'bg-[#f1ecfe] text-[#6d28d9]' },
  operating_expenses: { icon: Coins, tint: 'bg-negative-soft text-negative' },
  ebitda: { icon: TrendingUp, tint: 'bg-positive-soft text-positive' },
  net_income: { icon: Trophy, tint: 'bg-warning-soft text-warning' },
};
const VIEW_ICON: Record<string, typeof Coins> = { CFO: Scale, CA: Scale, FINANCE: Users, CUSTOM: Layers };
/** Panels a view can show, with the names a person chooses them by. */
const SECTION_LABELS: Record<string, string> = {
  trend: 'Actual vs budget vs forecast', insights: 'Insights', plan_vs_actual: 'Plan vs actual', scenarios: 'Scenarios', drivers: 'Largest differences', shortcuts: 'Planning shortcuts',
};

const monthLabel = (month: string, locale: string) => new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`));

function ViewMenu({ data, onSaved }: { data: any; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState<{ measures: string[]; sections: string[] } | null>(null);
  const save = useMutation({
    mutationFn: (body: object) => api('/planning/fpa/view', { method: 'PUT', body }),
    onSuccess: () => { setOpen(false); setCustom(null); onSaved(); },
  });
  const customView = data.views.find((v: any) => v.is_custom);
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const Icon = VIEW_ICON[data.view.code] ?? Layers;
  return (
    <div className="relative">
      <span className="me-2 text-[13px] text-ink-2">View as</span>
      <button className="btn" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}><Icon size={15} aria-hidden />{data.view.label}<ChevronDown size={14} aria-hidden /></button>
      {open && (
        <div role="menu" className="absolute end-0 z-30 mt-1 w-80 rounded-[12px] border border-line bg-surface p-1.5 shadow-lg">
          {data.views.map((v: any) => {
            const ViewIcon = VIEW_ICON[v.code] ?? Layers;
            return (
              <button key={v.code} role="menuitemradio" aria-checked={v.code === data.view.code}
                onClick={() => (v.is_custom ? setCustom({ measures: data.view.is_custom ? data.view.measures : v.measures, sections: data.view.is_custom ? data.view.sections : v.sections }) : save.mutate({ viewCode: v.code }))}
                className={`flex w-full items-start gap-3 rounded-[8px] px-3 py-2 text-start hover:bg-subtle ${v.code === data.view.code ? 'bg-subtle' : ''}`}>
                <ViewIcon size={17} className="mt-0.5 text-ink-2" aria-hidden />
                <span className="flex-1"><span className="block text-[13px] font-semibold">{v.label}</span><span className="block text-[12px] text-ink-2">{v.description}</span></span>
                {v.code === data.view.code && <Check size={15} className="mt-0.5 text-accent" aria-hidden />}
              </button>
            );
          })}
          {custom && customView && (
            <form className="mt-1 border-t border-line p-3 text-[13px]" onSubmit={(e) => { e.preventDefault(); save.mutate({ viewCode: customView.code, ...custom }); }}>
              <fieldset><legend className="font-medium">Cards</legend>
                {data.measures.map((m: any) => (
                  <label key={m.measure} className="mt-1 flex items-center gap-2"><input type="checkbox" checked={custom.measures.includes(m.measure)} onChange={() => setCustom({ ...custom, measures: toggle(custom.measures, m.measure) })} />{m.label}</label>
                ))}
              </fieldset>
              <fieldset className="mt-2"><legend className="font-medium">Panels</legend>
                {Object.entries(SECTION_LABELS).map(([key, label]) => (
                  <label key={key} className="mt-1 flex items-center gap-2"><input type="checkbox" checked={custom.sections.includes(key)} onChange={() => setCustom({ ...custom, sections: toggle(custom.sections, key) })} />{label}</label>
                ))}
              </fieldset>
              <FormError error={save.error} />
              <button className="btn btn-primary mt-2 w-full justify-center" disabled={save.isPending || !custom.measures.length}>Save my view</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function TrendPanel({ data, measure, setMeasure }: { data: any; measure: string; setMeasure: (m: string) => void }) {
  const { user, entity } = useWorkspace();
  const money = useMoney();
  const months: any[] = data.months;
  const labels = useMemo(() => months.map((m) => monthLabel(m.month, user.locale)), [months, user.locale]);
  const series = useMemo(() => {
    const pick = (key: string) => months.map((m) => (m[key] ? Number(m[key][measure]) : null));
    return [
      { name: 'Actual', key: 'ACTUAL', type: 'line' as const, color: SERIES_COLORS[0], area: true, values: pick('ACTUAL') },
      ...(data.budget ? [{ name: `Budget: ${data.budget.name}`, key: 'BUDGET', type: 'line' as const, color: SERIES_COLORS[1], dash: 'dashed' as const, values: pick('BUDGET') }] : []),
      ...(data.forecast ? [{ name: `Forecast: ${data.forecast.name}`, key: 'FORECAST', type: 'line' as const, color: SERIES_COLORS[2], dash: 'dotted' as const, values: pick('FORECAST') }] : []),
    ];
  }, [months, measure, data.budget, data.forecast]);
  const firstFuture = months.findIndex((m) => m.is_future);
  const shade = useMemo(() => (firstFuture >= 0 ? { index: firstFuture, label: 'Forecast' } : undefined), [firstFuture]);
  const tooltip = useMemo(() => (s: number, i: number) => {
    const row = months[i][series[s].key];
    return row ? `${money.full(row[measure])} ${entity.functional_currency}` : 'No figures';
  }, [months, series, measure, money, entity.functional_currency]);
  return (
    <Panel title="Actual vs Budget vs Forecast" icon={LineChart}
      info="Actuals come from posted journals. The budget and forecast are the versions named in the legend: the approved or latest version covering this month, unless chosen."
      actions={<Segmented label="Measure" value={measure} onChange={setMeasure} options={data.measures.map((m: any) => ({ id: m.measure, label: m.label }))} />}>
      <Chart labels={labels} series={series} height={280} summary={`${measure} by month: actual, budget and forecast.`} format={money.compact} tooltipValue={tooltip} shadeFrom={shade} />
      {!data.budget && !data.forecast && <p className="mt-2 text-[12px] text-ink-2">No budget or forecast covers this month yet, so only actuals are shown.</p>}
    </Panel>
  );
}

function Insights({ data }: { data: any }) {
  const { user, entity } = useWorkspace();
  const money = useMoney();
  const by = (m: string) => data.comparison.find((c: any) => c.measure === m);
  const items: { tone: 'good' | 'bad' | 'info'; text: string }[] = [];
  const range = data.range === 'MTD' ? data.period.name : 'the year to date';
  for (const m of ['revenue', 'operating_expenses', 'net_income']) {
    const c = by(m);
    if (!c || c.variance_percent === null || c.favourable === null) continue;
    const above = !c.variance.startsWith('-');
    items.push({ tone: c.favourable ? 'good' : 'bad', text: `${c.label} is ${c.variance_percent.replace('-', '')}% ${above ? 'above' : 'below'} budget for ${range}.` });
  }
  const top = data.drivers[0];
  if (top) items.push({ tone: top.favourable ? 'good' : 'bad', text: `The largest difference is ${top.code} ${top.name}: ${money.full(top.variance.replace('-', ''))} ${entity.functional_currency} ${top.variance.startsWith('-') ? 'below' : 'above'} budget.` });
  const next = data.months.find((m: any) => m.is_future && m.FORECAST);
  if (next) items.push({ tone: 'info', text: `Forecast EBITDA for ${monthLabel(next.month, user.locale)} is ${money.full(next.FORECAST.ebitda)} ${entity.functional_currency}.` });
  const icon = { good: <TrendingUp size={15} aria-hidden />, bad: <TrendingDown size={15} aria-hidden />, info: <Lightbulb size={15} aria-hidden /> };
  const tint = { good: 'bg-positive-soft text-positive', bad: 'bg-negative-soft text-negative', info: 'bg-warning-soft text-warning' };
  return (
    <Panel title="Plan Insights" icon={Lightbulb} info="Worked out from your posted figures, budget and forecast. Each sentence restates a calculated figure; no AI is involved."
      actions={<span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">From your plan and ledger</span>}>
      {items.length ? (
        <ul className="space-y-2">
          {items.slice(0, 4).map((i) => (
            <li key={i.text} className="flex gap-3 rounded-[10px] border border-line p-3 text-[13px]">
              <span className={`flex size-7 shrink-0 items-center justify-center rounded-full ${tint[i.tone]}`}>{icon[i.tone]}</span>{i.text}
            </li>
          ))}
        </ul>
      ) : <p className="text-[13px] text-ink-2">Insights appear once there is a budget to compare with, or a forecast ahead.</p>}
    </Panel>
  );
}

function PlanVsActual({ data }: { data: any }) {
  const range = data.range === 'MTD' ? data.period.name : `Year to date to ${data.period.name}`;
  return (
    <Panel title="Financial Plan vs Actual" icon={FileText} info={`Actual from posted journals against ${data.budget ? `the budget "${data.budget.name}"` : 'the budget'}, for months that have both.`}
      actions={<span className="text-[12px] text-ink-2">{range}</span>}>
      {!data.budget ? <EmptyState title="No budget covers this month">Create a budget to compare against.</EmptyState> : !data.compared_months.length ? (
        <EmptyState title="Nothing to compare yet">The budget has no figures for the months in this range.</EmptyState>
      ) : (
        <div className="overflow-auto">
          <table className="fin-table">
            <thead><tr><th>Measure</th><th className="num">Actual</th><th className="num">Budget</th><th className="num">Variance</th><th className="num">Variance %</th></tr></thead>
            <tbody>
              {data.comparison.map((c: any) => (
                <tr key={c.measure}>
                  <td>{c.label}</td><td className="num"><Money value={c.actual} /></td><td className="num"><Money value={c.plan} /></td>
                  <td className={`num ${c.favourable === true ? 'text-positive' : c.favourable === false ? 'text-negative' : ''}`}><Money value={c.variance} /></td>
                  <td className="num">{c.variance_percent === null ? <span className="text-ink-3">—</span> : <Change pct={c.variance_percent} label="" goodWhenUp={c.measure !== 'operating_expenses'} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function Scenarios() {
  const { entity, can } = useWorkspace();
  const scenarios = useQuery<any[]>({ queryKey: ['planning-scenarios', entity.id], queryFn: () => api(`/planning/scenarios?entityId=${entity.id}`) });
  const [chosen, setChosen] = useState<string | null>(null);
  const [link] = useMenuItems(['scenarios']);
  const list = scenarios.data ?? [];
  const selected = chosen ?? list[0]?.id ?? null;
  return (
    <Panel title="Scenario Analysis" icon={Network} info="Scenarios are a base version with percentage adjustments. Their figures are assumptions, not actuals.">
      {scenarios.error && <ErrorState error={scenarios.error} onRetry={() => scenarios.refetch()} />}
      {list.length ? (
        <ul className="space-y-1.5" role="radiogroup" aria-label="Scenario">
          {list.slice(0, 4).map((s) => (
            <li key={s.id}>
              <label className="flex cursor-pointer items-center gap-3 rounded-[10px] border border-line px-3 py-2 text-[13px] has-[:checked]:border-accent">
                <input type="radio" name="scenario" checked={selected === s.id} onChange={() => setChosen(s.id)} />
                <span className="flex-1 font-medium">{s.name}<span className="block text-[12px] font-normal text-ink-2">{s.type_label} on {s.base_version_name}</span></span>
                <span className="text-end text-[12px] text-ink-2">{s.adjustments.map((a: any) => `${a.percent.startsWith('-') ? '' : '+'}${a.percent}% ${a.view_label ?? a.account_name}`).join(', ') || 'No adjustment'}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : !scenarios.isPending && <p className="text-[13px] text-ink-2">No scenarios yet.{can('planning.edit') ? ' Create one on Scenario Analysis.' : ''}</p>}
      {link && <Link href={link.route!} className="btn mt-3 w-full justify-center"><FlaskConical size={15} aria-hidden />{list.length ? 'Compare scenarios' : 'Open Scenario Analysis'}</Link>}
    </Panel>
  );
}

function Drivers({ data }: { data: any }) {
  const largest = Math.max(1, ...data.drivers.map((d: any) => Math.abs(Number(d.variance_percent ?? 0))));
  return (
    <Panel title="Largest Differences" icon={Target} info="The accounts that differ most from budget over the range, in either direction. Green is favourable, red adverse.">
      {data.drivers.length ? (
        <ul className="space-y-3 text-[13px]">
          {data.drivers.map((d: any) => {
            const pct = d.variance_percent === null ? null : Number(d.variance_percent);
            return (
              <li key={d.key} className="grid grid-cols-[minmax(0,1fr)_7rem_4.5rem] items-center gap-3">
                <span className="truncate" title={`${d.code} ${d.name}`}>{d.name}</span>
                <span className="h-2 rounded-full bg-subtle" aria-hidden>
                  <span className={`block h-2 rounded-full ${d.favourable ? 'bg-positive-fill' : 'bg-negative-fill'}`} style={{ width: `${pct === null ? 100 : Math.max(6, (Math.abs(pct) / largest) * 100)}%` }} />
                </span>
                <span className={`text-end font-semibold tabular ${d.favourable ? 'text-positive' : 'text-negative'}`}>{d.variance_percent === null ? <Money value={d.variance} /> : `${d.variance_percent.startsWith('-') ? '' : '+'}${d.variance_percent}%`}</span>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-[13px] text-ink-2">{data.budget ? 'Actuals match the budget for this range.' : 'Appears once there is a budget to compare with.'}</p>}
    </Panel>
  );
}

const SHORTCUTS: Record<string, { label: string; text: string; icon: typeof Coins }> = {
  budgeting: { label: 'Budgeting', text: 'Plan and manage budgets across departments', icon: CalendarRange },
  forecasting: { label: 'Forecasting', text: 'Generate and manage financial forecasts', icon: TrendingUp },
  planning: { label: 'Financial Planning', text: 'Long-term planning and resource allocation', icon: Layers },
  scenarios: { label: 'What-if Scenarios', text: 'Model business scenarios and assess impact', icon: FlaskConical },
};

function Shortcuts() {
  const items = useMenuItems(Object.keys(SHORTCUTS));
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-1.5 text-[15px] font-semibold"><Layers size={17} className="text-ink-2" aria-hidden />Planning & Analysis</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {items.map((m) => {
          const s = SHORTCUTS[m.code];
          return (
            <Link key={m.code} href={m.route!} className="group flex items-start gap-3 rounded-[14px] border border-line bg-surface p-4 hover:border-accent">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[#f1ecfe] text-[#6d28d9]"><s.icon size={18} aria-hidden /></span>
              <span className="flex-1 text-[13px]"><span className="block font-semibold">{s.label}</span><span className="text-ink-2">{s.text}</span></span>
              <ArrowRight size={15} className="mt-0.5 text-ink-3 group-hover:text-accent" aria-hidden />
            </Link>
          );
        })}
        <a href="#variance-detail" className="group flex items-start gap-3 rounded-[14px] border border-line bg-surface p-4 hover:border-accent">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[#f1ecfe] text-[#6d28d9]"><Scale size={18} aria-hidden /></span>
          <span className="flex-1 text-[13px]"><span className="block font-semibold">Variance Analysis</span><span className="text-ink-2">Analyse actual against plan, account by account</span></span>
          <ArrowRight size={15} className="mt-0.5 text-ink-3 group-hover:text-accent" aria-hidden />
        </a>
      </div>
    </section>
  );
}

export function FpaDashboard() {
  const { entity, period, can, user } = useWorkspace();
  const client = useQueryClient();
  const [range, setRange] = useState<Range>('MTD');
  const [measure, setMeasure] = useState('revenue');
  const query = useQuery<any>({
    queryKey: ['fpa', entity.id, period?.id, range], enabled: Boolean(period),
    queryFn: ({ signal }) => api(`/planning/fpa?entityId=${entity.id}&periodId=${period!.id}&range=${range}`, { signal }),
  });
  const [budgetLink] = useMenuItems(['budgeting']);
  if (!period) return <Card><EmptyState title="Choose a period" /></Card>;
  if (query.error) return <Card><ErrorState error={query.error} onRetry={() => query.refetch()} /></Card>;
  if (!query.data) return <Card><Skeleton rows={10} /></Card>;
  const d = query.data;
  const show = (section: string) => d.view.sections.includes(section);
  const label = (m: string) => d.measures.find((x: any) => x.measure === m)?.label ?? m;
  const exportCsv = () => downloadCsv(`fpa-${entity.name}-${d.period.name}-${range}.csv`, [
    ['Measure', 'Actual', 'Budget', 'Variance', 'Variance %'], ...d.comparison.map((c: any) => [c.label, c.actual, c.plan, c.variance, c.variance_percent]),
  ]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-[12px] bg-accent-soft text-accent"><BarChart3 size={24} aria-hidden /></span>
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight">FP&amp;A</h1>
            <p className="text-[14px] text-ink-2">Financial Planning &amp; Analysis · {d.entity.name}, {d.period.name}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ViewMenu data={d} onSaved={() => client.invalidateQueries({ queryKey: ['fpa'] })} />
          <Segmented label="Range" value={range} onChange={setRange} options={RANGES} />
          <button className="btn" disabled={!d.comparison.length} onClick={exportCsv}><Download size={15} aria-hidden />Export</button>
          {can('planning.edit') && budgetLink && <Link href={budgetLink.route!} className="btn btn-primary"><Plus size={15} aria-hidden />Create Plan</Link>}
        </div>
      </div>

      <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${d.view.measures.length >= 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
        {d.view.measures.map((m: string) => {
          const c = d.comparison.find((x: any) => x.measure === m);
          const style = CARD_STYLE[m] ?? CARD_STYLE.revenue;
          const actual = d.months.find((x: any) => x.month === d.period.month)?.ACTUAL?.[m] ?? null;
          return (
            <StatCard key={m} label={label(m)} icon={style.icon} tint={style.tint} value={c ? c.actual : actual}
              change={c ? <Change pct={c.variance_percent} label="budget" goodWhenUp={m !== 'operating_expenses'} /> : <span className="text-[12px] text-ink-2">{d.budget ? 'No budget figures for this range' : 'No budget for this month'}</span>}
              trend={d.months.filter((x: any) => !x.is_future).map((x: any) => (x.ACTUAL ? Number(x.ACTUAL[m]) : null))} />
          );
        })}
      </div>

      {(show('trend') || show('insights')) && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
          {show('trend') && <TrendPanel data={d} measure={measure} setMeasure={setMeasure} />}
          {show('insights') && <Insights data={d} />}
        </div>
      )}

      {(show('plan_vs_actual') || show('scenarios') || show('drivers')) && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
          {show('plan_vs_actual') && <PlanVsActual data={d} />}
          {show('scenarios') && <Scenarios />}
          {show('drivers') && <Drivers data={d} />}
        </div>
      )}

      <FpaModelingSuite periodId={period.id} />

      {show('shortcuts') && <Shortcuts />}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-accent-soft px-4 py-3 text-[13px]">
        <span className="flex items-start gap-2"><Info size={16} className="mt-0.5 text-accent" aria-hidden />
          <span><span className="font-semibold">Role-based FP&amp;A.</span> This page opens in the view set for your role ({d.view.label}); choose another under View as. What you can see and change still follows your permissions{user.roles.length ? '' : ' in each company'}.</span>
        </span>
        {can('users.manage') && <Link href="/administration/roles" className="btn">Manage role permissions</Link>}
      </div>
    </div>
  );
}
