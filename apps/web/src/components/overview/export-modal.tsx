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
        
        // Exactly the classifications the engine returns (overview balance_sheet_classifications); nothing else.
        rows.push(['Assets', 'Cash and Bank', bs.assets?.cash_and_bank]);
        rows.push(['Assets', 'Short-Term Investments', bs.assets?.short_term_investments]);
        rows.push(['Assets', 'Trade Receivables', bs.assets?.accounts_receivable]);
        rows.push(['Assets', 'Inventory', bs.assets?.inventory]);
        rows.push(['Assets', 'Other Current Assets', bs.assets?.other_current_assets]);
        rows.push(['Assets', 'Total Current Assets', bs.assets?.total_current_assets]);
        rows.push(['Assets', 'Total Non-Current Assets', bs.assets?.total_non_current_assets]);
        rows.push(['Assets', 'TOTAL ASSETS', bs.assets?.total_assets]);

        rows.push(['Liabilities', 'Trade Payables', bs.liabilities?.trade_payables]);
        rows.push(['Liabilities', 'Short-Term Debt', bs.liabilities?.short_term_debt]);
        rows.push(['Liabilities', 'Other Current Liabilities', bs.liabilities?.other_current_liabilities]);
        rows.push(['Liabilities', 'Total Current Liabilities', bs.liabilities?.total_current_liabilities]);
        rows.push(['Liabilities', 'Long-Term Debt', bs.liabilities?.long_term_debt]);
        rows.push(['Liabilities', 'Other Non-Current Liabilities', bs.liabilities?.other_non_current_liabilities]);
        rows.push(['Liabilities', 'Total Non-Current Liabilities', bs.liabilities?.total_non_current_liabilities]);
        rows.push(['Liabilities', 'TOTAL LIABILITIES', bs.liabilities?.total_liabilities]);

        rows.push(['Equity', 'Share Capital and Reserves', bs.equity?.share_capital_reserves]);
        rows.push(['Equity', 'Current Period Earnings', bs.equity?.current_period_earnings]);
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
        <div className="flex items-center justify-between pb-3 border-b border-line">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-[8px] bg-accent/10 text-accent">
              <FileSpreadsheet size={18} />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">Export Financial Overview</h2>
              <p className="text-[12px] text-ink-2">{entity.name} · {period?.name}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-[6px] p-1.5 text-ink-2 hover:bg-subtle hover:text-ink"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <p className="text-[12px] font-medium text-ink">Select sections to include in the export:</p>
          <label className="flex items-center gap-3 rounded-[8px] border border-line p-3 text-[13px] hover:bg-canvas cursor-pointer">
            <input
              type="checkbox"
              checked={includeKpis}
              onChange={(e) => setIncludeKpis(e.target.checked)}
              className="size-4 rounded text-accent focus:ring-accent"
            />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-ink">24 Executive KPIs</span>
              <p className="text-[11px] text-ink-2">Revenue, margins, EBITDA, working capital, and cash balances</p>
            </div>
          </label>

          <label className="flex items-center gap-3 rounded-[8px] border border-line p-3 text-[13px] hover:bg-canvas cursor-pointer">
            <input
              type="checkbox"
              checked={includeStatements}
              onChange={(e) => setIncludeStatements(e.target.checked)}
              className="size-4 rounded text-accent focus:ring-accent"
            />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-ink">Balance Sheet & Cash Flow</span>
              <p className="text-[11px] text-ink-2">Classified assets/liabilities/equity and indirect cash bridge</p>
            </div>
          </label>

          <label className="flex items-center gap-3 rounded-[8px] border border-line p-3 text-[13px] hover:bg-canvas cursor-pointer">
            <input
              type="checkbox"
              checked={includeRatios}
              onChange={(e) => setIncludeRatios(e.target.checked)}
              className="size-4 rounded text-accent focus:ring-accent"
            />
            <div className="min-w-0 flex-1">
              <span className="font-semibold text-ink">Financial Ratios & Advanced Models</span>
              <p className="text-[11px] text-ink-2">Liquidity, solvency, Altman Z, Piotroski F, and Beneish M scores</p>
            </div>
          </label>
        </div>

        <div className="mt-6 flex flex-col gap-2 pt-3 border-t border-line">
          <button
            onClick={handleExportCsv}
            className="flex w-full items-center justify-center gap-2 rounded-[8px] bg-navy py-2.5 text-[13px] font-semibold text-white shadow-xs hover:bg-navy/90 transition-colors"
          >
            <Download size={15} /> Download Full CSV / Excel Workbook
          </button>
          
          <button
            onClick={handlePrint}
            className="flex w-full items-center justify-center gap-2 rounded-[8px] border border-line bg-white py-2 text-[13px] font-medium text-ink hover:bg-canvas transition-colors"
          >
            <Printer size={15} className="text-ink-2" /> Print / PDF Executive View
          </button>
        </div>
      </div>
    </div>
  );
}
