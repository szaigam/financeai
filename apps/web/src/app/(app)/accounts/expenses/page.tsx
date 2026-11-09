'use client';

import ExpensesPage from '@/app/(app)/expenses/page';
import { ModuleNavTabs, PAYABLES_TABS } from '@/components/module-nav-tabs';

export default function AccountsExpensesPage() {
  return (
    <>
      <ModuleNavTabs tabs={PAYABLES_TABS} />
      <ExpensesPage />
    </>
  );
}
