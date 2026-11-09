'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Card, ConfirmDialog, Drawer, ErrorState, Field, FormError, Money, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export function PayrollNotice() {
  return (
    <p role="note" className="mb-4 rounded-card border border-line bg-warning-soft px-4 py-2.5 text-[13px] text-warning">
      Statutory tax and social security are not calculated here, and no payroll provider is connected. Enter or import each deduction and employer contribution from your own payroll source. This module adds them up and posts the journals.
    </p>
  );
}

function PayDialog({ run, onClose }: { run: any; onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const banks = useQuery<any[]>({ queryKey: ['bank-accounts', entity.id], queryFn: () => api(`/bank-accounts?entityId=${entity.id}`) });
  const [form, setForm] = useState({ bankAccountId: '', date: run.run_date });
  const pay = useMutation({
    mutationFn: () => api(`/payroll/runs/${run.id}/pay`, { method: 'POST', body: form }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title={`Pay ${run.number}`} confirmLabel="Send for approval" pending={pay.isPending} error={pay.error} onCancel={onClose} onConfirm={() => pay.mutate()}
      extra={(
        <div className="mt-3 space-y-2">
          <Field label="Paid from">
            <select className="field w-full" value={form.bankAccountId} onChange={(e) => setForm({ ...form, bankAccountId: e.target.value })}>
              <option value="">Select</option>
              {banks.data?.filter((b) => b.currency === entity.functional_currency).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="Date"><input type="date" className="field w-full" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        </div>
      )}
    >
      Net pay of <Money value={run.net_pay} /> clears from salaries payable once the journal is approved. No bank file is produced and nothing is sent to a bank.
    </ConfirmDialog>
  );
}

export function PayrollRunDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any>({ queryKey: ['payroll', 'run', id], queryFn: () => api(`/payroll/runs/${id}`) });
  const run = query.data;
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [csv, setCsv] = useState('');
  const [paying, setPaying] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    if (run) setAmounts(Object.fromEntries(run.lines.map((l: any) => [l.id, l.amount ?? ''])));
  }, [run]);
  const refresh = () => client.invalidateQueries({ queryKey: ['payroll'] });
  const editable = Boolean(run) && ['DRAFT', 'REJECTED'].includes(run.status) && can('payroll.manage');
  const changed = run ? run.lines.filter((l: any) => (amounts[l.id] ?? '') !== (l.amount ?? '')) : [];
  const save = useMutation({
    mutationFn: () => api(`/payroll/runs/${id}/lines`, { method: 'PATCH', body: { lines: changed.map((l: any) => ({ id: l.id, amount: amounts[l.id] || null })) } }),
    onSuccess: refresh,
  });
  const importFile = useMutation({
    mutationFn: () => api(`/payroll/runs/${id}/import`, { method: 'POST', body: { csv } }),
    onSuccess: () => {
      setCsv('');
      refresh();
    },
  });
  const submit = useMutation({ mutationFn: () => api(`/payroll/runs/${id}/submit`, { method: 'POST' }), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: () => api(`/payroll/runs/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const people: any[] = run ? [...new Map(run.lines.map((l: any) => [l.employee_id, { id: l.employee_id, code: l.employee_code, name: l.employee_name }])).values()] : [];
  const figures = (employeeId: string) => run.computed.employees.find((e: any) => e.employee_id === employeeId);
  return (
    <Drawer title={run ? `${run.number ?? 'Payroll draft'} · ${run.period}` : 'Payroll run'} onClose={onClose}>
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {run && (
        <div className="space-y-4">
          <PayrollNotice />
          <div className="flex items-center gap-2 text-[13px]"><StatusBadge status={run.status} />{run.reason && <span>{run.reason}</span>}</div>
          {people.map((person) => (
            <Card key={person.id} title={`${person.code} ${person.name}`}>
              <table className="fin-table">
                <thead><tr><th>Component</th><th className="num">Amount</th></tr></thead>
                <tbody>
                  {run.lines.filter((l: any) => l.employee_id === person.id).map((l: any) => (
                    <tr key={l.id}>
                      <td>{l.component_name}</td>
                      <td className="num">
                        {editable
                          ? <input aria-label={`${person.code} ${l.component_name}`} inputMode="decimal" className="field tabular w-32 text-end" value={amounts[l.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [l.id]: e.target.value })} />
                          : <Money value={l.amount} />}
                      </td>
                    </tr>
                  ))}
                  <tr className="subtotal">
                    <td>Gross · deductions · net</td>
                    <td className="num"><Money value={figures(person.id)?.gross} /> · <Money value={figures(person.id)?.deductions} /> · <Money value={figures(person.id)?.net_pay} signed /></td>
                  </tr>
                </tbody>
              </table>
            </Card>
          ))}
          <Card title="Run totals (from the saved amounts)">
            <dl className="grid grid-cols-2 gap-3 p-4 text-[13px] sm:grid-cols-4">
              <div><dt className="text-ink-2">Gross</dt><dd><Money value={run.computed.gross} /></dd></div>
              <div><dt className="text-ink-2">Deductions</dt><dd><Money value={run.computed.deductions} /></dd></div>
              <div><dt className="text-ink-2">Employer contributions</dt><dd><Money value={run.computed.contributions} /></dd></div>
              <div><dt className="text-ink-2">Net pay</dt><dd className="font-medium"><Money value={run.computed.net_pay} /></dd></div>
            </dl>
            {run.computed.errors.map((e: any) => <p key={`${e.code}${e.employee_id ?? ''}`} className="px-4 pb-2 text-[13px] text-negative">{e.message}</p>)}
          </Card>
          {editable && (
            <>
              <Field label="Import amounts" hint="CSV with the header employee_code,component_code,amount. One bad row refuses the whole file.">
                <textarea className="field h-24 w-full py-2 font-mono text-[12px]" value={csv} onChange={(e) => setCsv(e.target.value)} />
              </Field>
              <FormError error={save.error ?? importFile.error ?? submit.error} />
              <div className="flex flex-wrap gap-2">
                <button className="btn" disabled={!csv.trim() || importFile.isPending} onClick={() => importFile.mutate()}>Import</button>
                <button className="btn" disabled={!changed.length || save.isPending} onClick={() => save.mutate()}>Save amounts</button>
                <button className="btn btn-primary" disabled={Boolean(changed.length) || !run.computed.valid || submit.isPending} onClick={() => submit.mutate()}>Submit for approval</button>
                <button className="btn btn-danger" onClick={() => setRemoving(true)}>Delete</button>
              </div>
            </>
          )}
          {run.status === 'APPROVED' && can('payroll.manage') && <button className="btn btn-primary" onClick={() => setPaying(true)}>Pay</button>}
        </div>
      )}
      {paying && run && <PayDialog run={run} onClose={() => setPaying(false)} />}
      {removing && (
        <ConfirmDialog title="Delete this payroll draft" confirmLabel="Delete" danger pending={remove.isPending} error={remove.error} onCancel={() => setRemoving(false)} onConfirm={() => remove.mutate()}>
          The entered amounts are lost. A final settlement draft also returns the employee to active.
        </ConfirmDialog>
      )}
    </Drawer>
  );
}

export function dateLabel(value: string | null | undefined, locale: string) {
  return value ? formatDate(value, locale) : '—';
}
