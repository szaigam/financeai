'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, FinancialContext, FormError, Money, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function CloseChecklistPage() {
  const { entity, period, can, user } = useWorkspace();
  const client = useQueryClient();
  const scope = period ? `entityId=${entity.id}&periodId=${period.id}` : '';
  const data = useQuery<any>({ queryKey: ['close', scope], enabled: Boolean(period), queryFn: () => api(`/assurance/close?${scope}`) });
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [support, setSupport] = useState<Record<string, { supported: string; evidence: string }>>({});
  const refresh = () => client.invalidateQueries({ queryKey: ['close'] });
  const prepare = useMutation({ mutationFn: (code: string) => api(`/assurance/close/tasks/${code}/prepare?${scope}`, { method: 'POST', body: { evidenceReference: evidence[code] } }), onSuccess: refresh });
  const review = useMutation({ mutationFn: (code: string) => api(`/assurance/close/tasks/${code}/review?${scope}`, { method: 'POST', body: {} }), onSuccess: refresh });
  const substantiate = useMutation({
    mutationFn: (accountId: string) => api('/assurance/close/substantiation', { method: 'POST', body: { entityId: entity.id, periodId: period!.id, accountId, supportedBalance: support[accountId].supported, evidenceReference: support[accountId].evidence } }),
    onSuccess: refresh,
  });
  const signOff = useMutation({ mutationFn: (id: string) => api(`/assurance/close/substantiation/${id}/review`, { method: 'POST', body: {} }), onSuccess: refresh });
  const d = data.data;
  const manage = can('close.manage');
  return (
    <>
      <PageHeader title="Close checklist" description="Every task and balance needs evidence from one person and sign-off from a second." />
      <FinancialContext />
      {!period && <Card><EmptyState title="Choose a period" /></Card>}
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {period && !d && !data.error && <Card><Skeleton rows={8} /></Card>}
      {d && (
        <div className="space-y-4">
          <Card title={`Tasks for ${d.period}`}>
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Task</th><th>Evidence</th><th>Prepared by</th><th>Signed off by</th></tr></thead>
                <tbody>{d.tasks.map((t: any) => (
                  <tr key={t.code}>
                    <td>{t.title}<span className="block text-[12px] text-ink-2">{t.area}</span></td>
                    <td>{manage && !t.reviewed_by ? (
                      <span className="flex gap-1"><input aria-label={`Evidence for ${t.title}`} className="field w-56" defaultValue={t.evidence_reference ?? ''} onChange={(e) => setEvidence({ ...evidence, [t.code]: e.target.value })} /><button className="btn" disabled={!evidence[t.code]} onClick={() => prepare.mutate(t.code)}>Prepare</button></span>
                    ) : t.evidence_reference ?? '—'}</td>
                    <td>{t.prepared_by_name ?? '—'}</td>
                    <td>{t.reviewed_by_name ?? (manage && t.prepared_by && t.prepared_by !== user.id ? <button className="btn" onClick={() => review.mutate(t.code)}>Sign off</button> : '—')}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <FormError error={prepare.error ?? review.error} />
          </Card>
          <Card title={`Balance sheet substantiation at ${d.as_of}. ${d.unsupported} without support.`}>
            {d.accounts.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Account</th><th className="num">Ledger</th><th className="num">Supported</th><th className="num">Difference</th><th>Evidence</th><th>Signed off by</th></tr></thead>
                  <tbody>{d.accounts.map((a: any) => (
                    <tr key={a.id}>
                      <td>{a.code} {a.name}</td><td className="num"><Money value={a.ledger_balance} /></td>
                      <td className="num">{manage && !a.reviewed_by ? <input aria-label={`Supported balance of ${a.name}`} inputMode="decimal" className="field tabular w-28 text-end" defaultValue={a.supported_balance ?? ''} onChange={(e) => setSupport({ ...support, [a.id]: { evidence: support[a.id]?.evidence ?? a.evidence_reference ?? '', supported: e.target.value } })} /> : <Money value={a.supported_balance} />}</td>
                      <td className="num">{a.difference === null ? '—' : <Money value={a.difference} />}</td>
                      <td>{manage && !a.reviewed_by ? (
                        <span className="flex gap-1"><input aria-label={`Evidence for ${a.name}`} className="field w-44" defaultValue={a.evidence_reference ?? ''} onChange={(e) => setSupport({ ...support, [a.id]: { supported: support[a.id]?.supported ?? a.supported_balance ?? '', evidence: e.target.value } })} /><button className="btn" disabled={!support[a.id]?.supported || !support[a.id]?.evidence} onClick={() => substantiate.mutate(a.id)}>Save</button></span>
                      ) : a.evidence_reference ?? '—'}</td>
                      <td>{a.reviewed_by_name ?? (manage && a.substantiation_id && a.prepared_by !== user.id ? <button className="btn" onClick={() => signOff.mutate(a.substantiation_id)}>Sign off</button> : '—')}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <EmptyState title="No balances at this date" />}
            <FormError error={substantiate.error ?? signOff.error} />
          </Card>
        </div>
      )}
    </>
  );
}
