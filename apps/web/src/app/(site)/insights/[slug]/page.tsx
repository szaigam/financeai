import { notFound } from 'next/navigation';
import { Breadcrumbs, Section } from '@/components/site/site-chrome';
import { ARTICLES } from '@/lib/site/articles';
import { pageMeta } from '@/lib/site/meta';

export const dynamicParams = false;
// Next needs at least one entry when params are fixed; an unknown address is a 404 either way.
export const generateStaticParams = () => (ARTICLES.length ? ARTICLES.map((a) => ({ slug: a.slug })) : [{ slug: 'none' }]);
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = ARTICLES.find((x) => x.slug === slug);
  return a ? pageMeta(a.title, a.summary, `/insights/${a.slug}`) : {};
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = ARTICLES.find((x) => x.slug === slug);
  if (!a) notFound();
  return (
    <>
      <Breadcrumbs items={[['Home', '/'], ['Insights', '/insights'], [a.title, null]]} />
      <Section>
        <article className="max-w-3xl">
          <h1 className="text-3xl font-bold tracking-tight text-navy">{a.title}</h1>
          <p className="mt-2 text-[13px] text-ink-2">{a.author}, {a.published}</p>
          <div className="mt-6 space-y-4 text-[16px] leading-8 text-ink">{a.body.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}</div>
        </article>
      </Section>
    </>
  );
}
