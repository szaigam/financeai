'use client';

import CloseChecklistPage from '@/app/(app)/audit/close/page';
import { ModuleNavTabs, CLOSE_TABS } from '@/components/module-nav-tabs';

export default function AccountsCloseChecklistPage() {
  return (
    <>
      <ModuleNavTabs tabs={CLOSE_TABS} />
      <CloseChecklistPage />
    </>
  );
}
