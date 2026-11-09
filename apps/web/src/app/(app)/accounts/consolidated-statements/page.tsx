'use client';

import StatementsPage from '@/app/(app)/consolidation/statements/page';
import { ModuleNavTabs, STATEMENTS_TABS } from '@/components/module-nav-tabs';

export default function AccountsConsolidatedStatementsPage() {
  return (
    <>
      <ModuleNavTabs tabs={STATEMENTS_TABS} />
      <StatementsPage />
    </>
  );
}
