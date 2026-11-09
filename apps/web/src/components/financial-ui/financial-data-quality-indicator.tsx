'use client';

import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Clock, HelpCircle } from 'lucide-react';

export type FinancialDataQualityState =
  | 'ACTUAL'
  | 'ACTUAL_ZERO'
  | 'MISSING_DATA'
  | 'NOT_APPLICABLE'
  | 'NOT_CALCULATED'
  | 'UNRECONCILED'
  | 'ESTIMATED'
  | 'FORECAST';

interface QualityIndicatorProps {
  state: FinancialDataQualityState;
  reason?: string;
  className?: string;
  compact?: boolean;
}

export function FinancialDataQualityIndicator({
  state,
  reason,
  className = '',
  compact = false,
}: QualityIndicatorProps) {
  const configs: Record<
    FinancialDataQualityState,
    { label: string; badgeClass: string; icon: typeof CheckCircle2; defaultReason: string }
  > = {
    ACTUAL: {
      label: 'Actual',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      icon: CheckCircle2,
      defaultReason: 'Validated against posted double-entry journal lines.',
    },
    ACTUAL_ZERO: {
      label: 'Zero Balance',
      badgeClass: 'bg-slate-50 text-slate-600 border-slate-200',
      icon: CheckCircle2,
      defaultReason: 'Verified zero balance in General Ledger.',
    },
    MISSING_DATA: {
      label: 'Missing Data',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      icon: AlertCircle,
      defaultReason: 'Required period transactions or statements are missing.',
    },
    NOT_APPLICABLE: {
      label: 'N/A',
      badgeClass: 'bg-slate-100 text-slate-500 border-slate-200',
      icon: HelpCircle,
      defaultReason: 'Metric is not applicable for this entity structure or accounting framework.',
    },
    NOT_CALCULATED: {
      label: 'Not Calculated',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      icon: Clock,
      defaultReason: 'Calculation pending financial period closure or prerequisite data.',
    },
    UNRECONCILED: {
      label: 'Unreconciled',
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      icon: AlertTriangle,
      defaultReason: 'Discrepancy detected between subledger schedules and GL control account.',
    },
    ESTIMATED: {
      label: 'Estimated',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
      icon: Clock,
      defaultReason: 'Derived using statistical or amortization run estimation.',
    },
    FORECAST: {
      label: 'Forecast',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
      icon: Clock,
      defaultReason: 'Projected financial model value based on approved assumptions.',
    },
  };

  const cfg = configs[state] || configs.ACTUAL;
  const Icon = cfg.icon;
  const tooltip = reason || cfg.defaultReason;

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold border ${cfg.badgeClass} ${className}`}
        title={tooltip}
      >
        <Icon size={10} />
        {cfg.label}
      </span>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium border ${cfg.badgeClass} ${className}`}
      title={tooltip}
    >
      <Icon size={12} />
      <span>{cfg.label}</span>
    </div>
  );
}
