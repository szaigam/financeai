'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUpDown,
  ArrowUp,
  Download,
  Eye,
  Filter,
  Layers,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { downloadCsv } from '@/lib/csv';
import { pctText, useCompare } from '@/lib/compare';
import { useWorkspace } from '@/lib/context';
import {
  formatCurrencyAmount,
  formatDays,
  formatTwoDecimal,
  type WorkingCapitalReportData,
} from './types';

interface TableProps {
  data: WorkingCapitalReportData;
  onSelectMetric?: (metricKey: string) => void;
  onOpenExport?: () => void;
}

export interface MetricRegisterRow {
  key: string;
  name: string;
  category: 'Position' | 'Receivables' | 'Inventory' | 'Payables' | 'Cycle';
  /** null when the engine has no value: shown as missing, never as zero. */
  currentVal: number | null;
  comparativeVal: number | null;
  isDays: boolean;
  formula: string;
  normalSide: 'DEBIT' | 'CREDIT' | 'NET';
  status: 'Optimal' | 'Normal' | 'Monitor' | 'Deficit' | 'Not available';
  statusColor: string;
  sourceAccounts: string;
}

/** A figure as the API gives it, or null when there is none. */
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));

export function WorkingCapitalTable({ data, onSelectMetric, onOpenExport }: TableProps) {
  const { entity } = useWorkspace();
  const currency = data.currency || entity.functional_currency;

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [showFormula, setShowFormula] = useState(true);
  const [sortField, setSortField] = useState<'name' | 'current' | 'comparative' | 'variance'>('current');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const ratiosMap = new Map((data.ratios || []).map((r) => [r.ratio_key, r]));
  const m = data.measures || {};
  const cm = data.comparative_measures || {};

  const dso = ratiosMap.get('dso');
  const dio = ratiosMap.get('dio');
  const dpo = ratiosMap.get('dpo');
  const ccc = ratiosMap.get('cash_conversion_cycle');

  // Build the 11 comprehensive register rows
  const allRows: MetricRegisterRow[] = useMemo(() => {
    return [
      {
        key: 'working_capital',
        name: 'Net Working Capital (NWC)',
        category: 'Position',
        currentVal: num(m.working_capital),
        comparativeVal: num(cm.working_capital),
        isDays: false,
        formula: 'Current Assets − Current Liabilities',
        normalSide: 'NET',
        // The sign of the figure, stated as such: current liabilities exceed current assets, or they do not.
        status: num(m.working_capital) === null ? 'Not available' : num(m.working_capital)! >= 0 ? 'Normal' : 'Deficit',
        statusColor:
          num(m.working_capital) === null ? 'bg-slate-50 text-slate-500 border-slate-200'
            : num(m.working_capital)! >= 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200',
        sourceAccounts: 'Current asset accounts against current liability accounts',
      },
      {
        key: 'current_assets',
        name: 'Total Current Assets',
        category: 'Position',
        currentVal: num(m.current_assets),
        comparativeVal: num(cm.current_assets),
        isDays: false,
        formula: 'Cash + Receivables + Inventory + Prepaids + Other Current Assets',
        normalSide: 'DEBIT',
        status: 'Normal',
        statusColor: 'bg-slate-50 text-slate-700 border-slate-200',
        sourceAccounts: 'Accounts with Statement: BS, Section: CURRENT_ASSET',
      },
      {
        key: 'current_liabilities',
        name: 'Total Current Liabilities',
        category: 'Position',
        currentVal: num(m.current_liabilities),
        comparativeVal: num(cm.current_liabilities),
        isDays: false,
        formula: 'Trade Payables + Short-term Provisions + Accrued Expenses',
        normalSide: 'CREDIT',
        status: 'Normal',
        statusColor: 'bg-slate-50 text-slate-700 border-slate-200',
        sourceAccounts: 'Accounts with Statement: BS, Section: CURRENT_LIABILITY',
      },
      {
        key: 'cash',
        name: 'Cash and Cash Equivalents',
        category: 'Position',
        currentVal: num(m.cash),
        comparativeVal: num(cm.cash),
        isDays: false,
        formula: 'Bank Accounts + Cash in Hand + Marketable Securities',
        normalSide: 'DEBIT',
        // Cash at or below zero (an overdrawn account) is worth a look; that is a fact of the sign, not a benchmark.
        status: num(m.cash) === null ? 'Not available' : num(m.cash)! > 0 ? 'Normal' : 'Monitor',
        statusColor:
          num(m.cash) === null ? 'bg-slate-50 text-slate-500 border-slate-200'
            : num(m.cash)! > 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200',
        sourceAccounts: 'Accounts of the Cash subtype',
      },
      {
        key: 'receivables',
        name: 'Trade Receivables (Gross)',
        category: 'Receivables',
        currentVal: num(m.receivables),
        comparativeVal: num(cm.receivables),
        isDays: false,
        formula: 'Outstanding unpaid customer accounts receivable',
        normalSide: 'DEBIT',
        status: 'Normal',
        statusColor: 'bg-slate-50 text-slate-700 border-slate-200',
        sourceAccounts: 'Accounts of the Receivables subtype',
      },
      {
        key: 'inventory',
        name: 'Merchandise & Finished Goods Inventory',
        category: 'Inventory',
        currentVal: num(m.inventory),
        comparativeVal: num(cm.inventory),
        isDays: false,
        formula: 'Valued on-hand inventory at cost',
        normalSide: 'DEBIT',
        status: 'Normal',
        statusColor: 'bg-slate-50 text-slate-700 border-slate-200',
        sourceAccounts: 'Accounts of the Inventory subtype',
      },
      {
        key: 'payables',
        name: 'Trade Payables',
        category: 'Payables',
        currentVal: num(m.payables),
        comparativeVal: num(cm.payables),
        isDays: false,
        formula: 'Outstanding unpaid vendor and supplier bills',
        normalSide: 'CREDIT',
        status: 'Normal',
        statusColor: 'bg-slate-50 text-slate-700 border-slate-200',
        sourceAccounts: 'Accounts of the Payables subtype',
      },
      {
        key: 'dso',
        name: 'Days Sales Outstanding (DSO)',
        category: 'Cycle',
        currentVal: num(dso?.value),
        comparativeVal: num(dso?.comparative),
        isDays: true,
        formula: '(Trade Receivables ÷ Revenue) × Period Days',
        normalSide: 'NET',
        // Flagged by the engine against the ratio's review thresholds (ratio_definitions), not a number written here.
        status: dso?.value === null || dso?.value === undefined ? 'Not available' : dso.review ? 'Monitor' : 'Normal',
        statusColor:
          dso?.value === null || dso?.value === undefined ? 'bg-slate-50 text-slate-500 border-slate-200'
            : dso.review ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200',
        sourceAccounts: 'Receivable accounts against revenue accounts',
      },
      {
        key: 'dio',
        name: 'Days Inventory Outstanding (DIO)',
        category: 'Cycle',
        currentVal: num(dio?.value),
        comparativeVal: num(dio?.comparative),
        isDays: true,
        formula: '(Inventory ÷ Cost of Goods Sold) × Period Days',
        normalSide: 'NET',
        // Flagged by the engine against the ratio's review thresholds (ratio_definitions), not a number written here.
        status: dio?.value === null || dio?.value === undefined ? 'Not available' : dio.review ? 'Monitor' : 'Normal',
        statusColor:
          dio?.value === null || dio?.value === undefined ? 'bg-slate-50 text-slate-500 border-slate-200'
            : dio.review ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200',
        sourceAccounts: 'Inventory accounts against cost of sales accounts',
      },
      {
        key: 'dpo',
        name: 'Days Payables Outstanding (DPO)',
        category: 'Cycle',
        currentVal: num(dpo?.value),
        comparativeVal: num(dpo?.comparative),
        isDays: true,
        formula: '(Trade Payables ÷ Cost of Goods Sold) × Period Days',
        normalSide: 'NET',
        // Flagged by the engine against the ratio's review thresholds (ratio_definitions), not a number written here.
        status: dpo?.value === null || dpo?.value === undefined ? 'Not available' : dpo.review ? 'Monitor' : 'Normal',
        statusColor:
          dpo?.value === null || dpo?.value === undefined ? 'bg-slate-50 text-slate-500 border-slate-200'
            : dpo.review ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200',
        sourceAccounts: 'Payable accounts against cost of sales accounts',
      },
      {
        key: 'cash_conversion_cycle',
        name: 'Cash Conversion Cycle (CCC)',
        category: 'Cycle',
        currentVal: num(ccc?.value),
        comparativeVal: num(ccc?.comparative),
        isDays: true,
        formula: 'DSO + DIO − DPO',
        normalSide: 'NET',
        // Flagged by the engine against the ratio's review thresholds (ratio_definitions), not a number written here.
        status: ccc?.value === null || ccc?.value === undefined ? 'Not available' : ccc.review ? 'Monitor' : 'Normal',
        statusColor:
          ccc?.value === null || ccc?.value === undefined ? 'bg-slate-50 text-slate-500 border-slate-200'
            : ccc.review ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200',
        sourceAccounts: 'DSO + DIO − DPO, from the ratios above',
      },
    ];
  }, [m, cm, dso, dio, dpo, ccc]);

  // Variances from the calculation engine: no percentage from a zero base or across a change of sign.
  const changes = useCompare(allRows.map((r) => ({ key: r.key, current: r.currentVal, previous: r.comparativeVal })));
  const varianceOf = (r: MetricRegisterRow) => num(changes.get(r.key)?.change);

  // Filtering
  const filteredRows = useMemo(() => {
    return allRows.filter((row) => {
      const matchSearch =
        search === '' ||
        row.name.toLowerCase().includes(search.toLowerCase()) ||
        row.formula.toLowerCase().includes(search.toLowerCase());
      const matchCategory = categoryFilter === 'ALL' || row.category === categoryFilter;
      return matchSearch && matchCategory;
    });
  }, [allRows, search, categoryFilter]);

  // Sorting
  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      let diff = 0;
      if (sortField === 'name') diff = a.name.localeCompare(b.name);
      // Sorting orders rows; a missing value sorts last.
      const order = (x: number | null, y: number | null) => (x === null ? (y === null ? 0 : -1) : y === null ? 1 : x - y);
      if (sortField === 'current') diff = order(a.currentVal, b.currentVal);
      else if (sortField === 'comparative') diff = order(a.comparativeVal, b.comparativeVal);
      else if (sortField === 'variance') diff = order(varianceOf(a), varianceOf(b));
      return sortDir === 'asc' ? diff : -diff;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredRows, sortField, sortDir, changes]);

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const handleDownloadCsv = () => {
    const headers = ['Metric', 'Category', 'Current', 'Comparative', 'Variance', 'Variance %', 'Formula', 'Source Accounts'];
    const rows = sortedRows.map((r) => {
      const variance = varianceOf(r);
      const vPct = pctText(changes.get(r.key));
      const text = (v: number | null) => (v === null ? '' : r.isDays ? `${v.toFixed(2)} days` : v.toFixed(2));
      const curStr = text(r.currentVal);
      const prevStr = text(r.comparativeVal);
      const varStr = text(variance);
      return [r.name, r.category, curStr, prevStr, varStr, vPct, r.formula, r.sourceAccounts];
    });
    downloadCsv(`working-capital-register-${entity.name}-${data.period}.csv`, [headers, ...rows]);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header and Controls Toolbar */}
      <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
        <div>
          <h3 className="text-[14px] font-semibold text-slate-900 flex items-center gap-2">
            <Layers size={16} className="text-indigo-600" />
            Working Capital & Operating Cycle Register
          </h3>
          <p className="text-[11px] text-slate-500">
            Official 11-metric financial register with source account reconciliation and comparative variances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search Input */}
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search metrics or formula..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 w-52 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-[12px] text-slate-800 placeholder-slate-400 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/20"
            />
          </div>

          {/* Category Filter */}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] text-slate-700 outline-none focus:border-indigo-500"
          >
            <option value="ALL">All Categories</option>
            <option value="Position">Balance Sheet Position</option>
            <option value="Receivables">Receivables Cycle</option>
            <option value="Inventory">Inventory Cycle</option>
            <option value="Payables">Payables Cycle</option>
            <option value="Cycle">Turnaround Ratios</option>
          </select>

          {/* Formula Toggle */}
          <button
            type="button"
            onClick={() => setShowFormula((v) => !v)}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition ${
              showFormula
                ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal size={13} />
            <span>Formula</span>
          </button>

          {/* Export Button */}
          <button
            type="button"
            onClick={onOpenExport || handleDownloadCsv}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50 transition shadow-2xs"
          >
            <Download size={13} />
            <span>Export Register</span>
          </button>
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        <table className="w-full text-start text-[12px]">
          <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-medium">
            <tr>
              <th
                className="py-3 px-4 text-start font-semibold text-slate-700 cursor-pointer select-none"
                onClick={() => handleSort('name')}
              >
                <div className="flex items-center gap-1.5">
                  <span>Metric Description</span>
                  {sortField === 'name' ? (
                    sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                  ) : (
                    <ArrowUpDown size={12} className="opacity-40" />
                  )}
                </div>
              </th>
              <th className="py-3 px-3 text-start font-semibold text-slate-700">Category</th>
              <th
                className="py-3 px-4 text-end font-semibold text-slate-700 cursor-pointer select-none"
                onClick={() => handleSort('current')}
              >
                <div className="flex items-center justify-end gap-1.5">
                  <span>Current Period</span>
                  {sortField === 'current' ? (
                    sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                  ) : (
                    <ArrowUpDown size={12} className="opacity-40" />
                  )}
                </div>
              </th>
              <th
                className="py-3 px-4 text-end font-semibold text-slate-700 cursor-pointer select-none"
                onClick={() => handleSort('comparative')}
              >
                <div className="flex items-center justify-end gap-1.5">
                  <span>Comparative</span>
                  {sortField === 'comparative' ? (
                    sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                  ) : (
                    <ArrowUpDown size={12} className="opacity-40" />
                  )}
                </div>
              </th>
              <th
                className="py-3 px-4 text-end font-semibold text-slate-700 cursor-pointer select-none"
                onClick={() => handleSort('variance')}
              >
                <div className="flex items-center justify-end gap-1.5">
                  <span>Variance</span>
                  {sortField === 'variance' ? (
                    sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />
                  ) : (
                    <ArrowUpDown size={12} className="opacity-40" />
                  )}
                </div>
              </th>
              <th className="py-3 px-3 text-center font-semibold text-slate-700">Status</th>
              {showFormula && (
                <th className="py-3 px-4 text-start font-semibold text-slate-700">Formula & Accounting Mapping</th>
              )}
              <th className="py-3 px-3 text-center font-semibold text-slate-700">Audit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedRows.length === 0 ? (
              <tr>
                <td colSpan={showFormula ? 8 : 7} className="py-8 text-center text-slate-400">
                  No matching metrics found.
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => {
                const variance = varianceOf(row);
                const change = changes.get(row.key);
                const vPct = { text: pctText(change), num: num(change?.change_pct) };

                const currentFormatted = row.isDays
                  ? formatDays(row.currentVal)
                  : formatCurrencyAmount(row.currentVal, currency);

                const comparativeFormatted = row.isDays
                  ? formatDays(row.comparativeVal)
                  : formatCurrencyAmount(row.comparativeVal, currency);

                const varianceFormatted = row.isDays
                  ? formatDays(variance)
                  : formatCurrencyAmount(variance, currency);

                return (
                  <tr
                    key={row.key}
                    onClick={() => onSelectMetric?.(row.key)}
                    className="hover:bg-indigo-50/20 transition-colors cursor-pointer group"
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      <div className="flex items-center gap-2">
                        <span>{row.name}</span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3">
                      <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        {row.category}
                      </span>
                    </td>

                    <td className="py-2.5 px-4 text-end font-mono font-bold text-slate-900">
                      {currentFormatted}
                    </td>

                    <td className="py-2.5 px-4 text-end font-mono text-slate-500">
                      {comparativeFormatted}
                    </td>

                    <td className="py-2.5 px-4 text-end font-mono">
                      <div className="flex items-center justify-end gap-1.5">
                        <span
                          className={
                            variance !== null && variance > 0
                              ? 'text-emerald-700'
                              : variance !== null && variance < 0
                              ? 'text-rose-700'
                              : 'text-slate-500'
                          }
                        >
                          {variance !== null && variance > 0 ? '+' : ''}
                          {varianceFormatted}
                        </span>
                        <span className="text-[10px] text-slate-400">({vPct.text})</span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${row.statusColor}`}
                      >
                        {row.status}
                      </span>
                    </td>

                    {showFormula && (
                      <td className="py-2.5 px-4 text-slate-500 text-[11px]">
                        <div>{row.formula}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-xs">
                          {row.sourceAccounts}
                        </div>
                      </td>
                    )}

                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMetric?.(row.key);
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 transition"
                        title="View formula decomposition & source ledger entries"
                      >
                        <Eye size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
