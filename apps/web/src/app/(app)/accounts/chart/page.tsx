'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { AccountFormDrawer } from '@/components/account-form-drawer';
import { api, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function ChartOfAccountsPage() {
  const { can } = useWorkspace();
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  const [search, setSearch] = useState('');
  const query = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const term = search.toLowerCase();
  const rows = (query.data ?? []).filter((a) => !term || a.code.toLowerCase().includes(term) || a.name.toLowerCase().includes(term));
  const manage = can('accounts.manage');

  return (
    <>
      <PageHeader
        title="Chart of Accounts"
        description="Shared by every entity in this organisation."
        actions={<>
          <input className="field w-56" type="search" placeholder="Search code or name" aria-label="Search accounts" value={search} onChange={(e) => setSearch(e.target.value)} />
          {manage && <button className="btn btn-primary" onClick={() => setEditing(null)}><Plus size={15} aria-hidden /> New account</button>}
        </>}
      />
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data && rows.length === 0 && <EmptyState title="No accounts found" />}
        {rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Code</th><th>Name</th><th>Type</th><th>Statement line</th><th>Cash flow</th><th>Status</th>{manage && <th><span className="sr-only">Edit</span></th>}</tr></thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td className="tabular font-medium">{a.code}</td><td>{a.name}</td><td>{humanize(a.account_type)}</td>
                    <td>{a.subtype_label}</td><td>{a.cash_flow_label}</td>
                    <td>{a.is_active ? 'Active' : <StatusBadge status="CLOSED" />}</td>
                    {manage && (
                      <td className="space-x-3 whitespace-nowrap text-end">
                        <button className="text-accent hover:underline font-medium" onClick={() => setEditing(a)}>Edit</button>
                        <DeleteButton path={`/accounts/${a.id}`} name={`account ${a.code}`} invalidate={['accounts']} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing !== undefined && <AccountFormDrawer account={editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}
