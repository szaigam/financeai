'use client';

import React from 'react';
import {
  X,
  ExternalLink,
  BookOpen,
  Calendar,
  Layers,
  ArrowRight,
  ShieldCheck,
  FileText,
} from 'lucide-react';
import Link from 'next/link';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { FinancialSourceLineage } from './financial-source-lineage';
import { useWorkspace } from '@/lib/context';

export interface DrilldownVoucher {
  id: string;
  journalNumber: number | string;
  journalDate: string;
  narration: string;
  debit: number;
  credit: number;
  runningBalance: number;
  reference?: string;
}

export interface FinancialDrilldownPanelProps {
  isOpen: boolean;
  onClose: () => void;
  accountCode: string;
  accountName: string;
  openingBalance: number;
  periodDebit: number;
  periodCredit: number;
  closingBalance: number;
  currency?: string;
  periodLabel?: string;
  vouchers?: DrilldownVoucher[];
  normalSide?: 'DEBIT' | 'CREDIT';
}

export function FinancialDrilldownPanel({
  isOpen,
  onClose,
  accountCode,
  accountName,
  openingBalance,
  periodDebit,
  periodCredit,
  closingBalance,
  currency: currencyProp,
  periodLabel = 'Current Period',
  vouchers = [],
  normalSide = 'DEBIT',
}: FinancialDrilldownPanelProps) {
  const { entity } = useWorkspace();
  const currency = currencyProp ?? entity.functional_currency;
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="w-full max-w-2xl bg-white shadow-2xl h-full flex flex-col justify-between overflow-hidden">
        {/* Panel Header */}
        <div className="p-5 border-b border-slate-200 bg-slate-50/50">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-100">
                  <BookOpen size={14} />
                </span>
                <span className="font-mono text-[12px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                  {accountCode}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Level 3 Audit Evidence
                </span>
              </div>
              <h3 className="mt-1 text-[16px] font-bold text-slate-900">{accountName}</h3>
              <p className="text-[11px] text-slate-500">
                Posted journal vouchers, source transactions, and debit/credit ledger roll-forward for {periodLabel}.
              </p>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mt-3">
            <FinancialSourceLineage
              metricId={`GL_ACCOUNT_${accountCode}`}
              version="Immutable Journal Ledger"
              formula="Opening + Σ Debits − Σ Credits = Closing"
              sourceAccounts={[accountCode]}
            />
          </div>
        </div>

        {/* Ledger Balance Summary Card */}
        <div className="p-5 border-b border-slate-100 bg-white">
          <div className="grid grid-cols-4 gap-2 rounded-xl bg-slate-50 p-3.5 border border-slate-200 text-center">
            <div>
              <span className="block text-[10px] font-semibold uppercase text-slate-400">Opening</span>
              <span className="mt-0.5 block font-mono text-[13px] font-bold text-slate-800">
                {formatCurrencyAmount(openingBalance, currency)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-semibold uppercase text-slate-400">Debits</span>
              <span className="mt-0.5 block font-mono text-[13px] font-bold text-emerald-700">
                +{formatCurrencyAmount(periodDebit, currency)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-semibold uppercase text-slate-400">Credits</span>
              <span className="mt-0.5 block font-mono text-[13px] font-bold text-rose-700">
                -{formatCurrencyAmount(periodCredit, currency)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-semibold uppercase text-slate-400">Closing</span>
              <span className="mt-0.5 block font-mono text-[13px] font-bold text-indigo-900">
                {formatCurrencyAmount(closingBalance, currency)}
              </span>
            </div>
          </div>
        </div>

        {/* Posted Journal Vouchers Table */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-[13px] font-bold text-slate-800 flex items-center gap-1.5">
              <FileText size={14} className="text-slate-500" />
              <span>Posted Double-Entry Journal Lines ({vouchers.length})</span>
            </h4>
          </div>

          {vouchers.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              No journal transactions recorded in this period for account {accountCode}.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-start text-[11.5px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="py-2.5 px-3 text-start">Date</th>
                    <th className="py-2.5 px-3 text-start">Voucher</th>
                    <th className="py-2.5 px-3 text-start">Narration</th>
                    <th className="py-2.5 px-3 text-end">Debit</th>
                    <th className="py-2.5 px-3 text-end">Credit</th>
                    <th className="py-2.5 px-3 text-end">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vouchers.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/60 transition">
                      <td className="py-2 px-3 text-slate-500 font-mono whitespace-nowrap">{v.journalDate}</td>
                      <td className="py-2 px-3 font-mono font-medium text-indigo-600">
                        <Link href={`/accounts/journals/${v.id}`} className="hover:underline">
                          #{v.journalNumber}
                        </Link>
                      </td>
                      <td className="py-2 px-3 text-slate-700 max-w-[180px] truncate" title={v.narration}>
                        {v.narration}
                      </td>
                      <td className="py-2 px-3 text-end font-mono text-slate-800">
                        {v.debit > 0 ? formatCurrencyAmount(v.debit, currency) : '—'}
                      </td>
                      <td className="py-2 px-3 text-end font-mono text-slate-800">
                        {v.credit > 0 ? formatCurrencyAmount(v.credit, currency) : '—'}
                      </td>
                      <td className="py-2 px-3 text-end font-mono font-bold text-slate-900">
                        {formatCurrencyAmount(v.runningBalance, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Panel Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between">
          <Link
            href={`/accounts/ledger?account=${accountCode}`}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-indigo-600 hover:text-indigo-800 transition"
          >
            <span>Open Complete Ledger History</span>
            <ExternalLink size={13} />
          </Link>

          <button
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
          >
            Close Drilldown
          </button>
        </div>
      </div>
    </div>
  );
}
