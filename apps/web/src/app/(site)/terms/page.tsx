import { LegalPage } from '@/components/site/legal';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Terms of Service', 'Terms for using FinAI Suite (draft pending legal review).', '/terms');

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <h2>The service</h2>
      <p>FinAI Suite is software for recording, analysing and reporting financial information. It does not provide accounting, audit, tax, legal, investment or other professional advice, and its output is not an audit opinion or credit rating.</p>
      <h2>Your responsibilities</h2>
      <ul>
        <li>The accuracy and lawfulness of the data you enter, upload or connect, and decisions you take using the software.</li>
        <li>Keeping sign-in credentials secure and granting access only to people who should have it.</li>
        <li>Holding valid licences for any third-party data or systems you connect.</li>
      </ul>
      <h2>Plans, payment and cancellation</h2>
      <p>Plans, prices, limits and trial periods are those shown on the pricing page and in Billing at the time you subscribe. Cancellation takes effect at the end of the paid period.</p>
      <h2>To be completed by the operator</h2>
      <p>The contracting entity, governing law, liability terms, service levels and dispute resolution have not yet been provided and must be added after legal review.</p>
    </LegalPage>
  );
}
