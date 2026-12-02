import Link from 'next/link';
import { PageHero, Section } from '@/components/site/site-chrome';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Careers', 'Open roles at FinAI Suite.', '/careers');

export default function CareersPage() {
  return (
    <>
      <PageHero eyebrow="Careers" title="Careers" />
      <Section>
        <p role="status" className="rounded-2xl border border-line bg-canvas p-6 text-[15px] text-ink-2">
          There are no open roles listed at the moment. To introduce yourself, use the <Link href="/contact" className="text-accent underline">contact form</Link> with the enquiry type &ldquo;General enquiry&rdquo;.
        </p>
      </Section>
    </>
  );
}
