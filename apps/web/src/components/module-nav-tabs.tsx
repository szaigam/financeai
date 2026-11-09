'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface TabItem {
  label: string;
  href: string;
  badge?: number | string;
}

export function ModuleNavTabs({ tabs }: { tabs: TabItem[] }) {
  const pathname = usePathname();
  return (
    <div className="no-print mb-4 flex flex-wrap items-center gap-1.5 border-b border-slate-200/80 pb-2.5">
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] transition ${
              active
                ? 'bg-[#2563eb] text-white shadow-2xs font-semibold'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
            }`}
          >
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${active ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {tab.badge}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

export const PAYABLES_TABS: TabItem[] = [
  { label: 'Vendor Bills & Payables', href: '/accounts/payables' },
  { label: 'Purchase Orders & Receiving', href: '/accounts/purchase-orders' },
  { label: 'Employee Expense Claims', href: '/accounts/expenses' },
];

export const RECEIVABLES_TABS: TabItem[] = [
  { label: 'Customer Invoices & AR', href: '/accounts/receivables' },
  { label: 'Collections & Bad Debts', href: '/accounts/collections' },
];

export const BANKING_TABS: TabItem[] = [
  { label: 'Bank Accounts & Reconciliation', href: '/accounts/banking' },
  { label: 'Currency Revaluation (FX)', href: '/accounts/currency-revaluation' },
];

export const OPERATIONS_TABS: TabItem[] = [
  { label: 'Fixed Assets Register', href: '/accounts/fixed-assets' },
  { label: 'Inventory & Costing (NRV)', href: '/accounts/inventory' },
  { label: 'Tax Management & Returns', href: '/accounts/tax' },
  { label: 'Project Accounting', href: '/accounts/projects' },
  { label: 'Payroll Runs', href: '/accounts/payroll' },
];

export const CLOSE_TABS: TabItem[] = [
  { label: 'Financial Periods & Close', href: '/accounts/close' },
  { label: 'Close Checklist & Substantiation', href: '/accounts/close-checklist' },
  { label: 'Recurring Journal Schedules', href: '/accounts/recurring-journals' },
];

export const STATEMENTS_TABS: TabItem[] = [
  { label: 'Financial Statements', href: '/accounts/statements' },
  { label: 'Consolidated Statements', href: '/accounts/consolidated-statements' },
  { label: 'Intercompany Netting', href: '/accounts/intercompany' },
];

export const FINANCE_OVERVIEW_TABS: TabItem[] = [
  { label: 'Finance Overview', href: '/finance/overview' },
  { label: 'Statement Analysis', href: '/finance/analysis' },
  { label: 'Financial Ratios', href: '/finance/ratios' },
  { label: 'Working Capital', href: '/finance/working-capital' },
];

export const FPA_TABS: TabItem[] = [
  { label: 'Variance Analysis', href: '/finance/fpa' },
  { label: 'Budgets & Targets', href: '/finance/budgets' },
  { label: 'Forecast Versions', href: '/finance/forecasts' },
  { label: 'Cash Flow Forecast', href: '/finance/cash-flow-forecast' },
  { label: 'Scenario Modeling', href: '/finance/scenarios' },
];

export const MODELLING_TABS: TabItem[] = [
  { label: '3-Statement Projections', href: '/corporate-finance/modelling' },
  { label: 'DCF Valuation', href: '/investment-banking/dcf' },
  { label: 'WACC Analysis', href: '/corporate-finance/wacc' },
  { label: 'Trading Comparables', href: '/investment-banking/comparables' },
  { label: 'Precedent Deals', href: '/investment-banking/precedents' },
  { label: 'LBO Model', href: '/investment-banking/lbo' },
  { label: 'M&A Merger Model', href: '/investment-banking/merger' },
  { label: 'Capital Budgeting', href: '/corporate-finance/capital-budgeting' },
];
