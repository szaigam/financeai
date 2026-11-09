'use client';

import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  HelpCircle,
  Minus,
  AlertTriangle,
  CheckCircle2,
  Scale,
  type LucideIcon,
} from 'lucide-react';

export interface FinancialRatioCardProps {
  id: string;
  name: string;
  category: string;
  value: number | string | null;
  previousValue?: number | string | null;
  unit?: string;
  benchmark?: string;
  formula?: string;
  interpretation?: string;
  lowerIsBetter?: boolean;
  status?: string;
  statusColor?: string;
  onClick?: () => void;
  className?: string;
}

export function FinancialRatioCard({
  id,
  name,
  category,
  value,
  previousValue,
  unit = 'x',
  benchmark,
  formula,
  interpretation,
  lowerIsBetter = false,
  status,
  statusColor,
  onClick,
  className = '',
}: FinancialRatioCardProps) {
  const numVal = typeof value === 'number' ? value : value !== null && value !== undefined && value !== '' ? Number(String(value).replace(/,/g, '')) : null;
  const isNull = numVal === null || isNaN(numVal);

  const prevNum = typeof previousValue === 'number' ? previousValue : previousValue !== null && previousValue !== undefined && previousValue !== '' ? Number(String(previousValue).replace(/,/g, '')) : null;

  const delta = numVal !== null && prevNum !== null && !isNaN(prevNum) ? numVal - prevNum : null;
  const isUp = delta !== null && delta > 0.0001;
  const isDown = delta !== null && delta < -0.0001;

  const isFavourable = delta === null ? null : lowerIsBetter ? isDown : isUp;

  const formattedVal = isNull ? '—' : `${numVal.toFixed(2)}${unit}`;
  const formattedPrior = prevNum !== null && !isNaN(prevNum) ? `${prevNum.toFixed(2)}${unit}` : '—';

  return (
    <div
      onClick={onClick}
      className={`group relative flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition-all duration-200 hover:border-indigo-400 hover:shadow-md cursor-pointer ${className}`}
    >
      <div>
        <div className="flex items-center justify-between gap-1.5 mb-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {category}
          </span>
          {benchmark && (
            <span className="text-[10px] font-semibold text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-100">
              Bench: {benchmark}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-1">
          <h4 className="text-[13px] font-bold text-slate-800 truncate" title={name}>
            {name}
          </h4>
          {formula && (
            <span
              className="cursor-help text-slate-400 hover:text-indigo-600 transition-colors flex-shrink-0"
              title={`Formula: ${formula}`}
            >
              <HelpCircle size={12} />
            </span>
          )}
        </div>

        <div className="mt-2 flex items-baseline justify-between">
          <span className="font-mono text-[22px] font-extrabold tracking-tight text-slate-900">
            {formattedVal}
          </span>
          {status && (
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusColor || 'bg-slate-50 text-slate-700 border-slate-200'}`}>
              {status}
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 pt-2.5 border-t border-slate-100">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-400">Prior:</span>
          <span className="font-mono text-slate-600 font-medium">
            {formattedPrior}
          </span>
          <div className="flex items-center gap-0.5 font-mono font-semibold">
            {isUp && <ArrowUpRight size={12} className={isFavourable ? 'text-emerald-600' : 'text-rose-600'} />}
            {isDown && <ArrowDownRight size={12} className={isFavourable ? 'text-emerald-600' : 'text-rose-600'} />}
            {!isUp && !isDown && <Minus size={12} className="text-slate-400" />}
            <span
              className={
                isFavourable === true
                  ? 'text-emerald-600'
                  : isFavourable === false
                  ? 'text-rose-600'
                  : 'text-slate-500'
              }
            >
              {delta !== null ? `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}${unit === '%' ? ' pp' : unit}` : '—'}
            </span>
          </div>
        </div>

        {interpretation && (
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-500 line-clamp-2" title={interpretation}>
            {interpretation}
          </p>
        )}
      </div>
    </div>
  );
}
