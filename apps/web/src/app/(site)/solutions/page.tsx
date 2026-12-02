import { CallToAction, PageHero, Section, Tile } from '@/components/site/site-chrome';
import { SOLUTIONS } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Solutions', 'How CFOs, Chartered Accountants, FP&A teams, analysts, SMEs and multi-company groups use FinAI Suite.', '/solutions');

export default function SolutionsPage() {
  return (
    <>
      <PageHero eyebrow="Solutions" title="Workflows for each finance role" />
      <Section><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{SOLUTIONS.map((s) => <Tile key={s.slug} href={`/solutions/${s.slug}`} title={s.title}>{s.audience}</Tile>)}</div></Section>
      <CallToAction />
    </>
  );
}
