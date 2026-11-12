'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Card, ErrorState, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="mt-3 rounded-card border border-line p-3">
      <p className="text-[13px] font-medium">Save these recovery codes now. They will not be shown again, and each works once.</p>
      <ul className="tabular mt-2 grid grid-cols-2 gap-1 text-[13px]">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
    </div>
  );
}

function TwoStep({ mfa, refresh }: { mfa: { enabled: boolean; recoveryCodesLeft: number }; refresh: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const enrol = useMutation({ mutationFn: () => api('/security/mfa/enrol', { method: 'POST', body: {} }), onSuccess: setSetup });
  const confirm = useMutation({
    mutationFn: () => api('/security/mfa/confirm', { method: 'POST', body: { code } }),
    onSuccess: (r) => { setCodes(r.recoveryCodes); setSetup(null); setCode(''); refresh(); },
  });
  const disable = useMutation({
    mutationFn: () => api('/security/mfa/disable', { method: 'POST', body: { password, code } }),
    onSuccess: () => { setPassword(''); setCode(''); setCodes(null); refresh(); },
  });
  const regenerate = useMutation({
    mutationFn: () => api('/security/mfa/recovery-codes', { method: 'POST', body: { password } }),
    onSuccess: (r) => { setCodes(r.recoveryCodes); setPassword(''); refresh(); },
  });

  return (
    <Card title="Two-step verification">
      <div className="p-4 text-[13px]">
        {!mfa.enabled && !setup && (
          <>
            <p className="text-ink-2">Off. Add a code from an authenticator app to your sign-in.</p>
            <button className="btn btn-primary mt-3" onClick={() => enrol.mutate()}>Set up</button>
            <FormError error={enrol.error} />
          </>
        )}
        {setup && (
          <>
            <p>Add this key to your authenticator app, then enter the code it shows.</p>
            <p className="tabular mt-2 break-all rounded-card bg-subtle p-2">{setup.secret}</p>
            <a className="mt-1 block text-accent hover:underline" href={setup.uri}>Open in an authenticator app</a>
            <div className="mt-3 flex items-end gap-2">
              <Field label="Code"><input className="field w-32" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
              <button className="btn btn-primary" disabled={!code} onClick={() => confirm.mutate()}>Turn on</button>
            </div>
            <FormError error={confirm.error} />
          </>
        )}
        {mfa.enabled && (
          <>
            <p>On. {mfa.recoveryCodesLeft} recovery codes left.</p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="Password"><input className="field w-56" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
              <Field label="Current code"><input className="field w-32" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
              <button className="btn" disabled={!password} onClick={() => regenerate.mutate()}>New recovery codes</button>
              <button className="btn" disabled={!password || !code} onClick={() => disable.mutate()}>Turn off</button>
            </div>
            <FormError error={disable.error ?? regenerate.error} />
          </>
        )}
        {codes && <RecoveryCodes codes={codes} />}
      </div>
    </Card>
  );
}

function Sessions() {
  const { user } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['sessions'], queryFn: () => api('/security/sessions') });
  const revoke = useMutation({ mutationFn: (id: string) => api(`/security/sessions/${id}`, { method: 'DELETE' }), onSuccess: () => client.invalidateQueries({ queryKey: ['sessions'] }) });
  return (
    <Card title="Active sessions">
      {query.isPending && <Skeleton rows={2} />}
      {query.error && <ErrorState error={query.error} />}
      {query.data && (
        <div className="overflow-auto">
          <table className="fin-table">
            <thead><tr><th>Device</th><th>Address</th><th>Signed in</th><th>Last seen</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>
              {query.data.map((s) => (
                <tr key={s.id}>
                  <td className="max-w-64 truncate">{s.user_agent ?? 'Unknown'}</td>
                  <td className="tabular">{s.ip ?? ''}</td>
                  <td>{formatDate(s.created_at?.slice(0, 10), user.locale)}</td>
                  <td>{formatDate(s.last_seen_at?.slice(0, 10), user.locale)}</td>
                  <td className="text-end">{s.current ? 'This session' : <button className="text-accent hover:underline" onClick={() => revoke.mutate(s.id)}>Sign out</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Password() {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const change = useMutation({ mutationFn: () => api('/security/password', { method: 'POST', body: form }), onSuccess: () => setForm({ currentPassword: '', newPassword: '' }) });
  return (
    <Card title="Password">
      <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); change.mutate(); }}>
        <Field label="Current password"><input required className="field w-56" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} /></Field>
        <Field label="New password"><input required className="field w-56" type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} /></Field>
        <button className="btn btn-primary" disabled={change.isPending}>Change password</button>
        {change.isSuccess && <p role="status" className="text-[13px] text-ink-2">Changed. Your other sessions were signed out.</p>}
        <FormError error={change.error} />
      </form>
    </Card>
  );
}

export default function AccountPage() {
  const client = useQueryClient();
  const query = useQuery<any>({ queryKey: ['account'], queryFn: () => api('/account') });
  const [profile, setProfile] = useState({ name: '', locale: '', timeZone: '' });
  useEffect(() => {
    if (query.data) setProfile({ name: query.data.user.name, locale: query.data.user.locale, timeZone: query.data.user.time_zone });
  }, [query.data]);
  const refresh = () => client.invalidateQueries({ queryKey: ['account'] });
  const save = useMutation({ mutationFn: () => api('/account/profile', { method: 'PATCH', body: profile }), onSuccess: refresh });
  const prefs = useMutation({ mutationFn: (p: { topic: string; enabled: boolean }) => api('/account/notifications', { method: 'PUT', body: { preferences: [p] } }), onSuccess: refresh });

  if (query.isPending) return <Skeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const { user, roles, entities, notifications, mfa } = query.data;

  return (
    <>
      <PageHeader title="My Account" description={user.email} />
      <div className="grid gap-4">
        <Card title="Profile">
          <form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Field label="Name"><input required className="field w-56" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
            <Field label="Locale" hint="For example en-GB"><input required className="field w-28" value={profile.locale} onChange={(e) => setProfile({ ...profile, locale: e.target.value })} /></Field>
            <Field label="Time zone" hint="For example Europe/London"><input required className="field w-56" value={profile.timeZone} onChange={(e) => setProfile({ ...profile, timeZone: e.target.value })} /></Field>
            <button className="btn btn-primary" disabled={save.isPending}>Save</button>
            <FormError error={save.error} />
          </form>
        </Card>
        <Password />
        <TwoStep mfa={mfa} refresh={refresh} />
        <Sessions />
        <Card title="Notifications">
          <div className="p-4">
            <p className="mb-3 text-[13px] text-ink-2">These choices are saved. Outbound email is not connected yet, so nothing is sent.</p>
            {notifications.map((n: any) => (
              <label key={n.code} className="flex items-start gap-2 py-1 text-[13px]">
                <input type="checkbox" className="mt-1" checked={n.enabled} onChange={(e) => prefs.mutate({ topic: n.code, enabled: e.target.checked })} />
                <span><span className="font-medium">{n.label}</span><span className="block text-ink-2">{n.description}</span></span>
              </label>
            ))}
            <FormError error={prefs.error} />
          </div>
        </Card>
        <Card title="My access">
          <div className="p-4 text-[13px]">
            <p className="font-medium">Roles</p>
            <ul className="mb-3">{roles.map((r: any) => <li key={r.code}>{r.name}: <span className="text-ink-2">{r.description}</span></li>)}</ul>
            <p className="font-medium">Entities</p>
            <p className="text-ink-2">{user.all_entities ? 'All entities in the organisation.' : ''}</p>
            <ul>{entities.map((e: any) => <li key={e.id}>{e.name} ({e.functional_currency})</li>)}</ul>
          </div>
        </Card>
      </div>
    </>
  );
}
