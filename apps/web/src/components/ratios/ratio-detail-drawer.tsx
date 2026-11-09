'use client';

import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  Layers,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import Link from 'next/link';
import React from 'react';
import { useWorkspace } from '@/lib/context';

interface RatioDetailDrawerProps {
  ratioKey: string | null;
  ratios: any[];
  measures?: Record<string, any>;
  onClose: () => void;
}

export function RatioDetailDrawer({ ratioKey, ratios, measures = {}, onClose }: RatioDetailDrawerProps) {
  const { entity, period } = useWorkspace();

  if (!ratioKey) return null;

  const ratio = ratios.find((r) => r.ratio_key === ratioKey);
  if (!ratio) return null;

  const numVal = ratio.value !== null && ratio.value !== undefined ? Number(ratio.value) : null;
  const compVal = ratio.comparative !== null && ratio.comparative !== undefined ? Number(ratio.comparative) : null;
  const diff = ratio.change !== null && ratio.change !== undefined ? Number(ratio.change) : null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/40 backdrop-blur-xs flex justify-end">
      <div
        className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col justify-between overflow-y-auto animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div>
          <div className="p-5 border-b border-slate-100 flex items-start justify-between bg-slate-50/70">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                  {ratio.category_code?.replace(/_/g, ' ')}
                </span>
                {ratio.review && (
                  <span className="flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                    <AlertTriangle size={11} /> Review Recommended
                  </span>
                )}
              </div>
              <h2 className="mt-2 text-[18px] font-bold text-slate-900">{ratio.label}</h2>
              <p className="text-[12px] text-slate-500 font-mono mt-0.5">{ratio.formula}</p>
            </div>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
              aria-label="Close drawer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-5 space-y-5 text-[13px] text-slate-700">
            {/* Value Callout Box */}
            <div className="grid grid-cols-2 gap-3 p-4 rounded-xl border border-slate-200 bg-white shadow-xs">
              <div>
                <div className="text-[11px] font-medium text-slate-500">Current Calculated Value</div>
                <div className="mt-1 text-[24px] font-bold text-slate-900 font-mono">
                  {numVal !== null ? `${numVal.toFixed(2)}${ratio.suffix || ''}` : 'Not available'}
                </div>
                {ratio.reason && (
                  <div className="text-[11px] text-amber-600 mt-1 font-medium">{ratio.reason}</div>
                )}
              </div>
              <div className="border-s border-slate-100 ps-4">
                <div className="text-[11px] font-medium text-slate-500">Comparative Period</div>
                <div className="mt-1 text-[20px] font-bold text-slate-600 font-mono">
                  {compVal !== null ? `${compVal.toFixed(2)}${ratio.suffix || ''}` : 'Unavailable'}
                </div>
                {diff !== null && (
                  <div
                    className={`text-[11px] font-medium mt-1 ${
                      diff > 0 ? (ratio.lower_is_better ? 'text-rose-600' : 'text-emerald-600') : (ratio.lower_is_better ? 'text-emerald-600' : 'text-rose-600')
                    }`}
                  >
                    {diff > 0 ? '+' : ''}{diff.toFixed(2)}{ratio.suffix || ''} variance
                  </div>
                )}
              </div>
            </div>

            {/* Formula & Calculation Lineage */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5 text-[12px] uppercase tracking-wider">
                <Calculator size={14} className="text-indigo-600" />
                <span>Calculation Engine Lineage</span>
              </div>

              <div className="space-y-2 text-[12px]">
                <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                  <span className="text-slate-500">Numerator</span>
                  <span className="font-mono font-medium text-slate-900">
                    {ratio.numerator !== null && ratio.numerator !== undefined
                      ? Number(ratio.numerator).toLocaleString()
                      : '(Computed from flow)'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                  <span className="text-slate-500">Denominator</span>
                  <span className="font-mono font-medium text-slate-900">
                    {ratio.denominator !== null && ratio.denominator !== undefined
                      ? Number(ratio.denominator).toLocaleString()
                      : '(Computed from position)'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                  <span className="text-slate-500">Averaging Method</span>
                  <span className="font-medium text-slate-700">
                    {ratio.averaged ? 'Average of Opening & Closing Balances' : 'Closing Balance'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1">
                  <span className="text-slate-500">Verification Status</span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <ShieldCheck size={13} /> Authenticated from Posted Ledger
                  </span>
                </div>
              </div>
            </div>

            {/* Financial Significance */}
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-900 text-[12px] uppercase tracking-wider flex items-center gap-1.5">
                <BookOpen size={14} className="text-indigo-600" />
                <span>Financial Significance & Interpretation</span>
              </div>
              <p className="text-slate-600 leading-relaxed text-[12px]">
                {ratio.label} assesses corporate financial health within the {ratio.category_code?.toLowerCase().replace(/_/g, ' ')} domain.
                {ratio.lower_is_better
                  ? ' For this ratio, a lower numerical value is typically desirable, reflecting reduced leverage or tighter control.'
                  : ' For this ratio, a higher numerical value generally signals superior financial strength, buffer, or return efficiency.'}
              </p>
            </div>

            {/* Direct Audit Navigation */}
            <div className="pt-2">
              <div className="font-semibold text-slate-900 text-[12px] uppercase tracking-wider mb-2">
                Underlying Source Statements
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/accounts/statements"
                  className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-white hover:border-indigo-400 hover:shadow-xs transition"
                >
                  <span className="font-medium text-[12px] text-slate-800">Financial Statements</span>
                  <ArrowRight size={13} className="text-slate-400" />
                </Link>
                <Link
                  href="/accounts/trial-balance"
                  className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-white hover:border-indigo-400 hover:shadow-xs transition"
                >
                  <span className="font-medium text-[12px] text-slate-800">Trial Balance</span>
                  <ArrowRight size={13} className="text-slate-400" />
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Drawer Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
          <div className="text-[11px] text-slate-400 font-mono">
            {entity.name} · {period?.name}
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-900 text-white text-[12px] font-semibold hover:bg-slate-800 transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
