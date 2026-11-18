export interface WorkingCapitalRatio {
  ratio_key: string;
  category_code: string;
  label: string;
  formula: string;
  value: string | number | null;
  comparative: string | number | null;
  change: string | number | null;
  suffix: string;
  unit_code?: string;
  review?: boolean;
  reason?: string | null;
  description?: string;
  normal_side?: 'DEBIT' | 'CREDIT';
}

export interface WorkingCapitalMeasures {
  working_capital?: string | number | null;
  current_assets?: string | number | null;
  current_liabilities?: string | number | null;
  cash?: string | number | null;
  receivables?: string | number | null;
  inventory?: string | number | null;
  payables?: string | number | null;
  revenue?: string | number | null;
  cogs?: string | number | null;
  other_current_assets?: string | number | null;
  [key: string]: any;
}

export interface SubledgerReconciliationCheck {
  subledger_total: string | number;
  control_balance: string | number;
  difference: string | number;
  reconciled: boolean;
  control_account?: {
    id: string;
    code: string;
    name: string;
  } | null;
}

export interface WorkingCapitalReportData {
  entity: string;
  currency: string;
  minor_units: number;
  period: string;
  current_range: { from: string; to: string };
  comparative_range: { from: string; to: string };
  ratios: WorkingCapitalRatio[];
  all_ratios?: WorkingCapitalRatio[];
  measures: WorkingCapitalMeasures;
  comparative_measures?: WorkingCapitalMeasures;
  receivables_check: SubledgerReconciliationCheck;
  payables_check: SubledgerReconciliationCheck;
  as_of: string;
  /** From the engine: opening to closing working capital, reconciled; null when a figure it needs is missing. */
  working_capital_bridge?: { step: string; amount: string; kind: 'total' | 'change' | 'final' }[] | null;
}

export interface TrendMonthItem {
  label: string;
  start: string;
  end: string;
  working_capital?: string | number | null;
  current_assets?: string | number | null;
  current_liabilities?: string | number | null;
  cash?: string | number | null;
  receivables?: string | number | null;
  inventory?: string | number | null;
  payables?: string | number | null;
  revenue?: string | number | null;
  cogs?: string | number | null;
  dso?: string | number | null;
  dio?: string | number | null;
  dpo?: string | number | null;
  cash_conversion_cycle?: string | number | null;
  current_ratio?: string | number | null;
  [key: string]: any;
}

export interface OverviewReportData {
  trend: {
    monthly: TrendMonthItem[];
    quarterly: TrendMonthItem[];
    yearly: TrendMonthItem[];
  };
  ratios?: Record<string, any>;
  summary?: any[];
  [key: string]: any;
}

/** Formats a numeric days value with strict 2-decimal precision (e.g. "20.46 days"). */
export function formatDays(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === '') return '—';
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
  if (isNaN(n)) return '—';
  return `${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} days`;
}

/** Formats currency amounts strictly to 2 decimals with currency symbol or code. */
export function formatCurrencyAmount(
  val: string | number | null | undefined,
  currency?: string,
  minorUnits: number = 2
): string {
  if (val === null || val === undefined || val === '') return '—';
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
  if (isNaN(n)) return '—';
  const prefix = currency ? `${currency} ` : '';
  const isNeg = n < 0;
  const formatted = Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: minorUnits,
  });
  return isNeg ? `(${prefix}${formatted})` : `${prefix}${formatted}`;
}

/** Splits currency amount into currency code and formatted number for robust multi-element rendering without wrap collision. */
export function splitCurrencyAmount(
  val: string | number | null | undefined,
  currency?: string,
  minorUnits: number = 2
): { currency: string; numberStr: string; isNegative: boolean } {
  const code = currency || '';
  if (val === null || val === undefined || val === '') {
    return { currency: '', numberStr: '—', isNegative: false };
  }
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
  if (isNaN(n)) {
    return { currency: '', numberStr: '—', isNegative: false };
  }
  const isNegative = n < 0;
  const numberStr = Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: minorUnits,
  });
  return { currency: code, numberStr, isNegative };
}

/** Compact currency string for donut holes and constrained visual widgets (e.g. "INR 2.21M"). */
export function formatShortCurrency(
  val: string | number | null | undefined,
  currency?: string
): string {
  if (val === null || val === undefined || val === '') return '—';
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
  if (isNaN(n)) return '—';
  const prefix = currency ? `${currency} ` : '';
  const abs = Math.abs(n);
  let formatted = '';
  if (abs >= 1_000_000_000) {
    formatted = `${(abs / 1_000_000_000).toFixed(2)}B`;
  } else if (abs >= 1_000_000) {
    formatted = `${(abs / 1_000_000).toFixed(2)}M`;
  } else if (abs >= 1_000) {
    formatted = `${(abs / 1_000).toFixed(1)}k`;
  } else {
    formatted = abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return n < 0 ? `(${prefix}${formatted})` : `${prefix}${formatted}`;
}

/** Formats a raw number or string with strict 2-decimal precision. */
export function formatTwoDecimal(val: string | number | null | undefined, suffix: string = ''): string {
  if (val === null || val === undefined || val === '') return '—';
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, ''));
  if (isNaN(n)) return '—';
  return `${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${suffix}`;
}

