'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Card, EmptyState, ErrorState, FinancialContext, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export default function CorporatePage() {
  const { entity, period, user } = useWorkspace();
  const client = useQueryClient();
  const kinds = useQuery<any[]>({ queryKey: ['model-kinds'], queryFn: () => api('/corporate/kinds') });
  const models = useQuery<any[]>({ queryKey: ['models', entity.id, 'all'], queryFn: () => api(`/corporate/models?entityId=${entity.id}`) });
  const bootstrap = useMutation({
    mutationFn: () => api('/corporate/models/bootstrap', { method: 'POST', body: { entityId: entity.id, periodId: period?.id } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['models', entity.id, 'all'] });
    },
  });
  const boot = bootstrap.data as any;
  return (
    <>
      <PageHeader
        title="Corporate Finance"
        description="Models rest on the assumptions entered here. They are not actuals and never post to the ledger."
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {period?.id && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={bootstrap.isPending}
                onClick={() => bootstrap.mutate()}
              >
                {bootstrap.isPending ? 'Generating…' : 'Generate Models from Statements & Assumptions'}
              </button>
            )}
            <Link className="btn" href="/corporate/capital-structure">Capital structure</Link>
          </div>
        )}
      />
      <FinancialContext />
      {bootstrap.error && <FormError error={bootstrap.error} />}
      {boot?.status === 'INCOMPLETE' && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <span className="font-semibold">Assumptions required:</span> {boot.reason ?? `Configure ${Array.isArray(boot.missing_assumptions) ? boot.missing_assumptions.join(', ') : 'entity assumptions'}.`}{' '}
          <Link href="/admin/entities" className="font-semibold underline">Open Entities → Assumptions</Link>
        </div>
      )}
      {(boot?.status === 'COMPLETE' || boot?.status === 'PARTIAL') && (
        <div className={`mb-4 rounded-xl border px-4 py-3 text-[13px] ${boot.status === 'COMPLETE' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
          <span className="font-semibold">Generated {boot.models?.length ?? 0} model(s)</span> for {boot.entity} ({boot.period}).
          {(boot.skipped ?? []).map((s: { kind: string; reason: string }) => (
            <p key={s.kind} className="mt-1">Not generated: {s.kind}. {s.reason}</p>
          ))}
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card title="Build a model">
          {kinds.error ? <ErrorState error={kinds.error} onRetry={() => kinds.refetch()} /> : !kinds.data ? <Skeleton rows={6} /> : (
            <ul className="grid gap-px bg-line sm:grid-cols-2">
              {kinds.data.map((k) => <li key={k.code} className="bg-surface"><Link href={`/corporate/${k.code}`} className="block h-full p-4 hover:bg-subtle"><span className="font-medium">{k.label}</span><span className="mt-1 block text-[13px] text-ink-2">{k.description}</span></Link></li>)}
            </ul>
          )}
        </Card>
        <Card title="Recent models">
          {models.error ? <ErrorState error={models.error} onRetry={() => models.refetch()} /> : !models.data ? <Skeleton rows={4} /> : models.data.length ? (
            <ul className="divide-y divide-line text-[13px]">
              {models.data.slice(0, 10).map((m) => <li key={m.id}><Link href={`/corporate/${m.kind_code}`} className="block px-4 py-2 hover:bg-subtle">{m.name}<span className="block text-[12px] text-ink-2">{m.kind_label}, {formatDate(m.updated_at, user.locale, user.timeZone)}</span></Link></li>)}
            </ul>
          ) : <EmptyState title="No models yet" />}
        </Card>
      </div>
    </>
  );
}
