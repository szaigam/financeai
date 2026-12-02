'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { AuthCard } from '@/components/site/auth-card';
import { publicApi } from '@/components/site/site-data';

function Reset() {
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'done' | 'error'; message?: string }>({ kind: 'idle' });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) { setState({ kind: 'error', message: 'The two passwords do not match.' }); return; }
    setState({ kind: 'saving' });
    try {
      await publicApi('/public/password/reset', { method: 'POST', body: { token, password } });
      setState({ kind: 'done' });
    } catch (err) { setState({ kind: 'error', message: (err as Error).message }); }
  };
  if (!token) return <p role="alert" className="text-[14px] text-rose-800">This link is incomplete. <Link className="text-blue-600 underline" href="/forgot-password">Request a new one</Link>.</p>;
  if (state.kind === 'done') return <p role="status" className="text-[14px] text-slate-700">Your password has been changed and every other session signed out. <Link className="font-semibold text-blue-600 underline" href="/sign-in">Sign in</Link>.</p>;
  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-[13px] font-medium text-slate-800">New password<input className="field mt-1 w-full" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <label className="block text-[13px] font-medium text-slate-800">Confirm new password<input className="field mt-1 w-full" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
      {state.kind === 'error' && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[13px] text-rose-800">{state.message}</p>}
      <button className="btn btn-primary w-full justify-center" disabled={state.kind === 'saving'}>{state.kind === 'saving' ? 'Saving…' : 'Set new password'}</button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return <AuthCard title="Choose a new password"><Suspense><Reset /></Suspense></AuthCard>;
}
