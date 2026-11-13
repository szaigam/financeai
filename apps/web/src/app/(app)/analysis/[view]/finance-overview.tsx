'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bot,
  Calculator,
  CalendarRange,
  CheckCircle2,
  Coins,
  Download,
  FileText,
  Grid3X3,
  Info,
  Layers,
  LayoutDashboard,
  LineChart as LineIcon,
  Printer,
  RefreshCw,
  Scale,
  Settings2,
  Sparkles,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Chart, type ChartSeries, SERIES_COLORS } from '@/components/chart';
import { DashboardFilters, type DashboardFilterState } from '@/components/dashboard-filters';
import { DashboardActions, DashboardCustomiser, DashboardGrid, useDashboardLayout } from '@/components/dashboard-layout';
import { Change, Panel, Segmented, useMoney } from '@/components/finance';
import { AiCopilotPanel } from '@/components/overview/ai-copilot-panel';
import { BalanceSheetAndCashFlow } from '@/components/overview/balance-sheet-cash-flow';
import { BudgetForecastVariance } from '@/components/overview/budget-forecast-variance';
import { ExportModal } from '@/components/overview/export-modal';
import { KpiCardGrid } from '@/components/overview/kpi-card-grid';
import { KpiScorecardPanel } from '@/components/overview/kpi-scorecard-panel';
import { PerformanceAnalytics } from '@/components/overview/performance-analytics';
import { RiskAndDataQuality } from '@/components/overview/risk-data-quality';
import { WorkingCapitalAndRatios } from '@/components/overview/working-capital-ratios';
import { Card, EmptyState, ErrorState, Money, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export type Range = 'MTD' | 'QTD' | 'YTD';
export const RANGES: { id: Range; label: string; hint: string }[] = [
  { id: 'MTD', label: 'Month', hint: 'This month against the month before' },
  { id: 'QTD', label: 'Quarter to date', hint: 'Fiscal quarter to date against the same months of the quarter before' },
  { id: 'YTD', label: 'Year to date', hint: 'Fiscal year to date against the same months a year earlier' },
];

export function useFinanceOverview(range: Range, targetCurrency?: string | null, dimensionId?: string | null) {
  const { entity, period } = useWorkspace();
  return useQuery<any>({
    queryKey: ['finance-overview', entity.id, period?.id, range, targetCurrency, dimensionId],
    enabled: Boolean(entity.id && period?.id),
    queryFn: ({ signal }) => {
      let url = `/reports/overview?entityId=${entity.id}&periodId=${period!.id}&range=${range}`;
      if (targetCurrency && targetCurrency !== entity.functional_currency) {
        url += `&targetCurrency=${encodeURIComponent(targetCurrency)}`;
      }
      if (dimensionId) {
        url += `&dimensionId=${encodeURIComponent(dimensionId)}`;
      }
      return api(url, { signal });
    },
  });
}

/** The statement summary as a CSV, exactly as calculated. */
export function summaryCsv(d: any): (string | null)[][] {
  return [
    ['Measure', d.current.label, d.previous.label, 'Variance', 'Change %'],
    ...d.summary.map((s: any) => [s.label, s.current, s.previous, s.change, s.change_pct]),
  ];
}

type Series = ChartSeries & { raw: (string | null)[] };

// ================= MODULAR GRID HELPER PANELS =================
function TrendPanel({ trend }: { trend: any }) {
  const { entity } = useWorkspace();
  const [grain, setGrain] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [asTable, setAsTable] = useState(false);
  const money = useMoney();
  const rows: any[] = trend[grain]?.length ? trend[grain] : trend.monthly;
  const series: Series[] = useMemo(
    () =>
      [
        { name: 'Revenue', key: 'revenue', type: 'bar' as const },
        { name: 'Expenses', key: 'expenses', type: 'bar' as const },
        { name: 'Gross profit', key: 'gross_profit', type: 'line' as const },
      ].map((s, i) => ({
        name: s.name,
        type: s.type,
        raw: rows.map((r) => r[s.key] as string | null),
        values: rows.map((r) => (r[s.key] === null ? null : Number(r[s.key]))),
        color: SERIES_COLORS[i],
      })),
    [rows],
  );

  return (
    <Panel
      title="Revenue & Expenses Trend"
      icon={LineIcon}
      info="Actual figures from posted journals. Quarters and years follow the company's financial year."
      actions={
        <span className="flex items-center gap-2">
          <Segmented
            label="Grouping"
            value={grain}
            onChange={setGrain}
            options={[
              { id: 'monthly', label: 'Monthly' },
              { id: 'quarterly', label: 'Quarterly' },
              { id: 'yearly', label: 'Yearly' },
            ]}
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
                {series.map((s) => (
                  <th key={s.name} className="num">{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.start}>
                  <td>{r.label}</td>
                  {series.map((s) => (
                    <td key={s.name} className="num"><Money value={s.raw[i]} /></td>
                  ))}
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
  const gross =
    margins?.gross_margin?.value === null || margins?.gross_margin?.value === undefined
      ? null
      : Number(margins.gross_margin.value);
  const r = 46;
  const circumference = 2 * Math.PI * r;
  const share = gross === null ? 0 : Math.max(0, Math.min(100, gross)) / 100;
  const rows: [string, string, string][] = [
    ['gross_margin', 'Gross margin', SERIES_COLORS[0]],
    ['ebitda_margin', 'EBITDA margin', SERIES_COLORS[1]],
    ['net_margin', 'Net margin', SERIES_COLORS[2]],
  ];
  return (
    <Panel title="Profitability Margins" icon={Coins} info="Each margin is the measure divided by revenue for the range.">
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

function CashBridgePanel({ bridge, label }: { bridge: any; label: string }) {
  const money = useMoney();
  if (!bridge) return null;
  const steps: [string, string][] = [
    ['Operating', bridge.operating],
    ['Investing', bridge.investing],
    ['Financing', bridge.financing],
  ];
  let running = 0;
  const bars = steps.map(([name, v]) => {
    const start = running;
    running += Number(v);
    return { name, value: v, from: Math.min(start, running), to: Math.max(start, running), up: Number(v) >= 0 };
  });
  bars.push({
    name: 'Net change',
    value: bridge.net,
    from: Math.min(0, Number(bridge.net)),
    to: Math.max(0, Number(bridge.net)),
    up: Number(bridge.net) >= 0,
  });
  const lo = Math.min(0, ...bars.map((b) => b.from));
  const hi = Math.max(0, ...bars.map((b) => b.to));
  const span = hi - lo || 1;
  const y = (v: number) => 170 - ((v - lo) / span) * 145;

  return (
    <Panel title="Cash Flow Analysis" icon={Wallet} info={`Indirect method, ${label}. Operating, investing and financing flows build to net cash change.`}>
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
  const series: Series[] = [
    {
      name: 'Cash balance',
      raw: rows.map((r) => r.cash as string | null),
      values: rows.map((r) => (r.cash === null ? null : Number(r.cash))),
      type: 'line',
      area: true,
      color: SERIES_COLORS[0],
    },
  ];

  return (
    <Panel title="Cash & Liquidity" icon={Wallet} info={`${runway?.basis || ''}. Runway is cash divided by monthly fall.`}>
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
            <p className="mt-2 text-[11px] text-ink-2">
              Average monthly change <Money value={runway.average_monthly_change} signed />
            </p>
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
  const color =
    health.tone === 'positive'
      ? 'var(--color-positive-fill)'
      : health.tone === 'warning'
        ? 'var(--color-warning-fill)'
        : 'var(--color-negative-fill)';
  const pill =
    health.tone === 'positive'
      ? 'bg-positive-soft text-positive'
      : health.tone === 'warning'
        ? 'bg-warning-soft text-warning'
        : 'bg-negative-soft text-negative';

  return (
    <Panel title="Financial Health Score" icon={Scale} info="Weighted from the components listed, each scored between weak and good thresholds.">
      <div className="flex items-center gap-4">
        <div className="relative size-[112px] shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
            <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-subtle)" strokeWidth="11" />
            {score !== null && (
              <circle
                cx="60"
                cy="60"
                r={r}
                fill="none"
                stroke={color}
                strokeWidth="11"
                strokeLinecap="round"
                strokeDasharray={`${(c * score) / 100} ${c}`}
              />
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[26px] font-semibold tabular">{score ?? 'n/a'}</span>
            <span className="text-[11px] text-ink-2">/100</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 text-[13px]">
          {health.band ? (
            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${pill}`}>
              {health.band}
            </span>
          ) : (
            <span className="text-ink-2">{health.reason ?? 'Not scored'}</span>
          )}
          {health.score !== null && (
            <p className="mt-1 text-[12px] text-ink-2">
              Measured on {health.measured_weight} of {health.total_weight} points.
            </p>
          )}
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
              <td className="py-1 text-end tabular">
                {p.score !== null ? `${p.score} / ${p.weight}` : `– / ${p.weight}`}
              </td>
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
  const series: Series[] = ([['Total assets', 'total_assets'], ['Total liabilities', 'total_liabilities']] as const).map(
    ([name, key], i) => ({
      name,
      raw: rows.map((r) => r[key] as string | null),
      values: rows.map((r) => (r[key] === null ? null : Number(r[key]))),
      type: 'bar' as const,
      color: SERIES_COLORS[i],
    }),
  );

  return (
    <Panel
      title="Assets vs. Liabilities"
      icon={Layers}
      info="Month-end balances from posted journals."
      actions={
        <Link className="text-[12px] text-accent hover:underline" href="/accounts/statements">
          Balance sheet
        </Link>
      }
    >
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
    <Panel title="Working Capital" icon={Calculator} info="Current assets less current liabilities at end of range.">
      <p className="text-[26px] font-semibold tabular">
        <Money value={cur?.working_capital} signed />
      </p>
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
  const ar = useQuery<any>({
    queryKey: ['aging', 'AR', entity.id, asOf],
    queryFn: () => api(`/subledger/AR/aging?entityId=${entity.id}&asOf=${asOf}`),
  });
  const ap = useQuery<any>({
    queryKey: ['aging', 'AP', entity.id, asOf],
    queryFn: () => api(`/subledger/AP/aging?entityId=${entity.id}&asOf=${asOf}`),
  });
  const buckets: string[] = ar.data?.buckets ?? ap.data?.buckets ?? [];
  const hasItems = Number(ar.data?.total ?? 0) !== 0 || Number(ap.data?.total ?? 0) !== 0;
  const series: Series[] = [
    { name: 'Receivable', raw: buckets.map((b) => ar.data?.totals?.[b] ?? null), type: 'bar' as const, color: SERIES_COLORS[0], values: [] },
    { name: 'Payable', raw: buckets.map((b) => ap.data?.totals?.[b] ?? null), type: 'bar' as const, color: SERIES_COLORS[1], values: [] },
  ].map((s) => ({ ...s, values: s.raw.map((v) => (v === null ? null : Number(v))) }));

  return (
    <Panel title="A/R & A/P Aging" icon={CalendarRange} info={`Open invoices and bills by days overdue at ${asOf}.`}>
      {ar.error || ap.error ? (
        <ErrorState error={ar.error ?? ap.error} />
      ) : !ar.data || !ap.data ? (
        <Skeleton rows={4} />
      ) : hasItems ? (
        <Chart
          labels={buckets}
          series={series}
          height={190}
          summary="Receivables and payables by age."
          format={money.compact}
          tooltipValue={(s, i) => `${money.full(series[s].raw[i])} ${entity.functional_currency}`}
        />
      ) : (
        <div className="space-y-2 text-[13px]">
          <p className="text-ink-2">No open invoices or bills to age. Balances from the ledger:</p>
          <p className="flex justify-between">
            <span>Receivables</span>
            <Money value={cur?.receivables} />
          </p>
          <p className="flex justify-between">
            <span>Payables</span>
            <Money value={cur?.payables} />
          </p>
        </div>
      )}
    </Panel>
  );
}

function DataQualityPanel({ ops, months }: { ops: any; months: any[] }) {
  const { user } = useWorkspace();
  if (!ops) {
    return (
      <Panel title="Data Quality & Reconciliation" icon={CheckCircle2}>
        <Skeleton rows={4} />
      </Panel>
    );
  }
  const pending = (Object.values(ops.approvals || {}) as number[]).reduce((n, v) => n + v, 0);
  const unmatched = (ops.banks || []).reduce((n: number, b: any) => n + b.unmatched, 0);
  const withFigures = (months || []).filter((m) =>
    [m.revenue, m.expenses, m.total_assets].some((v) => v !== null && Number(v) !== 0),
  ).length;
  const failing = (ops.connections || []).filter((c: any) => c.last_error).length;
  const rows: [string, string, boolean][] = [
    ['Journal entries', pending ? `${pending} awaiting approval` : 'Up to date', !pending],
    ['Bank reconciliations', (ops.banks || []).length ? (unmatched ? `${unmatched} unmatched lines` : 'All matched') : 'No bank accounts', !unmatched],
    ['Months with figures', `${withFigures} of ${months?.length || 0}`, withFigures === months?.length],
    ['Integrations', (ops.connections || []).length ? (failing ? `${failing} failing` : 'All healthy') : 'None connected', !failing],
    ['Last posting', ops.last_posted_at ? formatDate(ops.last_posted_at, user.locale, user.timeZone) : 'Nothing posted', Boolean(ops.last_posted_at)],
  ];

  return (
    <Panel title="Data Quality & Reconciliation" icon={CheckCircle2} info="Counted from the ledger, bank lines and connections.">
      <ul className="divide-y divide-line text-[13px]">
        {rows.map(([k, v, good]) => (
          <li key={k} className="flex items-center justify-between gap-2 py-2">
            <span className="flex items-center gap-2">
              {good ? (
                <CheckCircle2 size={15} className="text-positive" aria-label="In order" />
              ) : (
                <AlertTriangle size={15} className="text-warning" aria-label="Needs attention" />
              )}
              {k}
            </span>
            <span className={good ? 'text-ink-2' : 'font-medium'}>{v}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function SummaryTable({ data }: { data: any }) {
  return (
    <Panel
      title="Financial Statement Movement & Variance"
      icon={FileText}
      info="Statement summary lines dynamically aggregated from posted double-entry journals for the active range against the comparison range."
    >
      <div className="overflow-auto">
        <table className="fin-table">
          <thead>
            <tr>
              <th>Measure</th>
              <th className="num">{data.current.label}</th>
              <th className="num">{data.previous.label}</th>
              <th className="num">Variance</th>
              <th className="num">Change %</th>
            </tr>
          </thead>
          <tbody>
            {data.summary.map((s: any) => (
              <tr key={s.measure}>
                <td>
                  <Link
                    href="/accounts/statements"
                    className="font-medium text-ink hover:text-accent hover:underline inline-flex items-center gap-1.5"
                    title={`Inspect underlying accounts for ${s.label}`}
                  >
                    <span>{s.label}</span>
                    <span className="text-[11px] text-ink-3">↗</span>
                  </Link>
                </td>
                <td className="num"><Money value={s.current} /></td>
                <td className="num"><Money value={s.previous} /></td>
                <td className="num"><Money value={s.change} /></td>
                <td className="num">
                  {s.change_pct === null ? (
                    <span className="text-ink-3">—</span>
                  ) : (
                    <Change pct={s.change_pct} label="" goodWhenUp={s.rise_is_good} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function QuickActions() {
  const actions = [
    { label: 'Financial Statements', icon: FileText, href: '/accounts/statements', desc: 'Income Statement, Balance Sheet & Cash Flow' },
    { label: 'Financial Analysis & Trends', icon: BarChart3, href: '/finance/analysis', desc: 'Horizontal, vertical and common size analysis' },
    { label: 'Financial Ratios Engine', icon: Scale, href: '/finance/ratios', desc: 'DuPont, liquidity, solvency & efficiency ratios' },
    { label: 'Working Capital & Liquidity', icon: Calculator, href: '/finance/working-capital', desc: 'DSO, DPO, DIO and cash conversion cycle' },
    { label: 'FP&A Budgets & Variances', icon: CalendarRange, href: '/finance/budgets', desc: 'Manage budget lines, forecasts and variances' },
    { label: 'Financial Forecasting', icon: TrendingUp, href: '/finance/forecasts', desc: 'Scenario projections and multi-year models' },
  ];
  return (
    <Panel title="Executive Navigation & Quick Actions" icon={Zap}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {actions.map((a) => (
          <Link
            key={a.label}
            href={a.href}
            className="flex items-start gap-3 rounded-[10px] border border-line bg-white p-3 text-[13px] hover:border-accent hover:shadow-sm transition group"
          >
            <div className="rounded-lg bg-accent-soft p-2 text-accent group-hover:bg-accent group-hover:text-white transition">
              <a.icon size={16} aria-hidden />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-ink group-hover:text-accent transition flex items-center justify-between">
                <span>{a.label}</span>
                <ArrowRight size={13} className="text-ink-3 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <div className="text-[11px] text-ink-2 truncate">{a.desc}</div>
            </div>
          </Link>
        ))}
      </div>
    </Panel>
  );
}

// ================= PRIMARY EXPORTED COMPONENT =================
export interface FinanceOverviewProps {
  range?: Range;
  onRangeChange?: (range: Range) => void;
}

export function FinanceOverview({ range = 'MTD', onRangeChange }: FinanceOverviewProps) {
  const { entity, period, periods, setPeriodId } = useWorkspace();

  // Synchronized Filter State
  const [filters, setFilters] = useState<DashboardFilterState>({
    range,
    basis: 'actual',
    comparison: 'previous',
    dimensionId: null,
    targetCurrency: null,
    isConsolidated: false,
  });

  // Keep filters.range in sync with parent prop
  useEffect(() => {
    if (range && range !== filters.range) {
      setFilters((prev) => ({ ...prev, range }));
    }
  }, [range]);

  const handleFiltersChange = (next: DashboardFilterState) => {
    setFilters(next);
    if (next.range !== range && onRangeChange) {
      onRangeChange(next.range);
    }
  };

  const [viewMode, setViewMode] = useState<'command-center' | 'modular-grid'>('command-center');
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [editingLayout, setEditingLayout] = useState(false);

  // Queries
  const overviewQuery = useQuery<any>({
    queryKey: ['finance-overview', entity.id, period?.id, filters.range, filters.targetCurrency, filters.dimensionId],
    enabled: Boolean(entity.id && period?.id),
    queryFn: ({ signal }) => {
      let url = `/reports/overview?entityId=${entity.id}&periodId=${period!.id}&range=${filters.range}`;
      if (filters.targetCurrency && filters.targetCurrency !== entity.functional_currency) {
        url += `&targetCurrency=${encodeURIComponent(filters.targetCurrency)}`;
      }
      if (filters.dimensionId) {
        url += `&dimensionId=${encodeURIComponent(filters.dimensionId)}`;
      }
      return api(url, { signal });
    },
  });

  const dashboardQuery = useQuery<any>({
    queryKey: ['reports-dashboard', entity.id, period?.id],
    enabled: Boolean(entity.id && period?.id),
    queryFn: () => api(`/reports/dashboard?entityId=${entity.id}&periodId=${period!.id}`),
  });

  const opsQuery = useQuery<any>({
    queryKey: ['workspace-overview-ops', entity.id],
    enabled: Boolean(entity.id),
    queryFn: () => api(`/workspace/overview?entityId=${entity.id}`),
  });

  const layoutQuery = useDashboardLayout('WORKSPACE');

  if (!period) {
    return (
      <Card>
        <EmptyState title="Choose a period to inspect the financial overview">
          Select an active accounting period from the top selector or upload financial records to begin.
        </EmptyState>
      </Card>
    );
  }

  if (overviewQuery.isPending) {
    return (
      <div className="space-y-4">
        <div className="h-12 animate-pulse rounded-[10px] bg-subtle" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-[120px] animate-pulse rounded-[12px] bg-subtle" />
          ))}
        </div>
        <Card className="mt-4"><Skeleton rows={10} /></Card>
      </div>
    );
  }

  if (overviewQuery.error) {
    return (
      <Card>
        <ErrorState error={overviewQuery.error} onRetry={() => overviewQuery.refetch()} />
      </Card>
    );
  }

  const o = overviewQuery.data;
  if (!o) return null;

  const prevLabel = o.previous?.label || 'prior period';
  const curLabel = o.current?.label || 'current period';

  const hasFigures = o.trend?.monthly?.some((m: any) =>
    [m.revenue, m.expenses, m.cash, m.total_assets].some((v) => v !== null && Number(v) !== 0),
  );

  if (!hasFigures) {
    const withFigures = (periods || []).filter((p) => p.id !== period.id);
    return (
      <div className="space-y-4">
        <DashboardFilters
          filters={filters}
          onChange={handleFiltersChange}
          conversionInfo={o.conversion}
        />
        <Card>
          <EmptyState title={`No posted figures for ${period.name}`}>
            {withFigures.length ? (
              <span className="flex flex-col items-center gap-2">
                Figures are posted in other periods. Switch to:
                <span className="flex flex-wrap justify-center gap-2 mt-2">
                  {withFigures.slice(0, 6).map((p) => (
                    <button key={p.id} className="btn" onClick={() => setPeriodId(p.id)}>
                      {p.name}
                    </button>
                  ))}
                </span>
              </span>
            ) : (
              <>
                Post journals or <Link className="text-accent hover:underline" href="/accounts/statements">view financial statements</Link> to populate the Command Centre.
              </>
            )}
          </EmptyState>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {(o.current as any)?.data_basis === 'ANNUAL_LUMP_SUM' && (
        <div
          role="note"
          className="no-print flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-[12.5px] text-amber-900"
        >
          <Info size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
          <div>
            <span className="font-semibold">Annual statement basis detected:</span> Income Statement balances for this period were imported as an annual total ({(o.current as any)?.period_days ?? 365}-day fiscal period). Monthly figures without underlying monthly transactions represent the annual posting rather than actual monthly activity.
          </div>
        </div>
      )}
      {/* Top Executive Controls Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-2.5 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
            <button
              onClick={() => setViewMode('command-center')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-[12px] font-semibold transition ${
                viewMode === 'command-center'
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <LayoutDashboard size={14} />
              <span>Command Centre</span>
            </button>
            <button
              onClick={() => setViewMode('modular-grid')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-[12px] font-semibold transition ${
                viewMode === 'modular-grid'
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <Grid3X3 size={14} />
              <span>Custom Modular Grid</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {viewMode === 'modular-grid' && (
            <button
              onClick={() => setEditingLayout(true)}
              className="btn btn-sm inline-flex items-center gap-1.5"
              title="Customize widget panels"
            >
              <Settings2 size={13} />
              <span>Customize Widgets</span>
            </button>
          )}

          <button
            onClick={() => overviewQuery.refetch()}
            disabled={overviewQuery.isFetching}
            className="btn btn-sm inline-flex items-center gap-1.5 text-slate-700 hover:text-indigo-600"
            title="Refresh financial data"
          >
            <RefreshCw size={13} className={overviewQuery.isFetching ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <button
            onClick={() => setIsExportOpen(true)}
            className="btn btn-sm inline-flex items-center gap-1.5 font-medium"
            title="Export full financial overview"
          >
            <Download size={13} />
            <span>Export Report</span>
          </button>

          <button
            onClick={() => window.print()}
            className="btn btn-sm inline-flex items-center gap-1.5"
            title="Print or Save as PDF"
          >
            <Printer size={13} />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {/* 1. Global Unified Dashboard Filters */}
      <DashboardFilters
        filters={filters}
        onChange={handleFiltersChange}
        conversionInfo={o.conversion}
      />

      {viewMode === 'command-center' ? (
        /* ================= MASTER COMMAND CENTRE SECTIONS ================= */
        <div className="space-y-6">
          {/* Section 1: Executive KPI Engine (24 KPIs with Customizer & Drill-Downs) */}
          <section aria-label="Executive Financial KPIs">
            <KpiCardGrid
              kpis={o.kpis}
              trendMonths={o.trend?.monthly || []}
              previousLabel={prevLabel}
              rangeLabel={filters.range}
            />
          </section>

          {/* Section 2: Financial Performance Analytics (Revenue, Margins, Waterfall, Expenses) */}
          <section aria-label="Financial Performance Analytics">
            <PerformanceAnalytics
              trend={o.trend}
              margins={o.margins}
              waterfall={o.waterfall || []}
              expenseAnalytics={o.expense_analytics || { composition: {}, top_accounts: [] }}
              current={o.current}
              previousLabel={prevLabel}
            />
          </section>

          {/* Section 3: Balance Sheet & Cash Flow Command (Classifications, Parity, Indirect Waterfall, Runway) */}
          <section aria-label="Balance Sheet and Cash Flow">
            <BalanceSheetAndCashFlow
              balanceSheetSummary={o.balance_sheet_classifications}
              cashBridge={o.cash_bridge}
              trend={o.trend}
              runway={o.runway}
              workingCapitalDetails={o.current}
              currentLabel={curLabel}
            />
          </section>

          {/* Section 4: Liquidity, Working Capital & Ratio Registry (DSO/DPO/DIO, Aging, Altman Z, Piotroski, Beneish) */}
          <section aria-label="Working Capital and Financial Ratios">
            <WorkingCapitalAndRatios
              ratios={o.ratios ? Object.values(o.ratios).flatMap((r: any) => Object.values(r || {})) : []}
              currentMetrics={o.current}
              asOf={period.end_date}
              periodId={period.id}
              healthScore={o.health}
            />
          </section>

          {/* Section 5: FP&A Budget vs Actual vs Forecast Variance */}
          <section aria-label="Budget and Forecast Variance">
            <BudgetForecastVariance range={filters.range} />
          </section>

          {/* Section 6: Financial Movement & Statement Summary */}
          <section aria-label="Financial Movement and Statement Summary">
            <SummaryTable data={o} />
          </section>

          {/* Section 6B: Target-vs-Actual KPI Scorecard */}
          <section aria-label="KPI Target Scorecard">
            <KpiScorecardPanel periodId={period.id} />
          </section>

          {/* Section 7: Risk, Governance & Accounting Data Quality */}
          <section aria-label="Risk and Data Quality">
            <RiskAndDataQuality
              ops={opsQuery.data}
              months={o.trend?.monthly || []}
              asOf={period.end_date}
            />
          </section>

          {/* Section 8: AI Financial Copilot Strategic Intelligence */}
          <section aria-label="AI Financial Intelligence">
            <AiCopilotPanel
              overviewData={o}
              dashboardData={dashboardQuery.data}
              opsData={opsQuery.data}
            />
          </section>

          {/* Section 9: Executive Quick Actions */}
          <section aria-label="Executive Quick Actions">
            <QuickActions />
          </section>
        </div>
      ) : (
        /* ================= MODULAR CUSTOMIZABLE GRID VIEW ================= */
        <div>
          {editingLayout && layoutQuery.data && (
            <DashboardCustomiser
              dashboard="WORKSPACE"
              data={layoutQuery.data}
              onClose={() => setEditingLayout(false)}
            />
          )}
          {layoutQuery.error ? (
            <ErrorState error={layoutQuery.error} onRetry={() => layoutQuery.refetch()} />
          ) : !layoutQuery.data ? (
            <Skeleton rows={8} />
          ) : (
            <DashboardGrid
              layout={layoutQuery.data.layout}
              panels={{
                trend: <TrendPanel trend={o.trend} />,
                margins: <MarginDonut margins={o.margins} previousLabel={prevLabel} />,
                cash_bridge: <CashBridgePanel bridge={o.cash_bridge} label={o.current?.label || 'Current'} />,
                cash_runway: <CashRunwayPanel trend={o.trend} runway={o.runway} />,
                health: <HealthPanel health={o.health} />,
                assets_liabilities: <AssetsLiabilitiesPanel trend={o.trend} />,
                working_capital: <WorkingCapitalPanel cur={o.current} change={o.working_capital_change_pct} />,
                aging: <AgingPanel cur={o.current} />,
                data_quality: <DataQualityPanel ops={opsQuery.data} months={o.trend?.monthly || []} />,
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
