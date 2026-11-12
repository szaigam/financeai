'use client';

import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  DollarSign,
  Layers,
  LineChart as LineIcon,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Chart, type ChartSeries } from '@/components/chart';
import {
  LightweightMarketChart,
  TreemapChart,
  WaterfallChart,
} from '@/components/charts';
import { Panel, Segmented, useMoney } from '@/components/finance';
import { Explain, Money } from '@/components/ui';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Props {
  balanceSheetSummary: {
    assets: Record<string, string>;
    liabilities: Record<string, string>;
    equity: Record<string, string>;
    validation: {
      total_assets: string;
      total_liabilities_and_equity: string;
      difference: string;
      is_balanced: boolean;
    };
  };
  cashBridge: {
    operating: string;
    investing: string;
    financing: string;
    net: string;
  };
  trend: {
    monthly: any[];
  };
  runway: {
    status: string;
    average_monthly_change: string | null;
    months: string | null;
    basis: string;
  };
  workingCapitalDetails: Record<string, string | null>;
  currentLabel: string;
}

export function BalanceSheetAndCashFlow({
  balanceSheetSummary,
  cashBridge,
  trend,
  runway,
  workingCapitalDetails,
  currentLabel,
}: Props) {
  const { entity, user } = useWorkspace();
  const money = useMoney();
  const [bsTab, setBsTab] = useState<'summary' | 'treemap' | 'reconciliation'>('summary');
  const [customBurnRate, setCustomBurnRate] = useState<string>('');

  const bs = balanceSheetSummary ?? {
    assets: {},
    liabilities: {},
    equity: {},
    validation: { total_assets: '0', total_liabilities_and_equity: '0', difference: '0', is_balanced: true },
  };

  const isBalanced = bs.validation?.is_balanced;
  const diffNum = Number(bs.validation?.difference ?? 0);

  // Cash bridge waterfall steps for WaterfallChart
  const cashWaterfallData = useMemo(() => {
    return [
      { step: 'Operating Flow', amount: cashBridge.operating ?? '0', type: 'addition' as const },
      { step: 'Investing Flow', amount: cashBridge.investing ?? '0', type: 'reduction' as const },
      { step: 'Financing Flow', amount: cashBridge.financing ?? '0', type: 'addition' as const },
      { step: 'Net Cash Change', amount: cashBridge.net ?? '0', type: 'final' as const },
    ];
  }, [cashBridge]);

  // Balance Sheet Treemap Data
  const bsTreemapData = useMemo(() => {
    const a = bs.assets ?? {};
    const l = bs.liabilities ?? {};
    const e = bs.equity ?? {};

    return [
      {
        name: `Assets (${entity.functional_currency} ` + money.compact(Number(a.total_assets ?? 0)) + ')',
        value: Number(a.total_assets ?? 0),
        children: [
          { name: 'Cash & Bank', value: Number(a.cash_and_bank ?? 0) },
          { name: 'Accounts Receivable', value: Number(a.accounts_receivable ?? 0) },
          { name: 'Inventory', value: Number(a.inventory ?? 0) },
          // Every current asset class, so the boxes add up to total assets.
          { name: 'Short-Term Investments', value: Number(a.short_term_investments ?? 0) },
          { name: 'Other Current Assets', value: Number(a.other_current_assets ?? 0) },
          { name: 'Non-Current Assets', value: Number(a.total_non_current_assets ?? 0) },
        ].filter((x) => x.value > 0),
      },
      {
        name: `Liabilities (${entity.functional_currency} ` + money.compact(Number(l.total_liabilities ?? 0)) + ')',
        value: Number(l.total_liabilities ?? 0),
        children: [
          { name: 'Trade Payables', value: Number(l.trade_payables ?? 0) },
          { name: 'Current Liabilities', value: Number(l.other_current_liabilities ?? 0) },
          { name: 'Long-Term Borrowings', value: Number(l.long_term_debt ?? 0) },
        ].filter((x) => x.value > 0),
      },
      {
        name: `Equity (${entity.functional_currency} ` + money.compact(Number(e.total_equity ?? 0)) + ')',
        value: Number(e.total_equity ?? 0),
        children: [
          { name: 'Share Capital & Reserves', value: Number(e.share_capital_reserves ?? 0) },
          { name: 'Retained Earnings', value: Number(e.current_period_earnings ?? 0) },
        ].filter((x) => x.value > 0),
      },
    ].filter((g) => g.value > 0);
  }, [bs, money]);

  // Monthly cash trend series
  const cashTrendSeries: ChartSeries[] = [
    {
      name: 'Cash & Bank Balance',
      type: 'line',
      area: true,
      values: trend.monthly.map((m) => (m.cash === null ? null : Number(m.cash))),
      color: '#2563EB',
    },
  ];

  // Market time-series data for Lightweight Charts
  const marketCashData = useMemo(() => {
    return (trend.monthly || []).map((m) => ({
      time: m.start ? String(m.start).slice(0, 10) : '2026-03-01',
      value: Number(m.cash ?? 0),
    }));
  }, [trend.monthly]);

  // Current closing cash
  const closingCash = Number(trend.monthly[trend.monthly.length - 1]?.cash ?? 0);

  // Runway projection with user-configurable assumption
  const projectedMonths = useMemo(() => {
    if (customBurnRate && Number(customBurnRate) > 0) {
      if (closingCash > 0) {
        return (closingCash / Number(customBurnRate)).toFixed(1);
      }
      return '0.0';
    }
    return runway.months;
  }, [customBurnRate, closingCash, runway.months]);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* 1. Balance Sheet Analytics & Audit Reconciliation */}
      <Panel
        title="Balance Sheet Position & Reconciliation"
        icon={Scale}
        info="Granular breakdown of asset, liability, and equity classifications with automated balance validation."
        actions={
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                isBalanced
                  ? 'bg-[#15803D]/10 text-[#15803D]'
                  : 'bg-[#B91C1C]/10 text-[#B91C1C]'
              }`}
            >
              {isBalanced ? (
                <>
                  <CheckCircle2 size={12} /> A = L + E Balanced
                </>
              ) : (
                <>
                  <AlertTriangle size={12} /> Unbalanced: Δ{' '}
                  {formatMoney(String(diffNum), { locale: user.locale, minorUnits: entity.minor_units })}
                </>
              )}
            </span>
            <Segmented
              label="BS View"
              value={bsTab}
              onChange={setBsTab}
              options={[
                { id: 'summary', label: 'Summary' },
                { id: 'treemap', label: 'Treemap' },
                { id: 'reconciliation', label: 'Reconciliation' },
              ]}
            />
          </div>
        }
      >
        {bsTab === 'summary' ? (
          <div className="space-y-4">
            {/* Asset vs Liability Comparison Grid */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                <span className="text-[11px] font-semibold text-[#2563EB]">Total Assets</span>
                <p className="mt-1 text-[18px] font-bold text-[#172B4D] tabular">
                  <Money value={bs.assets?.total_assets} />
                </p>
                <span className="text-[11px] text-[#64748B]">
                  Current: <Money value={bs.assets?.total_current_assets} />
                </span>
              </div>

              <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                <span className="text-[11px] font-semibold text-[#B91C1C]">Total Liabilities</span>
                <p className="mt-1 text-[18px] font-bold text-[#172B4D] tabular">
                  <Money value={bs.liabilities?.total_liabilities} />
                </p>
                <span className="text-[11px] text-[#64748B]">
                  Current: <Money value={bs.liabilities?.total_current_liabilities} />
                </span>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                <span className="text-[11px] font-semibold text-[#15803D]">Total Equity</span>
                <p className="mt-1 text-[18px] font-bold text-[#172B4D] tabular">
                  <Money value={bs.equity?.total_equity} />
                </p>
                <span className="text-[11px] text-[#64748B]">
                  Earnings: <Money value={bs.equity?.current_period_earnings} />
                </span>
              </div>
            </div>

            {/* Classification Rows */}
            <div className="space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between py-1 border-b border-[#E2E8F0]">
                <span className="text-[#64748B]">Cash and Cash Equivalents</span>
                <span className="font-semibold text-[#172B4D] tabular"><Money value={bs.assets?.cash_and_bank} /></span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-[#E2E8F0]">
                <span className="text-[#64748B]">Trade Accounts Receivable (A/R)</span>
                <span className="font-semibold text-[#172B4D] tabular"><Money value={bs.assets?.accounts_receivable} /></span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-[#E2E8F0]">
                <span className="text-[#64748B]">Inventories & Materials</span>
                <span className="font-semibold text-[#172B4D] tabular"><Money value={bs.assets?.inventory} /></span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-[#E2E8F0]">
                <span className="text-[#64748B]">Trade Accounts Payable (A/P)</span>
                <span className="font-semibold text-[#172B4D] tabular"><Money value={bs.liabilities?.trade_payables} /></span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-[#E2E8F0]">
                <span className="text-[#64748B]">Total Debt (Borrowings)</span>
                <span className="font-semibold text-[#172B4D] tabular">
                  <Money value={String(Number(bs.liabilities?.short_term_debt ?? 0) + Number(bs.liabilities?.long_term_debt ?? 0))} />
                </span>
              </div>
            </div>
          </div>
        ) : bsTab === 'treemap' ? (
          <TreemapChart
            data={bsTreemapData}
            height={260}
          />
        ) : (
          /* Balance Sheet Verification & Audit Reconciliation */
          <div className="space-y-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FC] p-3 text-[12px] space-y-2">
              <div className="flex justify-between font-semibold">
                <span>Total Assets:</span>
                <span className="tabular"><Money value={bs.validation?.total_assets} /></span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Total Liabilities + Equity:</span>
                <span className="tabular"><Money value={bs.validation?.total_liabilities_and_equity} /></span>
              </div>
              <div className="flex justify-between font-bold border-t border-[#E2E8F0] pt-1.5">
                <span>Balance Sheet Discrepancy:</span>
                <span className={`tabular ${diffNum === 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                  {diffNum === 0 ? '₹0.00 (Balanced down to the exact paisa)' : <Money value={bs.validation?.difference} />}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#64748B] pt-1">
              <span>Framework: <b>{entity.accounting_standard}</b></span>
              <Link href="/accounts/statements?tab=balance" className="text-[#2563EB] hover:underline font-semibold">
                Full Balance Sheet Statement →
              </Link>
            </div>
          </div>
        )}
      </Panel>

      {/* 2. Cash Flow & Liquidity Command */}
      <Panel
        title="Cash Flow Dynamics & Runway Intelligence"
        icon={Wallet}
        info="Direct visibility of Operating, Investing, and Financing cash flows with dynamic runway projections."
      >
        <div className="space-y-4">
          {/* ECharts Cash Bridge Waterfall */}
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px] text-[#64748B]">
              <span className="font-semibold text-[#172B4D]">Cash Bridge: Net Flow Components</span>
              <span>Net: <b><Money value={cashBridge.net} signed /></b></span>
            </div>
            <WaterfallChart
              data={cashWaterfallData}
              height={190}
            />
          </div>

          {/* Cash Runway & Burn Rate Projection Engine */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FC] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
              <div className="flex items-center gap-2">
                <span
                  className={`size-2.5 rounded-full ${
                    runway.status === 'GENERATING'
                      ? 'bg-[#15803D]'
                      : runway.status === 'BURNING'
                      ? 'bg-[#B45309]'
                      : 'bg-[#64748B]'
                  }`}
                />
                <span className="text-[12px] font-bold text-[#172B4D]">
                  Runway Status: {runway.status === 'GENERATING' ? 'Cash Flow Positive' : runway.status === 'BURNING' ? 'Cash Burning' : 'Stable'}
                </span>
              </div>
              <span className="text-[11px] text-[#64748B]">{runway.basis}</span>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-[11px] text-[#64748B]">Projected Runway</span>
                <p className="text-[20px] font-extrabold text-[#172B4D] tabular">
                  {runway.status === 'GENERATING' ? (
                    <span className="text-[#15803D] text-[16px]">Generating (+{money.compact(Number(runway.average_monthly_change ?? 0))}/mo)</span>
                  ) : projectedMonths ? (
                    `${projectedMonths} Months`
                  ) : (
                    '—'
                  )}
                </p>
              </div>

              {/* Interactive Sensitivity Input for Burn Rate */}
              <div className="flex items-center gap-2">
                <label htmlFor="custom-burn" className="text-[11px] text-[#64748B]">
                  Simulate Monthly Burn:
                </label>
                <input
                  id="custom-burn"
                  type="number"
                  placeholder="e.g. 200000"
                  value={customBurnRate}
                  onChange={(e) => setCustomBurnRate(e.target.value)}
                  className="w-28 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] text-[#172B4D] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}
