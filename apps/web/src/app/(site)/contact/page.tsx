import { PageHero, Section } from '@/components/site/site-chrome';
import { ContactForm, OperatorDetails } from '@/components/site/site-sections';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Contact', 'Send a sales, support, partnership or general enquiry about FinAI Suite.', '/contact');

export default function ContactPage() {
  return (
    <>
      <PageHero eyebrow="Contact" title="Get in touch">
        Use the form for sales, support, partnership or general enquiries. Existing users can also raise a support request inside the app.
      </PageHero>
      <Section>
        <div className="grid gap-10 lg:grid-cols-3">
          <div className="lg:col-span-2"><ContactForm /></div>
          <aside className="space-y-3"><h2 className="font-semibold text-ink">Operator</h2><OperatorDetails /></aside>
        </div>
      </Section>
    </>
  );
}
