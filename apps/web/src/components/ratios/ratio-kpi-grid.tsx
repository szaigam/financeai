'use client';

import {
  BarChart3,
  Coins,
  Gauge,
  Layers,
  Percent,
  Scale,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import React from 'react';
import {
  FinancialKpiCard,
  FormulaTransparencyModal,
  type FormulaTransparencyData,
  KeyMetricsHeader,
} from '@/components/financial-ui';

export interface RatioCardMeta {
  key: string;
  label: string;
  category: 'Liquidity' | 'Solvency' | 'Profitability' | 'Efficiency' | 'Returns';
  icon: typeof BarChart3;
  formula: string;
  unit: string;
  lowerIsBetter?: boolean;
  benchmark?: string;
  interpretation: string;
}

export const EXECUTIVE_RATIO_METAS: RatioCardMeta[] = [
  {
    key: 'current_ratio',
    label: 'Current Ratio',
    category: 'Liquidity',
    icon: Scale,
    formula: 'Current Assets / Current Liabilities',
    unit: 'x',
    benchmark: '> 1.50x',
    interpretation: 'Measures short-term debt-paying ability with short-term assets.',
  },
  {
    key: 'quick_ratio',
    label: 'Quick Ratio (Acid Test)',
    category: 'Liquidity',
    icon: Scale,
    formula: '(Current Assets - Inventory) / Current Liabilities',
    unit: 'x',
    benchmark: '> 1.00x',
    interpretation: 'Strict liquidity measure excluding illiquid inventories.',
  },
  {
    key: 'cash_ratio',
    label: 'Cash Ratio',
    category: 'Liquidity',
    icon: Wallet,
    formula: 'Cash & Cash Equivalents / Current Liabilities',
    unit: 'x',
    benchmark: '> 0.50x',
    interpretation: 'Immediate liquid cash coverage of short-term obligations.',
  },
  {
    key: 'debt_to_equity',
    label: 'Debt-to-Equity',
    category: 'Solvency',
    icon: Layers,
    formula: 'Total Debt / Total Shareholders Equity',
    unit: 'x',
    lowerIsBetter: true,
    benchmark: '< 1.50x',
    interpretation: 'Financial leverage and proportion of debt financing against equity.',
  },
  {
    key: 'debt_to_assets',
    label: 'Debt-to-Assets',
    category: 'Solvency',
    icon: Layers,
    formula: 'Total Debt / Total Assets',
    unit: 'x',
    lowerIsBetter: true,
    benchmark: '< 0.50x',
    interpretation: 'Percentage of assets funded through debt obligations.',
  },
  {
    key: 'gross_margin',
    label: 'Gross Profit Margin',
    category: 'Profitability',
    icon: Percent,
    formula: '(Gross Profit / Revenue) * 100',
    unit: '%',
    benchmark: '> 40.0%',
    interpretation: 'Pricing power and direct production cost efficiency.',
  },
  {
    key: 'ebitda_margin',
    label: 'EBITDA Margin',
    category: 'Profitability',
    icon: Coins,
    formula: '(EBITDA / Revenue) * 100',
    unit: '%',
    benchmark: '> 20.0%',
    interpretation: 'Core operating cash earnings generation before capital structure.',
  },
  {
    key: 'ebit_margin',
    label: 'Operating Margin (EBIT)',
    category: 'Profitability',
    icon: BarChart3,
    formula: '(EBIT / Revenue) * 100',
    unit: '%',
    benchmark: '> 15.0%',
    interpretation: 'Operational efficiency after depreciation and amortisation.',
  },
  {
    key: 'net_margin',
    label: 'Net Profit Margin',
    category: 'Profitability',
    icon: Coins,
    formula: '(Net Income / Revenue) * 100',
    unit: '%',
    benchmark: '> 10.0%',
    interpretation: 'Bottom-line percentage retained as profit for equity holders.',
  },
  {
    key: 'return_on_assets',
    label: 'Return on Assets (ROA)',
    category: 'Returns',
    icon: TrendingUp,
    formula: '(Net Income / Total Assets) * 100',
    unit: '%',
    benchmark: '> 8.0%',
    interpretation: 'How effectively management employs all corporate assets to generate earnings.',
  },
  {
    key: 'return_on_equity',
    label: 'Return on Equity (ROE)',
    category: 'Returns',
    icon: TrendingUp,
    formula: '(Net Income / Total Equity) * 100',
    unit: '%',
    benchmark: '> 15.0%',
    interpretation: 'Return generated on shareholders invested capital.',
  },
  {
    key: 'asset_turnover',
    label: 'Asset Turnover',
    category: 'Efficiency',
    icon: Gauge,
    formula: 'Revenue / Total Assets',
    unit: 'x',
    benchmark: '> 1.00x',
    interpretation: 'Revenue dollars generated per dollar of asset investment.',
  },
];

const THEME_CYCLE: Array<'blue' | 'amber' | 'purple' | 'emerald' | 'violet' | 'orange'> = [
  'blue',
  'amber',
  'purple',
  'emerald',
  'violet',
  'orange',
];

interface RatioKpiGridProps {
  ratios: any[];
  trendMonths: any[];
  previousLabel?: string;
  selectedRatioKey?: string;
  onSelectRatio: (ratioKey: string) => void;
}

export function RatioKpiGrid({
  ratios,
  trendMonths,
  previousLabel = 'prior period',
  selectedRatioKey,
  onSelectRatio,
}: RatioKpiGridProps) {
  const [formulaModalData, setFormulaModalData] = React.useState<FormulaTransparencyData | null>(null);
  const ratioMap = React.useMemo(() => {
    const map = new Map<string, any>();
    for (const r of ratios || []) {
      map.set(r.ratio_key, r);
    }
    return map;
  }, [ratios]);

  // Extract month labels
  const monthLabels = trendMonths.map((m) => {
    if (m.name || m.label || m.month) {
      const val = String(m.name || m.label || m.month);
      return val.split(' ')[0].slice(0, 3);
    }
    return 'M';
  });

  return (
    <section aria-label="Executive Financial Ratio KPIs">
      <KeyMetricsHeader
        title="Key Ratio Intelligence"
        subtitle="Multi-period trend analysis across 12 core financial performance ratios"
        periodLabel={trendMonths.length >= 2 ? `Last ${trendMonths.length} Months` : 'Active Financial Period'}
      />

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
        {EXECUTIVE_RATIO_METAS.map((meta, idx) => {
          const item = ratioMap.get(meta.key);
          const valStr = item?.value;
          const prevStr = item?.comparative;
          const changeStr = item?.change;
          const isAvailable = valStr !== null && valStr !== undefined && item?.status !== 'NOT_AVAILABLE';
          const numVal = isAvailable ? Number(valStr) : null;
          const numPrev = prevStr !== null && prevStr !== undefined ? Number(prevStr) : null;
          const numChange = changeStr !== null && changeStr !== undefined ? Number(changeStr) : null;

          // Sparkline series from trendMonths
          const sparklineValues: (number | null)[] = trendMonths.map((m) => {
            const raw = m[meta.key];
            return raw !== null && raw !== undefined ? Number(raw) : null;
          });

          // Variance direction
          const isUp = numChange !== null && numChange > 0;
          const isDown = numChange !== null && numChange < 0;
          const varDir = isUp ? 'up' : isDown ? 'down' : 'flat';

          const themeName = THEME_CYCLE[idx % THEME_CYCLE.length];

          // Compute relative change % for top pill badge if both values exist
          let relativeChangePct: number | null = null;
          if (meta.unit === '%') {
            // For percentage metrics, if comparative exists and is non-zero, compute percentage growth:
            if (numPrev !== null && numPrev !== 0 && numVal !== null) {
              relativeChangePct = ((numVal - numPrev) / Math.abs(numPrev)) * 100;
            } else if (numChange !== null) {
              relativeChangePct = numChange;
            }
          } else {
            if (numPrev !== null && numPrev !== 0 && numVal !== null) {
              relativeChangePct = ((numVal - numPrev) / Math.abs(numPrev)) * 100;
            } else if (numChange !== null) {
              relativeChangePct = numChange;
            }
          }

          return (
            <FinancialKpiCard
              key={meta.key}
              id={meta.key}
              title={meta.label}
              icon={meta.icon}
              unit={meta.unit}
              value={numVal}
              previousValue={numPrev}
              changePct={relativeChangePct}
              varianceDirection={varDir}
              sparkline={sparklineValues}
              sparklineLabels={monthLabels}
              comparativeLabel={`vs. ${previousLabel}`}
              formula={meta.formula}
              explanation={meta.interpretation}
              isLowerBetter={meta.lowerIsBetter}
              accentTheme={themeName}
              isSelected={selectedRatioKey === meta.key}
              onShowFormula={() => {
                setFormulaModalData({
                  id: meta.key,
                  title: meta.label,
                  category: meta.category,
                  value: numVal,
                  previousValue: numPrev,
                  changePct: relativeChangePct,
                  unit: meta.unit,
                  formula: meta.formula,
                  explanation: meta.interpretation,
                  benchmark: meta.benchmark,
                  standard: 'Ind AS / IFRS',
                });
              }}
              onClick={() => {
                onSelectRatio(meta.key);
                setFormulaModalData({
                  id: meta.key,
                  title: meta.label,
                  category: meta.category,
                  value: numVal,
                  previousValue: numPrev,
                  changePct: relativeChangePct,
                  unit: meta.unit,
                  formula: meta.formula,
                  explanation: meta.interpretation,
                  benchmark: meta.benchmark,
                  standard: 'Ind AS / IFRS',
                });
              }}
            />
          );
        })}
      </div>

      <FormulaTransparencyModal
        isOpen={Boolean(formulaModalData)}
        onClose={() => setFormulaModalData(null)}
        data={formulaModalData}
      />
    </section>
  );
}
