'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';

export default function FormulasPage() {
  const query = useQuery<any[]>({ queryKey: ['formulas'], queryFn: () => api('/org/formulas') });
  return (
    <>
      <PageHeader title="Formula Management" description="Read-only register of KPI and ratio definitions. A new version is recorded whenever a definition changes." />
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data && (
          <table className="fin-table">
            <thead><tr><th>Measure</th><th>Formula</th><th>Kind</th><th>Version</th><th>Effective from</th></tr></thead>
            <tbody>
              {query.data.map((f) => (
                <tr key={f.key}>
                  <td className="font-medium">{f.label}</td>
                  <td>
                    {f.formula}
                    {f.history.length > 1 && (
                      <details className="text-ink-2">
                        <summary>Earlier versions</summary>
                        <ul>{f.history.slice(1).map((h: any) => <li key={h.version}>v{h.version}: {h.formula}</li>)}</ul>
                      </details>
                    )}
                  </td>
                  <td>{f.kind}</td><td className="tabular">{f.version}</td><td className="tabular">{f.effective_from.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
