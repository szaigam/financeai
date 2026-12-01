'use client';

import { chartValue } from '@/lib/chart-format';
import {
  AlertTriangle, BarChart3, CalendarRange, Coins, Download, FileText, Gauge, LineChart, Percent, PieChart, Sigma, TrendingUp, Users, Wallet,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Chart, SERIES_COLORS } from '@/components/chart';
import { pct, Rows, signedPct, Takeaways } from '@/components/corporate/figures';
import type { DashboardTab, ModelView } from '@/components/corporate/model-dashboard';
import { Donut } from '@/components/donut';
import { Change, Metric, Panel, Segmented, useMoney } from '@/components/finance';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { CHART_TOKENS } from '@/lib/chart-theme';
import { useWorkspace } from '@/lib/context';

/** Years and figures from the saved three-statement model; every amount, margin and rate below comes from the engine. */
const years = (view: ModelView) => view.result.detail.years as any[];

/** The company's completed financial years and the drivers the engine reads from them (GET /corporate/projection/history), live. */
function useLedgerHistory() {
  const { entity, period } = useWorkspace();
  return useQuery<any>({
    queryKey: ['projection-history', entity.id, period?.id],
    enabled: Boolean(period),
    queryFn: () => api(`/corporate/projection/history?entityId=${entity.id}&periodId=${period!.id}`),
  });
}

/**
 * Posted years and projected years on one timeline, the projection shaded. The actual series stops at the last posted
 * year and the forecast series starts from it, so the join is visible and nothing is drawn where no figure exists.
 */
function ActualsAndForecast({ view, metric }: { view: ModelView; metric: 'pl' | 'cash' }) {
  const money = useMoney();
  const history = useLedgerHistory();
  const ys = years(view);
  const hist: any[] = history.data?.history ?? [];
  if (history.isLoading) return <Panel title="Actuals and Forecast" icon={LineChart}><Skeleton rows={5} /></Panel>;
  if (!hist.length) return null;
  const labels = [...hist.map((h) => h.label), ...ys.map((y) => y.label)];
  const pad = (n: number) => Array<null>(n).fill(null);
  const lastIdx = hist.length - 1;
  const join = (actual: (h: any) => string | null, projected: (y: any) => string | null) => ({
    actual: [...hist.map((h) => chartValue(actual(h))), ...pad(ys.length)],
    // The forecast line starts at the last actual, so the two read as one path.
    forecast: [...pad(lastIdx), chartValue(actual(hist[lastIdx])), ...ys.map((y) => chartValue(projected(y)))],
  });
  const lines = metric === 'pl'
    ? [['Revenue', join((h) => h.revenue, (y) => y.revenue), SERIES_COLORS[0]], ['Net profit', join((h) => h.net_income, (y) => y.net_income), SERIES_COLORS[1]]] as const
    : [['Operating cash flow', join((h) => h.operating_cash_flow, (y) => y.operating_cf), SERIES_COLORS[1]], ['Cash balance', join((h) => h.cash, (y) => y.closing_cash), SERIES_COLORS[0]]] as const;
  const series = lines.flatMap(([name, v, color]) => [
    { name: `${name} (actual)`, type: 'line' as const, color, values: v.actual },
    { name: `${name} (forecast)`, type: 'line' as const, color, dash: 'dashed' as const, values: v.forecast },
  ]);
  return (
    <Panel title="Actuals and Forecast" icon={LineChart}
      info={`Solid lines are posted figures for each completed financial year; dashed lines are this model's projection. ${history.data?.period ? `Ledger to ${history.data.period}.` : ''}`}>
      <Chart labels={labels} height={260} format={money.compact} shadeFrom={{ index: hist.length, label: 'Forecast' }}
        summary={`${lines.map((l) => l[0]).join(' and ')}: posted years then projected years.`}
        series={series} tooltipValue={(s, i) => { const v = series[s]?.values[i]; return v === null || v === undefined ? 'n/a' : money.full(String(v)); }} />
    </Panel>
  );
}

