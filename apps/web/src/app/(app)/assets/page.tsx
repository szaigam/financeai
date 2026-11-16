'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import {
  Card, CheckBadge, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge,
} from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { LedgerAnalysis } from '@/components/financial/ledger-analysis';
import { RegisterAgreement } from '@/components/financial/register-agreement';

type Tab = 'register' | 'depreciation' | 'classes';
const TABS: [Tab, string][] = [['register', 'Register'], ['depreciation', 'Depreciation'], ['classes', 'Asset classes']];

function AssetForm({ onClose }: { onClose: () => void }) {
  const { entity, period, depreciationMethods } = useWorkspace();
  const client = useQueryClient();
  const classes = useQuery<any[]>({ queryKey: ['asset-classes'], queryFn: () => api('/assets/classes') });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const [form, setForm] = useState({
    classId: '', code: '', name: '', inServiceDate: period?.start_date ?? '', cost: '', residualValue: '0', method: '', lifeMonths: '',
    ratePercent: '', totalUnits: '', offsetAccountId: '', openingAccumulated: '0', openingMonths: '0',
  });
  const [onLedger, setOnLedger] = useState(false);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const chosen = classes.data?.find((c) => c.id === form.classId);
  const method = depreciationMethods.find((m) => m.code === (form.method || chosen?.method));
  const save = useMutation({
    mutationFn: () => api('/assets', {
      method: 'POST',
      body: {
        ...form, entityId: entity.id, method: form.method || null, lifeMonths: form.lifeMonths || null, ratePercent: form.ratePercent || null,
        totalUnits: form.totalUnits || null, offsetAccountId: onLedger ? null : form.offsetAccountId,
      },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['assets'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title="New asset" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Class">
          <select required className="field w-full" value={form.classId} onChange={set('classId')}>
            <option value="">Select</option>
            {classes.data?.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Asset code"><input required className="field w-full" value={form.code} onChange={set('code')} /></Field>
          <Field label="In service from"><input required type="date" className="field w-full" value={form.inServiceDate} onChange={set('inServiceDate')} /></Field>
        </div>
        <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`Cost (${entity.functional_currency})`}><input required inputMode="decimal" className="field tabular w-full text-end" value={form.cost} onChange={set('cost')} /></Field>
          <Field label="Residual value"><input inputMode="decimal" className="field tabular w-full text-end" value={form.residualValue} onChange={set('residualValue')} /></Field>
          <Field label="Method" hint={chosen ? `Class default: ${chosen.method_label}` : undefined}>
            <select className="field w-full" value={form.method} onChange={set('method')}>
              <option value="">Class default</option>
              {depreciationMethods.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Useful life (months)" hint={chosen ? `Class default: ${chosen.life_months}` : undefined}><input inputMode="numeric" className="field w-full" value={form.lifeMonths} onChange={set('lifeMonths')} /></Field>
          {Boolean(method?.needs_rate) && <Field label="Annual rate (%)"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.ratePercent} onChange={set('ratePercent')} /></Field>}
          {Boolean(method?.needs_units) && <Field label="Total expected units"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.totalUnits} onChange={set('totalUnits')} /></Field>}
        </div>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={onLedger} onChange={(e) => setOnLedger(e.target.checked)} /> Cost is already on the ledger (no journal needed)
        </label>
        {onLedger ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Depreciation to date"><input inputMode="decimal" className="field tabular w-full text-end" value={form.openingAccumulated} onChange={set('openingAccumulated')} /></Field>
            <Field label="Months charged to date"><input inputMode="numeric" className="field w-full" value={form.openingMonths} onChange={set('openingMonths')} /></Field>
          </div>
        ) : (
          <Field label="Paid from (offset account)" hint="Creates a journal for approval. The asset goes live when it posts.">
            <select required className="field w-full" value={form.offsetAccountId} onChange={set('offsetAccountId')}>
              <option value="">Select</option>
              {accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select>
          </Field>
        )}
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save asset'}</button>
      </form>
    </Drawer>
  );
}

function DisposeDialog({ asset, onClose }: { asset: any; onClose: () => void }) {
  const { entity, period } = useWorkspace();
  const client = useQueryClient();
  const banks = useQuery<any[]>({ queryKey: ['bank-accounts', entity.id], queryFn: () => api(`/bank-accounts?entityId=${entity.id}`) });
  const [form, setForm] = useState({ date: period?.end_date ?? '', proceeds: '0', bankAccountId: '' });
  const dispose = useMutation({
    mutationFn: (reason: string) => api(`/assets/${asset.id}/dispose`, { method: 'POST', body: { ...form, bankAccountId: form.bankAccountId || null, reason } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['assets'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title={`Dispose ${asset.code}`} confirmLabel="Send for approval" danger reasonLabel="Reason" pending={dispose.isPending} error={dispose.error}
      onCancel={onClose} onConfirm={(reason) => dispose.mutate(reason)}
      extra={(
        <div className="mt-3 space-y-2">
          <Field label="Date"><input type="date" className="field w-full" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="Proceeds"><input inputMode="decimal" className="field tabular w-full text-end" value={form.proceeds} onChange={(e) => setForm({ ...form, proceeds: e.target.value })} /></Field>
          <Field label="Received into">
            <select className="field w-full" value={form.bankAccountId} onChange={(e) => setForm({ ...form, bankAccountId: e.target.value })}>
              <option value="">None</option>
              {banks.data?.filter((b) => b.currency === entity.functional_currency).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
        </div>
      )}
    >
      Book value is <Money value={asset.net_book_value} />. Any difference to the proceeds posts as a gain or loss once approved.
    </ConfirmDialog>
  );
}

function Register() {
  const { entity, period, user, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const [disposing, setDisposing] = useState<any | null>(null);
  const query = useQuery<any>({ queryKey: ['assets', entity.id], queryFn: () => api(`/assets?entityId=${entity.id}`) });
  const asOf = period?.end_date ?? new Date().toISOString().slice(0, 10);
  const check = useQuery<any>({
    queryKey: ['assets', 'rec', entity.id, asOf],
    queryFn: () => api(`/assets/reconciliation?entityId=${entity.id}&asOf=${asOf}`), enabled: can('reports.read'),
  });
  const data = query.data;
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        {check.data
          ? <RegisterAgreement reconciled={check.data.cost.reconciled && check.data.accumulated.reconciled} uncovered={check.data.uncovered} register="asset register" good="Agrees to the ledger" bad="Differs from the ledger" />
          : <span />}
        {can('assets.manage') && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New asset</button>}
      </div>
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {data?.rows.length === 0 && <EmptyState title="No assets yet" />}
        {data?.rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Code</th><th>Asset</th><th>Class</th><th>In service</th><th>Status</th><th className="num">Cost</th><th className="num">Depreciation</th><th className="num">Book value</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {data.rows.map((a: any) => (
                  <tr key={a.id}>
                    <td className="tabular">{a.code}</td><td>{a.name}</td><td>{a.class_name}</td>
                    <td className="whitespace-nowrap">{formatDate(a.in_service_date, user.locale)}</td>
                    <td><StatusBadge status={a.status} /></td>
                    <td className="num"><Money value={a.cost} /></td>
                    <td className="num"><Money value={a.accumulated} /></td>
                    <td className="num font-medium">{a.net_book_value ? <Money value={a.net_book_value} /> : '—'}</td>
                    <td className="text-end">{a.status === 'ACTIVE' && can('assets.manage') && <button className="text-accent hover:underline" onClick={() => setDisposing(a)}>Dispose</button>}</td>
                  </tr>
                ))}
                <tr className="subtotal grand">
                  <td colSpan={5}>Total in use</td>
                  <td className="num"><Money value={data.cost} /></td><td className="num"><Money value={data.accumulated} /></td><td className="num"><Money value={data.net_book_value} /></td><td />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <AssetForm onClose={() => setCreating(false)} />}
      {disposing && <DisposeDialog asset={disposing} onClose={() => setDisposing(null)} />}
    </>
  );
}

function Depreciation() {
  const { entity, period, can } = useWorkspace();
  const client = useQueryClient();
  const [units, setUnits] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const body = { entityId: entity.id, periodId: period?.id, units: Object.fromEntries(Object.entries(units).filter(([, v]) => v)) };
  const preview = useQuery<any>({
    queryKey: ['assets', 'preview', entity.id, period?.id, units],
    queryFn: () => api('/assets/runs/preview', { method: 'POST', body }), enabled: Boolean(period) && can('assets.manage'),
  });
  const runs = useQuery<any[]>({ queryKey: ['assets', 'runs', entity.id], queryFn: () => api(`/assets/runs?entityId=${entity.id}`) });
  const run = useMutation({
    mutationFn: () => api('/assets/runs', { method: 'POST', body }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['assets'] });
      setConfirm(false);
    },
  });
  const data = preview.data;
  return (
    <div className="space-y-4">
      {can('assets.manage') && (
        <Card title={`Run for ${period?.name ?? 'period'}`}>
          {preview.isPending && <Skeleton rows={3} />}
          {preview.error && <ErrorState error={preview.error} />}
          {data?.unit_assets.length > 0 && (
            <div className="flex flex-wrap gap-3 border-b border-line p-4">
              {data.unit_assets.map((a: any) => (
                <Field key={a.id} label={`${a.code} units this period`}>
                  <input inputMode="decimal" className="field tabular w-32 text-end" value={units[a.id] ?? ''} onChange={(e) => setUnits({ ...units, [a.id]: e.target.value })} />
                </Field>
              ))}
            </div>
          )}
          {data?.lines.length === 0 && <EmptyState title="Nothing to depreciate in this period" />}
          {data?.lines.length > 0 && (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Asset</th><th className="num">Charge</th><th className="num">Book value after</th></tr></thead>
                <tbody>
                  {data.lines.map((l: any) => (
                    <tr key={l.asset_id}><td>{l.code} {l.name}</td><td className="num"><Money value={l.amount} /></td><td className="num"><Money value={l.net_book_value} /></td></tr>
                  ))}
                  <tr className="subtotal grand"><td>Total</td><td className="num"><Money value={data.total} /></td><td /></tr>
                </tbody>
              </table>
            </div>
          )}
          {data?.errors.map((e: any) => <p key={e.asset_id} className="px-4 pt-2 text-[13px] text-negative">{e.message}</p>)}
          {data?.lines.length > 0 && <div className="p-4"><button className="btn btn-primary" disabled={!data.valid} onClick={() => { run.reset(); setConfirm(true); }}>Submit run for approval</button></div>}
        </Card>
      )}
      <Card title="Runs">
        {runs.isPending && <Skeleton rows={2} />}
        {runs.data?.length === 0 && <EmptyState title="No depreciation runs yet" />}
        {Boolean(runs.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Period</th><th>Status</th><th className="num">Total</th></tr></thead>
            <tbody>{runs.data!.map((r) => <tr key={r.id}><td>{r.period}</td><td><StatusBadge status={r.status} /></td><td className="num"><Money value={r.total} /></td></tr>)}</tbody>
          </table>
        )}
      </Card>
      {confirm && (
        <ConfirmDialog title="Submit depreciation run" confirmLabel="Submit" pending={run.isPending} error={run.error} onCancel={() => setConfirm(false)} onConfirm={() => run.mutate()}>
          This sends one journal for approval. Runs must be consecutive, and only the latest can be reversed.
        </ConfirmDialog>
      )}
    </div>
  );
}

function Classes() {
  const { can, depreciationMethods } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['asset-classes'], queryFn: () => api('/assets/classes') });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', method: depreciationMethods[0]?.code ?? '', lifeMonths: '60', costAccountId: '', depreciationAccountId: '', expenseAccountId: '' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => api('/assets/classes', { method: 'POST', body: form }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['asset-classes'] });
      setCreating(false);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const accountSelect = (key: 'costAccountId' | 'depreciationAccountId' | 'expenseAccountId', label: string) => (
    <Field label={label}>
      <select required className="field w-full" value={form[key]} onChange={set(key)}>
        <option value="">Select</option>
        {accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
      </select>
    </Field>
  );
  return (
    <>
      {can('assets.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setCreating(true)}>New class</button></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {Boolean(query.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Code</th><th>Name</th><th>Method</th><th className="num">Life (months)</th></tr></thead>
            <tbody>{query.data!.map((c) => <tr key={c.id}><td className="tabular">{c.code}</td><td>{c.name}</td><td>{c.method_label}</td><td className="num">{c.life_months}</td></tr>)}</tbody>
          </table>
        )}
      </Card>
      {creating && (
        <Drawer title="New asset class" onClose={() => setCreating(false)}>
          <form onSubmit={submit} className="space-y-3">
            <Field label="Code"><input required className="field w-full" value={form.code} onChange={set('code')} /></Field>
            <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
            <Field label="Method"><select className="field w-full" value={form.method} onChange={set('method')}>{depreciationMethods.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}</select></Field>
            <Field label="Useful life (months)"><input required inputMode="numeric" className="field w-full" value={form.lifeMonths} onChange={set('lifeMonths')} /></Field>
            {accountSelect('costAccountId', 'Cost account')}
            {accountSelect('depreciationAccountId', 'Accumulated depreciation account')}
            {accountSelect('expenseAccountId', 'Depreciation expense account')}
            <FormError error={save.error} />
            <button className="btn btn-primary" disabled={save.isPending}>Save</button>
          </form>
        </Drawer>
      )}
    </>
  );
}

export default function AssetsPage() {
  const [tab, setTab] = useState<Tab>('register');
  return (
    <>
      <PageHeader title="Fixed Assets" description="The register, depreciation and disposals. Every entry posts through journal approval." />
      <FinancialContext />
      <div className="mb-5"><LedgerAnalysis section="fixed_assets" highlights={["net_fixed_assets","fa_turnover","depreciation","capex"]} /></div>
      <div role="tablist" aria-label="Fixed assets" className="mb-3 inline-flex rounded-control border border-line bg-surface p-0.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'register' && <Register />}
      {tab === 'depreciation' && <Depreciation />}
      {tab === 'classes' && <Classes />}
    </>
  );
}
