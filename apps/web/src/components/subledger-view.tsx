'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Plus, Scale, Wallet } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { DocumentDrawer } from '@/components/document-drawer';
import { PaymentDrawer } from '@/components/payment-drawer';
import {
  Card, CheckBadge, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Pagination, Skeleton, StatusBadge,
} from '@/components/ui';
import { DeleteButton } from '@/components/delete-button';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { LedgerAnalysis } from '@/components/financial/ledger-analysis';
import { RegisterAgreement } from '@/components/financial/register-agreement';

const LIMIT = 25;
type Tab = 'documents' | 'payments' | 'parties' | 'aging';

function usePagedList(ledger: any, kind: 'documents' | 'payments') {
  const { entity } = useWorkspace();
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [entity.id, ledger.code]);
  const query = useQuery<any>({
    queryKey: [kind, ledger.code, entity.id, offset],
    queryFn: ({ signal }) => api(`/subledger/${ledger.code}/${kind}?entityId=${entity.id}&limit=${LIMIT}&offset=${offset}`, { signal }),
    placeholderData: keepPreviousData,
  });
  return { query, offset, setOffset };
}

function Documents({ ledger }: { ledger: any }) {
  const { entity, user, can } = useWorkspace();
  const { query, offset, setOffset } = usePagedList(ledger, 'documents');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setOpen(new URLSearchParams(window.location.search).get('document')), []);
  return (
    <>
      {can('subledger.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setOpen('new')}><Plus size={15} aria-hidden /> New</button></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.rows.length === 0 && <EmptyState title={`No ${ledger.document_plural.toLowerCase()} yet`} />}
        {query.data?.rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Number</th><th>Type</th><th>{ledger.party_label}</th><th>Date</th><th>Due</th><th>Status</th><th className="num">Total</th><th className="num">{entity.functional_currency}</th><th className="text-end">Actions</th></tr></thead>
              <tbody>
                {query.data.rows.map((d: any) => (
                  <tr key={d.id} className="hover:bg-subtle/40">
                    <td className="whitespace-nowrap"><button className="tabular text-accent hover:underline font-medium" onClick={() => setOpen(d.id)}>{d.number ?? 'Unnumbered'}</button></td>
                    <td className="whitespace-nowrap">{d.type_label}</td>
                    <td>{d.party_name}</td>
                    <td className="whitespace-nowrap">{formatDate(d.document_date, user.locale)}</td>
                    <td className="whitespace-nowrap">{formatDate(d.due_date, user.locale)}</td>
                    <td><StatusBadge status={d.status} /></td>
                    <td className="num font-mono">{d.currency} <Money value={d.total} /></td>
                    <td className="num font-semibold font-mono"><Money value={d.base_total} /></td>
                    <td className="space-x-3 whitespace-nowrap text-end">
                      {['DRAFT', 'REJECTED'].includes(d.status) && can('subledger.manage') && (
                        <>
                          <button className="text-accent hover:underline font-medium" onClick={() => setOpen(d.id)}>Edit</button>
                          <DeleteButton path={`/subledger/documents/${d.id}`} name={`${d.type_label} ${d.number ?? ''}`} invalidate={['documents']} />
                        </>
                      )}
                      {!['DRAFT', 'REJECTED'].includes(d.status) && (
                        <button className="text-ink-2 hover:text-ink hover:underline font-medium" onClick={() => setOpen(d.id)}>View</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {query.data && <Pagination total={query.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />}
      </Card>
      {open && <DocumentDrawer ledger={ledger} id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Payments({ ledger }: { ledger: any }) {
  const { user, can } = useWorkspace();
  const { query, offset, setOffset } = usePagedList(ledger, 'payments');
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {can('subledger.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setOpen('new')}><Plus size={15} aria-hidden /> New {ledger.settlement_label.toLowerCase()}</button></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.rows.length === 0 && <EmptyState title={`No ${ledger.settlement_plural.toLowerCase()} yet`} />}
        {query.data?.rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Number</th><th>{ledger.party_label}</th><th>Date</th><th>Reference</th><th>Status</th><th className="num">Amount</th><th className="num">Unapplied</th><th className="text-end">Actions</th></tr></thead>
              <tbody>
                {query.data.rows.map((p: any) => (
                  <tr key={p.id} className="hover:bg-subtle/40">
                    <td className="whitespace-nowrap"><button className="tabular text-accent hover:underline font-medium" onClick={() => setOpen(p.id)}>{p.number ?? 'Unnumbered'}</button></td>
                    <td>{p.party_name}</td>
                    <td className="whitespace-nowrap">{formatDate(p.payment_date, user.locale)}</td>
                    <td>{p.reference ?? '—'}</td>
                    <td><StatusBadge status={p.status} /></td>
                    <td className="num font-mono">{p.currency} <Money value={p.amount} /></td>
                    <td className="num font-semibold font-mono"><Money value={p.unapplied} /></td>
                    <td className="space-x-3 whitespace-nowrap text-end">
                      <button className="text-accent hover:underline font-medium" onClick={() => setOpen(p.id)}>Inspect / Apply</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {query.data && <Pagination total={query.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />}
      </Card>
      {open && <PaymentDrawer ledger={ledger} id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function PartyForm({ ledger, party, onClose }: { ledger: any; party: any | null; onClose: () => void }) {
  const { currencies, entity } = useWorkspace();
  const client = useQueryClient();
  const [creditLimit, setCreditLimit] = useState(party?.credit_limit ? String(Number(party.credit_limit)) : '');
  const [form, setForm] = useState({
    code: party?.code ?? '', name: party?.name ?? '', taxId: party?.tax_id ?? '', email: party?.email ?? '',
    paymentTermsDays: String(party?.payment_terms_days ?? 30),
    currency: party?.currency ?? entity.functional_currency, isActive: party ? Boolean(party.is_active) : true,
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: async () => {
      const { code, isActive, ...rest } = form;
      const saved = party
        ? await api(`/subledger/parties/${party.id}`, { method: 'PATCH', body: { ...rest, isActive } }).then(() => party)
        : await api(`/subledger/${ledger.code}/parties`, { method: 'POST', body: { code, ...rest } });
      if (ledger.code === 'AR') await api(`/subledger/parties/${saved.id}/credit-limit`, { method: 'POST', body: { entityId: entity.id, creditLimit } });
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['parties', ledger.code] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title={party ? `Edit ${party.name}` : `New ${ledger.party_label.toLowerCase()}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Code"><input required disabled={Boolean(party)} className="field w-full" value={form.code} onChange={set('code')} /></Field>
        <Field label="Legal name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tax ID"><input className="field w-full" value={form.taxId} onChange={set('taxId')} /></Field>
          <Field label="Email"><input type="email" className="field w-full" value={form.email} onChange={set('email')} /></Field>
          <Field label="Payment terms (days)"><input required inputMode="numeric" className="field w-full" value={form.paymentTermsDays} onChange={set('paymentTermsDays')} /></Field>
          <Field label="Default currency">
            <select className="field w-full" value={form.currency} onChange={set('currency')}>
              {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </select>
          </Field>
          {ledger.code === 'AR' && <Field label={`Credit limit (${entity.functional_currency})`} hint={`For ${entity.name} only. Empty means no limit.`}><input inputMode="decimal" className="field tabular w-full text-end" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} /></Field>}
        </div>
        {party && (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Available for new documents
          </label>
        )}
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
      </form>
    </Drawer>
  );
}

function PartyStatement({ party, onClose }: { party: any; onClose: () => void }) {
  const { entity, period, user } = useWorkspace();
  const [from, setFrom] = useState(`${(period?.end_date ?? '').slice(0, 4)}-01-01`);
  const [to, setTo] = useState(period?.end_date ?? '');
  const query = useQuery<any>({
    queryKey: ['statement', party.id, entity.id, from, to],
    queryFn: () => api(`/subledger/parties/${party.id}/statement?entityId=${entity.id}&from=${from}&to=${to}`),
    enabled: Boolean(from && to),
  });
  return (
    <Drawer title={`Statement: ${party.name}`} onClose={onClose}>
      <div className="mb-3 flex gap-2">
        <Field label="From"><input type="date" className="field" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="field" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} />}
      {query.data && (
        <table className="fin-table">
          <thead><tr><th>Date</th><th>Entry</th><th className="num">Raised</th><th className="num">Cleared</th><th className="num">Balance ({entity.functional_currency})</th></tr></thead>
          <tbody>
            <tr><td colSpan={4}>Opening balance</td><td className="num font-medium"><Money value={query.data.opening_balance} /></td></tr>
            {query.data.rows.map((r: any) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{formatDate(r.entry_date, user.locale)}</td>
                <td>{r.number ?? ''}<span className="block text-[12px] text-ink-2">{r.type_label}</span></td>
                <td className="num"><Money value={String(r.raised)} /></td>
                <td className="num"><Money value={String(r.cleared)} /></td>
                <td className="num"><Money value={r.balance} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Drawer>
  );
}

function Parties({ ledger }: { ledger: any }) {
  const { can, entity } = useWorkspace();
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  const [statement, setStatement] = useState<any | null>(null);
  const query = useQuery<any[]>({ queryKey: ['parties', ledger.code, entity.id], queryFn: () => api(`/subledger/${ledger.code}/parties?entityId=${entity.id}`) });
  const manage = can('subledger.manage');
  return (
    <>
      {manage && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setEditing(null)}><Plus size={15} aria-hidden /> New {ledger.party_label.toLowerCase()}</button></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title={`No ${ledger.party_plural.toLowerCase()} yet`} />}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Code</th><th>Name</th><th>Currency</th><th className="num">Terms (days)</th><th className="num">Credit limit</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {query.data!.map((p) => (
                  <tr key={p.id}>
                    <td className="tabular">{p.code}</td><td>{p.name}</td><td>{p.currency}</td>
                    <td className="num">{p.payment_terms_days}</td>
                    <td className="num">{p.credit_limit ? <Money value={p.credit_limit} /> : '—'}</td>
                    <td>{p.is_active ? 'Active' : 'Inactive'}</td>
                    <td className="whitespace-nowrap text-end">
                      <button className="text-accent hover:underline" onClick={() => setStatement(p)}>Statement</button>
                      {manage && <button className="ms-3 text-accent hover:underline" onClick={() => setEditing(p)}>Edit</button>}
                      {manage && <span className="ms-3"><DeleteButton path={`/subledger/parties/${p.id}`} name={p.name} invalidate={['parties']} /></span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing !== undefined && <PartyForm ledger={ledger} party={editing} onClose={() => setEditing(undefined)} />}
      {statement && <PartyStatement party={statement} onClose={() => setStatement(null)} />}
    </>
  );
}

function Aging({ ledger }: { ledger: any }) {
  const { entity, period, can } = useWorkspace();
  const [asOf, setAsOf] = useState(period?.end_date ?? new Date().toISOString().slice(0, 10));
  useEffect(() => { if (period) setAsOf(period.end_date); }, [period]);
  const aging = useQuery<any>({
    queryKey: ['aging', ledger.code, entity.id, asOf],
    queryFn: () => api(`/subledger/${ledger.code}/aging?entityId=${entity.id}&asOf=${asOf}`), enabled: can('reports.read'),
  });
  const check = useQuery<any>({
    queryKey: ['control-rec', ledger.code, entity.id, asOf],
    queryFn: () => api(`/subledger/${ledger.code}/reconciliation?entityId=${entity.id}&asOf=${asOf}`), enabled: can('reports.read'),
  });
  const data = aging.data;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <Field label="As of"><input type="date" className="field" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
        {check.data && (
          <div className="text-[13px]">
            <RegisterAgreement reconciled={check.data.reconciled} uncovered={check.data.uncovered} register={`${ledger.label.toLowerCase()} sub-ledger`} good="Agrees to the control account" bad="Differs from the control account" />
            {!check.data.reconciled && <p className="mt-1 text-ink-2">Subledger <Money value={check.data.subledger_total} /> · Control <Money value={check.data.control_balance} /> · Difference <Money value={check.data.difference} /></p>}
          </div>
        )}
      </div>
      {data && (
        <div className="mb-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="group relative rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-all duration-200 hover:shadow-md hover:border-blue-300">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[12px] font-semibold text-slate-700 truncate">Total Outstanding</span>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-blue-50 text-blue-600">
                <Wallet size={14} />
              </span>
            </div>
            <div className="text-[22px] font-extrabold text-slate-900 tracking-tight font-mono">
              <Money value={data.total} />
            </div>
            <p className="mt-1 text-[11px] text-slate-500 truncate">{data.rows.length} active {ledger.party_plural.toLowerCase()}</p>
          </div>

          <div className="group relative rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-all duration-200 hover:shadow-md hover:border-emerald-300">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[12px] font-semibold text-slate-700 truncate">Current (Not Overdue)</span>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-emerald-50 text-emerald-600">
                <CheckCircle2 size={14} />
              </span>
            </div>
            <div className="text-[22px] font-extrabold text-slate-900 tracking-tight font-mono">
              <Money value={data.totals?.[data.buckets?.[0]] ?? '0.00'} />
            </div>
            <p className="mt-1 text-[11px] text-emerald-600 truncate">Within standard payment terms</p>
          </div>

          <div className="group relative rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-all duration-200 hover:shadow-md hover:border-amber-300">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[12px] font-semibold text-slate-700 truncate">Past Due / Overdue</span>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-amber-50 text-amber-600">
                <AlertTriangle size={14} />
              </span>
            </div>
            <div className="text-[22px] font-extrabold text-slate-900 tracking-tight font-mono">
              <Money value={Math.max(0, Number(data.total) - Number(data.totals?.[data.buckets?.[0]] ?? 0)).toFixed(2)} />
            </div>
            <p className="mt-1 text-[11px] text-amber-600 truncate">Requires follow-up</p>
          </div>

          <div className="group relative rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-all duration-200 hover:shadow-md hover:border-indigo-300">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[12px] font-semibold text-slate-700 truncate">GL Control Reconciliation</span>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 bg-indigo-50 text-indigo-600">
                <Scale size={14} />
              </span>
            </div>
            <div className="text-[20px] font-extrabold text-slate-900 tracking-tight font-mono flex items-center gap-1.5">
              {check.data ? (
                check.data.reconciled ? (
                  <span className="text-emerald-600 text-[16px] font-bold">100% In Balance</span>
                ) : (
                  <span className="text-rose-600 text-[16px] font-bold">Diff: <Money value={check.data.difference} /></span>
                )
              ) : (
                <span className="text-slate-400 text-[15px]">Checking...</span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 truncate">Control Account: {check.data?.control_account?.code ?? 'Mapped'}</p>
          </div>
        </div>
      )}
      <Card>
        {aging.isPending && <Skeleton />}
        {aging.error && <ErrorState error={aging.error} onRetry={() => aging.refetch()} />}
        {data?.rows.length === 0 && <EmptyState title="Nothing outstanding" />}
        {data?.rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>{ledger.party_label}</th>{data.buckets.map((b: string) => <th key={b} className="num">{b}</th>)}<th className="num">Total ({entity.functional_currency})</th></tr></thead>
              <tbody>
                {data.rows.map((r: any) => (
                  <tr key={r.party_id}>
                    <td>{r.name}</td>
                    {data.buckets.map((b: string) => <td key={b} className="num">{Number(r.buckets[b]) ? <Money value={r.buckets[b]} /> : <span className="text-ink-3">—</span>}</td>)}
                    <td className="num font-medium"><Money value={r.total} /></td>
                  </tr>
                ))}
                <tr className="subtotal grand">
                  <td>Total</td>
                  {data.buckets.map((b: string) => <td key={b} className="num"><Money value={data.totals[b]} /></td>)}
                  <td className="num"><Money value={data.total} /></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

export function SubledgerView({ ledgerCode, customTitle, customDescription }: { ledgerCode: string; customTitle?: string; customDescription?: string }) {
  const { subledgers } = useWorkspace();
  const ledger = subledgers.find((l) => l.code === ledgerCode.toUpperCase());
  const [tab, setTab] = useState<Tab>('documents');
  if (!ledger) return <ErrorState error={new Error(`Subledger ${ledgerCode} does not exist.`)} />;
  const tabs: [Tab, string][] = [
    ['documents', ledger.document_plural], ['payments', ledger.settlement_plural], ['parties', ledger.party_plural], ['aging', 'Aging'],
  ];
  return (
    <>
      <PageHeader
        title={customTitle ?? ledger.label}
        description={customDescription ?? "Everything here posts through journal approval, so it always agrees to the ledger."}
      />
      <FinancialContext />
      {(ledger.code === 'AP' || ledger.code === 'AR') && (
        <div className="mb-5"><LedgerAnalysis section={ledger.code === 'AP' ? 'payables' : 'receivables'} highlights={ledger.code === 'AP' ? ['payables', 'dpo', 'ap_turnover', 'ap_average'] : ['receivables', 'dso', 'ar_turnover', 'collection_rate']} /></div>
      )}
      <div role="tablist" aria-label={ledger.label} className="mb-3 inline-flex rounded-control border border-line bg-surface p-0.5">
        {tabs.map(([id, label]) => (
          <button
            key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'documents' && <Documents ledger={ledger} />}
      {tab === 'payments' && <Payments ledger={ledger} />}
      {tab === 'parties' && <Parties ledger={ledger} />}
      {tab === 'aging' && <Aging ledger={ledger} />}
    </>
  );
}
