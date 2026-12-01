'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Card, ConfirmDialog, EmptyState, FinancialContext, PageHeader, StatusBadge } from '@/components/ui';
import { ReconciliationDashboard, type ReconciliationItem } from '@/components/financial-ui';
import { formatCurrencyAmount } from '@/components/working-capital/types';
import { api, formatDate } from '@/lib/api';
import { type Period, useWorkspace } from '@/lib/context';

export default function ClosePage() {
  const { entity, period, periods, user, can } = useWorkspace();
  const client = useQueryClient();
  const [target, setTarget] = useState<{ period: Period; action: 'close' | 'reopen' } | null>(null);
  const nextYear = Number((periods[0]?.end_date ?? new Date().toISOString()).slice(0, 4));
  const [year, setYear] = useState(String(nextYear));

  const wcQuery = useQuery<any>({
    queryKey: ['close-wc', entity.id, period?.id],
    enabled: Boolean(entity.id && period?.id),
    queryFn: () => api(`/analysis/working-capital?entityId=${entity.id}&periodId=${period!.id}&view=period&compare=year`),
  });

  // Only the tie-outs the engine actually runs (receivables and payables sub-ledgers against the control accounts the
  // organisation configured). Nothing is assumed reconciled, and no account code is assumed.
  const recItems = useMemo<ReconciliationItem[]>(() => {
    const wc = wcQuery.data;
    if (!wc) return [];
    const item = (id: string, name: string, subledgerName: string, check: any): ReconciliationItem | null => {
      if (!check?.control_account) return null;
      const account = check.control_account;
      const money = (v: unknown) => formatCurrencyAmount(Number(v), entity.functional_currency);
      const notInUse = check.in_use === false && !check.reconciled;
      const imported = Number(check.imported_balance ?? 0);
      return {
        id, name, subledgerName,
        controlAccountCode: account.code, controlAccountName: account.name,
        subledgerTotal: Number(check.subledger_total), controlBalance: Number(check.control_balance), difference: Number(check.difference),
        isReconciled: Boolean(check.reconciled),
        notInUse,
        explanation: notInUse
          ? `No document is recorded in the ${subledgerName.toLowerCase()}, so there is nothing to tie account ${account.code} to. Its ${money(check.control_balance)} comes from posted journals${imported ? `, ${money(imported)} of it from uploaded statements or imports` : ''}.`
          : check.reconciled
          ? `The ${subledgerName.toLowerCase()} agrees to account ${account.code}.`
          : `The ${subledgerName.toLowerCase()} differs from account ${account.code} by ${money(check.difference)}.`,
        // The ledger page selects an account by its id; the period's dates show the movements behind the balance.
        glHref: `/accounting/ledger?account=${encodeURIComponent(account.id)}${period ? `&from=${period.start_date}&to=${period.end_date}` : ''}`,
      };
    };
    return [
      item('rec-ar', 'Receivables tie-out', 'Receivables sub-ledger', wc.receivables_check),
      item('rec-ap', 'Payables tie-out', 'Payables sub-ledger', wc.payables_check),
    ].filter((x): x is ReconciliationItem => x !== null);
  }, [wcQuery.data, entity.functional_currency, period]);

  const change = useMutation({
    mutationFn: ({ reason }: { reason: string }) =>
      api(`/periods/${target!.period.id}/${target!.action}`, { method: 'POST', body: target!.action === 'reopen' ? { reason } : {} }),
    onSuccess: () => {
      client.invalidateQueries();
      setTarget(null);
    },
  });
  const generate = useMutation({
    mutationFn: () => api('/periods/generate', { method: 'POST', body: { entityId: entity.id, fiscalYearStart: Number(year) } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['periods'] }),
  });

  return (
    <>
      <PageHeader
        title="Financial Close"
        description="Closing a period stops anything further being posted into it."
        actions={can('period.manage') && <>
          <label className="flex items-center gap-1.5 text-[12px] text-ink-2">Fiscal year starting
            <input className="field tabular w-20" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} />
          </label>
          <button className="btn" disabled={generate.isPending} onClick={() => generate.mutate()}>Generate periods</button>
        </>}
      />
      <FinancialContext />
      {generate.error && <p role="alert" className="mb-3 text-[13px] text-negative">{generate.error.message}</p>}
      {generate.data && <p role="status" className="mb-3 text-[13px] text-ink-2">{generate.data.created} period(s) created.</p>}

      {/* Pre-Close Subledger vs GL Reconciliation Dashboard */}
      {period && recItems.length > 0 && (
        <ReconciliationDashboard
          items={recItems}
          currency={entity.functional_currency}
          asOf={period.name}
          className="mb-4"
        />
      )}
      {period && wcQuery.isSuccess && recItems.length === 0 && (
        <p role="status" className="mb-4 text-[13px] text-ink-2">
          No sub-ledger tie-outs: no receivables or payables control account is set up for this organisation.
        </p>
      )}

      <Card>
        {periods.length === 0 ? <EmptyState title="No accounting periods yet">Generate a fiscal year to begin.</EmptyState> : (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Period</th><th>From</th><th>To</th><th>Status</th><th>Closed at</th><th><span className="sr-only">Action</span></th></tr></thead>
              <tbody>
                {periods.map((p) => (
                  <tr key={p.id}>
                    <td className="font-medium">{p.name}</td>
                    <td>{formatDate(p.start_date, user.locale)}</td>
                    <td>{formatDate(p.end_date, user.locale)}</td>
                    <td><StatusBadge status={p.status} /></td>
                    <td>{formatDate((p as any).closed_at, user.locale, user.timeZone)}</td>
                    <td className="text-end">
                      {can('period.manage') && (
                        <button className="btn" onClick={() => { change.reset(); setTarget({ period: p, action: p.status === 'OPEN' ? 'close' : 'reopen' }); }}>
                          {p.status === 'OPEN' ? 'Close' : 'Reopen'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {target?.action === 'close' && (
        <ConfirmDialog title={`Close ${target.period.name}`} confirmLabel="Close period" pending={change.isPending} error={change.error}
          onCancel={() => setTarget(null)} onConfirm={(reason) => change.mutate({ reason })}>
          Nothing further can post to {target.period.name} for {entity.name}. Every journal in the period must already be posted.
        </ConfirmDialog>
      )}
      {target?.action === 'reopen' && (
        <ConfirmDialog title={`Reopen ${target.period.name}`} confirmLabel="Reopen period" danger reasonLabel="Reason for reopening" pending={change.isPending} error={change.error}
          onCancel={() => setTarget(null)} onConfirm={(reason) => change.mutate({ reason })}>
          Reported figures for {target.period.name} may change. The reason is kept in the audit log.
        </ConfirmDialog>
      )}
    </>
  );
}