/**
 * How the forecast was built and how far to trust it: each driver with the method and the yearly figures it was read
 * from, the saved value beside what the ledger gives today (so an edit by hand or new postings show), and the method
 * tested on past years against a naive no-growth forecast.
 */
function BasisAndAccuracy({ view }: { view: ModelView }) {
  const money = useMoney();
  const history = useLedgerHistory();
  if (history.isLoading) return <Panel title="Basis & Accuracy" icon={Gauge}><Skeleton rows={8} /></Panel>;
  if (history.error) return <Panel title="Basis & Accuracy" icon={Gauge}><ErrorState error={history.error} onRetry={() => history.refetch()} /></Panel>;
  const d = history.data;
  const hist: any[] = d?.history ?? [];
  if (!hist.length) return <EmptyState title="No completed financial years to read">{d?.reason ?? 'Post at least two full financial years to read the drivers from the ledger.'}</EmptyState>;
  const show = (v: string | null, unit: string) => (v === null || v === undefined ? 'n/a' : unit === 'amount' ? money.full(v) : unit === '%' ? `${v}%` : `${v} ${unit}`);
  const saved = (key: string) => {
    const v = view.assumptions[key];
    return v === undefined || v === null || v === '' ? null : String(v);
  };
  const differs = (b: any) => {
    const s = saved(b.key);
    return b.value !== null && s !== null && Math.abs(Number(s) - Number(b.value)) > Math.max(0.005, Math.abs(Number(b.value)) * 1e-6);
  };
  const drifted = d.basis.filter(differs);
  const acc = d.accuracy;
  const exportCsv = () => downloadCsv(`${view.model.name}-basis.csv`, [
    ['Driver', 'From the ledger', 'In this model', 'Method', ...hist.map((h) => h.label)],
    ...d.basis.map((b: any) => [b.label, b.value ?? '', saved(b.key) ?? '', b.method, ...(b.history ?? hist.map(() => '')).map((v: string | null) => v ?? '')]),
  ]);
  return (
    <div className="space-y-4">
      {drifted.length > 0 && (
        <p role="status" className="rounded-card bg-warning-soft px-4 py-2 text-[13px] text-warning">
          {drifted.length} driver{drifted.length > 1 ? 's differ' : ' differs'} from what the ledger gives today ({drifted.map((b: any) => b.label).join(', ')}): edited by hand, or new postings since this version. Use Refresh from actuals to re-read them.
        </p>
      )}
      <div className="kpi-grid">
        <Metric label="Years of history read" icon={CalendarRange} tint="bg-accent-soft text-accent" value={String(hist.length)} sub={`${hist[0].label}–${hist.at(-1).label}`} />
        <Metric label="Backtest error (MAPE)" icon={Gauge} tint="bg-positive-soft text-positive" value={acc.mape === null ? 'n/a' : `${acc.mape}%`}
          sub={acc.tests.length ? `${acc.tests.length} past year${acc.tests.length > 1 ? 's' : ''} forecast` : 'Needs three years of history'} />
        <Metric label="No-growth forecast error" icon={Sigma} tint="bg-subtle text-ink-2" value={acc.naive_mape === null ? 'n/a' : `${acc.naive_mape}%`} sub="Benchmark: last year held flat" />
        <Metric label="Revenue growth read" icon={TrendingUp} tint="bg-warning-soft text-warning" value={pct(d.basis.find((b: any) => b.key === 'revenue_growth')?.value ?? null)} sub="Compound, per year" />
      </div>
      <Panel title="Drivers read from the ledger" icon={Gauge} actions={<button className="btn" onClick={exportCsv}><Download size={14} aria-hidden />Export</button>}
        info="Each driver of the forecast, the method used to read it from posted figures, and its value in each completed financial year.">
        <div className="overflow-x-auto">
          <table className="fin-table text-[13px]">
            <thead><tr><th>Driver</th><th className="num">From the ledger</th><th className="num">In this model</th><th>Method</th>{hist.map((h) => <th key={h.label} className="num">{h.label}</th>)}</tr></thead>
            <tbody>{d.basis.map((b: any) => (
              <tr key={b.key} className={differs(b) ? 'bg-warning-soft/40' : ''}>
                <td className="font-medium">{b.label}</td>
                <td className="num tabular">{show(b.value, b.unit)}</td>
                <td className="num tabular">{show(saved(b.key), b.unit)}</td>
                <td className="min-w-64 text-[12px] text-ink-2">{b.method}</td>
                {hist.map((h, i) => <td key={h.label} className="num tabular text-ink-2">{b.history?.[i] == null ? '' : b.unit === '%' ? `${b.history[i]}%` : b.history[i]}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Panel>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Backtest: forecast against posted revenue" icon={Sigma} info={acc.method}>
          {acc.tests.length ? (
            <div className="overflow-x-auto">
              <table className="fin-table text-[13px]">
                <thead><tr><th>Year</th><th className="num">Posted</th><th className="num">Forecast</th><th className="num">Error</th><th className="num">No-growth error</th></tr></thead>
                <tbody>{acc.tests.map((t: any) => (
                  <tr key={t.label}><td>{t.label}</td><td className="num tabular">{money.full(t.actual)}</td><td className="num tabular">{money.full(t.forecast)}</td>
                    <td className="num tabular">{signedPct(t.error_pct)}</td><td className="num tabular text-ink-2">{signedPct(t.naive_error_pct)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState title="Not enough history to test">The test forecasts each year from the years before it, so it needs at least three completed years.</EmptyState>}
        </Panel>
        <Panel title="Posted history" icon={FileText} info="Twelve posted months per financial year, from the ledger.">
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead><tr><th>Year</th><th className="num">Revenue</th><th className="num">Growth</th><th className="num">EBITDA margin</th><th className="num">Net margin</th><th className="num">Closing cash</th></tr></thead>
              <tbody>{hist.map((h) => (
                <tr key={h.label}><td>{h.label}</td><td className="num tabular">{money.full(h.revenue)}</td><td className="num tabular">{h.growth === null ? '' : signedPct(h.growth)}</td>
                  <td className="num tabular">{pct(h.ebitda_margin)}</td><td className="num tabular">{pct(h.net_margin)}</td><td className="num tabular">{h.cash === null ? 'n/a' : money.full(h.cash)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function FinancialOverview({ view }: { view: ModelView }) {
  const money = useMoney();
  const d = view.result.detail;
  const ys = years(view);
  const last = ys.at(-1);
  const first = ys[0];
  const labels = ys.map((y) => y.label);
  // Revenue less net profit, from the engine; a version saved before it was added shows none.
  const expenses = (y: any): string | null => y.total_expenses ?? null;
  const rows: [string, (y: any) => string | null, 'money' | 'eps' | 'pct'][] = [
    ['Revenue', (y) => y.revenue, 'money'], ['Gross profit', (y) => y.gross_profit, 'money'], ['Operating expenses', (y) => y.opex, 'money'], ['EBITDA', (y) => y.ebitda, 'money'],
    ['EBITDA margin', (y) => y.ebitda_margin, 'pct'], ['Net profit', (y) => y.net_income, 'money'], ['EPS', (y) => y.eps, 'eps'], ['Operating cash flow', (y) => y.operating_cf, 'money'],
  ];
  const show = (kind: 'money' | 'eps' | 'pct', v: string | null) => (v === null ? 'n/a' : kind === 'money' ? money.full(v) : kind === 'pct' ? pct(v) : v);
  const marginChange: string | null = d.ebitda_margin_change_pp ?? null;
  const exportCsv = () => downloadCsv(`${view.model.name}-forecast.csv`, [['Line', ...labels], ...rows.map(([label, get]) => [label, ...ys.map((y) => get(y) ?? '')])]);
  const insights = [
    `Revenue grows from ${money.full(d.base.revenue)} in the base year to ${money.full(last.revenue)} in ${last.label}, a compound ${pct(d.growth.revenue_from_base)} a year.`,
    `Net margin moves from ${pct(first.net_margin)} in ${first.label} to ${pct(last.net_margin)} in ${last.label}; EBITDA margin from ${pct(first.ebitda_margin)} to ${pct(last.ebitda_margin)}.`,
    ys.every((y) => Number(y.operating_cf) >= 0) ? 'Operating cash flow stays positive in every year of the forecast.' : `Operating cash flow is negative in ${ys.filter((y) => Number(y.operating_cf) < 0).map((y) => y.label).join(', ')}.`,
    `Closing cash is lowest in ${d.lowest_cash.label} at ${money.full(d.lowest_cash.value)} and highest in ${d.peak_cash.label} at ${money.full(d.peak_cash.value)}.`,
    ...(d.balanced ? ['The projected balance sheet balances in every year.'] : []),
  ];
  return (
    <div className="space-y-4">
      {view.result.warnings.map((w: string) => <p key={w} role="status" className="rounded-card bg-warning-soft px-4 py-2 text-[13px] text-warning">{w}</p>)}
      <div className="kpi-grid">
        <Metric label={`Forecast revenue (${last.label})`} icon={TrendingUp} tint="bg-positive-soft text-positive" value={money.compact(Number(last.revenue))} title={money.full(last.revenue)} change={<Change pct={d.change_vs_first.revenue} label={first.label} />} />
        <Metric label={`Forecast net profit (${last.label})`} icon={Coins} tint="bg-warning-soft text-warning" value={money.compact(Number(last.net_income))} title={money.full(last.net_income)} change={<Change pct={d.change_vs_first.net_income} label={first.label} />} />
        <Metric label={`Operating cash flow (${last.label})`} icon={Wallet} tint="bg-accent-soft text-accent" value={money.compact(Number(last.operating_cf))} title={money.full(last.operating_cf)} change={<Change pct={d.change_vs_first.operating_cf} label={first.label} />} />
        <Metric label={`EBITDA margin (${last.label})`} icon={Percent} tint="bg-negative-soft text-negative" value={pct(last.ebitda_margin)} change={<Change pct={marginChange} label={first.label} suffix=" pp" />} />
        <Metric label={`EPS (${last.label})`} icon={Users} tint="bg-info-soft text-info" value={last.eps ?? 'n/a'} change={last.eps ? undefined : <span className="text-[12px] text-ink-2">Enter shares outstanding</span>} />
      </div>
      <ActualsAndForecast view={view} metric="pl" />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Revenue, Expenses & Profit Forecast" icon={LineChart}>
          <Chart labels={labels} height={240} format={money.compact} summary="Revenue, total expenses and net profit by year."
            series={[
              { name: 'Revenue', type: 'line', area: true, color: SERIES_COLORS[0], values: ys.map((y) => chartValue(y.revenue)) },
              { name: 'Total expenses', type: 'line', color: SERIES_COLORS[2], dash: 'dashed', values: ys.map((y) => (expenses(y) === null ? null : Number(expenses(y)))) },
              { name: 'Net profit', type: 'line', color: SERIES_COLORS[1], values: ys.map((y) => chartValue(y.net_income)) },
            ]}
            tooltipValue={(s, i) => money.full([ys[i].revenue, expenses(ys[i]), ys[i].net_income][s]!)} />
        </Panel>
        <Panel title="Cash Flow Forecast" icon={BarChart3}>
          <Chart labels={labels} height={240} format={money.compact} summary="Operating, investing and financing cash flow by year."
            series={[
              { name: 'Operating', type: 'bar', color: SERIES_COLORS[1], values: ys.map((y) => chartValue(y.operating_cf)) },
              { name: 'Investing', type: 'bar', color: SERIES_COLORS[0], values: ys.map((y) => chartValue(y.investing_cf)) },
              { name: 'Financing', type: 'bar', color: SERIES_COLORS[2], values: ys.map((y) => chartValue(y.financing_cf)) },
            ]}
            tooltipValue={(s, i) => money.full([ys[i].operating_cf, ys[i].investing_cf, ys[i].financing_cf][s]!)} />
        </Panel>
        <Panel title={`Forecast Revenue Mix (${last.label})`} icon={PieChart} info="The shares entered for each revenue stream, applied to the final year's revenue.">
          {d.mix.length ? (
            <Donut caption="Final-year revenue by stream" centre={<><span className="text-[15px] font-semibold tabular">{money.compact(Number(last.revenue))}</span><span className="text-[11px] text-ink-2">Total revenue</span></>}
              slices={d.mix.map((m: any) => ({ label: m.name, value: Number(m.revenue), display: pct(m.share) }))} />
          ) : <EmptyState title="No revenue mix entered">Add revenue streams and their shares under Model & Assumptions.</EmptyState>}
        </Panel>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel title="Key Financial Forecasts (Summary)" icon={CalendarRange} actions={<button className="btn" onClick={exportCsv}><Download size={14} aria-hidden />Export</button>}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead><tr><th>Particulars</th>{labels.map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
              <tbody>{rows.map(([label, get, kind]) => <tr key={label} className={label === 'EBITDA' || label === 'Net profit' ? 'font-semibold' : ''}><td>{label}</td>{ys.map((y) => <td key={y.label} className="num tabular">{show(kind, get(y))}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Scenario Analysis" icon={Sigma} info="Each scenario changes revenue growth and, where given, operating costs. Add scenarios under Model & Assumptions.">
          <ul className="space-y-2 text-[13px]">
            {d.scenarios.map((s: any, i: number) => (
              <li key={s.name} className={`rounded-[10px] border p-3 ${i === 0 ? 'border-accent bg-accent-soft' : 'border-line'}`}>
                <div className="flex justify-between gap-2"><span className="font-semibold">{s.name}</span><span className="tabular font-semibold">{pct(s.revenue_cagr)} CAGR</span></div>
                <div className="mt-1 flex justify-between gap-2 text-[12px] text-ink-2"><span>{last.label} revenue {money.compact(Number(s.final_revenue))}</span><span>Net profit {money.compact(Number(s.final_net_income))}</span></div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Takeaways items={insights} />
        <Panel title="Assumptions" icon={Gauge}>
          <Rows rows={[
            ['Revenue growth', d.assumptions.growth.every((g: string) => g === d.assumptions.growth[0]) ? pct(d.assumptions.growth[0]) : d.assumptions.growth.map(pct).join(', ')],
            ['Cost of sales', `${pct(d.assumptions.cost_of_sales_rate)} of revenue`], ['Operating costs', `${pct(d.assumptions.operating_cost_rate)} of revenue`],
            ['Tax rate', pct(d.assumptions.tax_rate)], ['Capital spending', `${pct(d.assumptions.capex_rate)} of revenue`], ['Interest on debt', pct(d.assumptions.interest_rate)],
            ['Receivable / inventory / payable days', `${d.assumptions.receivable_days} / ${d.assumptions.inventory_days} / ${d.assumptions.payable_days}`],
          ]} />
        </Panel>
      </div>
    </div>
  );
}

function CashOverview({ view }: { view: ModelView }) {
  const money = useMoney();
  const d = view.result.detail;
  const ys = years(view);
  const first = ys[0];
  const last = ys.at(-1);
  const labels = ys.map((y) => y.label);
  const [scenario, setScenario] = useState(0);
  const chosen = d.scenarios[Math.min(scenario, d.scenarios.length - 1)];
  const categories = [['Operations', d.totals.operating], ['Investing', d.totals.investing], ['Financing', d.totals.financing]] as [string, string][];
  const absolute = categories.reduce((n, [, v]) => n + Math.abs(Number(v)), 0) || 1;
  const exportCsv = () => downloadCsv(`${view.model.name}-cash-flow.csv`, [
    ['Period', 'Cash inflows', 'Cash outflows', 'Net cash flow', 'Closing balance'], ...ys.map((y) => [y.label, y.inflows, y.outflows, y.net_cf, y.closing_cash]),
  ]);
  const insights = [
    `Cash moves from ${money.full(d.base.cash)} to ${money.full(last.closing_cash)} by ${last.label} (${signedPct(d.cash_growth)}).`,
    `Peak cash of ${money.full(d.peak_cash.value)} comes in ${d.peak_cash.label}; the lowest point is ${money.full(d.lowest_cash.value)} in ${d.lowest_cash.label}.`,
    ...ys.filter((y) => Number(y.net_cf) < 0).slice(0, 1).map((y) => `Cash falls in ${y.label}, by ${money.full(String(-Number(y.net_cf)))}: plan liquidity for it.`),
    `Over the horizon, operations generate ${money.full(d.totals.operating)}, investing uses ${money.full(String(-Number(d.totals.investing)))} and financing ${Number(d.totals.financing) < 0 ? 'uses' : 'adds'} ${money.full(String(Math.abs(Number(d.totals.financing))))}.`,
  ];
  return (
    <div className="space-y-4">
      {view.result.warnings.map((w: string) => <p key={w} role="status" className="rounded-card bg-warning-soft px-4 py-2 text-[13px] text-warning">{w}</p>)}
      <div className="kpi-grid">
        <Metric label={`Starting cash (${d.base.label})`} icon={Wallet} tint="bg-accent-soft text-accent" value={money.compact(Number(d.base.cash))} title={money.full(d.base.cash)} />
        <Metric label={`Forecast cash flow (${first.label})`} icon={TrendingUp} tint="bg-positive-soft text-positive" value={money.compact(Number(first.net_cf))} title={money.full(first.net_cf)} />
        <Metric label={`Ending cash (${last.label})`} icon={Coins} tint="bg-violet-soft text-violet" value={money.compact(Number(last.closing_cash))} title={money.full(last.closing_cash)} change={<Change pct={d.cash_growth} label="start" />} />
        <Metric label="Peak cash balance" icon={CalendarRange} tint="bg-warning-soft text-warning" value={money.compact(Number(d.peak_cash.value))} title={money.full(d.peak_cash.value)} sub={`in ${d.peak_cash.label}`} />
        <Metric label="Minimum cash balance" icon={AlertTriangle} tint="bg-negative-soft text-negative" value={money.compact(Number(d.lowest_cash.value))} title={money.full(d.lowest_cash.value)} sub={`in ${d.lowest_cash.label}`} />
      </div>
      <ActualsAndForecast view={view} metric="cash" />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel title="Cash Flow Forecast Trend" icon={LineChart} info="Inflows are cash received from customers; outflows are every payment, including capital spending, debt repaid and dividends. The model is annual.">
          <Chart labels={labels} height={260} format={money.compact} summary="Cash inflows, outflows, net cash flow and closing balance by year."
            series={[
              { name: 'Cash inflows', type: 'bar', color: SERIES_COLORS[0], values: ys.map((y) => chartValue(y.inflows)) },
              { name: 'Cash outflows', type: 'bar', color: SERIES_COLORS[2], values: ys.map((y) => chartValue(y.outflows)) },
              { name: 'Net cash flow', type: 'line', color: SERIES_COLORS[1], values: ys.map((y) => chartValue(y.net_cf)) },
              { name: 'Cash balance', type: 'line', color: CHART_TOKENS.inkMuted, dash: 'dashed', values: ys.map((y) => chartValue(y.closing_cash)) },
            ]}
            tooltipValue={(s, i) => money.full([ys[i].inflows, ys[i].outflows, ys[i].net_cf, ys[i].closing_cash][s]!)} />
        </Panel>
        <div className="space-y-4">
          <Panel title="Forecast Summary" icon={FileText}>
            <Rows rows={[
              [`Total cash inflows (${first.label}–${last.label})`, money.full(d.totals.inflows)], [`Total cash outflows (${first.label}–${last.label})`, money.full(d.totals.outflows)],
              ['Net cash flow', money.full(d.totals.net)], ['Cash flow growth', signedPct(d.cash_growth)],
            ]} />
          </Panel>
          <Panel title="Cash Flow by Category" icon={PieChart} info="Each category's net cash flow over the horizon, sized by its absolute amount.">
            <Donut caption="Net cash flow by category" centre={<><span className="text-[15px] font-semibold tabular">{money.compact(Number(d.totals.net))}</span><span className="text-[11px] text-ink-2">Net</span></>}
              slices={categories.map(([label, v]) => ({ label, value: Math.abs(Number(v)), display: `${money.compact(Number(v))} · ${((Math.abs(Number(v)) / absolute) * 100).toFixed(1)}%` }))} />
          </Panel>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Cash Flow Forecast Details" icon={CalendarRange} actions={<button className="btn" onClick={exportCsv}><Download size={14} aria-hidden />Download</button>}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead><tr><th>Period</th><th className="num">Inflows</th><th className="num">Outflows</th><th className="num">Net</th><th className="num">Closing</th></tr></thead>
              <tbody>{ys.map((y) => (
                <tr key={y.label}><td>{y.label}</td><td className="num tabular">{money.compact(Number(y.inflows))}</td><td className="num tabular">{money.compact(Number(y.outflows))}</td>
                  <td className={`num tabular ${Number(y.net_cf) < 0 ? 'text-negative' : 'text-positive'}`}>{money.compact(Number(y.net_cf))}</td><td className="num tabular">{money.compact(Number(y.closing_cash))}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Scenario Analysis" icon={Sigma} info="Scenarios change revenue growth and, where given, operating costs; the rest of the model is unchanged.">
          <Segmented label="Scenario" value={String(scenario)} onChange={(v) => setScenario(Number(v))} options={d.scenarios.map((s: any, i: number) => ({ id: String(i), label: s.name }))} />
          <div className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
            <div><p className="text-ink-2">Ending cash</p><p className="text-[18px] font-semibold tabular">{money.compact(Number(chosen.closing_cash))}</p></div>
            <div><p className="text-ink-2">Net cash flow</p><p className="text-[18px] font-semibold tabular text-positive">{money.compact(Number(chosen.net_cash_flow))}</p></div>
          </div>
          <Chart labels={labels} height={140} format={money.compact} summary={`Closing cash by year, ${chosen.name}.`}
            series={[{ name: 'Closing cash', type: 'line', color: SERIES_COLORS[0], values: chosen.cash.map(Number) }]} tooltipValue={(_, i) => money.full(chosen.cash[i])} />
        </Panel>
        <Takeaways items={insights} />
      </div>
    </div>
  );
}

function Statements({ view }: { view: ModelView }) {
  const money = useMoney();
  return (
    <div className="space-y-4">
      {view.result.tables.map((t: any) => (
        <Panel key={t.title} title={t.title} icon={FileText}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead><tr>{t.columns.map((c: string, i: number) => <th key={c} className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
              <tbody>{t.rows.map((row: (string | null)[], r: number) => <tr key={r}>{row.map((cell, c) => <td key={c} className={c ? 'num tabular' : ''}>{c ? money.full(cell) : cell}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </Panel>
      ))}
    </div>
  );
}

export const FORECAST_TABS: DashboardTab[] = [
  { id: 'overview', label: 'Overview', render: (view) => <FinancialOverview view={view} /> },
  { id: 'statements', label: 'Statements', render: (view) => <Statements view={view} /> },
  { id: 'basis', label: 'Basis & Accuracy', render: (view) => <BasisAndAccuracy view={view} /> },
];
export const CASH_TABS: DashboardTab[] = [
  { id: 'overview', label: 'Overview', render: (view) => <CashOverview view={view} /> },
  { id: 'statements', label: 'Statements', render: (view) => <Statements view={view} /> },
  { id: 'basis', label: 'Basis & Accuracy', render: (view) => <BasisAndAccuracy view={view} /> },
];
