'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, use, useState } from 'react';
import { Card, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Movement = 'drawdown' | 'repayment' | 'rate' | 'accrual';

function MovementDrawer({ kind, facility, onClose }: { kind: Movement; facility: any; onClose: () => void }) {
  const { entity, periods } = useWorkspace();
  const client = useQueryClient();
  const banks = useQuery<any[]>({ queryKey: ['bank-accounts', entity.id], queryFn: () => api(`/bank-accounts?entityId=${entity.id}`), enabled: kind === 'drawdown' || kind === 'repayment' });
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), amount: '', principal: '0', interest: '0', bankAccountId: '', interestRate: String(facility.interest_rate), note: '', periodId: periods[0]?.id ?? '' });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const body = {
    drawdown: { date: form.date, amount: form.amount, bankAccountId: form.bankAccountId },
    repayment: { date: form.date, principal: form.principal, interest: form.interest, bankAccountId: form.bankAccountId },
    rate: { interestRate: form.interestRate, note: form.note },
    accrual: { periodId: form.periodId },
  }[kind];
  const save = useMutation({
    mutationFn: () => api(`/treasury/facilities/${facility.id}/${kind}`, { method: 'POST', body }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ['facility', facility.id] }); client.invalidateQueries({ queryKey: ['treasury'] }); onClose(); },
  });
  const title = { drawdown: 'Record drawdown', repayment: 'Record repayment', rate: 'Change interest rate', accrual: 'Accrue interest' }[kind];
  const bank = (
    <Field label="Bank account">
      <select required className="field w-full" value={form.bankAccountId} onChange={set('bankAccountId')}>
        <option value="">Choose…</option>
        {banks.data?.filter((b) => b.currency === facility.currency).map((b) => <option key={b.id} value={b.id}>{b.name} ({b.currency})</option>)}
      </select>
    </Field>
  );
  return (
    <Drawer title={title} onClose={onClose}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="space-y-3">
        {(kind === 'drawdown' || kind === 'repayment') && <Field label="Date"><input required type="date" className="field w-full" value={form.date} onChange={set('date')} /></Field>}
        {kind === 'drawdown' && <><Field label="Amount"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.amount} onChange={set('amount')} /></Field>{bank}</>}
        {kind === 'repayment' && (
          <>
            <Field label="Principal"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.principal} onChange={set('principal')} /></Field>
            <Field label="Interest"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.interest} onChange={set('interest')} /></Field>
            {bank}
          </>
        )}
        {kind === 'rate' && (
          <>
            <Field label="New rate %"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.interestRate} onChange={set('interestRate')} /></Field>
            <Field label="Why it changed"><input required className="field w-full" value={form.note} onChange={set('note')} /></Field>
          </>
        )}
        {kind === 'accrual' && (
          <Field label="Period"><select required className="field w-full" value={form.periodId} onChange={set('periodId')}>{periods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        )}
        {kind !== 'rate' && <p className="text-[12px] text-ink-2">This creates a journal for a second person to approve.</p>}
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : title}</button>
      </form>
    </Drawer>
  );
}

export default function FacilityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user, can } = useWorkspace();
  const [drawer, setDrawer] = useState<Movement | null>(null);
  const query = useQuery<any>({ queryKey: ['facility', id], queryFn: ({ signal }) => api(`/treasury/facilities/${id}`, { signal }) });
  const f = query.data?.facility;
  const position = query.data?.position;
  return (
    <>
      <PageHeader
        title={f?.name ?? 'Facility'}
        description={<Link href="/treasury/facilities" className="inline-flex items-center gap-1 text-accent hover:underline"><ArrowLeft size={13} aria-hidden /> Debt facilities</Link>}
        actions={can('treasury.manage') && f && (
          <>
            <button className="btn" onClick={() => setDrawer('accrual')}>Accrue interest</button>
            {f.rate_basis === 'FLOATING' && <button className="btn" onClick={() => setDrawer('rate')}>Change rate</button>}
            <button className="btn" onClick={() => setDrawer('repayment')}>Record repayment</button>
            <button className="btn btn-primary" onClick={() => setDrawer('drawdown')}>Record drawdown</button>
          </>
        )}
      />
      <FinancialContext />
      {query.error && <Card><ErrorState error={query.error} onRetry={() => query.refetch()} /></Card>}
      {!f && !query.error && <Card><Skeleton rows={10} /></Card>}
      {f && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[['Limit', f.limit_amount], ['Outstanding', position?.outstanding], ['Undrawn', position?.undrawn], ['Accrued interest', position?.accrued_interest]].map(([label, value]) => (
              <div key={label} className="rounded-card border border-line bg-surface p-4"><p className="text-[12px] text-ink-2">{label}</p><p className="mt-1 text-[20px] font-semibold tabular"><Money value={value} /></p></div>
            ))}
          </div>
          <Card title="Terms" className="mb-4">
            <dl className="grid gap-3 p-4 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
              {[['Code', f.code], ['Lender', f.lender], ['Rate', `${f.interest_rate}%`], ['Committed', f.is_committed ? 'Yes' : 'No'], ['Start', formatDate(f.start_date, user.locale)], ['Maturity', formatDate(f.maturity_date, user.locale)]].map(([label, value]) => (
                <div key={label}><dt className="text-ink-2">{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
          </Card>
          <Card title="Movements" className="mb-4">
            {query.data.transactions.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Date</th><th>Movement</th><th className="num">Principal</th><th className="num">Interest</th><th>Status</th><th>Journal</th></tr></thead>
                  <tbody>{query.data.transactions.map((t: any, idx: number) => (
                    <tr key={t.id ? `${t.id}-${idx}` : `txn-${idx}`}>
                      <td className="whitespace-nowrap">{formatDate(t.txn_date, user.locale)}</td><td>{t.kind_label}</td><td className="num"><Money value={t.principal} /></td><td className="num"><Money value={t.interest} /></td>
                      <td><StatusBadge status={t.status} /></td><td>{t.journal_id ? <Link className="text-accent hover:underline" href={`/accounts/journals/${t.journal_id}`}>Open</Link> : '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <EmptyState title="No movements yet">Record a drawdown to begin.</EmptyState>}
          </Card>
          {query.data.schedule.length > 0 && (
            <Card title="Repayment schedule">
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>No.</th><th>Due</th><th className="num">Opening</th><th className="num">Principal</th><th className="num">Interest</th><th className="num">Payment</th><th className="num">Closing</th></tr></thead>
                  <tbody>{query.data.schedule.map((l: any, idx: number) => (
                    <tr key={l.line_no ? `${l.line_no}-${idx}` : `line-${idx}`}><td>{l.line_no}</td><td className="whitespace-nowrap">{formatDate(l.due_date, user.locale)}</td><td className="num"><Money value={l.opening_balance} /></td><td className="num"><Money value={l.principal} /></td><td className="num"><Money value={l.interest} /></td><td className="num"><Money value={l.payment} /></td><td className="num"><Money value={l.closing_balance} /></td></tr>
                  ))}</tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
      {drawer && f && <MovementDrawer kind={drawer} facility={f} onClose={() => setDrawer(null)} />}
    </>
  );
}
