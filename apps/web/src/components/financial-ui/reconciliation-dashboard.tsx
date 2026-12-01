'use client';

import React from 'react';
import Link from 'next/link';
import {
  Scale,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Plus,
  ArrowRight,
  ShieldCheck,
  Building2,
} from 'lucide-react';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { FinancialSourceLineage } from './financial-source-lineage';
import { useWorkspace } from '@/lib/context';

export interface ReconciliationItem {
  id: string;
  name: string;
  subledgerName: string;
  controlAccountCode: string;
  controlAccountName: string;
  subledgerTotal: number;
  controlBalance: number;
  difference: number;
  isReconciled: boolean;
  /** No document has ever been recorded in the sub-ledger, so there is nothing to tie the control account to. */
  notInUse?: boolean;
  explanation: string;
  glHref: string;
  adjustingNarration?: string;
}

export interface ReconciliationDashboardProps {
  items: ReconciliationItem[];
  currency?: string;
  asOf?: string;
  className?: string;
}

export function ReconciliationDashboard({
  items,
  currency: currencyProp,
  asOf = 'Current Period',
  className = '',
}: ReconciliationDashboardProps) {
  const { can, entity } = useWorkspace();
  const currency = currencyProp ?? entity.functional_currency;
  // Worked out from the checks themselves: a sub-ledger not in use is neither a pass nor a variance.
  const checked = items.filter((i) => !i.notInUse);
  const variances = checked.filter((i) => !i.isReconciled);
  const allReconciled = checked.length > 0 && variances.length === 0;
  const noneInUse = checked.length === 0;

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Top Overview Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100">
            <Scale size={20} />
          </div>
          <div>
            <h3 className="text-[14px] font-bold text-slate-900 flex items-center gap-2">
              Accounting Subledger & Control Account Diagnostics
            </h3>
            <p className="text-[11px] text-slate-500">
              Automated reconciliation verifying that operational subledgers tie out to General Ledger control accounts as of {asOf}.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider border ${
              noneInUse
                ? 'bg-slate-50 text-slate-700 border-slate-200'
                : allReconciled
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {allReconciled ? <CheckCircle2 size={13} /> : noneInUse ? <Scale size={13} /> : <AlertTriangle size={13} />}
            {noneInUse ? 'No Sub-ledger In Use' : allReconciled ? 'All Control Accounts Reconciled' : `${variances.length} Variance${variances.length > 1 ? 's' : ''} Require Review`}
          </span>
          <FinancialSourceLineage
            metricId="SUBLEDGER_GL_TIE_OUT"
            formula="Subledger Open Total − GL Control Balance ≡ 0.00"
            validationStatus={noneInUse ? undefined : allReconciled ? 'VERIFIED' : 'UNRECONCILED'}
          />
        </div>
      </div>

      {/* Grid of Control Account Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((item) => (
          <div
            key={item.id}
            className={`rounded-xl border p-4.5 bg-white shadow-xs transition-all duration-200 hover:shadow-md flex flex-col justify-between ${
              item.notInUse || item.isReconciled
                ? 'border-slate-200 hover:border-slate-300'
                : 'border-amber-200 bg-amber-50/10 hover:border-amber-300'
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <h4 className="text-[13px] font-bold text-slate-900">{item.name}</h4>
                  <span className="text-[11px] font-mono text-slate-500">
                    GL: {item.controlAccountCode} · {item.controlAccountName}
                  </span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    item.notInUse
                      ? 'bg-slate-100 text-slate-700'
                      : item.isReconciled
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  <span className={`size-1.5 rounded-full ${item.notInUse ? 'bg-slate-500' : item.isReconciled ? 'bg-emerald-600' : 'bg-amber-600'}`} />
                  {item.notInUse ? 'Not in use' : item.isReconciled ? 'Tied' : 'Variance'}
                </span>
              </div>

              {/* Stat breakdown */}
              <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 border border-slate-100 text-center">
                <div className="min-w-0">
                  <span className="block text-[9.5px] font-semibold text-slate-400 uppercase tracking-tight truncate">
                    Subledger
                  </span>
                  <span className="mt-0.5 block font-mono text-[11.5px] font-bold text-slate-800 truncate" title={formatCurrencyAmount(item.subledgerTotal, currency)}>
                    {formatCurrencyAmount(item.subledgerTotal, currency)}
                  </span>
                </div>

                <div className="min-w-0">
                  <span className="block text-[9.5px] font-semibold text-slate-400 uppercase tracking-tight truncate">
                    GL Control
                  </span>
                  <span className="mt-0.5 block font-mono text-[11.5px] font-bold text-slate-800 truncate" title={formatCurrencyAmount(item.controlBalance, currency)}>
                    {formatCurrencyAmount(item.controlBalance, currency)}
                  </span>
                </div>

                <div className="min-w-0">
                  <span className="block text-[9.5px] font-semibold text-slate-400 uppercase tracking-tight truncate">
                    Variance
                  </span>
                  {/* With no sub-ledger in use there is no reconciling difference to show. */}
                  <span
                    className={`mt-0.5 block font-mono text-[11.5px] font-bold truncate ${
                      item.notInUse ? 'text-slate-500' : item.difference === 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                    title={item.notInUse ? 'Not applicable' : formatCurrencyAmount(item.difference, currency)}
                  >
                    {item.notInUse ? 'n/a' : formatCurrencyAmount(item.difference, currency)}
                  </span>
                </div>
              </div>

              <p className="mt-2.5 text-[10.5px] leading-relaxed text-slate-600 line-clamp-3" title={item.explanation}>
                {item.explanation}
              </p>
            </div>

            {/* Actions footer */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
              <Link
                href={item.glHref}
                className="font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 transition"
              >
                <span>Inspect GL</span>
                <ExternalLink size={11} />
              </Link>

              {!item.isReconciled && !item.notInUse && can('journal.create') && (
                <Link
                  href={`/accounts/journals/new?narration=${encodeURIComponent(
                    item.adjustingNarration || `Reconciliation adjustment for ${item.controlAccountCode} as of ${asOf}`
                  )}`}
                  className="inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-0.5 text-[10.5px] font-semibold text-white shadow-2xs hover:bg-amber-700 transition"
                >
                  <Plus size={11} />
                  <span>Adjust Journal</span>
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
