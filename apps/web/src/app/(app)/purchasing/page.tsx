'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Card, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const blankLine = { description: '', accountId: '', quantity: '1', unitPrice: '' };

function NewOrder({ onDone }: { onDone: (id: string) => void }) {
  const { entity } = useWorkspace();
  const vendors = useQuery<any[]>({ queryKey: ['parties', 'AP', entity.id], queryFn: () => api(`/subledger/AP/parties?entityId=${entity.id}`) });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const [form, setForm] = useState({ partyId: '', orderDate: new Date().toISOString().slice(0, 10), expectedDate: '', currency: entity.functional_currency, narration: '' });
  const [lines, setLines] = useState([{ ...blankLine }]);
  const setLine = (i: number, patch: object) => setLines(lines.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  const save = useMutation<any, Error>({
    mutationFn: () => api('/purchasing/orders', { method: 'POST', body: { entityId: entity.id, ...form, expectedDate: form.expectedDate || null, lines } }),
    onSuccess: (r) => onDone(r.id),
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Vendor">
        <select required className="field w-full" value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value })}>
          <option value="">Choose a vendor</option>
          {vendors.data?.filter((v) => v.is_active).map((v) => <option key={v.id} value={v.id}>{v.code} {v.name}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Order date"><input required type="date" className="field w-full" value={form.orderDate} onChange={(e) => setForm({ ...form, orderDate: e.target.value })} /></Field>
        <Field label="Expected"><input type="date" className="field w-full" value={form.expectedDate} onChange={(e) => setForm({ ...form, expectedDate: e.target.value })} /></Field>
        <Field label="Currency"><input required maxLength={3} className="field w-full" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} /></Field>
      </div>
      <Field label="What is being bought"><input required className="field w-full" value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_80px_100px_auto] items-end gap-2">
          <Field label="Item"><input required className="field w-full" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></Field>
          <Field label="Account">
            <select required className="field w-full" value={l.accountId} onChange={(e) => setLine(i, { accountId: e.target.value })}>
              <option value="">Choose</option>
              {accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select>
          </Field>
          <Field label="Quantity"><input required inputMode="decimal" className="field w-full" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></Field>
          <Field label="Unit price"><input required inputMode="decimal" className="field w-full" value={l.unitPrice} onChange={(e) => setLine(i, { unitPrice: e.target.value })} /></Field>
          <button type="button" className="btn" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, n) => n !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => setLines([...lines, { ...blankLine }])}>Add line</button>
      <div><button className="btn btn-primary" disabled={save.isPending}>Save draft</button></div>
      <FormError error={save.error} />
    </form>
  );
}

