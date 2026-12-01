'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function WriteOff({ invoice, asOf, onDone }: { invoice: any; asOf: string; onDone: () => void }) {
  const [form, setForm] = useState({ reason: '', chargeTo: 'EXPENSE' });
  const save = useMutation({ mutationFn: () => api('/collections/write-offs', { method: 'POST', body: { invoiceId: invoice.document_id, date: asOf, ...form } }), onSuccess: onDone });
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-card bg-subtle p-3">
      <Field label="Reason"><input required className="field w-64" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
      <Field label="Charge to"><select className="field" value={form.chargeTo} onChange={(e) => setForm({ ...form, chargeTo: e.target.value })}><option value="EXPENSE">Bad-debt expense</option><option value="ALLOWANCE">Credit-loss allowance</option></select></Field>
      <button className="btn btn-danger" disabled={!form.reason || save.isPending} onClick={() => save.mutate()}>Write off <Money value={invoice.base_outstanding} /></button>
      <FormError error={save.error} />
    </div>
  );
}

export default function CollectionsPage() {
  const { entity, period, can, user } = useWorkspace();
  const client = useQueryClient();
  const asOf = period?.end_date ?? new Date().toISOString().slice(0, 10);
  const data = useQuery<any>({ queryKey: ['collections', entity.id, asOf], queryFn: () => api(`/collections?entityId=${entity.id}&asOf=${asOf}`) });
  const [letter, setLetter] = useState<any>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['collections'] });
  const remind = useMutation<any, Error, string>({ mutationFn: (partyId: string) => api('/collections/reminders', { method: 'POST', body: { entityId: entity.id, partyId, asOf } }), onSuccess: (r) => { setLetter(r); refresh(); } });
  const apply = useMutation({ mutationFn: (id: string) => api(`/collections/write-offs/${id}/apply`, { method: 'POST', body: {} }), onSuccess: refresh });
  const d = data.data;
  const manage = can('collections.manage');
  return (
    <>
      <PageHeader title="Collections & bad debts" description={`What customers owe at ${formatDate(asOf, user.locale)}, reminders sent and debts written off. Email is not connected, so reminder letters are printed or copied.`} />
      <FinancialContext />
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {!d && !data.error && <Card><Skeleton rows={8} /></Card>}
      {d && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {/* With no invoices recorded, what customers owe is the receivables balance in the ledger, not zero. */}
            {d.ledger && d.ledger.in_use === false ? (
              <div className="rounded-card border border-line bg-surface p-4"><p className="text-[12px] text-ink-2">Receivables in the ledger</p><p className="mt-1 text-[20px] font-semibold tabular"><Money value={d.ledger.balance} /></p>
                <p className="mt-1 text-[11px] text-ink-2">No customer invoices are recorded{Number(d.ledger.imported_balance) ? '; the balance comes from uploaded statements' : ''}, so it cannot be aged by customer.</p></div>
            ) : (
              <div className="rounded-card border border-line bg-surface p-4"><p className="text-[12px] text-ink-2">Owed by customers (open invoices)</p><p className="mt-1 text-[20px] font-semibold tabular"><Money value={d.total} /></p>
                {d.ledger && !d.ledger.reconciled && <p className="mt-1 text-[11px] text-warning">The receivables account holds <Money value={d.ledger.balance} />; see Financial Close.</p>}</div>
            )}
            <div className="rounded-card border border-line bg-surface p-4"><p className="text-[12px] text-ink-2">Customers overdue</p><p className="mt-1 text-[20px] font-semibold tabular">{d.ledger?.in_use === false ? 'n/a' : d.customers.length}</p>
              {d.ledger?.in_use === false && <p className="mt-1 text-[11px] text-ink-2">Needs customer invoices with due dates.</p>}</div>
            <div className="rounded-card border border-line bg-surface p-4"><p className="text-[12px] text-ink-2">Days sales outstanding, last twelve months</p>
              <p className="mt-1 text-[20px] font-semibold tabular">{d.dso?.value == null ? 'Not available' : `${Number(d.dso.value).toLocaleString(user.locale, { maximumFractionDigits: 1 })} days`}</p></div>
          </div>
          {letter && (
            <Card title={`${letter.label} ready to send`} actions={<span className="flex gap-2"><button className="btn" onClick={() => navigator.clipboard?.writeText(letter.letter)}>Copy</button><button className="btn" onClick={() => setLetter(null)}>Close</button></span>}>
              <pre className="whitespace-pre-wrap p-4 font-sans text-[13px]">{letter.letter}</pre>
            </Card>
          )}
          <Card title="Overdue customers">
            {d.customers.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Customer</th><th className="num">Owed</th><th className="num">Oldest overdue</th><th>Last reminder</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>{d.customers.map((c: any) => (
                    <Fragment key={c.party_id}>
                      <tr>
                        <td><button className="text-start text-accent hover:underline" onClick={() => setOpen(open === c.party_id ? null : c.party_id)}>{c.name}</button><span className="block text-[12px] text-ink-2">{c.invoices} overdue invoices</span></td>
                        <td className="num"><Money value={c.overdue} /></td><td className="num">{c.oldest_days} days</td>
                        <td>{c.last_level ? `Level ${c.last_level}, ${formatDate(c.last_sent, user.locale, user.timeZone)}` : 'None'}</td>
                        <td className="text-end">{manage && c.next_level && <button className="btn" disabled={remind.isPending} onClick={() => remind.mutate(c.party_id)}>Send {c.next_level.label.toLowerCase()}</button>}</td>
                      </tr>
                      {open === c.party_id && (
                        <tr key={`${c.party_id}-items`}><td colSpan={5} className="bg-subtle">
                          {c.items.map((i: any) => (
                            <div key={i.document_id} className="py-1 text-[13px]">
                              {i.number} due {formatDate(i.due_date, user.locale)}, <Money value={i.base_outstanding} /> outstanding, {i.days_overdue} days overdue
                              {manage && <button className="ms-3 text-negative hover:underline" onClick={() => setWriting(writing === i.document_id ? null : i.document_id)}>Write off</button>}
                              {writing === i.document_id && <WriteOff invoice={i} asOf={asOf} onDone={() => { setWriting(null); refresh(); }} />}
                            </div>
                          ))}
                        </td></tr>
                      )}
                    </Fragment>
                  ))}</tbody>
                </table>
              </div>
            ) : d.ledger?.in_use === false
              ? <EmptyState title="Overdue status needs customer invoices">The receivables balance has no invoices behind it, so which customers are overdue cannot be told. Record invoices under Accounts Receivable to age them.</EmptyState>
              : <EmptyState title="Nothing is overdue" />}
            <FormError error={remind.error} />
          </Card>
          <Card title="Write-offs">
            <p className="px-4 pt-3 text-[13px] text-ink-2">Each write-off is a credit note approved by a second person, then applied to the invoice. Tax relief on bad debts is not calculated.</p>
            {d.write_offs.length ? (
              <table className="fin-table">
                <thead><tr><th>Customer</th><th>Invoice</th><th className="num">Amount</th><th>Charged to</th><th>Credit note</th><th>Applied</th><th><span className="sr-only">Action</span></th></tr></thead>
                <tbody>{d.write_offs.map((w: any) => (
                  <tr key={w.id}>
                    <td>{w.customer}<span className="block text-[12px] text-ink-2">{w.reason}</span></td><td>{w.invoice_number}</td><td className="num"><Money value={w.amount} /></td>
                    <td>{w.charge_to === 'ALLOWANCE' ? 'Allowance' : 'Expense'}</td><td><StatusBadge status={w.credit_note_status} /></td><td>{w.allocation_status ? <StatusBadge status={w.allocation_status} /> : '—'}</td>
                    <td className="text-end">{manage && w.credit_note_status === 'POSTED' && (!w.allocation_status || w.allocation_status === 'REJECTED') && <button className="btn" onClick={() => apply.mutate(w.id)}>Apply to invoice</button>}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <EmptyState title="No write-offs" />}
            <FormError error={apply.error} />
          </Card>
          <p className="text-[13px] text-ink-2">Change the reminder wording and timing under Super Admin, Masters, Reminder letters. <Link className="text-accent hover:underline" href="/ledgers/ar">Open receivables</Link></p>
        </div>
      )}
    </>
  );
}
