'use client';

import React from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  TrendingDown,
  Info,
} from 'lucide-react';
import { FinancialSourceLineage } from './financial-source-lineage';

export interface RiskItem {
  category: string;
  name: string;
  score: number; // 0 to 100
  level: 'LOW' | 'MEDIUM' | 'HIGH';
  valueDisplay: string;
  thresholdDisplay: string;
  rationale: string;
}

export interface FinancialRiskHeatmapProps {
  risks: RiskItem[];
  title?: string;
  subtitle?: string;
  className?: string;
}

export function FinancialRiskHeatmap({
  risks,
  title = 'Financial Risk & Solvency Heatmap',
  subtitle = 'Multi-factor risk scoring across liquidity, solvency, customer concentration, and control integrity.',
  className = '',
}: FinancialRiskHeatmapProps) {
  const highCount = risks.filter((r) => r.level === 'HIGH').length;
  const medCount = risks.filter((r) => r.level === 'MEDIUM').length;

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h4 className="text-[13px] font-bold text-slate-800 flex items-center gap-2">
            <ShieldAlert size={16} className="text-indigo-600" />
            {title}
          </h4>
          <p className="text-[11px] text-slate-500">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold border ${
              highCount === 0 && medCount === 0
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : highCount > 0
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            {highCount === 0 && medCount === 0 ? <ShieldCheck size={12} /> : <AlertTriangle size={12} />}
            {highCount > 0 ? `${highCount} High Risks Detected` : medCount > 0 ? `${medCount} Items to Monitor` : 'Zero High Risk Exposures'}
          </span>
          <FinancialSourceLineage
            metricId="RISK_HEATMAP_ENGINE"
            version="Rule-Driven Econometric"
            formula="Weighted Factor Solvency & Liquidity Loss Matrix"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {risks.map((risk) => {
          const colorClass =
            risk.level === 'HIGH'
              ? 'border-rose-200 bg-rose-50/30 text-rose-900'
              : risk.level === 'MEDIUM'
              ? 'border-amber-200 bg-amber-50/30 text-amber-900'
              : 'border-emerald-200 bg-emerald-50/20 text-emerald-900';

          const badgeClass =
            risk.level === 'HIGH'
              ? 'bg-rose-100 text-rose-800 border-rose-300'
              : risk.level === 'MEDIUM'
              ? 'bg-amber-100 text-amber-800 border-amber-300'
              : 'bg-emerald-100 text-emerald-800 border-emerald-300';

          return (
            <div
              key={risk.name}
              className={`rounded-xl border p-3.5 shadow-2xs flex flex-col justify-between transition-all hover:shadow-sm ${colorClass}`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {risk.category}
                  </span>
                  <span className={`rounded-md px-1.5 py-0.2 text-[9.5px] font-bold uppercase border ${badgeClass}`}>
                    {risk.level}
                  </span>
                </div>

                <h5 className="text-[12.5px] font-bold text-slate-900">{risk.name}</h5>

                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-mono text-[16px] font-bold text-slate-900">
                    {risk.valueDisplay}
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">
                    Threshold: {risk.thresholdDisplay}
                  </span>
                </div>

                <p className="mt-2 text-[10.5px] leading-relaxed text-slate-600 line-clamp-2" title={risk.rationale}>
                  {risk.rationale}
                </p>
              </div>

              <div className="mt-3 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                <span>Score: {risk.score}/100</span>
                <span>Rule Active</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
