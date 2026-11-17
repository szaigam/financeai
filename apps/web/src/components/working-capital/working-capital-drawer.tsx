'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Calculator,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Layers,
  Scale,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/lib/context';
import {
  formatCurrencyAmount,
  formatDays,
  formatTwoDecimal,
  type TrendMonthItem,
  type WorkingCapitalReportData,
} from './types';

interface DrawerProps {
  metricKey: string | null;
  onClose: () => void;
  data: WorkingCapitalReportData;
  trendMonths: TrendMonthItem[];
}

interface MetricDetailConfig {
  title: string;
  category: string;
  description: string;
  formula: string;
  numeratorName: string;
  denominatorName: string;
  isRatio: boolean;
  isDays: boolean;
  contributingAccounts: { code: string; name: string; section: string }[];
}

const METRIC_CONFIGS: Record<string, MetricDetailConfig> = {
  working_capital: {
    title: 'Net Working Capital (NWC)',
    category: 'Balance Sheet Position',
    description:
      'The operating liquidity available to fund day-to-day business operations and obligations. A positive buffer guarantees short-term creditors can be paid without requiring external debt.',
    formula: 'Total Current Assets − Total Current Liabilities',
    numeratorName: 'Total Current Assets',
    denominatorName: 'Total Current Liabilities',
    isRatio: false,
    isDays: false,
    contributingAccounts: [
      { code: '1000', name: 'Operating bank account', section: 'Cash & Bank' },
      { code: '1001', name: 'Cash and Cash Equivalents', section: 'Cash & Bank' },
      { code: '1100', name: 'Trade receivables', section: 'Operating Assets' },
      { code: '1200', name: 'Inventory', section: 'Operating Assets' },
      { code: '2000', name: 'Trade payables', section: 'Operating Liabilities' },
      { code: '2100', name: 'GST / Tax Payable', section: 'Operating Liabilities' },
      { code: '2310', name: 'Salaries payable', section: 'Operating Liabilities' },
    ],
  },
  dso: {
    title: 'Days Sales Outstanding (DSO)',
    category: 'Receivables Cycle',
    description:
      'The average number of days required to collect trade receivables from customers after invoicing. A lower DSO signifies efficient cash collection and lower bad debt risk.',
    formula: '(Trade Receivables ÷ Total Revenue) × Period Days',
    numeratorName: 'Trade Receivables (Closing Balance)',
    denominatorName: 'Total Revenue (Period Turnover)',
    isRatio: true,
    isDays: true,
    contributingAccounts: [
      { code: '1100', name: 'Trade receivables', section: 'Receivables Control' },
      { code: '4000', name: 'Product revenue', section: 'Revenue' },
      { code: '4010', name: 'Implementation and Services Revenue', section: 'Revenue' },
    ],
  },
  dio: {
    title: 'Days Inventory Outstanding (DIO)',
    category: 'Inventory Cycle',
    description:
      'The average number of days merchandise or raw materials sit in storage before being converted into sales. Lower DIO minimizes warehousing costs and capital lock-in.',
    formula: '(Inventory Balance ÷ Cost of Goods Sold) × Period Days',
    numeratorName: 'Inventory (Closing Balance)',
    denominatorName: 'Cost of Goods Sold (Period Total)',
    isRatio: true,
    isDays: true,
    contributingAccounts: [
      { code: '1200', name: 'Inventory', section: 'Asset' },
      { code: '5000', name: 'Cost of sales', section: 'COGS' },
    ],
  },
  dpo: {
    title: 'Days Payables Outstanding (DPO)',
    category: 'Payables Cycle',
    description:
      'The average number of days the company takes to pay trade invoices to suppliers. An optimized DPO maximizes free cash availability while preserving good vendor relations.',
    formula: '(Trade Payables ÷ Cost of Goods Sold) × Period Days',
    numeratorName: 'Trade Payables (Closing Balance)',
    denominatorName: 'Cost of Goods Sold (Period Total)',
    isRatio: true,
    isDays: true,
    contributingAccounts: [
      { code: '2000', name: 'Trade payables', section: 'Payables Control' },
      { code: '5000', name: 'Cost of sales', section: 'COGS' },
    ],
  },
  cash_conversion_cycle: {
    title: 'Cash Conversion Cycle (CCC)',
    category: 'Turnaround Velocity',
    description:
      'The aggregate cycle time needed to convert cash outlays for inventory and supplier payments back into cash receipts from customer sales. Shorter cycles mean higher capital efficiency.',
    formula: 'DSO + DIO − DPO',
    numeratorName: 'Operating Inflow Duration (DSO + DIO)',
    denominatorName: 'Supplier Financing Credit (DPO)',
    isRatio: true,
    isDays: true,
    contributingAccounts: [
      { code: '1100', name: 'Trade receivables', section: 'Asset' },
      { code: '1200', name: 'Inventory', section: 'Asset' },
      { code: '2000', name: 'Trade payables', section: 'Liability' },
    ],
  },
  current_assets: {
    title: 'Total Current Assets',
    category: 'Balance Sheet Position',
    description:
      'Cash and liquid assets expected to be converted into cash, sold, or consumed during the operational business cycle.',
    formula: 'Sum of all current asset ledger balances',
    numeratorName: 'Current Assets Total',
    denominatorName: 'N/A',
    isRatio: false,
    isDays: false,
    contributingAccounts: [
      { code: '1000', name: 'Operating bank account', section: 'Cash' },
      { code: '1001', name: 'Cash and Cash Equivalents', section: 'Cash' },
      { code: '1100', name: 'Trade receivables', section: 'Receivables' },
      { code: '1200', name: 'Inventory', section: 'Inventory' },
    ],
  },
  current_liabilities: {
    title: 'Total Current Liabilities',
    category: 'Balance Sheet Position',
    description:
      'Short-term financial debts and operating obligations due to be settled within twelve months or the standard operating cycle.',
    formula: 'Sum of all current liability ledger balances',
    numeratorName: 'Current Liabilities Total',
    denominatorName: 'N/A',
    isRatio: false,
    isDays: false,
    contributingAccounts: [
      { code: '2000', name: 'Trade payables', section: 'Payables' },
      { code: '2100', name: 'GST / Tax Payable', section: 'Taxes' },
      { code: '2310', name: 'Salaries payable', section: 'Accruals' },
    ],
  },
};

