'use client';

import { Check, Download, FileSpreadsheet, FileText, Printer, X } from 'lucide-react';
import React, { useState } from 'react';
import { useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

interface RatioExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  ratios: any[];
  dupontModels: any[];
  viewMode: string;
  compareMode: string;
}

export function RatioExportModal({
  isOpen,
  onClose,
  ratios,
  dupontModels,
  viewMode,
  compareMode,
}: RatioExportModalProps) {
  const { entity, period } = useWorkspace();
  const [includeAllRatios, setIncludeAllRatios] = useState(true);
  const [includeDuPont, setIncludeDuPont] = useState(true);
  const [includeFormulas, setIncludeFormulas] = useState(true);

  if (!isOpen) return null;

  const handleExportCsv = () => {
    const rows: (string | number | null | undefined)[][] = [];

    // Header Metadata
    rows.push(['FINAI SUITE - FINANCIAL RATIOS & INTELLIGENCE EXPORT']);
    rows.push(['Entity Name', entity.name]);
    rows.push(['Entity ID', entity.id]);
    rows.push(['Reporting Period', period?.name || 'Current']);
    rows.push(['Reporting Grain / Basis', viewMode.toUpperCase()]);
    rows.push(['Comparative Scope', compareMode.toUpperCase()]);
    rows.push(['Functional Currency', entity.functional_currency]);
    rows.push(['Export Timestamp', new Date().toISOString()]);
    rows.push([]);

    // 1. Ratio Register
    if (includeAllRatios && ratios?.length) {
      rows.push(['--- FINANCIAL RATIO REGISTER ---']);
      rows.push([
        'Category',
        'Ratio Name',
        'Current Value',
        'Comparative Value',
        'Variance',
        'Status',
        'Unit',
        ...(includeFormulas ? ['Formula'] : []),
      ]);
      for (const r of ratios) {
        rows.push([
          r.category_code,
          r.label,
          r.value ?? 'N/A',
          r.comparative ?? 'N/A',
          r.change ?? 'N/A',
          r.status ?? 'AVAILABLE',
          r.suffix?.trim() || 'x',
          ...(includeFormulas ? [r.formula] : []),
        ]);
      }
      rows.push([]);
    }

    // 2. DuPont Analysis Section
    if (includeDuPont && dupontModels?.length) {
      rows.push(['--- DUPONT RETURN ON EQUITY DECOMPOSITION ---']);
      for (const model of dupontModels) {
        rows.push([`Model: ${model.label}`, `Calculated Result: ${model.result_percent ?? 'N/A'}%`]);
        rows.push(['Step Number', 'Step Name', 'Step Factor Value', 'Formula']);
        for (const step of model.steps || []) {
          rows.push([step.step_no, step.label, step.value ?? 'N/A', step.formula]);
        }
        rows.push([]);
      }
    }

    const timestamp = new Date().toISOString().slice(0, 10);
    const filename = `FinAI_Ratios_${entity.name.replace(/\s+/g, '_')}_${period?.name || 'Period'}_${timestamp}.csv`;
    downloadCsv(filename, rows);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
              <Download size={18} />
            </div>
            <div>
              <h3 className="text-[16px] font-bold text-slate-900">Export Financial Ratios</h3>
              <p className="text-[11px] text-slate-500">Official reporting export from posted ledger balances</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
          >
            <X size={16} />
          </button>
        </div>

        <div className="my-5 space-y-3">
          <div className="text-[12px] font-semibold text-slate-700 uppercase tracking-wider">
            Include in Export
          </div>
          <label className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-[12px] text-slate-800">
            <input
              type="checkbox"
              checked={includeAllRatios}
              onChange={(e) => setIncludeAllRatios(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-0"
            />
            <span className="font-medium">All 28 Financial Ratios across 6 Categories</span>
          </label>
          <label className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-[12px] text-slate-800">
            <input
              type="checkbox"
              checked={includeDuPont}
              onChange={(e) => setIncludeDuPont(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-0"
            />
            <span className="font-medium">DuPont 3-Step & 5-Step Model Decompositions</span>
          </label>
          <label className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-[12px] text-slate-800">
            <input
              type="checkbox"
              checked={includeFormulas}
              onChange={(e) => setIncludeFormulas(e.target.checked)}
              className="rounded text-indigo-600 focus:ring-0"
            />
            <span className="font-medium">Mathematical Formulas & Mappings</span>
          </label>
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={() => {
              onClose();
              window.print();
            }}
            className="btn btn-sm inline-flex items-center gap-1.5 text-slate-700"
          >
            <Printer size={13} />
            <span>Print or PDF</span>
          </button>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn btn-sm">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn btn-sm btn-primary inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet size={13} />
              <span>Download Excel / CSV</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
