'use client';

import InventoryPage from '@/app/(app)/inventory/page';
import { ModuleNavTabs, OPERATIONS_TABS } from '@/components/module-nav-tabs';

export default function AccountsInventoryPage() {
  return (
    <>
      <ModuleNavTabs tabs={OPERATIONS_TABS} />
      <InventoryPage />
    </>
  );
}
