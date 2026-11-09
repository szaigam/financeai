'use client';

import BankingPage from '@/app/(app)/banking/page';
import { ModuleNavTabs, BANKING_TABS } from '@/components/module-nav-tabs';

export default function AccountsBankingPage() {
  return (
    <>
      <ModuleNavTabs tabs={BANKING_TABS} />
      <BankingPage />
    </>
  );
}
