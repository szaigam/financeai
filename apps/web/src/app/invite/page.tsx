'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';

async function post(path: string, body: unknown) {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : 'The request could not be completed.');
  return data;
}

function Invite() {
  const token = useSearchParams().get('token') ?? '';
  const [invite, setInvite] = useState<any>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    post('/security/invitations/inspect', { token }).then(setInvite, (e) => setError(e.message));
  }, [token]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await post('/security/invitations/accept', { token, password });
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-sm rounded-card border border-line bg-surface p-6">
        <h1 className="text-xl font-semibold tracking-tight">Accept your invitation</h1>
        {done && <p className="mt-3 text-[13px]">Your account is ready. <Link className="text-accent hover:underline" href="/sign-in">Sign in</Link></p>}
        {!done && invite && (
          <form onSubmit={submit}>
            <p className="mt-2 text-[13px] text-ink-2">{invite.name}, you have been invited to {invite.organisation} as {invite.email}.</p>
            <label className="mt-4 block text-[13px] font-medium">
              Choose a password
              <input className="field mt-1 w-full" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <button className="btn btn-primary mt-4 w-full justify-center">Create account</button>
          </form>
        )}
        {error && <p role="alert" className="mt-3 text-[13px] text-negative">{error}</p>}
      </div>
    </main>
  );
}

export default function InvitePage() {
  return <Suspense><Invite /></Suspense>;
}
