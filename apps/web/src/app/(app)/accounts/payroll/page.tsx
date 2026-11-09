'use client';

import PayrollPage from '@/app/(app)/payroll/page';
import { ModuleNavTabs, OPERATIONS_TABS } from '@/components/module-nav-tabs';

export default function AccountsPayrollPage() {
  return (
    <>
      <ModuleNavTabs tabs={OPERATIONS_TABS} />
      <PayrollPage />
    </>
  );
}
