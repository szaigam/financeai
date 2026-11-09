'use client';

import React from 'react';
import {
  BarChart3,
  Clock,
  Coins,
  CreditCard,
  Wallet,
} from 'lucide-react';
import { useWorkspace } from '@/lib/context';
import {
  FinancialKpiCard,
  FormulaTransparencyModal,
  type FormulaTransparencyData,
  KeyMetricsHeader,
} from '@/components/financial-ui';
import {
  formatCurrencyAmount,
  formatDays,
  formatVariancePct,
  type TrendMonthItem,
  type WorkingCapitalReportData,
} from './types';

interface KpiGridProps {
  data: WorkingCapitalReportData;
  trendMonths: TrendMonthItem[];
  onSelectMetric?: (metricKey: string) => void;
  selectedMetric?: string;
}

export function WorkingCapitalKpiGrid({
  data,
  trendMonths,
  onSelectMetric,
  selectedMetric,
}: KpiGridProps) {
  const { entity } = useWorkspace();
  const [formulaModalData, setFormulaModalData] = React.useState<FormulaTransparencyData | null>(null);
  const currency = data.currency || entity.functional_currency;

  const ratiosMap = new Map((data.ratios || []).map((r) => [r.ratio_key, r]));
  const measures = data.measures || {};
  const compMeasures = data.comparative_measures || {};

  const dsoRatio = ratiosMap.get('dso');
  const dioRatio = ratiosMap.get('dio');
  const dpoRatio = ratiosMap.get('dpo');
  const cccRatio = ratiosMap.get('cash_conversion_cycle');

  // Working Capital amounts
  const nwcCurr = measures.working_capital !== null && measures.working_capital !== undefined ? Number(measures.working_capital) : null;
  const nwcPrev = compMeasures.working_capital !== null && compMeasures.working_capital !== undefined ? Number(compMeasures.working_capital) : null;
  const nwcVar = formatVariancePct(nwcCurr, nwcPrev);

  // DSO values
  const dsoCurr = dsoRatio?.value !== null && dsoRatio?.value !== undefined ? Number(dsoRatio.value) : null;
  const dsoPrev = dsoRatio?.comparative !== null && dsoRatio?.comparative !== undefined ? Number(dsoRatio.comparative) : null;
  const dsoVar = formatVariancePct(dsoCurr, dsoPrev);

  // DIO values
  const dioCurr = dioRatio?.value !== null && dioRatio?.value !== undefined ? Number(dioRatio.value) : null;
  const dioPrev = dioRatio?.comparative !== null && dioRatio?.comparative !== undefined ? Number(dioRatio.comparative) : null;
  const dioVar = formatVariancePct(dioCurr, dioPrev);

  // DPO values
  const dpoCurr = dpoRatio?.value !== null && dpoRatio?.value !== undefined ? Number(dpoRatio.value) : null;
  const dpoPrev = dpoRatio?.comparative !== null && dpoRatio?.comparative !== undefined ? Number(dpoRatio.comparative) : null;
  const dpoVar = formatVariancePct(dpoCurr, dpoPrev);

  // CCC values
  const cccCurr = cccRatio?.value !== null && cccRatio?.value !== undefined ? Number(cccRatio.value) : null;
  const cccPrev = cccRatio?.comparative !== null && cccRatio?.comparative !== undefined ? Number(cccRatio.comparative) : null;
  const cccVar = formatVariancePct(cccCurr, cccPrev);

  // Extract sparkline trends
  const nwcSparkline = trendMonths.map((m) =>
    m.working_capital !== null && m.working_capital !== undefined ? Number(m.working_capital) : null
  );
  const dsoSparkline = trendMonths.map((m) =>
    m.dso !== null && m.dso !== undefined ? Number(m.dso) : null
  );
  const dioSparkline = trendMonths.map((m) =>
    m.dio !== null && m.dio !== undefined ? Number(m.dio) : null
  );
  const dpoSparkline = trendMonths.map((m) =>
    m.dpo !== null && m.dpo !== undefined ? Number(m.dpo) : null
  );
  const cccSparkline = trendMonths.map((m) =>
    m.cash_conversion_cycle !== null && m.cash_conversion_cycle !== undefined
      ? Number(m.cash_conversion_cycle)
      : null
  );

  // Extract month labels
  const monthLabels = trendMonths.map((m) => {
    if (m.label) {
      const parts = m.label.split(' ');
      return parts[0].slice(0, 3);
    }
    return 'M';
  });

  const cards = [
    {
      key: 'working_capital',
      title: 'Net Working Capital',
      icon: Wallet,
      accentTheme: 'blue' as const,
      currency: currency,
      unit: undefined,
      value: nwcCurr,
      previousValue: nwcPrev,
      changePct: nwcVar.num,
      varianceDirection: nwcVar.direction,
      sparkline: nwcSparkline,
      explanation:
        nwcCurr !== null && nwcCurr > 0
          ? 'Adequate short-term liquidity buffer to fund immediate operating requirements.'
          : 'Negative working capital; current liabilities exceed current assets.',
      formula: 'Current Assets − Current Liabilities',
      isLowerBetter: false,
    },
    {
      key: 'dso',
      title: 'Days Sales Outstanding',
      icon: CreditCard,
      accentTheme: 'amber' as const,
      currency: undefined,
      unit: 'days',
      value: dsoCurr,
      previousValue: dsoPrev,
      changePct: dsoVar.num,
      varianceDirection: dsoVar.direction,
      sparkline: dsoSparkline,
      explanation:
        dsoCurr !== null && dsoCurr <= 45
          ? 'Speedy receivables collection with low bad debt exposure.'
          : 'Collection cycle requires follow-up to release trapped working capital.',
      formula: '(Trade Receivables ÷ Total Revenue) × Period Days',
      isLowerBetter: true,
    },
    {
      key: 'dio',
      title: 'Days Inventory Outstanding',
      icon: BarChart3,
      accentTheme: 'purple' as const,
      currency: undefined,
      unit: 'days',
      value: dioCurr,
      previousValue: dioPrev,
      changePct: dioVar.num,
      varianceDirection: dioVar.direction,
      sparkline: dioSparkline,
      explanation:
        dioCurr !== null && dioCurr <= 60
          ? 'Lean inventory velocity; minimal capital tied up in slow-moving stock.'
          : 'Prolonged holding time; review obsolete stock and procurement pacing.',
      formula: '(Inventory ÷ Cost of Goods Sold) × Period Days',
      isLowerBetter: true,
    },
    {
      key: 'dpo',
      title: 'Days Payables Outstanding',
      icon: Coins,
      accentTheme: 'emerald' as const,
      currency: undefined,
      unit: 'days',
      value: dpoCurr,
      previousValue: dpoPrev,
      changePct: dpoVar.num,
      varianceDirection: dpoVar.direction,
      sparkline: dpoSparkline,
      explanation:
        dpoCurr !== null && dpoCurr >= 30
          ? 'Disciplined supplier credit utilization conserving internal liquidity.'
          : 'Short payment window; evaluate negotiating extended vendor credit terms.',
      formula: '(Trade Payables ÷ Cost of Goods Sold) × Period Days',
      isLowerBetter: false,
    },
    {
      key: 'cash_conversion_cycle',
      title: 'Cash Conversion Cycle',
      icon: Clock,
      accentTheme: 'orange' as const,
      currency: undefined,
      unit: 'days',
      value: cccCurr,
      previousValue: cccPrev,
      changePct: cccVar.num,
      varianceDirection: cccVar.direction,
      sparkline: cccSparkline,
      explanation:
        cccCurr !== null && cccCurr <= 40
          ? 'Efficient operating cash cycle; quick reinvestment of cash into operations.'
          : 'Extended cash cycle; examine receivables and inventory velocity.',
      formula: 'DSO + DIO − DPO (Net cash turnaround velocity)',
      isLowerBetter: true,
    },
  ];

  return (
    <section aria-label="Working Capital Metric Cards">
      <KeyMetricsHeader
        title="Working Capital Overview"
        subtitle="Performance trends across 5 core working capital cycles"
        periodLabel={trendMonths.length >= 2 ? `Last ${trendMonths.length} Months` : 'Active Financial Period'}
      />

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {cards.map((card) => (
          <FinancialKpiCard
            key={card.key}
            id={card.key}
            title={card.title}
            icon={card.icon}
            currency={card.currency}
            unit={card.unit}
            value={card.value}
            previousValue={card.previousValue}
            changePct={card.changePct}
            varianceDirection={card.varianceDirection}
            sparkline={card.sparkline}
            sparklineLabels={monthLabels}
            comparativeLabel="vs. previous period"
            formula={card.formula}
            explanation={card.explanation}
            isLowerBetter={card.isLowerBetter}
            accentTheme={card.accentTheme}
            isSelected={selectedMetric === card.key}
            onShowFormula={() => {
              setFormulaModalData({
                id: card.key,
                title: card.title,
                category: 'Working Capital',
                value: card.value,
                previousValue: card.previousValue,
                changePct: card.changePct,
                unit: card.unit,
                currency: card.currency,
                formula: card.formula,
                explanation: card.explanation,
                standard: 'Ind AS / IFRS',
              });
            }}
            onClick={() => {
              onSelectMetric?.(card.key);
              setFormulaModalData({
                id: card.key,
                title: card.title,
                category: 'Working Capital',
                value: card.value,
                previousValue: card.previousValue,
                changePct: card.changePct,
                unit: card.unit,
                currency: card.currency,
                formula: card.formula,
                explanation: card.explanation,
                standard: 'Ind AS / IFRS',
              });
            }}
          />
        ))}
      </div>

      <FormulaTransparencyModal
        isOpen={Boolean(formulaModalData)}
        onClose={() => setFormulaModalData(null)}
        data={formulaModalData}
      />
    </section>
  );
}
