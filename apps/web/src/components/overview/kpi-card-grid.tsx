'use client';

import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Coins,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  HelpCircle,
  Layers,
  LineChart as LineIcon,
  Minus,
  Percent,
  RotateCcw,
  Scale,
  Settings2,
  ShieldAlert,
  Sliders,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Sparkline, amountSize, useMoney } from '@/components/finance';
import { Explain } from '@/components/ui';
import { formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import {
  FinancialKpiCard,
  FormulaTransparencyModal,
  type FormulaTransparencyData,
  KeyMetricsHeader,
} from '@/components/financial-ui';

export interface KpiMeta {
  key: string;
  label: string;
  category: 'Profitability' | 'Revenue & Cost' | 'Balance Sheet' | 'Cash & Working Capital';
  icon: typeof BarChart3;
  formula: string;
  statement: 'Income Statement' | 'Balance Sheet' | 'Cash Flow Statement' | 'Ratio Engine';
  drillDownHref: string;
  lowerIsBetter?: boolean;
  /** What a negative figure means, shown under it (net debt below zero is a net cash position). */
  negativeLabel?: string;
  isRatio?: boolean;
  unitSuffix?: string;
  defaultSelected: boolean;
}

export const KPI_REGISTRY: KpiMeta[] = [
  // 1-4: Revenue Intelligence
  {
    key: 'gross_revenue',
    label: 'Gross Revenue',
    category: 'Revenue & Cost',
    icon: Layers,
    formula: 'Total gross sales invoiced before sales returns and discounts',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    defaultSelected: true,
  },
  {
    key: 'sales_returns',
    label: 'Sales Returns',
    category: 'Revenue & Cost',
    icon: TrendingDown,
    formula: 'Credit notes and customer returns issued in the period',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    lowerIsBetter: true,
    defaultSelected: false,
  },
  {
    key: 'discounts',
    label: 'Discounts Allowed',
    category: 'Revenue & Cost',
    icon: Percent,
    formula: 'Contractual, early-payment, and trade discounts deducted from revenue',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    lowerIsBetter: true,
    defaultSelected: false,
  },
  {
    key: 'net_revenue',
    label: 'Net Revenue',
    category: 'Revenue & Cost',
    icon: BarChart3,
    formula: 'Gross Revenue - Sales Returns - Discounts',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    defaultSelected: true,
  },

  // 5-7: Gross Profit & COGS
  {
    key: 'cogs',
    label: 'Cost of Goods Sold',
    category: 'Revenue & Cost',
    icon: Layers,
    formula: 'Direct cost of inventory sold and production expenses',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    lowerIsBetter: true,
    defaultSelected: true,
  },
  {
    key: 'gross_profit',
    label: 'Gross Profit',
    category: 'Profitability',
    icon: Coins,
    formula: 'Net Revenue - Cost of Goods Sold',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    defaultSelected: true,
  },
  {
    key: 'gross_profit_margin',
    label: 'Gross Profit Margin',
    category: 'Profitability',
    icon: Percent,
    formula: '(Gross Profit / Net Revenue) × 100',
    statement: 'Ratio Engine',
    drillDownHref: '/finance/ratios',
    isRatio: true,
    unitSuffix: '%',
    defaultSelected: false,
  },

  // 8-11: Operating Profitability (EBITDA & EBIT)
  {
    key: 'ebitda',
    label: 'EBITDA',
    category: 'Profitability',
    icon: TrendingUp,
    formula: 'Gross Profit - Operating Expenses (before Depreciation & Amortisation)',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    defaultSelected: true,
  },
  {
    key: 'ebitda_margin',
    label: 'EBITDA Margin',
    category: 'Profitability',
    icon: Percent,
    formula: '(EBITDA / Net Revenue) × 100',
    statement: 'Ratio Engine',
    drillDownHref: '/finance/ratios',
    isRatio: true,
    unitSuffix: '%',
    defaultSelected: false,
  },
  {
    key: 'ebit',
    label: 'Operating Profit (EBIT)',
    category: 'Profitability',
    icon: Gauge,
    formula: 'EBITDA - Depreciation & Amortisation',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    defaultSelected: true,
  },
  {
    key: 'ebit_margin',
    label: 'EBIT Margin',
    category: 'Profitability',
    icon: Percent,
    formula: '(EBIT / Net Revenue) × 100',
    statement: 'Ratio Engine',
    drillDownHref: '/finance/ratios',
    isRatio: true,
    unitSuffix: '%',
    defaultSelected: false,
  },

  // 12-15: Bottom-line Earnings (PBT, Tax, NPAT)
  {
    key: 'profit_before_tax',
    label: 'Profit Before Tax',
    category: 'Profitability',
    icon: Scale,
    formula: 'EBIT + Other Income - Finance Costs',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    defaultSelected: false,
  },
  {
    key: 'income_tax',
    label: 'Income Tax',
    category: 'Revenue & Cost',
    icon: Scale,
    formula: 'Current income tax expense and deferred tax movements',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    lowerIsBetter: true,
    defaultSelected: false,
  },
  {
    key: 'net_income',
    label: 'Net Profit (NPAT)',
    category: 'Profitability',
    icon: Coins,
    formula: 'Profit Before Tax - Income Tax Expense',
    statement: 'Income Statement',
    drillDownHref: '/accounts/statements?tab=income',
    defaultSelected: true,
  },
  {
    key: 'net_profit_margin',
    label: 'Net Profit Margin',
    category: 'Profitability',
    icon: Percent,
    formula: '(Net Profit / Net Revenue) × 100',
    statement: 'Ratio Engine',
    drillDownHref: '/finance/ratios',
    isRatio: true,
    unitSuffix: '%',
    defaultSelected: false,
  },

  // 16-18: Balance Sheet Aggregates
  {
    key: 'total_assets',
    label: 'Total Assets',
    category: 'Balance Sheet',
    icon: Layers,
    formula: 'Current Assets + Non-Current Assets (PPE, Intangibles, Investments)',
    statement: 'Balance Sheet',
    drillDownHref: '/accounts/statements?tab=balance',
    defaultSelected: true,
  },
  {
    key: 'total_liabilities',
    label: 'Total Liabilities',
    category: 'Balance Sheet',
    icon: Scale,
    formula: 'Current Liabilities + Non-Current Liabilities (Borrowings, Payables, Provisions)',
    statement: 'Balance Sheet',
    drillDownHref: '/accounts/statements?tab=balance',
    lowerIsBetter: true,
    defaultSelected: false,
  },
  {
    key: 'total_equity',
    label: 'Total Equity',
    category: 'Balance Sheet',
    icon: Wallet,
    formula: 'Share Capital + Reserves + Accumulated Retained Earnings',
    statement: 'Balance Sheet',
    drillDownHref: '/accounts/statements?tab=balance',
    defaultSelected: true,
  },

  // 19-22: Cash & Working Capital
  {
    key: 'cash',
    label: 'Cash & Equivalents',
    category: 'Cash & Working Capital',
    icon: Wallet,
    formula: 'Closing balance of unrestricted bank, cash, and short-term liquid accounts',
    statement: 'Balance Sheet',
    drillDownHref: '/accounts/banking',
    defaultSelected: true,
  },
  {
    key: 'operating_cash_flow',
    label: 'Operating Cash Flow',
    category: 'Cash & Working Capital',
    icon: LineIcon,
    formula: 'Net income adjusted for non-cash expenses and working capital movements',
    statement: 'Cash Flow Statement',
    drillDownHref: '/accounts/statements?tab=cash-flow',
    defaultSelected: true,
  },
  {
    key: 'working_capital',
    label: 'Working Capital',
    category: 'Cash & Working Capital',
    icon: Scale,
    formula: 'Current Assets - Current Liabilities',
    statement: 'Balance Sheet',
    drillDownHref: '/finance/working-capital',
    defaultSelected: true,
  },
  {
    key: 'net_debt',
    label: 'Net Debt',
    category: 'Balance Sheet',
    icon: Scale,
    formula: 'Short & Long-term Interest-bearing Borrowings - Cash & Equivalents',
    statement: 'Balance Sheet',
    drillDownHref: '/corporate-finance/capital-structure',
    lowerIsBetter: true,
    negativeLabel: 'Net cash position: cash exceeds borrowings',
    defaultSelected: false,
  },

  // 23-24: Liquidity Ratios
  {
    key: 'current_ratio',
    label: 'Current Ratio',
    category: 'Cash & Working Capital',
    icon: Scale,
    formula: 'Current Assets / Current Liabilities',
    statement: 'Ratio Engine',
    drillDownHref: '/finance/ratios',
    isRatio: true,
    unitSuffix: 'x',
    defaultSelected: true,
  },
  {
    key: 'quick_ratio',
    label: 'Quick Ratio (Acid Test)',
    category: 'Cash & Working Capital',
    icon: Scale,
    formula: '(Current Assets - Inventory) / Current Liabilities',
    statement: 'Ratio Engine',
    drillDownHref: '/finance/ratios',
    isRatio: true,
    unitSuffix: 'x',
    defaultSelected: false,
  },
];

const STORAGE_KEY = 'finai.overview.selected_kpis';

function getStoredSelection(): string[] {
  if (typeof window === 'undefined') return KPI_REGISTRY.filter((k) => k.defaultSelected).map((k) => k.key);
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return KPI_REGISTRY.filter((k) => k.defaultSelected).map((k) => k.key);
}

interface Props {
  kpis: Record<string, { value: string | null; previous: string | null; change_pct: string | null }>;
  trendMonths: any[];
  previousLabel: string;
  rangeLabel: string;
}

export function KpiCardGrid({ kpis, trendMonths, previousLabel, rangeLabel }: Props) {
  const { entity, user } = useWorkspace();
  const [selectedKeys, setSelectedKeys] = useState<string[]>(getStoredSelection);
  const [customizing, setCustomizing] = useState(false);
  const [formulaModalData, setFormulaModalData] = useState<FormulaTransparencyData | null>(null);

  const saveSelection = (keys: string[]) => {
    setSelectedKeys(keys);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
    } catch {}
  };

  const toggleKey = (key: string) => {
    if (selectedKeys.includes(key)) {
      if (selectedKeys.length <= 1) return; // keep at least 1
      saveSelection(selectedKeys.filter((k) => k !== key));
    } else {
      saveSelection([...selectedKeys, key]);
    }
  };

  const resetToDefault = () => {
    saveSelection(KPI_REGISTRY.filter((k) => k.defaultSelected).map((k) => k.key));
  };

  // Sparkline data generator for each KPI from trendMonths
  const getTrendValues = (key: string): (number | null)[] => {
    if (!trendMonths || !trendMonths.length) return [];
    return trendMonths.map((m) => {
      const val = m[key] ?? m._raw?.[key];
      return val === null || val === undefined ? null : Number(val);
    });
  };

  const THEME_CYCLE: ('blue' | 'amber' | 'purple' | 'emerald' | 'violet' | 'orange')[] = [
    'blue',
    'amber',
    'purple',
    'emerald',
    'violet',
    'orange',
  ];

  const monthLabels = useMemo(() => {
    if (trendMonths && trendMonths.length >= 2) {
      return trendMonths.map((m) => {
        const name = m.name || m.label || m.month || '';
        if (name.includes('-')) {
          const parts = name.split('-');
          const monthNum = parseInt(parts[1], 10);
          const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          return monthsShort[monthNum - 1] || name;
        }
        return name.slice(0, 3);
      });
    }
    return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
  }, [trendMonths]);

  const activeKpis = useMemo(() => {
    return KPI_REGISTRY.filter((k) => selectedKeys.includes(k.key));
  }, [selectedKeys]);

  return (
    <section aria-label="Executive Financial KPIs" className="space-y-4">
      {/* Executive Key Metrics Header */}
      <KeyMetricsHeader
        title="Key Metrics Overview"
        subtitle={`Performance trends across ${activeKpis.length} key financial areas`}
        periodLabel={rangeLabel || 'Last 6 Months'}
        actions={
          <button
            type="button"
            onClick={() => setCustomizing((v) => !v)}
            className={`btn text-[12px] flex items-center gap-1.5 ${
              customizing ? 'border-indigo-600 bg-indigo-50 text-indigo-600 font-semibold' : 'text-slate-600'
            }`}
          >
            <Settings2 size={13} />
            {customizing ? 'Close Customiser' : 'Customise KPIs'}
          </button>
        }
      />

      {/* KPI Selection Customizer Panel */}
      {customizing && (
        <div className="rounded-2xl border border-indigo-200/50 bg-slate-50/70 p-4 shadow-sm animate-in fade-in-50">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <p className="text-[13px] font-bold text-slate-800">Customise Active KPI Cards</p>
              <p className="text-[11px] text-slate-500">Select which metrics appear in your executive overview.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => saveSelection(KPI_REGISTRY.map((k) => k.key))}
                className="btn py-1 px-2.5 text-[11px]"
              >
                Select All 24
              </button>
              <button
                type="button"
                onClick={resetToDefault}
                className="btn py-1 px-2.5 text-[11px]"
              >
                <RotateCcw size={11} /> Reset to 12 Primary
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {KPI_REGISTRY.map((k) => {
              const isSelected = selectedKeys.includes(k.key);
              return (
                <button
                  key={k.key}
                  type="button"
                  onClick={() => toggleKey(k.key)}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-start transition ${
                    isSelected
                      ? 'border-blue-600 bg-white text-slate-900 shadow-2xs font-semibold'
                      : 'border-slate-200 bg-transparent text-slate-600 hover:bg-white/60'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate text-[12px]">
                    {k.label}
                  </span>
                  {isSelected ? (
                    <Eye size={14} className="text-blue-600 shrink-0" />
                  ) : (
                    <EyeOff size={14} className="text-slate-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Grid of Dynamic KPI Cards Matching Executive Design (Max 5 per row on desktop) */}
      <div className="kpi-grid">
        {activeKpis.map((kpi, idx) => {
          const data = kpis[kpi.key];
          const hasValue = data && data.value !== null && data.value !== undefined;
          const valNum = hasValue ? Number(data.value) : null;
          const prevValNum = data && data.previous !== null ? Number(data.previous) : null;

          const pct = data?.change_pct ?? null;
          const numPct = pct !== null ? Number(pct) : null;
          const isUp = numPct !== null && numPct > 0;
          const isDown = numPct !== null && numPct < 0;

          const trendData = getTrendValues(kpi.key);
          const themeName = THEME_CYCLE[idx % THEME_CYCLE.length];

          return (
            <FinancialKpiCard
              key={kpi.key}
              id={kpi.key}
              title={kpi.label}
              icon={kpi.icon}
              currency={kpi.isRatio ? undefined : entity.functional_currency}
              unit={kpi.isRatio ? kpi.unitSuffix ?? '' : undefined}
              value={valNum}
              previousValue={prevValNum}
              changePct={numPct}
              varianceDirection={isUp ? 'up' : isDown ? 'down' : 'flat'}
              sparkline={trendData}
              sparklineLabels={monthLabels}
              comparativeLabel={`vs. ${previousLabel}`}
              formula={kpi.formula}
              isLowerBetter={kpi.lowerIsBetter}
              negativeLabel={kpi.negativeLabel}
              accentTheme={themeName}
              onShowFormula={() => {
                setFormulaModalData({
                  id: kpi.key,
                  title: kpi.label,
                  category: kpi.category,
                  value: valNum,
                  previousValue: prevValNum,
                  changePct: numPct,
                  unit: kpi.isRatio ? kpi.unitSuffix ?? '' : undefined,
                  currency: kpi.isRatio ? undefined : entity.functional_currency,
                  formula: kpi.formula,
                  explanation: `Reported under ${kpi.statement} for ${entity.name}. Deterministically calculated from posted general ledger transactions.`,
                });
              }}
              onClick={() => {
                setFormulaModalData({
                  id: kpi.key,
                  title: kpi.label,
                  category: kpi.category,
                  value: valNum,
                  previousValue: prevValNum,
                  changePct: numPct,
                  unit: kpi.isRatio ? kpi.unitSuffix ?? '' : undefined,
                  currency: kpi.isRatio ? undefined : entity.functional_currency,
                  formula: kpi.formula,
                  explanation: `Reported under ${kpi.statement} for ${entity.name}. Deterministically calculated from posted general ledger transactions.`,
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
