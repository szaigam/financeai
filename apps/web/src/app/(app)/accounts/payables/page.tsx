'use client';

import { SubledgerView } from '@/components/subledger-view';
import { ModuleNavTabs, PAYABLES_TABS } from '@/components/module-nav-tabs';

export default function AccountsPayablePage() {
  return (
    <>
      <ModuleNavTabs tabs={PAYABLES_TABS} />
      <SubledgerView
        ledgerCode="AP"
        customTitle="Accounts Payable"
        customDescription="Manage vendor bills, payments, vendors, and payables aging with automated General Ledger control account reconciliation."
      />
    </>
  );
}
