import { LegalPage } from '@/components/site/legal';
import { pageMeta } from '@/lib/site/meta';

export const metadata = pageMeta('Cookie Policy', 'The cookies and browser storage FinAI Suite uses (draft pending legal review).', '/cookies');

export default function CookiesPage() {
  return (
    <LegalPage title="Cookie Policy">
      <p>FinAI Suite uses only what it needs to work. There are no advertising or analytics cookies and nothing is loaded from third-party sites.</p>
      <h2>Cookies</h2>
      <ul>
        <li><b>fin_session</b>: keeps you signed in to the application. HTTP-only, same-site; removed when you sign out or the session expires.</li>
        <li><b>fin_operator</b>: keeps a platform operator signed in to the Super Admin console (operators only).</li>
        <li><b>fin_oidc</b>: holds a one-time check while you sign in with single sign-on; removed when sign-in completes.</li>
      </ul>
      <h2>Browser storage</h2>
      <p>Inside the application, your browser stores display preferences (selected company and period, report range and comparison, whether the menu is collapsed). They never leave your device.</p>
      <p>Because these are strictly necessary for the service you request, no consent banner is shown. The operator must confirm this position for its jurisdiction.</p>
    </LegalPage>
  );
}
