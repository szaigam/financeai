import Link from 'next/link';
import { CallToAction, PageHero, Section, Tile } from '@/components/site/site-chrome';
import { FeatureGrid, IntegrationsDirectory, PricingTable } from '@/components/site/site-sections';
import { FAQ, SOLUTIONS } from '@/lib/site/content';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta(
  'Financial intelligence for finance teams',
  'FinAI Suite prepares statements, ratios, forecasts, cash and valuation analysis from your own ledger, with every figure traceable to its source.',
  '/',
);

const WORKFLOW = [
  ['Bring in your figures', 'Upload a trial balance, ledger or statements, or connect an accounting system. Lines are mapped to your chart of accounts with a review step.'],
  ['Close with control', 'Journals follow maker-checker approval by role and amount; periods close against a checklist; every action is in the audit log.'],
  ['Analyse and plan', 'Statements, ratios, trends, budgets, forecasts and the 13-week cash forecast are calculated from the posted ledger.'],
  ['Report and decide', 'Build reports with calculated fields and comparatives, assemble packs with commentary, and schedule them by email.'],
];

const SECURITY = [
  ['Roles and permissions', 'Access is granted by role, optionally per company, and checked by the server on every request.'],
  ['Segregation of duties', 'The person who prepares a journal cannot approve it, enforced in the API and by the database.'],
  ['Sign-in protection', 'Optional two-step verification, single sign-on, sign-in rate limits and session revocation.'],
  ['Provenance', 'Every figure links to the journals and source lines behind it; imported data keeps its origin.'],
];

export default function HomePage() {
  return (
    <>
      <PageHero
        eyebrow="FinAI Suite"
        title="Understand performance, cash and risk from your own ledger"
        actions={<><Link href="/signup" className="btn btn-primary">Get started</Link><Link href="/features" className="btn">Explore features</Link><Link href="/pricing" className="btn">View pricing</Link></>}
      >
        FinAI Suite is financial analysis and finance-management software. It prepares statements, ratios, budgets, cash
        forecasts and valuations from posted journals, shows how each figure was calculated, and keeps the controls a
        finance team needs around them.
      </PageHero>

      <Section title="What it covers" intro="Each capability below is calculated from the company's own posted data. Availability by plan is shown on each feature page.">
        <FeatureGrid limit={9} />
        <p className="mt-4"><Link href="/features" className="font-semibold text-accent hover:underline">All features →</Link></p>
      </Section>

      <Section title="Built for the people who own the numbers">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SOLUTIONS.map((s) => <Tile key={s.slug} href={`/solutions/${s.slug}`} title={s.title}>{s.audience}</Tile>)}
        </div>
      </Section>

      <Section title="How it works">
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border border-line bg-white p-5">
              <span className="text-[13px] font-semibold text-accent">Step {i + 1}</span>
              <h3 className="mt-1 font-semibold text-ink">{t}</h3>
              <p className="mt-2 text-[14px] leading-6 text-ink-2">{d}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Integrations" intro="The status of each connector is read from this installation's configuration.">
        <IntegrationsDirectory />
      </Section>

      <Section title="Security and control">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{SECURITY.map(([t, d]) => <Tile key={t} title={t}>{d}</Tile>)}</div>
        <p className="mt-4"><Link href="/security" className="font-semibold text-accent hover:underline">Security and data protection →</Link></p>
      </Section>

      <Section title="Pricing" intro="Plans and prices as configured for this installation.">
        <PricingTable compact />
        <p className="mt-4"><Link href="/pricing" className="font-semibold text-accent hover:underline">Compare plans →</Link></p>
      </Section>

      <Section title="Frequently asked questions">
        <dl className="grid gap-4 lg:grid-cols-2">
          {FAQ.slice(0, 4).map((f) => <div key={f.q} className="rounded-2xl border border-line p-5"><dt className="font-semibold text-ink">{f.q}</dt><dd className="mt-2 text-[14px] leading-6 text-ink-2">{f.a}</dd></div>)}
        </dl>
        <p className="mt-4"><Link href="/faq" className="font-semibold text-accent hover:underline">All questions →</Link></p>
      </Section>

      <CallToAction />
    </>
  );
}
