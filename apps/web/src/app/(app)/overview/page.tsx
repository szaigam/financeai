'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarCheck,
  CheckCircle2,
  Download,
  FileBarChart,
  Grid3X3,
  Layers,
  LayoutDashboard,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, Suspense, useEffect, useMemo, useState } from 'react';
import { Chart, type ChartSeries, SERIES_COLORS } from '@/components/chart';
import { DashboardFilters, type DashboardFilterState } from '@/components/dashboard-filters';
import { DashboardActions, DashboardCustomiser, DashboardGrid, useDashboardLayout } from '@/components/dashboard-layout';
import { Change, Panel, Segmented, useMenuItems, useMoney } from '@/components/finance';
import { CommandCentre } from '@/components/overview/command-centre';
import { AiCopilotPanel } from '@/components/overview/ai-copilot-panel';
import { BalanceSheetAndCashFlow } from '@/components/overview/balance-sheet-cash-flow';
import { BudgetForecastVariance } from '@/components/overview/budget-forecast-variance';
import { ExportModal } from '@/components/overview/export-modal';
import { PerformanceAnalytics } from '@/components/overview/performance-analytics';
import { RiskAndDataQuality } from '@/components/overview/risk-data-quality';
import { WorkingCapitalAndRatios } from '@/components/overview/working-capital-ratios';
import { Card, EmptyState, ErrorState, Money, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Series = ChartSeries & { raw: (string | null)[] };

// Legacy Grid Panels for custom widget arrangement compatibility
function TrendPanel({ trend }: { trend: any }) {
  const { entity } = useWorkspace();
  const [grain, setGrain] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [asTable, setAsTable] = useState(false);
  const money = useMoney();
  const rows: any[] = trend[grain]?.length ? trend[grain] : trend.monthly;
  const series: Series[] = useMemo(() => ([
    { name: 'Revenue', key: 'revenue', type: 'bar' as const },
    { name: 'Expenses', key: 'expenses', type: 'bar' as const },
    { name: 'Gross profit', key: 'gross_profit', type: 'line' as const },
  ]).map((s, i) => ({
    name: s.name,
    type: s.type,
    raw: rows.map((r) => r[s.key] as string | null),
    values: rows.map((r) => (r[s.key] === null ? null : Number(r[s.key]))),
    color: SERIES_COLORS[i],
  })), [rows]);

  return (
    <Panel
      title="Revenue & Expenses Trend"
      info="Actual figures from posted journals. Quarters and years follow the company's financial year."
      actions={
        <span className="flex items-center gap-2">
          <Segmented
            label="Grouping"
            value={grain}
            onChange={setGrain}
            options={[{ id: 'monthly', label: 'Monthly' }, { id: 'quarterly', label: 'Quarterly' }, { id: 'yearly', label: 'Yearly' }]}
          />
          <button className="text-[12px] text-accent hover:underline" onClick={() => setAsTable((v) => !v)}>
            {asTable ? 'Chart' : 'Table'}
          </button>
        </span>
      }
    >
      {asTable ? (
        <div className="max-h-[260px] overflow-auto">
          <table className="fin-table">
            <thead>
              <tr>
                <th>{entity.functional_currency}</th>
                {series.map((s) => <th key={s.name} className="num">{s.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.start}>
                  <td>{r.label}</td>
                  {series.map((s) => <td key={s.name} className="num"><Money value={s.raw[i]} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Chart
          labels={rows.map((r) => r.label)}
          series={series}
          height={250}
          summary={`Revenue, expenses and gross profit, ${grain}.`}
          format={money.compact}
          tooltipValue={(s, i) => `${money.full(series[s].raw[i])} ${entity.functional_currency}`}
        />
      )}
    </Panel>
  );
}

function MarginDonut({ margins, previousLabel }: { margins: any; previousLabel: string }) {
  const gross = margins?.gross_margin?.value === null || margins?.gross_margin?.value === undefined ? null : Number(margins.gross_margin.value);
  const r = 46;
  const circumference = 2 * Math.PI * r;
  const share = gross === null ? 0 : Math.max(0, Math.min(100, gross)) / 100;
  const rows: [string, string, string][] = [
    ['gross_margin', 'Gross margin', SERIES_COLORS[0]],
    ['ebitda_margin', 'EBITDA margin', SERIES_COLORS[1]],
    ['net_margin', 'Net margin', SERIES_COLORS[2]],
  ];
  return (
    <Panel title="Profitability Analysis" info="Each margin is the measure divided by revenue for the range.">
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative size-[132px] shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
            <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-subtle)" strokeWidth="12" />
            <circle
              cx="60"
              cy="60"
              r={r}
              fill="none"
              stroke={SERIES_COLORS[0]}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={`${circumference * share} ${circumference}`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[18px] font-semibold tabular">{gross === null ? 'n/a' : `${gross.toFixed(1)}%`}</span>
            <span className="text-[11px] text-ink-2">Gross margin</span>
          </div>
        </div>
        <ul className="min-w-44 flex-1 space-y-2">
          {rows.map(([key, label, color]) => {
            const m = margins?.[key];
            if (!m) return null;
            return (
              <li key={key} className="flex items-center justify-between gap-3 rounded-[10px] bg-subtle px-3 py-2 text-[13px]">
                <span className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: color }} aria-hidden />
                  {label}
                </span>
                <span className="text-end">
                  <span className="font-semibold tabular">{m.value === null ? 'n/a' : `${m.value}%`}</span>
                  {m.change_pp !== null && (
                    <span className={`block text-[11px] ${m.change_pp.startsWith('-') ? 'text-negative' : 'text-positive'}`}>
                      {m.change_pp.startsWith('-') ? '' : '+'}{m.change_pp} pp vs {previousLabel}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </Panel>
  );
}

function Insights({ observations, ops }: { observations: any[]; ops: any }) {
  const { can, entity } = useWorkspace();
  const actions: { text: string; href: string }[] = [];
  if (ops) {
    const approvals = (Object.values(ops.approvals || {}) as number[]).reduce((n, v) => n + v, 0);
    if (approvals) actions.push({ text: `Approve ${approvals} item${approvals === 1 ? '' : 's'} waiting on you`, href: '/tasks' });
    for (const b of (ops.banks || []).filter((x: any) => x.unmatched)) actions.push({ text: `Match ${b.unmatched} bank line${b.unmatched === 1 ? '' : 's'} in ${b.name}`, href: '/banking' });
    for (const c of (ops.connections || []).filter((x: any) => x.last_error)) actions.push({ text: `Fix the ${c.name} sync`, href: `/integrations/${c.slug}?connection=${c.id}` });
    if (ops.tasks?.overdue) actions.push({ text: `${ops.tasks.overdue} overdue task${ops.tasks.overdue === 1 ? '' : 's'}`, href: '/tasks' });
  }
  for (const o of (observations || []).filter((x) => x.severity === 'warning').slice(0, 2)) actions.push({ text: `Review: ${o.title}`, href: '/accounts/statements' });

  return (
    <Panel
      title="Financial Insights"
      info="Rule-based, calculated from the ledger by observation rules. No AI is involved."
      actions={<span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">From the ledger</span>}
    >
      {observations?.length ? (
        <ul className="space-y-2.5">
          {observations.slice(0, 3).map((o) => {
            const warn = o.severity === 'warning';
            return (
              <li key={o.title} className="flex gap-2.5 text-[13px]">
                <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${warn ? 'bg-negative-soft text-negative' : 'bg-positive-soft text-positive'}`}>
                  {warn ? <AlertTriangle size={13} aria-hidden /> : <CheckCircle2 size={13} aria-hidden />}
                </span>
                <span>
                  <span className="font-medium">{o.title}</span>
                  <span className="block text-[12px] text-ink-2 tabular"><Money value={o.current} /> against <Money value={o.previous} /> {entity.functional_currency}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-[13px] text-ink-2">No movement of 5% or more against the month before.</p>}
      <div className="mt-3 rounded-[10px] border border-line p-3">
        <p className="mb-1.5 text-[13px] font-semibold">Recommended actions</p>
        {actions.length ? (
          <ul className="space-y-1 text-[13px]">
            {actions.slice(0, 5).map((a) => (
              <li key={a.text}>
                <Link href={a.href} className="flex items-center gap-2 hover:text-accent">
                  <ArrowRight size={13} className="text-ink-3" aria-hidden />{a.text}
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-ink-2">Nothing needs action.</p>}
      </div>
      {can('copilot.use') && (
        <Link href="/copilot?persona=cfo" className="mt-3 flex w-full items-center justify-center gap-2 rounded-[10px] bg-[linear-gradient(90deg,#4c1d95,#6d28d9)] py-2 text-[13px] font-semibold text-white">
          Ask the AI CFO <Sparkles size={14} aria-hidden />
        </Link>
      )}
    </Panel>
  );
}

function CashBridgePanel({ bridge, label }: { bridge: any; label: string }) {
  const money = useMoney();
  if (!bridge) return null;
  const steps: [string, string][] = [['Operating', bridge.operating], ['Investing', bridge.investing], ['Financing', bridge.financing]];
  let running = 0;
  const bars = steps.map(([name, v]) => {
    const start = running;
    running += Number(v);
    return { name, value: v, from: Math.min(start, running), to: Math.max(start, running), up: Number(v) >= 0 };
  });
  bars.push({ name: 'Net change', value: bridge.net, from: Math.min(0, Number(bridge.net)), to: Math.max(0, Number(bridge.net)), up: Number(bridge.net) >= 0 });
  const lo = Math.min(0, ...bars.map((b) => b.from));
  const hi = Math.max(0, ...bars.map((b) => b.to));
  const span = hi - lo || 1;
  const y = (v: number) => 170 - ((v - lo) / span) * 145;

  return (
    <Panel title="Cash Flow Analysis" info={`Indirect method, ${label}. Operating, investing and financing flows build to net cash change.`}>
      <svg viewBox="0 0 400 200" className="h-[200px] w-full" role="img" aria-label={`Operating ${bridge.operating}, investing ${bridge.investing}, financing ${bridge.financing}, net change ${bridge.net}.`}>
        <line x1="0" x2="400" y1={y(0)} y2={y(0)} stroke="var(--color-line)" />
        {bars.map((b, i) => {
          const x = 20 + i * 95;
          const top = y(b.to);
          const height = Math.max(2, y(b.from) - y(b.to));
          const net = i === bars.length - 1;
          return (
            <g key={b.name}>
              <title>{`${b.name}: ${money.full(b.value)}`}</title>
              <rect x={x} y={top} width="70" height={height} rx="4" fill={net ? SERIES_COLORS[0] : b.up ? 'var(--color-positive-fill)' : 'var(--color-negative-fill)'} />
              <text x={x + 35} y={Math.max(12, top - 6)} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--color-ink)">
                {Number(b.value) < 0 ? `(${money.compact(-Number(b.value))})` : money.compact(Number(b.value))}
              </text>
              <text x={x + 35} y="196" textAnchor="middle" fontSize="11" fill="var(--color-ink-2)">{b.name}</text>
            </g>
          );
        })}
      </svg>
    </Panel>
  );
}

function CashRunwayPanel({ trend, runway }: { trend: any; runway: any }) {
  const { entity } = useWorkspace();
  const money = useMoney();
  const rows: any[] = trend.monthly || [];
  const series: Series[] = [{ name: 'Cash balance', raw: rows.map((r) => r.cash as string | null), values: rows.map((r) => (r.cash === null ? null : Number(r.cash))), type: 'line', area: true, color: SERIES_COLORS[0] }];

  return (
    <Panel title="Cash & Liquidity" info={`${runway?.basis || ''}. Runway is cash divided by monthly fall.`}>
      <div className="flex gap-3 max-sm:flex-col">
        <div className="min-w-0 flex-1">
          <Chart
            labels={rows.map((r) => r.label)}
            series={series}
            height={190}
            summary="Closing cash by month."
            format={money.compact}
            tooltipValue={(_, i) => `${money.full(series[0].raw[i])} ${entity.functional_currency}`}
          />
        </div>
        <div className="w-36 shrink-0 rounded-[12px] bg-subtle p-3 text-center max-sm:w-full">
          <p className="text-[12px] text-ink-2">Cash runway</p>
          {runway?.status === 'BURNING' ? (
            <>
              <p className="mt-1 text-[26px] font-semibold tabular">{runway.months}</p>
              <p className="text-[12px] text-ink-2">months</p>
            </>
          ) : runway?.status === 'GENERATING' ? (
            <p className="mt-2 text-[13px] font-medium text-positive">Cash is not falling</p>
          ) : (
            <p className="mt-2 text-[13px] text-ink-2">Not enough months yet</p>
          )}
          {runway?.average_monthly_change !== null && runway?.average_monthly_change !== undefined && (
            <p className="mt-2 text-[11px] text-ink-2">Average monthly change <Money value={runway.average_monthly_change} signed /></p>
          )}
        </div>
      </div>
    </Panel>
  );
}

function HealthPanel({ health }: { health: any }) {
  if (!health) return null;
  const score = health.score === null ? null : Number(health.score);
  const r = 46;
  const c = 2 * Math.PI * r;
  const color = health.tone === 'positive' ? 'var(--color-positive-fill)' : health.tone === 'warning' ? 'var(--color-warning-fill)' : 'var(--color-negative-fill)';
  const pill = health.tone === 'positive' ? 'bg-positive-soft text-positive' : health.tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-negative-soft text-negative';

  return (
    <Panel title="Financial Health Score" info="Weighted from the components listed, each scored between weak and good thresholds.">
      <div className="flex items-center gap-4">
        <div className="relative size-[112px] shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
            <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-subtle)" strokeWidth="11" />
            {score !== null && <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${(c * score) / 100} ${c}`} />}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[26px] font-semibold tabular">{score ?? 'n/a'}</span>
            <span className="text-[11px] text-ink-2">/100</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 text-[13px]">
          {health.band ? (
            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${pill}`}>{health.band}</span>
          ) : (
            <span className="text-ink-2">{health.reason ?? 'Not scored'}</span>
          )}
          {health.score !== null && <p className="mt-1 text-[12px] text-ink-2">Measured on {health.measured_weight} of {health.total_weight} points.</p>}
        </div>
      </div>
      <table className="mt-3 w-full text-[12px]">
        <thead>
          <tr className="text-ink-2">
            <th className="py-1 text-start font-medium">Component</th>
            <th className="py-1 text-end font-medium">Value</th>
            <th className="py-1 text-end font-medium">Points</th>
          </tr>
        </thead>
        <tbody>
          {(health.components || []).map((p: any) => (
            <tr key={p.key} className="border-t border-line">
              <td className="py-1">{p.label}</td>
              <td className="py-1 text-end tabular">{p.value ?? 'n/a'}</td>
              <td className="py-1 text-end tabular">{p.score !== null ? `${p.score} / ${p.weight}` : `– / ${p.weight}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function AssetsLiabilitiesPanel({ trend }: { trend: any }) {
  const { entity } = useWorkspace();
  const money = useMoney();
  const rows: any[] = trend.monthly || [];
  const series: Series[] = ([['Total assets', 'total_assets'], ['Total liabilities', 'total_liabilities']] as const).map(([name, key], i) => ({
    name,
    raw: rows.map((r) => r[key] as string | null),
    values: rows.map((r) => (r[key] === null ? null : Number(r[key]))),
    type: 'bar' as const,
    color: SERIES_COLORS[i],
  }));

  return (
    <Panel title="Assets vs. Liabilities" info="Month-end balances from posted journals." actions={<Link className="text-[12px] text-accent hover:underline" href="/accounts/statements">Balance sheet</Link>}>
      <Chart
        labels={rows.map((r) => r.label)}
        series={series}
        height={200}
        summary="Total assets and total liabilities by month."
        format={money.compact}
        tooltipValue={(s, i) => `${money.full(series[s].raw[i])} ${entity.functional_currency}`}
      />
    </Panel>
  );
}

function WorkingCapitalPanel({ cur, change }: { cur: any; change: string | null }) {
  const ratioText = (v: string | null) => (v === null ? 'n/a' : `${Number(v).toFixed(2)}x`);
  const rows: [string, ReactNode][] = [
    ['Current assets', <Money key="a" value={cur?.current_assets} />],
    ['Current liabilities', <Money key="l" value={cur?.current_liabilities} />],
    ['Current ratio', ratioText(cur?.current_ratio)],
    ['Quick ratio', ratioText(cur?.quick_ratio)],
  ];

  return (
    <Panel title="Working Capital" info="Current assets less current liabilities at end of range.">
      <p className="text-[26px] font-semibold tabular"><Money value={cur?.working_capital} signed /></p>
      <Change pct={change} label="last month" />
      <dl className="mt-3 divide-y divide-line text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between py-1.5">
            <dt className="text-ink-2">{k}</dt>
            <dd className="font-medium tabular">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function AgingPanel({ cur }: { cur: any }) {
  const { entity, period } = useWorkspace();
  const money = useMoney();
  const asOf = period!.end_date;
  const ar = useQuery<any>({ queryKey: ['aging', 'AR', entity.id, asOf], queryFn: () => api(`/subledger/AR/aging?entityId=${entity.id}&asOf=${asOf}`) });
  const ap = useQuery<any>({ queryKey: ['aging', 'AP', entity.id, asOf], queryFn: () => api(`/subledger/AP/aging?entityId=${entity.id}&asOf=${asOf}`) });
  const buckets: string[] = ar.data?.buckets ?? ap.data?.buckets ?? [];
  const hasItems = Number(ar.data?.total ?? 0) !== 0 || Number(ap.data?.total ?? 0) !== 0;
  const series: Series[] = [
    { name: 'Receivable', raw: buckets.map((b) => ar.data?.totals?.[b] ?? null), type: 'bar' as const, color: SERIES_COLORS[0], values: [] },
    { name: 'Payable', raw: buckets.map((b) => ap.data?.totals?.[b] ?? null), type: 'bar' as const, color: SERIES_COLORS[1], values: [] },
  ].map((s) => ({ ...s, values: s.raw.map((v) => (v === null ? null : Number(v))) }));

  return (
    <Panel title="A/R & A/P Aging" info={`Open invoices and bills by days overdue at ${asOf}.`}>
      {ar.error || ap.error ? <ErrorState error={ar.error ?? ap.error} /> : !ar.data || !ap.data ? <Skeleton rows={4} /> : hasItems ? (
        <Chart labels={buckets} series={series} height={190} summary="Receivables and payables by age." format={money.compact} tooltipValue={(s, i) => `${money.full(series[s].raw[i])} ${entity.functional_currency}`} />
      ) : (
        <div className="space-y-2 text-[13px]">
          <p className="text-ink-2">No open invoices or bills to age. Balances from the ledger:</p>
          <p className="flex justify-between"><span>Receivables</span><Money value={cur?.receivables} /></p>
          <p className="flex justify-between"><span>Payables</span><Money value={cur?.payables} /></p>
        </div>
      )}
    </Panel>
  );
}

function DataQualityPanel({ ops, months }: { ops: any; months: any[] }) {
  const { user } = useWorkspace();
  if (!ops) return <Panel title="Data Quality & Reconciliation"><Skeleton rows={4} /></Panel>;
  const pending = (Object.values(ops.approvals || {}) as number[]).reduce((n, v) => n + v, 0);
  const unmatched = (ops.banks || []).reduce((n: number, b: any) => n + b.unmatched, 0);
  const withFigures = (months || []).filter((m) => [m.revenue, m.expenses, m.total_assets].some((v) => v !== null && Number(v) !== 0)).length;
  const failing = (ops.connections || []).filter((c: any) => c.last_error).length;
  const rows: [string, string, boolean][] = [
    ['Journal entries', pending ? `${pending} awaiting approval` : 'Up to date', !pending],
    ['Bank reconciliations', (ops.banks || []).length ? (unmatched ? `${unmatched} unmatched lines` : 'All matched') : 'No bank accounts', !unmatched],
    ['Months with figures', `${withFigures} of ${months?.length || 0}`, withFigures === months?.length],
    ['Integrations', (ops.connections || []).length ? (failing ? `${failing} failing` : 'All healthy') : 'None connected', !failing],
    ['Last posting', ops.last_posted_at ? formatDate(ops.last_posted_at, user.locale, user.timeZone) : 'Nothing posted', Boolean(ops.last_posted_at)],
  ];

  return (
    <Panel title="Data Quality & Reconciliation" info="Counted from the ledger, bank lines and connections.">
      <ul className="divide-y divide-line text-[13px]">
        {rows.map(([k, v, good]) => (
          <li key={k} className="flex items-center justify-between gap-2 py-2">
            <span className="flex items-center gap-2">
              {good ? <CheckCircle2 size={15} className="text-positive" aria-label="In order" /> : <AlertTriangle size={15} className="text-warning" aria-label="Needs attention" />}
              {k}
            </span>
            <span className={good ? 'text-ink-2' : 'font-medium'}>{v}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/**
 * The executive dashboards are focused views of one page: each shows the sections that answer its question, and the
 * engine's KPI cards for its menu entry sit under the header. Without a focus the whole dashboard is shown, in the
 * person's chosen layout. Every section reads the same engine-calculated overview, so the views always agree.
 */
type Section = 'performance' | 'balance' | 'working' | 'budget' | 'risk' | 'insights';
const FOCUS: Record<string, { title: string; description: string; sections: Section[] }> = {
  executive: { title: 'Executive Overview', description: 'Performance, position, cash, working capital, plan and risk in one place.', sections: ['performance', 'balance', 'working', 'budget', 'risk', 'insights'] },
  finance: { title: 'Finance Dashboard', description: 'Revenue, margins, expenses and results against budget and forecast.', sections: ['performance', 'budget'] },
  accounting: { title: 'Accounting Dashboard', description: 'Financial position, balance checks, close and data quality.', sections: ['balance', 'risk'] },
  cash: { title: 'Cash Position', description: 'Cash balance, the cash bridge, runway and working capital.', sections: ['balance', 'working'] },
  performance: { title: 'Financial Performance', description: 'Margins, returns and the working capital cycle over time.', sections: ['performance', 'working'] },
  insights: { title: 'Business Insights', description: 'Findings from the observation rules, what needs attention, and questions for the AI Finance Assistant.', sections: ['insights', 'risk'] },
};

export default function OverviewPage() {
  return <Suspense><Overview /></Suspense>;
}

function Overview() {
  const { entity, period, periods, setPeriodId, can, modules, user } = useWorkspace();
  const focusKey = useSearchParams().get('focus');
  const focus = focusKey && FOCUS[focusKey] ? FOCUS[focusKey] : null;
  const shown = new Set<Section>((focus ?? FOCUS.executive).sections);
  const router = useRouter();
  const allowed = can('reports.read');
  const home = modules.find((m) => m.route)?.route;

  useEffect(() => {
    if (!allowed && home) router.replace(home);
  }, [allowed, home, router]);

  // Master Global Filter State
  const [filters, setFilters] = useState<DashboardFilterState>({
    range: 'YTD',
    basis: 'actual',
    comparison: 'year',
    dimensionId: null,
    targetCurrency: null,
    isConsolidated: false,
  });

  // UI View state: Full Enterprise Command Centre vs Custom Grid Layout
  const [chosenMode, setViewMode] = useState<'command' | 'detailed' | 'custom-grid'>('command');
  // A focused dashboard always shows its sections; the layout choice applies to the full dashboard.
  const viewMode = focus ? 'detailed' : chosenMode;
  const actions = useMenuItems(['statement-upload', 'close', 'custom-reports']);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  // TanStack Query for Overview Data
  const qBase = period ? `entityId=${entity.id}&periodId=${period.id}&range=${filters.range}` : '';
  const qWithFilters = useMemo(() => {
    let q = qBase;
    if (filters.dimensionId) q += `&dimensionId=${encodeURIComponent(filters.dimensionId)}`;
    if (filters.targetCurrency) q += `&targetCurrency=${encodeURIComponent(filters.targetCurrency)}`;
    return q;
  }, [qBase, filters.dimensionId, filters.targetCurrency]);

  const overview = useQuery<any>({
    queryKey: ['overview', entity.id, period?.id, filters.range, filters.dimensionId, filters.targetCurrency, filters.isConsolidated],
    queryFn: () => api(`/reports/overview?${qWithFilters}`),
    enabled: Boolean(period) && allowed,
  });

  const dashboard = useQuery<any>({
    queryKey: ['dashboard', entity.id, period?.id],
    queryFn: () => api(`/reports/dashboard?${qBase}`),
    enabled: Boolean(period) && allowed,
  });

  const ops = useQuery<any>({
    queryKey: ['workspace-overview', entity.id],
    queryFn: () => api(`/workspace/overview?entityId=${entity.id}`),
    enabled: allowed,
  });

  const layout = useDashboardLayout('WORKSPACE');
  const o = overview.data;
  const withFigures = periods.filter((p) => p.has_postings);

  // Header & Controls: title, context, the actions a finance team starts from, and the module tabs, all read from the menu.
  const views: { id: typeof viewMode; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'command', label: 'Command Centre', icon: LayoutDashboard },
    { id: 'detailed', label: 'Detailed Analytics', icon: Layers },
    { id: 'custom-grid', label: 'Custom Grid', icon: Grid3X3 },
  ];
  const header = (
    <div className="mb-5 space-y-4">
      <PageHeader
        title={focus?.title ?? 'Executive Overview'}
        description={<>
          {focus ? `${focus.description} ` : ''}{entity.name} · {period?.name ?? 'No period selected'} · {filters.targetCurrency || entity.functional_currency} · {entity.accounting_standard}
          {ops.data?.last_posted_at ? ` · Last journal posted ${formatDate(ops.data.last_posted_at, user.locale, user.timeZone)}` : ''}
        </>}
        icon={BarChart3}
        actions={(
          <>
            {can('journal.create') && <Link href="/accounts/journals/new" className="btn btn-primary"><Plus size={15} aria-hidden /> Journal Entry</Link>}
            {actions.map((a) => <Link key={a.code} href={a.route!} className="btn">{a.code === 'statement-upload' ? <Upload size={15} aria-hidden /> : a.code === 'close' ? <CalendarCheck size={15} aria-hidden /> : <FileBarChart size={15} aria-hidden />}{a.label}</Link>)}
            {o && <button onClick={() => setIsExportOpen(true)} className="btn"><Download size={15} aria-hidden /> Export</button>}
            {viewMode === 'custom-grid' && o && <DashboardActions editing={editing} onEdit={() => setEditing((v) => !v)} />}
          </>
        )}
      />
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        {!focus && <div role="tablist" aria-label="Layout" className="ms-auto inline-flex rounded-[10px] border border-line bg-surface p-1">
          {views.map((v) => (
            <button key={v.id} role="tab" aria-selected={viewMode === v.id} onClick={() => setViewMode(v.id)}
              className={`flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-[12px] font-medium transition ${viewMode === v.id ? 'bg-accent text-white' : 'text-ink-2 hover:text-ink'}`}>
              <v.icon size={13} aria-hidden />{v.label}
            </button>
          ))}
        </div>}
      </div>
    </div>
  );

  if (!period) {
    return (
      <>
        {header}
        <Card>
          <EmptyState title="No accounting periods yet">
            Generate a financial year under Financial Close, or upload statements, to start.
          </EmptyState>
        </Card>
      </>
    );
  }

  if (overview.error) {
    return (
      <>
        {header}
        <Card>
          <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
        </Card>
      </>
    );
  }

  if (!o) {
    return (
      <>
        {header}
        <div className="mb-4 h-12 animate-pulse rounded-[10px] bg-subtle" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-[120px] animate-pulse rounded-[12px] bg-subtle" />
          ))}
        </div>
        <Card className="mt-6"><Skeleton rows={10} /></Card>
      </>
    );
  }

  const hasFigures = o.trend?.monthly?.some((m: any) =>
    [m.revenue, m.expenses, m.cash, m.total_assets].some((v) => v !== null && Number(v) !== 0)
  );

  if (!hasFigures) {
    return (
      <>
        {header}
        <Card>
          <EmptyState title={`No figures up to ${period.name}`}>
            {withFigures.length ? (
              <span className="flex flex-col items-center gap-2">
                Figures are posted in other periods. Switch to:
                <span className="flex flex-wrap justify-center gap-2">
                  {withFigures.slice(0, 6).map((p) => (
                    <button key={p.id} className="btn" onClick={() => setPeriodId(p.id)}>
                      {p.name}
                    </button>
                  ))}
                </span>
              </span>
            ) : (
              <>
                Post journals or <Link className="text-accent hover:underline" href="/accounts/upload">upload financial statements</Link> to populate the Command Centre.
              </>
            )}
          </EmptyState>
        </Card>
      </>
    );
  }

  const prevLabel = o.previous?.label || 'previous period';
  const curLabel = o.current?.label || 'current period';

  return (
    <div className="space-y-6 pb-12">
      {header}

      {/* 1. Global Unified Dashboard Filters */}
      <DashboardFilters
        filters={filters}
        onChange={setFilters}
        conversionInfo={o.conversion}
      />

      {viewMode === 'command' ? (
        <CommandCentre o={o} ops={ops.data} observations={o.observations ?? []} range={filters.range} />
      ) : viewMode === 'detailed' ? (
        /* ================= MASTER COMMAND CENTRE SECTIONS ================= */
        <div className="space-y-6">
          {/* Section 2: Financial Performance Analytics (Revenue, Margins, Waterfall, Expenses) */}
          {shown.has('performance') && <section aria-label="Financial Performance Analytics">
            <PerformanceAnalytics
              trend={o.trend}
              margins={o.margins}
              waterfall={o.waterfall || []}
              expenseAnalytics={o.expense_analytics || { composition: {}, top_accounts: [] }}
              current={o.current}
              previousLabel={prevLabel}
            />
          </section>}

          {/* Section 3: Balance Sheet & Cash Flow Command (Classifications, Parity, Indirect Waterfall, Runway) */}
          {shown.has('balance') && <section aria-label="Balance Sheet and Cash Flow">
            <BalanceSheetAndCashFlow
              balanceSheetSummary={o.balance_sheet_classifications}
              cashBridge={o.cash_bridge}
              trend={o.trend}
              runway={o.runway}
              workingCapitalDetails={o.current}
              currentLabel={curLabel}
            />
          </section>}

          {/* Section 4: Liquidity, Working Capital & Ratio Registry (DSO/DPO/DIO, Aging, Altman Z, Piotroski, Beneish) */}
          {shown.has('working') && <section aria-label="Working Capital and Ratios">
            <WorkingCapitalAndRatios asOf={period.end_date} periodId={period.id} />
          </section>}

          {/* Section 5: FP&A Budget vs Actual vs Forecast Variance */}
          {shown.has('budget') && <section aria-label="Budget and Forecast Variance">
            <BudgetForecastVariance range={filters.range} />
          </section>}

          {/* Section 6: Risk, Governance & Accounting Data Quality */}
          {shown.has('risk') && <section aria-label="Risk and Data Quality">
            <RiskAndDataQuality
              ops={ops.data}
              months={o.trend?.monthly || []}
              asOf={period.end_date}
            />
          </section>}

          {/* Section 7: AI Financial Copilot Strategic Intelligence */}
          {shown.has('insights') && <section aria-label="Business Insights">
            <AiCopilotPanel observations={dashboard.data?.observations ?? []} opsData={ops.data} />
          </section>}
        </div>
      ) : (
        /* ================= MODULAR CUSTOMIZABLE GRID VIEW ================= */
        <div>
          {editing && layout.data && (
            <DashboardCustomiser dashboard="WORKSPACE" data={layout.data} onClose={() => setEditing(false)} />
          )}
          {layout.error ? (
            <ErrorState error={layout.error} onRetry={() => layout.refetch()} />
          ) : !layout.data ? (
            <Skeleton rows={8} />
          ) : (
            <DashboardGrid
              layout={layout.data.layout}
              panels={{
                trend: <TrendPanel trend={o.trend} />,
                margins: <MarginDonut margins={o.margins} previousLabel={prevLabel} />,
                insights: <Insights observations={dashboard.data?.observations ?? []} ops={ops.data} />,
                cash_bridge: <CashBridgePanel bridge={o.cash_bridge} label={o.current?.label || 'Current'} />,
                cash_runway: <CashRunwayPanel trend={o.trend} runway={o.runway} />,
                health: <HealthPanel health={o.health} />,
                assets_liabilities: <AssetsLiabilitiesPanel trend={o.trend} />,
                working_capital: <WorkingCapitalPanel cur={o.current} change={o.working_capital_change_pct} />,
                aging: <AgingPanel cur={o.current} />,
                data_quality: <DataQualityPanel ops={ops.data} months={o.trend?.monthly || []} />,
              }}
            />
          )}
        </div>
      )}

      {/* Export Modal */}
      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        overviewData={o}
        range={filters.range}
      />
    </div>
  );
}
