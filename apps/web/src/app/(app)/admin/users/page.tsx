'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Card, Drawer, EmptyState, ErrorState, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function toggle(list: string[], value: string, on: boolean) {
  return on ? [...list, value] : list.filter((v) => v !== value);
}

type CompanyRole = { entityId: string; roleCode: string };

function UserForm({ user, onClose }: { user: any | null; onClose: () => void }) {
  const { roles, entities, permissions, rolePermissions } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({
    email: user?.email ?? '', name: user?.name ?? '', password: '',
    roles: (user?.roles ?? []) as string[],
    allEntities: user?.all_entities ?? true,
    entityIds: (user?.entity_ids ?? []) as string[],
    companyRoles: (user?.company_roles ?? []) as CompanyRole[],
    isActive: user?.is_active ?? true,
    locale: user?.locale ?? 'en',
    timeZone: user?.time_zone ?? 'UTC',
  });
  const [adding, setAdding] = useState<CompanyRole>({ entityId: '', roleCode: '' });
  // Only roles with at least one permission that can be held for one company are offered for a company.
  const companyScoped = new Set(permissions.filter((p) => p.scope === 'COMPANY').map((p) => p.code));
  const companyRoleOptions = roles.filter((r) => rolePermissions.some((rp) => rp.role_code === r.code && companyScoped.has(rp.permission_code)));
  const entityName = (id: string) => entities.find((e) => e.id === id)?.name ?? id;
  const roleName = (code: string) => roles.find((r) => r.code === code)?.name ?? code;
  const addCompanyRole = () => {
    if (!adding.entityId || !adding.roleCode) return;
    if (!form.companyRoles.some((c) => c.entityId === adding.entityId && c.roleCode === adding.roleCode)) {
      setForm({ ...form, companyRoles: [...form.companyRoles, adding] });
    }
    setAdding({ entityId: '', roleCode: '' });
  };
  const save = useMutation({
    mutationFn: () => {
      if (!user) {
        const { isActive: _isActive, ...body } = form;
        return api('/users', { method: 'POST', body });
      }
      const { email: _email, password, ...body } = form;
      return api(`/users/${user.id}`, { method: 'PATCH', body: password ? { ...body, password } : body });
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title={user ? `Edit ${user.name}` : 'New user'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name"><input required className="field w-full" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Email"><input required type="email" disabled={Boolean(user)} className="field w-full" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label={user ? 'New password' : 'Temporary password'} hint={user ? 'Leave empty to keep the current password.' : 'Share it securely. Invitation emails are not built yet.'}>
          <input type="password" autoComplete="new-password" required={!user} className="field w-full" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Locale" hint="For example en, en-GB, de or ar."><input required className="field w-full" value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value })} /></Field>
          <Field label="Time zone" hint="For example Asia/Dubai."><input required className="field w-full" value={form.timeZone} onChange={(e) => setForm({ ...form, timeZone: e.target.value })} /></Field>
        </div>
        <fieldset className="text-[13px]">
          <legend className="font-medium">Organisation roles</legend>
          <p className="text-ink-2">Apply in every company under entity access below.</p>
          {roles.map((r) => (
            <label key={r.code} className="mt-1 flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={form.roles.includes(r.code)} onChange={(e) => setForm({ ...form, roles: toggle(form.roles, r.code, e.target.checked) })} />
              <span>{r.name} <span className="text-ink-2">· {r.description}</span></span>
            </label>
          ))}
        </fieldset>
        <fieldset className="text-[13px]">
          <legend className="font-medium">Entity access</legend>
          <label className="mt-1 flex items-center gap-2">
            <input type="checkbox" checked={form.allEntities} onChange={(e) => setForm({ ...form, allEntities: e.target.checked })} /> All entities, including future ones
          </label>
          {!form.allEntities && entities.map((en) => (
            <label key={en.id} className="ms-5 mt-1 flex items-center gap-2">
              <input type="checkbox" checked={form.entityIds.includes(en.id)} onChange={(e) => setForm({ ...form, entityIds: toggle(form.entityIds, en.id, e.target.checked) })} /> {en.name}
            </label>
          ))}
        </fieldset>
        <fieldset className="text-[13px]">
          <legend className="font-medium">Company roles</legend>
          <p className="text-ink-2">A role for one company only. It also lets the user open that company. Organisation-wide permissions, such as users or the chart of accounts, are not given this way.</p>
          {form.companyRoles.map((c) => (
            <div key={`${c.entityId}:${c.roleCode}`} className="mt-1 flex items-center justify-between gap-2">
              <span>{roleName(c.roleCode)} <span className="text-ink-2">in {entityName(c.entityId)}</span></span>
              <button type="button" className="text-negative hover:underline" onClick={() => setForm({ ...form, companyRoles: form.companyRoles.filter((x) => x !== c) })}>Remove</button>
            </div>
          ))}
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <select aria-label="Company" className="field" value={adding.entityId} onChange={(e) => setAdding({ ...adding, entityId: e.target.value })}>
              <option value="">Company…</option>
              {entities.map((en) => <option key={en.id} value={en.id}>{en.name}</option>)}
            </select>
            <select aria-label="Role for the company" className="field" value={adding.roleCode} onChange={(e) => setAdding({ ...adding, roleCode: e.target.value })}>
              <option value="">Role…</option>
              {companyRoleOptions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
            </select>
            <button type="button" className="btn" disabled={!adding.entityId || !adding.roleCode} onClick={addCompanyRole}>Add</button>
          </div>
        </fieldset>
        {user && (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Can sign in
          </label>
        )}
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending || (form.roles.length === 0 && form.companyRoles.length === 0)}>{save.isPending ? 'Saving…' : 'Save user'}</button>
      </form>
    </Drawer>
  );
}

export default function UsersPage() {
  const { roles, entities } = useWorkspace();
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  const query = useQuery<any[]>({ queryKey: ['users'], queryFn: () => api('/users') });
  const roleName = (code: string) => roles.find((r) => r.code === code)?.name ?? code;
  const access = (u: any) => (u.all_entities ? 'All entities' : entities.filter((e) => u.entity_ids.includes(e.id)).map((e) => e.name).join(', ') || 'None');
  return (
    <>
      <PageHeader
        title="Users & Permissions"
        description="Role and access changes apply on the user's next action."
        actions={<button className="btn btn-primary" onClick={() => setEditing(null)}><Plus size={15} aria-hidden /> New user</button>}
      />
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No users yet" />}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Entity access</th><th>Status</th><th><span className="sr-only">Edit</span></th></tr></thead>
              <tbody>
                {query.data!.map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium">{u.name}</td>
                    <td>{u.email}</td>
                    <td>
                      {u.roles.map(roleName).join(', ')}
                      {u.company_roles.map((c: CompanyRole) => (
                        <span key={`${c.entityId}:${c.roleCode}`} className="block text-ink-2">{roleName(c.roleCode)} in {entities.find((e) => e.id === c.entityId)?.name ?? 'another company'}</span>
                      ))}
                    </td>
                    <td>{access(u)}</td>
                    <td>{u.is_active ? 'Active' : 'Deactivated'}</td>
                    <td className="text-end"><button className="text-accent hover:underline" onClick={() => setEditing(u)}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing !== undefined && <UserForm user={editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}
