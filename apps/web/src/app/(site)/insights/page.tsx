import { PageHero, Section } from '@/components/site/site-chrome';
import { pageMeta } from '@/lib/site/meta';
import { ARTICLES } from '@/lib/site/articles';

export const metadata = pageMeta('Insights', 'Articles from the FinAI Suite team.', '/insights');

export default function InsightsPage() {
  return (
    <>
      <PageHero eyebrow="Insights" title="Insights" />
      <Section>
        {ARTICLES.length === 0
          ? <p role="status" className="rounded-2xl border border-line bg-canvas p-6 text-[15px] text-ink-2">No articles have been published yet.</p>
          : <ul className="space-y-4">{ARTICLES.map((a) => <li key={a.slug}><a href={`/insights/${a.slug}`} className="text-lg font-semibold text-accent hover:underline">{a.title}</a><p className="text-[14px] text-ink-2">{a.summary}</p></li>)}</ul>}
      </Section>
    </>
  );
}
