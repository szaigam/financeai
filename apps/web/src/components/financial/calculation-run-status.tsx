'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/**
 * When the formula registry last calculated the selected company and period, and a button that runs it again and
 * records the run. Pages pass the query keys of their own figures so those refresh too. Runs are also recorded on
 * their own whenever statements are posted or assumptions change.
 */
export function CalculationRunStatus({ refresh = [] }: { refresh?: unknown[][] }) {
  const { entity, period, user } = useWorkspace();
  const client = useQueryClient();
  const runs = useQuery<{ runs: any[] }>({
    queryKey: ['calculation-runs', entity.id, period?.id],
    enabled: Boolean(period),
    queryFn: ({ signal }) => api(`/formulas/runs?entityId=${entity.id}&periodId=${period!.id}`, { signal }),
    retry: false,
  });
  const run = useMutation({
    mutationFn: () => api<any>('/formulas/execute', { method: 'POST', body: { entityId: entity.id, periodId: period!.id } }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['calculation-runs', entity.id, period?.id] }),
        client.invalidateQueries({ queryKey: ['formula-trace'] }),
        ...refresh.map((queryKey) => client.invalidateQueries({ queryKey })),
      ]);
    },
  });
  const latest = runs.data?.runs?.[0];
  const when = latest ? formatDate(String(latest.completed_at ?? latest.started_at), user.locale, user.timeZone) : null;
  const complete = latest ? Number(latest.complete_count ?? 0) : 0;
  const incomplete = latest ? Number(latest.incomplete_count ?? 0) : 0;

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-[12px] text-ink-2" aria-live="polite">
      {runs.isPending ? null : runs.error ? (
        <span title={(runs.error as Error).message}>Calculation history not available</span>
      ) : latest ? (
        <span title={`Run ${latest.id} · ${String(latest.trigger_event ?? '').replaceAll('_', ' ').toLowerCase()}`}>
          Last calculated {when}
          {complete + incomplete > 0 && ` · ${complete} of ${complete + incomplete} formulas complete`}
        </span>
      ) : (
        <span>Not yet calculated in the formula registry</span>
      )}
      {run.error && <span className="text-negative">{(run.error as Error).message}</span>}
      <button type="button" className="btn btn-sm" disabled={!period || run.isPending} onClick={() => run.mutate()} title="Calculate every registry formula for this company and period, and record the run">
        <RefreshCw size={13} className={run.isPending ? 'animate-spin' : ''} aria-hidden />
        {run.isPending ? 'Calculating…' : 'Recalculate'}
      </button>
    </span>
  );
}
