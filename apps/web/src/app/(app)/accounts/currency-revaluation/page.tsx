'use client';

import RevaluationPage from '@/app/(app)/consolidation/revaluation/page';
import { ModuleNavTabs, BANKING_TABS } from '@/components/module-nav-tabs';

export default function AccountsCurrencyRevaluationPage() {
  return (
    <>
      <ModuleNavTabs tabs={BANKING_TABS} />
      <RevaluationPage />
    </>
  );
}
