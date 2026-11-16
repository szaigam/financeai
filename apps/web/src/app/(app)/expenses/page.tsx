'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ConfirmDialog, Card, Drawer, EmptyState, ErrorState, Field, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate, savedRate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { LedgerAnalysis } from '@/components/financial/ledger-analysis';

interface Line { key: number; categoryId: string; expenseDate: string; merchant: string; description: string; amount: string; receiptReference: string; justification: string }
let nextKey = 1;

function ClaimForm({ claim, onClose }: { claim: any | null; onClose: () => void }) {
  const { entity, currencies } = useWorkspace();
  const client = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const categories = useQuery<any[]>({ queryKey: ['expense-categories', entity.id], queryFn: () => api(`/expenses/categories?entityId=${entity.id}`) });
  const blank = (): Line => ({ key: nextKey++, categoryId: '', expenseDate: today, merchant: '', description: '', amount: '', receiptReference: '', justification: '' });
  const [form, setForm] = useState({
    claimDate: claim?.claim_date ?? today, purpose: claim?.purpose ?? '', currency: claim?.currency ?? entity.functional_currency,
    exchangeRate: claim ? String(Number(claim.exchange_rate)) : '1',
  });
  const [lines, setLines] = useState<Line[]>(() => claim?.lines.map((l: any) => ({
    key: nextKey++, categoryId: l.category_id, expenseDate: l.expense_date, merchant: l.merchant, description: l.description ?? '',
    amount: String(Number(l.amount)), receiptReference: l.receipt_reference ?? '', justification: l.justification ?? '',
  })) ?? [blank()]);
  const foreign = form.currency !== entity.functional_currency;
  const update = (key: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const changeCurrency = async (currency: string) => {
    if (currency === entity.functional_currency) return setForm((f) => ({ ...f, currency, exchangeRate: '1' }));
    setForm((f) => ({ ...f, currency, exchangeRate: '' }));
    const rate = await savedRate(currency, entity.functional_currency, form.claimDate);
    if (rate) setForm((f) => ({ ...f, exchangeRate: rate }));
  };
  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, entityId: entity.id, lines: lines.map(({ key: _key, ...l }) => ({ ...l, description: l.description || null, receiptReference: l.receiptReference || null, justification: l.justification || null })) };
      return claim ? api(`/expenses/${claim.id}`, { method: 'PATCH', body }) : api('/expenses', { method: 'POST', body });
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['expenses'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title={claim ? 'Edit claim' : 'New claim'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Purpose"><input required className="field w-full" maxLength={255} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Claim date"><input required type="date" className="field w-full" value={form.claimDate} onChange={(e) => setForm({ ...form, claimDate: e.target.value })} /></Field>
          <Field label="Currency">
            <select className="field w-full" value={form.currency} onChange={(e) => changeCurrency(e.target.value)}>
              {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </select>
          </Field>
          <Field label="Rate"><input required disabled={!foreign} inputMode="decimal" className="field tabular w-full text-end" value={form.exchangeRate} onChange={(e) => setForm({ ...form, exchangeRate: e.target.value })} /></Field>
        </div>
        {lines.map((line, index) => {
          const category = categories.data?.find((c) => c.id === line.categoryId);
          return (
            <fieldset key={line.key} className="space-y-2 rounded-control border border-line p-2.5">
              <legend className="px-1 text-[12px] text-ink-2">Expense {index + 1}</legend>
              <select required className="field w-full" aria-label={`Expense ${index + 1} category`} value={line.categoryId} onChange={(e) => update(line.key, { categoryId: e.target.value })}>
                <option value="">Select category</option>
                {categories.data?.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <div className="grid gap-2 sm:grid-cols-2">
                <input required type="date" className="field w-full" aria-label={`Expense ${index + 1} date`} value={line.expenseDate} onChange={(e) => update(line.key, { expenseDate: e.target.value })} />
                <input required className="field w-full" placeholder="Merchant" aria-label={`Expense ${index + 1} merchant`} value={line.merchant} onChange={(e) => update(line.key, { merchant: e.target.value })} />
                <input required inputMode="decimal" className="field tabular w-full text-end" placeholder="Amount" aria-label={`Expense ${index + 1} amount`} value={line.amount} onChange={(e) => update(line.key, { amount: e.target.value })} />
                <input className="field w-full" placeholder="Receipt reference" aria-label={`Expense ${index + 1} receipt`} value={line.receiptReference} onChange={(e) => update(line.key, { receiptReference: e.target.value })} />
              </div>
              <input className="field w-full" placeholder="Justification, if over policy or a genuine repeat" aria-label={`Expense ${index + 1} justification`} value={line.justification} onChange={(e) => update(line.key, { justification: e.target.value })} />
              {category && (category.limit_amount || category.receipt_required_above) && (
                <p className="text-[12px] text-ink-2">
                  Policy{category.limit_amount && <>: limit <Money value={category.limit_amount} /></>}{category.receipt_required_above && <>, receipt needed above <Money value={category.receipt_required_above} /></>}
                </p>
              )}
              {lines.length > 1 && <button type="button" className="btn" aria-label={`Remove expense ${index + 1}`} onClick={() => setLines((all) => all.filter((l) => l.key !== line.key))}><Trash2 size={14} aria-hidden /></button>}
            </fieldset>
          );
        })}
        <button type="button" className="btn" onClick={() => setLines((all) => [...all, blank()])}><Plus size={15} aria-hidden /> Add expense</button>
        <FormError error={save.error} />
        <div><button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save draft'}</button></div>
      </form>
    </Drawer>
  );
}

function ClaimView({ id, onEdit, onClose }: { id: string; onEdit: (claim: any) => void; onClose: () => void }) {
  const { entity, user, can } = useWorkspace();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<'submit' | 'pay' | null>(null);
  const [pay, setPay] = useState({ bankAccountId: '', date: new Date().toISOString().slice(0, 10) });
  const query = useQuery<any>({ queryKey: ['expenses', 'claim', id], queryFn: () => api(`/expenses/${id}`) });
  const banks = useQuery<any[]>({ queryKey: ['bank-accounts', entity.id], queryFn: () => api(`/bank-accounts?entityId=${entity.id}`), enabled: can('expenses.manage') });
  const act = useMutation({
    mutationFn: (action: 'submit' | 'pay') => (action === 'submit'
      ? api(`/expenses/${id}/submit`, { method: 'POST', body: {} })
      : api(`/expenses/${id}/reimburse`, { method: 'POST', body: pay })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['expenses'] });
      setDialog(null);
    },
  });
  const c = query.data;
  const mine = c?.employee_id === user.id;
  return (
    <Drawer title={c?.number ?? 'Expense claim'} onClose={onClose}>
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} />}
      {c && (
        <div className="space-y-3 text-[13px]">
          <div className="flex items-center gap-2"><StatusBadge status={c.status} /><span className="text-ink-2">{c.employee_name}</span></div>
          <p>{c.purpose}</p>
          <table className="fin-table">
            <thead><tr><th>Expense</th><th>Date</th><th className="num">Amount ({c.currency})</th></tr></thead>
            <tbody>
              {c.lines.map((l: any) => (
                <tr key={l.id}>
                  <td>{l.merchant}<span className="block text-[12px] text-ink-2">{l.category_name}{l.receipt_reference ? ` · ${l.receipt_reference}` : ''}</span>{l.justification && <span className="block text-[12px] text-ink-2">{l.justification}</span>}</td>
                  <td className="whitespace-nowrap">{formatDate(l.expense_date, user.locale)}</td>
                  <td className="num"><Money value={l.amount} /></td>
                </tr>
              ))}
              <tr className="subtotal"><td colSpan={2}>Total</td><td className="num"><Money value={c.total} /></td></tr>
            </tbody>
          </table>
          {c.status === 'REJECTED' && <p className="text-negative">The approver rejected this claim. Edit it to correct and resubmit.</p>}
          <div className="flex flex-wrap gap-2">
            {c.status === 'DRAFT' && mine && <button className="btn btn-primary" onClick={() => { act.reset(); setDialog('submit'); }}>Submit claim</button>}
            {['DRAFT', 'REJECTED'].includes(c.status) && mine && <button className="btn" onClick={() => onEdit(c)}>Edit</button>}
            {c.status === 'APPROVED' && can('expenses.manage') && <button className="btn btn-primary" onClick={() => { act.reset(); setDialog('pay'); }}>Reimburse</button>}
          </div>
        </div>
      )}
      {dialog === 'submit' && (
        <ConfirmDialog title="Submit claim" confirmLabel="Submit" pending={act.isPending} error={act.error} onCancel={() => setDialog(null)} onConfirm={() => act.mutate('submit')}>
          This checks policy and duplicates, then sends the claim to an approver.
        </ConfirmDialog>
      )}
      {dialog === 'pay' && (
        <ConfirmDialog
          title="Reimburse claim" confirmLabel="Send for approval" pending={act.isPending} error={act.error} onCancel={() => setDialog(null)} onConfirm={() => act.mutate('pay')}
          extra={(
            <div className="mt-3 space-y-2">
              <Field label="Bank account">
                <select className="field w-full" value={pay.bankAccountId} onChange={(e) => setPay({ ...pay, bankAccountId: e.target.value })}>
                  <option value="">Select</option>
                  {banks.data?.filter((b) => b.currency === c.currency).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
              <Field label="Payment date"><input type="date" className="field w-full" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
            </div>
          )}
        >
          This records the payment. It does not send money to the bank.
        </ConfirmDialog>
      )}
    </Drawer>
  );
}

