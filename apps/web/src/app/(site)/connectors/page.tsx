import { CallToAction, PageHero, Section } from '@/components/site/site-chrome';
import { IntegrationsDirectory } from '@/components/site/site-sections';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Integrations', 'File imports, accounting systems, ERP, spreadsheets, reporting feeds and market data connectors, with their current status.', '/connectors');

export default function ConnectorsPage() {
  return (
    <>
      <PageHero eyebrow="Integrations" title="Bring your data in">
        Statuses are read from this installation: <b>Available</b> works today, <b>Beta</b> is built but not yet proven
        against a live account of that provider, and <b>Not configured</b> needs a setting the operator has not made.
        Bank feeds and GST/VAT filing are not available.
      </PageHero>
      <Section><IntegrationsDirectory /></Section>
      <CallToAction />
    </>
  );
}