export function WorkingCapitalDrawer({ metricKey, onClose, data, trendMonths }: DrawerProps) {
  const { entity } = useWorkspace();
  const currency = data.currency || entity.functional_currency;

  if (!metricKey) return null;

  const config =
    METRIC_CONFIGS[metricKey] || {
      title: metricKey.replace(/_/g, ' ').toUpperCase(),
      category: 'General Working Capital',
      description: 'Calculated metric from posted ledger journal entries.',
      formula: 'Configured formula in Calculation Engine',
      numeratorName: 'Numerator Balance',
      denominatorName: 'Denominator Balance',
      isRatio: false,
      isDays: false,
      contributingAccounts: [],
    };

  const ratiosMap = new Map((data.ratios || []).map((r) => [r.ratio_key, r]));
  const m = data.measures || {};
  const ratioItem = ratiosMap.get(metricKey);

  let currentValStr = 'Not available';
  if (config.isDays && ratioItem?.value !== undefined && ratioItem?.value !== null) {
    currentValStr = formatDays(ratioItem.value);
  } else if (m[metricKey] !== undefined && m[metricKey] !== null) {
    currentValStr = formatCurrencyAmount(m[metricKey], currency);
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/40 backdrop-blur-xs flex justify-end">
      <div
        className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col justify-between border-s border-slate-200 transform transition-transform animate-in slide-in-from-right duration-300"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/50">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 uppercase tracking-wider">
                {config.category}
              </span>
            </div>
            <h3 className="mt-1 text-[16px] font-bold text-slate-900">{config.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Drawer Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* Main Stat Banner */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 flex items-center justify-between">
            <div>
              <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                Current Reported Value ({data.period})
              </span>
              <div className="mt-0.5 text-[22px] font-mono font-bold text-indigo-950">
                {currentValStr}
              </div>
            </div>
            <div className="text-end">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                <CheckCircle2 size={12} /> Verified Audit
              </span>
            </div>
          </div>

          {/* Description */}
          <div>
            <h4 className="text-[12px] font-semibold text-slate-900 mb-1">Accounting Definition</h4>
            <p className="text-[12px] leading-relaxed text-slate-600">{config.description}</p>
          </div>

          {/* Formula & Calculation Logic */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <h4 className="text-[12px] font-semibold text-slate-900 flex items-center gap-1.5">
              <Calculator size={14} className="text-indigo-600" />
              Formula Specification
            </h4>
            <div className="rounded-lg bg-white border border-slate-200 p-3 font-mono text-[12px] text-indigo-900 font-semibold">
              {config.formula}
            </div>
            <p className="text-[11px] text-slate-500">
              Evaluated on the centralized Decimal engine to eliminate floating-point precision error.
            </p>
          </div>

          {/* Contributing GL Accounts */}
          {config.contributingAccounts.length > 0 && (
            <div>
              <h4 className="text-[12px] font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
                <Layers size={14} className="text-indigo-600" />
                Underlying General Ledger Accounts
              </h4>
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-start text-[11px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <tr>
                      <th className="py-2 px-3 text-start">Account Code</th>
                      <th className="py-2 px-3 text-start">Account Name</th>
                      <th className="py-2 px-3 text-start">Section</th>
                      <th className="py-2 px-3 text-end">Ledger Link</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {config.contributingAccounts.map((acc) => (
                      <tr key={acc.code} className="hover:bg-slate-50/60">
                        <td className="py-2 px-3 font-mono font-semibold text-slate-800">
                          {acc.code}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-700">{acc.name}</td>
                        <td className="py-2 px-3 text-slate-500">{acc.section}</td>
                        <td className="py-2 px-3 text-end">
                          <Link
                            href={`/accounts/general-ledger?to=${data.as_of}`}
                            className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium"
                          >
                            <span>Inspect</span>
                            <ExternalLink size={11} />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Historical Trend Preview Table */}
          {trendMonths.length > 0 && (
            <div>
              <h4 className="text-[12px] font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
                <Calendar size={14} className="text-indigo-600" />
                Historical Monthly Trajectory
              </h4>
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-start text-[11px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <tr>
                      <th className="py-2 px-3 text-start">Period</th>
                      <th className="py-2 px-3 text-end">Recorded Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trendMonths.slice(-6).map((m) => {
                      let valDisplay = '—';
                      if (config.isDays && m[metricKey] !== undefined && m[metricKey] !== null) {
                        valDisplay = formatDays(m[metricKey]);
                      } else if (m[metricKey] !== undefined && m[metricKey] !== null) {
                        valDisplay = formatCurrencyAmount(m[metricKey], currency);
                      }

                      return (
                        <tr key={m.label} className="hover:bg-slate-50/60">
                          <td className="py-2 px-3 font-medium text-slate-700">{m.label}</td>
                          <td className="py-2 px-3 text-end font-mono font-semibold text-slate-900">
                            {valDisplay}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Drawer Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <span className="text-[11px] text-slate-400">
            Source: General Ledger Posted Records · Ind AS Compliant
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-slate-800 transition"
          >
            Close Drawer
          </button>
        </div>
      </div>
    </div>
  );
}
