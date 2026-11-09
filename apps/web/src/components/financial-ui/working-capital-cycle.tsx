'use client';

import React from 'react';
import {
  ArrowRight,
  Clock,
  Coins,
  CreditCard,
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  HelpCircle,
  ExternalLink,
} from 'lucide-react';
import Link from 'next/link';
import { FinancialSourceLineage } from './financial-source-lineage';

export interface WorkingCapitalCycleProps {
  dso: number | string | null;
  dio: number | string | null;
  dpo: number | string | null;
  ccc: number | string | null;
  dsoPrior?: number | string | null;
  dioPrior?: number | string | null;
  dpoPrior?: number | string | null;
  cccPrior?: number | string | null;
  currency?: string;
  onSelectComponent?: (key: 'dso' | 'dio' | 'dpo' | 'ccc') => void;
  className?: string;
}

const fmt = (v: number | string | null | undefined): string => {
  if (v === null || v === undefined || v === '') return '—';
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  if (isNaN(n)) return '—';
  return `${n.toFixed(2)}d`;
};

export function WorkingCapitalCycle({
  dso,
  dio,
  dpo,
  ccc,
  dsoPrior,
  dioPrior,
  dpoPrior,
  cccPrior,
  currency,
  onSelectComponent,
  className = '',
}: WorkingCapitalCycleProps) {
  const dsoNum = dso !== null ? Number(dso) : 0;
  const dioNum = dio !== null ? Number(dio) : 0;
  const dpoNum = dpo !== null ? Number(dpo) : 0;
  const cccNum = ccc !== null ? Number(ccc) : dsoNum + dioNum - dpoNum;
  const operatingCycle = dsoNum + dioNum;

  const steps = [
    {
      key: 'dso' as const,
      name: 'Receivables Collection',
      abbr: 'DSO',
      operator: '',
      days: fmt(dso),
      priorDays: fmt(dsoPrior),
      formula: '(Trade Receivables ÷ Revenue) × Days',
      color: 'border-blue-200 bg-blue-50/30 text-blue-800',
      badgeColor: 'bg-blue-100 text-blue-800',
      icon: CreditCard,
      description: 'Days customer cash is locked up before invoice collection.',
      drillHref: '/accounts/receivables',
    },
    {
      key: 'dio' as const,
      name: 'Inventory Holding',
      abbr: 'DIO',
      operator: '+',
      days: fmt(dio),
      priorDays: fmt(dioPrior),
      formula: '(Average Inventory ÷ COGS) × Days',
      color: 'border-teal-200 bg-teal-50/30 text-teal-800',
      badgeColor: 'bg-teal-100 text-teal-800',
      icon: BarChart3,
      description: 'Days inventory remains in warehouse before delivery to clients.',
      drillHref: '/accounts/inventory',
    },
    {
      key: 'dpo' as const,
      name: 'Payables Payment Offset',
      abbr: 'DPO',
      operator: '−',
      days: fmt(dpo),
      priorDays: fmt(dpoPrior),
      formula: '(Trade Payables ÷ COGS) × Days',
      color: 'border-purple-200 bg-purple-50/30 text-purple-800',
      badgeColor: 'bg-purple-100 text-purple-800',
      icon: Coins,
      description: 'Days supplier credit finances operations before invoice settlement.',
      drillHref: '/accounts/payables',
    },
  ];

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      {/* Header with Title and Traceability */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 mb-4">
        <div>
          <h3 className="text-[14px] font-bold text-slate-800 flex items-center gap-2">
            <Clock size={16} className="text-indigo-600" />
            Cash Conversion Cycle Flow (Operating Turnaround Infographic)
          </h3>
          <p className="text-[11px] text-slate-500">
            How cash moves through operations: Customer credit + Inventory cycle minus Supplier financing.
          </p>
        </div>
        <FinancialSourceLineage
          metricId="CCC_TURNOVER_VELOCITY"
          version="Ind AS / IFRS Validated"
          formula="DSO + DIO − DPO"
          sourceAccounts={['1100', '1200', '2000', '4000', '5000']}
        />
      </div>

      {/* 4-Step Connecting Flow */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 relative">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          return (
            <div
              key={step.key}
              onClick={() => onSelectComponent?.(step.key)}
              className={`rounded-xl border p-4 transition-all duration-200 hover:shadow-md cursor-pointer flex flex-col justify-between ${step.color}`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 mb-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-bold">
                    <Icon size={14} />
                    <span>{step.name}</span>
                  </span>
                  <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${step.badgeColor}`}>
                    {step.operator} {step.abbr}
                  </span>
                </div>

                <div className="mt-2 flex items-baseline justify-between">
                  <div className="font-mono text-[22px] font-bold tracking-tight">
                    {step.days}
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono">
                    Prior: {step.priorDays}
                  </span>
                </div>

                <p className="mt-2 text-[10.5px] leading-relaxed text-slate-600">
                  {step.description}
                </p>
              </div>

              <div className="mt-3 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[10.5px]">
                <span className="text-slate-500 font-mono text-[9.5px] truncate max-w-[120px]" title={step.formula}>
                  {step.formula}
                </span>
                <Link
                  href={step.drillHref}
                  className="font-semibold text-indigo-600 hover:underline inline-flex items-center gap-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  Subledger <ExternalLink size={10} />
                </Link>
              </div>
            </div>
          );
        })}

        {/* Final Result Step: CCC */}
        <div
          onClick={() => onSelectComponent?.('ccc')}
          className="rounded-xl border-2 border-indigo-500 bg-indigo-50/30 p-4 shadow-sm transition-all duration-200 hover:shadow-md cursor-pointer flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-1 mb-2">
              <span className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-950">
                <Clock size={14} className="text-indigo-600" />
                <span>Cash Conversion Cycle</span>
              </span>
              <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                = CCC
              </span>
            </div>

            <div className="mt-2 flex items-baseline justify-between">
              <div className="font-mono text-[24px] font-extrabold tracking-tight text-indigo-950">
                {fmt(ccc)}
              </div>
              <span className="text-[10px] text-indigo-700 font-mono">
                Prior: {fmt(cccPrior)}
              </span>
            </div>

            <p className="mt-2 text-[10.5px] leading-relaxed text-slate-600">
              Net operating cash turnaround duration: cash is tied up for {fmt(ccc)} before turning into realized liquidity.
            </p>
          </div>

          <div className="mt-3 pt-2 border-t border-indigo-200/60 flex items-center justify-between text-[11px]">
            <span className="text-indigo-800 font-medium">
              Gross Operating: {fmt(operatingCycle)}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
              <CheckCircle2 size={10} /> Active
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