function Order({ id }: { id: string }) {
  const { can, user } = useWorkspace();
  const client = useQueryClient();
  const order = useQuery<any>({ queryKey: ['purchase-order', id], queryFn: () => api(`/purchasing/orders/${id}`) });
  const refresh = () => client.invalidateQueries({ queryKey: ['purchase-order'] }).then(() => client.invalidateQueries({ queryKey: ['purchase-orders'] }));
  const act = useMutation<any, Error, string>({ mutationFn: (action) => api(`/purchasing/orders/${id}/${action}`, { method: 'POST', body: {} }), onSuccess: refresh });
  const [receipt, setReceipt] = useState<{ date: string; reference: string; qty: Record<string, string> } | null>(null);
  const receive = useMutation<any, Error>({
    mutationFn: () => api(`/purchasing/orders/${id}/receipts`, { method: 'POST', body: {
      receiptDate: receipt!.date, reference: receipt!.reference || null,
      lines: Object.entries(receipt!.qty).filter(([, q]) => Number(q) > 0).map(([lineId, quantity]) => ({ lineId, quantity })),
    } }),
    onSuccess: () => { setReceipt(null); refresh(); },
  });
  const [billRef, setBillRef] = useState('');
  const bill = useMutation<any, Error>({
    mutationFn: () => api(`/purchasing/orders/${id}/bill`, { method: 'POST', body: { documentDate: new Date().toISOString().slice(0, 10), reference: billRef } }),
    onSuccess: () => { setBillRef(''); refresh(); },
  });
  const o = order.data;
  if (order.error) return <ErrorState error={order.error} onRetry={() => order.refetch()} />;
  if (!o) return <Skeleton rows={6} />;
  const manage = can('purchasing.manage');
  return (
    <div className="space-y-4 text-[13px]">
      <div className="flex flex-wrap items-center gap-2"><StatusBadge status={o.status} /><span>{o.vendor}</span><span className="text-ink-2">ordered {formatDate(o.order_date, user.locale)}</span></div>
      <p>{o.narration}</p>
      <table className="fin-table">
        <thead><tr><th>Item</th><th className="num">Ordered</th><th className="num">Received</th><th className="num">Price</th>{receipt && <th className="num">Receive now</th>}</tr></thead>
        <tbody>{o.lines.map((l: any) => (
          <tr key={l.id}>
            <td>{l.description}<span className="block text-[12px] text-ink-2">{l.account_code} {l.account_name}</span></td>
            <td className="num">{Number(l.quantity)}</td><td className="num">{Number(l.received)}</td><td className="num"><Money value={l.unit_price} /></td>
            {receipt && <td className="num"><input inputMode="decimal" className="field w-20 text-end" placeholder={String(Number(l.to_receive))} value={receipt.qty[l.id] ?? ''} onChange={(e) => setReceipt({ ...receipt, qty: { ...receipt.qty, [l.id]: e.target.value } })} /></td>}
          </tr>
        ))}</tbody>
      </table>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        <dt className="text-ink-2">Ordered</dt><dd className="text-end"><Money value={o.match.ordered_value} /></dd>
        <dt className="text-ink-2">Received</dt><dd className="text-end"><Money value={o.match.received_value} /></dd>
        <dt className="text-ink-2">Billed</dt><dd className="text-end"><Money value={o.match.billed_value} /></dd>
        <dt className="text-ink-2">Most that can be billed</dt><dd className="text-end"><Money value={o.match.limit} /></dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        {manage && o.status === 'DRAFT' && <button className="btn btn-primary" onClick={() => act.mutate('submit')}>Send for approval</button>}
        {can('purchasing.approve') && o.status === 'PENDING_APPROVAL' && <><button className="btn btn-primary" onClick={() => act.mutate('approve')}>Approve</button><button className="btn" onClick={() => act.mutate('reject')}>Return to preparer</button></>}
        {manage && o.status === 'APPROVED' && !receipt && <button className="btn" onClick={() => setReceipt({ date: new Date().toISOString().slice(0, 10), reference: '', qty: {} })}>Record goods received</button>}
        {manage && o.status === 'APPROVED' && <button className="btn" onClick={() => act.mutate('close')}>Close order</button>}
        {manage && ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(o.status) && !o.receipts.length && <button className="btn btn-danger" onClick={() => act.mutate('cancel')}>Cancel order</button>}
      </div>
      <FormError error={act.error} />
      {receipt && (
        <div className="flex flex-wrap items-end gap-2 rounded-card bg-subtle p-3">
          <Field label="Received on"><input type="date" className="field" value={receipt.date} onChange={(e) => setReceipt({ ...receipt, date: e.target.value })} /></Field>
          <Field label="Delivery note"><input className="field w-40" value={receipt.reference} onChange={(e) => setReceipt({ ...receipt, reference: e.target.value })} /></Field>
          <button className="btn btn-primary" disabled={receive.isPending} onClick={() => receive.mutate()}>Save receipt</button>
          <button className="btn" onClick={() => setReceipt(null)}>Cancel</button>
          <FormError error={receive.error} />
        </div>
      )}
      {can('subledger.manage') && ['APPROVED', 'CLOSED'].includes(o.status) && Number(o.match.unbilled_received) > 0 && (
        <div className="flex flex-wrap items-end gap-2 rounded-card bg-subtle p-3">
          <Field label="Vendor's invoice number"><input className="field w-48" value={billRef} onChange={(e) => setBillRef(e.target.value)} /></Field>
          <button className="btn btn-primary" disabled={!billRef || bill.isPending} onClick={() => bill.mutate()}>Draft bill for <Money value={o.match.unbilled_received} /></button>
          <FormError error={bill.error} />
        </div>
      )}
      {o.receipts.length > 0 && (
        <div><h3 className="mb-1 font-semibold">Goods received</h3>
          {o.receipts.map((r: any) => <p key={r.id}>{formatDate(r.receipt_date, user.locale)}{r.reference ? `, ${r.reference}` : ''}, {r.line_count} lines, by {r.created_by_name}</p>)}
        </div>
      )}
      {o.bills.length > 0 && (
        <div><h3 className="mb-1 font-semibold">Bills</h3>
          {o.bills.map((b: any) => <p key={b.id}><Link className="text-accent hover:underline" href={`/ledgers/ap?document=${b.id}`}>{b.number ?? 'Draft'}</Link> {b.reference}, <Money value={b.net_total} /> <StatusBadge status={b.status} /></p>)}
        </div>
      )}
    </div>
  );
}

