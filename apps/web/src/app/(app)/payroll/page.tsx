'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { dateLabel, PayrollNotice, PayrollRunDrawer } from '@/components/projects/payroll-run';
import {
  Card, CheckBadge, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge,
} from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Tab = 'runs' | 'employees' | 'structures';
const TABS: [Tab, string][] = [['runs', 'Payroll runs'], ['employees', 'Employees'], ['structures', 'Salary structures']];

function Runs() {
  const { entity, period, user, can } = useWorkspace();
  const client = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [runDate, setRunDate] = useState(period?.end_date ?? '');
  const query = useQuery<any[]>({ queryKey: ['payroll', 'runs', entity.id], queryFn: () => api(`/payroll/runs?entityId=${entity.id}`) });
  const asOf = period?.end_date ?? new Date().toISOString().slice(0, 10);
  const check = useQuery<any>({
    queryKey: ['payroll', 'rec', entity.id, asOf],
    queryFn: () => api(`/payroll/reconciliation?entityId=${entity.id}&asOf=${asOf}`), enabled: can('reports.read'),
  });
  const start = useMutation({
    mutationFn: () => api<any>('/payroll/runs', { method: 'POST', body: { entityId: entity.id, periodId: period?.id, runDate } }),
    onSuccess: (run) => {
      client.invalidateQueries({ queryKey: ['payroll'] });
      setStarting(false);
      setOpenId(run.id);
    },
  });
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[13px]">
          {check.data && <CheckBadge ok={check.data.reconciled} good="Salaries payable agrees to the ledger" bad="Salaries payable differs from the ledger" />}
          {check.data && <span>Open <Money value={check.data.subledger_total} /> · Ledger <Money value={check.data.control_balance} /></span>}
        </span>
        {can('payroll.manage') && <button className="btn btn-primary" disabled={!period} onClick={() => { start.reset(); setStarting(true); }}><Plus size={15} aria-hidden /> New run</button>}
      </div>
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No payroll runs yet" requires="payroll.manage">Set up a salary structure and employees, then start a run.</EmptyState>}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Number</th><th>Period</th><th>Type</th><th>Date</th><th>Status</th><th className="num">Gross</th><th className="num">Deductions</th><th className="num">Employer</th><th className="num">Net pay</th></tr></thead>
              <tbody>
                {query.data!.map((r) => (
                  <tr key={r.id}>
                    <td className="tabular"><button className="text-accent hover:underline" onClick={() => setOpenId(r.id)}>{r.number ?? 'Draft'}</button></td>
                    <td>{r.period}</td><td>{r.type_label}{r.employee_name ? `: ${r.employee_name}` : ''}</td>
                    <td className="whitespace-nowrap">{dateLabel(r.run_date, user.locale)}</td><td><StatusBadge status={r.status} /></td>
                    <td className="num"><Money value={r.gross} /></td><td className="num"><Money value={r.deductions} /></td>
                    <td className="num"><Money value={r.contributions} /></td><td className="num font-medium"><Money value={r.net_pay} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {starting && (
        <ConfirmDialog
          title={`Start payroll for ${period?.name}`} confirmLabel="Start run" pending={start.isPending} error={start.error} onCancel={() => setStarting(false)} onConfirm={() => start.mutate()}
          extra={<div className="mt-3"><Field label="Payroll date"><input type="date" className="field w-full" value={runDate} onChange={(e) => setRunDate(e.target.value)} /></Field></div>}
        >
          Earnings are copied from each employee. Deductions and employer contributions start blank, and the run cannot be submitted until each is entered. Enter 0 where nothing applies.
        </ConfirmDialog>
      )}
      {openId && <PayrollRunDrawer id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

function EmployeeForm({ structures, existing, onClose }: { structures: any[]; existing?: any; onClose: () => void }) {
  const { entity, period } = useWorkspace();
  const client = useQueryClient();
  const detail = useQuery<any>({ queryKey: ['payroll', 'employee', existing?.id], queryFn: () => api(`/payroll/employees/${existing.id}`), enabled: Boolean(existing) });
  const [form, setForm] = useState({ code: existing?.code ?? '', name: existing?.name ?? '', email: existing?.email ?? '', structureId: existing?.structure_id ?? structures[0]?.id ?? '', hireDate: existing?.hire_date ?? period?.start_date ?? '' });
  const [salary, setSalary] = useState<Record<string, string>>({});
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const structure = structures.find((s) => s.id === form.structureId);
  const earnings = (structure?.components ?? []).filter((c: any) => c.type_code === 'EARNING' && c.is_active);
  const amountOf = (id: string) => salary[id] ?? detail.data?.salary.find((s: any) => s.component_id === id)?.amount ?? '';
  const items = earnings.filter((c: any) => amountOf(c.id)).map((c: any) => ({ componentId: c.id, amount: amountOf(c.id) }));
  const save = useMutation({
    mutationFn: () => (existing
      ? api(`/payroll/employees/${existing.id}`, { method: 'PATCH', body: { name: form.name, email: form.email || null, structureId: form.structureId, salary: items } })
      : api('/payroll/employees', { method: 'POST', body: { ...form, entityId: entity.id, email: form.email || null, salary: items } })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title={existing ? `Edit ${existing.code}` : 'New employee'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Employee code"><input required disabled={Boolean(existing)} className="field w-full" value={form.code} onChange={set('code')} /></Field>
          <Field label="Hire date"><input required disabled={Boolean(existing)} type="date" className="field w-full" value={form.hireDate} onChange={set('hireDate')} /></Field>
        </div>
        <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <Field label="Email"><input type="email" className="field w-full" value={form.email} onChange={set('email')} /></Field>
        <Field label="Salary structure">
          <select required className="field w-full" value={form.structureId} onChange={set('structureId')}>
            {structures.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        {earnings.map((c: any) => (
          <Field key={c.id} label={`${c.name} (${entity.functional_currency} per run)`}>
            <input inputMode="decimal" className="field tabular w-full text-end" value={amountOf(c.id)} onChange={(e) => setSalary({ ...salary, [c.id]: e.target.value })} />
          </Field>
        ))}
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Save employee</button>
      </form>
    </Drawer>
  );
}

function SettlementDialog({ employee, onClose }: { employee: any; onClose: () => void }) {
  const { period } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({ runDate: period?.end_date ?? '', lastWorkingDate: period?.end_date ?? '' });
  const create = useMutation({
    mutationFn: (reason: string) => api('/payroll/final-settlements', { method: 'POST', body: { ...form, employeeId: employee.id, periodId: period?.id, reason } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      title={`Final settlement for ${employee.name}`} confirmLabel="Create draft" reasonLabel="Reason" pending={create.isPending} error={create.error}
      onCancel={onClose} onConfirm={(reason) => create.mutate(reason)}
      extra={(
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Field label="Last working date"><input type="date" className="field w-full" value={form.lastWorkingDate} onChange={(e) => setForm({ ...form, lastWorkingDate: e.target.value })} /></Field>
          <Field label="Settlement date"><input type="date" className="field w-full" value={form.runDate} onChange={(e) => setForm({ ...form, runDate: e.target.value })} /></Field>
        </div>
      )}
    >
      Creates a one-person run in the current period with every amount blank. Notice, leave and severance entitlements are jurisdiction-specific and are not calculated: enter them yourself. The employee drops out of regular runs now, and is marked settled when payment posts.
    </ConfirmDialog>
  );
}

function Employees() {
  const { entity, user, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [settling, setSettling] = useState<any | null>(null);
  const query = useQuery<any[]>({ queryKey: ['payroll', 'employees', entity.id], queryFn: () => api(`/payroll/employees?entityId=${entity.id}`) });
  const structures = useQuery<any[]>({ queryKey: ['payroll', 'structures', entity.id], queryFn: () => api(`/payroll/structures?entityId=${entity.id}`) });
  const usable = (structures.data ?? []).filter((s) => s.is_active);
  return (
    <>
      {can('payroll.manage') && (
        <div className="mb-3 flex items-center justify-end gap-3">
          {structures.data && !usable.length && <span className="text-[13px] text-ink-2">Add a salary structure first.</span>}
          <button className="btn btn-primary" disabled={!usable.length} onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New employee</button>
        </div>
      )}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No employees in this entity" />}
        {Boolean(query.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Code</th><th>Name</th><th>Structure</th><th>Hired</th><th>Left</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {query.data!.map((e) => (
                <tr key={e.id}>
                  <td className="tabular">{e.code}</td><td>{e.name}</td><td>{e.structure_name}</td>
                  <td className="whitespace-nowrap">{dateLabel(e.hire_date, user.locale)}</td><td className="whitespace-nowrap">{dateLabel(e.termination_date, user.locale)}</td>
                  <td>{e.status_label}</td>
                  <td className="whitespace-nowrap text-end">
                    {can('payroll.manage') && e.status === 'ACTIVE' && (
                      <>
                        <button className="text-accent hover:underline" onClick={() => setEditing(e)}>Edit</button>{' '}
                        <button className="ms-2 text-accent hover:underline" onClick={() => setSettling(e)}>Final settlement</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {creating && <EmployeeForm structures={usable} onClose={() => setCreating(false)} />}
      {editing && <EmployeeForm structures={usable} existing={editing} onClose={() => setEditing(null)} />}
      {settling && <SettlementDialog employee={settling} onClose={() => setSettling(null)} />}
    </>
  );
}

function StructureForm({ options, onClose }: { options: any; onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const blank = { code: '', name: '', typeCode: options.componentTypes[0]?.code ?? '', expenseAccountId: '', liabilityAccountId: '' };
  const [form, setForm] = useState({ code: '', name: '' });
  const [rows, setRows] = useState([{ ...blank }]);
  const setRow = (index: number, key: keyof typeof blank, value: string) => setRows(rows.map((r, i) => (i === index ? { ...r, [key]: value } : r)));
  const save = useMutation({
    mutationFn: () => api('/payroll/structures', {
      method: 'POST',
      body: { ...form, entityId: entity.id, components: rows.map((r) => ({ ...r, expenseAccountId: r.expenseAccountId || null, liabilityAccountId: r.liabilityAccountId || null })) },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const accountSelect = (index: number, key: 'expenseAccountId' | 'liabilityAccountId', label: string) => (
    <Field label={label}>
      <select required className="field w-full" value={rows[index][key]} onChange={(e) => setRow(index, key, e.target.value)}>
        <option value="">Select</option>
        {accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
      </select>
    </Field>
  );
  return (
    <Drawer title="New salary structure" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Code"><input required className="field w-full" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
          <Field label="Name"><input required className="field w-full" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        </div>
        {rows.map((row, index) => {
          const type = options.componentTypes.find((t: any) => t.code === row.typeCode);
          return (
            <fieldset key={index} className="space-y-2 rounded-card border border-line p-3">
              <legend className="px-1 text-[13px] font-medium">Component {index + 1}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Code"><input required className="field w-full" value={row.code} onChange={(e) => setRow(index, 'code', e.target.value)} /></Field>
                <Field label="Name"><input required className="field w-full" value={row.name} onChange={(e) => setRow(index, 'name', e.target.value)} /></Field>
                <Field label="Type">
                  <select className="field w-full" value={row.typeCode} onChange={(e) => setRow(index, 'typeCode', e.target.value)}>
                    {options.componentTypes.map((t: any) => <option key={t.code} value={t.code}>{t.label}</option>)}
                  </select>
                </Field>
              </div>
              {Boolean(type?.needs_expense_account) && accountSelect(index, 'expenseAccountId', 'Expense account')}
              {Boolean(type?.needs_liability_account) && accountSelect(index, 'liabilityAccountId', 'Liability account')}
              <button type="button" className="btn" aria-label={`Remove component ${index + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, i) => i !== index))}><Trash2 size={15} aria-hidden /></button>
            </fieldset>
          );
        })}
        <button type="button" className="btn" onClick={() => setRows([...rows, { ...blank }])}>Add component</button>
        <FormError error={save.error} />
        <div><button className="btn btn-primary" disabled={save.isPending}>Save structure</button></div>
      </form>
    </Drawer>
  );
}

function Structures({ options }: { options: any }) {
  const { entity, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const query = useQuery<any[]>({ queryKey: ['payroll', 'structures', entity.id], queryFn: () => api(`/payroll/structures?entityId=${entity.id}`) });
  return (
    <>
      {can('payroll.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New structure</button></div>}
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {query.data?.length === 0 && <Card><EmptyState title="No salary structures yet">A structure lists the earnings, deductions and employer contributions, each mapped to accounts. It holds no rates.</EmptyState></Card>}
      <div className="space-y-4">
        {query.data?.map((s) => (
          <Card key={s.id} title={`${s.code} ${s.name}`}>
            <table className="fin-table">
              <thead><tr><th>Code</th><th>Component</th><th>Type</th><th>Expense account</th><th>Liability account</th></tr></thead>
              <tbody>
                {s.components.map((c: any) => (
                  <tr key={c.id}>
                    <td className="tabular">{c.code}</td><td>{c.name}</td><td>{c.type_label}</td>
                    <td>{c.expense_code ? `${c.expense_code} ${c.expense_name}` : '—'}</td><td>{c.liability_code ? `${c.liability_code} ${c.liability_name}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
      {creating && <StructureForm options={options} onClose={() => setCreating(false)} />}
    </>
  );
}

export default function PayrollPage() {
  const [tab, setTab] = useState<Tab>('runs');
  const options = useQuery<any>({ queryKey: ['payroll', 'options'], queryFn: () => api('/payroll/options') });
  return (
    <>
      <PageHeader title="Payroll" description="Payroll journals, the salaries payable account, payment and final settlement, all through journal approval." />
      <FinancialContext />
      <PayrollNotice />
      <div role="tablist" aria-label="Payroll" className="mb-3 inline-flex rounded-control border border-line bg-surface p-0.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'runs' && <Runs />}
      {tab === 'employees' && <Employees />}
      {tab === 'structures' && options.data && <Structures options={options.data} />}
      {tab === 'structures' && options.error && <ErrorState error={options.error} onRetry={() => options.refetch()} />}
    </>
  );
}
