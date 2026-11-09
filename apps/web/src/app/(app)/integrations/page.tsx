'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Card, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function IntegrationsOverview() {
  const { user } = useWorkspace();
  const catalog = useQuery<any>({ queryKey: ['connector-catalog'], queryFn: () => api('/connections/catalog') });
  return (
    <>
      <PageHeader title="Integrations" description="Every outside system FinanceAI can read from or deliver to, how the data is obtained, and what is connected now." />
      <Card>
        {catalog.error && <ErrorState error={catalog.error} onRetry={() => catalog.refetch()} />}
        {!catalog.data && !catalog.error && <Skeleton rows={8} />}
        {catalog.data && (
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead><tr><th>Integration</th><th>Data acquisition</th><th>Priority</th><th>Connections</th><th>Last successful sync</th><th>Plan</th></tr></thead>
              <tbody>{catalog.data.connectors.map((c: any) => (
                <tr key={c.code}>
                  <td><Link className="font-medium text-accent hover:underline" href={`/integrations/${c.slug}`}>{c.label}</Link><span className="block text-[12px] text-ink-2">{c.category}</span></td>
                  <td>{c.acquisition_method}</td>
                  <td>{catalog.data.priorities.find((p: any) => p.code === c.priority_code)?.label}</td>
                  <td>{c.connections}</td>
                  <td>{c.last_success_at ? formatDate(c.last_success_at, user.locale, user.timeZone) : '—'}</td>
                  <td>{c.in_plan ? 'Included' : 'Not in plan'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="p-4 text-[13px] text-ink-2">Connector availability and permissions depend on each system&apos;s edition, deployment and licence. Each connector page says what to check.</p>
      </Card>
    </>
  );
}
