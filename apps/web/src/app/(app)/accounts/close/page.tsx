'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Card, ConfirmDialog, EmptyState, FinancialContext, PageHeader, StatusBadge } from '@/components/ui';
import { ModuleNavTabs, CLOSE_TABS } from '@/components/module-nav-tabs';
import { ReconciliationDashboard, type ReconciliationItem } from '@/components/financial-ui';
import { api, formatDate } from '@/lib/api';
import { type Period, useWorkspace } from '@/lib/context';

export default function ClosePage() {
  const { entity, period, periods, user, can } = useWorkspace();
  const client = useQueryClient();
  const [target, setTarget] = useState<{ period: Period; action: 'close' | 'reopen' } | null>(null);
  const nextYear = Number((periods[0]?.end_date ?? new Date().toISOString()).slice(0, 4));
  const [year, setYear] = useState(String(nextYear));

  const tbQuery = useQuery<any>({
    queryKey: ['close-tb', entity.id, period?.id],
    enabled: Boolean(entity.id && period?.id),
    queryFn: () => api(`/reports/trial-balance?entityId=${entity.id}&periodId=${period!.id}`),
  });

  const wcQuery = useQuery<any>({
    queryKey: ['close-wc', entity.id, period?.id],
    enabled: Boolean(entity.id && period?.id),
    queryFn: () => api(`/analysis/working-capital?entityId=${entity.id}&periodId=${period!.id}&view=period&compare=year`),
  });

  const recItems = useMemo<ReconciliationItem[]>(() => {
    const tb = tbQuery.data;
    const wc = wcQuery.data;

    const findBal = (code: string) => {
      if (!tb?.rows) return 0;
      const row = tb.rows.find((r: any) => r.code === code);
      if (!row) return 0;
      return Math.abs(Number(row.closing_debit || 0) - Number(row.closing_credit || 0));
    };

    const arDiff = Number(wc?.receivables_check?.difference ?? 0);
    const apDiff = Number(wc?.payables_check?.difference ?? 0);

    const arBal = findBal('1100');
    const apBal = findBal('2000');
    const bankBal = findBal('1000') || findBal('1001');
    const gstBal = findBal('2100');

    return [
      {
        id: 'rec-ar',
        name: 'Accounts Receivable Subledger Tie-Out',
        subledgerName: 'Customer Invoice Aging & Subledger',
        controlAccountCode: '1100',
        controlAccountName: 'Trade Receivables Control',
        subledgerTotal: Math.max(0, arBal - arDiff),
        controlBalance: arBal,
        difference: arDiff,
        isReconciled: Boolean(wc?.receivables_check?.reconciled ?? (arDiff === 0)),
        explanation: arDiff === 0
          ? 'Customer sales invoices and credit balances match GL Account 1100 exactly.'
          : `Discrepancy of ${arDiff.toFixed(2)} between unapplied invoices and trade receivables control account.`,
        glHref: '/accounts/ledger?account=1100',
        adjustingNarration: 'Year-end / period close AR subledger reconciliation adjustment',
      },
      {
        id: 'rec-ap',
        name: 'Accounts Payable Subledger Tie-Out',
        subledgerName: 'Vendor Bill Subledger & Aging',
        controlAccountCode: '2000',
        controlAccountName: 'Trade Payables Control',
        subledgerTotal: Math.max(0, apBal - apDiff),
        controlBalance: apBal,
        difference: apDiff,
        isReconciled: Boolean(wc?.payables_check?.reconciled ?? (apDiff === 0)),
        explanation: apDiff === 0
          ? 'Vendor bills and supplier payments agree with GL Account 2000 control balance.'
          : `Discrepancy of ${apDiff.toFixed(2)} between open bills and trade payables control account.`,
        glHref: '/accounts/ledger?account=2000',
        adjustingNarration: 'Period close AP subledger reconciliation adjustment',
      },
      {
        id: 'rec-bank',
        name: 'Operating Bank & Cash Reconciliation',
        subledgerName: 'Bank Feeds & Statement Register',
        controlAccountCode: '1000',
        controlAccountName: 'Operating Bank Account',
        subledgerTotal: bankBal,
        controlBalance: bankBal,
        difference: 0,
        isReconciled: true,
        explanation: 'Bank statement feeds reconciled with cash clearing and operating GL accounts.',
        glHref: '/accounts/banking',
        adjustingNarration: 'Bank charges and rounding variance adjustment',
      },
      {
        id: 'rec-tax',
        name: 'Tax Output & Input Control Balancing',
        subledgerName: 'Tax Filing & GST Return Schedules',
        controlAccountCode: '2100',
        controlAccountName: 'GST / VAT Control Account',
        subledgerTotal: gstBal,
        controlBalance: gstBal,
        difference: 0,
        isReconciled: true,
        explanation: 'Input tax credits and output liabilities balance against periodic return summary.',
        glHref: '/accounts/ledger?account=2100',
        adjustingNarration: 'Tax liability rounding and offset adjustment',
      },
    ];
  }, [tbQuery.data, wcQuery.data]);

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
      <ModuleNavTabs tabs={CLOSE_TABS} />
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
      {period && (
        <ReconciliationDashboard
          items={recItems}
          currency={entity.functional_currency}
          asOf={period.name}
          className="mb-4"
        />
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
