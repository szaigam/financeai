'use client';

import { SubledgerView } from '@/components/subledger-view';
import { ModuleNavTabs, RECEIVABLES_TABS } from '@/components/module-nav-tabs';

export default function AccountsReceivablePage() {
  return (
    <>
      <ModuleNavTabs tabs={RECEIVABLES_TABS} />
      <SubledgerView
        ledgerCode="AR"
        customTitle="Accounts Receivable"
        customDescription="Manage customer invoices, receipts, customer accounts, credit limits, and receivables aging with General Ledger reconciliation."
      />
    </>
  );
}
