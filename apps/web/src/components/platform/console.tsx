'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, LayoutDashboard } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, type ReactNode, useState } from 'react';
import { WebsiteEnquiries } from './enquiries';
import { Announcements, Monitoring, Security, Support, TenantWorkspace } from './links';
import { Masters, RoleMatrix } from './masters';
import { AIInfrastructure } from './ai-infrastructure';
import { TokensAndBilling } from './tokens-billing';
import { SupportImpersonation } from './impersonation';
import { EmailAndDelivery } from './email-delivery';
import { EnterpriseObservability } from './observability';
import { ComplianceGovernance } from './compliance';
import { TenantCreditNotes } from './credit-notes';
import { TaxForms } from './tax-forms';
import { EntitlementRegistry, PlatformUsage, TenantEntitlements } from './entitlements';
import { Input, op, Problem, Section, StatusPill, TableState, useAct, useData } from './shared';
import { type SubscriptionEvent, SubscriptionTimeline } from '../subscription-history';

function SignIn({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({ email: '', password: '', code: '' });
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await op('/auth/login', 'POST', form);
      onDone();
    } catch (err) {
      setError(err);
    }
  };
  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-4">
      <form onSubmit={submit} className="grid w-full max-w-md gap-4 rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-navy text-base font-bold text-white shadow-xs">F</span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">Platform Operator Console</h1>
            <p className="text-[12px] font-medium text-slate-500">Super Admin & Platform Control Center</p>
          </div>
        </div>
        <p className="text-[13px] text-slate-600">
          Separate from organisation accounts. Platform operators manage global tenants, billing, and infrastructure with zero ledger access.
        </p>
        <div className="space-y-3">
          <Input label="Operator Email" type="email" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input label="Password" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <Input label="Authenticator Code (TOTP)" autoComplete="one-time-code" required placeholder="6-digit code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        </div>
        <Problem error={error} />
        <button className="btn btn-primary mt-1 justify-center font-semibold">Sign In to Control Center</button>
        <p className="text-center text-[13px] text-slate-500">
          Work for an organisation? <Link className="font-medium text-blue-600 hover:underline" href="/sign-in">Sign in to your workspace</Link>
        </p>
      </form>
    </main>
  );
}

