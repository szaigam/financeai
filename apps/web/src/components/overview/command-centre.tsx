'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Building2, CalendarClock, CheckCircle2, Circle, ClipboardCheck, Coins,
  FileText, Gauge, Landmark, type LucideIcon, Minus, PieChart, Receipt, Scale, Sparkles, TrendingUp, Wallet, Waves,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Chart, type ChartSeries, SERIES_COLORS } from '@/components/chart';
import { Segmented, Sparkline, amountSize, useMenuItems, useMoney } from '@/components/finance';
import { EmptyState, ErrorState, Explain, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS, SEQUENTIAL_BLUE } from '@/lib/chart-theme';

/**
 * The Finance & Accounts Command Centre: one screen of the figures a finance team checks first. Every number is read from
 * the overview, workspace, ageing, FP&A and close-checklist endpoints; nothing is estimated here. A figure the API does not
 * return is shown as not available, never filled in.
 */

type Num = string | null | undefined;

const n = (v: Num) => (v === null || v === undefined ? null : Number(v));

/** The route of a menu item the person can open, so drill-downs never lead to a page they cannot see. */
function useRoute() {
  const { can, modules } = useWorkspace();
  return useCallback((code: string) => {
    const m = modules.find((x) => x.code === code && x.route && (!x.permission_code || can(x.permission_code)));
    return m?.route ?? undefined;
  }, [modules, can]);
}

export function Tile({ title, icon: Icon, note, info, actions, children, className = '', bodyClass = 'p-4' }: {
  title: string; icon: LucideIcon; note?: ReactNode; info?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string;
}) {
  return (
    <section className={`flex min-w-0 flex-col rounded-[14px] border border-line bg-surface shadow-[0_1px_2px_rgba(23,43,77,0.05)] ${className}`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        {/* The title is never cut short; a note (the date it is at, the range it covers) goes on its own line under it. */}
        <div className="flex min-w-0 items-start gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-accent-soft text-accent"><Icon size={15} aria-hidden /></span>
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-[14px] font-semibold leading-snug text-ink">{title}{info && <Explain label={title}>{info}</Explain>}</h2>
            {note && <p className="text-[12px] text-ink-2">{note}</p>}
          </div>
        </div>
        {actions}
      </header>
      <div className={`min-w-0 flex-1 ${bodyClass}`}>{children}</div>
    </section>
  );
}

function Delta({ pct, goodWhenUp = true, suffix = '%', label }: { pct: string | null; goodWhenUp?: boolean | null; suffix?: string; label?: string }) {
  if (pct === null) return <span className="text-[12px] text-ink-3">No comparison{label ? ` with ${label}` : ''}</span>;
  const value = Number(pct);
  const up = value > 0;
  const down = value < 0;
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus;
  const good = goodWhenUp === null || (!up && !down) ? null : up === goodWhenUp;
  const tone = good === true ? 'text-positive' : good === false ? 'text-negative' : 'text-ink-2';
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-[12px]">
      <span className={`inline-flex items-center gap-0.5 font-semibold tabular ${tone}`}><Icon size={13} aria-hidden />{up ? '+' : ''}{pct}{suffix}</span>
      {label && <span className="text-ink-2">vs {label}</span>}
    </span>
  );
}

function Kpi({ label, icon: Icon, tint, value, pct, goodWhenUp, trend, trendColor, href, previousLabel }: {
  label: string; icon: LucideIcon; tint: string; value: Num; pct: string | null; goodWhenUp: boolean | null; trend: (number | null)[];
  trendColor: string; href?: string; previousLabel: string;
}) {
  const money = useMoney();
  const { entity } = useWorkspace();
  const text = money.kpi(value ?? null);
  const body = (
    <>
      <div className="flex items-center gap-2">
        <span className={`flex size-8 shrink-0 items-center justify-center rounded-[9px] ${tint}`}><Icon size={16} aria-hidden /></span>
        <p className="truncate text-[12.5px] font-semibold text-ink">{label}</p>
      </div>
      <p className={`mt-2 whitespace-nowrap font-bold tracking-tight tabular text-ink ${amountSize(text)}`} title={value == null ? undefined : `${money.full(value)} ${entity.functional_currency}`}>{text}</p>
      <div className="mt-1"><Delta pct={pct} goodWhenUp={goodWhenUp} label={previousLabel} /></div>
      <div className="mt-2 h-[48px]"><Sparkline values={trend} color={trendColor} height={48} /></div>
    </>
  );
  const cls = 'block min-w-0 rounded-[14px] border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(23,43,77,0.05)] transition';
  const title = `${label}: ${text} ${entity.functional_currency}`;
  return href
    ? <Link href={href} title={`${title}. Open the detail.`} className={`${cls} hover:border-accent/40 hover:shadow-md`}>{body}</Link>
    : <div title={title} className={cls}>{body}</div>;
}

