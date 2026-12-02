'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { ErrorState, Field, FormError, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';

const monthName = (month: number) =>
  new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, month - 1, 1)));

function Signup() {
  // A plan chosen on the pricing page: the trial starts on sign-up either way, and a paid plan is bought from Billing next.
  const plan = useSearchParams().get('plan');
  const plans = useQuery<any>({ queryKey: ['public', 'plans'], queryFn: async () => (await fetch('/api/public/plans')).json(), enabled: Boolean(plan) });
  const chosen = plans.data?.plans?.find((p: any) => p.code === plan) ?? null;
  const options = useQuery<any>({ queryKey: ['onboarding'], queryFn: () => api('/onboarding/options') });
  const [form, setForm] = useState({
    organisation: '', adminName: '', email: '', password: '', name: '',
    jurisdictionCode: '', functionalCurrency: '', fiscalYearStartMonth: '1', standardCode: '',
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const signup = useMutation({
    mutationFn: () => api('/onboarding', { method: 'POST', body: form }),
    onSuccess: () => window.location.assign(chosen && !chosen.is_default ? `/admin/billing?plan=${encodeURIComponent(chosen.code)}#plans` : '/overview'),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    signup.mutate();
  };

  if (options.isPending) return <main className="mx-auto max-w-xl pt-20"><Skeleton rows={8} /></main>;
  if (options.error) return <ErrorState error={options.error} onRetry={() => options.refetch()} />;
  if (!options.data.enabled) return <p className="p-10 text-center">Sign-up is not available.</p>;

  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-4 py-12">
      <form onSubmit={submit} className="w-full max-w-xl space-y-4 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-base font-bold text-white shadow-xs">F</span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Create your organisation</h1>
            <p className="text-[12px] font-medium text-slate-500">You become its primary administrator</p>
          </div>
        </div>
        {chosen && (
          <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-[13px] text-blue-900">
            Plan chosen: <b>{chosen.name}</b>.{' '}
            {chosen.is_default ? (chosen.trial_days > 0 ? `Your ${chosen.trial_days}-day trial starts when the organisation is created.` : 'It starts when the organisation is created.')
              : 'Your organisation starts on the default plan; you complete the purchase of this plan in Billing next, and nothing is charged before then.'}
          </p>
        )}
        <p className="text-[13px] text-slate-600">
          A compliant chart of accounts, standard financial statements, and initial accounting periods are generated automatically.
        </p>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Organisation Name"><input required className="field w-full" placeholder="e.g. Acme Corp" value={form.organisation} onChange={set('organisation')} /></Field>
          <Field label="First Legal Entity"><input required className="field w-full" placeholder="e.g. Acme Holdings Inc." value={form.name} onChange={set('name')} /></Field>
          <Field label="Country Jurisdiction">
            <select required className="field w-full" value={form.jurisdictionCode} onChange={set('jurisdictionCode')}>
              <option value="">Select country</option>
              {options.data.jurisdictions.map((j: any) => <option key={j.code} value={j.code}>{j.name}</option>)}
            </select>
          </Field>
          <Field label="Functional Currency">
            <select required className="field w-full" value={form.functionalCurrency} onChange={set('functionalCurrency')}>
              <option value="">Select currency</option>
              {options.data.currencies.map((c: any) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
            </select>
          </Field>
          <Field label="Fiscal Year Starts">
            <select className="field w-full" value={form.fiscalYearStartMonth} onChange={set('fiscalYearStartMonth')}>
              {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthName(i + 1)}</option>)}
            </select>
          </Field>
          <Field label="Accounting Standard">
            <select required className="field w-full" value={form.standardCode} onChange={set('standardCode')}>
              <option value="">Select standard</option>
              {options.data.standards.map((s: any) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Administrator Name"><input required className="field w-full" placeholder="Full name" value={form.adminName} onChange={set('adminName')} /></Field>
          <Field label="Administrator Email"><input required type="email" autoComplete="username" className="field w-full" placeholder="work@company.com" value={form.email} onChange={set('email')} /></Field>
          <div className="sm:col-span-2">
            <Field label="Password"><input required type="password" autoComplete="new-password" className="field w-full" placeholder="12+ characters" value={form.password} onChange={set('password')} /></Field>
          </div>
        </div>
        <FormError error={signup.error} />
        <button className="btn btn-primary w-full justify-center font-semibold py-2.5" disabled={signup.isPending}>
          {signup.isPending ? 'Provisioning organisation…' : 'Create organisation & Launch Workspace'}
        </button>
        <p className="text-center text-[13px] text-slate-500">
          Already registered? <Link className="font-semibold text-blue-600 hover:underline" href="/sign-in">Sign in to your account</Link>
          {' · '}<Link className="hover:underline" href="/pricing">Pricing</Link>
        </p>
      </form>
    </main>
  );
}

export default function SignupPage() {
  return <Suspense><Signup /></Suspense>;
}
