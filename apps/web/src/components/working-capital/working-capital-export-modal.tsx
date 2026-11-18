'use client';

import React from 'react';
import { Download, FileSpreadsheet, FileText, Printer, X } from 'lucide-react';
import { compareValues, pctText } from '@/lib/compare';
import { downloadCsv } from '@/lib/csv';
import { useWorkspace } from '@/lib/context';
import {
  formatCurrencyAmount,
  formatDays,
  type WorkingCapitalReportData,
} from './types';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: WorkingCapitalReportData;
}

export function WorkingCapitalExportModal({ isOpen, onClose, data }: ExportModalProps) {
  const { entity } = useWorkspace();
  const currency = data.currency || entity.functional_currency;

  if (!isOpen) return null;

  const exportRegisterCsv = async () => {
    const m = data.measures || {};
    const cm = data.comparative_measures || {};
    const ratiosMap = new Map((data.ratios || []).map((r) => [r.ratio_key, r]));

    const dso = ratiosMap.get('dso');
    const dio = ratiosMap.get('dio');
    const dpo = ratiosMap.get('dpo');
    const ccc = ratiosMap.get('cash_conversion_cycle');

    // Percentage changes from the calculation engine, which gives none from a zero base or across a change of sign.
    const changes = await compareValues([
      { key: "m.working_capital|cm.working_capital", current: m.working_capital, previous: cm.working_capital },
      { key: "m.current_assets|cm.current_assets", current: m.current_assets, previous: cm.current_assets },
      { key: "m.current_liabilities|cm.current_liabilities", current: m.current_liabilities, previous: cm.current_liabilities },
      { key: "m.cash|cm.cash", current: m.cash, previous: cm.cash },
      { key: "m.receivables|cm.receivables", current: m.receivables, previous: cm.receivables },
      { key: "m.inventory|cm.inventory", current: m.inventory, previous: cm.inventory },
      { key: "m.payables|cm.payables", current: m.payables, previous: cm.payables },
      { key: "dso?.value|dso?.comparative", current: dso?.value, previous: dso?.comparative },
      { key: "dio?.value|dio?.comparative", current: dio?.value, previous: dio?.comparative },
      { key: "dpo?.value|dpo?.comparative", current: dpo?.value, previous: dpo?.comparative },
      { key: "ccc?.value|ccc?.comparative", current: ccc?.value, previous: ccc?.comparative },
    ]);
    const rows = [
      ['Metric', 'Current Period', 'Comparative Period', 'Variance %', 'Formula'],
      ['Net Working Capital', formatCurrencyAmount(m.working_capital, currency), formatCurrencyAmount(cm.working_capital, currency), pctText(changes.get("m.working_capital|cm.working_capital")), 'Current Assets - Current Liabilities'],
      ['Total Current Assets', formatCurrencyAmount(m.current_assets, currency), formatCurrencyAmount(cm.current_assets, currency), pctText(changes.get("m.current_assets|cm.current_assets")), 'Sum of all current assets'],
      ['Total Current Liabilities', formatCurrencyAmount(m.current_liabilities, currency), formatCurrencyAmount(cm.current_liabilities, currency), pctText(changes.get("m.current_liabilities|cm.current_liabilities")), 'Sum of all current liabilities'],
      ['Cash and Cash Equivalents', formatCurrencyAmount(m.cash, currency), formatCurrencyAmount(cm.cash, currency), pctText(changes.get("m.cash|cm.cash")), 'Bank and Cash balances'],
      ['Trade Receivables', formatCurrencyAmount(m.receivables, currency), formatCurrencyAmount(cm.receivables, currency), pctText(changes.get("m.receivables|cm.receivables")), 'Open customer invoices balance'],
      ['Inventory', formatCurrencyAmount(m.inventory, currency), formatCurrencyAmount(cm.inventory, currency), pctText(changes.get("m.inventory|cm.inventory")), 'On-hand merchandise inventory at cost'],
      ['Trade Payables', formatCurrencyAmount(m.payables, currency), formatCurrencyAmount(cm.payables, currency), pctText(changes.get("m.payables|cm.payables")), 'Open vendor bills balance'],
      ['Days Sales Outstanding (DSO)', formatDays(dso?.value), formatDays(dso?.comparative), pctText(changes.get("dso?.value|dso?.comparative")), '(Receivables / Revenue) * Days'],
      ['Days Inventory Outstanding (DIO)', formatDays(dio?.value), formatDays(dio?.comparative), pctText(changes.get("dio?.value|dio?.comparative")), '(Inventory / COGS) * Days'],
      ['Days Payables Outstanding (DPO)', formatDays(dpo?.value), formatDays(dpo?.comparative), pctText(changes.get("dpo?.value|dpo?.comparative")), '(Payables / COGS) * Days'],
      ['Cash Conversion Cycle (CCC)', formatDays(ccc?.value), formatDays(ccc?.comparative), pctText(changes.get("ccc?.value|ccc?.comparative")), 'DSO + DIO - DPO'],
    ];

    downloadCsv(`working-capital-report-${entity.name}-${data.period}.csv`, rows);
    onClose();
  };

  const exportReconciliationCsv = () => {
    const ar = data.receivables_check;
    const ap = data.payables_check;

    const rows = [
      ['Subledger Section', 'Control Account', 'Subledger Total', 'GL Control Balance', 'Difference', 'Status'],
      [
        'Accounts Receivable',
        ar.control_account ? `${ar.control_account.code} - ${ar.control_account.name}` : '1100 Trade receivables',
        formatCurrencyAmount(ar.subledger_total, currency),
        formatCurrencyAmount(ar.control_balance, currency),
        formatCurrencyAmount(ar.difference, currency),
        ar.reconciled ? 'RECONCILED' : 'VARIANCE_DETECTED',
      ],
      [
        'Accounts Payable',
        ap.control_account ? `${ap.control_account.code} - ${ap.control_account.name}` : '2000 Trade payables',
        formatCurrencyAmount(ap.subledger_total, currency),
        formatCurrencyAmount(ap.control_balance, currency),
        formatCurrencyAmount(ap.difference, currency),
        ap.reconciled ? 'RECONCILED' : 'VARIANCE_DETECTED',
      ],
    ];

    downloadCsv(`subledger-reconciliation-${entity.name}-${data.period}.csv`, rows);
    onClose();
  };

  const handlePrint = () => {
    onClose();
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Download size={18} />
            </span>
            <h3 className="text-[15px] font-bold text-slate-900">Export Working Capital Intelligence</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <p className="text-[12px] text-slate-600">
            Select the required financial report format to export for {entity.name} ({data.period}):
          </p>

          <button
            type="button"
            onClick={exportRegisterCsv}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3.5 text-start hover:border-indigo-400 hover:bg-indigo-50/20 transition group"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 group-hover:bg-emerald-100 transition">
                <FileSpreadsheet size={18} />
              </span>
              <div>
                <h4 className="text-[13px] font-semibold text-slate-800">
                  Full Working Capital Register (CSV)
                </h4>
                <p className="text-[11px] text-slate-500">
                  All 11 metrics with comparative periods and variances
                </p>
              </div>
            </div>
            <Download size={16} className="text-slate-400 group-hover:text-indigo-600" />
          </button>

          <button
            type="button"
            onClick={exportReconciliationCsv}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3.5 text-start hover:border-indigo-400 hover:bg-indigo-50/20 transition group"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600 group-hover:bg-blue-100 transition">
                <FileText size={18} />
              </span>
              <div>
                <h4 className="text-[13px] font-semibold text-slate-800">
                  Subledger Reconciliation Audit (CSV)
                </h4>
                <p className="text-[11px] text-slate-500">
                  Accounts Receivable and Accounts Payable tie-out records
                </p>
              </div>
            </div>
            <Download size={16} className="text-slate-400 group-hover:text-indigo-600" />
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3.5 text-start hover:border-indigo-400 hover:bg-indigo-50/20 transition group"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-lg bg-purple-50 text-purple-600 group-hover:bg-purple-100 transition">
                <Printer size={18} />
              </span>
              <div>
                <h4 className="text-[13px] font-semibold text-slate-800">
                  Print or Save as PDF
                </h4>
                <p className="text-[11px] text-slate-500">
                  Executive print layout with charts and diagnostic tables
                </p>
              </div>
            </div>
            <Printer size={16} className="text-slate-400 group-hover:text-indigo-600" />
          </button>
        </div>

        <div className="mt-5 pt-3 border-t border-slate-100 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 transition"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
