'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, CheckBadge, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';

export default function IntegrationsPage() {
  const query = useQuery<any[]>({ queryKey: ['integrations'], queryFn: () => api('/org/integrations') });
  return (
    <>
      <PageHeader title="Platform Services" description="Services FinanceAI itself relies on, such as the calculation engine, sign-in and payments. Status is checked, not assumed. Connections to your own systems are under Integrations." />
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data && (
          <table className="fin-table">
            <thead><tr><th>Integration</th><th>Category</th><th>Status</th><th>Detail</th></tr></thead>
            <tbody>
              {query.data.map((i) => (
                <tr key={i.code}>
                  <td className="font-medium">{i.label}</td><td>{i.category}</td>
                  <td><CheckBadge ok={i.status === 'CONNECTED'} good="Connected" bad={i.status === 'ERROR' ? 'Error' : 'Not connected'} /></td>
                  <td className="text-ink-2">{i.detail ?? i.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
