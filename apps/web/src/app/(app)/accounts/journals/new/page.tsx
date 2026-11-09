'use client';

import { JournalEditor } from '@/components/journal-editor';
import { PageHeader } from '@/components/ui';

export default function NewJournalPage() {
  return (
    <>
      <PageHeader title="New journal" />
      <JournalEditor />
    </>
  );
}
