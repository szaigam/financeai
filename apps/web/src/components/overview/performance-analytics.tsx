'use client';

import {
  BarChart3,
  Coins,
  DollarSign,
  Grid3X3,
  Layers,
  LineChart as LineIcon,
  PieChart,
  TrendingDown,
  TrendingUp,
  Workflow,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Chart, type ChartSeries, SERIES_COLORS } from '@/components/chart';
import {
  HeatmapChart,
  SankeyChart,
  SunburstChart,
  TreemapChart,
  WaterfallChart,
} from '@/components/charts';
import { Panel, Segmented, useMoney } from '@/components/finance';
import { Explain, Money } from '@/components/ui';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Props {
  trend: {
    monthly: any[];
    quarterly: any[];
    yearly: any[];
  };
  margins: Record<string, { value: string | null; previous: string | null; change_pp: string | null }>;
  waterfall: { step: string; amount: string; type: string }[];
  expenseAnalytics: {
    composition: Record<string, string>;
    top_accounts: { account_id: string; code: string; name: string; section: string; amount: string }[];
  };
  current: Record<string, any>;
  previousLabel: string;
}

export function PerformanceAnalytics({
  trend,
  margins,
  waterfall,
  expenseAnalytics,
  current,
  previousLabel,
}: Props) {
  const { entity, user } = useWorkspace();
  const money = useMoney();
  const [revenueGrain, setRevenueGrain] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [revenueView, setRevenueView] = useState<'chart' | 'heatmap'>('chart');
  const [profitabilityView, setProfitabilityView] = useState<'waterfall' | 'sankey' | 'trends'>('waterfall');
  const [expenseView, setExpenseView] = useState<'composition' | 'treemap' | 'top_accounts'>('composition');

  // Revenue rows based on selected grain
  const revRows = trend[revenueGrain]?.length ? trend[revenueGrain] : trend.monthly;

  // Revenue chart series
  const revSeries: ChartSeries[] = useMemo(() => [
    {
      name: 'Revenue',
      type: 'bar',
      values: revRows.map((r) => (r.revenue === null ? null : Number(r.revenue))),
      color: '#2563EB',
    },
    {
      name: 'Gross Profit',
      type: 'line',
      values: revRows.map((r) => (r.gross_profit === null ? null : Number(r.gross_profit))),
      color: '#15803D',
    },
    {
      name: 'EBITDA',
      type: 'line',
      values: revRows.map((r) => (r.ebitda === null ? null : Number(r.ebitda))),
      color: '#7C3AED',
    },
  ], [revRows]);

  // Heatmap Data preparation across months
  const heatmapData = useMemo(() => {
    const months = trend.monthly || [];
    const metrics = ['Revenue', 'Gross Profit', 'Expenses', 'Net Income'];
    const dataPoints: [number, number, number][] = [];

    months.forEach((m, mIdx) => {
      dataPoints.push([mIdx, 0, Number(m.revenue ?? 0)]);
      dataPoints.push([mIdx, 1, Number(m.gross_profit ?? 0)]);
      dataPoints.push([mIdx, 2, Number(m.expenses ?? 0)]);
      dataPoints.push([mIdx, 3, Number(m.net_income ?? 0)]);
    });

    return {
      xLabels: months.map((m) => m.label),
      yLabels: metrics,
      points: dataPoints,
    };
  }, [trend.monthly]);

  // Operating leverage calculation: % change in EBIT / % change in Revenue
  const operatingLeverage = useMemo(() => {
    const revChg = current.revenue_change_pct ? Number(current.revenue_change_pct) : null;
    const ebitChg = current.ebit_change_pct ? Number(current.ebit_change_pct) : null;
    if (revChg && ebitChg && revChg !== 0) {
      return (ebitChg / revChg).toFixed(2);
    }
    return null;
  }, [current]);

  // Expense breakdown percentages for donut / composition
  const comp = expenseAnalytics?.composition ?? {};
  const totalExp = Number(comp.total_expenses ?? 0);
  const expenseCategories = useMemo(() => [
    { key: 'cogs', label: 'Cost of Goods Sold', value: Number(comp.cogs ?? 0), color: '#3B82F6' },
    { key: 'operating_expenses', label: 'Operating Expenses (OPEX)', value: Number(comp.operating_expenses ?? 0), color: '#8B5CF6' },
    { key: 'depreciation', label: 'Depreciation & Amort.', value: Number(comp.depreciation ?? 0), color: '#F59E0B' },
    { key: 'finance_cost', label: 'Finance Costs', value: Number(comp.finance_cost ?? 0), color: '#EC4899' },
    { key: 'income_tax', label: 'Income Tax', value: Number(comp.income_tax ?? 0), color: '#10B981' },
  ].filter((c) => c.value > 0), [comp]);

  // Treemap data for expenses
  const expenseTreemapData = useMemo(() => {
    const topAccounts = expenseAnalytics?.top_accounts || [];
    if (!topAccounts.length) {
      return expenseCategories.map((c) => ({
        name: c.label,
        value: c.value,
      }));
    }

    return [
      {
        name: 'Operating Costs',
        value: Number(comp.operating_expenses ?? 0),
        children: topAccounts
          .filter((a) => a.section === 'OPEX')
          .map((a) => ({ name: a.name, value: Number(a.amount) })),
      },
      {
        name: 'Cost of Goods Sold',
        value: Number(comp.cogs ?? 0),
        children: topAccounts
          .filter((a) => a.section === 'COGS')
          .map((a) => ({ name: a.name, value: Number(a.amount) })),
      },
      {
        name: 'Taxes & Finance',
        value: Number(comp.income_tax ?? 0) + Number(comp.finance_cost ?? 0),
        children: [
          { name: 'Income Tax', value: Number(comp.income_tax ?? 0) },
          { name: 'Finance Costs', value: Number(comp.finance_cost ?? 0) },
          { name: 'Depreciation', value: Number(comp.depreciation ?? 0) },
        ].filter((x) => x.value > 0),
      },
    ].filter((g) => g.value > 0);
  }, [expenseAnalytics, expenseCategories, comp]);

  // Sankey nodes and links derived from actual statement steps
  const sankeyConfig = useMemo(() => {
    const rev = Number(current.revenue ?? current.net_revenue ?? 1000);
    const cogs = Number(comp.cogs ?? 0);
    const gp = Number(current.gross_profit ?? (rev - cogs));
    const opex = Number(comp.operating_expenses ?? 0);
    const ebitda = Number(current.ebitda ?? (gp - opex));
    const da = Number(comp.depreciation ?? 0);
    const ebit = Number(current.ebit ?? (ebitda - da));
    const fin = Number(comp.finance_cost ?? 0);
    const tax = Number(comp.income_tax ?? 0);
    const net = Number(current.net_income ?? (ebit - fin - tax));

    const nodes = [
      { name: 'Net Revenue', itemStyle: { color: '#2563EB' } },
      { name: 'Cost of Goods Sold', itemStyle: { color: '#B91C1C' } },
      { name: 'Gross Profit', itemStyle: { color: '#15803D' } },
      { name: 'Operating Expenses', itemStyle: { color: '#EA580C' } },
      { name: 'EBITDA', itemStyle: { color: '#7C3AED' } },
      { name: 'Depreciation & Amort.', itemStyle: { color: '#D97706' } },
      { name: 'Operating Profit (EBIT)', itemStyle: { color: '#0D9488' } },
      { name: 'Finance Costs', itemStyle: { color: '#DC2626' } },
      { name: 'Income Tax', itemStyle: { color: '#E11D48' } },
      { name: 'Net Profit', itemStyle: { color: '#16A34A' } },
    ];

    const links = [
      { source: 'Net Revenue', target: 'Cost of Goods Sold', value: Math.max(cogs, 1) },
      { source: 'Net Revenue', target: 'Gross Profit', value: Math.max(gp, 1) },
      { source: 'Gross Profit', target: 'Operating Expenses', value: Math.max(opex, 1) },
      { source: 'Gross Profit', target: 'EBITDA', value: Math.max(ebitda, 1) },
      { source: 'EBITDA', target: 'Depreciation & Amort.', value: Math.max(da, 1) },
      { source: 'EBITDA', target: 'Operating Profit (EBIT)', value: Math.max(ebit, 1) },
      { source: 'Operating Profit (EBIT)', target: 'Finance Costs', value: Math.max(fin, 1) },
      { source: 'Operating Profit (EBIT)', target: 'Income Tax', value: Math.max(tax, 1) },
      { source: 'Operating Profit (EBIT)', target: 'Net Profit', value: Math.max(net, 1) },
    ];

    return { nodes, links };
  }, [current, comp]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* 1. Revenue Analytics Panel */}
      <Panel
        title="Revenue & Performance Intelligence"
        icon={BarChart3}
        info="Granular breakdown of top-line revenue, sales deductions, gross profit, and EBITDA trajectories."
        actions={
          <div className="flex items-center gap-2">
            <Segmented
              label="View"
              value={revenueView}
              onChange={setRevenueView}
              options={[
                { id: 'chart', label: 'Trends' },
                { id: 'heatmap', label: 'Heatmap' },
              ]}
            />
            {revenueView === 'chart' && (
              <Segmented
                label="Grain"
                value={revenueGrain}
                onChange={setRevenueGrain}
                options={[
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'quarterly', label: 'Quarterly' },
                  { id: 'yearly', label: 'Yearly' },
                ]}
              />
            )}
          </div>
        }
      >
        {/* Revenue Decomposition Highlights */}
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FC] p-2.5">
            <span className="text-[11px] font-semibold text-[#64748B]">Gross Revenue</span>
            <p className="text-[14px] font-bold text-[#172B4D] tabular mt-0.5">
              <Money value={current.gross_revenue ?? current.revenue} />
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FC] p-2.5">
            <span className="text-[11px] font-semibold text-[#64748B]">Sales Deductions</span>
            <p className="text-[14px] font-bold text-[#B91C1C] tabular mt-0.5">
              {Number(current.sales_returns ?? 0) + Number(current.discounts ?? 0) === 0 ? (
                <span className="text-[#64748B] text-[12px] font-normal">₹0.00 (Zero deductions)</span>
              ) : (
                <Money value={String(Number(current.sales_returns ?? 0) + Number(current.discounts ?? 0))} signed />
              )}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FC] p-2.5">
            <span className="text-[11px] font-semibold text-[#64748B]">Net Revenue</span>
            <p className="text-[14px] font-bold text-[#2563EB] tabular mt-0.5">
              <Money value={current.net_revenue ?? current.revenue} />
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FC] p-2.5">
            <span className="text-[11px] font-semibold text-[#64748B]">Gross Profit</span>
            <p className="text-[14px] font-bold text-[#15803D] tabular mt-0.5">
              <Money value={current.gross_profit} />
            </p>
          </div>
        </div>

        {revenueView === 'chart' ? (
          <Chart
            labels={revRows.map((r) => r.label)}
            series={revSeries}
            height={220}
            summary="Revenue, Gross Profit and EBITDA trends."
            format={money.compact}
            tooltipValue={(sIdx, dIdx) => `${money.full(String(revSeries[sIdx].values[dIdx] ?? 0))} ${entity.functional_currency}`}
          />
        ) : (
          <HeatmapChart
            xLabels={heatmapData.xLabels}
            yLabels={heatmapData.yLabels}
            data={heatmapData.points}
            height={220}
          />
        )}
      </Panel>

      {/* 2. Profitability Analysis Panel */}
      <Panel
        title="Profitability Intelligence & Value Creation"
        icon={TrendingUp}
        info="Multi-tier profitability waterfall: Net Revenue down to Net Income, EBITDA and operating leverage."
        actions={
          <div className="flex items-center gap-2">
            <Segmented
              label="View"
              value={profitabilityView}
              onChange={setProfitabilityView}
              options={[
                { id: 'waterfall', label: 'Waterfall' },
                { id: 'sankey', label: 'Sankey Flow' },
                { id: 'trends', label: 'Margins' },
              ]}
            />
          </div>
        }
      >
        {profitabilityView === 'waterfall' ? (
          <div>
            <WaterfallChart
              data={waterfall}
              height={220}
            />
            <div className="mt-2 flex flex-wrap items-center justify-between text-[11px] text-[#64748B] border-t border-[#E2E8F0] pt-2">
              <span>Operating Leverage: <b>{operatingLeverage ? `${operatingLeverage}x` : 'n/a'}</b></span>
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[#163A5F]" /> Totals</span>
                <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[#B91C1C]" /> Deductions</span>
                <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[#15803D]" /> Increments</span>
              </div>
            </div>
          </div>
        ) : profitabilityView === 'sankey' ? (
          <div>
            <SankeyChart
              nodes={sankeyConfig.nodes}
              links={sankeyConfig.links}
              height={230}
            />
          </div>
        ) : (
          /* Margins Summary View */
          <div className="space-y-3 pt-1">
            {[
              { key: 'gross_margin', label: 'Gross Profit Margin', color: '#2563EB' },
              { key: 'ebitda_margin', label: 'EBITDA Margin', color: '#7C3AED' },
              { key: 'ebit_margin', label: 'Operating (EBIT) Margin', color: '#0D9488' },
              { key: 'net_margin', label: 'Net Profit Margin', color: '#15803D' },
            ].map(({ key, label, color }) => {
              const m = margins[key];
              const val = m?.value ? Number(m.value) : null;
              return (
                <div key={key} className="flex items-center justify-between rounded-xl border border-[#E2E8F0] p-3 bg-white">
                  <div className="flex items-center gap-2">
                    <span className="size-3 rounded-full" style={{ background: color }} />
                    <span className="text-[13px] font-semibold text-[#172B4D]">{label}</span>
                  </div>
                  <div className="text-end">
                    <span className="text-[15px] font-bold text-[#172B4D] tabular">
                      {val !== null ? `${val.toFixed(2)}%` : '—'}
                    </span>
                    {m?.change_pp && (
                      <span className={`block text-[11px] ${m.change_pp.startsWith('-') ? 'text-[#B91C1C]' : 'text-[#15803D]'}`}>
                        {m.change_pp.startsWith('-') ? '' : '+'}{m.change_pp} pp vs {previousLabel}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* 3. Expense Analytics Panel */}
      <div className="lg:col-span-2">
        <Panel
          title="Expense Composition & Anomaly Intelligence"
          icon={Coins}
          info="Breakdown of operating, overhead, finance, and tax expenditures across cost centres."
          actions={
            <Segmented
              label="Expense View"
              value={expenseView}
              onChange={setExpenseView}
              options={[
                { id: 'composition', label: 'Composition' },
                { id: 'treemap', label: 'Cost Treemap' },
                { id: 'top_accounts', label: 'Top Accounts' },
              ]}
            />
          }
        >
          {expenseView === 'composition' ? (
            <div>
              <div className="flex flex-wrap items-center gap-6">
                {/* Stacked Progress Bar */}
                <div className="w-full">
                  <div className="h-4 w-full overflow-hidden rounded-full bg-[#E2E8F0] flex">
                    {expenseCategories.map((cat) => {
                      const pct = totalExp > 0 ? (cat.value / totalExp) * 100 : 0;
                      return (
                        <div
                          key={cat.key}
                          style={{ width: `${pct}%`, background: cat.color }}
                          title={`${cat.label}: ${pct.toFixed(1)}%`}
                          className="transition-all"
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Expense Metric Cards */}
                <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-5">
                  {expenseCategories.map((cat) => {
                    const pct = totalExp > 0 ? (cat.value / totalExp) * 100 : 0;
                    return (
                      <div key={cat.key} className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-2xs">
                        <div className="flex items-center gap-2">
                          <span className="size-2.5 rounded-full" style={{ background: cat.color }} />
                          <span className="truncate text-[11px] font-medium text-[#64748B]">{cat.label}</span>
                        </div>
                        <p className="mt-1 text-[16px] font-bold text-[#172B4D] tabular">
                          <Money value={String(cat.value)} />
                        </p>
                        <span className="text-[11px] text-[#64748B]">{pct.toFixed(1)}% of total</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : expenseView === 'treemap' ? (
            <TreemapChart
              data={expenseTreemapData}
              height={260}
            />
          ) : (
            /* Top Accounts Table */
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Account Code</th>
                    <th>Account Name</th>
                    <th>Category</th>
                    <th className="num">Amount ({entity.functional_currency})</th>
                    <th className="num">% of Total</th>
                    <th>Drilldown</th>
                  </tr>
                </thead>
                <tbody>
                  {(expenseAnalytics?.top_accounts || []).map((acc) => {
                    const amt = Number(acc.amount);
                    const pct = totalExp > 0 ? (amt / totalExp) * 100 : 0;
                    return (
                      <tr key={acc.account_id}>
                        <td className="font-mono text-[12px] text-[#64748B]">{acc.code}</td>
                        <td className="font-semibold text-[#172B4D]">{acc.name}</td>
                        <td>
                          <span className="rounded-full bg-[#E2E8F0] px-2 py-0.5 text-[10px] font-semibold text-[#64748B]">
                            {acc.section}
                          </span>
                        </td>
                        <td className="num font-bold text-[#172B4D]">
                          <Money value={acc.amount} />
                        </td>
                        <td className="num text-[12px] text-[#64748B] tabular">{pct.toFixed(1)}%</td>
                        <td>
                          <Link
                            href={`/accounts/ledger?accountId=${acc.account_id}`}
                            className="text-[12px] font-semibold text-[#2563EB] hover:underline"
                          >
                            Ledger
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
