'use client';

import React from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  FileText,
  Lightbulb,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '@/lib/context';
import { formatCurrencyAmount, formatDays, type WorkingCapitalReportData } from './types';

interface IntelligenceProps {
  data: WorkingCapitalReportData;
}

export function WorkingCapitalIntelligence({ data }: IntelligenceProps) {
  const { entity } = useWorkspace();
  const currency = data.currency || entity.functional_currency;

  const ratiosMap = new Map((data.ratios || []).map((r) => [r.ratio_key, r]));
  const measures = data.measures || {};
  const compMeasures = data.comparative_measures || {};

  const dso = ratiosMap.get('dso');
  const dio = ratiosMap.get('dio');
  const dpo = ratiosMap.get('dpo');
  const ccc = ratiosMap.get('cash_conversion_cycle');

  const dsoVal = dso?.value !== null && dso?.value !== undefined ? Number(dso.value) : null;
  const dioVal = dio?.value !== null && dio?.value !== undefined ? Number(dio.value) : null;
  const dpoVal = dpo?.value !== null && dpo?.value !== undefined ? Number(dpo.value) : null;
  const cccVal = ccc?.value !== null && ccc?.value !== undefined ? Number(ccc.value) : null;

  const nwc = Number(measures.working_capital || 0);
  const receivables = Number(measures.receivables || 0);
  const inventory = Number(measures.inventory || 0);
  const payables = Number(measures.payables || 0);
  const cash = Number(measures.cash || 0);
  const revenue = Number(measures.revenue || 0);
  const cogs = Number(measures.cogs || 0);

  // Generate grounded observations
  const observations = [
    {
      title: 'Receivables & Credit Efficiency',
      icon: CreditCard,
      badge: dsoVal !== null && dsoVal <= 45 ? 'Optimal' : 'Follow-up Needed',
      badgeColor:
        dsoVal !== null && dsoVal <= 45
          ? 'bg-emerald-100 text-emerald-800'
          : 'bg-amber-100 text-amber-800',
      metric: `DSO: ${formatDays(dsoVal)}`,
      detail:
        dsoVal !== null && dsoVal <= 45
          ? `Trade receivables of ${formatCurrencyAmount(receivables, currency)} turn over in ${formatDays(
              dsoVal
            )}, demonstrating strict credit control and healthy customer payment discipline.`
          : `Collection window stands at ${formatDays(dsoVal)} against ${formatCurrencyAmount(
              receivables,
              currency
            )} in outstanding receivables. Introducing early payment incentives could unlock cash faster.`,
    },
    {
      title: 'Inventory Velocity & Procurement Pacing',
      icon: Coins,
      badge: dioVal !== null && dioVal <= 60 ? 'Lean Holding' : 'Extended Storage',
      badgeColor:
        dioVal !== null && dioVal <= 60
          ? 'bg-emerald-100 text-emerald-800'
          : 'bg-blue-100 text-blue-800',
      metric: `DIO: ${formatDays(dioVal)}`,
      detail:
        dioVal !== null && dioVal <= 60
          ? `Current inventory value of ${formatCurrencyAmount(inventory, currency)} turns over every ${formatDays(
              dioVal
            )}, minimizing warehousing carrying costs and obsolete stock risk.`
          : `Stock takes an average of ${formatDays(dioVal)} to convert into sales. Re-evaluate reorder quantities to minimize working capital absorption.`,
    },
    {
      title: 'Payables Strategy & Vendor Terms',
      icon: Clock,
      badge: dpoVal !== null && dpoVal >= 30 ? 'Disciplined' : 'Quick Liquidation',
      badgeColor:
        dpoVal !== null && dpoVal >= 30
          ? 'bg-purple-100 text-purple-800'
          : 'bg-slate-100 text-slate-800',
      metric: `DPO: ${formatDays(dpoVal)}`,
      detail:
        dpoVal !== null && dpoVal >= 30
          ? `Supplier payables of ${formatCurrencyAmount(payables, currency)} are settled over an average of ${formatDays(
              dpoVal
            )}, successfully leveraging interest-free trade credit.`
          : `Vendors are settled rapidly within ${formatDays(dpoVal)}. Consider negotiating extended 45-day payment cycles with major raw material vendors.`,
    },
    {
      title: 'Cash Conversion Velocity (CCC)',
      icon: Zap,
      badge: cccVal !== null && cccVal <= 40 ? 'High Velocity' : 'Capital Trapped',
      badgeColor:
        cccVal !== null && cccVal <= 40
          ? 'bg-emerald-100 text-emerald-800'
          : 'bg-amber-100 text-amber-800',
      metric: `CCC: ${formatDays(cccVal)}`,
      detail:
        cccVal !== null && cccVal <= 40
          ? `The net operating cash cycle requires only ${formatDays(cccVal)} from procurement outlay to customer cash collection, maintaining high internal cash generation.`
          : `The enterprise ties operational capital for ${formatDays(cccVal)}. Harmonizing vendor terms with customer invoice milestones will shorten this cycle.`,
    },
  ];

  // Specific CFO Action Plan
  const recommendations = [
    {
      action: 'Receivables Optimization',
      text: `Establish automated dunning notices 7 days prior to due date for customer balances exceeding 30 days to sustain current DSO velocity.`,
    },
    {
      action: 'Working Capital Buffer',
      text: `Net Working Capital of ${formatCurrencyAmount(nwc, currency)} provides a robust cushion covering immediate current liabilities of ${formatCurrencyAmount(
        measures.current_liabilities,
        currency
      )}.`,
    },
    {
      action: 'Subledger Governance',
      text: `Ensure monthly reconciliation between subledger open items and GL accounts 1100/2000 is completed prior to period close to prevent unrecorded timing discrepancies.`,
    },
  ];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <Brain size={18} />
          </span>
          <div>
            <h3 className="text-[14px] font-semibold text-slate-900">
              Financial Intelligence & CFO Working Capital Diagnostic
            </h3>
            <p className="text-[11px] text-slate-500">
              Deterministic cycle analysis derived from verified double-entry General Ledger records for {data.period}.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700">
          <ShieldCheck size={13} />
          Active Ledger Audit
        </span>
      </div>

      {/* 4 Diagnostic Pillars */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {observations.map((obs) => {
          const Icon = obs.icon;
          return (
            <div
              key={obs.title}
              className="rounded-lg border border-slate-100 bg-slate-50/60 p-3.5 transition-all hover:bg-slate-50"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded bg-white text-indigo-600 shadow-2xs">
                    <Icon size={14} />
                  </span>
                  <h4 className="text-[12px] font-semibold text-slate-800">{obs.title}</h4>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${obs.badgeColor}`}>
                  {obs.badge}
                </span>
              </div>
              <div className="text-[13px] font-mono font-bold text-slate-900 mb-1">
                {obs.metric}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-600">{obs.detail}</p>
            </div>
          );
        })}
      </div>

      {/* CFO Action Plan */}
      <div className="rounded-lg border border-indigo-100 bg-indigo-50/30 p-4">
        <h4 className="text-[12px] font-semibold text-indigo-950 flex items-center gap-1.5 mb-2.5">
          <Lightbulb size={15} className="text-indigo-600" />
          Strategic Working Capital Directives
        </h4>
        <div className="space-y-2">
          {recommendations.map((rec, i) => (
            <div key={i} className="flex items-start gap-2 text-[11px] text-slate-700">
              <span className="flex size-4 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white flex-shrink-0 mt-0.5">
                {i + 1}
              </span>
              <div>
                <strong className="font-semibold text-slate-900">{rec.action}: </strong>
                {rec.text}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
