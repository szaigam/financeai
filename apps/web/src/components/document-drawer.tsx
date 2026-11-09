'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { DimensionSelects, useDimensions } from '@/components/dimension-selects';
import { ConfirmDialog, Drawer, ErrorState, Field, FormError, Money, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate, savedRate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Line {
  key: number; accountId: string; description: string; quantity: string; unitPrice: string; dimensionIds: string[]; taxCodeId: string;
  itemId: string; warehouseId: string;
}
let nextKey = 1;
const blank = (): Line => ({ key: nextKey++, accountId: '', description: '', quantity: '1', unitPrice: '', dimensionIds: [], taxCodeId: '', itemId: '', warehouseId: '' });
const plain = (value: string) => String(Number(value));

function DocumentForm({ ledger, doc, onClose }: { ledger: any; doc: any | null; onClose: () => void }) {
  const { entity, period, currencies, documentTypes } = useWorkspace();
  const client = useQueryClient();
  const types = documentTypes.filter((t) => t.ledger_code === ledger.code && !t.is_system);
  const parties = useQuery<any[]>({ queryKey: ['parties', ledger.code], queryFn: () => api(`/subledger/${ledger.code}/parties`) });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const { types: dimensionTypes } = useDimensions();
  const taxCodes = useQuery<any[]>({ queryKey: ['tax-codes'], queryFn: () => api('/tax/codes') });
  const items = useQuery<any[]>({ queryKey: ['inventory', 'items'], queryFn: () => api('/inventory/items') });
  const warehouses = useQuery<any[]>({ queryKey: ['inventory', 'warehouses', entity.id], queryFn: () => api(`/inventory/warehouses?entityId=${entity.id}`) });
  const usableTax = (taxCodes.data ?? []).filter((c) => c.is_active && c.rates.some((r: any) => r.status === 'APPROVED'));
  const [form, setForm] = useState({
    typeCode: doc?.type_code ?? types[0]?.code ?? '', partyId: doc?.party_id ?? '',
    documentDate: doc?.document_date ?? period?.end_date ?? '', dueDate: doc?.due_date ?? '', reference: doc?.reference ?? '',
    narration: doc?.narration ?? '', currency: doc?.currency ?? entity.functional_currency,
    exchangeRate: doc ? plain(doc.exchange_rate) : '1', taxInclusive: Boolean(doc?.tax_inclusive),
  });
  const stocked = types.find((t) => t.code === form.typeCode)?.direction === 1;
  const [lines, setLines] = useState<Line[]>(() => doc?.lines.map((l: any) => ({
    key: nextKey++, accountId: l.account_id, description: l.description ?? '', quantity: plain(l.quantity), unitPrice: plain(l.unit_price), dimensionIds: l.dimension_ids, taxCodeId: l.tax_code_id ?? '', itemId: l.item_id ?? '', warehouseId: l.warehouse_id ?? '',
  })) ?? [blank()]);
  const [preview, setPreview] = useState<{ key: string; result?: any; error?: Error } | null>(null);
  const foreign = form.currency !== entity.functional_currency;

  const update = (key: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const changeCurrency = async (currency: string) => {
    if (currency === entity.functional_currency) return setForm((f) => ({ ...f, currency, exchangeRate: '1' }));
    setForm((f) => ({ ...f, currency, exchangeRate: '' }));
    const rate = await savedRate(currency, entity.functional_currency, form.documentDate);
    if (rate) setForm((f) => ({ ...f, exchangeRate: rate }));
  };
  const changeParty = (partyId: string) => {
    setForm((f) => ({ ...f, partyId }));
    const party = parties.data?.find((p) => p.id === partyId);
    if (party && party.currency !== form.currency) changeCurrency(party.currency);
  };

  const previewBody = useMemo(() => ({
    entityId: entity.id, currency: form.currency, exchangeRate: form.exchangeRate, documentDate: form.documentDate, taxInclusive: form.taxInclusive,
    lines: lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, taxCodeId: l.taxCodeId || null })),
  }), [entity.id, form.currency, form.exchangeRate, form.documentDate, form.taxInclusive, lines]);
  const previewKey = JSON.stringify(previewBody);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api('/subledger/documents/preview', { method: 'POST', body: previewBody, signal: controller.signal })
        .then((result) => setPreview({ key: previewKey, result }))
        .catch((e) => { if (e.name !== 'AbortError') setPreview({ key: previewKey, error: e }); });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // previewKey carries the content of previewBody.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);
  const fresh = preview?.key === previewKey ? preview.result : null;
  const previewError = preview?.key === previewKey ? preview.error : null;

  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...form, entityId: entity.id, dueDate: form.dueDate || null, reference: form.reference || null,
        lines: lines.map(({ key: _key, ...line }) => ({
          ...line, description: line.description || null, taxCodeId: line.taxCodeId || null, itemId: line.itemId || null, warehouseId: line.warehouseId || null,
        })),
      };
      return doc ? api(`/subledger/documents/${doc.id}`, { method: 'PATCH', body }) : api('/subledger/documents', { method: 'POST', body });
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['documents'] });
      client.invalidateQueries({ queryKey: ['document'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const canSave = fresh?.valid && form.partyId && form.narration.trim() && lines.every((l) => l.accountId || l.itemId) && !save.isPending;

  return (
    <Drawer title={doc ? `Edit ${doc.type_label.toLowerCase()}` : `New ${ledger.document_plural.toLowerCase().slice(0, -1)}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type">
            <select className="field w-full" value={form.typeCode} onChange={(e) => setForm({ ...form, typeCode: e.target.value })}>
              {types.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
            </select>
          </Field>
          <Field label={ledger.party_label}>
            <select required className="field w-full" value={form.partyId} onChange={(e) => changeParty(e.target.value)}>
              <option value="">Select</option>
              {parties.data?.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
            </select>
          </Field>
          <Field label="Date"><input required type="date" className="field w-full" value={form.documentDate} onChange={(e) => setForm({ ...form, documentDate: e.target.value })} /></Field>
          <Field label="Due date" hint="Leave empty to use the payment terms."><input type="date" className="field w-full" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
          <Field label="Currency">
            <select className="field w-full" value={form.currency} onChange={(e) => changeCurrency(e.target.value)}>
              {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </select>
          </Field>
          <Field label="Exchange rate" hint={foreign ? `To ${entity.functional_currency}` : undefined}>
            <input required disabled={!foreign} inputMode="decimal" className="field tabular w-full text-end" value={form.exchangeRate} onChange={(e) => setForm({ ...form, exchangeRate: e.target.value })} />
          </Field>
        </div>
        <Field label="Reference"><input className="field w-full" maxLength={64} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
        <Field label="Description"><input required className="field w-full" maxLength={500} value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
        <fieldset className="space-y-3">
          <legend className="text-[13px] font-medium">Lines</legend>
          {lines.map((line, index) => (
            <div key={line.key} className="space-y-2 rounded-control border border-line p-2.5">
              <select className="field w-full" aria-label={`Line ${index + 1} account`} value={line.accountId} onChange={(e) => update(line.key, { accountId: e.target.value })}>
                <option value="">Select account</option>
                {accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
              </select>
              {stocked && Boolean(items.data?.length) && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <select className="field w-full" aria-label={`Line ${index + 1} item`} value={line.itemId} onChange={(e) => {
                    const item = items.data?.find((i) => i.id === e.target.value);
                    update(line.key, { itemId: e.target.value, accountId: ledger.code === 'AP' && item ? item.inventory_account_id : line.accountId });
                  }}>
                    <option value="">No stock item</option>
                    {items.data?.filter((i) => i.is_active).map((i) => <option key={i.id} value={i.id}>{i.sku} {i.name}</option>)}
                  </select>
                  {line.itemId && (
                    <select required className="field w-full" aria-label={`Line ${index + 1} warehouse`} value={line.warehouseId} onChange={(e) => update(line.key, { warehouseId: e.target.value })}>
                      <option value="">Select warehouse</option>
                      {warehouses.data?.filter((w) => w.is_active).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                  )}
                </div>
              )}
              <input className="field w-full" placeholder="Line description" aria-label={`Line ${index + 1} description`} maxLength={255} value={line.description} onChange={(e) => update(line.key, { description: e.target.value })} />
              <div className="flex items-center gap-2">
                <input inputMode="decimal" className="field tabular w-24 text-end" aria-label={`Line ${index + 1} quantity`} value={line.quantity} onChange={(e) => update(line.key, { quantity: e.target.value })} />
                <span className="text-ink-2">×</span>
                <input inputMode="decimal" className="field tabular min-w-0 flex-1 text-end" placeholder="Unit price" aria-label={`Line ${index + 1} unit price`} value={line.unitPrice} onChange={(e) => update(line.key, { unitPrice: e.target.value })} />
                <button type="button" className="btn" aria-label={`Remove line ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines((all) => all.filter((l) => l.key !== line.key))}><Trash2 size={14} aria-hidden /></button>
              </div>
              {usableTax.length > 0 && (
                <select className="field w-full" aria-label={`Line ${index + 1} tax`} value={line.taxCodeId} onChange={(e) => update(line.key, { taxCodeId: e.target.value })}>
                  <option value="">No tax</option>
                  {usableTax.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}
                </select>
              )}
              {dimensionTypes.length > 0 && <DimensionSelects label={`Line ${index + 1}`} value={line.dimensionIds} onChange={(dimensionIds) => update(line.key, { dimensionIds })} />}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className="btn" onClick={() => setLines((all) => [...all, blank()])}><Plus size={15} aria-hidden /> Add line</button>
            {usableTax.length > 0 && (
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={form.taxInclusive} onChange={(e) => setForm({ ...form, taxInclusive: e.target.checked })} /> Prices include tax
              </label>
            )}
          </div>
        </fieldset>
        <p className="text-end text-[13px]" aria-live="polite">
          {fresh && Number(fresh.tax_total) > 0 && <span className="me-3 text-ink-2">Net <Money value={fresh.net_total} /> · Tax <Money value={fresh.tax_total} /></span>}
          Total ({form.currency}) <b>{fresh ? <Money value={fresh.total} /> : '…'}</b>
          {foreign && fresh && <span className="ms-3 text-ink-2">{entity.functional_currency} <Money value={fresh.base_total} /></span>}
        </p>
        <FormError error={previewError} />
        <FormError error={save.error} />
        <div className="flex items-center gap-2">
          <button className="btn btn-primary" disabled={!canSave}>{save.isPending ? 'Saving…' : 'Save draft'}</button>
          <span className="text-[12px] text-ink-2">Saving does not affect the ledger.</span>
        </div>
      </form>
    </Drawer>
  );
}

function DocumentView({ id, ledger, onEdit, onClose }: { id: string; ledger: any; onEdit: (doc: any) => void; onClose: () => void }) {
  const { user, can } = useWorkspace();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState<'submit' | 'delete' | null>(null);
  const query = useQuery<any>({ queryKey: ['document', id], queryFn: () => api(`/subledger/documents/${id}`) });
  const act = useMutation({
    mutationFn: (action: 'submit' | 'delete') => (action === 'delete'
      ? api(`/subledger/documents/${id}`, { method: 'DELETE' })
      : api(`/subledger/documents/${id}/submit`, { method: 'POST', body: {} })),
    onSuccess: (_result, action) => {
      client.invalidateQueries({ queryKey: ['documents'] });
      client.invalidateQueries({ queryKey: ['document', id] });
      setConfirm(null);
      if (action === 'delete') onClose();
    },
  });
  const d = query.data;
  return (
    <Drawer title={d ? `${d.type_label} ${d.number ?? ''}` : ledger.document_plural} onClose={onClose}>
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} />}
      {d && (
        <div className="space-y-3 text-[13px]">
          <div className="flex items-center gap-2"><StatusBadge status={d.status} /><span className="text-ink-2">{d.party_name}</span></div>
          <p>{d.narration}</p>
          <dl className="grid grid-cols-2 gap-2">
            <div><dt className="text-ink-2">Date</dt><dd>{formatDate(d.document_date, user.locale)}</dd></div>
            <div><dt className="text-ink-2">Due</dt><dd>{formatDate(d.due_date, user.locale)}</dd></div>
            <div><dt className="text-ink-2">Total ({d.currency})</dt><dd><Money value={d.total} /></dd></div>
            <div><dt className="text-ink-2">Rate</dt><dd className="tabular">{Number(d.exchange_rate)}</dd></div>
            {Number(d.tax_total) > 0 && <div><dt className="text-ink-2">Net</dt><dd><Money value={d.net_total} /></dd></div>}
            {Number(d.tax_total) > 0 && <div><dt className="text-ink-2">Tax</dt><dd><Money value={d.tax_total} /></dd></div>}
          </dl>
          <table className="fin-table">
            <thead><tr><th>Account</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {d.lines.map((l: any) => (
                <tr key={l.id}>
                  <td>{l.account_code} {l.account_name}{l.description && <span className="block text-[12px] text-ink-2">{l.description}</span>}{l.tax_code && <span className="block text-[12px] text-ink-2">{l.tax_code} {Number(l.tax_percent)}%</span>}</td>
                  <td className="num">{Number(l.quantity)}</td><td className="num">{Number(l.unit_price)}</td><td className="num"><Money value={l.amount} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {d.allocations.length > 0 && (
            <div>
              <p className="font-medium">Settled by</p>
              {d.allocations.map((a: any) => <p key={a.payment_id} className="text-ink-2">{a.number ?? 'Pending'} · {formatDate(a.payment_date, user.locale)} · <Money value={a.amount} /></p>)}
            </div>
          )}
          {d.journal_id && <Link className="text-accent hover:underline" href={`/accounts/journals/${d.journal_id}`}>View ledger journal and approval</Link>}
          {can('subledger.manage') && (
            <div className="flex flex-wrap gap-2">
              {d.status === 'DRAFT' && <button className="btn btn-primary" onClick={() => { act.reset(); setConfirm('submit'); }}>Submit for approval</button>}
              {['DRAFT', 'REJECTED'].includes(d.status) && <button className="btn" onClick={() => onEdit(d)}>Edit</button>}
              {d.status === 'DRAFT' && <button className="btn btn-danger" onClick={() => { act.reset(); setConfirm('delete'); }}>Delete</button>}
            </div>
          )}
          {d.status === 'REJECTED' && <p className="text-negative">The approver rejected this. Edit it to correct and resubmit.</p>}
        </div>
      )}
      {confirm === 'submit' && (
        <ConfirmDialog title="Submit for approval" confirmLabel="Submit" pending={act.isPending} error={act.error} onCancel={() => setConfirm(null)} onConfirm={() => act.mutate('submit')}>
          This creates a ledger journal and sends it to an approver. The document posts when that journal posts.
        </ConfirmDialog>
      )}
      {confirm === 'delete' && (
        <ConfirmDialog title="Delete draft" confirmLabel="Delete" danger pending={act.isPending} error={act.error} onCancel={() => setConfirm(null)} onConfirm={() => act.mutate('delete')}>
          This draft has never reached the ledger. Deleting it cannot be undone.
        </ConfirmDialog>
      )}
    </Drawer>
  );
}

export function DocumentDrawer({ ledger, id, onClose }: { ledger: any; id: string | 'new'; onClose: () => void }) {
  const [editing, setEditing] = useState<any | null>(null);
  if (id === 'new') return <DocumentForm ledger={ledger} doc={null} onClose={onClose} />;
  if (editing) return <DocumentForm ledger={ledger} doc={editing} onClose={() => setEditing(null)} />;
  return <DocumentView id={id} ledger={ledger} onEdit={setEditing} onClose={onClose} />;
}
