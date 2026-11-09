'use client';

import { useState } from 'react';
import { Input, Loading, Nothing, op, Problem, Section, useAct, useData } from './shared';

const when = (value: string | null | undefined) => (value ? String(value).slice(0, 16).replace('T', ' ') : '—');

export function TenantWorkspace({ id }: { id: string }) {
  const { data, error } = useData(`tenant-workspace-${id}`, `/tenants/${id}/workspace`);
  const override = useAct(({ code, enabled, reason }: any) => op(`/tenants/${id}/modules/${code}`, 'PUT', { enabled, reason }));
  const [invite, setInvite] = useState({ name: '', email: '' });
  const [link, setLink] = useState<string | null>(null);
  const send = useAct(() => op(`/tenants/${id}/administrators`, 'POST', invite).then((r: any) => { setLink(`${window.location.origin}${r.invitation.link}`); setInvite({ name: '', email: '' }); }));
  const change = (m: any, enabled: boolean | null) => {
    const reason = window.prompt(enabled === null ? 'Why go back to the plan?' : `Why ${enabled ? 'grant' : 'withhold'} ${m.label}?`);
    if (reason) override.mutate({ code: m.code, enabled, reason });
  };
  if (error) return <Section title="Workspace"><Problem error={error} /></Section>;
  if (!data) return <Section title="Workspace"><Loading /></Section>;
  return (
    <>
      <Section title="Features this organisation can use">
        <p className="px-4 pt-3 text-[13px] text-ink-2">The plan decides these. An override applies to this organisation alone, and both its sidebar and its API follow it at once.</p>
        <Problem error={override.error} />
        <table className="fin-table">
          <thead><tr><th>Module</th><th>Plan</th><th>Override</th><th>Result</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {data.modules.map((m: any) => (
              <tr key={m.code}>
                <td className={m.parent_code ? 'ps-8' : 'font-medium'}>{m.label}</td><td>{m.always_included ? 'Always included' : m.parent_code ? (m.in_plan ? 'Included' : 'Not included') : '—'}</td>
                <td>{m.override === null ? '—' : <span title={m.override_reason}>{m.override ? 'Granted' : 'Withheld'}: {m.override_reason}</span>}</td>
                <td className={m.enabled ? 'text-positive' : 'text-negative'}>{m.enabled ? 'Available' : 'Locked'}</td>
                <td className="space-x-2 whitespace-nowrap text-end">
                  {!m.always_included && <button className="text-accent hover:underline" onClick={() => change(m, !m.enabled)}>{m.enabled ? 'Withhold' : 'Grant'}</button>}
                  {m.override !== null && <button className="text-accent hover:underline" onClick={() => change(m, null)}>Use plan</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title={`Users (${data.users.length})`}>
        <p className="px-4 pt-3 text-[13px] text-ink-2">Names and access only. Operators cannot sign in as a user or read an organisation&apos;s ledger.</p>
        <table className="fin-table">
          <thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Two-step</th><th>Last seen</th><th>Status</th></tr></thead>
          <tbody>{data.users.map((u: any) => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.roles ?? '—'}</td><td>{u.mfa_enabled ? 'On' : 'Off'}</td><td className="tabular">{when(u.last_seen_at)}</td><td>{u.is_active ? 'Active' : 'Inactive'}</td></tr>)}</tbody>
        </table>
        <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); send.mutate(undefined); }}>
          <Input label="New administrator" required value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} />
          <Input label="Their email" type="email" required value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
          <button className="btn">Create invitation</button>
        </form>
        <Problem error={send.error} />
        {link && <p className="break-all px-4 pb-4 text-[13px]">Send this single-use link. Email is not connected. <span className="tabular">{link}</span></p>}
      </Section>
      <Section title="Support requests">
        {data.tickets.length ? <ul className="p-4 text-[13px]">{data.tickets.map((t: any) => <li key={t.id}>{t.subject} ({t.status}), updated {when(t.updated_at)}</li>)}</ul> : <Nothing>None from this organisation.</Nothing>}
      </Section>
    </>
  );
}

