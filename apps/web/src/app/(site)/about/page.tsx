import { CallToAction, PageHero, Section, Tile } from '@/components/site/site-chrome';
import { OperatorDetails } from '@/components/site/site-sections';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('About', 'The purpose of FinAI Suite and the principles behind it: accuracy, transparency, data provenance and responsible AI.', '/about');

const PRINCIPLES = [
  ['Accuracy', 'Amounts are calculated with exact decimal arithmetic in a dedicated calculation engine, and statements must balance before they are relied on.'],
  ['Transparency', 'Every calculated figure shows its formula, inputs and source accounts. A figure that cannot be calculated is shown as unavailable, never as zero.'],
  ['Data provenance', 'Posted figures link to the journals and source lines behind them, including the file or system they were imported from.'],
  ['Responsible AI', 'The assistant answers from the calculation engine’s figures and names them. Without a configured AI provider it says it is unavailable.'],
  ['No invented data', 'The software never fills gaps with estimates or sample figures presented as real: missing inputs are asked for.'],
  ['Control', 'Maker-checker, role-based permissions and an append-only audit log are part of the core, not add-ons.'],
];

export default function AboutPage() {
  return (
    <>
      <PageHero eyebrow="About" title="Financial intelligence you can trace">
        FinAI Suite exists to give finance professionals a single, controlled place to turn the ledger into analysis,
        plans and decisions, with every figure traceable to where it came from.
      </PageHero>
      <Section title="Who it is for" intro="CFOs and finance leaders, Chartered Accountants and accounting firms, FP&A teams, financial analysts, finance managers, business owners and groups with several companies." ><span /></Section>
      <Section title="Principles"><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{PRINCIPLES.map(([t, d]) => <Tile key={t} title={t}>{d}</Tile>)}</div></Section>
      <Section title="Approach" intro="Accounting rules live in the database (balanced journals, open periods, maker-checker) and calculations in a separate engine, so the screens only present results. Configuration such as plans, accounts, ratios and formulas is data that administrators maintain, not code."><span /></Section>
      <Section title="Company"><OperatorDetails /></Section>
      <CallToAction />
    </>
  );
}
