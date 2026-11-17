'use client';

import React, { useMemo } from 'react';
import { WaterfallChart, type WaterfallStep } from '@/components/charts/waterfall-chart';
import { FinancialSourceLineage } from './financial-source-lineage';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { useWorkspace } from '@/lib/context';

export interface ProfitLossWaterfallProps {
  grossRevenue: number;
  returnsAndDiscounts?: number;
  cogs: number;
  salaries?: number;
  rent?: number;
  marketing?: number;
  adminExpenses?: number;
  depreciation?: number;
  financeCosts?: number;
  tax?: number;
  netIncome?: number;
  currency?: string;
  height?: number;
  className?: string;
}

export function ProfitLossWaterfall({
  grossRevenue,
  returnsAndDiscounts = 0,
  cogs,
  salaries = 0,
  rent = 0,
  marketing = 0,
  adminExpenses = 0,
  depreciation = 0,
  financeCosts = 0,
  tax = 0,
  netIncome,
  currency: currencyProp,
  height = 320,
  className = '',
}: ProfitLossWaterfallProps) {
  const { entity } = useWorkspace();
  const currency = currencyProp ?? entity.functional_currency;
  const steps: WaterfallStep[] = useMemo(() => {
    const netRev = grossRevenue - returnsAndDiscounts;
    const grossProfit = netRev - cogs;
    const opex = salaries + rent + marketing + adminExpenses;
    const ebitda = grossProfit - opex;
    const ebit = ebitda - depreciation;
    const ebt = ebit - financeCosts;
    const calcNetIncome = netIncome !== undefined ? netIncome : ebt - tax;

    const res: WaterfallStep[] = [{ step: 'Gross Revenue', amount: grossRevenue, type: 'total' }];

    if (returnsAndDiscounts > 0) {
      res.push({ step: 'Returns & Disc.', amount: -returnsAndDiscounts, type: 'reduction' });
      res.push({ step: 'Net Revenue', amount: netRev, type: 'subtotal' });
    }

    res.push({ step: 'COGS', amount: -cogs, type: 'reduction' });
    res.push({ step: 'Gross Profit', amount: grossProfit, type: 'subtotal' });

    if (salaries > 0) res.push({ step: 'Salaries', amount: -salaries, type: 'reduction' });
    if (rent > 0) res.push({ step: 'Rent & Ops', amount: -rent, type: 'reduction' });
    if (marketing > 0) res.push({ step: 'Marketing', amount: -marketing, type: 'reduction' });
    if (adminExpenses > 0) res.push({ step: 'G&A', amount: -adminExpenses, type: 'reduction' });

    res.push({ step: 'EBITDA', amount: ebitda, type: 'subtotal' });

    if (depreciation > 0) res.push({ step: 'D&A', amount: -depreciation, type: 'reduction' });
    if (financeCosts > 0) res.push({ step: 'Finance Cost', amount: -financeCosts, type: 'reduction' });
    if (tax > 0) res.push({ step: 'Income Tax', amount: -tax, type: 'reduction' });

    res.push({ step: 'Net Profit (PAT)', amount: calcNetIncome, type: 'final' });

    return res;
  }, [grossRevenue, returnsAndDiscounts, cogs, salaries, rent, marketing, adminExpenses, depreciation, financeCosts, tax, netIncome]);

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="text-[13px] font-bold text-slate-800">
            Profitability Bridge & P&L Waterfall
          </h4>
          <p className="text-[11px] text-slate-500">
            Value creation journey from top-line gross revenue to bottom-line net profit (PAT).
          </p>
        </div>
        <FinancialSourceLineage
          metricId="PL_WATERFALL_BRIDGE"
          version="Double-Entry Validated"
          formula="Revenue − COGS − OPEX − D&A − Interest − Tax"
          sourceAccounts={['4000', '5000', '6000', '6500', '7000', '8000']}
        />
      </div>

      <WaterfallChart data={steps} currency={currency} height={height} />
    </div>
  );
}
