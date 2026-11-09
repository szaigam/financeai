'use client';

import ConsolidationPage from '@/app/(app)/consolidation/page';
import { ModuleNavTabs, STATEMENTS_TABS } from '@/components/module-nav-tabs';

export default function AccountsIntercompanyPage() {
  return (
    <>
      <ModuleNavTabs tabs={STATEMENTS_TABS} />
      <ConsolidationPage />
    </>
  );
}
