'use client';

import type { ReactNode } from 'react';
import { Shell } from '@/components/shell';
import { ErrorState, Skeleton } from '@/components/ui';
import { WorkspaceProvider } from '@/lib/context';

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceProvider
      loading={<div className="mx-auto max-w-3xl pt-20"><Skeleton rows={8} /></div>}
      failed={(error, retry) => <ErrorState error={error} onRetry={retry} />}
    >
      <Shell>{children}</Shell>
    </WorkspaceProvider>
  );
}