function TrendTile({ trend }: { trend: any }) {
  const { entity, periods, setPeriodId } = useWorkspace();
  const router = useRouter();
  const route = useRoute();
  const money = useMoney();
  // Annual statements put each year's figures in its last month, so such a company starts on years.
  const annual = (trend?.monthly ?? []).some((m: any) => m.data_basis === 'ANNUAL_LUMP_SUM');
  const [grain, setGrain] = useState<'monthly' | 'quarterly' | 'yearly'>(annual ? 'yearly' : 'monthly');
  const rows: any[] = trend?.[grain]?.length ? trend[grain] : trend?.monthly ?? [];
  const keys = [['Revenue', 'revenue', 'bar'], ['Expenses', 'expenses', 'bar'], ['Gross profit', 'gross_profit', 'line']] as const;
  const series = useMemo<ChartSeries[]>(() => keys.map(([name, key, type], i) => ({
    name, type, values: rows.map((r) => n(r[key])), color: [SERIES_COLORS[0], SEQUENTIAL_BLUE[2], SERIES_COLORS[3]][i],
  })), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const labels = useMemo(() => rows.map((r) => r.label as string), [rows]);
  const tooltip = useCallback((s: number, i: number) => `${money.full(rows[i]?.[keys[s][1]] ?? null)} ${entity.functional_currency}`, [rows, money, entity.functional_currency]); // eslint-disable-line react-hooks/exhaustive-deps
  // Drill-down: a click on a month (or the last month of a quarter or year) opens the income statement for that period.
  const drill = useCallback((i: number) => {
    const end = rows[i]?.end ? String(rows[i].end).slice(0, 10) : null;
    const target = end && periods.find((p) => String(p.start_date).slice(0, 10) <= end && end <= String(p.end_date).slice(0, 10));
    const href = route('fs-income-statement');
    if (!target || !href) return;
    setPeriodId(target.id);
    router.push(href);
  }, [rows, periods, setPeriodId, router, route]);
  return (
    <Tile
      title="Revenue vs Expenses Trend" icon={BarChart3} note={`(${entity.functional_currency})`}
      info="Posted journals by month, quarter or financial year. Gross profit is revenue less cost of sales."
      actions={<Segmented label="Grouping" value={grain} onChange={setGrain} options={[{ id: 'monthly', label: 'Months' }, { id: 'quarterly', label: 'Quarters' }, { id: 'yearly', label: 'Years' }]} />}
    >
      {annual && grain !== 'yearly' && (
        <p role="note" className="mb-2 rounded-[8px] bg-warning-soft px-3 py-1.5 text-[12px] text-warning">These figures come from annual statements, so each year sits in its last month; the months between hold no separate activity. Years show the movement.</p>
      )}
      {rows.length ? <Chart labels={labels} series={series} height={260} summary={`Revenue, expenses and gross profit by ${grain.replace('ly', '')}.`} format={money.compact} tooltipValue={tooltip} onSelect={drill} title="Revenue vs expenses trend" />
        : <EmptyState title="No months with postings yet" />}
    </Tile>
  );
}

function MarginTile({ margins, previousLabel }: { margins: any; previousLabel: string }) {
  const rows: [string, string, string][] = [
    ['gross_margin', 'Gross margin', SEQUENTIAL_BLUE[5]], ['ebitda_margin', 'EBITDA margin', SERIES_COLORS[0]],
    ['ebit_margin', 'Operating margin (EBIT)', SEQUENTIAL_BLUE[3]], ['net_margin', 'Net margin', SEQUENTIAL_BLUE[2]],
  ];
  const net = n(margins?.net_margin?.value);
  // One ring per margin, outermost first; each arc is its share of revenue, clipped to 0-100 for drawing only.
  const rings = rows.map(([key, , color], i) => ({ key, color, r: 52 - i * 10, v: n(margins?.[key]?.value) }));
  return (
    <Tile title="Profitability Performance" icon={PieChart} info="Each margin is the measure divided by revenue for the selected range. Rings are clipped at 0% and 100% for drawing; the figures are not.">
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative mx-auto size-[150px] shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
            {rings.map(({ key, color, r, v }) => {
              const c = 2 * Math.PI * r;
              const share = v === null ? 0 : Math.max(0, Math.min(100, v)) / 100;
              return (
                <g key={key}>
                  <circle cx="60" cy="60" r={r} fill="none" stroke="#EEF2F7" strokeWidth="7" />
                  {share > 0 && <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${c * share} ${c}`} />}
                </g>
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[19px] font-bold tabular text-ink">{net === null ? 'n/a' : `${net.toFixed(1)}%`}</span>
            <span className="text-[11px] text-ink-2">Net margin</span>
          </div>
        </div>
        <ul className="min-w-48 flex-1 divide-y divide-[#EEF2F7] text-[13px]">
          {rows.map(([key, label, color]) => {
            const m = margins?.[key];
            return (
              <li key={key} className="flex items-center justify-between gap-3 py-2">
                <span className="flex items-center gap-2"><span className="size-2.5 rounded-[3px]" style={{ background: color }} aria-hidden />{label}</span>
                <span className="text-end">
                  <span className="font-semibold tabular">{m?.value === null || m?.value === undefined ? 'n/a' : `${m.value}%`}</span>
                  {m?.change_pp !== null && m?.change_pp !== undefined && <span className="block"><Delta pct={m.change_pp} suffix=" pp" label={previousLabel} /></span>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </Tile>
  );
}

function PositionTile({ bs, asOf, href }: { bs: any; asOf: string; href?: string }) {
  const money = useMoney();
  if (!bs) return <Tile title="Financial Position" icon={Scale}><EmptyState title="No balance sheet for this range" /></Tile>;
  const total = n(bs.assets?.total_assets);
  const share = (v: Num) => (total && n(v) !== null ? `${((n(v)! / total) * 100).toFixed(1)}%` : '—');
  const heads: [string, Num, LucideIcon, string][] = [
    ['Total assets', bs.assets?.total_assets, Building2, 'bg-accent-soft text-accent'],
    ['Total liabilities', bs.liabilities?.total_liabilities, Receipt, 'bg-negative-soft text-negative'],
    ['Total equity', bs.equity?.total_equity, Landmark, 'bg-positive-soft text-positive'],
  ];
  const lines: [string, Num][] = [
    ['Current assets', bs.assets?.total_current_assets], ['Non-current assets', bs.assets?.total_non_current_assets],
    ['Current liabilities', bs.liabilities?.total_current_liabilities], ['Non-current liabilities', bs.liabilities?.total_non_current_liabilities],
    ['Total equity', bs.equity?.total_equity],
  ];
  const ok = bs.validation?.is_balanced;
  return (
    <Tile
      title="Financial Position" icon={Scale} note={`at ${asOf}`}
      actions={ok === undefined ? null : (
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ok ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative'}`} title={`Assets less liabilities and equity: ${money.full(bs.validation.difference)}`}>
          {ok ? 'Balanced' : 'Out of balance'}
        </span>
      )}
    >
      <div className="grid grid-cols-3 gap-2">
        {heads.map(([label, v, Icon, tint]) => (
          <div key={label} className="min-w-0 rounded-[10px] border border-line p-2.5">
            <span className={`flex size-6 items-center justify-center rounded-[6px] ${tint}`}><Icon size={13} aria-hidden /></span>
            <p className="mt-1 text-[11px] leading-tight text-ink-2">{label}</p>
            <p className="whitespace-nowrap text-[12px] font-bold tabular tracking-tight" title={money.full(v ?? null)}>{money.full(v ?? null)}</p>
          </div>
        ))}
      </div>
      <table className="mt-3 w-full text-[12.5px]">
        <thead><tr className="text-[11px] text-ink-2"><th className="py-1 text-start font-medium">Key items</th><th className="py-1 text-end font-medium">Amount</th><th className="py-1 text-end font-medium">% of assets</th></tr></thead>
        <tbody>
          {lines.map(([label, v]) => (
            <tr key={label} className="border-t border-line"><td className="py-1.5">{label}</td><td className="py-1.5 text-end tabular">{money.full(v ?? null)}</td><td className="py-1.5 text-end tabular text-ink-2">{share(v)}</td></tr>
          ))}
        </tbody>
      </table>
      {href && <Link href={href} className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline">Balance sheet <ArrowRight size={12} aria-hidden /></Link>}
    </Tile>
  );
}

function CashTile({ bridge, label, href }: { bridge: any; label: string; href?: string }) {
  const money = useMoney();
  const flows: [string, Num, LucideIcon][] = [['Operating cash flow', bridge?.operating, Waves], ['Investing cash flow', bridge?.investing, TrendingUp], ['Financing cash flow', bridge?.financing, Landmark]];
  const tone = (v: Num) => (n(v) === null ? 'text-ink-2' : n(v)! < 0 ? 'text-negative' : 'text-positive');
  return (
    <Tile title="Cash Flow Summary" icon={Coins} note={`(${label})`} info="Indirect method from posted journals for the selected range.">
      {!bridge ? <EmptyState title="No cash flow for this range" /> : (
        <div className="space-y-2">
          {flows.map(([name, v, Icon]) => (
            <div key={name} className="flex items-center justify-between gap-2 rounded-[10px] border border-line px-3 py-2.5 text-[13px]">
              <span className="flex items-center gap-2"><Icon size={14} className="text-ink-2" aria-hidden />{name}</span>
              <span className={`font-semibold tabular ${tone(v)}`}>{money.full(v ?? null)}</span>
            </div>
          ))}
          <div className={`flex items-center justify-between gap-2 rounded-[10px] px-3 py-3 text-[14px] font-bold ${n(bridge.net)! < 0 ? 'bg-negative-soft text-negative' : 'bg-positive-soft text-positive'}`}>
            <span>Net cash flow</span><span className="tabular">{money.full(bridge.net)}</span>
          </div>
          {href && <Link href={href} className="inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline">Cash flow statement <ArrowRight size={12} aria-hidden /></Link>}
        </div>
      )}
    </Tile>
  );
}

function WorkingCapitalTile({ wc, cur, href }: { wc: any; cur: any; href?: string }) {
  const money = useMoney();
  const days = (v: Num) => (n(v) === null ? '—' : `${Number(v).toFixed(0)} days`);
  const rows: [string, Num, Num, string][] = [
    ['Receivables', cur?.receivables, wc?.dso, 'Days sales outstanding'],
    ['Inventory', cur?.inventory, wc?.dio, 'Days inventory outstanding'],
    ['Payables', cur?.payables, wc?.dpo, 'Days payables outstanding'],
  ];
  return (
    <Tile
      title="Working Capital" icon={Gauge} info="Current assets less current liabilities at the end of the range. Days use 30-day months."
      actions={<span className="rounded-full border border-positive/30 bg-positive-soft px-2 py-0.5 text-[11px] font-semibold tabular text-positive">NWC {money.full(wc?.working_capital ?? cur?.working_capital ?? null)}</span>}
    >
      <ul className="divide-y divide-[#EEF2F7] text-[13px]">
        {rows.map(([label, v, d, hint]) => (
          <li key={label} className="flex items-center justify-between gap-2 py-2.5">
            <span>{label}</span>
            <span className="flex items-center gap-3"><span className="font-semibold tabular">{money.full(v ?? null)}</span><span className="w-16 text-end text-[12px] text-ink-2 tabular" title={hint}>{days(d)}</span></span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center justify-between rounded-[10px] bg-canvas px-3 py-2.5 text-[13px]">
        <span className="flex items-center gap-2"><CalendarClock size={14} className="text-ink-2" aria-hidden />Cash conversion cycle</span>
        <span className="font-bold tabular">{days(wc?.cash_conversion_cycle)}</span>
      </div>
      <div className="mt-2 flex justify-between text-[12px] text-ink-2">
        <span>Current ratio <b className="tabular text-ink">{n(wc?.current_ratio) === null ? 'n/a' : `${Number(wc.current_ratio).toFixed(2)}x`}</b></span>
        <span>Quick ratio <b className="tabular text-ink">{n(wc?.quick_ratio) === null ? 'n/a' : `${Number(wc.quick_ratio).toFixed(2)}x`}</b></span>
      </div>
      {href && <Link href={href} className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline">Working capital analysis <ArrowRight size={12} aria-hidden /></Link>}
    </Tile>
  );
}

const AGE_COLORS = [CHART_TOKENS.positive, CHART_TOKENS.accent, CHART_TOKENS.warning, CHART_TOKENS.negative, CHART_TOKENS.negativeDeep, CHART_TOKENS.inkMuted];

function AgeingTile({ kind, title, href, balance }: { kind: 'AR' | 'AP'; title: string; href?: string; balance: Num }) {
  const { entity, period } = useWorkspace();
  const money = useMoney();
  const asOf = period!.end_date;
  // Same key as the custom-grid ageing panel, so the two views share one request.
  const q = useQuery<any>({ queryKey: ['aging', kind, entity.id, asOf], queryFn: () => api(`/subledger/${kind}/aging?entityId=${entity.id}&asOf=${asOf}`), retry: false });
  const buckets: string[] = q.data?.buckets ?? [];
  const values = buckets.map((b) => n(q.data?.totals?.[b]) ?? 0);
  const max = Math.max(0, ...values) || 1;
  return (
    <Tile title={title} icon={kind === 'AR' ? Wallet : Receipt} note={`at ${asOf}`} info={`Open ${kind === 'AR' ? 'customer invoices' : 'supplier bills'} by days past due.`}
      actions={href && <Link href={href} className="text-[12px] font-medium text-accent hover:underline">Open ledger</Link>}>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <Skeleton rows={4} /> : Number(q.data.total ?? 0) === 0 ? (
        <div className="py-4 text-center text-[13px] text-ink-2">
          <p>No open {kind === 'AR' ? 'invoices' : 'bills'} to age.</p>
          <p className="mt-1">Ledger balance <b className="tabular text-ink">{money.full(balance ?? null)}</b></p>
        </div>
      ) : (
        <div>
          <p className="text-[12px] text-ink-2">Outstanding <b className="tabular text-ink">{money.full(q.data.total)}</b></p>
          <div className="mt-2 flex h-[180px] items-end gap-2" role="img" aria-label={buckets.map((b, i) => `${b}: ${money.full(String(values[i]))}`).join(', ')}>
            {buckets.map((b, i) => (
              <div key={b} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 self-stretch" title={`${b}: ${money.full(q.data.totals[b])}`}>
                <span className="truncate text-[11px] font-semibold tabular text-ink">{money.compact(values[i])}</span>
                <div className="w-full max-w-12 rounded-t-[5px]" style={{ height: `${Math.max(2, (values[i] / max) * 120)}px`, background: AGE_COLORS[i % AGE_COLORS.length] }} />
                <span className="text-center text-[10.5px] leading-tight text-ink-2">{b}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Tile>
  );
}

function BudgetTile({ range, href }: { range: string; href?: string }) {
  const { entity, period } = useWorkspace();
  const money = useMoney();
  // The FP&A endpoint compares month to date or year to date; quarter to date is not one of its ranges.
  const fpaRange = range === 'MTD' ? 'MTD' : 'YTD';
  const q = useQuery<any>({
    queryKey: ['planning-fpa-summary', entity.id, period?.id, fpaRange],
    queryFn: () => api(`/planning/fpa?entityId=${entity.id}&periodId=${period!.id}&range=${fpaRange}`),
    enabled: Boolean(period), retry: false, staleTime: 60_000,
  });
  const rows: any[] = q.data?.comparison ?? [];
  return (
    <Tile title="Budget vs Actual" icon={ClipboardCheck} note={`(${fpaRange === 'MTD' ? 'month' : 'year to date'})`} bodyClass="p-0"
      info={range === 'QTD' ? 'Budgets are compared month to date or year to date; quarter to date shows year to date.' : 'Actuals against the approved budget for the months both cover.'}
      actions={href && <Link href={href} className="text-[12px] font-medium text-accent hover:underline">FP&A</Link>}>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <Skeleton rows={4} /> : !q.data.budget || !rows.length || !(q.data.compared_months ?? []).length ? (
        <EmptyState title={q.data.budget ? `${q.data.budget.name ?? 'The budget'} has no figures for this period` : 'No approved budget for this period'}>{href ? <Link href={href} className="text-accent hover:underline">Set up a budget</Link> : null}</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <p className="px-4 pt-2 text-[11px] text-ink-2">Against {q.data.budget.name ?? 'the approved budget'}</p>
          <table className="fin-table">
            <thead><tr><th>Measure</th><th className="num">Actual</th><th className="num">Budget</th><th className="num">Variance</th><th className="num">%</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const tone = r.favourable === true ? 'text-positive' : r.favourable === false ? 'text-negative' : '';
                return (
                  <tr key={r.measure}>
                    <td className="font-medium">{r.label}</td>
                    <td className="num">{money.full(r.actual)}</td>
                    <td className="num text-ink-2">{money.full(r.plan)}</td>
                    <td className={`num font-semibold ${tone}`}>{money.full(r.variance)}</td>
                    <td className={`num font-semibold ${tone}`}>{r.variance_percent === null ? '—' : `${Number(r.variance_percent) > 0 ? '+' : ''}${r.variance_percent}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Tile>
  );
}

const RATIO_PICK = ['current_ratio', 'quick_ratio', 'debt_to_equity', 'return_on_equity', 'return_on_assets', 'interest_cover'];

function RatiosTile({ ratios, href }: { ratios: any[]; href?: string }) {
  const picked = RATIO_PICK.map((k) => ratios.find((r) => r.key === k)).filter(Boolean);
  return (
    <Tile title="Key Financial Ratios" icon={Gauge} info="Definitions, units and direction come from Formula Management. Change is against the comparison period."
      actions={href && <Link href={href} className="text-[12px] font-medium text-accent hover:underline">All ratios</Link>}>
      {!picked.length ? <EmptyState title="No ratios for this range" /> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {picked.map((r: any) => (
            <div key={r.key} className="min-w-0 rounded-[10px] border border-line p-2.5" title={r.label}>
              <p className="text-[11.5px] leading-tight text-ink-2">{r.label}</p>
              <p className="text-[18px] font-bold tabular text-ink">{r.value === null ? 'n/a' : `${Number(r.value).toFixed(2)}${r.suffix ?? ''}`}</p>
              <Delta pct={r.change === null || r.change === undefined ? null : Number(r.change).toFixed(2)} suffix={r.suffix ?? ''} goodWhenUp={!r.lower_is_better} />
            </div>
          ))}
        </div>
      )}
    </Tile>
  );
}

function ComplianceTile({ deadlines, href }: { deadlines: any[]; href?: string }) {
  const { user } = useWorkspace();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Tile title="Statutory & Compliance" icon={FileText} info="Obligations due in the next 45 days, from the compliance calendar."
      actions={href && <Link href={href} className="text-[12px] font-medium text-accent hover:underline">Calendar</Link>}>
      {!deadlines.length ? <EmptyState title="Nothing due in the next 45 days" /> : (
        <ul className="divide-y divide-[#EEF2F7]">
          {deadlines.slice(0, 5).map((d) => {
            const overdue = String(d.next_due_on).slice(0, 10) < today;
            return (
              <li key={d.id}>
                <Link href={href ?? '#'} className="flex items-center gap-3 py-2 text-[13px] hover:text-accent">
                  <span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${overdue ? 'bg-negative-soft text-negative' : 'bg-warning-soft text-warning'}`}><CalendarClock size={13} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{d.title}</span>
                    <span className="block text-[11.5px] text-ink-2">{d.authority ? `${d.authority} · ` : ''}{overdue ? 'Overdue since' : 'Due'} {formatDate(String(d.next_due_on).slice(0, 10), user.locale)}</span>
                  </span>
                  <ArrowRight size={13} className="text-ink-3" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}

function CloseTile({ href }: { href?: string }) {
  const { entity, period, can } = useWorkspace();
  const scope = period ? `entityId=${entity.id}&periodId=${period.id}` : '';
  const allowed = can('assurance.read');
  // Same key as the close checklist page, so both read one cached answer.
  const q = useQuery<any>({ queryKey: ['close', scope], enabled: Boolean(period) && allowed, retry: false, queryFn: () => api(`/assurance/close?${scope}`) });
  const tasks: any[] = q.data?.tasks ?? [];
  const done = tasks.filter((t) => t.reviewed_by).length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : null;
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <Tile title="Period Close & Controls" icon={CheckCircle2} note={period ? `(${period.name})` : undefined} info="A task counts as done when it is prepared with evidence and signed off by a second person."
      actions={href && <Link href={href} className="text-[12px] font-medium text-accent hover:underline">Checklist</Link>}>
      {!allowed ? <EmptyState title="You do not have access to the close checklist" /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <Skeleton rows={4} /> : !tasks.length ? <EmptyState title="No close tasks set up" /> : (
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative mx-auto size-[120px] shrink-0">
            <svg viewBox="0 0 110 110" className="size-full -rotate-90" aria-hidden>
              <circle cx="55" cy="55" r={r} fill="none" stroke="#EEF2F7" strokeWidth="10" />
              {pct ? <circle cx="55" cy="55" r={r} fill="none" stroke="var(--color-positive)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} /> : null}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[22px] font-bold tabular">{pct}%</span>
              <span className="text-[10.5px] text-ink-2">{done} of {tasks.length} signed off</span>
            </div>
          </div>
          <ul className="min-w-44 flex-1 space-y-1.5 text-[12.5px]">
            {tasks.slice(0, 6).map((t) => (
              <li key={t.code} className="flex items-center gap-2">
                {t.reviewed_by ? <CheckCircle2 size={15} className="shrink-0 text-positive" aria-label="Signed off" />
                  : t.prepared_by ? <Circle size={15} className="shrink-0 text-warning" aria-label="Prepared, awaiting sign-off" />
                    : <Circle size={15} className="shrink-0 text-ink-3" aria-label="Not started" />}
                <span className="truncate">{t.title}</span>
              </li>
            ))}
            {tasks.length > 6 && <li className="text-ink-2">and {tasks.length - 6} more</li>}
          </ul>
        </div>
      )}
    </Tile>
  );
}

function ActivityTile({ journals, href }: { journals: any[]; href?: string }) {
  const { user } = useWorkspace();
  const money = useMoney();
  return (
    <Tile title="Recent Accounting Activities" icon={FileText} bodyClass="p-0" actions={href && <Link href={href} className="text-[12px] font-medium text-accent hover:underline">View all</Link>}>
      {!journals.length ? <EmptyState title="No posted journals yet" /> : (
        <div className="overflow-x-auto">
          <table className="fin-table">
            <thead><tr><th>Journal</th><th>Narration</th><th className="num">Amount</th><th className="num">Posted</th></tr></thead>
            <tbody>
              {journals.slice(0, 6).map((j) => (
                <tr key={j.id}>
                  <td className="whitespace-nowrap"><Link href={`/accounts/journals/${j.id}`} className="font-medium text-accent hover:underline">{j.number ?? 'Unnumbered'}</Link><span className="block text-[11px] text-ink-2">{j.source}</span></td>
                  <td className="max-w-[180px] truncate" title={j.narration}>{j.narration || '—'}</td>
                  <td className="num font-semibold">{money.full(j.amount === null || j.amount === undefined ? null : String(j.amount))}</td>
                  <td className="num whitespace-nowrap text-ink-2">{formatDate(String(j.journal_date).slice(0, 10), user.locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tile>
  );
}

function InsightsTile({ observations, previousLabel }: { observations: any[]; previousLabel: string }) {
  const { can, entity } = useWorkspace();
  const money = useMoney();
  const ask = useMenuItems(['ai-cfo'])[0];
  return (
    <Tile title="Finance & Accounts Insights" icon={Sparkles}
      info={`Calculated from posted journals with the observation rules: movements past each rule's threshold against ${previousLabel}, the same comparison as the figures above. No AI is involved.`}
      actions={can('copilot.use') && ask?.route ? <Link href={ask.route} className="btn btn-primary h-8 text-[12px]">Ask a finance question <ArrowRight size={13} aria-hidden /></Link> : null}>
      {!observations.length ? <p className="text-[13px] text-ink-2">No figure moved past its rule's threshold against {previousLabel}.</p> : (
        <ul className="space-y-2.5">
          {observations.slice(0, 5).map((o) => (
            <li key={o.title} className="flex gap-2.5 text-[13px]">
              <CheckCircle2 size={16} className={`mt-0.5 shrink-0 ${o.severity === 'warning' ? 'text-warning' : 'text-positive'}`} aria-hidden />
              <span>{o.title}<span className="block text-[12px] text-ink-2 tabular">{money.full(o.current ?? null)} against {money.full(o.previous ?? null)} {entity.functional_currency}</span></span>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

/**
 * Layer 1 of the executive dashboard: the one scorecard, at most eight figures, each from the overview engine (kpis) for
 * the range the dashboard filter chooses (MTD, QTD, YTD). Ratios and margins are not repeated here; they have their own
 * tiles and the Ratios page. Nothing else on the dashboard shows these figures as cards again.
 */
export function ExecutiveScorecard({ o }: { o: any }) {
  const route = useRoute();
  const months: any[] = o.trend?.monthly ?? [];
  // Figures from annual statements sit in one month a year; the sparklines then show financial years, not empty months.
  const annual = months.some((m) => m.data_basis === 'ANNUAL_LUMP_SUM');
  const points: any[] = annual && (o.trend?.yearly?.length ?? 0) > 1 ? o.trend.yearly : months;
  const series = (key: string) => points.map((m) => n(m[key]));
  const prev = o.previous?.label ?? 'previous period';
  const k = o.kpis ?? {};
  const statements = route('statements');
  const kpis: Parameters<typeof Kpi>[0][] = [
    { label: 'Revenue', icon: Landmark, tint: 'bg-accent-soft text-accent', value: k.net_revenue?.value, pct: k.net_revenue?.change_pct ?? null, goodWhenUp: true, trend: series('revenue'), trendColor: CHART_TOKENS.accent, href: statements, previousLabel: prev },
    { label: 'Gross Profit', icon: BarChart3, tint: 'bg-accent-soft text-accent', value: k.gross_profit?.value, pct: k.gross_profit?.change_pct ?? null, goodWhenUp: true, trend: series('gross_profit'), trendColor: CHART_TOKENS.accent, href: statements, previousLabel: prev },
    { label: 'EBITDA', icon: TrendingUp, tint: 'bg-accent-soft text-accent', value: k.ebitda?.value, pct: k.ebitda?.change_pct ?? null, goodWhenUp: true, trend: series('ebitda'), trendColor: CHART_TOKENS.accent, href: statements, previousLabel: prev },
    { label: 'Net Profit (PAT)', icon: Wallet, tint: 'bg-positive-soft text-positive', value: k.net_income?.value, pct: k.net_income?.change_pct ?? null, goodWhenUp: true, trend: series('net_income'), trendColor: CHART_TOKENS.positiveFill, href: statements, previousLabel: prev },
    { label: 'Total Assets', icon: Building2, tint: 'bg-accent-soft text-accent', value: k.total_assets?.value, pct: k.total_assets?.change_pct ?? null, goodWhenUp: true, trend: series('total_assets'), trendColor: CHART_TOKENS.accent, href: statements, previousLabel: prev },
    // Neither direction of total liabilities is good or bad in itself, so its change is shown without a verdict.
    { label: 'Total Liabilities', icon: Scale, tint: 'bg-subtle text-ink-2', value: k.total_liabilities?.value, pct: k.total_liabilities?.change_pct ?? null, goodWhenUp: null, trend: series('total_liabilities'), trendColor: CHART_TOKENS.inkMuted, href: statements, previousLabel: prev },
    { label: 'Cash & Bank Balance', icon: Coins, tint: 'bg-positive-soft text-positive', value: k.cash?.value, pct: k.cash?.change_pct ?? null, goodWhenUp: true, trend: series('cash'), trendColor: CHART_TOKENS.teal, href: route('bank-rec'), previousLabel: prev },
    { label: 'Working Capital', icon: Waves, tint: 'bg-accent-soft text-accent', value: k.working_capital?.value, pct: k.working_capital?.change_pct ?? null, goodWhenUp: true, trend: series('working_capital'), trendColor: CHART_TOKENS.accent, href: route('working-capital'), previousLabel: prev },
  ];
  return (
    <section aria-label="Executive scorecard" className="kpi-grid">
      {kpis.map((kp) => <Kpi key={kp.label} {...kp} />)}
    </section>
  );
}

export function CommandCentre({ o, ops, observations, range }: { o: any; ops: any; observations: any[]; range: string }) {
  const { period } = useWorkspace();
  const route = useRoute();
  const prev = o.previous?.label ?? 'previous period';
  const statements = route('statements');

  return (
    <div className="space-y-4">

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7"><TrendTile trend={o.trend} /></div>
        <div className="xl:col-span-5"><MarginTile margins={o.margins} previousLabel={prev} /></div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <PositionTile bs={o.balance_sheet_classifications} asOf={o.current?.end ?? period?.end_date} href={statements} />
        <CashTile bridge={o.cash_bridge} label={o.current?.label ?? ''} href={statements} />
        <WorkingCapitalTile wc={o.working_capital_details} cur={o.current} href={route('working-capital')} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-12">
        <div className="xl:col-span-3"><AgeingTile kind="AR" title="AR Ageing" href={route('receivable')} balance={o.current?.receivables} /></div>
        <div className="xl:col-span-3"><AgeingTile kind="AP" title="AP Ageing" href={route('payable')} balance={o.current?.payables} /></div>
        <div className="lg:col-span-2 xl:col-span-6"><BudgetTile range={range} href={route('fpa')} /></div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <RatiosTile ratios={Array.isArray(o.ratios) ? o.ratios : []} href={route('ratios')} />
        <ComplianceTile deadlines={ops?.deadlines ?? []} href={route('compliance')} />
        <CloseTile href={route('close-checklist')} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ActivityTile journals={ops?.recent_journals ?? []} href={route('journals')} />
        <InsightsTile observations={observations} previousLabel={prev} />
      </div>
    </div>
  );
}
