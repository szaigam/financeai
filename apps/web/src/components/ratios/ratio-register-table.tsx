'use client';

import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Filter,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Change } from '@/components/finance';
import { DataSourceBadge, ratioSource } from '@/components/financial/data-source-badge';
import { useFinancialFormat } from '@/lib/financial-format';

interface RatioRegisterTableProps {
  ratios: any[];
  categories: { code: string; label: string }[];
  onSelectRatio: (ratioKey: string) => void;
}

export function RatioRegisterTable({ ratios, categories = [], onSelectRatio }: RatioRegisterTableProps) {
  const fmt = useFinancialFormat();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [showFormulas, setShowFormulas] = useState(true);
  const [sortCol, setSortCol] = useState<'label' | 'value' | 'change'>('label');
  const [sortAsc, setSortAsc] = useState(true);

  // Grouping & Filtering
  const filteredRatios = useMemo(() => {
    return (ratios || []).filter((r) => {
      const matchCat = selectedCategory === 'ALL' || r.category_code === selectedCategory;
      const term = searchTerm.toLowerCase().trim();
      const matchSearch =
        !term ||
        r.label?.toLowerCase().includes(term) ||
        r.ratio_key?.toLowerCase().includes(term) ||
        r.formula?.toLowerCase().includes(term);
      return matchCat && matchSearch;
    });
  }, [ratios, selectedCategory, searchTerm]);

  // Sorting
  const sortedRatios = useMemo(() => {
    return [...filteredRatios].sort((a, b) => {
      if (sortCol === 'label') {
        const res = (a.label || '').localeCompare(b.label || '');
        return sortAsc ? res : -res;
      }
      if (sortCol === 'value') {
        const valA = a.value !== null && a.value !== undefined ? Number(a.value) : -Infinity;
        const valB = b.value !== null && b.value !== undefined ? Number(b.value) : -Infinity;
        return sortAsc ? valA - valB : valB - valA;
      }
      if (sortCol === 'change') {
        const chgA = a.change !== null && a.change !== undefined ? Number(a.change) : -Infinity;
        const chgB = b.change !== null && b.change !== undefined ? Number(b.change) : -Infinity;
        return sortAsc ? chgA - chgB : chgB - chgA;
      }
      return 0;
    });
  }, [filteredRatios, sortCol, sortAsc]);

  // Group by category if viewing ALL and not sorting by value/change
  const groupedCategories = useMemo(() => {
    if (selectedCategory !== 'ALL' || sortCol !== 'label') {
      return [{ code: 'RESULTS', label: 'Filtered Ratio Results', items: sortedRatios }];
    }
    return categories
      .map((cat) => ({
        ...cat,
        items: sortedRatios.filter((r) => r.category_code === cat.code),
      }))
      .filter((g) => g.items.length > 0);
  }, [categories, sortedRatios, selectedCategory, sortCol]);

  const handleSort = (col: 'label' | 'value' | 'change') => {
    if (sortCol === col) {
      setSortAsc(!sortAsc);
    } else {
      setSortCol(col);
      setSortAsc(true);
    }
  };

  return (
    <div className="space-y-4">
      {/* Control Bar: Search, Category Filter Pills, Formula Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Search Input */}
          <div className="relative w-56 sm:w-64">
            <Search size={14} className="absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search ratios or formulas..."
              className="w-full h-8 ps-8 pe-3 text-[12px] rounded-lg border border-slate-200 bg-slate-50 text-slate-800 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:bg-white transition"
            />
          </div>

          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => setSelectedCategory('ALL')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                selectedCategory === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All Categories ({ratios.length})
            </button>
            {categories.map((c) => (
              <button
                key={c.code}
                onClick={() => setSelectedCategory(c.code)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  selectedCategory === c.code
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right Toggle */}
        <button
          onClick={() => setShowFormulas((v) => !v)}
          className="btn btn-sm inline-flex items-center gap-1.5 text-[12px]"
          title="Toggle formula display in table"
        >
          {showFormulas ? <EyeOff size={13} /> : <Eye size={13} />}
          <span>{showFormulas ? 'Hide Formulas' : 'Show Formulas'}</span>
        </button>
      </div>

      {/* Ratios Table */}
      <div className="rounded-xl border border-line bg-white shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="fin-table">
            <thead>
              <tr>
                <th
                  onClick={() => handleSort('label')}
                  className="cursor-pointer select-none hover:text-slate-900"
                >
                  <div className="flex items-center gap-1">
                    <span>Ratio Name</span>
                    {sortCol === 'label' && (sortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('value')}
                  className="num cursor-pointer select-none hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Current</span>
                    {sortCol === 'value' && (sortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </div>
                </th>
                <th className="num">Comparative</th>
                <th
                  onClick={() => handleSort('change')}
                  className="num cursor-pointer select-none hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Variance</span>
                    {sortCol === 'change' && (sortAsc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                  </div>
                </th>
                <th className="num" title="Every balance taken at the period end">On closing balances</th>
                <th className="num" title="Balances averaged over opening and closing, where an opening exists">On average balances</th>
                <th>Source</th>
                {showFormulas && <th>Calculation Formula</th>}
                <th className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {groupedCategories.map((group) => (
                <React.Fragment key={group.code}>
                  {selectedCategory === 'ALL' && sortCol === 'label' && (
                    <tr className="bg-slate-50/80 font-semibold text-[12px] text-slate-800">
                      <td colSpan={showFormulas ? 9 : 8} className="py-2 px-4 uppercase tracking-wider text-slate-500">
                        {group.label} ({group.items.length})
                      </td>
                    </tr>
                  )}

                  {group.items.map((r: any) => {
                    const numVal = r.value !== null && r.value !== undefined ? Number(r.value) : null;
                    const compVal = r.comparative !== null && r.comparative !== undefined ? Number(r.comparative) : null;
                    const diff = r.change !== null && r.change !== undefined ? Number(r.change) : null;
                    const suffix = r.suffix || '';
                    const isAvail = numVal !== null;

                    return (
                      <tr
                        key={r.ratio_key}
                        onClick={() => onSelectRatio(r.ratio_key)}
                        className="hover:bg-indigo-50/50 cursor-pointer transition-colors"
                      >
                        <td className="font-medium text-slate-900">
                          <div className="flex items-center gap-2">
                            <span>{r.label}</span>
                            {r.review && (
                              <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.2 text-[10px] font-bold text-amber-700">
                                Review
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="num font-mono font-bold text-slate-900">
                          {isAvail ? fmt.unit(r.value, r.unit_code) : <span className="text-slate-400 font-normal">Not available</span>}
                        </td>

                        <td className="num font-mono text-slate-600">
                          {compVal !== null ? fmt.unit(r.comparative, r.unit_code) : <span className="text-slate-400">—</span>}
                        </td>

                        <td className="num font-mono">
                          {diff !== null ? (
                            <Change pct={diff.toFixed(2)} label="" suffix={suffix} goodWhenUp={!r.lower_is_better} />
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="num font-mono text-slate-700">{r.value_closing ? fmt.unit(r.value_closing, r.unit_code) : <span className="text-slate-400">—</span>}</td>
                        <td className="num font-mono text-slate-700" title={r.value_average ? undefined : 'No opening balance, or the ratio uses flows only'}>
                          {r.value_average ? fmt.unit(r.value_average, r.unit_code) : <span className="text-slate-400">—</span>}
                        </td>
                        <td>
                          <DataSourceBadge type={ratioSource(r)} title={r.reason ?? undefined} />
                          {!isAvail && r.reason && <span className="mt-0.5 block max-w-[220px] truncate text-[11px] text-slate-500" title={r.reason}>{r.reason}</span>}
                        </td>

                        {showFormulas && (
                          <td className="text-[12px] text-slate-500 font-mono truncate max-w-xs" title={r.formula}>
                            {r.formula}
                          </td>
                        )}

                        <td className="text-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectRatio(r.ratio_key);
                            }}
                            className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 hover:underline inline-flex items-center gap-1"
                          >
                            <span>Inspect</span>
                            <ArrowRight size={11} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}

              {filteredRatios.length === 0 && (
                <tr>
                  <td colSpan={showFormulas ? 9 : 8} className="py-8 text-center text-slate-400 text-[13px]">
                    No ratios matched your search criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
