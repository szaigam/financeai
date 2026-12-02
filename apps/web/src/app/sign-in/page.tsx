'use client';

import Link from 'next/link';
import { type FormEvent, Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';

const REASONS: Record<string, string> = {
  oidc_state: 'That sign-in link is no longer valid. Start again.',
  oidc_nonce: 'The identity provider response could not be trusted. Start again.',
  oidc_token: 'The identity provider response could not be verified.',
  oidc_user: 'No account here matches that identity. Ask your administrator for an invitation.',
  oidc_provider: 'Single sign-on is switched off for this organisation.',
  oidc_response: 'The identity provider did not complete the sign-in.',
  suspended: 'This organisation is suspended. Contact your administrator.',
  expired: 'Your session ended. Sign in again.',
};

async function post(path: string, body: unknown) {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : 'The request could not be completed.');
  return data;
}

function SignIn() {
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(REASONS[params.get('error') ?? (params.get('expired') ? 'expired' : '')] ?? null);
  const [pending, setPending] = useState(false);

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
      setPending(false);
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      if (!challenge) {
        const result = await post('/security/login', { email, password });
        if (result.mfaRequired) {
          setChallenge(result.challenge);
          setPending(false);
          return;
        }
      } else {
        await post('/security/login/mfa', useRecovery ? { challenge, recoveryCode: code } : { challenge, code });
      }
      window.location.assign('/overview');
    });
  };
  const sso = () => run(async () => {
    window.location.assign((await post('/security/oidc/start', { email })).url);
  });

  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-4">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-base font-bold text-white shadow-xs">F</span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Sign in to FinAI Suite</h1>
            <p className="text-[12px] font-medium text-slate-500">Financial intelligence for finance teams</p>
          </div>
        </div>
        {!challenge ? (
          <div className="mt-5 space-y-3">
            <label className="block text-[13px] font-medium text-slate-800">
              Email Address
              <input className="field mt-1 w-full" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="block text-[13px] font-medium text-slate-800">
              Password
              <input className="field mt-1 w-full" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
          </div>
        ) : (
          <label className="mt-5 block text-[13px] font-medium text-slate-800">
            {useRecovery ? 'Recovery Code' : 'Two-Step Authenticator Code'}
            <input className="field mt-1 w-full" autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
        )}
        {error && (
          <div role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-[13px] text-rose-800">
            {error}
          </div>
        )}
        <button className="btn btn-primary mt-5 w-full justify-center font-semibold" disabled={pending}>
          {pending ? 'Signing in…' : challenge ? 'Verify & Continue' : 'Sign in'}
        </button>
        {challenge ? (
          <button type="button" className="mt-3 w-full text-center text-[13px] font-medium text-blue-600 hover:underline" onClick={() => { setUseRecovery(!useRecovery); setCode(''); }}>
            {useRecovery ? 'Use an authenticator code' : 'Use a recovery code'}
          </button>
        ) : (
          <>
            <button type="button" className="btn mt-2.5 w-full justify-center" disabled={pending || !email} onClick={sso}>
              Sign in with Single Sign-On (SSO)
            </button>
            <div className="mt-4 border-t border-slate-100 pt-3 text-center text-[13px] text-slate-500 space-y-1">
              <p><Link className="font-semibold text-blue-600 hover:underline" href="/forgot-password">Forgot your password?</Link></p>
              <p>New here? <Link className="font-semibold text-blue-600 hover:underline" href="/signup">Create an organisation</Link></p>
              <p><Link className="hover:underline" href="/">Back to the FinAI Suite website</Link></p>
              <p>Platform operator? <Link className="font-semibold text-slate-700 hover:underline" href="/super-admin">Open Super Admin</Link></p>
            </div>
          </>
        )}
      </form>
    </main>
  );
}

export default function SignInPage() {
  return <Suspense><SignIn /></Suspense>;
}
