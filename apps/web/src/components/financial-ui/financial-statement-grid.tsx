'use client';

import React, { useMemo } from 'react';
import { AgGridFinancial } from '@/components/charts/ag-grid-financial';
import type { ColDef } from 'ag-grid-community';
import { Download, FileSpreadsheet, Layers } from 'lucide-react';
import { downloadCsv } from '@/lib/csv';
import { FinancialSourceLineage } from './financial-source-lineage';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { useWorkspace } from '@/lib/context';

export interface StatementGridRow {
  lineKey: string;
  label: string;
  level: number;
  isTotal?: boolean;
  currentAmount: number;
  comparativeAmount: number;
  varianceAmount: number;
  variancePct: number | null;
  accountCode?: string;
  statementKind?: 'PL' | 'BS' | 'CF';
}

export interface FinancialStatementGridProps {
  title: string;
  subtitle?: string;
  rows: StatementGridRow[];
  currency?: string;
  currentPeriodLabel?: string;
  comparativePeriodLabel?: string;
  onRowClick?: (row: StatementGridRow) => void;
  height?: number | string;
  className?: string;
}

export function FinancialStatementGrid({
  title,
  subtitle,
  rows,
  currency: currencyProp,
  currentPeriodLabel = 'Current Period',
  comparativePeriodLabel = 'Prior Period',
  onRowClick,
  height = 420,
  className = '',
}: FinancialStatementGridProps) {
  const { entity } = useWorkspace();
  const currency = currencyProp ?? entity.functional_currency;
  const columnDefs = useMemo<ColDef[]>(() => {
    return [
      {
        field: 'label',
        headerName: 'Financial Statement Line',
        flex: 2,
        minWidth: 260,
        cellRenderer: (params: any) => {
          const row: StatementGridRow = params.data;
          const indent = (row.level || 0) * 16;
          const isBold = row.isTotal || row.level === 0;

          return (
            <div style={{ paddingLeft: `${indent}px` }} className="flex items-center gap-1.5 h-full">
              {row.accountCode && (
                <span className="font-mono text-[10.5px] text-slate-400 font-normal">
                  {row.accountCode} ·
                </span>
              )}
              <span className={`text-[12px] truncate ${isBold ? 'font-bold text-slate-900' : 'text-slate-700'}`}>
                {row.label}
              </span>
            </div>
          );
        },
      },
      {
        field: 'currentAmount',
        headerName: currentPeriodLabel,
        type: 'numericColumn',
        minWidth: 140,
        cellRenderer: (params: any) => {
          const val = params.value;
          const isBold = params.data?.isTotal;
          return (
            <span className={`font-mono text-[12px] ${isBold ? 'font-bold text-slate-900' : 'text-slate-700'}`}>
              {formatCurrencyAmount(val, currency)}
            </span>
          );
        },
      },
      {
        field: 'comparativeAmount',
        headerName: comparativePeriodLabel,
        type: 'numericColumn',
        minWidth: 140,
        cellRenderer: (params: any) => {
          const val = params.value;
          return (
            <span className="font-mono text-[12px] text-slate-600">
              {formatCurrencyAmount(val, currency)}
            </span>
          );
        },
      },
      {
        field: 'varianceAmount',
        headerName: 'Variance',
        type: 'numericColumn',
        minWidth: 130,
        cellRenderer: (params: any) => {
          const val = params.value;
          const isPos = val > 0;
          const isNeg = val < 0;
          return (
            <span className={`font-mono text-[12px] font-medium ${isPos ? 'text-emerald-700' : isNeg ? 'text-rose-700' : 'text-slate-500'}`}>
              {isPos ? '+' : ''}{formatCurrencyAmount(val, currency)}
            </span>
          );
        },
      },
      {
        field: 'variancePct',
        headerName: 'Change %',
        type: 'numericColumn',
        minWidth: 100,
        cellRenderer: (params: any) => {
          const val = params.value;
          if (val === null || val === undefined) return <span className="text-slate-400 text-xs">—</span>;
          const isPos = val > 0;
          const isNeg = val < 0;
          return (
            <span className={`font-mono text-[11.5px] font-semibold ${isPos ? 'text-emerald-700' : isNeg ? 'text-rose-700' : 'text-slate-500'}`}>
              {isPos ? '+' : ''}{val.toFixed(2)}%
            </span>
          );
        },
      },
    ];
  }, [currency, currentPeriodLabel, comparativePeriodLabel]);

  const handleExportCsv = () => {
    const headers = ['Line', 'Account', currentPeriodLabel, comparativePeriodLabel, 'Variance', 'Change %'];
    const data = rows.map((r) => [
      r.label,
      r.accountCode || '',
      r.currentAmount.toFixed(2),
      r.comparativeAmount.toFixed(2),
      r.varianceAmount.toFixed(2),
      r.variancePct !== null ? `${r.variancePct.toFixed(2)}%` : '',
    ]);
    downloadCsv(`${title.toLowerCase().replace(/\s+/g, '_')}_statement.csv`, [headers, ...data]);
  };

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h4 className="text-[14px] font-bold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet size={16} className="text-indigo-600" />
            {title}
          </h4>
          {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2">
          <FinancialSourceLineage
            metricId="AG_GRID_FINANCIAL_STATEMENT"
            version="General Ledger Linked"
            formula="Opening + Debit − Credit = Closing"
          />
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
          >
            <Download size={12} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <AgGridFinancial
        rowData={rows}
        columnDefs={columnDefs}
        height={height}
      />
    </div>
  );
}
