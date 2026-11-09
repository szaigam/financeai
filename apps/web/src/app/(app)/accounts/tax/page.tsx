'use client';

import TaxPage from '@/app/(app)/tax/page';
import { ModuleNavTabs, OPERATIONS_TABS } from '@/components/module-nav-tabs';

export default function AccountsTaxPage() {
  return (
    <>
      <ModuleNavTabs tabs={OPERATIONS_TABS} />
      <TaxPage />
    </>
  );
}
