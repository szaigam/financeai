import type { ReactNode } from 'react';
import { PageHero, Section } from './site-chrome';
import { OperatorDetails } from './site-sections';

/** Legal pages are drafts until the operator's legal adviser has reviewed them, and say so at the top. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageHero eyebrow="Legal" title={title} />
      <Section>
        <div role="note" className="mb-6 rounded-xl border border-warning/30 bg-warning-soft p-4 text-[14px] text-warning">
          <b>Draft, not legally reviewed.</b> This text describes how the software handles data. It has not been reviewed by a lawyer and does not yet
          name the operating company&apos;s registered details; both are required before it is relied on.
        </div>
        <OperatorDetails />
        <div className="prose-legal mt-6 max-w-3xl space-y-4 text-[15px] leading-7 text-ink [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-navy [&_ul]:list-disc [&_ul]:pl-5">{children}</div>
      </Section>
    </>
  );
}
