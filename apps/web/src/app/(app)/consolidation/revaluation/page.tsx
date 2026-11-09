'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Figure, ReportError } from '@/components/consolidation/shared';
import { Card, ConfirmDialog, EmptyState, FinancialContext, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function RevaluationPage() {
  const { entity, period, can } = useWorkspace();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const body = { entityId: entity.id, periodId: period?.id };
  const preview = useQuery<any>({
    queryKey: ['revaluation', 'preview', entity.id, period?.id],
    queryFn: () => api('/consolidation/revaluations/preview', { method: 'POST', body }), enabled: Boolean(period) && can('consolidation.manage'),
  });
  const runs = useQuery<any[]>({ queryKey: ['revaluation', 'runs', entity.id], queryFn: () => api(`/consolidation/revaluations?entityId=${entity.id}`) });
  const run = useMutation({
    mutationFn: () => api('/consolidation/revaluations', { method: 'POST', body }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['revaluation'] });
      setConfirm(false);
    },
  });
  const data = preview.data;
  const minor = entity.minor_units;
  return (
    <>
      <PageHeader title="Currency Revaluation" description="Restates open foreign currency monetary balances at the maintained closing rate, through journal approval." />
      <FinancialContext />
      <div className="space-y-4">
        {can('consolidation.manage') && (
          <Card title={`Open balances at ${period?.name ?? 'period end'}`}>
            {preview.isPending && <Skeleton rows={3} />}
            {preview.error && <ReportError error={preview.error} onRetry={() => preview.refetch()} />}
            {data && !data.valid && (
              <div role="alert" className="p-4 text-[13px]">
                <p className="font-medium">A closing rate is missing, so nothing can be revalued</p>
                <ul className="mt-1 list-disc ps-5">{data.missing.map((m: any) => <li key={m.from}>{m.message}</li>)}</ul>
              </div>
            )}
            {data?.valid && data.lines.length === 0 && <EmptyState title="No open foreign currency balances" />}
            {data?.valid && data.lines.length > 0 && (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Account</th><th>Currency</th><th className="num">Foreign balance</th><th className="num">Closing rate</th><th className="num">Carrying</th><th className="num">Revalued</th><th className="num">Adjustment</th></tr></thead>
                  <tbody>
                    {data.lines.map((l: any) => (
                      <tr key={`${l.account_id}${l.currency}${l.counterparty_entity_id}`}>
                        <td>{l.code} {l.name}</td><td>{l.currency}</td><td className="num"><Figure value={l.foreign_balance} /></td>
                        <td className="num tabular">{l.rate}</td><td className="num"><Figure value={l.carrying} minorUnits={minor} /></td>
                        <td className="num"><Figure value={l.revalued} minorUnits={minor} /></td><td className="num font-medium"><Figure value={l.adjustment} minorUnits={minor} /></td>
                      </tr>
                    ))}
                    <tr className="subtotal grand"><td colSpan={6}>Net gain (loss)</td><td className="num"><Figure value={data.net_gain} minorUnits={minor} /></td></tr>
                  </tbody>
                </table>
              </div>
            )}
            {data?.valid && data.entries.length > 0 && (
              <div className="p-4"><button className="btn btn-primary" onClick={() => { run.reset(); setConfirm(true); }}>Submit for approval</button></div>
            )}
          </Card>
        )}
        <Card title="Runs">
          {runs.isPending && <Skeleton rows={2} />}
          {runs.data?.length === 0 && <EmptyState title="No revaluations yet" />}
          {Boolean(runs.data?.length) && (
            <table className="fin-table">
              <thead><tr><th>Period</th><th>Status</th><th className="num">Net gain (loss)</th></tr></thead>
              <tbody>{runs.data!.map((r) => <tr key={r.id}><td>{r.period}</td><td><StatusBadge status={r.status} /></td><td className="num"><Figure value={r.net_gain} minorUnits={minor} /></td></tr>)}</tbody>
            </table>
          )}
        </Card>
      </div>
      {confirm && (
        <ConfirmDialog title="Submit revaluation" confirmLabel="Submit" pending={run.isPending} error={run.error} onCancel={() => setConfirm(false)} onConfirm={() => run.mutate()}>
          This sends one journal for approval. Each run trues up the last, and only the latest can be reversed. Receivables and payables adjust a separate account, so their control accounts stay equal to open documents.
        </ConfirmDialog>
      )}
    </>
  );
}
