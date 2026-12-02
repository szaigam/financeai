import { notFound } from 'next/navigation';
import { Breadcrumbs, CallToAction, Section, Tile } from '@/components/site/site-chrome';
import { bySlug, FEATURES, SERVICES } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const dynamicParams = false;
export const generateStaticParams = () => SERVICES.map((s) => ({ slug: s.slug }));
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const s = bySlug(SERVICES, (await params).slug);
  return s ? pageMeta(s.title, s.summary, `/services/${s.slug}`) : {};
}

export default async function ServicePage({ params }: { params: Promise<{ slug: string }> }) {
  const s = bySlug(SERVICES, (await params).slug);
  if (!s) notFound();
  return (
    <>
      <Breadcrumbs items={[['Home', '/'], ['Services', '/services'], [s.title, null]]} />
      <Section>
        <h1 className="text-3xl font-bold tracking-tight text-navy">{s.title}</h1>
        <p className="mt-3 max-w-3xl text-[16px] leading-7 text-ink-2">{s.summary} {s.detail}</p>
        <p role="note" className="mt-4 max-w-3xl rounded-xl bg-canvas p-4 text-[14px] text-ink-2">This is a software function, not a professional advisory service.</p>
      </Section>
      <Section title="Features used">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {s.features.map((slug) => { const f = bySlug(FEATURES, slug)!; return <Tile key={slug} href={`/features/${slug}`} title={f.title}>{f.summary}</Tile>; })}
        </div>
      </Section>
      <CallToAction />
    </>
  );
}
