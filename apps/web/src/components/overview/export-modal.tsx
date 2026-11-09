'use client';

import { Download, Printer, FileSpreadsheet, X, Check, FileText } from 'lucide-react';
import { useState } from 'react';
import { downloadCsv } from '@/lib/csv';
import { useWorkspace } from '@/lib/context';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  overviewData: any;
  range: string;
}

export function ExportModal({ isOpen, onClose, overviewData, range }: ExportModalProps) {
  const { entity, period } = useWorkspace();
  const [includeKpis, setIncludeKpis] = useState(true);
  const [includeStatements, setIncludeStatements] = useState(true);
  const [includeRatios, setIncludeRatios] = useState(true);
  const [includeAging, setIncludeAging] = useState(true);

  if (!isOpen || !overviewData) return null;

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const baseFilename = `FinAI_Overview_${entity.name.replace(/\s+/g, '_')}_${period?.name || 'Period'}_${range}_${timestamp}`;

  const handleExportCsv = () => {
    const rows: (string | number | null | undefined)[][] = [];

    // Metadata Header
    rows.push(['FINAI SUITE - FINANCIAL OVERVIEW EXPORT']);
    rows.push(['Entity Name', entity.name]);
    rows.push(['Entity ID', entity.id]);
    rows.push(['Reporting Period', period?.name || 'Current']);
    rows.push(['Range Horizon', range]);
    rows.push(['Functional Currency', entity.functional_currency]);
    rows.push(['Accounting Standard', entity.accounting_standard]);
    rows.push(['Export Timestamp', new Date().toISOString()]);
    rows.push([]);

    // 1. Executive KPIs Section
    if (includeKpis && overviewData.kpis) {
      rows.push(['--- 1. EXECUTIVE FINANCIAL KPIS ---']);
      rows.push(['Metric Key', 'Metric Label', 'Current Value', 'Previous Value', 'Change %', 'Provenance Basis']);
      const kpis = overviewData.kpis;
      for (const [key, val] of Object.entries<any>(kpis)) {
        rows.push([
          key,
          key.replace(/_/g, ' ').toUpperCase(),
          val.value ?? 'N/A',
          val.previous ?? 'N/A',
          val.change_pct !== null ? `${val.change_pct}%` : 'N/A',
          'General Ledger Posted Transactions',
        ]);
      }
      rows.push([]);
    }

    // 2. Balance Sheet & Cash Flow Section
    if (includeStatements) {
      const bs = overviewData.balance_sheet_classifications;
      if (bs) {
        rows.push(['--- 2. BALANCE SHEET CLASSIFICATIONS ---']);
        rows.push(['Category', 'Classification', 'Amount']);
        
        // Assets
        rows.push(['Assets', 'Cash and Bank', bs.assets?.cash]);
        rows.push(['Assets', 'Trade Receivables', bs.assets?.accounts_receivable]);
        rows.push(['Assets', 'Inventory', bs.assets?.inventory]);
        rows.push(['Assets', 'Other Current Assets', bs.assets?.other_current_assets]);
        rows.push(['Assets', 'Total Current Assets', bs.assets?.total_current_assets]);
        rows.push(['Assets', 'Property, Plant & Equipment', bs.assets?.property_plant_equipment]);
        rows.push(['Assets', 'Intangible Assets', bs.assets?.intangible_assets]);
        rows.push(['Assets', 'Investments', bs.assets?.investments]);
        rows.push(['Assets', 'Other Non-Current Assets', bs.assets?.other_non_current_assets]);
        rows.push(['Assets', 'Total Non-Current Assets', bs.assets?.total_non_current_assets]);
        rows.push(['Assets', 'TOTAL ASSETS', bs.assets?.total_assets]);

        // Liabilities
        rows.push(['Liabilities', 'Trade Payables', bs.liabilities?.trade_payables]);
        rows.push(['Liabilities', 'Short-Term Borrowings', bs.liabilities?.short_term_borrowings]);
        rows.push(['Liabilities', 'Accrued Expenses', bs.liabilities?.accrued_expenses]);
        rows.push(['Liabilities', 'Tax Liabilities', bs.liabilities?.tax_liabilities]);
        rows.push(['Liabilities', 'Total Current Liabilities', bs.liabilities?.total_current_liabilities]);
        rows.push(['Liabilities', 'Long-Term Borrowings', bs.liabilities?.long_term_borrowings]);
        rows.push(['Liabilities', 'Lease Liabilities', bs.liabilities?.lease_liabilities]);
        rows.push(['Liabilities', 'Total Non-Current Liabilities', bs.liabilities?.total_non_current_liabilities]);
        rows.push(['Liabilities', 'TOTAL LIABILITIES', bs.liabilities?.total_liabilities]);

        // Equity
        rows.push(['Equity', 'Share Capital', bs.equity?.share_capital]);
        rows.push(['Equity', 'Reserves', bs.equity?.reserves]);
        rows.push(['Equity', 'Retained Earnings', bs.equity?.retained_earnings]);
        rows.push(['Equity', 'Current Year Earnings', bs.equity?.current_year_earnings]);
        rows.push(['Equity', 'TOTAL EQUITY', bs.equity?.total_equity]);

        // Reconciliation
        rows.push(['Validation', 'Is Balanced (Assets = Liab + Equity)', bs.validation?.is_balanced ? 'YES' : 'NO']);
        rows.push(['Validation', 'Imbalance Difference', bs.validation?.difference]);
        rows.push([]);
      }

      // Cash Flow Bridge
      if (overviewData.cash_bridge) {
        rows.push(['--- 3. CASH FLOW BRIDGE (INDIRECT METHOD) ---']);
        rows.push(['Flow Type', 'Amount']);
        rows.push(['Operating Activities', overviewData.cash_bridge.operating]);
        rows.push(['Investing Activities', overviewData.cash_bridge.investing]);
        rows.push(['Financing Activities', overviewData.cash_bridge.financing]);
        rows.push(['Net Change in Cash', overviewData.cash_bridge.net]);
        rows.push([]);
      }
    }

    // 4. Financial Ratios & Scores
    if (includeRatios && overviewData.ratios) {
      rows.push(['--- 4. FINANCIAL RATIOS & SCORES ---']);
      rows.push(['Category', 'Ratio Name', 'Value', 'Formula / Reference']);
      for (const [cat, ratioMap] of Object.entries<any>(overviewData.ratios)) {
        for (const [rKey, rVal] of Object.entries<any>(ratioMap)) {
          rows.push([
            cat.toUpperCase(),
            rKey.replace(/_/g, ' ').toUpperCase(),
            rVal?.value ?? 'N/A (Missing Inputs)',
            rVal?.formula ?? 'N/A',
          ]);
        }
      }
      rows.push([]);
    }

    downloadCsv(`${baseFilename}.csv`, rows);
    onClose();
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-[14px] bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-[8px] bg-[#2563EB]/10 text-[#2563EB]">
              <FileSpreadsheet size={18} />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold text-[#172B4D]">Export Financial Overview</h2>
              <p className="text-[12px] text-[#64748B]">{entity.name} · {period?.name}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-[6px] p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#172B4D]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <p className="text-[12px] font-medium text-[#172B4D]">Select sections to include in the export:</p>
          <label className="flex items-center gap-3 rounded-[8px] border border-[#E2E8F0] p-3 text-[13px] hover:bg-[#F8FAFC] cursor-pointer">
            <input
              type="checkbox"
              checked={includeKpis}
              onChange={(e) => setIncludeKpis(e.target.checked)}
              className="size-4 rounded text-[#2563EB] focus:ring-[#2563EB]"
            />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-[#172B4D]">24 Executive KPIs</span>
              <p className="text-[11px] text-[#64748B]">Revenue, margins, EBITDA, working capital, and cash balances</p>
            </div>
          </label>

          <label className="flex items-center gap-3 rounded-[8px] border border-[#E2E8F0] p-3 text-[13px] hover:bg-[#F8FAFC] cursor-pointer">
            <input
              type="checkbox"
              checked={includeStatements}
              onChange={(e) => setIncludeStatements(e.target.checked)}
              className="size-4 rounded text-[#2563EB] focus:ring-[#2563EB]"
            />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-[#172B4D]">Balance Sheet & Cash Flow</span>
              <p className="text-[11px] text-[#64748B]">Classified assets/liabilities/equity and indirect cash bridge</p>
            </div>
          </label>

          <label className="flex items-center gap-3 rounded-[8px] border border-[#E2E8F0] p-3 text-[13px] hover:bg-[#F8FAFC] cursor-pointer">
            <input
              type="checkbox"
              checked={includeRatios}
              onChange={(e) => setIncludeRatios(e.target.checked)}
              className="size-4 rounded text-[#2563EB] focus:ring-[#2563EB]"
            />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-[#172B4D]">Financial Ratios & Advanced Models</span>
              <p className="text-[11px] text-[#64748B]">Liquidity, solvency, Altman Z, Piotroski F, and Beneish M scores</p>
            </div>
          </label>
        </div>

        <div className="mt-6 flex flex-col gap-2 pt-3 border-t border-[#E2E8F0]">
          <button
            onClick={handleExportCsv}
            className="flex w-full items-center justify-center gap-2 rounded-[8px] bg-[#163A5F] py-2.5 text-[13px] font-semibold text-white shadow-xs hover:bg-[#163A5F]/90 transition-colors"
          >
            <Download size={15} /> Download Full CSV / Excel Workbook
          </button>
          
          <button
            onClick={handlePrint}
            className="flex w-full items-center justify-center gap-2 rounded-[8px] border border-[#E2E8F0] bg-white py-2 text-[13px] font-medium text-[#172B4D] hover:bg-[#F8FAFC] transition-colors"
          >
            <Printer size={15} className="text-[#64748B]" /> Print / PDF Executive View
          </button>
        </div>
      </div>
    </div>
  );
}