function Dashboard({ go }: { go: (tab: string) => void }) {
  const { data, error } = useData('dashboard', '/dashboard');
  const health = useData('monitoring', '/monitoring');
  const support = useData<any[]>('support', '/support');
  if (error) return <Problem error={error} />;
  if (!data) return null;
  const waiting = support.data?.filter((t) => t.status === 'OPEN').length ?? 0;
  const failing = health.data && !(health.data.engine.ok && health.data.database.ok);
  return (
    <Section title="Overview">
      {(data.pendingPlanChanges > 0 || waiting > 0 || failing) && (
        <ul className="border-b border-amber-200 bg-amber-50/80 px-5 py-2.5 text-[13px] text-amber-900 space-y-1">
          {failing && <li><button className="font-semibold text-amber-800 hover:underline" onClick={() => go('monitoring')}>A backend service is failing. Open system monitoring.</button></li>}
          {data.pendingPlanChanges > 0 && <li><button className="font-semibold text-amber-800 hover:underline" onClick={() => go('payments')}>{data.pendingPlanChanges === 1 ? '1 plan change request is' : `${data.pendingPlanChanges} plan change requests are`} awaiting approval.</button></li>}
          {waiting > 0 && <li><button className="font-semibold text-amber-800 hover:underline" onClick={() => go('support')}>{waiting === 1 ? '1 support request is' : `${waiting} support requests are`} waiting for a reply.</button></li>}
        </ul>
      )}
      <div className="grid grid-cols-1 gap-3.5 p-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {[
          ['Total Tenants', data.tenants, 'Registered organisations'],
          ['Suspended', data.suspended, 'Access suspended'],
          ['Active Users', data.activeUsers, 'Registered operators & users'],
          ['Payments Recorded', data.paymentsRecorded, 'Settled billing invoices'],
          ['Plan Changes Pending', data.pendingPlanChanges, 'Awaiting approval'],
        ].map(([title, val, desc]) => (
          <div key={title as string} className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 shadow-2xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p>
            <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular">{val}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">{desc}</p>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-100 p-5">
        <h3 className="mb-3 text-[13px] font-semibold text-slate-900">Organisations by plan</h3>
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="fin-table">
            <thead>
              <tr>
                <th>Subscription Plan</th>
                <th className="num">Active Organisations</th>
              </tr>
            </thead>
            <tbody>
              {data.plans.map((p: any) => (
                <tr key={p.code}>
                  <td className="font-medium text-slate-900">{p.name}</td>
                  <td className="num font-semibold text-slate-700 tabular">{p.tenants}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
}

function TenantDetail({ id, plans, onClose }: { id: string; plans: any[]; onClose: () => void }) {
  const { data, error } = useData(`tenant-${id}`, `/tenants/${id}`);
  const labels = useData<any[]>('labels', '/status-labels');
  const statuses = labels.data?.filter((l) => l.domain === 'SUBSCRIPTION') ?? [];
  const reference = useData('reference', '/reference');
  const lifecycleLabel = labels.data?.find((l) => l.domain === 'LIFECYCLE' && l.code === data?.subscription?.lifecycle)?.label;
  const [reason, setReason] = useState('');
  const [planCode, setPlanCode] = useState('');
  const [status, setStatus] = useState('');
  const suspend = useAct(() => op(`/tenants/${id}/suspend`, 'POST', { reason }));
  const reactivate = useAct(() => op(`/tenants/${id}/reactivate`, 'POST', {}));
  const assign = useAct(() => op(`/tenants/${id}/plan`, 'POST', { planCode: planCode || data.subscription.plan_code, ...(status ? { status } : {}) }));
  const invoice = useAct(() => op(`/tenants/${id}/invoices`, 'POST', {}));
  const record = useAct((invoiceId: string) => op(`/invoices/${invoiceId}/record-payment`, 'POST', { reference: window.prompt('Payment reference') ?? '' }));
  if (error) return <Problem error={error} />;
  if (!data) return null;
  return (
    <>
    <Section title={<span className="flex items-center gap-2">{data.name} <StatusPill code={data.status} /></span>}>
      <div className="grid gap-3 p-4 text-[13px]">
        <button className="text-start text-accent hover:underline" onClick={onClose}>Back to tenants</button>
        <p>Plan {data.subscription?.plan_name} ({lifecycleLabel ?? data.subscription?.status}).{' '}
          {(reference.data?.limits ?? []).map((l: LimitKind) => `${l.label} ${data.usage[l.code]}${data.subscription?.[l.column] != null ? ` of ${data.subscription[l.column]}` : ''}`).join(', ')}.
          {' '}These are counts only; ledger content is not available here.</p>
        <p>Administrators: {data.admins.map((a: any) => `${a.name} <${a.email}>`).join(', ') || 'none yet'}</p>
        {data.status === 'SUSPENDED' ? (
          <div><p>Reason: {data.status_reason}</p><button className="btn" onClick={() => reactivate.mutate(undefined)}>Reactivate</button></div>
        ) : (
          <div className="flex items-end gap-2">
            <Input label="Suspension reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button className="btn" disabled={!reason} onClick={() => suspend.mutate(undefined)}>Suspend</button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <label className="text-[13px] font-medium">Plan
            <select className="field mt-1 block" value={planCode || data.subscription?.plan_code} onChange={(e) => setPlanCode(e.target.value)}>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
          </label>
          <label className="text-[13px] font-medium">Status
            <select className="field mt-1 block" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Keep</option>{statuses.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
            </select>
          </label>
          <button className="btn" onClick={() => assign.mutate(undefined)}>Apply</button>
          <button className="btn" onClick={() => invoice.mutate(undefined)}>Issue invoice</button>
        </div>
        <Problem error={suspend.error ?? reactivate.error ?? assign.error ?? invoice.error ?? record.error} />
      </div>
      <table className="fin-table">
        <thead><tr><th>Invoice</th><th>Total</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
        <tbody>
          {data.invoices.map((i: any) => (
            <tr key={i.id}><td className="tabular">{i.number}</td><td className="tabular">{i.amount} {i.currency}</td><td>{i.status}</td>
              <td className="text-end">{i.status === 'ISSUED' && <button className="text-accent hover:underline" onClick={() => record.mutate(i.id)}>Record manual payment</button>}</td></tr>
          ))}
        </tbody>
      </table>
    </Section>
    <TenantEntitlements id={id} />
    <TenantCreditNotes id={id} />
    <TenantSubscriptionHistory id={id} />
    <TenantWorkspace id={id} />
    </>
  );
}

function TenantSubscriptionHistory({ id }: { id: string }) {
  const { data, error } = useData<SubscriptionEvent[]>(`subscription-history-${id}`, `/tenants/${id}/subscription-history`);
  if (error) return <Problem error={error} />;
  if (!data) return null;
  return <Section title="Subscription history"><SubscriptionTimeline events={data} /></Section>;
}

function Tenants() {
  const { data, error } = useData<any[]>('tenants', '/tenants');
  const plans = useData<any[]>('plans', '/plans');
  const reference = useData('reference', '/reference');
  const [openId, setOpenId] = useState<string | null>(null);
  const empty = { organisation: '', adminName: '', adminEmail: '', entityName: '', jurisdictionCode: '', functionalCurrency: '', fiscalYearStartMonth: '1', standardCode: '' };
  const [form, setForm] = useState(empty);
  const [link, setLink] = useState<string | null>(null);
  const client = useQueryClient();
  const create = useMutation({
    mutationFn: () => op('/tenants', 'POST', form),
    onSuccess: (r: any) => { setLink(`${window.location.origin}${r.invitation.link}`); setForm(empty); client.invalidateQueries({ queryKey: ['op'] }); },
  });
  if (openId) return <TenantDetail id={openId} plans={plans.data ?? []} onClose={() => setOpenId(null)} />;
  return (
    <>
      <Section title="Tenants">
        <Problem error={error} />
        <table className="fin-table">
          <thead><tr><th>Organisation</th><th>Status</th><th>Plan</th><th>Subscription</th><th className="num">Users</th><th className="num">Companies</th><th><span className="sr-only">Open</span></th></tr></thead>
          <tbody>
            {data?.map((t, idx) => (
              <tr key={t.id ? `${t.id}-${idx}` : `tenant-${idx}`}><td className="font-medium text-slate-900">{t.name}</td><td><StatusPill code={t.status} /></td><td>{t.plan_name ?? <span className="text-slate-400">No subscription</span>}</td><td>{t.subscription_status ? <StatusPill code={t.subscription_status} label={t.lifecycle_label} /> : <span className="text-slate-400">—</span>}</td><td className="num tabular">{t.users}</td><td className="num tabular">{t.entities}</td>
                <td className="text-end"><button className="text-accent hover:underline" onClick={() => setOpenId(t.id)}>Open</button></td></tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Create a tenant">
        <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          {([['organisation', 'Organisation'], ['adminName', 'Administrator name'], ['adminEmail', 'Administrator email'], ['entityName', 'First entity'], ['fiscalYearStartMonth', 'Fiscal start month']] as [keyof typeof empty, string][]).map(([key, label]) => (
            <Input key={key} label={label} required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
          ))}
          {([['jurisdictionCode', 'Country', reference.data?.jurisdictions], ['functionalCurrency', 'Currency', reference.data?.currencies], ['standardCode', 'Accounting standard', reference.data?.standards]] as [keyof typeof empty, string, any[] | undefined][]).map(([key, label, rows]) => (
            <label key={key} className="text-[13px] font-medium">{label}
              <select className="field mt-1 block" required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })}>
                <option value="">Choose…</option>{rows?.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
              </select>
            </label>
          ))}
          <button className="btn btn-primary">Create</button>
        </form>
        <Problem error={create.error} />
        {link && <p className="break-all px-4 pb-4 text-[13px]">Send this single-use invitation to the administrator. Email is not connected. <span className="tabular">{link}</span></p>}
      </Section>
    </>
  );
}

/** A plan limit as the API describes it: its wording, the plan column holding it and the field that sets it. */
interface LimitKind { code: string; label: string; description: string; column: string; input: string }

function PlanRow({ plan, modules, limits }: { plan: any; modules: any[]; limits: LimitKind[] }) {
  const [form, setForm] = useState<{ price: string; trialDays: string; limits: Record<string, string> }>({
    price: String(plan.price).replace(/(\.\d\d)0+$/, '$1'), trialDays: String(plan.trial_days), limits: Object.fromEntries(limits.map((l) => [l.input, plan[l.column] == null ? '' : String(plan[l.column])])),
  });
  const num = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v));
  const save = useAct(() => op(`/plans/${plan.code}`, 'PATCH', {
    price: form.price, trialDays: Number(form.trialDays), ...Object.fromEntries(limits.map((l) => [l.input, num(form.limits[l.input])])),
  }));
  const flags = useAct((body: object) => op(`/plans/${plan.code}`, 'PATCH', body));
  const setModules = useAct((list: string[]) => op(`/plans/${plan.code}/modules`, 'PUT', { modules: list }));
  const included = plan.modules.map((m: any) => m.code);
  return (
    <div className="border-t border-line p-4 text-[13px]">
      <p className="flex flex-wrap items-center gap-2 font-medium">{plan.name} <span className="font-mono text-[11px] text-slate-500">{plan.code}</span>{plan.is_default && <StatusPill code="ACTIVE" label="Default" />}{!plan.is_active && <StatusPill code="RETIRED" label="Inactive" />}{plan.is_sample_price && <StatusPill code="PENDING" label="Sample price" />}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <Input label={`Price (${plan.currency} ${({ MONTHLY: "a month", QUARTERLY: "a quarter", ANNUAL: "a year" } as Record<string, string>)[plan.billing_period] ?? plan.billing_period.toLowerCase()})`} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
        <Input label="Trial days" value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} />
        {limits.map((l) => (
          <Input key={l.code} label={`Max ${/^[A-Z]{2}/.test(l.label) ? l.label : l.label.charAt(0).toLowerCase() + l.label.slice(1)}`} title={l.description} placeholder="unlimited" inputMode="numeric" value={form.limits[l.input] ?? ''}
            onChange={(e) => setForm({ ...form, limits: { ...form.limits, [l.input]: e.target.value } })} />
        ))}
        <button className="btn btn-primary" onClick={() => save.mutate(undefined)}>Save</button>
        {!plan.is_default && <button className="btn" onClick={() => flags.mutate({ isDefault: true })}>Make default</button>}
        <button className="btn" onClick={() => flags.mutate({ isRecommended: !plan.is_recommended })}>{plan.is_recommended ? 'Stop recommending' : 'Recommend to customers'}</button>
        <button className="btn" onClick={() => flags.mutate({ isActive: !plan.is_active })}>{plan.is_active ? 'Deactivate' : 'Activate'}</button>
        <button className="btn" onClick={() => flags.mutate({ isSamplePrice: !plan.is_sample_price })}>{plan.is_sample_price ? 'Mark as real price' : 'Mark as sample'}</button>
      </div>
      <details className="mt-2"><summary>Included features ({included.length})</summary>
        <p className="mt-1 text-ink-2">Organisations on this plan see and use only the ticked features. Core bookkeeping, the workspace and administration come with every plan.</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {modules.filter((g) => !g.parent_code && !g.always_included).map((g) => {
            const children = modules.filter((c) => c.parent_code === g.code && c.route && !c.always_included);
            const ticked = children.filter((c) => included.includes(c.code));
            const toggleGroup = (on: boolean) => setModules.mutate(on ? [...new Set([...included, ...children.map((c) => c.code)])] : included.filter((c: string) => !children.some((x) => x.code === c)));
            return (
              <fieldset key={g.code} className="rounded-card border border-line p-2">
                <legend className="px-1">
                  <label className="flex items-center gap-1 font-medium">
                    <input type="checkbox" checked={ticked.length === children.length && children.length > 0} ref={(el) => { if (el) el.indeterminate = ticked.length > 0 && ticked.length < children.length; }} onChange={(e) => toggleGroup(e.target.checked)} /> {g.label}
                  </label>
                </legend>
                {children.map((c) => (
                  <label key={c.code} className="flex items-center gap-1 ps-4">
                    <input type="checkbox" checked={included.includes(c.code)} onChange={(e) => setModules.mutate(e.target.checked ? [...included, c.code] : included.filter((x: string) => x !== c.code))} /> {c.label}
                  </label>
                ))}
              </fieldset>
            );
          })}
        </div>
      </details>
      <Problem error={save.error ?? flags.error ?? setModules.error} />
    </div>
  );
}

function Plans() {
  const { data, error } = useData<any[]>('plans', '/plans');
  const reference = useData('reference', '/reference');
  const empty = { code: '', name: '', description: '', price: '0', currency: 'USD', billingPeriod: 'MONTHLY' };
  const [form, setForm] = useState(empty);
  const create = useAct(() => op('/plans', 'POST', form));
  const all = reference.data?.modules ?? [];
  return (
    <Section title="Plans">
      <Problem error={error} />
      {reference.data && data?.map((p) => <PlanRow key={p.code} plan={p} modules={all} limits={reference.data.limits ?? []} />)}
      <form className="flex flex-wrap items-end gap-2 border-t border-line p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined); }}>
        {(['code', 'name', 'description', 'price', 'currency'] as const).map((k) => <Input key={k} label={k} required value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />)}
        <label className="text-[13px] font-medium">Billing period
          <select className="field mt-1 block" value={form.billingPeriod} onChange={(e) => setForm({ ...form, billingPeriod: e.target.value })}>{['MONTHLY', 'QUARTERLY', 'ANNUAL'].map((b) => <option key={b}>{b}</option>)}</select>
        </label>
        <button className="btn btn-primary">Add plan</button>
      </form>
      <Problem error={create.error} />
    </Section>
  );
}

function Gateways() {
  const { data, error } = useData('gateways', '/gateways');
  const update = useAct(({ code, ...body }: any) => op(`/gateways/${code}`, 'PATCH', body));
  const currencies = useAct(({ code, list }: any) => op(`/gateways/${code}/currencies`, 'PUT', { currencies: list }));
  const [country, setCountry] = useState({ code: '', gatewayCode: '' });
  const setDefault = useAct(() => op(`/gateway-countries/${country.code}`, 'PUT', { gatewayCode: country.gatewayCode }));
  const clear = useAct((code: string) => op(`/gateway-countries/${code}`, 'DELETE'));
  const [form, setForm] = useState({ code: '', displayName: '', adapter: '' });
  const create = useAct(() => op('/gateways', 'POST', form));
  return (
    <Section title="Payment gateways">
      <p className="px-4 pt-3 text-[13px] text-ink-2">Keys are read from environment variables only and are never stored or shown here. A gateway without its keys shows what is missing.</p>
      <Problem error={error ?? update.error ?? currencies.error ?? setDefault.error ?? clear.error ?? create.error} />
      <table className="fin-table">
        <thead><tr><th>Gateway</th><th>Adapter</th><th>Mode</th><th>Keys</th><th>Currencies</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {data?.gateways.map((g: any) => (
            <tr key={g.code}>
              <td>{g.display_name}{g.is_default && ' (default)'}{!g.is_enabled && ' (off)'}</td><td>{g.adapter}</td>
              <td className={g.mode === 'LIVE' ? 'font-medium' : 'text-warning'}>{g.mode === 'LIVE' ? 'Live' : 'Test'}</td>
              <td>{g.configured ? 'Configured' : `Not configured: ${g.problem}`}</td>
              <td><input aria-label={`Currencies for ${g.display_name}`} className="field w-40" defaultValue={g.currencies.join(',')} onBlur={(e) => currencies.mutate({ code: g.code, list: e.target.value.split(',').map((c) => c.trim()).filter(Boolean) })} /></td>
              <td className="space-x-2 text-end">
                <button className="text-accent hover:underline" onClick={() => update.mutate({ code: g.code, isEnabled: !g.is_enabled })}>{g.is_enabled ? 'Switch off' : 'Switch on'}</button>
                <button className="text-accent hover:underline" onClick={() => update.mutate({ code: g.code, mode: g.mode === 'LIVE' ? 'TEST' : 'LIVE' })}>Use {g.mode === 'LIVE' ? 'test' : 'live'}</button>
                {!g.is_default && <button className="text-accent hover:underline" onClick={() => update.mutate({ code: g.code, isDefault: true })}>Make default</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-end gap-2 p-4">
        <Input label="Country code" value={country.code} onChange={(e) => setCountry({ ...country, code: e.target.value })} />
        <Input label="Default gateway" value={country.gatewayCode} onChange={(e) => setCountry({ ...country, gatewayCode: e.target.value })} />
        <button className="btn" onClick={() => setDefault.mutate(undefined)}>Set country default</button>
        <ul className="text-[13px]">{data?.countryDefaults.map((c: any) => <li key={c.country_code}>{c.country_code}: {c.gateway_code} <button className="text-accent hover:underline" onClick={() => clear.mutate(c.country_code)}>Remove</button></li>)}</ul>
      </div>
      <form className="flex flex-wrap items-end gap-2 border-t border-line p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined); }}>
        <Input label="Code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        <Input label="Display name" required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        <Input label="Adapter" required value={form.adapter} onChange={(e) => setForm({ ...form, adapter: e.target.value })} />
        <button className="btn">Add gateway</button>
      </form>
    </Section>
  );
}

function Payments() {
  const payments = useData<any[]>('payments', '/payments');
  const invoices = useData<any[]>('invoices', '/invoices');
  const requests = useData<any[]>('requests', '/change-requests');
  const decide = useAct(({ id, approve }: any) => op(`/change-requests/${id}/decide`, 'POST', { approve }));
  return (
    <>
      <Section title="Plan change requests">
        <Problem error={requests.error ?? decide.error} />
        <table className="fin-table">
          <thead><tr><th>Organisation</th><th>From</th><th>To</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {requests.data?.map((r) => (
              <tr key={r.id}><td>{r.tenant_name}</td><td>{r.from_plan}</td><td>{r.to_plan}</td><td><StatusPill code={r.status} /></td>
                <td className="space-x-2 text-end">{r.status === 'PENDING' && <>
                  <button className="text-accent hover:underline" onClick={() => decide.mutate({ id: r.id, approve: true })}>Approve</button>
                  <button className="text-accent hover:underline" onClick={() => decide.mutate({ id: r.id, approve: false })}>Reject</button>
                </>}</td></tr>
            ))}
          </tbody>
        </table>
        <TableState query={requests} empty="No plan change requests." />
      </Section>
      <Section title="Payments">
        <Problem error={payments.error} />
        <table className="fin-table">
          <thead><tr><th>When</th><th>Tenant</th><th>Invoice</th><th>How</th><th>Mode</th><th className="text-end">Amount</th><th>Status</th><th>Reference</th></tr></thead>
          <tbody>
            {payments.data?.map((p) => (
              <tr key={p.id}><td className="tabular">{p.created_at.slice(0, 16)}</td><td>{p.tenant_name}</td><td>{p.invoice_number}</td>
                <td>{p.method === 'MANUAL' ? 'Recorded manually' : p.gateway_code}</td><td>{p.mode === 'TEST' ? 'Test' : p.mode === 'LIVE' ? 'Live' : ''}</td>
                <td className="tabular text-end">{p.amount} {p.currency}</td><td>{p.status}</td><td>{p.reference}</td></tr>
            ))}
          </tbody>
        </table>
        <TableState query={payments} empty="No payments recorded yet." />
      </Section>
      <Section title="Invoices">
        <p className="px-4 pt-3 text-[13px] text-ink-2">Record a manual payment from the tenant&apos;s page. These are the platform&apos;s own invoices and never touch a tenant&apos;s ledger.</p>
        <table className="fin-table">
          <thead><tr><th>Number</th><th>Tenant</th><th>Plan</th><th>Tax</th><th className="text-end">Total</th><th>Status</th></tr></thead>
          <tbody>{invoices.data?.map((i) => <tr key={i.id}><td className="tabular">{i.number}</td><td>{i.tenant_name}</td><td>{i.plan_code}</td><td>{i.tax_label ?? ''} {i.tax_amount}</td><td className="tabular text-end">{i.amount} {i.currency}</td><td>{i.status}</td></tr>)}</tbody>
        </table>
        <TableState query={invoices} empty="No invoices issued yet." />
      </Section>
    </>
  );
}

function Settings() {
  const settings = useData<any[]>('settings', '/settings');
  const labels = useData<any[]>('labels', '/status-labels');
  const topics = useData<any[]>('topics', '/notification-topics');
  const taxes = useData<any[]>('taxes', '/tax-rules');
  const setSetting = useAct(({ key, value }: any) => op(`/settings/${key}`, 'PATCH', { value }));
  const setLabel = useAct(({ domain, code, label }: any) => op(`/status-labels/${domain}/${code}`, 'PATCH', { label }));
  const updateTopic = useAct(({ code, ...body }: any) => op(`/notification-topics/${code}`, 'PATCH', body));
  const [topic, setTopic] = useState({ code: '', label: '', description: '' });
  const createTopic = useAct(() => op('/notification-topics', 'POST', topic));
  const [tax, setTax] = useState({ countryCode: '', label: '', ratePercent: '' });
  const createTax = useAct(() => op('/tax-rules', 'POST', { ...tax, countryCode: tax.countryCode || null }));
  const updateTax = useAct(({ id, ...body }: any) => op(`/tax-rules/${id}`, 'PATCH', body));
  return (
    <>
      <Section title="Platform settings">
        <Problem error={settings.error ?? setSetting.error} />
        <table className="fin-table">
          <thead><tr><th>Setting</th><th>Value</th><th>Meaning</th></tr></thead>
          <tbody>
            {settings.data?.map((s) => (
              <tr key={s.setting_key}><td className="tabular">{s.setting_key}</td>
                <td><input aria-label={s.setting_key} className="field w-32" defaultValue={s.value} onBlur={(e) => { if (e.target.value !== s.value) setSetting.mutate({ key: s.setting_key, value: e.target.value }); }} /></td>
                <td className="text-ink-2">{s.description}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Tax on subscription invoices">
        <Problem error={taxes.error ?? createTax.error ?? updateTax.error} />
        <table className="fin-table">
          <thead><tr><th>Country</th><th>Label</th><th>Rate %</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>
            {taxes.data?.map((t, idx) => (
              <tr key={t.id ? `${t.id}-${idx}` : `tax-${idx}`}><td>{t.country_code ?? 'All others'}</td><td>{t.label}</td><td className="tabular">{t.rate_percent}</td><td>{t.is_active ? 'Active' : 'Off'}</td>
                <td className="text-end"><button className="text-accent hover:underline" onClick={() => updateTax.mutate({ id: t.id, isActive: !t.is_active })}>{t.is_active ? 'Switch off' : 'Switch on'}</button></td></tr>
            ))}
          </tbody>
        </table>
        <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); createTax.mutate(undefined); }}>
          <Input label="Country code (blank for all)" value={tax.countryCode} onChange={(e) => setTax({ ...tax, countryCode: e.target.value })} />
          <Input label="Label" required value={tax.label} onChange={(e) => setTax({ ...tax, label: e.target.value })} />
          <Input label="Rate %" required value={tax.ratePercent} onChange={(e) => setTax({ ...tax, ratePercent: e.target.value })} />
          <button className="btn">Add rule</button>
        </form>
      </Section>
      <Section title="Notification types">
        <Problem error={topics.error ?? createTopic.error ?? updateTopic.error} />
        <table className="fin-table">
          <thead><tr><th>Code</th><th>Label</th><th>Default</th></tr></thead>
          <tbody>
            {topics.data?.map((t) => (
              <tr key={t.code}><td className="tabular">{t.code}</td>
                <td><input aria-label={`Label for ${t.code}`} className="field w-64" defaultValue={t.label} onBlur={(e) => { if (e.target.value !== t.label) updateTopic.mutate({ code: t.code, label: e.target.value }); }} /></td>
                <td><button className="text-accent hover:underline" onClick={() => updateTopic.mutate({ code: t.code, defaultOn: !t.default_on })}>{t.default_on ? 'On' : 'Off'}</button></td></tr>
            ))}
          </tbody>
        </table>
        <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); createTopic.mutate(undefined); }}>
          {(['code', 'label', 'description'] as const).map((k) => <Input key={k} label={k} required value={topic[k]} onChange={(e) => setTopic({ ...topic, [k]: e.target.value })} />)}
          <button className="btn">Add type</button>
        </form>
      </Section>
      <Section title="Statuses shown to users">
        <Problem error={labels.error ?? setLabel.error} />
        <table className="fin-table">
          <thead><tr><th>Domain</th><th>Code</th><th>Label</th></tr></thead>
          <tbody>
            {labels.data?.map((l) => (
              <tr key={`${l.domain}-${l.code}`}><td>{l.domain}</td><td className="tabular">{l.code}</td>
                <td><input aria-label={`Label for ${l.domain} ${l.code}`} className="field w-56" defaultValue={l.label} onBlur={(e) => { if (e.target.value !== l.label) setLabel.mutate({ domain: l.domain, code: l.code, label: e.target.value }); }} /></td></tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}

function Audit() {
  const { data, error } = useData<any[]>('audit', '/audit?limit=200');
  return (
    <Section title="Platform audit log">
      <Problem error={error} />
      <table className="fin-table">
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Subject</th><th>Detail</th></tr></thead>
        <tbody>{data?.map((l) => <tr key={l.seq}><td className="tabular">{l.created_at.slice(0, 19)}</td><td>{l.operator_name}</td><td>{l.action}</td><td>{l.subject_type} {l.subject_id.slice(0, 8)}</td><td className="max-w-80 truncate text-ink-2">{l.detail}</td></tr>)}</tbody>
      </table>
    </Section>
  );
}

const NAV: { group: string; items: [string, string][] }[] = [
  { group: 'Overview', items: [['dashboard', 'Dashboard'], ['monitoring', 'System monitoring'], ['observability', 'Distributed Observability']] },
  { group: 'Customers', items: [['tenants', 'Tenants'], ['impersonation', 'Support Impersonation'], ['support', 'Support requests'], ['enquiries', 'Website enquiries'], ['announcements', 'Announcements']] },
  { group: 'Subscriptions & Billing', items: [['plans', 'Plans'], ['entitlements', 'Modules & add-ons'], ['usage', 'Usage metering'], ['tokens_billing', 'AI Tokens & Proration'], ['payments', 'Payments & invoices'], ['gateways', 'Payment gateways']] },
  { group: 'AI Infrastructure (PIP)', items: [['ai_pip', 'FinAI-PIP Intelligence']] },
  { group: 'Communications', items: [['email_delivery', 'Email & Invitations']] },
  { group: 'Global configuration', items: [['masters', 'Masters'], ['tax_forms', 'Statutory tax forms'], ['roles', 'Roles & permissions'], ['settings', 'Platform settings']] },
  { group: 'Governance & Compliance', items: [['compliance', 'Compliance & GDPR'], ['security', 'Security & operators'], ['audit', 'Audit log']] },
];

/** The Super Admin area each screen reads; the API enforces the same areas, so hiding a screen is only a convenience. */
const SCREEN_AREA: Record<string, string> = {
  dashboard: 'overview', monitoring: 'overview', observability: 'overview',
  tenants: 'tenants', impersonation: 'support', support: 'support', enquiries: 'support', announcements: 'support',
  plans: 'plans', entitlements: 'plans', usage: 'plans', tokens_billing: 'billing', payments: 'billing', gateways: 'billing',
  masters: 'configuration', tax_forms: 'configuration', roles: 'configuration', settings: 'configuration', email_delivery: 'configuration',
  ai_pip: 'ai_infrastructure', compliance: 'compliance', security: 'security', audit: 'security',
};

export function OperatorConsole() {
  const me = useQuery<any>({ queryKey: ['op', 'me'], queryFn: () => op('/auth/me'), retry: false });
  const areas: Record<string, boolean> = me.data?.areas ?? {};
  const plans = useQuery<any[]>({ queryKey: ['op', 'plans'], queryFn: () => op('/plans'), retry: false, enabled: Boolean(me.data) && 'plans' in areas });
  const client = useQueryClient();
  const [chosen, setTab] = useState<string | null>(null);
  const nav = NAV.map(({ group, items }) => ({ group, items: items.filter(([key]) => SCREEN_AREA[key] in areas) })).filter((g) => g.items.length);
  const tab = chosen ?? nav[0]?.items[0]?.[0] ?? 'none';
  const signOut = async () => {
    await op('/auth/logout', 'POST', {});
    client.clear();
    window.location.reload();
  };
  if (me.isPending) return null;
  if (me.error) return <SignIn onDone={() => client.invalidateQueries({ queryKey: ['op'] })} />;
  const screens: Record<string, ReactNode> = {
    dashboard: <Dashboard go={setTab} />,
    monitoring: <Monitoring />,
    observability: <EnterpriseObservability />,
    tenants: <Tenants />,
    impersonation: <SupportImpersonation />,
    support: <Support />,
    enquiries: <WebsiteEnquiries />,
    announcements: <Announcements plans={plans.data ?? []} />,
    plans: <Plans />,
    entitlements: <EntitlementRegistry />,
    usage: <PlatformUsage />,
    tokens_billing: <TokensAndBilling />,
    payments: <Payments />,
    gateways: <Gateways />,
    masters: <Masters />,
    tax_forms: <TaxForms />,
    roles: <RoleMatrix />,
    settings: <Settings />,
    ai_pip: <AIInfrastructure />,
    email_delivery: <EmailAndDelivery />,
    compliance: <ComplianceGovernance />,
    security: <Security selfEmail={me.data.email} canManageOperators={areas.operators === true} />,
    audit: <Audit />,
    none: <p className="text-[13px] text-ink-2">Your Super Admin role has no screens. Ask a Super Admin to change it.</p>,
  };
  return (
    <div className="flex min-h-screen bg-canvas max-lg:flex-col">
      <aside className="border-e border-navy/60 bg-navy-dark text-white p-3.5 lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:overflow-y-auto">
        <div className="flex items-center gap-2.5 px-2 py-2 mb-3 border-b border-white/10">
          <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white shadow-xs">F</span>
          <div>
            <p className="text-[14px] font-bold tracking-tight text-white leading-tight">FinanceAI</p>
            <p className="text-[10.5px] font-medium text-slate-400">Super Admin Console</p>
          </div>
        </div>
        <nav aria-label="Super Admin" className="mt-2 space-y-3 max-lg:flex max-lg:flex-wrap max-lg:gap-1 max-lg:space-y-0">
          {nav.map(({ group, items }) => (
            <div key={group} className="lg:mb-3">
              <p className="px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 max-lg:hidden">{group}</p>
              <div className="space-y-0.5 max-lg:flex max-lg:flex-wrap max-lg:gap-1 max-lg:space-y-0">
                {items.map(([key, label]) => (
                  <button
                    key={key}
                    aria-current={tab === key ? 'page' : undefined}
                    onClick={() => setTab(key)}
                    className={`block w-full rounded-lg px-2.5 py-1.5 text-start text-[13px] transition-colors max-lg:w-auto ${
                      tab === key
                        ? 'bg-accent font-semibold text-white shadow-xs'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3 text-[13px] shadow-2xs">
          <div className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[12px] font-medium text-slate-600">Platform Control Center · Isolated from Company Ledgers</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/accounts/overview"
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[12px] font-medium text-slate-700 hover:bg-slate-100 hover:text-blue-600 transition"
              title="Open Customer Finance Workspace"
            >
              <LayoutDashboard size={13} className="text-slate-500" />
              <span>Return to Workspace</span>
              <ArrowUpRight size={12} className="text-slate-400" />
            </Link>
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-white">
                {me.data.name?.slice(0, 2).toUpperCase()}
              </span>
              <span className="font-semibold text-slate-900">{me.data.name}</span>
              <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {me.data.roleLabel ?? me.data.role}
              </span>
            </div>
            <button className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-50 hover:text-rose-600 transition" onClick={signOut}>
              Sign out
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-[1360px] p-4 md:p-6">{screens[tab]}</main>
      </div>
    </div>
  );
}
