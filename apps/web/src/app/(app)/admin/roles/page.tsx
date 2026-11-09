'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, FormError, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Draft = { code: string | null; name: string; description: string; permissions: string[] };
const EMPTY: Draft = { code: null, name: '', description: '', permissions: [] };

/** Creates or edits one of the organisation's own roles. Platform roles are maintained by the platform and are read-only here. */
function RoleEditor({ draft, onDone }: { draft: Draft; onDone: () => void }) {
  const { permissions } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState(draft);
  const save = useMutation({
    mutationFn: () => api(form.code ? `/roles/${form.code}` : '/roles', {
      method: form.code ? 'PATCH' : 'POST', body: { name: form.name, description: form.description, permissions: form.permissions },
    }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['context'] }); onDone(); },
  });
  const toggle = (code: string, on: boolean) => setForm({ ...form, permissions: on ? [...form.permissions, code] : form.permissions.filter((p) => p !== code) });
  return (
    <Card title={form.code ? `Edit ${draft.name}` : 'New role'}>
      <form className="grid gap-3 p-4 text-[13px]" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="font-medium">Name<input className="field mt-1 block w-full" required maxLength={64} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="font-medium">Description<input className="field mt-1 block w-full" required maxLength={160} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        </div>
        <fieldset>
          <legend className="font-medium">Permissions ({form.permissions.length})</legend>
          <div className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {permissions.map((p) => (
              <label key={p.code} className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={form.permissions.includes(p.code)} onChange={(e) => toggle(p.code, e.target.checked)} />
                <span>{p.description}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <FormError error={save.error} />
        <div className="flex gap-2">
          <button className="btn btn-primary" disabled={save.isPending || !form.permissions.length}>{save.isPending ? 'Saving…' : 'Save role'}</button>
          <button type="button" className="btn" onClick={onDone}>Cancel</button>
        </div>
      </form>
    </Card>
  );
}

export default function RolesPage() {
  const { roles, permissions, rolePermissions, user } = useWorkspace();
  const client = useQueryClient();
  const [editing, setEditing] = useState<Draft | null>(null);
  const canManage = user.permissions.includes('users.manage');
  const allowed = (role: string, permission: string) =>
    rolePermissions.some((rp) => rp.role_code === role && rp.permission_code === permission);
  const remove = useMutation({
    mutationFn: (code: string) => api(`/roles/${code}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['context'] }),
  });
  const draftOf = (code: string): Draft => {
    const role = roles.find((r) => r.code === code)!;
    return { code, name: role.name, description: role.description, permissions: rolePermissions.filter((rp) => rp.role_code === code).map((rp) => rp.permission_code) };
  };
  return (
    <>
      <PageHeader
        title="Roles & Access"
        description="What each role can do. The backend enforces this on every request. Platform roles are maintained by the platform; your organisation can add its own."
        actions={canManage && !editing ? <button className="btn btn-primary" onClick={() => setEditing(EMPTY)}>New role</button> : undefined}
      />
      {editing && <div className="mb-4"><RoleEditor key={editing.code ?? 'new'} draft={editing} onDone={() => setEditing(null)} /></div>}
      <FormError error={remove.error} />
      <Card>
        <div className="overflow-auto">
          <table className="fin-table">
            <thead>
              <tr>
                <th>Permission</th>
                {roles.map((r) => (
                  <th key={r.code} className="text-center!" title={r.description}>
                    {r.name}
                    {r.is_custom && <span className="block text-[11px] font-normal text-ink-3">Your organisation</span>}
                    {r.is_custom && canManage && (
                      <span className="mt-1 flex justify-center gap-2 text-[12px] font-normal">
                        <button className="text-accent hover:underline" onClick={() => setEditing(draftOf(r.code))}>Edit</button>
                        <button className="text-negative hover:underline" onClick={() => { if (window.confirm(`Delete the role ${r.name}?`)) remove.mutate(r.code); }}>Delete</button>
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {permissions.map((p) => (
                <tr key={p.code}>
                  <td>{p.description}</td>
                  {roles.map((r) => (
                    <td key={r.code} className="text-center">
                      {allowed(r.code, p.code) ? <span aria-label="Allowed">✓</span> : <span aria-label="Not allowed" className="text-ink-3">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
