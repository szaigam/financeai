'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { ConfirmDialog, Drawer, ErrorState, Field, FormError, Money, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate, savedRate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function PaymentForm({ ledger, payment, onClose }: { ledger: any; payment: any | null; onClose: () => void }) {
  const { entity, period, user, currencies } = useWorkspace();
  const client = useQueryClient();
  const parties = useQuery<any[]>({ queryKey: ['parties', ledger.code], queryFn: () => api(`/subledger/${ledger.code}/parties`) });
  const banks = useQuery<any[]>({ queryKey: ['bank-accounts', entity.id], queryFn: () => api(`/bank-accounts?entityId=${entity.id}`) });
  const [form, setForm] = useState({
    partyId: payment?.party_id ?? '', bankAccountId: payment?.bank_account_id ?? '',
    paymentDate: payment?.payment_date ?? period?.end_date ?? '', reference: payment?.reference ?? '',
    currency: payment?.currency ?? entity.functional_currency,
    exchangeRate: payment ? String(Number(payment.exchange_rate)) : '1', amount: payment ? String(Number(payment.amount)) : '',
  });
  const [allocated, setAllocated] = useState<Record<string, string>>(
    () => Object.fromEntries((payment?.allocations ?? []).map((a: any) => [a.document_id, String(Number(a.amount))])),
  );
  const foreign = form.currency !== entity.functional_currency;
  const open = useQuery<any[]>({
    queryKey: ['open-items', ledger.code, entity.id, form.partyId, form.currency, payment?.id],
    queryFn: () => api(`/subledger/${ledger.code}/open-items?entityId=${entity.id}&partyId=${form.partyId}&currency=${form.currency}${payment ? `&excludePaymentId=${payment.id}` : ''}`),
    enabled: Boolean(form.partyId),
  });

  const changeCurrency = async (currency: string) => {
    setAllocated({});
    if (currency === entity.functional_currency) return setForm((f) => ({ ...f, currency, exchangeRate: '1' }));
    setForm((f) => ({ ...f, currency, exchangeRate: '' }));
    const rate = await savedRate(currency, entity.functional_currency, form.paymentDate);
    if (rate) setForm((f) => ({ ...f, exchangeRate: rate }));
  };
  const changeParty = (partyId: string) => {
    setForm((f) => ({ ...f, partyId }));
    setAllocated({});
    const party = parties.data?.find((p) => p.id === partyId);
    if (party && party.currency !== form.currency) changeCurrency(party.currency);
  };

  const body = useMemo(() => ({
    ...form, entityId: entity.id, ledger: ledger.code, amount: form.amount || '0', bankAccountId: form.bankAccountId || null, reference: form.reference || null,
    allocations: Object.entries(allocated).filter(([, value]) => value).map(([documentId, amount]) => ({ documentId, amount })),
  }), [form, allocated, entity.id, ledger.code]);
  const bodyKey = JSON.stringify(body);
  const [preview, setPreview] = useState<{ key: string; result?: any; error?: Error } | null>(null);
  useEffect(() => {
    if (!form.partyId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api('/subledger/payments/preview', { method: 'POST', body, signal: controller.signal })
        .then((result) => setPreview({ key: bodyKey, result }))
        .catch((e) => { if (e.name !== 'AbortError') setPreview({ key: bodyKey, error: e }); });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // bodyKey carries the content of body.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyKey]);
  const fresh = preview?.key === bodyKey ? preview : null;

  const save = useMutation({
    mutationFn: () => (payment ? api(`/subledger/payments/${payment.id}`, { method: 'PATCH', body }) : api('/subledger/payments', { method: 'POST', body })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['payments'] });
      client.invalidateQueries({ queryKey: ['payment'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Drawer title={payment ? `Edit ${ledger.settlement_label.toLowerCase()}` : `New ${ledger.settlement_label.toLowerCase()}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={ledger.party_label}>
          <select required className="field w-full" value={form.partyId} onChange={(e) => changeParty(e.target.value)}>
            <option value="">Select</option>
            {parties.data?.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date"><input required type="date" className="field w-full" value={form.paymentDate} onChange={(e) => setForm({ ...form, paymentDate: e.target.value })} /></Field>
          <Field label="Reference"><input className="field w-full" maxLength={64} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
          <Field label="Currency">
            <select className="field w-full" value={form.currency} onChange={(e) => changeCurrency(e.target.value)}>
              {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </select>
          </Field>
          <Field label="Exchange rate" hint={foreign ? `To ${entity.functional_currency}` : undefined}>
            <input required disabled={!foreign} inputMode="decimal" className="field tabular w-full text-end" value={form.exchangeRate} onChange={(e) => setForm({ ...form, exchangeRate: e.target.value })} />
          </Field>
          <Field label="Bank account" hint="Not needed when only offsetting a credit.">
            <select className="field w-full" value={form.bankAccountId} onChange={(e) => setForm({ ...form, bankAccountId: e.target.value })}>
              <option value="">None</option>
              {banks.data?.filter((b) => b.is_active && b.currency === form.currency).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="Amount"><input inputMode="decimal" className="field tabular w-full text-end" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
        </div>
        {form.partyId && (
          <div>
            <p className="text-[13px] font-medium">Open items in {form.currency}</p>
            {open.data?.length === 0 && <p className="text-[13px] text-ink-2">Nothing open.</p>}
            {open.data?.map((item) => (
              <div key={item.id} className="mt-1 flex items-center gap-2 text-[13px]">
                <span className="min-w-0 flex-1">
                  {item.number} <span className="text-ink-2">· {item.type_label} · due {formatDate(item.due_date, user.locale)}</span>
                  <span className="block text-[12px] text-ink-2">{item.direction === -1 ? 'Credit' : 'Open'} <Money value={item.outstanding} /></span>
                </span>
                <button type="button" className="text-[12px] text-accent hover:underline" onClick={() => setAllocated((a) => ({ ...a, [item.id]: String(Number(item.outstanding)) }))}>All</button>
                <input inputMode="decimal" aria-label={`Allocate to ${item.number}`} className="field tabular w-28 text-end" value={allocated[item.id] ?? ''} onChange={(e) => setAllocated((a) => ({ ...a, [item.id]: e.target.value }))} />
              </div>
            ))}
          </div>
        )}
        <div className="text-end text-[13px]" aria-live="polite">
          {fresh?.result && (
            <>
              <p>Unapplied ({form.currency}) <b><Money value={fresh.result.unapplied} /></b></p>
              {Number(fresh.result.fx_difference) !== 0 && <p className="text-ink-2">Exchange difference ({entity.functional_currency}) <Money value={fresh.result.fx_difference} signed /></p>}
            </>
          )}
          <FormError error={fresh?.error} />
        </div>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={!fresh?.result || save.isPending}>{save.isPending ? 'Saving…' : 'Save draft'}</button>
      </form>
    </Drawer>
  );
}

function PaymentView({ id, ledger, onEdit, onClose }: { id: string; ledger: any; onEdit: (p: any) => void; onClose: () => void }) {
  const { user, can } = useWorkspace();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const query = useQuery<any>({ queryKey: ['payment', id], queryFn: () => api(`/subledger/payments/${id}`) });
  const act = useMutation({
    mutationFn: () => api(`/subledger/payments/${id}/submit`, { method: 'POST', body: {} }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['payments'] });
      client.invalidateQueries({ queryKey: ['payment', id] });
      setConfirm(false);
    },
  });
  const p = query.data;
  return (
    <Drawer title={p ? `${ledger.settlement_label} ${p.number ?? ''}` : ledger.settlement_label} onClose={onClose}>
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} />}
      {p && (
        <div className="space-y-3 text-[13px]">
          <div className="flex items-center gap-2"><StatusBadge status={p.status} /><span className="text-ink-2">{p.party_name}</span></div>
          <dl className="grid grid-cols-2 gap-2">
            <div><dt className="text-ink-2">Date</dt><dd>{formatDate(p.payment_date, user.locale)}</dd></div>
            <div><dt className="text-ink-2">Amount ({p.currency})</dt><dd><Money value={p.amount} /></dd></div>
            <div><dt className="text-ink-2">Unapplied</dt><dd><Money value={p.unapplied} /></dd></div>
            <div><dt className="text-ink-2">Rate</dt><dd className="tabular">{Number(p.exchange_rate)}</dd></div>
          </dl>
          {p.allocations.map((a: any) => <p key={a.document_id} className="text-ink-2">{a.number} · {a.type_label} · <Money value={a.amount} /></p>)}
          {p.journal_id && <Link className="block text-accent hover:underline" href={`/accounts/journals/${p.journal_id}`}>View ledger journal and approval</Link>}
          {can('subledger.manage') && (
            <div className="flex gap-2">
              {p.status === 'DRAFT' && <button className="btn btn-primary" onClick={() => { act.reset(); setConfirm(true); }}>Submit for approval</button>}
              {['DRAFT', 'REJECTED'].includes(p.status) && <button className="btn" onClick={() => onEdit(p)}>Edit</button>}
            </div>
          )}
        </div>
      )}
      {confirm && (
        <ConfirmDialog title="Submit for approval" confirmLabel="Submit" pending={act.isPending} error={act.error} onCancel={() => setConfirm(false)} onConfirm={() => act.mutate()}>
          This creates a ledger journal and sends it to an approver. Allocations apply when it posts.
        </ConfirmDialog>
      )}
    </Drawer>
  );
}

export function PaymentDrawer({ ledger, id, onClose }: { ledger: any; id: string | 'new'; onClose: () => void }) {
  const [editing, setEditing] = useState<any | null>(null);
  if (id === 'new') return <PaymentForm ledger={ledger} payment={null} onClose={onClose} />;
  if (editing) return <PaymentForm ledger={ledger} payment={editing} onClose={() => setEditing(null)} />;
  return <PaymentView id={id} ledger={ledger} onEdit={setEditing} onClose={onClose} />;
}
