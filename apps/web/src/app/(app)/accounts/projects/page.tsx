'use client';

import ProjectsPage from '@/app/(app)/projects/page';
import { ModuleNavTabs, OPERATIONS_TABS } from '@/components/module-nav-tabs';

export default function AccountsProjectsPage() {
  return (
    <>
      <ModuleNavTabs tabs={OPERATIONS_TABS} />
      <ProjectsPage />
    </>
  );
}
