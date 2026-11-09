'use client';

import React from 'react';
import {
  Calculator,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  HelpCircle,
  Layers,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/lib/context';

export interface FormulaBreakdownStep {
  label: string;
  expression: string;
  value: string | number;
  note?: string;
}

export interface FormulaTransparencyData {
  id?: string;
  title: string;
  category?: string;
  value: number | string | null;
  previousValue?: number | string | null;
  changePct?: number | string | null;
  unit?: string;
  currency?: string;
  formula?: string;
  explanation?: string;
  sourceAccounts?: string[];
  benchmark?: string;
  steps?: FormulaBreakdownStep[];
  numerator?: { label: string; value: number | string; accounts?: string[] };
  denominator?: { label: string; value: number | string; accounts?: string[] };
  standard?: string;
}

export interface FormulaTransparencyModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: FormulaTransparencyData | null;
}

export function FormulaTransparencyModal({
  isOpen,
  onClose,
  data,
}: FormulaTransparencyModalProps) {
  const { entity, period } = useWorkspace();
  const [copied, setCopied] = React.useState(false);

  if (!isOpen || !data) return null;

  const currencySymbol =
    data.currency === 'INR'
      ? '₹'
      : data.currency === 'USD'
      ? '$'
      : data.currency === 'EUR'
      ? '€'
      : data.currency === 'GBP'
      ? '£'
      : data.currency || entity.functional_currency;

  const formattedVal =
    data.value !== null && data.value !== undefined
      ? typeof data.value === 'number'
        ? data.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : data.value
      : '—';

  const formattedPrev =
    data.previousValue !== null && data.previousValue !== undefined
      ? typeof data.previousValue === 'number'
        ? data.previousValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : data.previousValue
      : null;

  const numChange =
    typeof data.changePct === 'number'
      ? data.changePct
      : data.changePct
      ? Number(String(data.changePct).replace(/%/g, ''))
      : null;

  const copyFormula = () => {
    if (data.formula) {
      navigator.clipboard.writeText(`${data.title}: ${data.formula}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in-50"
    >
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 shadow-2xs">
              <Calculator size={20} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-[16px] font-bold text-slate-900">{data.title}</h3>
                {data.category && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 border border-slate-200">
                    {data.category}
                  </span>
                )}
              </div>
              <p className="text-[12px] text-slate-500">
                {entity.name} · {period?.name ?? 'Active Period'} · {data.standard || entity.accounting_standard || 'Ind AS / IFRS'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div className="max-h-[75vh] overflow-y-auto p-6 space-y-5">
          {/* Metric Summary Card */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/40 p-4">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Current Reported Value
              </span>
              <div className="mt-1 flex items-baseline gap-1 font-mono">
                {data.currency && <span className="text-[17px] font-bold text-slate-800">{currencySymbol}</span>}
                <span className="text-[26px] font-extrabold tracking-tight text-slate-900">
                  {formattedVal}
                </span>
                {data.unit && <span className="text-[13px] font-medium text-slate-500">{data.unit}</span>}
              </div>
              {data.explanation && (
                <p className="mt-1.5 text-[12px] text-slate-600 leading-relaxed">
                  {data.explanation}
                </p>
              )}
            </div>

            <div className="border-t sm:border-t-0 sm:border-l border-slate-200 sm:ps-4 flex flex-col justify-center space-y-2">
              {formattedPrev !== null && (
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Prior Period Benchmark
                  </span>
                  <div className="flex items-center gap-2 mt-0.5 font-mono text-[14px] text-slate-700">
                    <span>
                      {data.currency ? currencySymbol : ''}
                      {formattedPrev}
                      {data.unit ? ` ${data.unit}` : ''}
                    </span>
                    {numChange !== null && (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          numChange >= 0
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {numChange >= 0 ? '+' : ''}
                        {numChange.toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>
              )}

              {data.benchmark && (
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Target / Industry Threshold
                  </span>
                  <p className="font-mono text-[13px] font-bold text-indigo-700">{data.benchmark}</p>
                </div>
              )}
            </div>
          </div>

          {/* Mathematical Formula Box */}
          {data.formula && (
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                  <Calculator size={14} className="text-indigo-600" />
                  Deterministic Accounting Formula
                </span>
                <button
                  type="button"
                  onClick={copyFormula}
                  className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-[11px] font-semibold text-indigo-600 border border-indigo-200 shadow-2xs hover:bg-indigo-50 transition"
                >
                  {copied ? <CheckCircle2 size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  <span>{copied ? 'Copied' : 'Copy Formula'}</span>
                </button>
              </div>
              <div className="font-mono text-[13.5px] font-bold text-slate-900 bg-white p-3 rounded-lg border border-indigo-100 shadow-2xs">
                {data.formula}
              </div>
            </div>
          )}

          {/* Numerator / Denominator Step Breakdown if available */}
          {(data.numerator || data.denominator) && (
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <span className="text-[12px] font-bold uppercase tracking-wider text-slate-800">
                Formula Variables &amp; Inputs
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                {data.numerator && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                    <span className="text-[11px] font-bold uppercase text-slate-500">Numerator</span>
                    <p className="font-semibold text-slate-800 mt-0.5">{data.numerator.label}</p>
                    <p className="font-mono text-[14px] font-bold text-slate-900 mt-1">
                      {currencySymbol} {typeof data.numerator.value === 'number' ? data.numerator.value.toLocaleString() : data.numerator.value}
                    </p>
                    {data.numerator.accounts && data.numerator.accounts.length > 0 && (
                      <p className="text-[11px] text-slate-500 mt-1 truncate">
                        Accounts: {data.numerator.accounts.join(', ')}
                      </p>
                    )}
                  </div>
                )}

                {data.denominator && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                    <span className="text-[11px] font-bold uppercase text-slate-500">Denominator</span>
                    <p className="font-semibold text-slate-800 mt-0.5">{data.denominator.label}</p>
                    <p className="font-mono text-[14px] font-bold text-slate-900 mt-1">
                      {currencySymbol} {typeof data.denominator.value === 'number' ? data.denominator.value.toLocaleString() : data.denominator.value}
                    </p>
                    {data.denominator.accounts && data.denominator.accounts.length > 0 && (
                      <p className="text-[11px] text-slate-500 mt-1 truncate">
                        Accounts: {data.denominator.accounts.join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* General Ledger Source Accounts */}
          {data.sourceAccounts && data.sourceAccounts.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-slate-800 mb-2">
                <Layers size={14} className="text-slate-500" />
                <span>Underlying General Ledger Accounts</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {data.sourceAccounts.map((acct, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700"
                  >
                    <ShieldCheck size={11} className="text-emerald-600" />
                    {acct}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Audit Verification Note */}
          <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-[11.5px] text-slate-600">
            <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-800">100% Deterministic &amp; Auditable Calculation</p>
              <p className="mt-0.5 text-slate-500">
                All metrics are computed directly by the FinAI calculation engine from posted double-entry journal entries in the General Ledger. No estimations or fabricated figures.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-6 py-3.5">
          <span className="text-[11.5px] text-slate-500">
            Traceable to General Ledger
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-[12px] font-semibold text-white shadow-sm hover:bg-indigo-700 transition"
          >
            Close Drilldown
          </button>
        </div>
      </div>
    </div>
  );
}
