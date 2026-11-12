'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, Check, CheckCircle2, Loader2, ShieldAlert, Trash2, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import { ConfirmDialog, Drawer, Field, FormError } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export interface CompanyOptions {
  statuses: { code: string; label: string; description: string; allows_postings: boolean; is_default_listed: boolean }[];
  types: { code: string; label: string }[];
  industries: { code: string; label: string }[];
}

export function useCompanyOptions() {
  return useQuery<CompanyOptions>({ queryKey: ['company-options'], queryFn: () => api('/companies/options'), staleTime: 300_000 });
}

const monthName = (month: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, month - 1, 1)));

/** Every IANA time zone the browser knows, for the company's time zone. */
const timeZones = (): string[] => {
  try { return (Intl as any).supportedValuesOf('timeZone'); } catch { return ['UTC']; }
};

/** Refreshes every view that lists or summarises companies after a change to one. */
export function useRefreshCompanies() {
  const client = useQueryClient();
  return () => Promise.all([
    client.invalidateQueries({ queryKey: ['context'] }),
    client.invalidateQueries({ queryKey: ['clients'] }),
    client.invalidateQueries({ queryKey: ['company'] }),
  ]);
}

type Profile = {
  name: string; legalName: string; registrationNumber: string; companyTypeCode: string; industryCode: string;
  addressLine: string; city: string; postalCode: string; contactEmail: string; contactPhone: string; timeZone: string;
};

