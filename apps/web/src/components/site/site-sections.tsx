'use client';

import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { FEATURES } from '@/lib/site/content';
import { StatusPill, Tile } from './site-chrome';
import { featureAvailability, publicApi, useFeatures, useIntegrations, usePlans, useSiteInfo } from './site-data';

const Loading = ({ label }: { label: string }) => <p role="status" className="text-[14px] text-ink-2">Loading {label}…</p>;
const Failed = ({ what, retry }: { what: string; retry: () => void }) => (
  <div role="alert" className="rounded-xl border border-negative/30 bg-negative-soft p-4 text-[14px] text-negative">
    {what} could not be loaded. <button type="button" className="underline" onClick={retry}>Try again</button>
  </div>
);

/** Availability of one feature from the module catalogue: which plans include it, or that none does. */
export function FeatureAvailability({ modules }: { modules: string[] }) {
  const catalogue = useFeatures();
  const plans = usePlans();
  if (catalogue.isPending || plans.isPending) return <Loading label="availability" />;
  if (catalogue.error || plans.error) return <Failed what="Availability" retry={() => { catalogue.refetch(); plans.refetch(); }} />;
  const a = featureAvailability(catalogue.data, modules)!;
  const names = new Map<string, string>(plans.data.plans.map((p: any) => [p.code, p.name]));
  return (
    <div className="flex flex-wrap items-center gap-2 text-[14px]">
      <StatusPill status={a.available ? 'AVAILABLE' : 'NOT_OFFERED'} />
      {a.available
        ? <span className="text-ink-2">Included in: {a.plans.map((c) => names.get(c) ?? c).join(', ')}</span>
        : <span className="text-ink-2">Not included in any plan currently on offer.</span>}
    </div>
  );
}

/** Every feature with its availability, for the features index and the home page. */
export function FeatureGrid({ limit }: { limit?: number }) {
  const catalogue = useFeatures();
  const list = limit ? FEATURES.slice(0, limit) : FEATURES;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((f) => {
        const a = featureAvailability(catalogue.data, f.modules);
        return (
          <Tile key={f.slug} href={`/features/${f.slug}`} title={f.title}>
            <p>{f.summary}</p>
            {a && !a.available && <p className="mt-2"><StatusPill status="NOT_OFFERED" /></p>}
          </Tile>
        );
      })}
    </div>
  );
}

const money = (amount: string, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(amount)); } catch { return `${currency} ${amount}`; }
};
const period = (p: string) => ({ MONTHLY: 'month', QUARTERLY: 'quarter', ANNUAL: 'year', YEARLY: 'year' } as Record<string, string>)[p] ?? p.toLowerCase();

