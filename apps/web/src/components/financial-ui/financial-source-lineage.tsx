'use client';

import React from 'react';
import { Database, ShieldCheck, Clock, FileCheck } from 'lucide-react';

export interface FinancialLineageProps {
  metricId: string;
  version?: string;
  formula?: string;
  sourceAccounts?: string[];
  entityCurrency?: string;
  timestamp?: string;
  validationStatus?: 'VERIFIED' | 'ESTIMATED' | 'UNRECONCILED' | 'DERIVED';
  className?: string;
}

export function FinancialSourceLineage({
  metricId,
  version,
  formula,
  sourceAccounts = [],
  entityCurrency,
  timestamp,
  validationStatus,
  className = '',
}: FinancialLineageProps) {
  const statusColor =
    validationStatus === 'VERIFIED'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : validationStatus === 'ESTIMATED'
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : validationStatus === 'UNRECONCILED'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : 'bg-indigo-50 text-indigo-700 border-indigo-200';

  return (
    <div
      className={`inline-flex max-w-full flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px] font-mono bg-white shadow-2xs ${className}`}
      title={`Traceability ID: ${metricId}${version ? ` | ${version}` : ''}`}
    >
      <div className="flex items-center gap-1 text-slate-500">
        <Database size={12} className="text-slate-400" />
        <span className="font-semibold text-slate-700">{metricId}</span>
      </div>

      {/* A status is shown only when the caller has worked one out from the data; none is ever assumed. */}
      {validationStatus && (
        <>
          <span className="text-slate-300">|</span>
          <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.2 text-[10px] font-semibold border ${statusColor}`}>
            <ShieldCheck size={10} />
            {validationStatus}
          </span>
        </>
      )}

      {formula && (
        <>
          <span className="text-slate-300">|</span>
          <span className="min-w-0 text-slate-500 truncate max-w-[180px]" title={`Formula: ${formula}`}>
            {formula}
          </span>
        </>
      )}

      {sourceAccounts.length > 0 && (
        <>
          <span className="text-slate-300">|</span>
          <span className="text-slate-600 truncate max-w-[120px]" title={`Accounts: ${sourceAccounts.join(', ')}`}>
            COA: {sourceAccounts.slice(0, 2).join(', ')}{sourceAccounts.length > 2 ? ` +${sourceAccounts.length - 2}` : ''}
          </span>
        </>
      )}

      {timestamp && (
        <>
          <span className="text-slate-300">|</span>
          <span className="text-slate-400 text-[10px] flex items-center gap-0.5">
            <Clock size={9} />
            {timestamp}
          </span>
        </>
      )}
    </div>
  );
}
