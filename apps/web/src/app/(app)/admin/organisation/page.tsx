'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Card, ErrorState, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const blank = { name: '', legal_name: '', registration_number: '', address: '', contact_email: '', default_locale: 'en', default_time_zone: 'UTC', billing_country: '', mfa_required: false, upload_approval_required: false };

function Invitations() {
  const { roles, can, entities } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['invitations'], enabled: can('users.manage'), queryFn: () => api('/security/invitations') });
  // where: '' is the whole organisation, otherwise the one company the role is for.
  const [form, setForm] = useState({ email: '', name: '', role: roles[0]?.code ?? '', where: '' });
  const [link, setLink] = useState<string | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['invitations'] });
  const roleName = (code: string) => roles.find((r) => r.code === code)?.name ?? code;
  const describe = (i: any) => [
    ...(i.roles ? i.roles.split(',').map(roleName) : []),
    ...(i.company_roles ? JSON.parse(i.company_roles).map((c: any) => `${roleName(c.roleCode)} in ${entities.find((e) => e.id === c.entityId)?.name ?? 'another company'}`) : []),
  ].join(', ');
  const invite = useMutation({
    mutationFn: () => api('/security/invitations', {
      method: 'POST',
      body: form.where
        ? { email: form.email, name: form.name, roles: [], companyRoles: [{ entityId: form.where, roleCode: form.role }] }
        : { email: form.email, name: form.name, roles: [form.role] },
    }),
    onSuccess: (r) => { setLink(`${window.location.origin}${r.link}`); setForm({ ...form, email: '', name: '' }); refresh(); },
  });
  const revoke = useMutation({ mutationFn: (id: string) => api(`/security/invitations/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  if (!can('users.manage')) return null;
  return (
    <Card title="Invite a user">
      <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); invite.mutate(); }}>
        <Field label="Email"><input required type="email" className="field w-64" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Name"><input required className="field w-48" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Role">
          <select className="field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select>
        </Field>
        <Field label="Where">
          <select className="field" value={form.where} onChange={(e) => setForm({ ...form, where: e.target.value })}>
            <option value="">The whole organisation</option>
            {entities.map((en) => <option key={en.id} value={en.id}>Only {en.name}</option>)}
          </select>
        </Field>
        <button className="btn btn-primary" disabled={invite.isPending}>Create link</button>
        <FormError error={invite.error} />
      </form>
      {link && (
        <div className="px-4 pb-4 text-[13px]">
          <p>Email is not connected, so send this link yourself. It works once and is shown only now.</p>
          <p className="tabular mt-1 break-all rounded-card bg-subtle p-2">{link}</p>
        </div>
      )}
      {Boolean(query.data?.length) && (
        <table className="fin-table">
          <thead><tr><th>Email</th><th>Roles</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>
            {query.data!.map((i) => {
              const open = !i.accepted_at && !i.revoked_at;
              return (
                <tr key={i.id}>
                  <td>{i.email}</td><td>{describe(i)}</td><td>{i.accepted_at ? 'Accepted' : i.revoked_at ? 'Revoked' : `Expires ${i.expires_at.slice(0, 16)} UTC`}</td>
                  <td className="text-end">{open && <button className="text-accent hover:underline" onClick={() => revoke.mutate(i.id)}>Revoke</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function SingleSignOn() {
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['oidc'], queryFn: () => api('/security/oidc/providers') });
  const [form, setForm] = useState({ name: '', issuer: '', clientId: '', clientSecret: '', emailDomain: '' });
  const refresh = () => client.invalidateQueries({ queryKey: ['oidc'] });
  const create = useMutation({ mutationFn: () => api('/security/oidc/providers', { method: 'POST', body: form }), onSuccess: () => { setForm({ name: '', issuer: '', clientId: '', clientSecret: '', emailDomain: '' }); refresh(); } });
  const toggle = useMutation({ mutationFn: (p: any) => api(`/security/oidc/providers/${p.id}`, { method: 'PATCH', body: { isActive: !p.is_active } }), onSuccess: refresh });
  return (
    <Card title="Single sign-on (OIDC)">
      <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        <Field label="Name"><input required className="field w-40" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Issuer URL"><input required type="url" className="field w-64" value={form.issuer} onChange={(e) => setForm({ ...form, issuer: e.target.value })} /></Field>
        <Field label="Client ID"><input required className="field w-48" value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} /></Field>
        <Field label="Client secret" hint="Stored encrypted and never shown again"><input required type="password" autoComplete="off" className="field w-48" value={form.clientSecret} onChange={(e) => setForm({ ...form, clientSecret: e.target.value })} /></Field>
        <Field label="Email domain"><input required className="field w-40" value={form.emailDomain} onChange={(e) => setForm({ ...form, emailDomain: e.target.value })} /></Field>
        <button className="btn btn-primary" disabled={create.isPending}>Add</button>
        <FormError error={create.error} />
      </form>
      {Boolean(query.data?.length) && (
        <table className="fin-table">
          <thead><tr><th>Name</th><th>Issuer</th><th>Domain</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>
            {query.data!.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td><td className="break-all">{p.issuer}</td><td>{p.email_domain}</td><td>{p.is_active ? 'Active' : 'Inactive'}</td>
                <td className="text-end"><button className="text-accent hover:underline" onClick={() => toggle.mutate(p)}>{p.is_active ? 'Deactivate' : 'Activate'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default function OrganisationPage() {
  const { jurisdictions } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any>({ queryKey: ['org-settings'], queryFn: () => api('/org/settings') });
  const [form, setForm] = useState(blank);
  useEffect(() => { if (query.data) setForm({ ...blank, ...Object.fromEntries(Object.entries(query.data).map(([k, v]) => [k, v ?? ''])) }); }, [query.data]);
  const save = useMutation({
    mutationFn: () => api('/org/settings', {
      method: 'PATCH',
      body: {
        name: form.name, legalName: form.legal_name || null, registrationNumber: form.registration_number || null, address: form.address || null, contactEmail: form.contact_email || null,
        defaultLocale: form.default_locale, defaultTimeZone: form.default_time_zone, billingCountry: form.billing_country || null, mfaRequired: Boolean(form.mfa_required), uploadApprovalRequired: Boolean(form.upload_approval_required),
      },
    }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['org-settings'] }),
  });
  const text = (key: keyof typeof blank, label: string, className = 'w-64') => (
    <Field label={label}><input className={`field ${className}`} value={String(form[key])} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></Field>
  );
  if (query.isPending) return <Skeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  return (
    <>
      <PageHeader title="Organisation Settings" description="Details and security rules for the whole organisation." />
      <div className="grid gap-4">
        <Card title="Details">
          <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            {text('name', 'Name')}{text('legal_name', 'Legal name')}{text('registration_number', 'Registration number', 'w-48')}{text('address', 'Address', 'w-96')}
            {text('contact_email', 'Contact email')}{text('default_locale', 'Default locale', 'w-28')}{text('default_time_zone', 'Default time zone', 'w-48')}
            <Field label="Billing country">
              <select className="field" value={form.billing_country} onChange={(e) => setForm({ ...form, billing_country: e.target.value })}>
                <option value="">Same as first entity</option>{jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}
              </select>
            </Field>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={Boolean(form.mfa_required)} onChange={(e) => setForm({ ...form, mfa_required: e.target.checked })} /> Require two-step verification for everyone</label>
            <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-0.5" checked={Boolean(form.upload_approval_required)} onChange={(e) => setForm({ ...form, upload_approval_required: e.target.checked })} /> <span>Uploaded statements need a second person&apos;s approval before they post<span className="block text-[12px] text-ink-2">Off: Analyse posts the figures straight away. Journals entered by hand always need a second person.</span></span></label>
            <button className="btn btn-primary" disabled={save.isPending}>Save</button>
            <FormError error={save.error} />
          </form>
        </Card>
        <Invitations />
        <SingleSignOn />
      </div>
    </>
  );
}
