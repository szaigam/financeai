'use client';

import PurchasingPage from '@/app/(app)/purchasing/page';
import { ModuleNavTabs, PAYABLES_TABS } from '@/components/module-nav-tabs';

export default function AccountsPurchaseOrdersPage() {
  return (
    <>
      <ModuleNavTabs tabs={PAYABLES_TABS} />
      <PurchasingPage />
    </>
  );
}