function ProfileFields({ form, set, options }: { form: Profile; set: (key: keyof Profile) => (e: { target: { value: string } }) => void; options?: CompanyOptions }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Company name"><input required maxLength={160} className="field w-full" value={form.name} onChange={set('name')} /></Field></div>
      <div className="sm:col-span-2"><Field label="Legal name" hint="As registered, if different."><input maxLength={200} className="field w-full" value={form.legalName} onChange={set('legalName')} /></Field></div>
      <Field label="Registration number" hint="Unique per country in your organisation."><input maxLength={64} className="field w-full" value={form.registrationNumber} onChange={set('registrationNumber')} /></Field>
      <Field label="Company type">
        <select className="field w-full" value={form.companyTypeCode} onChange={set('companyTypeCode')}>
          <option value="">Not set</option>{options?.types.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
        </select>
      </Field>
      <Field label="Industry">
        <select className="field w-full" value={form.industryCode} onChange={set('industryCode')}>
          <option value="">Not set</option>{options?.industries.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
        </select>
      </Field>
      <Field label="Time zone">
        <select className="field w-full" value={form.timeZone} onChange={set('timeZone')}>
          <option value="">Organisation default</option>{timeZones().map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
      </Field>
    </div>
  );
}

function ContactFields({ form, set }: { form: Profile; set: (key: keyof Profile) => (e: { target: { value: string } }) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Address"><input maxLength={255} className="field w-full" value={form.addressLine} onChange={set('addressLine')} /></Field></div>
      <Field label="City"><input maxLength={96} className="field w-full" value={form.city} onChange={set('city')} /></Field>
      <Field label="Postal code"><input maxLength={24} className="field w-full" value={form.postalCode} onChange={set('postalCode')} /></Field>
      <Field label="Finance contact email"><input type="email" maxLength={190} className="field w-full" value={form.contactEmail} onChange={set('contactEmail')} /></Field>
      <Field label="Phone"><input maxLength={40} className="field w-full" value={form.contactPhone} onChange={set('contactPhone')} /></Field>
    </div>
  );
}

const emptyProfile: Profile = { name: '', legalName: '', registrationNumber: '', companyTypeCode: '', industryCode: '', addressLine: '', city: '', postalCode: '', contactEmail: '', contactPhone: '', timeZone: '' };

const STEPS = ['Company information', 'Country and financial settings', 'Organisation and access', 'Financial data', 'Review and create'];

/** The five-step Add Company wizard. Creates through POST /entities, the one company create path. */
export function CompanyWizard({ onClose }: { onClose: () => void }) {
  const { jurisdictions, standards, currencies, roles, user, tenant, can, setEntityId, modules } = useWorkspace();
  const options = useCompanyOptions().data;
  const refresh = useRefreshCompanies();
  const router = useRouter();
  const canManageUsers = can('users.manage');
  const people = useQuery<any[]>({ queryKey: ['users'], queryFn: () => api('/users'), enabled: canManageUsers });
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<Profile & { jurisdictionCode: string; functionalCurrency: string; standardCode: string; fiscalYearStartMonth: string }>({
    ...emptyProfile, jurisdictionCode: '', functionalCurrency: '', standardCode: '', fiscalYearStartMonth: '1',
  });
  const [access, setAccess] = useState<Record<string, string>>({});
  const [start, setStart] = useState<'EMPTY' | 'TRIAL_BALANCE' | 'STATEMENTS' | 'CONNECT'>('EMPTY');
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const restricted = (people.data ?? []).filter((p) => p.is_active && !p.all_entities);
  const route = (code: string) => modules.find((m) => m.code === code)?.route ?? null;
  const destinations = {
    EMPTY: { label: 'Start with empty books', detail: 'Post journals and documents as you go.', route: route('accounting-overview') ?? '/workspace/overview' },
    TRIAL_BALANCE: { label: 'Import a trial balance', detail: 'Excel or CSV, mapped to your chart of accounts.', route: route('data-imports') },
    STATEMENTS: { label: 'Upload financial statements', detail: 'Profit and loss, balance sheet and cash flow.', route: route('statement-upload') },
    CONNECT: { label: 'Connect accounting software', detail: 'Zoho Books, Tally, SAP, QuickBooks Online, Xero and more.', route: route('sync-overview') },
  } as const;

  const create = useMutation({
    mutationFn: () => {
      const chosen = Object.entries(access).filter(([, v]) => v);
      return api<{ id: string }>('/entities', {
        method: 'POST',
        body: {
          ...form, fiscalYearStartMonth: Number(form.fiscalYearStartMonth),
          userIds: chosen.map(([id]) => id),
          companyRoles: chosen.filter(([, v]) => v !== 'ACCESS').map(([userId, roleCode]) => ({ userId, roleCode })),
        },
      });
    },
    onSuccess: async ({ id }) => {
      await refresh();
      setEntityId(id);
      onClose();
      const next = destinations[start].route;
      router.push(next ?? `/workspace/clients/${id}`);
    },
  });

  const valid = [
    form.name.trim().length > 0,
    Boolean(form.jurisdictionCode && form.functionalCurrency && form.standardCode && form.fiscalYearStartMonth),
    true, true, true,
  ];
  const label = (list: { code: string; name?: string; label?: string }[], code: string) => list.find((x) => x.code === code)?.name ?? list.find((x) => x.code === code)?.label ?? '—';

  return (
    <Drawer title="Add company" onClose={onClose}>
      <ol className="mb-5 grid grid-cols-5 gap-1" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="min-w-0">
            <span className={`block h-1 rounded-full ${i <= step ? 'bg-accent' : 'bg-subtle'}`} />
            <span className={`mt-1 block truncate text-[11px] ${i === step ? 'font-semibold text-ink' : 'text-ink-2'}`} title={s}>{i + 1}. {s}</span>
          </li>
        ))}
      </ol>
      <form onSubmit={(e) => { e.preventDefault(); if (step < 4 && valid[step]) setStep(step + 1); else if (step === 4) create.mutate(); }} className="space-y-4">
        {step === 0 && <ProfileFields form={form} set={set} options={options} />}
        {step === 1 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Country">
              <select required className="field w-full" value={form.jurisdictionCode} onChange={set('jurisdictionCode')}>
                <option value="">Select</option>{jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}
              </select>
            </Field>
            <Field label="Functional currency" hint="Fixed once the company has journals.">
              <select required className="field w-full" value={form.functionalCurrency} onChange={set('functionalCurrency')}>
                <option value="">Select</option>{currencies.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
              </select>
            </Field>
            <Field label="Accounting framework">
              <select required className="field w-full" value={form.standardCode} onChange={set('standardCode')}>
                <option value="">Select</option>{standards.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Financial year starts" hint="This year's monthly periods are created for you.">
              <select className="field w-full" value={form.fiscalYearStartMonth} onChange={set('fiscalYearStartMonth')}>
                {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthName(i + 1, user.locale)}</option>)}
              </select>
            </Field>
            <div className="sm:col-span-2"><ContactFields form={form} set={set} /></div>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-3 text-[13px]">
            <p className="rounded-[10px] bg-canvas p-3 text-ink-2">
              The company joins <b className="text-ink">{tenant.name}</b> as a legal entity. People with access to every company see it at once;
              choose below who else should have access, and any role they hold in this company only.
            </p>
            {!canManageUsers ? <p className="text-ink-2">You can give people access later under Users & Permissions.</p>
              : people.isLoading ? <p className="text-ink-2">Loading people…</p>
                : !restricted.length ? <p className="text-ink-2">Everyone in the organisation already has access to every company.</p> : (
                  <table className="fin-table">
                    <thead><tr><th>Person</th><th>Access in this company</th></tr></thead>
                    <tbody>{restricted.map((p) => (
                      <tr key={p.id}>
                        <td>{p.name}<span className="block text-[12px] text-ink-2">{p.email}</span></td>
                        <td>
                          <select aria-label={`Access for ${p.name}`} className="field w-full" value={access[p.id] ?? ''} onChange={(e) => setAccess({ ...access, [p.id]: e.target.value })}>
                            <option value="">No access</option>
                            <option value="ACCESS">Access with their organisation roles</option>
                            {roles.map((r) => <option key={r.code} value={r.code}>Access as {r.name}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}</tbody>
                  </table>
                )}
          </div>
        )}
        {step === 3 && (
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13px] text-ink-2">Where the company's figures will come from. You go there once the company is created.</legend>
            {(Object.keys(destinations) as (keyof typeof destinations)[]).filter((k) => destinations[k].route).map((k) => (
              <label key={k} className={`flex cursor-pointer items-start gap-3 rounded-[10px] border p-3 ${start === k ? 'border-accent bg-accent-soft' : 'border-line'}`}>
                <input type="radio" name="start" className="mt-1" checked={start === k} onChange={() => setStart(k)} />
                <span><span className="block text-[13px] font-semibold">{destinations[k].label}</span><span className="block text-[12px] text-ink-2">{destinations[k].detail}</span></span>
              </label>
            ))}
          </fieldset>
        )}
        {step === 4 && (
          <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-4 gap-y-1.5 rounded-[10px] border border-line p-3 text-[13px]">
            {([
              ['Company name', form.name], ['Legal name', form.legalName || '—'], ['Registration number', form.registrationNumber || '—'],
              ['Company type', form.companyTypeCode ? label(options?.types ?? [], form.companyTypeCode) : '—'],
              ['Industry', form.industryCode ? label(options?.industries ?? [], form.industryCode) : '—'],
              ['Country', label(jurisdictions, form.jurisdictionCode)], ['Functional currency', form.functionalCurrency],
              ['Accounting framework', label(standards, form.standardCode)], ['Financial year starts', monthName(Number(form.fiscalYearStartMonth), user.locale)],
              ['Time zone', form.timeZone || 'Organisation default'], ['People given access', String(Object.values(access).filter(Boolean).length)],
              ['Figures from', destinations[start].label],
            ] as [string, string][]).map(([k, v]) => <Fragment key={k}><dt className="text-ink-2">{k}</dt><dd className="font-medium">{v}</dd></Fragment>)}
          </dl>
        )}
        <FormError error={create.error} />
        <div className="flex justify-between gap-2 border-t border-line pt-4">
          <button type="button" className="btn" onClick={() => (step ? setStep(step - 1) : onClose())}>{step ? 'Back' : 'Cancel'}</button>
          {step < 4
            ? <button type="submit" className="btn btn-primary" disabled={!valid[step]}>Continue</button>
            : <button type="submit" className="btn btn-primary" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create company'}</button>}
        </div>
      </form>
    </Drawer>
  );
}

/** Edits a company through PATCH /entities/:id. The functional currency is offered only while the company has no journals. */
export function CompanyEditDrawer({ company, hasJournals, onClose }: { company: any; hasJournals: boolean; onClose: () => void }) {
  const { jurisdictions, standards, currencies, user } = useWorkspace();
  const options = useCompanyOptions().data;
  const refresh = useRefreshCompanies();
  const savedStart = String(company.fiscal_year_start_month ?? '');
  const [form, setForm] = useState<Profile & { jurisdictionCode: string; standardCode: string; functionalCurrency: string; fiscalYearStartMonth: string }>({
    name: company.name ?? '', legalName: company.legal_name ?? '', registrationNumber: company.registration_number ?? '',
    companyTypeCode: company.company_type_code ?? '', industryCode: company.industry_code ?? '', addressLine: company.address_line ?? '',
    city: company.city ?? '', postalCode: company.postal_code ?? '', contactEmail: company.contact_email ?? '', contactPhone: company.contact_phone ?? '',
    timeZone: company.time_zone ?? '', jurisdictionCode: company.jurisdiction_code, standardCode: company.standard_code ?? '', functionalCurrency: company.functional_currency,
    fiscalYearStartMonth: savedStart,
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => {
      const { functionalCurrency, fiscalYearStartMonth, ...rest } = form;
      // Sent only when changed: the server refuses a new financial year once a period is closed.
      const year = fiscalYearStartMonth && fiscalYearStartMonth !== savedStart ? { fiscalYearStartMonth: Number(fiscalYearStartMonth) } : {};
      return api(`/entities/${company.id}`, { method: 'PATCH', body: { ...rest, ...year, ...(hasJournals ? {} : { functionalCurrency }) } });
    },
    onSuccess: async () => { await refresh(); onClose(); },
  });
  return (
    <Drawer title={`Edit ${company.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
        <ProfileFields form={form} set={set} options={options} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Country">
            <select required className="field w-full" value={form.jurisdictionCode} onChange={set('jurisdictionCode')}>
              {jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}
            </select>
          </Field>
          <Field label="Accounting framework">
            <select required className="field w-full" value={form.standardCode} onChange={set('standardCode')}>
              {standards.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Functional currency" hint={hasJournals ? 'Fixed: the company has journals recorded in it.' : 'Can change until the first journal.'}>
            <select disabled={hasJournals} className="field w-full" value={form.functionalCurrency} onChange={set('functionalCurrency')}>
              {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
            </select>
          </Field>
          {savedStart && (
            <Field label="Financial year starts" hint="Can change until a period is closed. Year-to-date figures and uploaded statements follow it.">
              <select className="field w-full" value={form.fiscalYearStartMonth} onChange={set('fiscalYearStartMonth')}>
                {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthName(i + 1, user.locale)}</option>)}
              </select>
            </Field>
          )}
        </div>
        <ContactFields form={form} set={set} />
        <p className="text-[12px] text-ink-2">Changing settings never changes recorded transactions.</p>
        <FormError error={save.error} />
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
    </Drawer>
  );
}

export function ArchiveDialog({ company, onClose }: { company: { id: string; name: string; status_code: string }; onClose: () => void }) {
  const refresh = useRefreshCompanies();
  const archiving = company.status_code !== 'ARCHIVED';
  const act = useMutation({
    mutationFn: (reason: string) => api(`/companies/${company.id}/${archiving ? 'archive' : 'restore'}`, { method: 'POST', body: archiving ? { reason } : {} }),
    onSuccess: async () => { await refresh(); onClose(); },
  });
  return (
    <ConfirmDialog
      title={archiving ? `Archive ${company.name}?` : `Restore ${company.name}?`}
      confirmLabel={archiving ? 'Archive company' : 'Restore company'}
      reasonLabel={archiving ? 'Reason' : undefined}
      pending={act.isPending} error={act.error} onCancel={onClose} onConfirm={(reason) => act.mutate(reason)}
    >
      {archiving
        ? 'The company stops taking new journals, documents and payments. Its books, reports and history stay readable, and an administrator can restore it at any time. Nothing is deleted.'
        : 'The company takes transactions again and returns to the default company list.'}
    </ConfirmDialog>
  );
}

/** Removes everything the browser holds about a deleted company, once the server has confirmed the deletion. */
function useForgetCompany() {
  const client = useQueryClient();
  return async (id: string) => {
    try {
      if (window.localStorage.getItem('workspace.entity') === id) window.localStorage.removeItem('workspace.entity');
      window.localStorage.removeItem(`workspace.period.${id}`);
      for (const key of Object.keys(window.sessionStorage)) if (key.includes(id)) window.sessionStorage.removeItem(key);
    } catch { /* storage unavailable */ }
    // Every cached answer may hold the company's figures, so all are dropped; the caller then reloads the page so no
    // component keeps the company in memory.
    await client.cancelQueries();
    client.clear();
  };
}

function ImpactList({ impact }: { impact: any }) {
  return (
    <div className="max-h-64 overflow-y-auto rounded-[10px] border border-line">
      <table className="fin-table">
        <thead><tr><th>Records</th><th className="num">Count</th></tr></thead>
        <tbody>
          {impact.categories.map((c: any) => (
            <tr key={c.code} title={c.tables.map((t: any) => `${t.label}: ${t.count}`).join('\n')}>
              <td>{c.label}<span className="block text-[11px] text-ink-2">{c.tables.slice(0, 3).map((t: any) => t.label).join(', ')}{c.tables.length > 3 ? ` and ${c.tables.length - 3} more` : ''}</span></td>
              <td className="num font-semibold">{c.count.toLocaleString()}</td>
            </tr>
          ))}
          <tr className="subtotal"><td>Total records</td><td className="num">{impact.total.toLocaleString()}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * Permanent deletion: impact from the server, then the exact name, an acknowledgement and the person's password.
 * The browser forgets the company only after the server reports the deletion completed and verified.
 */
export function DeleteCompanyDialog({ company, onClose, onDeleted }: { company: { id: string; name: string }; onClose: () => void; onDeleted?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  const forget = useForgetCompany();
  const { user } = useWorkspace();
  const impact = useQuery<any>({ queryKey: ['deletion-impact', company.id], queryFn: () => api(`/companies/${company.id}/deletion-impact`), retry: false, gcTime: 0 });
  const [step, setStep] = useState<'review' | 'confirm' | 'progress'>('review');
  const [typed, setTyped] = useState('');
  const [ack, setAck] = useState(false);
  const [password, setPassword] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () => api<any>(`/companies/${company.id}/deletion-jobs`, { method: 'POST', body: { confirmName: typed.trim(), acknowledged: true, password } }),
    onSuccess: (job) => { setJobId(job.id); setStep('progress'); },
  });
  const job = useQuery<any>({
    queryKey: ['deletion-job', jobId], enabled: Boolean(jobId), gcTime: 0,
    queryFn: () => api(`/company-deletion-jobs/${jobId}`),
    refetchInterval: (q) => (q.state.data?.is_final ? false : 700),
  });
  const done = job.data?.status_code === 'COMPLETED';
  const failed = job.data?.is_final && !done;
  const finish = async () => {
    await forget(company.id);
    onDeleted?.();
    // A full load, not a client-side navigation: the selector, workspace context and every screen start from the server.
    window.location.replace('/workspace/clients');
  };
  const blockers: any[] = (start.error instanceof ApiError && start.error.body?.blockers) || impact.data?.blockers || [];
  // Spaces around the name are ignored; the name itself must match exactly.
  const nameMatches = typed.trim() === company.name;
  const ready = nameMatches && ack && password.length > 0;

  let body: ReactNode;
  if (impact.error) body = <p role="alert" className="text-[13px] text-negative">{(impact.error as Error).message}</p>;
  else if (!impact.data) body = <p className="flex items-center gap-2 text-[13px] text-ink-2"><Loader2 size={15} className="animate-spin" aria-hidden /> Counting every record that belongs to the company…</p>;
  else if (step === 'review') {
    body = (
      <div className="space-y-3 text-[13px]">
        <div className="rounded-[10px] bg-canvas p-3">
          <p className="font-semibold">{impact.data.company.name}</p>
          <p className="text-ink-2">{[impact.data.company.legal_name, impact.data.company.registration_number, impact.data.company.jurisdiction_code, impact.data.company.functional_currency].filter(Boolean).join(' · ')}</p>
        </div>
        <ImpactList impact={impact.data} />
        {impact.data.references_cleared.length > 0 && (
          <p className="text-ink-2">Links cleared on shared records: {impact.data.references_cleared.map((r: any) => `${r.label} (${r.count})`).join(', ')}.</p>
        )}
        <details className="rounded-[10px] border border-line p-3">
          <summary className="cursor-pointer font-medium">What is kept</summary>
          <ul className="mt-2 space-y-1.5 text-ink-2">
            {[...impact.data.kept, ...impact.data.retained].map((k: any) => <li key={k.label}><b className="text-ink">{k.label}{k.count !== null ? ` (${k.count})` : ''}.</b> {k.reason}</li>)}
            <li>{impact.data.file_storage}</li>
          </ul>
        </details>
        {blockers.length > 0 ? (
          <div role="alert" className="rounded-[10px] border border-negative/30 bg-negative-soft p-3 text-negative">
            <p className="flex items-center gap-2 font-semibold"><ShieldAlert size={15} aria-hidden /> The company cannot be deleted yet</p>
            <ul className="mt-1.5 list-disc space-y-1 ps-5">{blockers.map((b, i) => <li key={i}>{b.message}{b.count ? ` (${b.count})` : ''}</li>)}</ul>
          </div>
        ) : impact.data.active_job ? (
          <p className="rounded-[10px] bg-warning-soft p-3 text-warning">A deletion of this company is already in progress.</p>
        ) : (
          <p className="flex gap-2 rounded-[10px] border border-negative/30 bg-negative-soft p-3 text-negative"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />Permanent deletion cannot be undone. Every record above is removed from the database.</p>
        )}
      </div>
    );
  } else if (step === 'confirm') {
    body = (
      <div className="space-y-3 text-[13px]">
        <Field label={`Type ${company.name} to confirm`}>
          {/* Not a username: the name and data attributes keep browsers and password managers from filling it. */}
          <input
            autoFocus className="field w-full" name="confirm-company-name" value={typed} onChange={(e) => setTyped(e.target.value)}
            aria-invalid={typed.length > 0 && !nameMatches} autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" spellCheck={false}
          />
          {typed.length > 0 && !nameMatches && <p className="mt-1 text-[12px] text-negative">This must read {company.name} exactly.</p>}
        </Field>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>I understand that {impact.data.total.toLocaleString()} records of {company.name} will be permanently deleted and cannot be recovered.</span>
        </label>
        {/* The password belongs to this account. Saying so in a username field (browsers read it even when hidden) stops
            the browser putting the saved email into the confirmation box above. */}
        <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden aria-hidden="true" />
        <Field label="Your password" hint="Deleting a company needs you to sign in again.">
          <input type="password" className="field w-full" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </Field>
        <FormError error={start.error} />
      </div>
    );
  } else {
    const p = job.data?.progress_percent ?? 0;
    body = (
      <div className="space-y-3 text-[13px]" aria-live="polite">
        <div className="flex items-center gap-2 font-medium">
          {done ? <CheckCircle2 size={17} className="text-positive" aria-hidden /> : failed ? <XCircle size={17} className="text-negative" aria-hidden /> : <Loader2 size={17} className="animate-spin text-accent" aria-hidden />}
          {job.data ? `${job.data.status_label}: ${job.data.stage ?? ''}` : 'Starting…'}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full ${failed ? 'bg-negative' : 'bg-accent'} transition-all`} style={{ width: `${p}%` }} />
        </div>
        {done && job.data.report && (
          <div className="rounded-[10px] border border-positive/30 bg-positive-soft p-3 text-positive">
            <p className="font-semibold">{job.data.report.total.toLocaleString()} records in {job.data.report.tables} tables deleted and verified.</p>
            <p className="mt-1 text-[12px]">No record anywhere still refers to the company. AI index: {job.data.report.ai_index?.status === 'cleared' ? 'cleared.' : job.data.report.ai_index?.detail ?? 'not reached.'}</p>
          </div>
        )}
        {failed && <p role="alert" className="rounded-[10px] bg-negative-soft p-3 text-negative">{job.data.error} Nothing was deleted. You can retry from the company's Security & Access tab.</p>}
      </div>
    );
  }

  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); if (step !== 'progress' || job.data?.is_final) (done ? finish() : onClose()); }}
      className="m-auto w-full max-w-lg rounded-card border border-line bg-surface p-0 text-ink">
      <div className="flex items-center gap-2.5 border-b border-line px-5 py-3.5">
        <span className="flex size-8 items-center justify-center rounded-[9px] bg-negative-soft text-negative"><Trash2 size={16} aria-hidden /></span>
        <div>
          <h2 className="text-[15px] font-semibold">Permanently delete {company.name}</h2>
          <p className="text-[12px] text-ink-2">{step === 'review' ? 'Step 1 of 2: review what is deleted' : step === 'confirm' ? 'Step 2 of 2: confirm and authorise' : 'Deleting'}</p>
        </div>
      </div>
      <div className="max-h-[70vh] overflow-y-auto p-5">{body}</div>
      <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
        {step === 'review' && <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-danger" disabled={!impact.data?.can_delete} onClick={() => setStep('confirm')}>Continue</button>
        </>}
        {step === 'confirm' && <>
          <button className="btn" onClick={() => setStep('review')} disabled={start.isPending}>Review deletion impact</button>
          <button className="btn border-negative bg-negative text-white hover:bg-negative/90" disabled={!ready || start.isPending} onClick={() => start.mutate()}>
            {start.isPending ? 'Starting…' : 'Permanently delete company'}
          </button>
        </>}
        {step === 'progress' && (done
          ? <button className="btn btn-primary" onClick={finish}><Check size={15} aria-hidden /> Done</button>
          : <button className="btn" onClick={onClose} disabled={!job.data?.is_final}>Close</button>)}
      </div>
    </dialog>
  );
}

export function CompanyAvatar({ name, archived = false, size = 'md' }: { name: string; archived?: boolean; size?: 'md' | 'lg' }) {
  const initials = name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || <Building2 size={16} />;
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-[10px] font-bold ${size === 'lg' ? 'size-14 text-[18px]' : 'size-10 text-[14px]'} ${archived ? 'bg-subtle text-ink-2' : 'bg-navy text-white'}`}>
      {initials}
    </span>
  );
}