function Ticket({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useData(`ticket-${id}`, `/support/${id}`);
  const [body, setBody] = useState('');
  const reply = useAct((close: boolean) => op(`/support/${id}/reply`, 'POST', { body, close }).then(() => setBody('')));
  if (error) return <Section title="Request"><Problem error={error} /></Section>;
  if (!data) return <Section title="Request"><Loading /></Section>;
  return (
    <Section title={data.subject} actions={<button className="text-[13px] text-accent hover:underline" onClick={onClose}>Back to requests</button>}>
      <p className="px-4 pt-3 text-[13px] text-ink-2">{data.tenant_name}, {data.category}</p>
      <ol className="grid gap-2 p-4 text-[13px]">
        {data.messages.map((m: any) => (
          <li key={m.id} className={`rounded-card p-3 ${m.author_kind === 'OPERATOR' ? 'bg-accent-soft' : 'bg-subtle'}`}>
            <p className="font-medium">{m.author_name} <span className="font-normal text-ink-2">{when(m.created_at)}</span></p>
            <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ol>
      {data.status === 'CLOSED' ? <Nothing>This request is closed.</Nothing> : (
        <div className="grid gap-2 p-4 pt-0">
          <label className="text-[13px] font-medium">Reply<textarea className="field mt-1 block min-h-24 w-full" value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} /></label>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={!body.trim()} onClick={() => reply.mutate(false)}>Send</button>
            <button className="btn" disabled={!body.trim()} onClick={() => reply.mutate(true)}>Send and close</button>
          </div>
          <Problem error={reply.error} />
        </div>
      )}
    </Section>
  );
}

export function Support() {
  const { data, error } = useData<any[]>('support', '/support');
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <Ticket id={open} onClose={() => setOpen(null)} />;
  return (
    <Section title="Support requests">
      <Problem error={error} />
      {!data ? <Loading /> : data.length ? (
        <table className="fin-table">
          <thead><tr><th>Subject</th><th>Organisation</th><th>From</th><th>Category</th><th>Status</th><th>Updated</th></tr></thead>
          <tbody>{data.map((t, idx) => <tr key={t.id ? `${t.id}-${idx}` : `support-${idx}`}><td><button className="text-start text-accent hover:underline" onClick={() => setOpen(t.id)}>{t.subject}</button></td><td>{t.tenant_name}</td><td>{t.opened_by_name}</td><td>{t.category}</td><td>{t.status_label ?? t.status}</td><td className="tabular">{when(t.updated_at)}</td></tr>)}</tbody>
        </table>
      ) : <Nothing>No requests yet. Users raise them under Support in their workspace.</Nothing>}
    </Section>
  );
}

export function Announcements({ plans }: { plans: any[] }) {
  const { data, error } = useData('announcements', '/announcements');
  const today = new Date().toISOString().slice(0, 10);
  const empty = { title: '', body: '', severityCode: '', planCode: '', startsOn: today, endsOn: '' };
  const [form, setForm] = useState(empty);
  const create = useAct(() => op('/announcements', 'POST', { ...form, planCode: form.planCode || null, endsOn: form.endsOn || null }).then(() => setForm(empty)));
  const toggle = useAct(({ id, isActive }: any) => op(`/announcements/${id}`, 'PATCH', { isActive }));
  return (
    <>
      <Section title="Announcements">
        <p className="px-4 pt-3 text-[13px] text-ink-2">Shown as a banner in every matching workspace until each person dismisses it.</p>
        <Problem error={error ?? toggle.error} />
        {!data ? <Loading /> : data.announcements.length ? (
          <table className="fin-table">
            <thead><tr><th>Title</th><th>Severity</th><th>Audience</th><th>From</th><th>Until</th><th>Dismissed by</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>{data.announcements.map((a: any) => <tr key={a.id}><td>{a.title}</td><td>{a.severity}</td><td>{a.plan_name ?? 'Everyone'}</td><td className="tabular">{a.starts_on}</td><td className="tabular">{a.ends_on ?? '—'}</td><td className="tabular">{a.dismissed}</td><td className="text-end"><button className="text-accent hover:underline" onClick={() => toggle.mutate({ id: a.id, isActive: !a.is_active })}>{a.is_active ? 'Withdraw' : 'Publish'}</button></td></tr>)}</tbody>
          </table>
        ) : <Nothing>None yet.</Nothing>}
      </Section>
      {data && (
        <Section title="New announcement">
          <form className="grid gap-3 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined); }}>
            <div className="sm:col-span-2"><Input label="Title" required maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <label className="text-[13px] font-medium sm:col-span-2">Message<textarea className="field mt-1 block min-h-20 w-full" required maxLength={1000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
            <label className="text-[13px] font-medium">Severity
              <select className="field mt-1 block w-full" required value={form.severityCode} onChange={(e) => setForm({ ...form, severityCode: e.target.value })}>
                <option value="">Choose…</option>{data.severities.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}
              </select>
            </label>
            <label className="text-[13px] font-medium">Audience
              <select className="field mt-1 block w-full" value={form.planCode} onChange={(e) => setForm({ ...form, planCode: e.target.value })}>
                <option value="">Everyone</option>{plans.map((p) => <option key={p.code} value={p.code}>{p.name} plan</option>)}
              </select>
            </label>
            <Input label="From" type="date" required value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />
            <Input label="Until (optional)" type="date" value={form.endsOn} onChange={(e) => setForm({ ...form, endsOn: e.target.value })} />
            <div className="sm:col-span-2"><button className="btn btn-primary">Publish</button></div>
          </form>
          <Problem error={create.error} />
        </Section>
      )}
    </>
  );
}

const Status = ({ ok, children }: { ok: boolean; children: string }) => <span className={ok ? 'text-positive' : 'text-negative'}>{children}</span>;

export function Monitoring() {
  const { data, error, refetch, isFetching } = useData('monitoring', '/monitoring');
  if (error) return <Section title="System monitoring"><Problem error={error} /></Section>;
  if (!data) return <Section title="System monitoring"><Loading /></Section>;
  const rows: [string, string, boolean | null, string][] = [
    ['API', 'Node', data.api.ok, `${data.api.node}, up ${Math.floor(data.api.uptime_seconds / 60)} min, ${data.api.memory_mb} MB`],
    ['Calculation engine', 'Python', data.engine.ok, data.engine.detail],
    ['Database', data.database.version, data.database.ok, `${data.database.tables} tables, ${data.database.migrations_applied} migrations, latest ${data.database.latest_migration}`],
  ];
  return (
    <Section title="System monitoring" actions={<button className="btn" disabled={isFetching} onClick={() => refetch()}>Refresh</button>}>
      <table className="fin-table">
        <thead><tr><th>Service</th><th>Runtime</th><th>Status</th><th>Detail</th></tr></thead>
        <tbody>{rows.map(([name, runtime, ok, detail]) => <tr key={name}><td>{name}</td><td>{runtime}</td><td><Status ok={Boolean(ok)}>{ok ? 'Healthy' : 'Failing'}</Status></td><td className="text-ink-2">{detail}</td></tr>)}</tbody>
      </table>
      <dl className="grid gap-3 p-4 text-[13px] sm:grid-cols-4">
        {[['Active user sessions', data.activity.active_sessions], ['Sign-ins locked out', data.activity.locked_sign_ins], ['Operator sessions', data.activity.operator_sessions], ['Gateway events received', data.activity.payment_events]].map(([k, v]) => (
          <div key={k}><dt className="text-ink-2">{k}</dt><dd className="tabular text-lg font-medium">{v}</dd></div>
        ))}
      </dl>
      <p className="px-4 pb-4 text-[13px] text-ink-2">A point-in-time reading from this API instance. External alerting and metrics are not connected.</p>
    </Section>
  );
}

export function Security({ selfEmail, canManageOperators }: { selfEmail: string; canManageOperators: boolean }) {
  const { data, error } = useData('security', '/security');
  const roles = useData('operator-roles', '/operator-roles');
  const empty = { name: '', email: '', password: '', roleCode: '' };
  const [form, setForm] = useState(empty);
  const [created, setCreated] = useState<{ secret: string; uri: string } | null>(null);
  const add = useAct(() => op('/operators', 'POST', form).then((r: any) => { setCreated(r); setForm(empty); }));
  const toggle = useAct(({ id, active }: any) => op(`/operators/${id}/${active ? 'reactivate' : 'deactivate'}`, 'POST', {}));
  const setRole = useAct(({ id, roleCode }: any) => op(`/operators/${id}/role`, 'PUT', { roleCode }));
  const chosenRole = roles.data?.find((r: any) => r.code === form.roleCode);
  return (
    <>
      <Section title="Platform operators">
        <Problem error={error ?? toggle.error ?? setRole.error} />
        {!data ? <Loading /> : (
          <table className="fin-table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>{data.operators.map((o: any) => {
              const self = o.email === selfEmail;
              return (
                <tr key={o.id}>
                  <td>{o.name}</td><td>{o.email}</td>
                  <td>{canManageOperators && !self && roles.data ? (
                    <select aria-label={`Role for ${o.name}`} className="field py-1" value={o.role_code} onChange={(e) => setRole.mutate({ id: o.id, roleCode: e.target.value })}>
                      {roles.data.map((r: any) => <option key={r.code} value={r.code}>{r.label}</option>)}
                    </select>
                  ) : o.role}</td>
                  <td>{o.is_active ? 'Active' : 'Inactive'}</td>
                  <td className="text-end">{canManageOperators && !self && <button className="text-accent hover:underline" onClick={() => toggle.mutate({ id: o.id, active: !o.is_active })}>{o.is_active ? 'Deactivate' : 'Reactivate'}</button>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        {canManageOperators ? (
          <>
            <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }}>
              <Input label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <Input label="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <Input label="Temporary password" type="password" autoComplete="new-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <label className="text-[13px] font-medium">Role
                <select required className="field mt-1 block" value={form.roleCode} onChange={(e) => setForm({ ...form, roleCode: e.target.value })}>
                  <option value="">Choose a role</option>
                  {roles.data?.map((r: any) => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select>
              </label>
              <button className="btn">Add operator</button>
            </form>
            {chosenRole && (
              <p className="px-4 pb-2 text-[13px] text-ink-2">
                {chosenRole.description} Changes: {chosenRole.manages.join(', ') || 'nothing'}. Views only: {chosenRole.views.join(', ') || 'nothing'}.
              </p>
            )}
          </>
        ) : <p className="p-4 text-[13px] text-ink-2">Only a Super Admin can add operators or change their roles.</p>}
        <Problem error={add.error} />
        {created && (
          <div className="px-4 pb-4 text-[13px]">
            <p className="font-medium">Give this authenticator key to the new operator now. It will not be shown again.</p>
            <p className="tabular mt-1 break-all rounded-card bg-subtle p-2">{created.secret}</p>
          </div>
        )}
      </Section>
      <Section title="Two-step adoption by organisation">
        {!data ? <Loading /> : (
          <table className="fin-table">
            <thead><tr><th>Organisation</th><th className="text-end">Users</th><th className="text-end">With two-step</th><th>Required</th><th>Status</th></tr></thead>
            <tbody>{data.adoption.map((t: any, idx: number) => <tr key={t.id ? `${t.id}-${idx}` : `org-${idx}`}><td>{t.name}</td><td className="tabular text-end">{t.users}</td><td className="tabular text-end">{t.mfa_users}</td><td>{t.mfa_required ? 'Yes' : 'No'}</td><td>{t.status ?? 'ACTIVE'}</td></tr>)}</tbody>
          </table>
        )}
      </Section>
    </>
  );
}
