import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs, CallToAction, Section } from '@/components/site/site-chrome';
import { FeatureAvailability } from '@/components/site/site-sections';
import { bySlug, FEATURES } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const dynamicParams = false;
export const generateStaticParams = () => FEATURES.map((f) => ({ slug: f.slug }));
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const f = bySlug(FEATURES, (await params).slug);
  return f ? pageMeta(f.title, f.summary, `/features/${f.slug}`) : {};
}

const List = ({ title, items }: { title: string; items: string[] }) => (
  <div className="rounded-2xl border border-line p-5"><h2 className="font-semibold text-ink">{title}</h2><ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] text-ink-2">{items.map((i) => <li key={i}>{i}</li>)}</ul></div>
);

export default async function FeaturePage({ params }: { params: Promise<{ slug: string }> }) {
  const f = bySlug(FEATURES, (await params).slug);
  if (!f) notFound();
  return (
    <>
      <Breadcrumbs items={[['Home', '/'], ['Features', '/features'], [f.title, null]]} />
      <Section>
        <h1 className="text-3xl font-bold tracking-tight text-navy">{f.title}</h1>
        <p className="mt-3 max-w-3xl text-[16px] leading-7 text-ink-2">{f.summary}</p>
        <div className="mt-4"><FeatureAvailability modules={f.modules} /></div>
      </Section>
      <Section>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-line p-5"><h2 className="font-semibold text-ink">The problem it solves</h2><p className="mt-2 text-[14px] leading-6 text-ink-2">{f.problem}</p></div>
          <List title="Who uses it" items={f.who} />
          <List title="Inputs and data it needs" items={f.inputs} />
          <List title="What it produces" items={f.outputs} />
        </div>
        {f.dependsOn && <p role="note" className="mt-4 rounded-xl bg-warning-soft p-4 text-[14px] text-warning">{f.dependsOn}</p>}
        <h2 className="mt-8 font-semibold text-ink">Related features</h2>
        <ul className="mt-2 flex flex-wrap gap-2">
          {f.related.map((r) => { const x = bySlug(FEATURES, r); return x ? <li key={r}><Link href={`/features/${r}`} className="btn btn-sm">{x.title}</Link></li> : null; })}
        </ul>
      </Section>
      <CallToAction />
    </>
  );
}
