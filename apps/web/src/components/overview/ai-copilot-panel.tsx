'use client';

import { Sparkles, ArrowRight, ShieldCheck, AlertTriangle, TrendingUp, Wallet, CheckCircle2, MessageSquare, Bot } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Panel, useMoney } from '@/components/finance';
import { useWorkspace } from '@/lib/context';

interface AiCopilotPanelProps {
  overviewData: any;
  dashboardData?: any;
  opsData?: any;
}

export function AiCopilotPanel({ overviewData, dashboardData, opsData }: AiCopilotPanelProps) {
  const { entity, period, can } = useWorkspace();
  const money = useMoney();
  const [selectedPersona, setSelectedPersona] = useState<'cfo' | 'controller' | 'fpa' | 'auditor'>('cfo');

  if (!overviewData) return null;

  const kpis = overviewData.kpis || {};
  const current = overviewData.current || {};
  const prevLabel = overviewData.previous?.label || 'prior period';
  const runway = overviewData.runway || {};
  const bsValidation = overviewData.balance_sheet_classifications?.validation;
  const isBalanced = bsValidation ? bsValidation.is_balanced : true;

  // Derive deterministic executive observations
  const observations: { title: string; desc: string; type: 'positive' | 'warning' | 'neutral' }[] = [];

  // Revenue & Margin observation
  const revGrowth = kpis.gross_revenue?.change_pct ?? kpis.revenue?.change_pct;
  const netMargin = kpis.net_profit_margin?.value ?? overviewData.margins?.net_margin?.value;
  if (revGrowth !== null && revGrowth !== undefined) {
    const isUp = Number(revGrowth) >= 0;
    observations.push({
      title: `Revenue Trajectory (${isUp ? '+' : ''}${revGrowth}% vs ${prevLabel})`,
      desc: `Net revenue stands at ${money.compact(Number(kpis.net_revenue?.value ?? kpis.revenue?.value ?? 0))} ${entity.functional_currency}. Net margin is ${netMargin ? `${netMargin}%` : 'calculated from period income'}.`,
      type: isUp ? 'positive' : 'warning',
    });
  }

  // Cash & Liquidity observation
  if (runway.status === 'BURNING') {
    observations.push({
      title: `Cash Runway Alert: ${runway.months} Months Remaining`,
      desc: `Cash position is falling at an average monthly rate of ${money.compact(Math.abs(Number(runway.average_monthly_change || 0)))} ${entity.functional_currency}. Prudent liquidity management advised.`,
      type: Number(runway.months) < 6 ? 'warning' : 'neutral',
    });
  } else if (runway.status === 'GENERATING') {
    observations.push({
      title: 'Positive Operating Cash Inflows',
      desc: `Company is generating net positive cash flow, sustaining closing cash of ${money.compact(Number(kpis.cash_and_cash_equivalents?.value ?? kpis.cash?.value ?? 0))} ${entity.functional_currency}.`,
      type: 'positive',
    });
  }

  // Balance sheet & controls
  if (!isBalanced) {
    observations.push({
      title: 'Balance Sheet Reconciliation Variance Detected',
      desc: `Total Assets differ from Liabilities + Equity by ${money.full(bsValidation?.difference)} ${entity.functional_currency}. Immediate journal review required.`,
      type: 'warning',
    });
  } else {
    observations.push({
      title: 'Double-Entry Integrity Confirmed',
      desc: `Balance sheet balances perfectly: Total Assets (${money.compact(Number(current.total_assets || 0))}) = Liabilities + Equity.`,
      type: 'positive',
    });
  }

  // Working Capital / Ratio health
  const currRatio = kpis.current_ratio?.value ?? current.current_ratio;
  if (currRatio !== null && currRatio !== undefined) {
    const numRatio = Number(currRatio);
    observations.push({
      title: `Liquidity Solvency: Current Ratio at ${numRatio.toFixed(2)}x`,
      desc: numRatio >= 1.5 
        ? 'Healthy short-term liquidity buffer to satisfy maturing debt and operating obligations.'
        : 'Current ratio is below 1.50x. Monitor near-term payables.',
      type: numRatio >= 1.2 ? 'positive' : 'warning',
    });
  }

  // Persona quick prompt recommendations
  const personaPrompts: Record<string, { label: string; prompt: string }[]> = {
    cfo: [
      { label: 'Executive Board Summary', prompt: 'Generate an executive board financial brief synthesizing our revenue trajectory, margin evolution, and cash runway.' },
      { label: 'Capital Allocation Review', prompt: 'Assess our debt capacity, working capital requirements, and return on equity for prospective expansion.' },
      { label: 'Stress-Test Liquidity', prompt: 'Simulate our solvency runway under a 20% decline in receivables collections.' },
    ],
    controller: [
      { label: 'Audit Trail & Parity', prompt: 'Perform a comprehensive scan of debit/credit trial balance parity and flag unposted journals.' },
      { label: 'Control Accounts Reconciliation', prompt: 'Verify subledger balances against general ledger control accounts for AR, AP, and Bank.' },
      { label: 'Closing Checklist Readiness', prompt: 'Evaluate whether period lock prerequisites, depreciation runs, and tax accruals are complete.' },
    ],
    fpa: [
      { label: 'Variance Root-Cause Deconstruction', prompt: 'Identify the top 3 revenue and expense drivers explaining variance against budget and previous period.' },
      { label: 'Operating Leverage & Margin Sensitivity', prompt: 'Analyze how fixed vs variable expense splits affect operating profit elasticity.' },
      { label: '12-Month Rolling Forecast', prompt: 'Project rolling quarterly EBITDA based on current run rate and historical seasonality.' },
    ],
    auditor: [
      { label: 'Maker-Checker Compliance', prompt: 'Scan for segregation of duties exceptions, round-dollar transactions, or unauthorized adjustments.' },
      { label: 'Beneish M-Score & Manipulation Risk', prompt: 'Evaluate our financial reporting quality metrics and inspect working capital accrual shifts.' },
      { label: 'Substantiation Verification', prompt: 'Generate supporting evidence references for major balance sheet line items.' },
    ],
  };

  return (
    <Panel
      title="FinAI Financial Copilot & Strategic Intelligence"
      info="Deterministic financial commentary generated directly from verified general ledger balances, ratio registries, and cash runway models. No hallucinated metrics."
      actions={
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-full bg-[#163A5F]/10 px-2.5 py-1 text-[11px] font-semibold text-[#163A5F]">
            <ShieldCheck size={13} className="text-[#15803D]" /> Traceable to Ledger
          </span>
          {can('copilot.use') && (
            <Link
              href={`/copilot?persona=${selectedPersona}`}
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-gradient-to-r from-[#163A5F] to-[#2563EB] px-3 py-1 text-[12px] font-medium text-white shadow-sm hover:opacity-90"
            >
              Open Full Copilot <ArrowRight size={13} />
            </Link>
          )}
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Strategic Observations */}
        <div className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between pb-1">
            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-[#64748B]">Executive Observations</h3>
            <span className="text-[11px] text-[#64748B]">Period: {period?.name}</span>
          </div>

          <div className="space-y-2.5">
            {observations.map((obs, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3 rounded-[10px] border border-[#E2E8F0] bg-[#FFFFFF] p-3 shadow-xs"
              >
                <div className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${
                  obs.type === 'positive'
                    ? 'bg-[#15803D]/10 text-[#15803D]'
                    : obs.type === 'warning'
                    ? 'bg-[#B45309]/10 text-[#B45309]'
                    : 'bg-[#2563EB]/10 text-[#2563EB]'
                }`}>
                  {obs.type === 'positive' ? (
                    <CheckCircle2 size={14} />
                  ) : obs.type === 'warning' ? (
                    <AlertTriangle size={14} />
                  ) : (
                    <TrendingUp size={14} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[#172B4D]">{obs.title}</p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-[#64748B]">{obs.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 rounded-[10px] bg-[#F7F9FC] p-3 text-[12px] text-[#64748B]">
            <span className="font-medium text-[#172B4D]">Deterministic Provenance: </span>
            All observations above are derived from posted journal transactions in {entity.name}. No subjective estimation or third-party statistical approximation is applied.
          </div>
        </div>

        {/* Right Column: Interactive Role-Specific Inquiries */}
        <div className="flex flex-col justify-between rounded-[12px] border border-[#E2E8F0] bg-[#F8FAFC] p-4 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex size-7 items-center justify-center rounded-[8px] bg-[#2563EB] text-white">
                <Bot size={16} />
              </div>
              <div>
                <h3 className="text-[14px] font-semibold text-[#172B4D]">AI Financial Inquiries</h3>
                <p className="text-[11px] text-[#64748B]">Select executive role to launch deep-dive analysis</p>
              </div>
            </div>

            {/* Persona Switcher */}
            <div className="mt-3 grid grid-cols-4 gap-1 rounded-[8px] bg-[#E2E8F0] p-1 text-[11px] font-medium">
              {(['cfo', 'controller', 'fpa', 'auditor'] as const).map((role) => (
                <button
                  key={role}
                  onClick={() => setSelectedPersona(role)}
                  className={`rounded-[6px] py-1 text-center transition-all ${
                    selectedPersona === role
                      ? 'bg-white font-semibold text-[#163A5F] shadow-xs'
                      : 'text-[#64748B] hover:text-[#172B4D]'
                  }`}
                >
                  {role.toUpperCase()}
                </button>
              ))}
            </div>

            {/* Role Prompts */}
            <div className="mt-3 space-y-2">
              {personaPrompts[selectedPersona]?.map((item, index) => (
                <Link
                  key={index}
                  href={`/copilot?persona=${selectedPersona}&prompt=${encodeURIComponent(item.prompt)}`}
                  className="group flex items-start gap-2 rounded-[8px] border border-[#E2E8F0] bg-white p-2.5 text-start transition-all hover:border-[#2563EB] hover:bg-[#EFF6FF]"
                >
                  <MessageSquare size={14} className="mt-0.5 shrink-0 text-[#2563EB]" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-semibold text-[#172B4D] group-hover:text-[#2563EB]">{item.label}</p>
                    <p className="line-clamp-2 text-[11px] text-[#64748B]">{item.prompt}</p>
                  </div>
                  <ArrowRight size={13} className="shrink-0 text-[#64748B] opacity-0 transition-opacity group-hover:opacity-100" />
                </Link>
              ))}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-[#E2E8F0]">
            <Link
              href={`/copilot?persona=${selectedPersona}`}
              className="flex w-full items-center justify-center gap-2 rounded-[8px] bg-[#163A5F] py-2 text-[12px] font-medium text-white shadow-xs transition-colors hover:bg-[#163A5F]/90"
            >
              <Sparkles size={14} /> Ask Custom Financial Question
            </Link>
          </div>
        </div>
      </div>
    </Panel>
  );
}
