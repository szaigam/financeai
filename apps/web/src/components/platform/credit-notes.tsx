'use client';

import { useState } from 'react';
import { Input, Problem, Section, op, useAct, useData } from './shared';

/** Credit notes against an organisation's invoices, and refunds recorded against its payments. */
export function TenantCreditNotes({ id }: { id: string }) {
  const tenant = useData<any>(`tenant-${id}`, `/tenants/${id}`);
  const { data, error } = useData<any>(`credit-notes-${id}`, `/tenants/${id}/credit-notes`);
  const [credit, setCredit] = useState({ invoiceId: '', reasonCode: '', full: true, subtotal: '', note: '' });
  const [refund, setRefund] = useState({ paymentId: '', creditNoteId: '', amount: '', reference: '' });
  const issue = useAct(() => op(`/invoices/${credit.invoiceId}/credit-notes`, 'POST', {
    reasonCode: credit.reasonCode, note: credit.note || null, full: credit.full, ...(credit.full ? {} : { subtotal: credit.subtotal }),
  }));
  const record = useAct(() => op(`/payments/${refund.paymentId}/refunds`, 'POST', { creditNoteId: refund.creditNoteId, amount: refund.amount, reference: refund.reference }));
  if (error) return <Problem error={error} />;
  if (!data || !tenant.data) return null;
  const creditable = (tenant.data.invoices ?? []).filter((i: any) => ['ISSUED', 'PAID'].includes(i.status));
  const payment = data.payments.find((p: any) => p.id === refund.paymentId);
  const notesForPayment = payment ? data.credit_notes.filter((c: any) => c.invoice_id === payment.invoice_id) : [];
  return (
    <Section title="Credit notes and refunds">
      <div className="grid gap-4 p-4 text-[13px] lg:grid-cols-2">
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); issue.mutate(undefined); }}>
          <p className="font-semibold">Issue a credit note</p>
          <select className="field" required value={credit.invoiceId} onChange={(e) => setCredit({ ...credit, invoiceId: e.target.value })}>
            <option value="">Invoice…</option>
            {creditable.map((i: any) => <option key={i.id} value={i.id}>{i.number}: {i.amount} {i.currency} ({i.status.toLowerCase()})</option>)}
          </select>
          <select className="field" required value={credit.reasonCode} onChange={(e) => setCredit({ ...credit, reasonCode: e.target.value })}>
            <option value="">Reason…</option>
            {data.reasons.map((r: any) => <option key={r.code} value={r.code} title={r.description}>{r.label}</option>)}
          </select>
          <label className="flex items-center gap-2"><input type="checkbox" checked={credit.full} onChange={(e) => setCredit({ ...credit, full: e.target.checked })} /> Credit everything still open on the invoice</label>
          {!credit.full && <Input label="Subtotal before tax (tax follows at the invoice's rate)" inputMode="decimal" required value={credit.subtotal} onChange={(e) => setCredit({ ...credit, subtotal: e.target.value })} />}
          <Input label="Note (optional)" value={credit.note} onChange={(e) => setCredit({ ...credit, note: e.target.value })} />
          <button className="btn" disabled={issue.isPending}>Issue credit note</button>
          <Problem error={issue.error} />
        </form>
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); record.mutate(undefined); }}>
          <p className="font-semibold">Record a refund</p>
          <p className="text-[12px] text-ink-2">Refunds are made in the payment gateway's dashboard or by bank transfer and recorded here with their reference. A refund needs a credit note on the invoice that was paid.</p>
          <select className="field" required value={refund.paymentId} onChange={(e) => setRefund({ ...refund, paymentId: e.target.value, creditNoteId: '' })}>
            <option value="">Payment…</option>
            {data.payments.map((p: any) => <option key={p.id} value={p.id}>{p.invoice_number ?? 'No invoice'}: {p.amount} {p.currency}, {p.refundable} refundable</option>)}
          </select>
          <select className="field" required value={refund.creditNoteId} onChange={(e) => setRefund({ ...refund, creditNoteId: e.target.value })}>
            <option value="">Credit note…</option>
            {notesForPayment.map((c: any) => <option key={c.id} value={c.id}>{c.number}: {c.amount} {c.currency}</option>)}
          </select>
          <Input label="Amount" inputMode="decimal" required value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value })} />
          <Input label="Reference (gateway refund id or bank reference)" required value={refund.reference} onChange={(e) => setRefund({ ...refund, reference: e.target.value })} />
          <button className="btn" disabled={record.isPending}>Record refund</button>
          <Problem error={record.error} />
        </form>
      </div>
      <CreditNoteTables creditNotes={data.credit_notes} refunds={data.refunds} />
    </Section>
  );
}

export function CreditNoteTables({ creditNotes, refunds }: { creditNotes: any[]; refunds: any[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="fin-table">
        <thead><tr><th>Credit note</th><th>Invoice</th><th>Reason</th><th className="num">Subtotal</th><th className="num">Tax</th><th className="num">Total</th><th>Issued</th></tr></thead>
        <tbody>
          {creditNotes.map((c) => (
            <tr key={c.id} title={c.note ?? undefined}>
              <td className="tabular">{c.number}</td><td className="tabular">{c.invoice_number}</td><td>{c.reason}</td>
              <td className="num">{c.subtotal}</td><td className="num">{c.tax_amount}</td><td className="num">{c.amount} {c.currency}</td>
              <td className="text-[12px]">{String(c.issued_at).slice(0, 10)} · {c.issued_by_name}</td>
            </tr>
          ))}
          {!creditNotes.length && <tr><td colSpan={7} className="text-ink-2">No credit notes.</td></tr>}
        </tbody>
      </table>
      {refunds.length > 0 && (
        <table className="fin-table">
          <thead><tr><th>Refund</th><th>Credit note</th><th className="num">Amount</th><th>Reference</th><th>Recorded</th></tr></thead>
          <tbody>
            {refunds.map((f) => (
              <tr key={f.id}>
                <td>{f.method.toLowerCase()}</td><td className="tabular">{f.credit_note_number}</td><td className="num">{f.amount} {f.currency}</td>
                <td className="tabular">{f.reference}</td><td className="text-[12px]">{String(f.created_at).slice(0, 10)} · {f.recorded_by_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
