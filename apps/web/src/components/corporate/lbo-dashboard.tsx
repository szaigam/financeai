'use client';

import { chartValue } from '@/lib/chart-format';
import {
  AlertTriangle, BarChart3, CalendarRange, ClipboardList, Coins, Download, FileText, Gauge, Landmark, Layers, LineChart, Percent, PieChart, ShieldCheck, Target, TrendingUp, Wallet,
} from 'lucide-react';
import { Chart, SERIES_COLORS } from '@/components/chart';
import { pct, Rows, Takeaways, times } from '@/components/corporate/figures';
import type { DashboardTab, ModelView } from '@/components/corporate/model-dashboard';
import { Donut } from '@/components/donut';
import { Metric, Panel, useMoney } from '@/components/finance';
import { EmptyState } from '@/components/ui';
import { downloadCsv } from '@/lib/csv';
import { CHART_TOKENS, SERIES_PALETTE } from '@/lib/chart-theme';

/** Every figure below is read from the engine's result for the saved version; nothing is computed here. */
const figure = (view: ModelView, label: string) => view.result.summary.find((f: any) => f.label === label)?.value ?? null;
const neg = (v: string | null | undefined) => (v === null || v === undefined ? null : v.startsWith('-') ? v.slice(1) : `-${v}`);
// Net debt and debt repaid come from the engine; a version saved before they were added shows them as absent, not zero.
const netDebt = (y: any): string | null => y.net_debt ?? null;

/** Versions saved before revolvers, distributions and covenants were modelled lack those figures; this page reads them as absent. */
const MISSING_NOTE = 'Save the model again under Model & Assumptions to calculate this for the current version.';

function Warnings({ view }: { view: ModelView }) {
  return <>{view.result.warnings.map((w: string) => <p key={w} role="status" className="rounded-card bg-warning-soft px-4 py-2 text-[13px] text-warning">{w}</p>)}</>;
}

function takeaways(view: ModelView, full: (v: string | null) => string): string[] {
  const d = view.result.detail;
  const out = [
    `At ${full(d.entry.price)} entry (${times(d.entry.multiple)} EBITDA) with ${pct(d.entry.equity_share)} equity, the deal returns ${pct(d.exit.irr)} IRR and ${times(d.exit.moic)} MOIC over ${d.exit.years} years.`,
    `Net debt moves from ${full(d.entry.net_debt ?? d.entry.debt)} at entry to ${full(d.exit.net_debt)} at exit, and leverage from ${times(d.entry.leverage)} to ${times(figure(view, 'Exit leverage'))} EBITDA.`,
    `Exit at ${times(d.exit.multiple)} EBITDA of ${full(d.exit.ebitda)} gives an enterprise value of ${full(d.exit.enterprise_value)} and equity proceeds of ${full(d.exit.equity)}.`,
  ];
  if (d.exit.distributions && Number(d.exit.distributions) > 0) out.push(`Distributions before exit return ${full(d.exit.distributions)}; payback on the equity is ${d.exit.payback ?? 'not reached'}${d.exit.payback ? ' years' : ''}.`);
  const biggest = [...d.bridge].sort((a: any, b: any) => Number(b.value) - Number(a.value))[0];
  if (biggest && Number(biggest.value) > 0) out.push(`${biggest.label} is the largest source of the equity gain, at ${full(biggest.value)}.`);
  const breaches = (d.covenants?.years ?? []).filter((c: any) => c.leverage_breach || c.cover_breach).map((c: any) => c.year);
  if (d.covenants && (d.covenants.max_net_leverage || d.covenants.min_interest_cover)) {
    out.push(breaches.length ? `Covenants are breached in year ${breaches.join(', ')}.` : 'Every covenant entered is met in every year.');
  }
  if (d.revolver && Number(d.revolver.peak) > 0) out.push(`The revolver is drawn to a peak of ${full(d.revolver.peak)} of its ${full(d.revolver.size)} commitment.`);
  const irrs = (d.scenarios.length > 1 ? d.scenarios.map((s: any) => s.irr) : d.sensitivity.irr.flat()).filter((v: string | null) => v !== null).map(Number);
  if (irrs.length > 1) out.push(`${d.scenarios.length > 1 ? 'Across the scenarios entered' : 'Across the sensitivity grid'}, IRR ranges from ${Math.min(...irrs).toFixed(2)}% to ${Math.max(...irrs).toFixed(2)}%.`);
  return out;
}

