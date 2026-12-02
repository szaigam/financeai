'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, Building2, CalendarDays, Check, CreditCard, FileText, FileUp, Gauge, LayoutGrid, Layers, Link2, Pencil, Receipt,
  Lock, RefreshCw, Settings, Sparkles, Star, Users, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useMemo, useState } from 'react';
import { Panel } from '@/components/finance';
import { CreditNoteTables } from '@/components/platform/credit-notes';
import { type SubscriptionEvent, SubscriptionTimeline } from '@/components/subscription-history';
import { Card, ErrorState, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate, formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function ModeBadge({ mode }: { mode: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${mode === 'LIVE' ? 'bg-subtle text-ink' : 'bg-subtle text-warning'}`}>{mode === 'LIVE' ? 'Live' : 'Test mode: no real money'}</span>;
}

function ReturnNotice() {
  const params = useSearchParams();
  const id = params.get('checkout');
  const client = useQueryClient();
  const query = useQuery<any>({
    queryKey: ['checkout', id], enabled: Boolean(id), queryFn: () => api(`/org/billing/checkouts/${id}`),
    refetchInterval: (q) => (q.state.data?.status === 'CREATED' ? 3000 : false),
  });
  if (params.get('cancelled')) return <Card className="mb-4"><p className="p-4 text-[13px]">Checkout cancelled. Nothing was charged.</p></Card>;
  if (!id || !query.data) return null;
  const done = query.data.status === 'COMPLETED';
  if (done) client.invalidateQueries({ queryKey: ['billing'] });
  return (
    <Card className="mb-4">
      <p role="status" className="p-4 text-[13px]">
        {done ? 'Payment confirmed by the gateway. Your plan is active.'
          : query.data.status === 'CREATED' ? 'Waiting for the gateway to confirm this payment. Your plan changes only when it does.'
            : `This checkout is ${query.data.status.toLowerCase()}.`}
      </p>
    </Card>
  );
}

/** Icons for the plan limits; a new limit without one gets the gauge. */
const LIMIT_ICON: Record<string, LucideIcon> = { users: Users, entities: Building2, journals: FileText, connections: Link2, imports: FileUp, ai_tokens: Sparkles };
/** The tone of the subscription state badge. */
const LIFECYCLE_TONE: Record<string, string> = {
  TRIAL: 'bg-accent-soft text-accent', ACTIVE: 'bg-positive-soft text-positive', PAYMENT_PENDING: 'bg-warning-soft text-warning', GRACE_PERIOD: 'bg-warning-soft text-warning',
  CANCEL_SCHEDULED: 'bg-warning-soft text-warning', PAST_DUE: 'bg-negative-soft text-negative', CANCELLED: 'bg-negative-soft text-negative', EXPIRED: 'bg-negative-soft text-negative',
  SUSPENDED: 'bg-negative-soft text-negative',
};

function UsageMeter({ limit, meter }: { limit: any; meter: any }) {
  const Icon = LIMIT_ICON[limit.code] ?? Gauge;
  const share = meter.limit === null ? 1 : meter.limit === 0 ? 1 : Math.min(1, meter.used / meter.limit);
  const tone = meter.at_limit ? 'bg-negative-fill' : meter.warning ? 'bg-warning-fill' : meter.limit === null ? 'bg-positive-fill' : 'bg-accent';
  return (
    <div className="text-[13px]" title={limit.description}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium"><Icon size={16} className="text-ink-2" aria-hidden />{limit.label}</span>
        <span className="tabular text-ink-2" title={meter.add_ons ? `Plan ${meter.plan_limit} + add-ons ${meter.add_ons}` : undefined}>{meter.used.toLocaleString()} of {meter.limit === null ? 'unlimited' : meter.limit.toLocaleString()}{meter.add_ons ? ` (incl. +${meter.add_ons} add-ons)` : ''}</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-subtle" role="progressbar" aria-label={limit.label} aria-valuenow={meter.used} aria-valuemax={meter.limit ?? undefined}>
        <div className={`h-2 rounded-full ${tone}`} style={{ width: `${Math.max(3, share * 100)}%` }} />
      </div>
      {meter.at_limit ? <p role="alert" className="mt-1 text-[12px] text-negative">At the limit. New ones are refused.</p> : meter.warning && <p className="mt-1 text-[12px] text-warning">Close to the limit.</p>}
    </div>
  );
}

const CLOSED: Record<string, string> = { PLAN: 'Not in your plan', RELEASE: 'Not released yet', DEPENDENCY: 'Needs another module', OVERRIDE: 'Switched off by the platform' };

/** What the subscription gives, from the same answer the API enforces: add-ons held and each capability's access. */
function SubscriptionIncludes() {
  const q = useQuery<any>({ queryKey: ['org-entitlements'], queryFn: () => api('/org/entitlements') });
  if (q.error) return <Card className="mb-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  if (!q.data) return null;
  const active = q.data.add_ons.filter((a: any) => a.status === 'ACTIVE');
  const closed = q.data.capabilities.filter((c: any) => !c.open);
  return (
    <Panel title="Included in your subscription" icon={Layers} info="Worked out from your plan, add-ons and any change the platform operator has made. Requests outside it are refused by the server.">
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-1.5 text-[13px] font-semibold">Add-ons</p>
          {active.length ? (
            <ul className="space-y-1 text-[13px]">{active.map((a: any) => <li key={a.id} className="flex justify-between gap-2"><span>{a.name}{a.quantity > 1 ? ` × ${a.quantity}` : ''}</span><span className="text-ink-2">{a.ends_on ? `until ${String(a.ends_on).slice(0, 10)}` : 'ongoing'}</span></li>)}</ul>
          ) : <p className="text-[13px] text-ink-2">None. Ask the platform operator for extra companies, users or features.</p>}
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-semibold">Capabilities ({q.data.capabilities.length - closed.length} of {q.data.capabilities.length} open)</p>
          <ul className="max-h-56 space-y-1 overflow-y-auto text-[13px]">
            {q.data.capabilities.map((c: any) => (
              <li key={c.code} className="flex items-start justify-between gap-2">
                <span className="flex items-start gap-1.5">{c.open ? <Check size={14} className="mt-0.5 shrink-0 text-positive" aria-hidden /> : <Lock size={13} className="mt-0.5 shrink-0 text-ink-3" aria-hidden />}{c.label}</span>
                {!c.open && <span className="shrink-0 text-[12px] text-ink-2">{CLOSED[c.reason] ?? 'Closed'}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

/** Metered use by month, from the platform's usage counters. Counts only; nothing here reads the records themselves. */
function UsageHistory() {
  const { user } = useWorkspace();
  const q = useQuery<any>({ queryKey: ['org-usage'], queryFn: () => api('/org/usage?months=6') });
  if (q.error) return <Card className="mb-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  if (!q.data) return null;
  const label = (m: string) => new Intl.DateTimeFormat(user.locale, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
  return (
    <Panel title="Usage history" icon={Gauge} info="Counted by the platform as things happen: API requests, AI tokens, report exports, model calculations and statement uploads.">
      <div className="overflow-x-auto">
        <table className="fin-table">
          <thead><tr><th>Meter</th>{q.data.months.map((m: string) => <th key={m} className="num">{label(m)}</th>)}</tr></thead>
          <tbody>{q.data.meters.map((m: any) => (
            <tr key={m.code} title={m.description}>
              <td>{m.label}<span className="block text-[11px] text-ink-2">{m.unit}</span></td>
              {m.by_month.map((n: number, i: number) => <td key={i} className="num">{n ? n.toLocaleString(user.locale) : '—'}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Panel>
  );
}

function SubscriptionHistory() {
  const { user } = useWorkspace();
  const q = useQuery<SubscriptionEvent[]>({ queryKey: ['org-subscription-history'], queryFn: () => api('/org/billing/history') });
  if (q.error) return <Card className="mb-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  if (!q.data) return null;
  return (
    <Panel title="Subscription history" icon={CalendarDays} info="Every change to this subscription, who made it and from where. The history cannot be edited.">
      <SubscriptionTimeline events={q.data} locale={user.locale} />
    </Panel>
  );
}

function CreditNotes() {
  const q = useQuery<any>({ queryKey: ['org-credit-notes'], queryFn: () => api('/org/billing/credit-notes') });
  if (q.error) return <Card className="mb-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;
  if (!q.data || (!q.data.credit_notes.length && !q.data.refunds.length)) return null;
  return (
    <Panel title="Credit notes and refunds" icon={Receipt} info="Credit notes reduce what an invoice asks for; refunds return money already paid.">
      <CreditNoteTables creditNotes={q.data.credit_notes} refunds={q.data.refunds} />
    </Panel>
  );
}

function FeatureComparison({ plans }: { plans: any[] }) {
  const { modules } = useWorkspace();
  // Every feature any plan includes, in menu order, grouped under its menu module.
  const groups = useMemo(() => {
    const included = new Set(plans.flatMap((p) => p.modules.map((m: any) => m.code)));
    return modules.filter((g) => !g.parent_code).map((g) => ({ label: g.label, features: modules.filter((m) => m.parent_code === g.code && included.has(m.code)) })).filter((g) => g.features.length);
  }, [plans, modules]);
  return (
    <details className="group rounded-[14px] border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
        <LayoutGrid size={18} className="text-ink-2" aria-hidden />
        <span className="flex-1"><span className="block text-[14px] font-semibold">Feature comparison</span><span className="text-[12px] text-ink-2">Every plan feature side by side. Core bookkeeping, the workspace and administration come with every plan.</span></span>
        <ArrowRight size={16} className="text-ink-3 transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      <div className="overflow-auto border-t border-line">
        <table className="fin-table">
          <thead><tr><th>Feature</th>{plans.map((p) => <th key={p.code} className="text-center!">{p.name}</th>)}</tr></thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.label}>
                <tr><td colSpan={plans.length + 1} className="bg-subtle font-medium">{g.label}</td></tr>
                {g.features.map((f) => (
                  <tr key={f.code}>
                    <td className="ps-6">{f.label}</td>
                    {plans.map((p) => (
                      <td key={p.code} className="text-center">{p.modules.some((m: any) => m.code === f.code)
                        ? <Check size={15} className="inline text-positive" aria-label="Included" />
                        : <span className="text-ink-3" aria-label="Not included">—</span>}</td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Billing() {
  const { user, can } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any>({ queryKey: ['billing'], queryFn: () => api('/org/billing') });
  // The plan chosen on the public pricing page, carried through sign-up, is highlighted here for checkout.
  const wanted = useSearchParams().get('plan');
  const [note, setNote] = useState('');
  const [managing, setManaging] = useState(false);
  const [history, setHistory] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: ['billing'] });
  const request = useMutation({ mutationFn: (planCode: string) => api('/org/billing/change-requests', { method: 'POST', body: { planCode, note: note || null } }), onSuccess: () => { setNote(''); refresh(); } });
  const cancel = useMutation({ mutationFn: (id: string) => api(`/org/billing/change-requests/${id}/cancel`, { method: 'POST', body: {} }), onSuccess: refresh });
  const endSubscription = useMutation({ mutationFn: () => api('/org/billing/cancellation', { method: 'POST', body: {} }), onSuccess: refresh });
  const keepSubscription = useMutation({ mutationFn: () => api('/org/billing/cancellation/withdraw', { method: 'POST', body: {} }), onSuccess: refresh });
  const checkout = useMutation({
    mutationFn: (input: { planCode: string; gatewayCode: string }) => api('/org/billing/checkout', { method: 'POST', body: input }),
    onSuccess: (r) => window.location.assign(r.url),
  });

  if (query.isPending) return <Skeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const { subscription: sub, usage, limits, plans, gateways, requests, invoices, payments, labels, billing } = query.data;
  const label = (domain: string, code: string) => labels.find((l: any) => l.domain === domain && l.code === code);
  const money = (value: string, currency: string, minorUnits = 2) => `${formatMoney(value, { locale: user.locale, minorUnits })} ${currency}`;
  const date = (value: string | null) => (value ? formatDate(value, user.locale) : 'None');
  const state = label('LIFECYCLE', sub.lifecycle) ?? label('SUBSCRIPTION', sub.status);
  const pending = requests.find((r: any) => r.status === 'PENDING');
  const payable = gateways.filter((g: any) => g.configured);
  const current = plans.find((p: any) => p.code === sub.plan_code);
  const live = !['CANCELLED', 'EXPIRED', 'SUSPENDED'].includes(sub.lifecycle);
  const renewal = sub.cancel_at ? `Ends ${date(sub.cancel_at)}` : sub.status === 'TRIAL' ? 'Does not renew automatically' : sub.renews_on ? `Renews ${date(sub.renews_on)}` : 'No renewal date';
  // A plan describes a rate, so "journals this month" in a usage meter reads "journals a month" on a plan.
  const limitText = (l: any, value: number | null) => (value === null ? `Unlimited ${l.noun.replace(/ this month$/, '')}` : `Up to ${value.toLocaleString()} ${l.noun.replace(/ this month$/, ' a month')}`);

  return (
    <>
      <PageHeader title="Plan & Subscription" description="Your plan, usage, billing details and payment history. These invoices are separate from your accounting ledger." />
      <ReturnNotice />
      {sub.lapsed_reason && <Card className="mb-4"><p role="alert" className="p-4 text-[13px] text-negative">{sub.lapsed_reason} Adding anything the plan limits ({limits.map((l: any) => l.noun).join(', ')}) is blocked until this is resolved.</p></Card>}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-4">
          <section className="rounded-[14px] border border-accent/30 bg-[linear-gradient(135deg,var(--color-accent-soft),var(--color-surface))] p-4">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex size-14 items-center justify-center rounded-[12px] bg-accent-soft text-accent"><Layers size={26} aria-hidden /></span>
              <div className="min-w-48 flex-1">
                <p className="text-[13px] font-medium text-ink-2">Current plan</p>
                <p className="flex flex-wrap items-center gap-2 text-[24px] font-semibold">{sub.plan_name}
                  <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${LIFECYCLE_TONE[sub.lifecycle] ?? 'bg-subtle text-ink-2'}`} title={state?.description}>{state?.label ?? sub.status}</span>
                </p>
                <p className="text-[13px] text-ink-2">{current?.description}</p>
              </div>
              <div className="flex gap-6 border-line text-[13px] sm:border-s sm:ps-6">
                <div>
                  <p className="flex items-center gap-1.5 font-semibold"><CalendarDays size={15} aria-hidden />{sub.days_left === null ? 'No end date' : `${sub.days_left} day${sub.days_left === 1 ? '' : 's'} remaining`}</p>
                  <p className="text-ink-2">{sub.status === 'TRIAL' ? `Trial ends ${date(sub.trial_ends_on)}` : sub.period_ends_on ? `Paid to ${date(sub.period_ends_on)}` : ''}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1.5 font-semibold"><RefreshCw size={15} aria-hidden />Renewal</p>
                  <p className="text-ink-2">{renewal}</p>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <a href="#plans" className="btn btn-primary justify-center"><ArrowUpRight size={15} aria-hidden />Upgrade plan</a>
                {live && <button className="btn justify-center" aria-expanded={managing} onClick={() => setManaging((v) => !v)}><Settings size={15} aria-hidden />Manage subscription</button>}
              </div>
            </div>
            {managing && live && (
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-[13px]">
                {sub.cancel_at ? (
                  <>
                    <p>Cancelled from {date(sub.cancel_at)}. Everything keeps working until then.</p>
                    <button className="btn" disabled={keepSubscription.isPending} onClick={() => keepSubscription.mutate()}>Keep the subscription</button>
                  </>
                ) : (
                  <>
                    <p className="text-ink-2">Cancelling stops renewal. It takes effect on {date(sub.status === 'TRIAL' ? sub.trial_ends_on : sub.renews_on)}, or today if there is no such date, and can be withdrawn until then.</p>
                    <button className="btn btn-danger" disabled={endSubscription.isPending}
                      onClick={() => { if (window.confirm('Cancel the subscription? It keeps working until the date shown, and you can withdraw this until then.')) endSubscription.mutate(); }}>Cancel subscription</button>
                  </>
                )}
                <FormError error={endSubscription.error ?? keepSubscription.error} />
              </div>
            )}
          </section>

          <Panel title="Usage overview" icon={Gauge} info="Counted from your records. Monthly counts run from the first of the month."
            actions={<span className="text-[12px] text-ink-2">{sub.plan_name} limits</span>}>
            <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
              {limits.map((l: any) => <UsageMeter key={l.code} limit={l} meter={usage[l.code]} />)}
            </div>
          </Panel>

          <SubscriptionIncludes />

          <UsageHistory />
          <CreditNotes />
          <SubscriptionHistory />

          <section id="plans" className="scroll-mt-4 rounded-[14px] border border-line bg-surface p-4">
            <h2 className="flex items-center gap-2 text-[17px] font-semibold"><Layers size={18} className="text-ink-2" aria-hidden />Choose the right plan for your team</h2>
            <p className="text-[13px] text-ink-2">Higher limits and more features. {payable.length ? 'Paid plans are bought on the payment gateway’s page.' : 'Plan changes go through the platform operator.'}</p>
            <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
              {plans.map((p: any) => {
                const isCurrent = p.code === sub.plan_code;
                const gatewaysFor = payable.filter((g: any) => g.currencies.includes(p.currency));
                const paid = Number(p.price) > 0;
                return (
                  <div key={p.code} className={`relative flex flex-col rounded-[14px] border p-4 text-[13px] ${p.is_recommended || p.code === wanted ? 'border-accent shadow-[0_0_0_1px_var(--color-accent)]' : 'border-line'}`} aria-current={p.code === wanted ? 'true' : undefined}>
                    {p.is_recommended && <span className="absolute -top-2.5 start-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-white rtl:translate-x-1/2"><Star size={11} aria-hidden />Recommended</span>}
                    <div className="flex items-start gap-3">
                      <span className="flex size-10 items-center justify-center rounded-[10px] bg-accent-soft text-accent"><Layers size={18} aria-hidden /></span>
                      <div>
                        <p className="flex items-center gap-2 text-[16px] font-semibold">{p.name}{isCurrent && <span className="rounded-full bg-positive-soft px-2 py-0.5 text-[11px] font-medium text-positive">Current plan</span>}</p>
                        <p className="text-ink-2">{p.description}</p>
                      </div>
                    </div>
                    <p className="mt-3"><span className="text-[22px] font-semibold tabular">{money(p.price, p.currency)}</span> <span className="text-ink-2">/ {p.billing_period.toLowerCase()}</span></p>
                    <p className="text-[12px] text-ink-2">{p.trial_days > 0 ? `${p.trial_days}-day trial` : ''}{p.is_sample_price ? `${p.trial_days > 0 ? ' · ' : ''}Sample pricing` : ''}</p>
                    <ul className="mt-3 flex-1 space-y-1.5">
                      {limits.map((l: any) => <li key={l.code} className="flex items-start gap-2"><Check size={15} className="mt-0.5 shrink-0 text-positive" aria-hidden />{limitText(l, p[l.column])}</li>)}
                      <li className="flex items-start gap-2"><Check size={15} className="mt-0.5 shrink-0 text-positive" aria-hidden />{p.modules.length} plan feature{p.modules.length === 1 ? '' : 's'}</li>
                    </ul>
                    <div className="mt-4 space-y-2">
                      {isCurrent ? <button className="btn w-full justify-center" disabled><Check size={15} aria-hidden />Current plan</button> : (
                        <>
                          {paid && gatewaysFor.map((g: any) => (
                            <button key={g.code} className="btn btn-primary w-full justify-center" disabled={checkout.isPending} onClick={() => checkout.mutate({ planCode: p.code, gatewayCode: g.code })}>
                              Choose {p.name}{gatewaysFor.length > 1 ? ` with ${g.display_name}` : ''}<ArrowRight size={15} aria-hidden />
                            </button>
                          ))}
                          {!pending && <button className={`btn w-full justify-center ${paid && gatewaysFor.length ? '' : 'btn-primary'}`} onClick={() => request.mutate(p.code)}>Request {p.name}</button>}
                          {pending?.to_plan === p.code && <p className="text-center text-[12px] text-ink-2">Change requested. The platform operator will confirm it.</p>}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <label className="mt-3 block text-[13px] text-ink-2">Note with a plan change request (optional)
              <input className="field mt-1 block w-full" maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <FormError error={request.error ?? checkout.error} />
            {payable.map((g: any) => <p key={g.code} className="mt-2 flex items-center gap-2 text-[12px] text-ink-2">{g.display_name}: <ModeBadge mode={g.mode} /></p>)}
          </section>

          <FeatureComparison plans={plans} />

          {requests.length > 0 && (
            <Panel title="Plan change requests" icon={RefreshCw}>
              <table className="fin-table">
                <thead><tr><th>Requested</th><th>From</th><th>To</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {requests.map((r: any) => (
                    <tr key={r.id}>
                      <td>{date(r.requested_at?.slice(0, 10))}</td><td>{r.from_plan}</td><td>{r.to_plan}</td><td>{label('CHANGE_REQUEST', r.status)?.label ?? r.status}</td>
                      <td className="text-end">{r.status === 'PENDING' && <button className="text-accent hover:underline" onClick={() => cancel.mutate(r.id)}>Withdraw</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </div>

        <aside className="min-w-0 space-y-4">
          {!payable.length && (
            <div className="flex gap-3 rounded-[14px] border border-warning/40 bg-warning-soft p-4 text-[13px]">
              <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden />
              <div><p className="font-semibold">Payment gateway not configured</p><p className="text-ink-2">Online payment is not available yet, so no money can be taken here. Plan changes go through the platform operator, and any payment they record is marked as recorded manually.</p></div>
            </div>
          )}
          <Panel title="Billing details" icon={Receipt}
            actions={can('org.manage') ? <Link href="/administration/organisation" className="btn py-1 text-[12px]"><Pencil size={13} aria-hidden />Update</Link> : undefined}>
            <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-y-2 text-[13px]">
              <dt className="text-ink-2">Organisation</dt><dd>{billing.organisation}</dd>
              <dt className="text-ink-2">Legal name</dt><dd>{billing.legal_name ?? '—'}</dd>
              <dt className="text-ink-2">Billing contact</dt><dd>{billing.contact_name ?? '—'}</dd>
              <dt className="text-ink-2">Billing email</dt><dd className="break-all">{billing.contact_email ?? '—'}</dd>
              <dt className="text-ink-2">Billing address</dt><dd className="whitespace-pre-line">{billing.address ?? '—'}</dd>
              <dt className="text-ink-2">Country</dt><dd>{billing.billing_country_name ?? '—'}</dd>
            </dl>
          </Panel>
          <Panel title="Payment method" icon={CreditCard}>
            <div className="rounded-[10px] bg-subtle p-4 text-center text-[13px]">
              <CreditCard size={26} className="mx-auto text-ink-3" aria-hidden />
              {payable.length ? (
                <>
                  <p className="mt-2 font-semibold">Paid on the gateway</p>
                  <p className="text-ink-2">Card details are entered on {payable.map((g: any) => g.display_name).join(' or ')}’s own page when you choose a plan. FinanceAI never stores them.</p>
                </>
              ) : (
                <>
                  <p className="mt-2 font-semibold">No payment method</p>
                  <p className="text-ink-2">A payment method can be used once a payment gateway is configured. FinanceAI never stores card details.</p>
                </>
              )}
            </div>
          </Panel>
          <Panel title="Invoice & payment history" icon={FileText}
            actions={(invoices.length > 3 || payments.length) ? <button className="text-[13px] text-accent hover:underline" onClick={() => setHistory((v) => !v)}>{history ? 'Show fewer' : 'View all'}</button> : undefined}>
            {invoices.length === 0 ? <p className="text-[13px] text-ink-2">No invoices yet.</p> : (
              <table className="fin-table">
                <thead><tr><th>Invoice</th><th>Date</th><th className="num">Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {(history ? invoices : invoices.slice(0, 3)).map((i: any) => (
                    <tr key={i.id} title={`${date(i.period_start)} to ${date(i.period_end)}${i.tax_label ? `, ${i.tax_label} ${money(i.tax_amount, i.currency)}` : ''}`}>
                      <td className="tabular">{i.number}</td><td>{date(String(i.issued_at).slice(0, 10))}</td><td className="num">{money(i.amount, i.currency)}</td>
                      <td><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${i.status === 'PAID' ? 'bg-positive-soft text-positive' : i.status === 'VOID' ? 'bg-subtle text-ink-2' : 'bg-warning-soft text-warning'}`}>{label('INVOICE', i.status)?.label ?? i.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {history && (
              <>
                <p className="mt-4 mb-1 text-[13px] font-semibold">Payments</p>
                {payments.length === 0 ? <p className="text-[13px] text-ink-2">No payments recorded.</p> : (
                  <table className="fin-table">
                    <thead><tr><th>Date</th><th>How</th><th className="num">Amount</th><th>Status</th></tr></thead>
                    <tbody>
                      {payments.map((p: any) => (
                        <tr key={p.id} title={p.reference ?? ''}>
                          <td>{date(p.created_at?.slice(0, 10))}</td>
                          <td>{label('PAYMENT_METHOD', p.method)?.label ?? p.method}{p.mode === 'TEST' && <span className="text-warning"> (test)</span>}</td>
                          <td className="num">{money(p.amount, p.currency)}</td><td>{label('PAYMENT', p.status)?.label ?? p.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </Panel>
        </aside>
      </div>
    </>
  );
}

export default function BillingPage() {
  return <Suspense><Billing /></Suspense>;
}
