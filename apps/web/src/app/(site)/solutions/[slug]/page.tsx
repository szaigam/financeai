import { notFound } from 'next/navigation';
import { Breadcrumbs, CallToAction, Section, Tile } from '@/components/site/site-chrome';
import { bySlug, FEATURES, SOLUTIONS } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const dynamicParams = false;
export const generateStaticParams = () => SOLUTIONS.map((s) => ({ slug: s.slug }));
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const s = bySlug(SOLUTIONS, (await params).slug);
  return s ? pageMeta(s.title.replace(/^For /, ''), s.audience, `/solutions/${s.slug}`) : {};
}

export default async function SolutionPage({ params }: { params: Promise<{ slug: string }> }) {
  const s = bySlug(SOLUTIONS, (await params).slug);
  if (!s) notFound();
  return (
    <>
      <Breadcrumbs items={[['Home', '/'], ['Solutions', '/solutions'], [s.title, null]]} />
      <Section>
        <h1 className="text-3xl font-bold tracking-tight text-navy">{s.title}</h1>
        <p className="mt-3 max-w-3xl text-[16px] leading-7 text-ink-2">{s.audience}</p>
      </Section>
      <Section title="A typical workflow">
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {s.workflow.map((w, i) => <li key={w} className="rounded-2xl border border-line p-5"><span className="text-[13px] font-semibold text-accent">Step {i + 1}</span><p className="mt-1 text-[14px] text-ink">{w}</p></li>)}
        </ol>
      </Section>
      <Section title="Common uses"><ul className="list-disc space-y-1 pl-5 text-[15px] text-ink-2">{s.uses.map((u) => <li key={u}>{u}</li>)}</ul></Section>
      <Section title="Features used">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{s.features.map((slug) => { const f = bySlug(FEATURES, slug)!; return <Tile key={slug} href={`/features/${slug}`} title={f.title}>{f.summary}</Tile>; })}</div>
      </Section>
      <CallToAction />
    </>
  );
}
