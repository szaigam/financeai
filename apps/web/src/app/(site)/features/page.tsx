import { CallToAction, PageHero, Section } from '@/components/site/site-chrome';
import { FeatureGrid } from '@/components/site/site-sections';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Features', 'Statements, ratios, forecasting, cash, treasury, debt, valuation, reports, approvals and data imports in FinAI Suite.', '/features');

export default function FeaturesPage() {
  return (
    <>
      <PageHero eyebrow="Features" title="Every capability, and where it comes from">
        Each feature page explains what it does, who uses it, what data it needs and what it produces. Whether it is
        included in a plan is read from this installation&apos;s plan configuration.
      </PageHero>
      <Section><FeatureGrid /></Section>
      <CallToAction />
    </>
  );
}
