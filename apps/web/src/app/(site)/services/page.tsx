import { CallToAction, PageHero, Section, Tile } from '@/components/site/site-chrome';
import { SERVICES } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Services', 'What FinAI Suite software does across analysis, planning, cash, valuation, risk, automation, data integration and AI insights.', '/services');

export default function ServicesPage() {
  return (
    <>
      <PageHero eyebrow="Services" title="What the software does for your finance function">
        FinAI Suite is software. These pages describe its functions by area of work. It does not provide accounting,
        audit, tax, legal or investment advice; decisions based on its output remain yours and your advisers&apos;.
      </PageHero>
      <Section><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{SERVICES.map((s) => <Tile key={s.slug} href={`/services/${s.slug}`} title={s.title}>{s.summary}</Tile>)}</div></Section>
      <CallToAction />
    </>
  );
}
