'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { AuthCard } from '@/components/site/auth-card';
import { publicApi } from '@/components/site/site-data';

function Verify() {
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<{ kind: 'checking' | 'done' | 'error'; message?: string }>({ kind: 'checking' });
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (!token) { setState({ kind: 'error', message: 'This link is incomplete.' }); return; }
    publicApi('/public/email/verify', { method: 'POST', body: { token } }).then(
      () => setState({ kind: 'done' }), (e) => setState({ kind: 'error', message: (e as Error).message }),
    );
  }, [token]);
  if (state.kind === 'checking') return <p role="status" className="text-[14px] text-slate-700">Confirming your email address…</p>;
  if (state.kind === 'done') return <p role="status" className="text-[14px] text-slate-700">Your email address is confirmed. <Link className="font-semibold text-blue-600 underline" href="/overview">Continue to the app</Link>.</p>;
  return <p role="alert" className="text-[14px] text-rose-800">{state.message} Signed-in users can send a new link from their account page.</p>;
}

export default function VerifyEmailPage() {
  return <AuthCard title="Confirm your email"><Suspense><Verify /></Suspense></AuthCard>;
}
