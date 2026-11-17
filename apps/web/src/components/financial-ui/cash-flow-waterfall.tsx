'use client';

import React, { useMemo } from 'react';
import { WaterfallChart, type WaterfallStep } from '@/components/charts/waterfall-chart';
import { FinancialSourceLineage } from './financial-source-lineage';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { Wallet, CheckCircle2 } from 'lucide-react';
import { useWorkspace } from '@/lib/context';

export interface CashFlowWaterfallProps {
  openingCash: number;
  operatingFlow: number;
  investingFlow: number;
  financingFlow: number;
  closingCash?: number;
  currency?: string;
  height?: number;
  className?: string;
}

export function CashFlowWaterfall({
  openingCash,
  operatingFlow,
  investingFlow,
  financingFlow,
  closingCash,
  currency: currencyProp,
  height = 300,
  className = '',
}: CashFlowWaterfallProps) {
  const { entity } = useWorkspace();
  const currency = currencyProp ?? entity.functional_currency;
  const netChange = operatingFlow + investingFlow + financingFlow;
  const computedClosing = closingCash !== undefined ? closingCash : openingCash + netChange;

  const steps: WaterfallStep[] = useMemo(() => {
    return [
      { step: 'Opening Cash', amount: openingCash, type: 'total' },
      { step: 'Operating Activities', amount: operatingFlow, type: operatingFlow >= 0 ? 'addition' : 'reduction' },
      { step: 'Investing Activities', amount: investingFlow, type: investingFlow >= 0 ? 'addition' : 'reduction' },
      { step: 'Financing Activities', amount: financingFlow, type: financingFlow >= 0 ? 'addition' : 'reduction' },
      { step: 'Closing Cash', amount: computedClosing, type: 'final' },
    ];
  }, [openingCash, operatingFlow, investingFlow, financingFlow, computedClosing]);

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="text-[13px] font-bold text-slate-800 flex items-center gap-2">
            <Wallet size={15} className="text-indigo-600" />
            Cash Flow Movement & Liquidity Bridge
          </h4>
          <p className="text-[11px] text-slate-500">
            Reconciliation of opening liquidity to closing bank balances via operating, investing, and financing flows.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 size={12} />
            Net: {netChange >= 0 ? '+' : ''}{formatCurrencyAmount(netChange, currency)}
          </span>
          <FinancialSourceLineage
            metricId="CF_BRIDGE_NET"
            version="Direct/Indirect Validated"
            formula="Opening + Operating + Investing + Financing = Closing"
            sourceAccounts={['1000', '1001']}
          />
        </div>
      </div>

      <WaterfallChart data={steps} currency={currency} height={height} />
    </div>
  );
}
