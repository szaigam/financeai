import { CallToAction, PageHero, Section, Tile } from '@/components/site/site-chrome';
import { INDUSTRIES } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Industries', 'How FinAI Suite\'s general-purpose finance features apply in professional services, manufacturing, retail, technology and nonprofits.', '/industries');

export default function IndustriesPage() {
  return (
    <>
      <PageHero eyebrow="Industries" title="Uses by industry">
        These pages describe how the general finance features apply in each sector. FinAI Suite does not provide
        industry-specific regulatory reporting or claim sector compliance.
      </PageHero>
      <Section><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{INDUSTRIES.map((s) => <Tile key={s.slug} href={`/industries/${s.slug}`} title={s.title}>{s.summary}</Tile>)}</div></Section>
      <CallToAction />
    </>
  );
}
