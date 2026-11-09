'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function DimensionsPage() {
  const { dimensionTypes, can } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({ typeCode: dimensionTypes[0]?.code ?? '', code: '', name: '' });
  const query = useQuery<any[]>({ queryKey: ['dimensions'], queryFn: () => api('/dimensions') });
  const refresh = () => client.invalidateQueries({ queryKey: ['dimensions'] });
  const create = useMutation({
    mutationFn: () => api('/dimensions', { method: 'POST', body: form }),
    onSuccess: () => {
      refresh();
      setForm({ ...form, code: '', name: '' });
    },
  });
  const toggle = useMutation({
    mutationFn: (d: any) => api(`/dimensions/${d.id}`, { method: 'PATCH', body: { isActive: !d.is_active } }),
    onSuccess: refresh,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  const manage = can('dimensions.manage');

  return (
    <>
      <PageHeader title="Dimensions" description="Tag journal lines with cost centres, departments, projects and more." />
      {manage && (
        <Card className="mb-4">
          <form onSubmit={submit} className="flex flex-wrap items-end gap-3 p-4">
            <Field label="Type">
              <select className="field" value={form.typeCode} onChange={(e) => setForm({ ...form, typeCode: e.target.value })}>
                {dimensionTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
              </select>
            </Field>
            <Field label="Code"><input required className="field w-32" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
            <Field label="Name"><input required className="field w-64" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <button className="btn btn-primary" disabled={create.isPending}>Add</button>
            <FormError error={create.error} />
          </form>
        </Card>
      )}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No dimensions yet" />}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Type</th><th>Code</th><th>Name</th><th>Status</th>{manage && <th><span className="sr-only">Action</span></th>}</tr></thead>
              <tbody>
                {query.data!.map((d) => (
                  <tr key={d.id}>
                    <td>{d.type_label}</td><td className="tabular">{d.code}</td><td>{d.name}</td>
                    <td>{d.is_active ? 'Active' : 'Inactive'}</td>
                    {manage && <td className="space-x-3 whitespace-nowrap text-end"><button className="text-accent hover:underline" onClick={() => toggle.mutate(d)}>{d.is_active ? 'Deactivate' : 'Activate'}</button><DeleteButton path={`/dimensions/${d.id}`} name={d.name} invalidate={['dimensions']} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
