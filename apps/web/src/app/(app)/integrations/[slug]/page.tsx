'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { use, useEffect, useState } from 'react';
import { ConnectionPanel } from '@/components/connectors/connection-panel';
import { Card, EmptyState, ErrorState, Field, FormError, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function NewConnection({ connector, onDone }: { connector: any; onDone: (id: string) => void }) {
  const { entity } = useWorkspace();
  const [name, setName] = useState(connector.label);
  const create = useMutation<any, Error>({
    mutationFn: () => api('/connections', { method: 'POST', body: { connectorCode: connector.code, name, settings: {}, entityId: connector.datasets.some((d: any) => d.needs_entity) ? entity.id : null } }),
    onSuccess: (r) => onDone(r.id),
  });
  return (
    <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      <Field label="Name of the new connection"><input required className="field w-64" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <button className="btn btn-primary" disabled={create.isPending}>Create</button>
      <FormError error={create.error} />
    </form>
  );
}

/** Imports made before connectors existed, and ones left for a person to commit. */
function Batches() {
  const client = useQueryClient();
  const list = useQuery<any[]>({ queryKey: ['imports'], queryFn: () => api('/org/imports') });
  const commit = useMutation({ mutationFn: (id: string) => api(`/org/imports/${id}/commit`, { method: 'POST', body: {} }), onSuccess: () => client.invalidateQueries({ queryKey: ['imports'] }) });
  const { user, can } = useWorkspace();
  if (!can('imports.manage')) return null;
  return (
    <Card title="Import batches">
      {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
      {list.data && (list.data.length ? (
        <table className="fin-table">
          <thead><tr><th>File</th><th>Type</th><th>Company</th><th className="num">Rows</th><th className="num">Errors</th><th>Status</th><th>Created</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{list.data.map((b) => (
            <tr key={b.id}>
              <td>{b.file_name}</td><td>{b.kind_label}</td><td>{b.entity_name ?? 'All'}</td><td className="num">{b.row_count}</td><td className="num">{b.error_count}</td>
              <td><StatusBadge status={b.status} /></td><td>{formatDate(b.created_at, user.locale, user.timeZone)}</td>
              <td className="text-end">{b.status === 'VALIDATED' && <button className="btn" disabled={commit.isPending} onClick={() => commit.mutate(b.id)}>Commit</button>}</td>
            </tr>
          ))}</tbody>
        </table>
      ) : <EmptyState title="No imports yet" />)}
      <FormError error={commit.error} />
    </Card>
  );
}

export default function ConnectorPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { can, user } = useWorkspace();
  const client = useQueryClient();
  const catalog = useQuery<any>({ queryKey: ['connector-catalog'], queryFn: () => api('/connections/catalog') });
  const connector = catalog.data?.connectors.find((c: any) => c.slug === slug);
  const list = useQuery<any[]>({ queryKey: ['connections', connector?.code], queryFn: () => api(`/connections?connector=${connector.code}`), enabled: Boolean(connector) });
  const [open, setOpen] = useState<string | null>(null);
  const [oauth, setOauth] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setOpen(q.get('connection'));
    setOauth(q.get('oauth'));
  }, []);
  useEffect(() => {
    if (!open && list.data?.length === 1) setOpen(list.data[0].id);
  }, [list.data, open]);

  if (catalog.error) return <Card><ErrorState error={catalog.error} onRetry={() => catalog.refetch()} /></Card>;
  if (!catalog.data) return <Card><Skeleton rows={8} /></Card>;
  if (!connector) return <Card><EmptyState title="This connector is not available" /></Card>;
  const priority = catalog.data.priorities.find((p: any) => p.code === connector.priority_code)?.label;
  return (
    <>
      <PageHeader title={connector.label} description={`${connector.acquisition_method}. ${connector.category}, ${priority} priority.`}
        actions={can('integrations.manage') && connector.in_plan && <button className="btn btn-primary" onClick={() => setCreating((v) => !v)}>New connection</button>} />
      <div className="space-y-4">
        <Card>
          <p className="p-4 text-[13px] text-ink-2"><strong className="text-ink">Before connecting: </strong>{connector.availability_note} Check what your edition, deployment and licence allow.</p>
        </Card>
        {!connector.in_plan && <Card><p className="p-4 text-[13px]">This connector is not in your plan. An administrator can change the plan under Administration, Subscription &amp; Billing.</p></Card>}
        {oauth && (
          <Card><p className={`p-4 text-[13px] ${oauth === 'ok' ? 'text-positive' : 'text-negative'}`}>{oauth === 'ok' ? `Signed in with ${connector.label}. Test the connection next.` : `Sign-in did not finish: ${oauth}`}</p></Card>
        )}
        {creating && <Card title="New connection"><NewConnection connector={connector} onDone={(id) => { setCreating(false); setOpen(id); client.invalidateQueries({ queryKey: ['connections'] }); }} /></Card>}
        <Card title="Connections">
          {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
          {list.data && (list.data.length ? (
            <div className="overflow-x-auto">
            <table className="fin-table">
              <thead><tr><th>Name</th><th>Company</th><th>Status</th><th>Last test</th><th>Last successful sync</th><th>Last run</th></tr></thead>
              <tbody>{list.data.map((c) => (
                <tr key={c.id} className={`cursor-pointer hover:bg-subtle ${open === c.id ? 'bg-accent-soft' : ''}`} onClick={() => setOpen(c.id)}>
                  <td className="font-medium">{c.name}</td><td>{c.entity_name ?? 'All'}</td><td><StatusBadge status={c.status} /></td>
                  <td>{c.last_test_at ? `${formatDate(c.last_test_at, user.locale, user.timeZone)}${c.last_test_ok ? '' : ', failed'}` : '—'}</td>
                  <td>{c.last_success_at ? formatDate(c.last_success_at, user.locale, user.timeZone) : 'Never'}</td>
                  <td>{c.last_run_status ? <StatusBadge status={c.last_run_status} /> : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
            </div>
          ) : <EmptyState title="Not connected yet">{connector.in_plan && can('integrations.manage') ? 'Create a connection to start.' : null}</EmptyState>)}
        </Card>
        {open && <ConnectionPanel key={open} id={open} connector={connector} frequencies={catalog.data.frequencies} />}
        {connector.adapter === 'files' && <Batches />}
      </div>
    </>
  );
}
