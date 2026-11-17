'use client';

import {
  AlertTriangle, BarChart3, CalendarRange, Coins, Download, FileText, Gauge, LineChart, Percent, PieChart, Sigma, TrendingUp, Users, Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Chart, SERIES_COLORS } from '@/components/chart';
import { pct, Rows, signedPct, Takeaways } from '@/components/corporate/figures';
import type { DashboardTab, ModelView } from '@/components/corporate/model-dashboard';
import { Donut } from '@/components/donut';
import { Change, Metric, Panel, Segmented, useMoney } from '@/components/finance';
import { EmptyState } from '@/components/ui';
import { downloadCsv } from '@/lib/csv';
import { CHART_TOKENS } from '@/lib/chart-theme';

/** Years and figures from the saved three-statement model; every amount, margin and rate below comes from the engine. */
const years = (view: ModelView) => view.result.detail.years as any[];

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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Metric label={`Forecast revenue (${last.label})`} icon={TrendingUp} tint="bg-positive-soft text-positive" value={money.compact(Number(last.revenue))} title={money.full(last.revenue)} change={<Change pct={d.change_vs_first.revenue} label={first.label} />} />
        <Metric label={`Forecast net profit (${last.label})`} icon={Coins} tint="bg-warning-soft text-warning" value={money.compact(Number(last.net_income))} title={money.full(last.net_income)} change={<Change pct={d.change_vs_first.net_income} label={first.label} />} />
        <Metric label={`Operating cash flow (${last.label})`} icon={Wallet} tint="bg-accent-soft text-accent" value={money.compact(Number(last.operating_cf))} title={money.full(last.operating_cf)} change={<Change pct={d.change_vs_first.operating_cf} label={first.label} />} />
        <Metric label={`EBITDA margin (${last.label})`} icon={Percent} tint="bg-negative-soft text-negative" value={pct(last.ebitda_margin)} change={<Change pct={marginChange} label={first.label} suffix=" pp" />} />
        <Metric label={`EPS (${last.label})`} icon={Users} tint="bg-info-soft text-info" value={last.eps ?? 'n/a'} change={last.eps ? undefined : <span className="text-[12px] text-ink-2">Enter shares outstanding</span>} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title="Revenue, Expenses & Profit Forecast" icon={LineChart}>
          <Chart labels={labels} height={240} format={money.compact} summary="Revenue, total expenses and net profit by year."
            series={[
              { name: 'Revenue', type: 'line', area: true, color: SERIES_COLORS[0], values: ys.map((y) => Number(y.revenue)) },
              { name: 'Total expenses', type: 'line', color: SERIES_COLORS[2], dash: 'dashed', values: ys.map((y) => (expenses(y) === null ? null : Number(expenses(y)))) },
              { name: 'Net profit', type: 'line', color: SERIES_COLORS[1], values: ys.map((y) => Number(y.net_income)) },
            ]}
            tooltipValue={(s, i) => money.full([ys[i].revenue, expenses(ys[i]), ys[i].net_income][s]!)} />
        </Panel>
        <Panel title="Cash Flow Forecast" icon={BarChart3}>
          <Chart labels={labels} height={240} format={money.compact} summary="Operating, investing and financing cash flow by year."
            series={[
              { name: 'Operating', type: 'bar', color: SERIES_COLORS[1], values: ys.map((y) => Number(y.operating_cf)) },
              { name: 'Investing', type: 'bar', color: SERIES_COLORS[0], values: ys.map((y) => Number(y.investing_cf)) },
              { name: 'Financing', type: 'bar', color: SERIES_COLORS[2], values: ys.map((y) => Number(y.financing_cf)) },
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Metric label={`Starting cash (${d.base.label})`} icon={Wallet} tint="bg-accent-soft text-accent" value={money.compact(Number(d.base.cash))} title={money.full(d.base.cash)} />
        <Metric label={`Forecast cash flow (${first.label})`} icon={TrendingUp} tint="bg-positive-soft text-positive" value={money.compact(Number(first.net_cf))} title={money.full(first.net_cf)} />
        <Metric label={`Ending cash (${last.label})`} icon={Coins} tint="bg-violet-soft text-violet" value={money.compact(Number(last.closing_cash))} title={money.full(last.closing_cash)} change={<Change pct={d.cash_growth} label="start" />} />
        <Metric label="Peak cash balance" icon={CalendarRange} tint="bg-warning-soft text-warning" value={money.compact(Number(d.peak_cash.value))} title={money.full(d.peak_cash.value)} sub={`in ${d.peak_cash.label}`} />
        <Metric label="Minimum cash balance" icon={AlertTriangle} tint="bg-negative-soft text-negative" value={money.compact(Number(d.lowest_cash.value))} title={money.full(d.lowest_cash.value)} sub={`in ${d.lowest_cash.label}`} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel title="Cash Flow Forecast Trend" icon={LineChart} info="Inflows are cash received from customers; outflows are every payment, including capital spending, debt repaid and dividends. The model is annual.">
          <Chart labels={labels} height={260} format={money.compact} summary="Cash inflows, outflows, net cash flow and closing balance by year."
            series={[
              { name: 'Cash inflows', type: 'bar', color: SERIES_COLORS[0], values: ys.map((y) => Number(y.inflows)) },
              { name: 'Cash outflows', type: 'bar', color: SERIES_COLORS[2], values: ys.map((y) => Number(y.outflows)) },
              { name: 'Net cash flow', type: 'line', color: SERIES_COLORS[1], values: ys.map((y) => Number(y.net_cf)) },
              { name: 'Cash balance', type: 'line', color: CHART_TOKENS.inkMuted, dash: 'dashed', values: ys.map((y) => Number(y.closing_cash)) },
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
];
export const CASH_TABS: DashboardTab[] = [
  { id: 'overview', label: 'Overview', render: (view) => <CashOverview view={view} /> },
  { id: 'statements', label: 'Statements', render: (view) => <Statements view={view} /> },
];
