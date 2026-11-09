'use client';

import RecurringJournalsPage from '@/app/(app)/audit/recurring/page';
import { ModuleNavTabs, CLOSE_TABS } from '@/components/module-nav-tabs';

export default function AccountsRecurringJournalsPage() {
  return (
    <>
      <ModuleNavTabs tabs={CLOSE_TABS} />
      <RecurringJournalsPage />
    </>
  );
}
