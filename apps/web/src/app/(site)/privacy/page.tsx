import { LegalPage } from '@/components/site/legal';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Privacy Policy', 'How FinAI Suite collects, uses and protects personal and financial data (draft pending legal review).', '/privacy');

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <h2>What is collected</h2>
      <ul>
        <li>Account details: name, email address, password (stored only as a salted hash), roles, language and time zone.</li>
        <li>Organisation and company details you enter, and the financial records you post, upload or synchronise.</li>
        <li>Activity records: sign-ins, sessions (address and browser), and the audit log of actions.</li>
        <li>Website enquiries: the name, email, company and message you send through the contact form, and a one-way hash of your network address used to limit abuse.</li>
      </ul>
      <h2>How it is used</h2>
      <p>To provide the service: sign-in, calculations, reports and notifications you request; to keep accounts secure; and to answer enquiries. Financial data is not used for any other purpose by the software.</p>
      <h2>Third parties</h2>
      <p>Data is sent to an outside provider only when the operator has configured one and the related feature is used: an email provider for messages, a payment provider at checkout, an AI provider when you ask the assistant a question, and accounting systems you connect.</p>
      <h2>Retention and your rights</h2>
      <p>Organisations can export their data and request erasure through the application. Retention periods, the legal basis for processing and how to exercise data-protection rights must be stated by the operator for its jurisdiction.</p>
      <h2>Contact</h2>
      <p>Use the contact page for privacy questions until the operator publishes a dedicated privacy contact.</p>
    </LegalPage>
  );
}
