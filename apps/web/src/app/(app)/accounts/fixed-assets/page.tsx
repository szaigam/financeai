'use client';

import AssetsPage from '@/app/(app)/assets/page';
import { ModuleNavTabs, OPERATIONS_TABS } from '@/components/module-nav-tabs';

export default function AccountsFixedAssetsPage() {
  return (
    <>
      <ModuleNavTabs tabs={OPERATIONS_TABS} />
      <AssetsPage />
    </>
  );
}
