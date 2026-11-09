'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { useWorkspace } from '@/lib/context';
import { formatCurrencyAmount, type SubledgerReconciliationCheck } from './types';

interface ReconciliationProps {
  receivablesCheck: SubledgerReconciliationCheck;
  payablesCheck: SubledgerReconciliationCheck;
  currency: string;
  asOf: string;
}

export function WorkingCapitalReconciliation({
  receivablesCheck,
  payablesCheck,
  currency,
  asOf,
}: ReconciliationProps) {
  const { can } = useWorkspace();

  const cards = [
    {
      type: 'AR',
      title: 'Accounts Receivable Subledger Reconciliation',
      defaultAccountCode: '1100',
      defaultAccountName: 'Trade receivables',
      controlAccount: receivablesCheck.control_account,
      subledgerTotal: Number(receivablesCheck.subledger_total || 0),
      controlBalance: Number(receivablesCheck.control_balance || 0),
      difference: Math.abs(Number(receivablesCheck.difference || 0)),
      isReconciled: Boolean(receivablesCheck.reconciled),
      explanation: receivablesCheck.reconciled
        ? 'All open customer invoices tie out perfectly to the posted General Ledger trade receivables control account.'
        : 'Discrepancy detected between open unpaid customer invoice balances and the General Ledger control balance. This commonly occurs due to direct manual journals, unallocated customer receipts, or backdated entries.',
      ledgerLinkText: 'Inspect Trade Receivables GL Entries',
    },
    {
      type: 'AP',
      title: 'Accounts Payable Subledger Reconciliation',
      defaultAccountCode: '2000',
      defaultAccountName: 'Trade payables',
      controlAccount: payablesCheck.control_account,
      subledgerTotal: Number(payablesCheck.subledger_total || 0),
      controlBalance: Number(payablesCheck.control_balance || 0),
      difference: Math.abs(Number(payablesCheck.difference || 0)),
      isReconciled: Boolean(payablesCheck.reconciled),
      explanation: payablesCheck.reconciled
        ? 'All open vendor bills tie out perfectly to the posted General Ledger trade payables control account.'
        : 'Discrepancy detected between open vendor bill schedules and the General Ledger control balance. Review unposted payment vouchers, debit notes, or direct ledger adjustments.',
      ledgerLinkText: 'Inspect Trade Payables GL Entries',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
            <Scale size={16} className="text-indigo-600" />
            Subledger Control Account Reconciliation
          </h3>
          <p className="text-[11px] text-slate-500">
            Automated verification verifying that operational subledger documents tie out to General Ledger control accounts as of {asOf}.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {cards.map((card) => {
          const accId = card.controlAccount?.id;
          const accCode = card.controlAccount?.code || card.defaultAccountCode;
          const accName = card.controlAccount?.name || card.defaultAccountName;

          return (
            <div
              key={card.type}
              className={`rounded-xl border p-5 shadow-sm transition-all ${
                card.isReconciled
                  ? 'border-emerald-200 bg-white hover:border-emerald-300'
                  : 'border-amber-200 bg-amber-50/20 hover:border-amber-300'
              }`}
            >
              {/* Card Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex size-9 items-center justify-center rounded-lg ${
                      card.isReconciled
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {card.isReconciled ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
                  </span>
                  <div>
                    <h4 className="text-[13px] font-semibold text-slate-900">
                      {card.title}
                    </h4>
                    <span className="text-[11px] font-mono text-slate-500">
                      GL Control: {accCode} · {accName}
                    </span>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase ${
                    card.isReconciled
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  <span
                    className={`size-1.5 rounded-full ${
                      card.isReconciled ? 'bg-emerald-600' : 'bg-amber-600'
                    }`}
                  />
                  {card.isReconciled ? 'Reconciled & Tied' : 'Variance Detected'}
                </span>
              </div>

              {/* Three Stat Columns: Subledger Total, GL Control, Difference */}
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg bg-slate-50 p-3 border border-slate-100">
                <div className="min-w-0">
                  <span className="block text-[10px] font-medium text-slate-400 uppercase tracking-wider truncate">
                    Subledger Open Items
                  </span>
                  <span
                    className="mt-0.5 block font-mono text-[13px] font-bold text-slate-800 truncate"
                    title={formatCurrencyAmount(card.subledgerTotal, currency)}
                  >
                    {formatCurrencyAmount(card.subledgerTotal, currency)}
                  </span>
                </div>

                <div className="min-w-0">
                  <span className="block text-[10px] font-medium text-slate-400 uppercase tracking-wider truncate">
                    GL Control Balance
                  </span>
                  <span
                    className="mt-0.5 block font-mono text-[13px] font-bold text-slate-800 truncate"
                    title={formatCurrencyAmount(card.controlBalance, currency)}
                  >
                    {formatCurrencyAmount(card.controlBalance, currency)}
                  </span>
                </div>

                <div className="min-w-0">
                  <span className="block text-[10px] font-medium text-slate-400 uppercase tracking-wider truncate">
                    Reconciliation Variance
                  </span>
                  <span
                    className={`mt-0.5 block font-mono text-[13px] font-bold truncate ${
                      card.difference === 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                    title={formatCurrencyAmount(card.difference, currency)}
                  >
                    {formatCurrencyAmount(card.difference, currency)}
                  </span>
                </div>
              </div>

              {/* Diagnosis and Accounting Rationale */}
              <p className="mt-3 text-[11px] leading-relaxed text-slate-600">
                {card.explanation}
              </p>

              {/* Actions Footer */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <Link
                  href={
                    accId
                      ? `/accounts/ledger?account=${accId}&to=${asOf}`
                      : `/accounts/general-ledger?to=${asOf}`
                  }
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 transition"
                >
                  <span>{card.ledgerLinkText}</span>
                  <ExternalLink size={12} />
                </Link>

                {!card.isReconciled && can('journal.create') && (
                  <Link
                    href={`/accounts/journals/new?narration=${encodeURIComponent(
                      `Subledger reconciliation adjustment for ${accCode} as of ${asOf}`
                    )}`}
                    className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-amber-700 transition"
                  >
                    <Plus size={12} />
                    <span>Create Adjusting Journal</span>
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
