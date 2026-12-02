import Link from 'next/link';
import { PageHero, Section, Tile } from '@/components/site/site-chrome';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Resources', 'Getting-started material for FinAI Suite: the upload template, FAQ, security overview and insights.', '/resources');

export default function ResourcesPage() {
  return (
    <>
      <PageHero eyebrow="Resources" title="Getting started" />
      <Section>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Tile title="Financial upload template">
            <p>The Excel template the statement upload reads: trial balance, statements and supporting schedules.</p>
            <p className="mt-2"><a className="font-semibold text-accent underline" href="/FinAI_CA_Complete_Financial_Upload_Template.xlsx" download>Download (.xlsx)</a></p>
          </Tile>
          <Tile href="/faq" title="Frequently asked questions">Data sources, trials, companies, AI and access control.</Tile>
          <Tile href="/security" title="Security and data protection">How access, approvals and data are protected.</Tile>
          <Tile href="/connectors" title="Integrations">Which systems can be connected and what each needs.</Tile>
          <Tile href="/insights" title="Insights">Articles from the FinAI team, when published.</Tile>
        </div>
        <p className="mt-6 text-[14px] text-ink-2">Signed-in users find in-app help on each screen and can raise a support request from <Link href="/support" className="text-accent underline">Support</Link>.</p>
      </Section>
    </>
  );
}