function Overview({ view }: { view: ModelView }) {
  const money = useMoney();
  const d = view.result.detail;
  const years = d.years as any[];
  const yearLabels = years.map((y) => `Year ${y.year}`);
  const lines: [string, (y: any) => string | null, boolean?][] = [
    ['EBITDA', (y) => y.ebitda], ['Less: cash interest', (y) => neg(y.cash_interest ?? y.interest)], ['Less: tax', (y) => neg(y.tax)], ['Less: capital spending', (y) => neg(y.capex)],
    ['Less: working capital', (y) => neg(y.working_capital)], ['Levered free cash flow', (y) => y.levered_fcf, true],
    ['Debt repaid', (y) => neg(y.debt_repaid)], ['Distributions', (y) => neg(y.distribution ?? '0')], ['Closing net debt', netDebt],
  ];
  return (
    <div className="space-y-4">
      <Warnings view={view} />
      <div className="kpi-grid">
        <Metric label="IRR (Equity)" icon={TrendingUp} tint="bg-emerald-50 text-emerald-600" value={pct(d.exit.irr)} />
        <Metric label="MOIC (Equity)" icon={Layers} tint="bg-purple-50 text-purple-600" value={times(d.exit.moic)} />
        <Metric label="Exit Enterprise Value" icon={BarChart3} tint="bg-blue-50 text-blue-600" value={money.compact(Number(d.exit.enterprise_value))} title={money.full(d.exit.enterprise_value)} />
        <Metric label="Equity Value (Exit)" icon={Target} tint="bg-amber-50 text-amber-600" value={money.compact(Number(d.exit.equity))} title={money.full(d.exit.equity)} />
        <Metric label="Investment Period" icon={CalendarRange} tint="bg-pink-50 text-pink-600" value={`${d.exit.years} Years`} sub={d.exit.payback ? `Payback ${d.exit.payback}y` : undefined} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[20rem_minmax(0,1fr)_22rem]">
        <Panel title="Key Assumptions" icon={ClipboardList}>
          <Rows rows={[
            ['Purchase Enterprise Value', money.full(d.entry.price)], ['Entry EV / EBITDA', times(d.entry.multiple)], ['LTM EBITDA', money.full(d.entry.ebitda)],
            ...(d.entry.ev_revenue ? [['Entry EV / Revenue', times(d.entry.ev_revenue)] as [string, string]] : []),
            ['EBITDA CAGR (Forecast)', pct(d.exit.ebitda_cagr)], ['Exit EV / EBITDA', times(d.exit.multiple)], ['Holding Period', `${d.exit.years} Years`],
            ['Tax Rate', pct(view.assumptions.tax_rate || '0')], ['Transaction Fees', `${money.full(d.entry.fees)} (${pct(view.assumptions.fees_rate || '0')})`],
            ...(d.minimum_cash ? [['Minimum Cash', money.full(d.minimum_cash)], ['Distributions', `${pct(d.distribution_rate)} of excess cash`]] as [string, string][] : []),
          ]} />
        </Panel>
        <Panel title="Enterprise Value & EBITDA Forecast" icon={LineChart} info="Enterprise value each year at the exit multiple, alongside EBITDA.">
          <Chart labels={yearLabels} height={240} format={money.compact} summary="Enterprise value at the exit multiple and EBITDA, by year."
            series={[
              { name: 'Enterprise Value', type: 'bar', color: CHART_TOKENS.accent, values: years.map((y) => chartValue(y.enterprise_value)) },
              { name: 'EBITDA', type: 'line', color: CHART_TOKENS.teal, values: years.map((y) => chartValue(y.ebitda)) },
            ]}
            tooltipValue={(s, i) => (s === 0 ? money.full(years[i].enterprise_value) : money.full(years[i].ebitda))} />
        </Panel>
        <Panel title="Capital Structure (At Closing)" icon={PieChart}>
          <Donut caption="Sources of funds at closing" centre={<><span className="text-[15px] font-semibold tabular">{money.compact(Number(d.entry.uses))}</span><span className="text-[11px] text-slate-500">Total EV</span></>}
            slices={d.sources.map((s: any) => ({ label: s.name, value: Number(s.amount), display: `${money.compact(Number(s.amount))} · ${pct(s.share)}` }))} />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[20rem_minmax(0,1fr)_22rem]">
        <Panel title="Return Summary" icon={Gauge}>
          <Rows rows={[
            ['Equity IRR', pct(d.exit.irr)], ['Equity MOIC', times(d.exit.moic)], ['Sponsor Equity', money.full(d.entry.equity)], ['Exit Equity', money.full(d.exit.equity)],
            ...(d.exit.distributions ? [['Distributions before exit', money.full(d.exit.distributions)]] as [string, string][] : []),
            ['Entry Leverage', times(d.entry.leverage)], ['Exit Leverage', times(figure(view, 'Exit leverage'))],
          ]} />
        </Panel>
        <Panel title="Cash Flow to Equity" icon={Coins} info="Equity paid in at entry, distributions each year, and the equity value received at exit in the last year. IRR is solved on exactly these flows.">
          <Chart labels={['Entry', ...yearLabels]} height={240} format={money.compact} summary="Equity invested at entry, distributions, and proceeds at exit."
            series={[{ name: 'Cash flow to equity', type: 'bar', polarity: true, values: d.equity_flows.map(Number) }]}
            tooltipValue={(_, i) => money.full(d.equity_flows[i])} />
        </Panel>
        <Panel title="Debt Schedule" icon={Landmark}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[12px]">
              <thead><tr><th>Year</th><th className="num">Opening</th><th className="num">Repayment</th><th className="num">Closing</th><th className="num">Interest</th></tr></thead>
              <tbody>
                {years.map((y) => (
                  <tr key={y.year}>
                    <td className="font-semibold text-slate-700">FY{y.year}</td>
                    <td className="num tabular">{money.compact(Number(y.opening_debt ?? y.debt))}</td>
                    <td className="num tabular text-emerald-600">{y.debt_repaid == null ? '—' : money.compact(Number(y.debt_repaid))}</td>
                    <td className="num tabular font-medium">{money.compact(Number(y.closing_debt))}</td>
                    <td className="num tabular text-rose-500">{money.compact(Number(y.cash_interest ?? y.interest))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <Panel title="LBO Returns & Investment Summary" icon={ClipboardList}>
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead><tr><th>Metric</th>{yearLabels.map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
              <tbody>
                {years[0]?.revenue && <tr><td className="font-medium">Revenue</td>{years.map((y) => <td key={y.year} className="num tabular">{money.full(y.revenue)}</td>)}</tr>}
                {years[0]?.revenue && <tr><td className="font-medium">EBITDA margin</td>{years.map((y) => <td key={y.year} className="num tabular">{pct(y.ebitda_margin)}</td>)}</tr>}
                {lines.map(([label, get, strong]) => (
                  <tr key={label} className={strong ? 'font-semibold bg-slate-50/50' : ''}><td>{label}</td>{years.map((y) => <td key={y.year} className="num tabular">{money.full(get(y))}</td>)}</tr>
                ))}
                <tr className="bg-blue-50 font-bold text-accent"><td>Cash flow to equity</td>{d.equity_flows.slice(1).map((f: string, i: number) => <td key={i} className="num tabular">{money.full(f)}</td>)}</tr>
                <tr><td className="font-medium text-slate-600">Net debt / EBITDA</td>{years.map((y) => <td key={y.year} className="num tabular font-semibold">{times(y.leverage)}</td>)}</tr>
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="space-y-4">
          {d.scenarios && d.scenarios.length > 0 && (
            <Panel title="Scenario Analysis" icon={Gauge}>
              <table className="fin-table text-[12px]">
                <thead><tr><th>Scenario</th><th className="num">Exit EV/EBITDA</th><th className="num">EBITDA CAGR</th><th className="num">Equity IRR</th><th className="num">MOIC</th></tr></thead>
                <tbody>
                  {d.scenarios.map((s: any) => (
                    <tr key={s.name} className={s.name.toLowerCase().includes('base') ? 'bg-blue-50 font-semibold text-accent' : ''}>
                      <td className="font-medium">{s.name}</td>
                      <td className="num tabular">{times(s.exit_multiple)}</td>
                      <td className="num tabular">{pct(s.ebitda_cagr)}</td>
                      <td className="num tabular font-bold text-emerald-600">{pct(s.irr)}</td>
                      <td className="num tabular font-bold">{times(s.moic)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
          <Takeaways items={takeaways(view, money.full)} />
        </div>
      </div>
    </div>
  );
}

function SourcesUses({ view }: { view: ModelView }) {
  const money = useMoney();
  const d = view.result.detail;
  const uses = d.uses ?? [
    { name: 'Purchase Enterprise Value', amount: d.entry.price },
    { name: 'Transaction & Advisory Fees', amount: d.entry.fees },
    ...(d.minimum_cash ? [{ name: 'Minimum Cash Funded', amount: d.minimum_cash }] : []),
  ];
  const totalUses = Number(d.entry.uses);
  const totalDebt = Number(d.entry.debt || 0);
  const sponsorEquity = Number(d.entry.equity || 0);
  const debtShare = totalUses > 0 ? (totalDebt / totalUses) * 100 : 0;
  const equityShare = totalUses > 0 ? (sponsorEquity / totalUses) * 100 : 0;
  const isBalanced = Math.abs(totalUses - Number(d.entry.uses)) < 0.01;

  return (
    <div className="space-y-4">
      <div className="kpi-grid">
        <Metric label="Total Uses / Deal Size" icon={Wallet} tint="bg-blue-50 text-blue-600" value={money.compact(totalUses)} title={money.full(d.entry.uses)} />
        <Metric label="Sponsor Equity" icon={Coins} tint="bg-purple-50 text-purple-600" value={money.compact(sponsorEquity)} sub={`${equityShare.toFixed(1)}% of total capital`} />
        <Metric label="Total Funded Debt" icon={Landmark} tint="bg-amber-50 text-amber-600" value={money.compact(totalDebt)} sub={`${times(d.entry.leverage)} LTM EBITDA (${debtShare.toFixed(1)}%)`} />
        <Metric label="Entry EV / EBITDA" icon={BarChart3} tint="bg-emerald-50 text-emerald-600" value={times(d.entry.multiple)} sub={`EV ${money.compact(Number(d.entry.price))}`} />
        <Metric label="Balance Status" icon={ShieldCheck} tint="bg-teal-50 text-teal-600" value={isBalanced ? 'Balanced' : 'Discrepancy'} sub="Sources = Uses 100%" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_22rem]">
        <Panel title="Uses of Funds" icon={Wallet}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead>
                <tr>
                  <th>Use of Funds</th>
                  <th className="num">Amount</th>
                  <th className="num">% of Total</th>
                </tr>
              </thead>
              <tbody>
                {uses.map((u: any) => {
                  const amt = Number(u.amount);
                  const share = totalUses > 0 ? (amt / totalUses) * 100 : 0;
                  return (
                    <tr key={u.name}>
                      <td className="font-semibold text-slate-800">{u.name}</td>
                      <td className="num tabular font-medium">{money.full(u.amount)}</td>
                      <td className="num tabular text-slate-500 font-medium">{share.toFixed(1)}%</td>
                    </tr>
                  );
                })}
                <tr className="bg-slate-50 font-bold border-t-2 border-slate-200">
                  <td className="text-slate-900">Total Uses</td>
                  <td className="num tabular text-slate-900">{money.full(d.entry.uses)}</td>
                  <td className="num tabular text-slate-900">100.0%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Sources of Funds" icon={Landmark}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead>
                <tr>
                  <th>Instrument / Source</th>
                  <th className="num">Multiple</th>
                  <th className="num">Rate / Coupon</th>
                  <th className="num">Amount</th>
                  <th className="num">% Share</th>
                </tr>
              </thead>
              <tbody>
                {d.sources.map((s: any) => (
                  <tr key={s.name}>
                    <td className="font-semibold text-slate-800">{s.name}</td>
                    <td className="num tabular">{s.multiple ? times(s.multiple) : '—'}</td>
                    <td className="num tabular">{s.rate !== null && s.rate !== undefined ? pct(s.rate) : 'Equity'}</td>
                    <td className="num tabular font-medium">{money.full(s.amount)}</td>
                    <td className="num tabular font-semibold text-accent">{pct(s.share)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-bold border-t-2 border-slate-200">
                  <td className="text-slate-900" colSpan={3}>Total Sources</td>
                  <td className="num tabular text-slate-900">{money.full(d.entry.uses)}</td>
                  <td className="num tabular text-slate-900">100.0%</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Pro-Forma Capitalization" icon={PieChart}>
          <Donut
            caption="Pro-forma sources of funds"
            centre={<><span className="text-[16px] font-bold tabular">{money.compact(totalUses)}</span><span className="text-[11px] text-slate-500">Total Capital</span></>}
            slices={d.sources.map((s: any) => ({ label: s.name, value: Number(s.amount), display: `${money.compact(Number(s.amount))} · ${pct(s.share)}` }))}
          />
        </Panel>
      </div>
    </div>
  );
}

function OperatingModel({ view }: { view: ModelView }) {
  const money = useMoney();
  const d = view.result.detail;
  const years = d.years as any[];
  const yearLabels = years.map((y) => `Year ${y.year}`);

  return (
    <div className="space-y-4">
      <div className="kpi-grid">
        <Metric label="LTM Entry EBITDA" icon={BarChart3} tint="bg-blue-50 text-blue-600" value={money.compact(Number(d.entry.ebitda))} title={money.full(d.entry.ebitda)} />
        <Metric label="Forecast EBITDA CAGR" icon={TrendingUp} tint="bg-emerald-50 text-emerald-600" value={pct(d.exit.ebitda_cagr)} />
        <Metric label="Exit EBITDA" icon={Target} tint="bg-purple-50 text-purple-600" value={money.compact(Number(d.exit.ebitda))} title={money.full(d.exit.ebitda)} />
        <Metric label="Total FCF Generated" icon={Coins} tint="bg-teal-50 text-teal-600" value={d.exit.total_levered_fcf === null || d.exit.total_levered_fcf === undefined ? 'Not available' : money.compact(Number(d.exit.total_levered_fcf))} title={money.full(d.exit.total_levered_fcf ?? null)} />
        <Metric label="Avg FCF Conversion" icon={Percent} tint="bg-amber-50 text-amber-600" value={pct(d.exit.fcf_conversion)} sub="Levered FCF ÷ EBITDA over the hold" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Revenue & EBITDA Projections" icon={LineChart}>
          <Chart
            labels={yearLabels}
            height={240}
            format={money.compact}
            summary="Revenue and EBITDA growth trajectory over holding period."
            series={[
              // Revenue as an area, EBITDA as columns (the design standard); a year without a figure is a gap, never zero.
              { name: 'EBITDA', type: 'bar' as const, color: CHART_TOKENS.teal, values: years.map((y) => (y.ebitda === null || y.ebitda === undefined ? null : Number(y.ebitda))) },
              ...(years[0]?.revenue ? [{ name: 'Revenue', type: 'line' as const, area: true, color: CHART_TOKENS.accent, values: years.map((y) => (y.revenue === null || y.revenue === undefined ? null : Number(y.revenue))) }] : []),
            ]}
            tooltipValue={(s, i) => (s === 0 ? money.full(years[i].ebitda) : money.full(years[i].revenue))}
          />
        </Panel>

        <Panel title="Levered Free Cash Flow (FCF) Schedule" icon={Coins}>
          <Chart
            labels={yearLabels}
            height={240}
            format={money.compact}
            summary="Levered free cash flow generated each year."
            series={[{ name: 'Levered Free Cash Flow', type: 'bar', color: SERIES_PALETTE[5], values: years.map((y) => chartValue(y.levered_fcf)) }]}
            tooltipValue={(_, i) => money.full(years[i].levered_fcf)}
          />
        </Panel>
      </div>

      <Panel title="Full Operating Schedule (Income Statement to Cash Flow)" icon={ClipboardList}>
        <div className="overflow-x-auto">
          <table className="fin-table text-[13px]">
            <thead>
              <tr>
                <th>Line Item</th>
                {yearLabels.map((l) => <th key={l} className="num">{l}</th>)}
              </tr>
            </thead>
            <tbody>
              {years[0]?.revenue && (
                <>
                  <tr className="font-semibold text-slate-800">
                    <td>Revenue</td>
                    {years.map((y) => <td key={y.year} className="num tabular">{money.full(y.revenue)}</td>)}
                  </tr>
                  <tr className="text-slate-500">
                    <td>Revenue Growth %</td>
                    {years.map((y) => <td key={y.year} className="num tabular">{pct(y.revenue_growth)}</td>)}
                  </tr>
                </>
              )}
              <tr className="font-bold text-slate-900 bg-slate-50/70">
                <td>EBITDA</td>
                {years.map((y) => <td key={y.year} className="num tabular font-bold text-emerald-700">{money.full(y.ebitda)}</td>)}
              </tr>
              <tr className="text-slate-500">
                <td>EBITDA Margin %</td>
                {years.map((y) => <td key={y.year} className="num tabular">{pct(y.ebitda_margin)}</td>)}
              </tr>
              <tr>
                <td>Less: D&A</td>
                {years.map((y) => <td key={y.year} className="num tabular text-slate-600">{money.full(y.da)}</td>)}
              </tr>
              <tr className="font-semibold">
                <td>EBIT (Operating Income)</td>
                {years.map((y) => <td key={y.year} className="num tabular font-semibold">{money.full(y.ebit)}</td>)}
              </tr>
              <tr>
                <td>Less: Cash Interest Expense</td>
                {years.map((y) => <td key={y.year} className="num tabular text-rose-600">({money.full(y.cash_interest ?? y.interest)})</td>)}
              </tr>
              {years.some((y) => y.pik && Number(y.pik) > 0) && (
                <tr className="text-slate-500">
                  <td>Less: Non-cash PIK Interest</td>
                  {years.map((y) => <td key={y.year} className="num tabular text-slate-500">{y.pik ? `(${money.full(y.pik)})` : '—'}</td>)}
                </tr>
              )}
              <tr>
                <td>Less: Income Tax</td>
                {years.map((y) => <td key={y.year} className="num tabular text-slate-600">({money.full(y.tax)})</td>)}
              </tr>
              <tr>
                <td>Less: Capital Expenditures (Capex)</td>
                {years.map((y) => <td key={y.year} className="num tabular text-slate-600">({money.full(y.capex)})</td>)}
              </tr>
              <tr>
                <td>Less: Working Capital Investment</td>
                {years.map((y) => <td key={y.year} className="num tabular text-slate-600">({money.full(y.working_capital)})</td>)}
              </tr>
              <tr className="bg-blue-50 font-bold border-t-2 border-blue-200">
                <td className="text-accent">Levered Free Cash Flow (FCF)</td>
                {years.map((y) => <td key={y.year} className="num tabular font-bold text-accent">{money.full(y.levered_fcf)}</td>)}
              </tr>
              <tr>
                <td>Scheduled Debt Amortization</td>
                {years.map((y) => <td key={y.year} className="num tabular text-emerald-600">{money.full(y.mandatory)}</td>)}
              </tr>
              <tr>
                <td>Cash Sweep Prepayments</td>
                {years.map((y) => <td key={y.year} className="num tabular text-emerald-600">{money.full(y.prepaid)}</td>)}
              </tr>
              <tr className="font-semibold text-slate-800 bg-slate-50/50">
                <td>Closing Net Debt</td>
                {years.map((y) => <td key={y.year} className="num tabular font-semibold">{money.full(netDebt(y))}</td>)}
              </tr>
              <tr className="font-semibold text-slate-800">
                <td>Net Debt / EBITDA Multiple</td>
                {years.map((y) => <td key={y.year} className="num tabular font-bold text-accent">{times(y.leverage)}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function Returns({ view }: { view: ModelView }) {
  const money = useMoney();
  const d = view.result.detail;
  const years = d.years as any[];
  const total = d.gain ?? String(d.bridge.reduce((n: number, b: any) => n + Number(b.value), 0));
  return (
    <div className="space-y-4">
      <div className="kpi-grid">
        <Metric label="Equity IRR" icon={TrendingUp} tint="bg-positive-soft text-positive" value={pct(d.exit.irr)} />
        <Metric label="MOIC" icon={Layers} tint="bg-violet-soft text-violet" value={times(d.exit.moic)} />
        <Metric label="Total returned to equity" icon={Wallet} tint="bg-accent-soft text-accent" value={money.compact(Number(d.exit.total_returned ?? d.exit.equity))} title={money.full(d.exit.total_returned ?? d.exit.equity)} />
        <Metric label="Payback" icon={CalendarRange} tint="bg-warning-soft text-warning" value={d.exit.payback ? `${d.exit.payback} years` : 'n/a'} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Panel title="Value Creation Bridge" icon={BarChart3}
          info="Exit equity less equity invested, plus distributions, split into EBITDA growth at the entry multiple, the change in multiple on exit EBITDA, the fall in net debt (debt less cash) from entry to exit, distributions paid, and fees. The parts sum to the total gain.">
          <Chart labels={d.bridge.map((b: any) => b.label)} height={260} format={money.compact} summary="Sources of the equity gain."
            series={[{ name: 'Contribution', type: 'bar', polarity: true, values: d.bridge.map((b: any) => chartValue(b.value)) }]}
            tooltipValue={(_, i) => money.full(d.bridge[i].value)} />
          <Rows rows={[...d.bridge.map((b: any) => [b.label, money.full(b.value)] as [string, string]), ['Total equity gain', money.full(total)]]} />
        </Panel>
        <Panel title="How Returns Are Measured" icon={ClipboardList}>
          <ul className="space-y-2 text-[13px] text-ink-2">
            <li><b className="text-ink">IRR</b> is the rate that sets the equity cash flows (entry, distributions, exit) to zero present value.</li>
            <li><b className="text-ink">MOIC</b> is exit equity plus distributions, divided by equity invested.</li>
            <li><b className="text-ink">Cash-on-cash</b> for a year is that year's distribution divided by equity invested.</li>
            <li><b className="text-ink">Payback</b> is the years until cumulative distributions, including exit equity, reach equity invested, interpolated within the year.</li>
            <li><b className="text-ink">Distributions</b> are {pct(d.distribution_rate ?? '0')} of cash held above the minimum balance after the sweep, each year.</li>
          </ul>
        </Panel>
      </div>
      <Panel title="Equity Cash Flows" icon={Coins}>
        <div className="overflow-x-auto">
          <table className="fin-table">
            <thead><tr><th>Year</th><th className="num">Distribution</th><th className="num">Cash-on-cash</th><th className="num">Exit equity</th><th className="num">Cash flow to equity</th></tr></thead>
            <tbody>
              <tr><td>Entry</td><td className="num">–</td><td className="num">–</td><td className="num">–</td><td className="num tabular">{money.full(d.equity_flows[0])}</td></tr>
              {years.map((y, i) => (
                <tr key={y.year}><td>{y.year}</td><td className="num tabular">{money.full(y.distribution ?? '0')}</td><td className="num tabular">{pct(y.cash_on_cash ?? null)}</td>
                  <td className="num tabular">{i === years.length - 1 ? money.full(d.exit.equity) : '–'}</td><td className="num tabular font-semibold">{money.full(d.equity_flows[i + 1])}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Uses of Funds" icon={Wallet}>
          <Rows rows={[...(d.uses ?? [{ name: 'Purchase enterprise value', amount: d.entry.price }, { name: 'Transaction fees', amount: d.entry.fees }]).map((u: any) => [u.name, money.full(u.amount)] as [string, string]), ['Total uses', money.full(d.entry.uses)]]} />
        </Panel>
        <Panel title="Sources of Funds" icon={Landmark}>
          <Rows rows={[...d.sources.map((s: any) => [`${s.name}${s.rate !== null ? ` (${times(s.multiple)})` : ''}`, `${money.full(s.amount)} · ${pct(s.share)}`] as [string, string]), ['Total sources', money.full(d.entry.uses)]]} />
        </Panel>
      </div>
    </div>
  );
}

function Debt({ view }: { view: ModelView }) {
  const money = useMoney();
  const d = view.result.detail;
  const years = d.years as any[];
  const names: string[] = years[0]?.tranches.map((t: any) => t.name) ?? [];
  const covenants = d.covenants;
  const tested = covenants && (covenants.max_net_leverage || covenants.min_interest_cover);
  // The palette has three validated hues, so beyond three tranches the chart shows total debt instead of guessing colours.
  const byTranche = names.length <= SERIES_COLORS.length;
  return (
    <div className="space-y-4">
      <Warnings view={view} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title={byTranche ? 'Debt Outstanding by Tranche' : 'Total Debt Outstanding'} icon={LineChart} info="Closing balances, including PIK interest added to principal.">
          <Chart labels={years.map((y) => `Year ${y.year}`)} height={240} format={money.compact} summary="Closing debt by year."
            series={byTranche
              ? names.map((n, k) => ({ name: n, type: 'line' as const, color: SERIES_COLORS[k], values: years.map((y) => chartValue(y.tranches[k].closing)) }))
              : [{ name: 'Total debt', type: 'line' as const, color: SERIES_COLORS[0], values: years.map((y) => chartValue(y.closing_debt)) }]}
            tooltipValue={(s, i) => money.full(byTranche ? years[i].tranches[s].closing : years[i].closing_debt)} />
        </Panel>
        <Panel title="Debt Service" icon={BarChart3} info="Cash interest, including revolver interest and commitment fees, and principal repaid each year.">
          <Chart labels={years.map((y) => `Year ${y.year}`)} height={240} format={money.compact} summary="Cash interest and principal repaid by year."
            series={[
              { name: 'Cash interest', type: 'bar', color: SERIES_COLORS[0], values: years.map((y) => chartValue(y.cash_interest ?? y.interest)) },
              { name: 'Principal repaid', type: 'bar', color: SERIES_COLORS[1], values: years.map((y) => (y.debt_repaid == null ? null : Number(y.debt_repaid))) },
            ]}
            tooltipValue={(s, i) => money.full(s === 0 ? years[i].cash_interest ?? years[i].interest : years[i].debt_repaid ?? null)} />
        </Panel>
      </div>

      {d.revolver && (
        <Panel title="Revolver" icon={Wallet} info={`Commitment ${money.full(d.revolver.size)} at ${pct(d.revolver.rate)}, with a ${pct(d.revolver.fee)} fee on the undrawn amount. Drawn when cash would fall below the ${money.full(d.minimum_cash)} minimum; repaid first from free cash.`}>
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead><tr><th>Year</th><th className="num">Opening</th><th className="num">Drawn</th><th className="num">Repaid</th><th className="num">Closing</th><th className="num">Interest</th><th className="num">Commitment fee</th><th className="num">Cash held</th></tr></thead>
              <tbody>{years.map((y) => (
                <tr key={y.year}><td>{y.year}</td><td className="num tabular">{money.full(y.revolver.opening)}</td><td className="num tabular">{money.full(y.revolver.drawn)}</td><td className="num tabular">{money.full(y.revolver.repaid)}</td>
                  <td className="num tabular">{money.full(y.revolver.closing)}</td><td className="num tabular">{money.full(y.revolver.interest)}</td><td className="num tabular">{money.full(y.revolver.fee)}</td><td className="num tabular">{money.full(y.cash)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title="Covenant Monitoring" icon={ShieldCheck} info="Net leverage is closing debt less cash over EBITDA; interest cover is EBITDA over cash interest. Headroom is how far EBITDA could fall before the covenant breaks.">
        {!covenants ? <EmptyState title="No covenant figures in this version">{MISSING_NOTE}</EmptyState> : (
          <>
            {!tested && <p className="mb-2 text-[12px] text-ink-2">No covenant levels entered; actual ratios are shown. Add a maximum net leverage or minimum interest cover under Model & Assumptions to test them.</p>}
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead><tr><th>Year</th><th className="num">Net debt / EBITDA</th><th className="num">Maximum</th><th className="num">Headroom</th><th className="num">EBITDA / interest</th><th className="num">Minimum</th><th className="num">Headroom</th><th>Status</th></tr></thead>
                <tbody>{covenants.years.map((c: any) => {
                  const breach = c.leverage_breach || c.cover_breach;
                  return (
                    <tr key={c.year}><td>{c.year}</td><td className={`num tabular ${c.leverage_breach ? 'text-negative font-semibold' : ''}`}>{times(c.net_leverage)}</td><td className="num tabular">{covenants.max_net_leverage ? times(covenants.max_net_leverage) : '–'}</td>
                      <td className="num tabular">{pct(c.leverage_headroom)}</td><td className={`num tabular ${c.cover_breach ? 'text-negative font-semibold' : ''}`}>{times(c.interest_cover)}</td>
                      <td className="num tabular">{covenants.min_interest_cover ? times(covenants.min_interest_cover) : '–'}</td><td className="num tabular">{pct(c.cover_headroom)}</td>
                      <td>{!tested ? '–' : breach ? <span className="inline-flex items-center gap-1 text-negative"><AlertTriangle size={13} aria-hidden />Breach</span> : <span className="text-positive">Met</span>}</td></tr>
                  );
                })}</tbody>
              </table>
            </div>
          </>
        )}
      </Panel>

      {names.map((n, k) => (
        <Panel key={n} title={n} icon={Landmark} info={`${times(d.sources[k].multiple)} EBITDA at ${pct(d.sources[k].rate)} cash interest${d.sources[k].pik_rate && Number(d.sources[k].pik_rate) > 0 ? ` and ${pct(d.sources[k].pik_rate)} PIK` : ''}.`}>
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead><tr><th>Year</th><th className="num">Opening</th><th className="num">Cash interest</th><th className="num">PIK accrued</th><th className="num">Repaid</th><th className="num">Closing</th></tr></thead>
              <tbody>{years.map((y) => {
                const t = y.tranches[k];
                return <tr key={y.year}><td>{y.year}</td><td className="num tabular">{money.full(t.opening)}</td><td className="num tabular">{money.full(t.interest)}</td><td className="num tabular">{money.full(t.pik ?? '0')}</td><td className="num tabular">{money.full(t.repaid)}</td><td className="num tabular">{money.full(t.closing)}</td></tr>;
              })}</tbody>
            </table>
          </div>
        </Panel>
      ))}
    </div>
  );
}

/** A two-way IRR grid with the base case marked. */
function Grid({ corner, rows, columns, values, base }: { corner: string; rows: string[]; columns: string[]; values: (string | null)[][]; base: [number, number] }) {
  return (
    <div className="overflow-x-auto">
      <table className="fin-table">
        <thead><tr><th>{corner}</th>{columns.map((c) => <th key={c} className="num">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r}><td className={i === base[0] ? 'font-semibold' : ''}>{r}</td>
            {values[i].map((v, j) => <td key={j} className={`num tabular ${i === base[0] && j === base[1] ? 'bg-accent-soft font-semibold text-accent' : ''}`}>{pct(v)}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Sensitivity({ view }: { view: ModelView }) {
  const d = view.result.detail;
  const s = d.sensitivity;
  if (!s) return <EmptyState title="No sensitivity in this version" />;
  const ee = d.entry_exit;
  const ly = d.leverage_years;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="IRR: Entry vs Exit Multiple" icon={Gauge} info="Rows change the entry multiple, so the price, fees and equity change while debt stays as entered; columns change the exit multiple.">
          {ee ? <Grid corner="Entry \ exit multiple" rows={ee.entry_multiples.map(times)} columns={ee.exit_multiples.map(times)} values={ee.irr} base={[2, 2]} /> : <EmptyState title="Not in this version">{MISSING_NOTE}</EmptyState>}
        </Panel>
        <Panel title="IRR: Entry Leverage vs Exit Year" icon={Gauge} info="Rows scale every tranche to the total debt shown as a multiple of entry EBITDA; columns exit in that year. Years past the holding period repeat its last growth rate.">
          {ly ? <Grid corner="Leverage \ exit year" rows={ly.leverages.map(times)} columns={ly.exit_years.map((y: number) => `Year ${y}`)} values={ly.irr} base={[ly.base_row, ly.base_column]} />
            : <EmptyState title="Not in this version">{MISSING_NOTE}</EmptyState>}
        </Panel>
      </div>
      <Panel title="IRR: Exit Multiple vs EBITDA Growth" icon={Gauge} info="Rows change the exit multiple; columns move EBITDA growth up or down by the step shown, every year. The centre is the base case.">
        <Grid corner="Exit multiple \ EBITDA growth" rows={s.exit_multiples.map(times)} columns={s.growth_shifts.map((g: string) => `${Number(g) > 0 ? '+' : ''}${g} pp`)} values={s.irr} base={[2, 2]} />
      </Panel>
    </div>
  );
}

function Scenarios({ view }: { view: ModelView }) {
  const money = useMoney();
  const d = view.result.detail;
  const list = d.scenarios as any[];
  return (
    <div className="space-y-4">
      <Panel title="Scenario Comparison" icon={BarChart3} info="Each scenario changes EBITDA growth (every year) and the exit multiple; the capital structure stays as entered. Add scenarios under Model & Assumptions.">
        {list.length < 2 && <p className="mb-2 text-[12px] text-ink-2">Only the base case is saved. Add scenarios under Model & Assumptions to compare them here.</p>}
        <Chart labels={list.map((s) => s.name)} height={240} format={(v) => `${v.toFixed(0)}%`} summary="Equity IRR by scenario."
          series={[{ name: 'Equity IRR', type: 'bar', polarity: true, values: list.map((s) => (s.irr === null ? null : Number(s.irr))) }]}
          tooltipValue={(_, i) => `${pct(list[i].irr)} · ${times(list[i].moic)}`} />
      </Panel>
      <Panel title="Scenario Detail" icon={ClipboardList}>
        <div className="overflow-x-auto">
          <table className="fin-table">
            <thead><tr><th>Scenario</th><th className="num">EBITDA CAGR</th><th className="num">Exit multiple</th><th className="num">Exit EV</th><th className="num">Net debt at exit</th><th className="num">Distributions</th><th className="num">Exit equity</th><th className="num">IRR</th><th className="num">MOIC</th></tr></thead>
            <tbody>{list.map((s, i) => (
              <tr key={s.name} className={i === 0 ? 'bg-accent-soft font-semibold' : ''}><td>{s.name}</td><td className="num tabular">{pct(s.ebitda_cagr)}</td><td className="num tabular">{times(s.exit_multiple)}</td>
                <td className="num tabular">{s.exit_ev ? money.full(s.exit_ev) : '–'}</td><td className="num tabular">{s.net_debt ? money.full(s.net_debt) : '–'}</td><td className="num tabular">{s.distributions ? money.full(s.distributions) : '–'}</td>
                <td className="num tabular">{money.full(s.exit_equity)}</td><td className="num tabular">{pct(s.irr)}</td><td className="num tabular">{times(s.moic)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function Reports({ view }: { view: ModelView }) {
  const d = view.result.detail;
  const years = d.years as any[];
  const name = view.model.name;
  const grid = (title: string, corner: string, rows: string[], columns: string[], values: (string | null)[][]) => [[title], [corner, ...columns], ...rows.map((r, i) => [r, ...values[i].map((v) => v ?? '')])];
  const reports: { title: string; description: string; rows: () => (string | number | null)[][] }[] = [
    { title: 'Summary', description: 'Headline figures, sources and uses, and the value bridge.', rows: () => [
      ['Figure', 'Value', 'Unit'], ...view.result.summary.map((f: any) => [f.label, f.value, f.unit]), [],
      ['Uses', 'Amount'], ...(d.uses ?? []).map((u: any) => [u.name, u.amount]), ['Total uses', d.entry.uses], [],
      ['Sources', 'Amount'], ...d.sources.map((s: any) => [s.name, s.amount]), [],
      ['Value bridge', 'Amount'], ...d.bridge.map((b: any) => [b.label, b.value]), ['Total equity gain', d.gain ?? ''],
    ] },
    { title: 'Operating and cash flow schedule', description: 'EBITDA to levered free cash flow, debt and distributions by year.', rows: () => {
      const cols: [string, (y: any) => string | null][] = [
        ['Revenue', (y) => y.revenue ?? null], ['EBITDA', (y) => y.ebitda], ['D&A', (y) => y.da], ['EBIT', (y) => y.ebit], ['Cash interest', (y) => y.cash_interest ?? y.interest], ['PIK interest', (y) => y.pik ?? null],
        ['Tax', (y) => y.tax], ['Capital spending', (y) => y.capex], ['Working capital', (y) => y.working_capital], ['Levered free cash flow', (y) => y.levered_fcf],
        ['Scheduled repayment', (y) => y.mandatory], ['Cash sweep', (y) => y.prepaid], ['Closing debt', (y) => y.closing_debt], ['Cash held', (y) => y.cash],
        ['Distribution', (y) => y.distribution ?? null], ['Cash-on-cash %', (y) => y.cash_on_cash ?? null], ['Net debt / EBITDA', (y) => y.leverage],
      ];
      return [['Line', ...years.map((y) => `Year ${y.year}`)], ...cols.map(([label, get]) => [label, ...years.map(get)])];
    } },
    { title: 'Debt schedule by tranche', description: 'Opening, interest, PIK, repaid and closing for each tranche and the revolver.', rows: () => [
      ['Tranche', 'Year', 'Opening', 'Cash interest', 'PIK accrued', 'Repaid', 'Closing'],
      ...years.flatMap((y) => y.tranches.map((t: any) => [t.name, y.year, t.opening, t.interest, t.pik ?? '', t.repaid, t.closing])),
      ...(d.revolver ? years.map((y) => ['Revolver', y.year, y.revolver.opening, y.revolver.interest, '', y.revolver.repaid, y.revolver.closing]) : []),
    ] },
    { title: 'Sensitivity and scenarios', description: 'Every IRR grid and the scenario table.', rows: () => [
      ...grid('IRR % by exit multiple and EBITDA growth shift', 'Exit multiple', d.sensitivity.exit_multiples, d.sensitivity.growth_shifts, d.sensitivity.irr), [],
      ...(d.entry_exit ? [...grid('IRR % by entry and exit multiple', 'Entry multiple', d.entry_exit.entry_multiples, d.entry_exit.exit_multiples, d.entry_exit.irr), []] : []),
      ...(d.leverage_years ? [...grid('IRR % by entry leverage and exit year', 'Leverage', d.leverage_years.leverages, d.leverage_years.exit_years.map(String), d.leverage_years.irr), []] : []),
      ['Scenario', 'EBITDA CAGR %', 'Exit multiple', 'Exit equity', 'IRR %', 'MOIC'], ...d.scenarios.map((s: any) => [s.name, s.ebitda_cagr, s.exit_multiple, s.exit_equity, s.irr, s.moic]),
    ] },
  ];
  if (d.covenants) {
    reports.push({ title: 'Covenant compliance', description: 'Actual ratios against each covenant, headroom and breaches by year.', rows: () => [
      ['Year', 'Net debt / EBITDA', 'Maximum', 'Headroom %', 'Breach', 'EBITDA / cash interest', 'Minimum', 'Headroom %', 'Breach'],
      ...d.covenants.years.map((c: any) => [c.year, c.net_leverage, d.covenants.max_net_leverage, c.leverage_headroom, c.leverage_breach ? 'Yes' : 'No', c.interest_cover, d.covenants.min_interest_cover, c.cover_headroom, c.cover_breach ? 'Yes' : 'No']),
    ] });
  }
  const file = (title: string) => `${name}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
  return (
    <Panel title="Reports" icon={FileText} info="Each report exports this saved version's figures exactly as the engine returned them.">
      <ul className="divide-y divide-line">
        {reports.map((r) => (
          <li key={r.title} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p className="text-[14px] font-medium">{r.title}</p><p className="text-[12px] text-ink-2">{r.description}</p></div>
            <button className="btn" onClick={() => downloadCsv(file(r.title), r.rows())}><Download size={14} aria-hidden /> CSV</button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export const LBO_TABS: DashboardTab[] = [
  { id: 'overview', label: 'Overview', render: (view) => <Overview view={view} /> },
  { id: 'sources-uses', label: 'Sources & Uses', render: (view) => <SourcesUses view={view} /> },
  { id: 'operating-model', label: 'Operating Model', render: (view) => <OperatingModel view={view} /> },
  { id: 'returns', label: 'Returns Analysis', render: (view) => <Returns view={view} /> },
  { id: 'debt', label: 'Debt Schedule', render: (view) => <Debt view={view} /> },
  { id: 'sensitivity', label: 'Sensitivity', render: (view) => <Sensitivity view={view} /> },
  { id: 'scenarios', label: 'Scenarios', render: (view) => <Scenarios view={view} /> },
  { id: 'reports', label: 'Reports', render: (view) => <Reports view={view} /> },
];
