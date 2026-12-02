'use client';

import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { AuthCard } from '@/components/site/auth-card';
import { publicApi } from '@/components/site/site-data';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'done' | 'error'; delivery?: string; message?: string }>({ kind: 'idle' });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState({ kind: 'sending' });
    try {
      const r = await publicApi('/public/password/forgot', { method: 'POST', body: { email } });
      setState({ kind: 'done', delivery: r.email_delivery });
    } catch (err) { setState({ kind: 'error', message: (err as Error).message }); }
  };
  return (
    <AuthCard title="Reset your password" subtitle="We email you a one-time link">
      {state.kind === 'done' ? (
        state.delivery === 'AVAILABLE'
          ? <p role="status" className="text-[14px] text-slate-700">If an account uses <b>{email}</b>, a reset link is on its way. It works once and expires soon. Check your spam folder if it does not arrive.</p>
          : <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[14px] text-amber-800">Email is not configured on this installation, so no reset link can be sent. Ask your organisation&apos;s administrator to set a new password for you.</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-[13px] font-medium text-slate-800">Email address
            <input className="field mt-1 w-full" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {state.kind === 'error' && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-800">{state.message}</p>}
          <button className="btn btn-primary w-full justify-center" disabled={state.kind === 'sending'}>{state.kind === 'sending' ? 'Sending…' : 'Send reset link'}</button>
        </form>
      )}
      <p className="mt-4 text-center text-[13px] text-slate-500"><Link className="font-semibold text-blue-600 hover:underline" href="/sign-in">Back to sign in</Link></p>
    </AuthCard>
  );
}
