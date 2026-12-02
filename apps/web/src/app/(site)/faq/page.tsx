import { CallToAction, PageHero, Section } from '@/components/site/site-chrome';
import { FAQ } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('FAQ', 'Answers about data sources, advice, trials, companies, integrations, AI, access control and cancellation.', '/faq');

export default function FaqPage() {
  return (
    <>
      <PageHero eyebrow="FAQ" title="Frequently asked questions" />
      <Section>
        <div className="space-y-3">
          {FAQ.map((f) => (
            <details key={f.q} className="group rounded-2xl border border-line p-5 open:bg-canvas">
              <summary className="cursor-pointer font-semibold text-ink focus-visible:outline-2 focus-visible:outline-accent">{f.q}</summary>
              <p className="mt-2 text-[15px] leading-7 text-ink-2">{f.a}</p>
            </details>
          ))}
        </div>
      </Section>
      <CallToAction />
    </>
  );
}