export default function PurchasingPage() {
  const { entity, can, user } = useWorkspace();
  const client = useQueryClient();
  const orders = useQuery<any[]>({ queryKey: ['purchase-orders', entity.id], queryFn: () => api(`/purchasing/orders?entityId=${entity.id}`) });
  const duplicates = useQuery<any[]>({ queryKey: ['bill-duplicates', entity.id], queryFn: () => api(`/purchasing/duplicates?entityId=${entity.id}`) });
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="Orders approved by a second person, goods received against them, and bills drawn from what arrived. A bill linked to an order cannot be submitted above the value received plus the tolerance set by your administrator, and a vendor invoice number cannot be entered twice."
        actions={can('purchasing.manage') && <button className="btn btn-primary" onClick={() => setCreating(true)}>New order</button>}
      />
      <FinancialContext />
      <div className="space-y-4">
        <Card title="Orders">
          {orders.error && <ErrorState error={orders.error} onRetry={() => orders.refetch()} />}
          {!orders.data && !orders.error && <Skeleton rows={6} />}
          {orders.data && (orders.data.length ? (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Number</th><th>Vendor</th><th>Date</th><th>Description</th><th className="num">Value</th><th className="num">Receipts</th><th>Status</th></tr></thead>
                <tbody>{orders.data.map((o) => (
                  <tr key={o.id} className="cursor-pointer hover:bg-subtle" onClick={() => setOpen(o.id)}>
                    <td>{o.number ?? 'Draft'}</td><td>{o.vendor}</td><td>{formatDate(o.order_date, user.locale)}</td><td>{o.narration}</td>
                    <td className="num"><Money value={o.ordered_value} /></td><td className="num">{o.receipts}</td><td><StatusBadge status={o.status} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <EmptyState title="No purchase orders yet" />)}
        </Card>
        <Card title="Possible duplicate bills">
          <p className="px-4 pt-3 text-[13px] text-ink-2">Bills from the same vendor for the same amount close together. Check each pair; the same invoice number is already refused.</p>
          {duplicates.data?.length ? (
            <table className="fin-table">
              <thead><tr><th>Vendor</th><th className="num">Amount</th><th>First</th><th>Second</th></tr></thead>
              <tbody>{duplicates.data.map((d) => (
                <tr key={`${d.first_id}-${d.second_id}`}>
                  <td>{d.vendor}</td><td className="num"><Money value={d.total} /> {d.currency}</td>
                  <td>{d.first_number ?? 'Draft'} {d.first_reference}, {formatDate(d.first_date, user.locale)}</td>
                  <td>{d.second_number ?? 'Draft'} {d.second_reference}, {formatDate(d.second_date, user.locale)}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : duplicates.error ? <ErrorState error={duplicates.error} /> : <EmptyState title="Nothing looks duplicated" />}
        </Card>
      </div>
      {creating && <Drawer title="New purchase order" onClose={() => setCreating(false)}><NewOrder onDone={(id) => { setCreating(false); client.invalidateQueries({ queryKey: ['purchase-orders'] }); setOpen(id); }} /></Drawer>}
      {open && <Drawer title="Purchase order" onClose={() => setOpen(null)}><Order id={open} /></Drawer>}
    </>
  );
}
