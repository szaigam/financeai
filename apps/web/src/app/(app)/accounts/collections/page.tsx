'use client';

import CollectionsPage from '@/app/(app)/collections/page';
import { ModuleNavTabs, RECEIVABLES_TABS } from '@/components/module-nav-tabs';

export default function AccountsCollectionsPage() {
  return (
    <>
      <ModuleNavTabs tabs={RECEIVABLES_TABS} />
      <CollectionsPage />
    </>
  );
}
