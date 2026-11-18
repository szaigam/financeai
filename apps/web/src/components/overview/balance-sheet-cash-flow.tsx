'use client';

import { AlertTriangle, CheckCircle2, Scale, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { TreemapChart, WaterfallChart } from '@/components/charts';
import { Panel, Segmented, useMoney } from '@/components/finance';
import { Money } from '@/components/ui';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Props {
  balanceSheetSummary: {
    assets: Record<string, string>;
    liabilities: Record<string, string>;
    equity: Record<string, string>;
    /** Absent when the statement could not be checked: never shown as balanced. */
    validation?: {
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

  const bs = balanceSheetSummary ?? {
    assets: {},
    liabilities: {},
    equity: {},
    validation: undefined,
  };

  const isBalanced = bs.validation?.is_balanced;
  const difference = bs.validation?.difference ?? null;

  // Cash bridge waterfall steps for WaterfallChart
  const cashWaterfallData = useMemo(() => {
    return [
      { step: 'Operating Flow', amount: cashBridge.operating ?? '0', type: 'addition' as const },
      { step: 'Investing Flow', amount: cashBridge.investing ?? '0', type: 'reduction' as const },
      { step: 'Financing Flow', amount: cashBridge.financing ?? '0', type: 'addition' as const },
      { step: 'Net Cash Change', amount: cashBridge.net ?? '0', type: 'final' as const },
    ];
  }, [cashBridge]);

  // Balance sheet treemap from the engine's classifications. A box needs a positive figure to have an area, so a missing
  // or negative figure (negative equity, an overdrawn account) is left out of the picture and named under it instead;
  // nothing is drawn as zero.
  const { bsTreemapData, notDrawn } = useMemo(() => {
    const a = bs.assets ?? {};
    const l = bs.liabilities ?? {};
    const e = bs.equity ?? {};
    const omitted: string[] = [];
    const box = (name: string, value: unknown) => {
      if (value === null || value === undefined) return null;
      const n = Number(value);
      if (!(n > 0)) { if (n < 0) omitted.push(`${name} (${money.compact(n)})`); return null; }
      return { name, value: n };
    };
    const group = (label: string, total: unknown, children: (ReturnType<typeof box>)[]) => {
      const head = box(label, total);
      return head ? { name: `${label} (${entity.functional_currency} ${money.compact(head.value)})`, value: head.value, children: children.filter(Boolean) } : null;
    };
    const groups = [
      group('Assets', a.total_assets, [box('Cash & Bank', a.cash_and_bank), box('Accounts Receivable', a.accounts_receivable), box('Inventory', a.inventory),
        box('Short-Term Investments', a.short_term_investments), box('Other Current Assets', a.other_current_assets), box('Non-Current Assets', a.total_non_current_assets)]),
      group('Liabilities', l.total_liabilities, [box('Trade Payables', l.trade_payables), box('Current Liabilities', l.other_current_liabilities), box('Long-Term Borrowings', l.long_term_debt)]),
      group('Equity', e.total_equity, [box('Share Capital & Reserves', e.share_capital_reserves), box('Retained Earnings', e.current_period_earnings)]),
    ].filter(Boolean);
    return { bsTreemapData: groups as any[], notDrawn: omitted };
  }, [bs, money, entity.functional_currency]);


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
                  ? 'bg-positive/10 text-positive'
                  : 'bg-negative/10 text-negative'
              }`}
            >
              {!bs.validation ? (
                <>
                  <AlertTriangle size={12} /> Balance check not available
                </>
              ) : isBalanced ? (
                <>
                  <CheckCircle2 size={12} /> A = L + E Balanced
                </>
              ) : (
                <>
                  <AlertTriangle size={12} /> Unbalanced: Δ{' '}
                  {difference === null ? 'not available' : formatMoney(String(difference), { locale: user.locale, minorUnits: entity.minor_units })}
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
                <span className="text-[11px] font-semibold text-accent">Total Assets</span>
                <p className="mt-1 text-[18px] font-bold text-ink tabular">
                  <Money value={bs.assets?.total_assets} />
                </p>
                <span className="text-[11px] text-ink-2">
                  Current: <Money value={bs.assets?.total_current_assets} />
                </span>
              </div>

              <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
                <span className="text-[11px] font-semibold text-negative">Total Liabilities</span>
                <p className="mt-1 text-[18px] font-bold text-ink tabular">
                  <Money value={bs.liabilities?.total_liabilities} />
                </p>
                <span className="text-[11px] text-ink-2">
                  Current: <Money value={bs.liabilities?.total_current_liabilities} />
                </span>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                <span className="text-[11px] font-semibold text-positive">Total Equity</span>
                <p className="mt-1 text-[18px] font-bold text-ink tabular">
                  <Money value={bs.equity?.total_equity} />
                </p>
                <span className="text-[11px] text-ink-2">
                  Earnings: <Money value={bs.equity?.current_period_earnings} />
                </span>
              </div>
            </div>

            {/* Classification Rows */}
            <div className="space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between py-1 border-b border-line">
                <span className="text-ink-2">Cash and Cash Equivalents</span>
                <span className="font-semibold text-ink tabular"><Money value={bs.assets?.cash_and_bank} /></span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-line">
                <span className="text-ink-2">Trade Accounts Receivable (A/R)</span>
                <span className="font-semibold text-ink tabular"><Money value={bs.assets?.accounts_receivable} /></span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-line">
                <span className="text-ink-2">Inventories & Materials</span>
                <span className="font-semibold text-ink tabular"><Money value={bs.assets?.inventory} /></span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-line">
                <span className="text-ink-2">Trade Accounts Payable (A/P)</span>
                <span className="font-semibold text-ink tabular"><Money value={bs.liabilities?.trade_payables} /></span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-line">
                <span className="text-ink-2">Total Debt (Borrowings)</span>
                <span className="font-semibold text-ink tabular">
                  <Money value={bs.liabilities?.total_debt ?? null} />
                </span>
              </div>
            </div>
          </div>
        ) : bsTab === 'treemap' ? (
          <>
            <TreemapChart data={bsTreemapData} height={260} />
            {notDrawn.length > 0 && <p className="mt-2 text-[11px] text-ink-2">Not drawn (no area for a negative figure): {notDrawn.join(", ")}.</p>}
          </>
        ) : (
          /* Balance Sheet Verification & Audit Reconciliation */
          <div className="space-y-3">
            <div className="rounded-xl border border-line bg-canvas p-3 text-[12px] space-y-2">
              <div className="flex justify-between font-semibold">
                <span>Total Assets:</span>
                <span className="tabular"><Money value={bs.validation?.total_assets} /></span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Total Liabilities + Equity:</span>
                <span className="tabular"><Money value={bs.validation?.total_liabilities_and_equity} /></span>
              </div>
              <div className="flex justify-between font-bold border-t border-line pt-1.5">
                <span>Balance Sheet Discrepancy:</span>
                <span className={`tabular ${isBalanced ? 'text-positive' : 'text-negative'}`}>
                  <Money value={difference} />{isBalanced ? ' (balanced)' : ''}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-ink-2 pt-1">
              <span>Framework: <b>{entity.accounting_standard}</b></span>
              <Link href="/accounts/statements?tab=balance" className="text-accent hover:underline font-semibold">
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
            <div className="mb-1 flex items-center justify-between text-[11px] text-ink-2">
              <span className="font-semibold text-ink">Cash Bridge: Net Flow Components</span>
              <span>Net: <b><Money value={cashBridge.net} signed /></b></span>
            </div>
            <WaterfallChart
              data={cashWaterfallData}
              height={190}
            />
          </div>

          {/* Cash Runway & Burn Rate Projection Engine */}
          <div className="rounded-xl border border-line bg-canvas p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
              <div className="flex items-center gap-2">
                <span
                  className={`size-2.5 rounded-full ${
                    runway.status === 'GENERATING'
                      ? 'bg-positive'
                      : runway.status === 'BURNING'
                      ? 'bg-warning'
                      : 'bg-ink-2'
                  }`}
                />
                <span className="text-[12px] font-bold text-ink">
                  Runway Status: {runway.status === 'GENERATING' ? 'Cash Flow Positive' : runway.status === 'BURNING' ? 'Cash Burning' : 'Stable'}
                </span>
              </div>
              <span className="text-[11px] text-ink-2">{runway.basis}</span>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-[11px] text-ink-2">Projected Runway</span>
                <p className="text-[20px] font-extrabold text-ink tabular">
                  {runway.status === 'GENERATING' ? (
                    <span className="text-positive text-[16px]">{runway.average_monthly_change === null || runway.average_monthly_change === undefined ? 'Generating cash' : `Generating (+${money.compact(Number(runway.average_monthly_change))}/mo)`}</span>
                  ) : runway.months !== null && runway.months !== undefined ? (
                    `${runway.months} months`
                  ) : (
                    '—'
                  )}
                </p>
              </div>

            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}