function PoliciesDrawer({ onClose }: { onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const categories = useQuery<any[]>({ queryKey: ['expense-categories', entity.id], queryFn: () => api(`/expenses/categories?entityId=${entity.id}`) });
  const [edits, setEdits] = useState<Record<string, { limitAmount: string; receiptRequiredAbove: string }>>({});
  const save = useMutation({
    mutationFn: (id: string) => api(`/expenses/categories/${id}/policy`, { method: 'POST', body: { entityId: entity.id, ...edits[id] } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['expense-categories'] }),
  });
  const value = (c: any) => edits[c.id] ?? {
    limitAmount: c.limit_amount ? String(Number(c.limit_amount)) : '', receiptRequiredAbove: c.receipt_required_above ? String(Number(c.receipt_required_above)) : '',
  };
  return (
    <Drawer title={`Policies for ${entity.name}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-[13px] text-ink-2">Amounts are in {entity.functional_currency} and apply to this entity only. Leave a field empty for no rule.</p>
        <FormError error={save.error} />
        {categories.data?.map((c) => (
          <div key={c.id} className="flex flex-wrap items-end gap-2 border-b border-line pb-3">
            <span className="w-full text-[13px] font-medium">{c.name}</span>
            <Field label="Limit per line"><input inputMode="decimal" className="field tabular w-32 text-end" value={value(c).limitAmount} onChange={(e) => setEdits({ ...edits, [c.id]: { ...value(c), limitAmount: e.target.value } })} /></Field>
            <Field label="Receipt above"><input inputMode="decimal" className="field tabular w-32 text-end" value={value(c).receiptRequiredAbove} onChange={(e) => setEdits({ ...edits, [c.id]: { ...value(c), receiptRequiredAbove: e.target.value } })} /></Field>
            <button className="btn" disabled={!edits[c.id] || save.isPending} onClick={() => save.mutate(c.id)}>Save</button>
          </div>
        ))}
      </div>
    </Drawer>
  );
}

export default function ExpensesPage() {
  const { entity, user, can } = useWorkspace();
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [creating, setCreating] = useState(false);
  const [policies, setPolicies] = useState(false);
  const query = useQuery<any[]>({ queryKey: ['expenses', entity.id], queryFn: () => api(`/expenses?entityId=${entity.id}`) });
  return (
    <>
      <PageHeader
        title="Expenses"
        description={can('expenses.manage') ? `All claims for ${entity.name}.` : `Your claims for ${entity.name}.`}
        actions={<>
          {can('expenses.manage') && <button className="btn" onClick={() => setPolicies(true)}>Policies</button>}
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New claim</button>
        </>}
      />
      {can('expenses.manage') && <div className="mb-5"><LedgerAnalysis section="expenses" highlights={['total_expenses', 'revenue_growth', 'opex_growth', 'dol']} /></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No claims yet" />}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Number</th><th>Employee</th><th>Purpose</th><th>Date</th><th>Status</th><th className="num">Total</th></tr></thead>
              <tbody>
                {query.data!.map((c) => (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap"><button className="tabular text-accent hover:underline" onClick={() => setOpen(c.id)}>{c.number ?? 'Unnumbered'}</button></td>
                    <td className="whitespace-nowrap">{c.employee_name}</td><td>{c.purpose}</td>
                    <td className="whitespace-nowrap">{formatDate(c.claim_date, user.locale)}</td>
                    <td><StatusBadge status={c.status} /></td>
                    <td className="num">{c.currency} <Money value={c.total} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {policies && <PoliciesDrawer onClose={() => setPolicies(false)} />}
      {creating && <ClaimForm claim={null} onClose={() => setCreating(false)} />}
      {editing && <ClaimForm claim={editing} onClose={() => setEditing(null)} />}
      {open && !editing && <ClaimView id={open} onEdit={setEditing} onClose={() => setOpen(null)} />}
    </>
  );
}
