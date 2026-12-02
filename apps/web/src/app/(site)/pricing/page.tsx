import { CallToAction, PageHero, Section } from '@/components/site/site-chrome';
import { PlanComparison, PricingTable } from '@/components/site/site-sections';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Pricing', 'FinAI Suite plans, limits and included modules, as configured for this installation.', '/pricing');

const RULES = [
  ['Trial', 'If a plan offers a trial, it starts when you create your organisation. When it ends, choose a plan to keep creating and changing records.'],
  ['Upgrades and downgrades', 'An administrator requests a plan change from Billing in the app. Changes and any proration follow the rules shown there before you confirm.'],
  ['Cancellation', 'Cancellation takes effect at the end of the paid period and can be withdrawn until then.'],
  ['Limits', 'Usage is counted against your plan’s limits; you are warned as you approach one, and blocked actions say which limit applies.'],
];

export default function PricingPage() {
  return (
    <>
      <PageHero eyebrow="Pricing" title="Plans and limits">
        Prices, limits and trial length below are read from this installation&apos;s plan configuration.
      </PageHero>
      <Section><PricingTable /></Section>
      <Section title="What each plan includes"><PlanComparison /></Section>
      <Section title="How billing works">
        <dl className="grid gap-4 sm:grid-cols-2">{RULES.map(([t, d]) => <div key={t} className="rounded-2xl border border-line p-5"><dt className="font-semibold text-ink">{t}</dt><dd className="mt-2 text-[14px] leading-6 text-ink-2">{d}</dd></div>)}</dl>
      </Section>
      <CallToAction />
    </>
  );
}
