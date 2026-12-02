import { Breadcrumbs, CallToAction, Section } from '@/components/site/site-chrome';
import { IntegrationDetail } from '@/components/site/site-sections';
import { pageMeta } from '@/lib/site/meta';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  return pageMeta(`Integration: ${slug.replace(/-/g, ' ')}`, `Status, requirements and data covered by the ${slug.replace(/-/g, ' ')} integration.`, `/connectors/${slug}`);
}

export default async function ConnectorPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  return (
    <>
      <Breadcrumbs items={[['Home', '/'], ['Integrations', '/connectors'], [slug.replace(/-/g, ' '), null]]} />
      <Section><IntegrationDetail slug={slug} /></Section>
      <CallToAction />
    </>
  );
}