/** Plans exactly as the Super Admin configured them. Sample prices are labelled as such. */
export function PricingTable({ compact = false }: { compact?: boolean }) {
  const plans = usePlans();
  const site = useSiteInfo();
  if (plans.isPending) return <Loading label="plans" />;
  if (plans.error) return <Failed what="Plans" retry={() => plans.refetch()} />;
  const d = plans.data;
  if (!d.plans.length) {
    return (
      <div role="status" className="rounded-2xl border border-line bg-canvas p-6 text-[14px] text-ink-2">
        No plans are on offer yet. Plans are set by the operator of this installation; <Link className="text-accent underline" href="/contact">contact us</Link> for pricing.
      </div>
    );
  }
  const sample = d.plans.some((p: any) => p.is_sample_price);
  const limit = (v: number | null) => (v === null ? 'No set limit' : v.toLocaleString());
  return (
    <div>
      {sample && (
        <p role="note" className="mb-4 rounded-xl border border-warning/30 bg-warning-soft p-3 text-[14px] text-warning">
          Prices marked <b>sample</b> have not been confirmed by the operator of this installation and are shown for illustration. Contact us before relying on them.
        </p>
      )}
      <div className={`grid gap-4 ${d.plans.length > 2 ? 'lg:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {d.plans.map((p: any) => (
          <article key={p.code} className={`flex flex-col rounded-2xl border bg-white p-6 shadow-xs ${p.is_recommended ? 'border-accent ring-1 ring-accent' : 'border-line'}`} aria-labelledby={`plan-${p.code}`}>
            <div className="flex items-center justify-between gap-2">
              <h3 id={`plan-${p.code}`} className="text-lg font-semibold text-ink">{p.name}</h3>
              {p.is_recommended && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[12px] font-semibold text-accent">Recommended</span>}
            </div>
            <p className="mt-1 text-[14px] text-ink-2">{p.description}</p>
            <p className="mt-4">
              <span className="text-3xl font-bold text-navy">{money(p.price, p.currency)}</span>
              <span className="text-[14px] text-ink-2"> / {period(p.billing_period)}</span>
              {p.is_sample_price && <span className="ml-2 rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold uppercase text-warning">sample</span>}
            </p>
            {p.trial_days > 0 && <p className="mt-1 text-[13px] text-positive">{p.trial_days}-day trial when you create an organisation</p>}
            {!compact && (
              <dl className="mt-4 space-y-1.5 text-[14px]">
                {d.limit_kinds.map((k: any) => (
                  <div key={k.code} className="flex justify-between gap-3 border-b border-line/60 pb-1.5">
                    <dt className="text-ink-2">{k.label}</dt><dd className="font-medium text-ink">{limit(p.limits[k.code])}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3"><dt className="text-ink-2">Modules included</dt><dd className="font-medium text-ink">{p.module_count}</dd></div>
              </dl>
            )}
            <div className="mt-auto pt-6">
              {site.data?.signup_enabled === false
                ? <Link href="/contact" className="btn w-full justify-center">Contact us</Link>
                : <Link href={`/signup?plan=${encodeURIComponent(p.code)}`} className={`btn w-full justify-center ${p.is_recommended ? 'btn-primary' : ''}`}>
                  {p.trial_days > 0 ? 'Start trial' : `Choose ${p.name}`}
                </Link>}
            </div>
          </article>
        ))}
      </div>
      {!compact && (
        <p className="mt-4 text-[13px] text-ink-2">
          Billed per {d.billing_periods.map(period).join(' or ')}. {d.payments.live ? 'Card payments are processed by the payment provider at checkout.'
            : 'Online payment is not live on this installation yet: paid plans are arranged with the operator, and test-mode checkout takes no real payment.'}
        </p>
      )}
    </div>
  );
}

/** Plan-by-plan comparison of the module groups each plan includes. */
export function PlanComparison() {
  const plans = usePlans();
  if (!plans.data?.plans.length) return null;
  const d = plans.data;
  return (
    <div className="overflow-x-auto rounded-2xl border border-line">
      <table className="w-full min-w-[560px] text-[14px]">
        <caption className="sr-only">Modules included in each plan, by area</caption>
        <thead className="bg-canvas"><tr><th scope="col" className="p-3 text-left">Area</th>{d.plans.map((p: any) => <th key={p.code} scope="col" className="p-3 text-left">{p.name}</th>)}</tr></thead>
        <tbody>
          {d.groups.map((g: any) => (
            <tr key={g.code} className="border-t border-line">
              <th scope="row" className="p-3 text-left font-medium">{g.label}</th>
              {d.plans.map((p: any) => {
                const x = p.groups.find((y: any) => y.code === g.code);
                return <td key={p.code} className="p-3">{x?.included ? `${x.included} module${x.included === 1 ? '' : 's'}` : <span className="text-ink-3">Not included</span>}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function IntegrationsDirectory() {
  const q = useIntegrations();
  if (q.isPending) return <Loading label="integrations" />;
  if (q.error) return <Failed what="Integrations" retry={() => q.refetch()} />;
  const groups = [...new Set(q.data.map((i) => i.category as string))];
  return (
    <div className="space-y-8">
      {groups.map((g) => (
        <section key={g} aria-labelledby={`cat-${g}`}>
          <h2 id={`cat-${g}`} className="text-lg font-semibold text-navy">{g}</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {q.data.filter((i) => i.category === g).map((i) => (
              <Link key={i.slug} href={`/connectors/${i.slug}`} className="block rounded-2xl border border-line bg-white p-5 shadow-xs hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-ink">{i.label}</h3><StatusPill status={i.status} /></div>
                <p className="mt-2 text-[13px] text-ink-2">{i.method}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function IntegrationDetail({ slug }: { slug: string }) {
  const q = useIntegrations();
  if (q.isPending) return <Loading label="the integration" />;
  if (q.error) return <Failed what="The integration" retry={() => q.refetch()} />;
  const i = q.data.find((x) => x.slug === slug);
  if (!i) return <p role="status" className="text-[15px] text-ink-2">This integration is not offered. <Link href="/connectors" className="text-accent underline">See all integrations</Link>.</p>;
  return (
    <div className="space-y-4 text-[15px] leading-7">
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-3xl font-bold text-navy">{i.label}</h1><StatusPill status={i.status} /></div>
      <p className="text-ink-2">{i.category} · {i.method}</p>
      {i.note && <p>{i.note}</p>}
      {i.needs && <p><b>What it needs:</b> {i.needs}</p>}
      <p className="rounded-xl bg-canvas p-4 text-[14px] text-ink-2">
        <b>Statuses:</b> Available works today with nothing to set up. Beta is built but has not yet been proven against a live account of this provider.
        Not configured needs a platform setting the operator has not made. A connection is only shown as connected after it has actually synchronised.
      </p>
    </div>
  );
}

type FieldErrors = Partial<Record<'typeCode' | 'name' | 'email' | 'subject' | 'message', string>>;

export function ContactForm() {
  const site = useSiteInfo();
  const [form, setForm] = useState({ typeCode: '', name: '', email: '', company: '', subject: '', message: '', website: '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'sent' | 'failed'; message?: string; emailed?: boolean }>({ kind: 'idle' });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const validate = () => {
    const e: FieldErrors = {};
    if (!form.typeCode) e.typeCode = 'Choose what the enquiry is about.';
    if (!form.name.trim()) e.name = 'Enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) e.email = 'Enter a valid email address.';
    if (!form.subject.trim()) e.subject = 'Enter a subject.';
    if (form.message.trim().length < 10) e.message = 'Write at least 10 characters.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setState({ kind: 'sending' });
    try {
      const r = await publicApi('/public/contact', { method: 'POST', body: { ...form, company: form.company || null } });
      setState({ kind: 'sent', emailed: r.notified_by_email });
    } catch (e) {
      setState({ kind: 'failed', message: (e as Error).message });
    }
  };

  if (state.kind === 'sent') {
    return (
      <div role="status" className="rounded-2xl border border-positive/30 bg-positive-soft p-6 text-[15px] text-positive">
        <p className="font-semibold">Your enquiry has been received.</p>
        <p className="mt-1">{state.emailed ? 'It has been passed to the team by email.' : 'It is stored for the team to review; no email notification is configured on this installation, so replies may take longer.'}</p>
      </div>
    );
  }
  const err = (k: keyof FieldErrors) => errors[k] ? <span id={`${k}-error`} className="mt-1 block text-[13px] text-negative">{errors[k]}</span> : null;
  const aria = (k: keyof FieldErrors) => ({ 'aria-invalid': Boolean(errors[k]) || undefined, 'aria-describedby': errors[k] ? `${k}-error` : undefined });
  return (
    <form onSubmit={submit} noValidate className="space-y-4" aria-describedby="contact-note">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-[14px] font-medium">Enquiry type
          <select className="field mt-1 w-full" value={form.typeCode} onChange={set('typeCode')} {...aria('typeCode')}>
            <option value="">Choose…</option>
            {site.data?.inquiry_types.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
          </select>{err('typeCode')}
        </label>
        <label className="block text-[14px] font-medium">Company (optional)<input className="field mt-1 w-full" autoComplete="organization" value={form.company} onChange={set('company')} /></label>
        <label className="block text-[14px] font-medium">Name<input className="field mt-1 w-full" autoComplete="name" value={form.name} onChange={set('name')} {...aria('name')} />{err('name')}</label>
        <label className="block text-[14px] font-medium">Email<input className="field mt-1 w-full" type="email" autoComplete="email" value={form.email} onChange={set('email')} {...aria('email')} />{err('email')}</label>
      </div>
      <label className="block text-[14px] font-medium">Subject<input className="field mt-1 w-full" value={form.subject} onChange={set('subject')} {...aria('subject')} />{err('subject')}</label>
      <label className="block text-[14px] font-medium">Message<textarea rows={6} className="field mt-1 w-full" value={form.message} onChange={set('message')} {...aria('message')} />{err('message')}</label>
      {/* Hidden from people and assistive technology; automated submissions fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px]"><label>Website<input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></label></div>
      {state.kind === 'failed' && <p role="alert" className="rounded-xl border border-negative/30 bg-negative-soft p-3 text-[14px] text-negative">Not sent: {state.message}</p>}
      <p id="contact-note" className="text-[13px] text-ink-2">Your details are used only to answer this enquiry. See the <Link href="/privacy" className="text-accent underline">Privacy Policy</Link>.</p>
      <button type="submit" className="btn btn-primary" disabled={state.kind === 'sending'}>{state.kind === 'sending' ? 'Sending…' : 'Send enquiry'}</button>
    </form>
  );
}

/** Company details the operator has provided; nothing is shown in their place when they have not. */
export function OperatorDetails() {
  const site = useSiteInfo();
  if (!site.data) return null;
  return (
    <p className="text-[14px] text-ink-2">
      {site.data.legal_entity ? <>This service is operated by <b className="text-ink">{site.data.legal_entity}</b>. </> : <>The operating company&apos;s legal details have not been provided yet. </>}
      {site.data.contact_email ? <>Contact: <a className="text-accent underline" href={`mailto:${site.data.contact_email}`}>{site.data.contact_email}</a>.</> : null}
    </p>
  );
}
