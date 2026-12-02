import { CallToAction, PageHero, Section } from '@/components/site/site-chrome';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Security and data protection', 'How FinAI Suite controls access, protects credentials, separates duties and records activity.', '/security');

const ITEMS: [string, string][] = [
  ['Access control', 'Permissions are granted through roles, optionally limited to specific companies, and checked by the server on every request; hiding a button is never the only control. Organisations are isolated from each other.'],
  ['Segregation of duties', 'Journals follow maker-checker: the person who prepares one cannot approve it, enforced by the API and by a database constraint. Approval steps can depend on role and amount, with delegation and escalation recorded.'],
  ['Sign-in', 'Passwords are stored as salted hashes. Two-step verification with recovery codes and single sign-on (OpenID Connect) are available. Repeated failed sign-ins are locked out, sessions can be revoked, and a password reset signs the account out everywhere.'],
  ['Secrets', 'Provider credentials (email, payments, connectors, AI) are sealed with AES-256-GCM using a key held outside the database, never returned to the browser, and can be re-sealed under a new key.'],
  ['Audit trail', 'Postings, approvals, configuration changes and sign-ins are written to an append-only audit log. Posted journals, approvals and saved forecasts cannot be edited or deleted; corrections are made by reversal.'],
  ['Data integrity', 'The database refuses unbalanced journals and postings to closed periods. Calculations run in a separate engine using exact decimal arithmetic.'],
  ['Transport and browser', 'The web application sends a strict content security policy, loads nothing from third-party origins, and keeps the session in an HTTP-only, same-site cookie.'],
  ['Backups', 'The operator runs transactional database backups and can verify a restore table by table. Backup schedule and retention are the operator\'s responsibility.'],
];

export default function SecurityPage() {
  return (
    <>
      <PageHero eyebrow="Security" title="Security and data protection">
        What the software does to protect your data. It describes built-in controls, not certifications: FinAI Suite
        holds no security certification, and hosting controls depend on the operator of each installation.
      </PageHero>
      <Section><dl className="grid gap-4 lg:grid-cols-2">{ITEMS.map(([t, d]) => <div key={t} className="rounded-2xl border border-line p-5"><dt className="font-semibold text-ink">{t}</dt><dd className="mt-2 text-[14px] leading-6 text-ink-2">{d}</dd></div>)}</dl></Section>
      <CallToAction />
    </>
  );
}
