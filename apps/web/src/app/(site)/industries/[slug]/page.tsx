import { notFound } from 'next/navigation';
import { Breadcrumbs, CallToAction, Section, Tile } from '@/components/site/site-chrome';
import { bySlug, FEATURES, INDUSTRIES } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const dynamicParams = false;
export const generateStaticParams = () => INDUSTRIES.map((s) => ({ slug: s.slug }));
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const s = bySlug(INDUSTRIES, (await params).slug);
  return s ? pageMeta(s.title, s.summary, `/industries/${s.slug}`) : {};
}

export default async function IndustryPage({ params }: { params: Promise<{ slug: string }> }) {
  const s = bySlug(INDUSTRIES, (await params).slug);
  if (!s) notFound();
  return (
    <>
      <Breadcrumbs items={[['Home', '/'], ['Industries', '/industries'], [s.title, null]]} />
      <Section>
        <h1 className="text-3xl font-bold tracking-tight text-navy">{s.title}</h1>
        <p className="mt-3 max-w-3xl text-[16px] leading-7 text-ink-2">{s.summary}</p>
        <p role="note" className="mt-4 max-w-3xl rounded-xl bg-canvas p-4 text-[14px] text-ink-2">No sector-specific regulatory compliance is claimed.</p>
      </Section>
      <Section title="Uses"><ul className="list-disc space-y-1 pl-5 text-[15px] text-ink-2">{s.uses.map((u) => <li key={u}>{u}</li>)}</ul></Section>
      <Section title="Features used">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{s.features.map((slug) => { const f = bySlug(FEATURES, slug)!; return <Tile key={slug} href={`/features/${slug}`} title={f.title}>{f.summary}</Tile>; })}</div>
      </Section>
      <CallToAction />
    </>
  );
}
