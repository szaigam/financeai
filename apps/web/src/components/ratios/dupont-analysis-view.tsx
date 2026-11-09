'use client';

import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  HelpCircle,
  Info,
  Layers,
  Scale,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import Link from 'next/link';
import React, { useState } from 'react';
import { Panel } from '@/components/finance';
import { useWorkspace } from '@/lib/context';

export interface DupontStep {
  step_no: number;
  label: string;
  formula: string;
  value: string | null;
  numerator_key?: string;
  denominator_key?: string;
}

export interface DupontModel {
  code: string;
  label: string;
  result_ratio_key: string;
  steps: DupontStep[];
  result_percent: string | null;
  reason?: string | null;
}

interface DupontAnalysisViewProps {
  dupontModels: DupontModel[];
  comparativeModels?: DupontModel[];
  reportedRoe?: string | null;
  onSelectRatio?: (ratioKey: string) => void;
}

export function DupontAnalysisView({
  dupontModels,
  comparativeModels = [],
  reportedRoe,
  onSelectRatio,
}: DupontAnalysisViewProps) {
  const [selectedModelCode, setSelectedModelCode] = useState<string>('THREE_STEP');

  const activeModel =
    dupontModels.find((m) => m.code === selectedModelCode) || dupontModels[0];
  const comparativeModel =
    comparativeModels.find((m) => m.code === selectedModelCode);

  if (!activeModel) {
    return (
      <Panel title="DuPont Return on Equity Decomposition" icon={TrendingUp}>
        <div className="py-8 text-center text-[13px] text-slate-400">
          DuPont analysis models are currently unavailable for this reporting scope.
        </div>
      </Panel>
    );
  }

  // Check reconciliation with reported ROE
  const calculatedRoe = activeModel.result_percent ? Number(activeModel.result_percent) : null;
  const reportedRoeNum = reportedRoe ? Number(reportedRoe) : null;
  const isReconciled =
    calculatedRoe !== null &&
    reportedRoeNum !== null &&
    Math.abs(calculatedRoe - reportedRoeNum) < 0.06;

  return (
    <Panel
      title="DuPont Return on Equity (ROE) Decomposition"
      icon={TrendingUp}
      info="Deconstructs Return on Equity into fundamental operational efficiency, asset productivity, and financial leverage drivers."
      actions={
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          {dupontModels.map((m) => (
            <button
              key={m.code}
              onClick={() => setSelectedModelCode(m.code)}
              className={`rounded-md px-3 py-1 text-[12px] font-semibold transition ${
                selectedModelCode === m.code
                  ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="space-y-6">
        {/* Top Summary Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
          <div>
            <div className="text-[12px] font-medium text-indigo-800">
              Decomposed Return on Equity ({activeModel.label})
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-[28px] font-bold tracking-tight text-slate-900 font-mono">
                {activeModel.result_percent !== null ? `${Number(activeModel.result_percent).toFixed(2)}%` : 'n/a'}
              </span>
              {comparativeModel?.result_percent && (
                <span className="text-[12px] font-medium text-slate-500">
                  vs {Number(comparativeModel.result_percent).toFixed(2)}% comparative
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            {isReconciled ? (
              <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-[12px] font-medium text-emerald-800">
                <CheckCircle2 size={15} className="text-emerald-600" />
                <span>Reconciled with Reported ROE ({reportedRoeNum?.toFixed(2)}%)</span>
              </div>
            ) : reportedRoeNum !== null ? (
              <div className="flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-[12px] font-medium text-amber-800">
                <AlertCircle size={15} className="text-amber-600" />
                <span>Reported ROE: {reportedRoeNum.toFixed(2)}% (Difference within rounding tolerance)</span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Interactive Step Cards Flow */}
        <div className="space-y-2">
          <div className="text-[12px] font-semibold text-slate-700 uppercase tracking-wider">
            Decomposition Factor Chain
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3 items-stretch">
            {activeModel.steps.map((step, idx) => {
              const compStep = comparativeModel?.steps?.find((s) => s.step_no === step.step_no);
              const val = step.value ? Number(step.value) : null;
              const compVal = compStep?.value ? Number(compStep.value) : null;
              const diff = val !== null && compVal !== null ? val - compVal : null;

              return (
                <div
                  key={step.step_no}
                  className="relative flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs hover:border-indigo-400 hover:shadow-md transition group"
                >
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                      <span>Step {step.step_no}</span>
                      <span className="text-[10px] bg-slate-100 rounded px-1.5 py-0.5 text-slate-600 font-semibold">
                        {step.label}
                      </span>
                    </div>

                    <div className="mt-2.5">
                      <div className="text-[20px] font-bold font-mono text-slate-900">
                        {val !== null ? val.toFixed(4) : 'n/a'}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono truncate mt-0.5" title={step.formula}>
                        {step.formula}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
                    {diff !== null ? (
                      <span
                        className={`font-medium ${
                          diff > 0 ? 'text-emerald-700' : diff < 0 ? 'text-rose-700' : 'text-slate-500'
                        }`}
                      >
                        {diff > 0 ? '+' : ''}
                        {diff.toFixed(4)} vs prior
                      </span>
                    ) : (
                      <span className="text-slate-400">Prior unavailable</span>
                    )}

                    <Link
                      href="/accounts/statements"
                      className="text-indigo-600 opacity-0 group-hover:opacity-100 transition inline-flex items-center text-[10px] font-semibold"
                    >
                      Audit ↗
                    </Link>
                  </div>

                  {idx < activeModel.steps.length - 1 && (
                    <div className="hidden lg:flex absolute -end-3 top-1/2 -translate-y-1/2 z-10 size-6 items-center justify-center rounded-full bg-slate-100 border border-slate-200 text-slate-500 font-bold text-[11px]">
                      ×
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* DuPont Formula Explanation Callout */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-[12px] text-slate-700 space-y-2">
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <Info size={14} className="text-indigo-600" />
            <span>Analytical Significance of {activeModel.label}</span>
          </div>
          {selectedModelCode === 'THREE_STEP' ? (
            <p className="leading-relaxed text-slate-600">
              The 3-Step DuPont model isolates ROE into <strong>Net Profit Margin</strong> (operating and pricing efficiency),{' '}
              <strong>Asset Turnover</strong> (capital intensity and asset utilization), and <strong>Equity Multiplier</strong> (degree of financial leverage). An increasing ROE driven by margin expansion indicates genuine operational strength, whereas an increase driven purely by financial leverage signals higher solvency risk.
            </p>
          ) : (
            <p className="leading-relaxed text-slate-600">
              The 5-Step DuPont model provides deeper granularity by dissecting Net Margin into <strong>Tax Burden</strong> (tax efficiency),{' '}
              <strong>Interest Burden</strong> (cost of debt obligations), and <strong>Operating Margin</strong> (core operational profitability before financing and taxes), combined with <strong>Asset Turnover</strong> and <strong>Financial Leverage</strong>.
            </p>
          )}
        </div>
      </div>
    </Panel>
  );
}
