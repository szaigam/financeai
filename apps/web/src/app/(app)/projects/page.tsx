'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { OverrunFlag, ProjectDetail } from '@/components/projects/project-detail';
import {
  Card, CheckBadge, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge,
} from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type Tab = 'projects' | 'allocations' | 'classes';
const TABS: [Tab, string][] = [['projects', 'Projects'], ['allocations', 'Allocations'], ['classes', 'Cost classes']];

function useOptions() {
  return useQuery<any>({ queryKey: ['projects', 'options'], queryFn: () => api('/projects/options') });
}

function ProjectForm({ options, onClose }: { options: any; onClose: () => void }) {
  const { entity, period } = useWorkspace();
  const client = useQueryClient();
  const customers = useQuery<any>({ queryKey: ['parties', 'AR'], queryFn: () => api('/subledger/ar/parties') });
  const parties: any[] = customers.data?.rows ?? customers.data ?? [];
  const [form, setForm] = useState({
    code: '', name: '', customerId: '', status: options.statuses[0]?.code ?? '', startDate: period?.start_date ?? '', endDate: '', budgetRevenue: '0',
  });
  const [budgets, setBudgets] = useState<Record<string, string>>({});
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => api('/projects', {
      method: 'POST',
      body: {
        ...form, entityId: entity.id, customerId: form.customerId || null, endDate: form.endDate || null,
        budgets: Object.entries(budgets).filter(([, v]) => v).map(([classCode, amount]) => ({ classCode, amount })),
      },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['projects'] });
      client.invalidateQueries({ queryKey: ['dimensions'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title="New project" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" hint="Also becomes the project tag on journal, invoice, bill and expense lines."><input required className="field w-full" value={form.code} onChange={set('code')} /></Field>
          <Field label="Status">
            <select className="field w-full" value={form.status} onChange={set('status')}>
              {options.statuses.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <Field label="Customer">
          <select className="field w-full" value={form.customerId} onChange={set('customerId')}>
            <option value="">None (internal project)</option>
            {parties.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Start"><input required type="date" className="field w-full" value={form.startDate} onChange={set('startDate')} /></Field>
          <Field label="End"><input type="date" className="field w-full" value={form.endDate} onChange={set('endDate')} /></Field>
        </div>
        <Field label={`Revenue budget (${entity.functional_currency})`}><input inputMode="decimal" className="field tabular w-full text-end" value={form.budgetRevenue} onChange={set('budgetRevenue')} /></Field>
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium">Cost budget</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {options.classes.map((c: any) => (
              <Field key={c.code} label={c.label}>
                <input inputMode="decimal" className="field tabular w-full text-end" value={budgets[c.code] ?? ''} onChange={(e) => setBudgets({ ...budgets, [c.code]: e.target.value })} />
              </Field>
            ))}
          </div>
        </fieldset>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Save project</button>
      </form>
    </Drawer>
  );
}

function Projects({ options }: { options: any }) {
  const { entity, period, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const asOf = period?.end_date ?? new Date().toISOString().slice(0, 10);
  const query = useQuery<any>({ queryKey: ['projects', entity.id, asOf], queryFn: () => api(`/projects?entityId=${entity.id}&asOf=${asOf}`) });
  const check = useQuery<any>({
    queryKey: ['projects', 'rec', entity.id, asOf],
    queryFn: () => api(`/projects/reconciliation?entityId=${entity.id}&asOf=${asOf}`), enabled: can('reports.read'),
  });
  const data = query.data;
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        {check.data
          ? <CheckBadge ok={check.data.contract_asset.reconciled && check.data.contract_liability.reconciled} good="Contract balances agree to the ledger" bad="Contract balances differ from the ledger" />
          : <span />}
        {can('projects.manage') && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New project</button>}
      </div>
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {data?.rows.length === 0 && <EmptyState title="No projects yet" requires="projects.manage">Create a project, then tag costs and invoices to it.</EmptyState>}
        {data?.rows.length > 0 && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Code</th><th>Project</th><th>Customer</th><th>Status</th><th className="num">Revenue</th><th className="num">Cost</th>
                  <th className="num">Margin</th><th className="num">Margin %</th><th className="num">Budget</th><th>Budget flag</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((p: any) => (
                  <tr key={p.id}>
                    <td className="tabular"><button className="text-accent hover:underline" onClick={() => setOpenId(p.id)}>{p.code}</button></td>
                    <td>{p.name}</td><td>{p.customer_name ?? '—'}</td><td>{p.status_label}</td>
                    <td className="num"><Money value={p.revenue} /></td><td className="num"><Money value={p.total_cost} /></td>
                    <td className="num"><Money value={p.net_margin} signed /></td><td className="num">{p.net_margin_percent ?? '—'}</td>
                    <td className="num"><Money value={p.budget_cost} /></td><td><OverrunFlag flag={p.flag} /></td>
                  </tr>
                ))}
                <tr className="subtotal grand">
                  <td colSpan={4}>Total</td>
                  <td className="num"><Money value={data.revenue} /></td><td className="num"><Money value={data.total_cost} /></td>
                  <td className="num"><Money value={data.net_margin} signed /></td><td className="num">{data.net_margin_percent ?? '—'}</td>
                  <td className="num"><Money value={data.budget_cost} /></td><td />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <ProjectForm options={options} onClose={() => setCreating(false)} />}
      {openId && <ProjectDetail id={openId} options={options} onClose={() => setOpenId(null)} />}
    </>
  );
}

function AllocationForm({ options, projects, onClose }: { options: any; projects: any[]; onClose: () => void }) {
  const { entity, period } = useWorkspace();
  const client = useQueryClient();
  const blank = { projectId: '', resource: '', quantity: '', unitRate: '', weight: '' };
  const [form, setForm] = useState({ typeCode: options.allocationTypes[0]?.code ?? '', date: period?.end_date ?? '', narration: '', pool: '' });
  const [lines, setLines] = useState([{ ...blank }]);
  const type = options.allocationTypes.find((t: any) => t.code === form.typeCode);
  const byWeight = type?.basis === 'WEIGHT';
  const setLine = (index: number, key: keyof typeof blank, value: string) => setLines(lines.map((l, i) => (i === index ? { ...l, [key]: value } : l)));
  const save = useMutation({
    mutationFn: () => api('/projects/allocations', {
      method: 'POST',
      body: {
        ...form, entityId: entity.id, pool: byWeight ? form.pool : null,
        lines: lines.map((l) => ({
          projectId: l.projectId, resource: l.resource || null, quantity: byWeight ? null : l.quantity, unitRate: byWeight ? null : l.unitRate, weight: byWeight ? l.weight : null,
        })),
      },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['projects'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title="New allocation" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type">
            <select className="field w-full" value={form.typeCode} onChange={(e) => setForm({ ...form, typeCode: e.target.value })}>
              {options.allocationTypes.map((t: any) => <option key={t.code} value={t.code}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Date"><input required type="date" className="field w-full" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        </div>
        <Field label="Narration"><input required className="field w-full" value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
        {byWeight && (
          <Field label="Cost pool" hint="Shared by weight. The engine gives any rounding to the last project so the shares add back exactly.">
            <input required inputMode="decimal" className="field tabular w-full text-end" value={form.pool} onChange={(e) => setForm({ ...form, pool: e.target.value })} />
          </Field>
        )}
        {lines.map((line, index) => (
          <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_6rem_6rem_auto]">
            <Field label="Project">
              <select required className="field w-full" value={line.projectId} onChange={(e) => setLine(index, 'projectId', e.target.value)}>
                <option value="">Select</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
              </select>
            </Field>
            <Field label="Resource"><input className="field w-full" value={line.resource} onChange={(e) => setLine(index, 'resource', e.target.value)} /></Field>
            {byWeight
              ? <Field label="Weight"><input required inputMode="decimal" className="field tabular w-full text-end" value={line.weight} onChange={(e) => setLine(index, 'weight', e.target.value)} /></Field>
              : <Field label="Hours"><input required inputMode="decimal" className="field tabular w-full text-end" value={line.quantity} onChange={(e) => setLine(index, 'quantity', e.target.value)} /></Field>}
            {byWeight
              ? <span />
              : <Field label="Rate"><input required inputMode="decimal" className="field tabular w-full text-end" value={line.unitRate} onChange={(e) => setLine(index, 'unitRate', e.target.value)} /></Field>}
            <button type="button" className="btn" aria-label={`Remove line ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, i) => i !== index))}><Trash2 size={15} aria-hidden /></button>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => setLines([...lines, { ...blank }])}>Add line</button>
        <FormError error={save.error} />
        <div><button className="btn btn-primary" disabled={save.isPending}>Send for approval</button></div>
      </form>
    </Drawer>
  );
}

function Allocations({ options }: { options: any }) {
  const { entity, user, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const query = useQuery<any[]>({ queryKey: ['projects', 'allocations', entity.id], queryFn: () => api(`/projects/allocations?entityId=${entity.id}`) });
  const projects = useQuery<any>({ queryKey: ['projects', entity.id, 'all'], queryFn: () => api(`/projects?entityId=${entity.id}`) });
  const open = (projects.data?.rows ?? []).filter((p: any) => options.statuses.find((s: any) => s.code === p.status)?.accepts_postings);
  return (
    <>
      {can('projects.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> New allocation</button></div>}
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No allocations yet">Move labour and indirect cost onto projects with a journal through approval.</EmptyState>}
        {Boolean(query.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Number</th><th>Date</th><th>Type</th><th>Narration</th><th>Status</th><th className="num">Total</th></tr></thead>
            <tbody>
              {query.data!.map((a) => (
                <tr key={a.id}>
                  <td className="tabular">{a.number ?? '—'}</td><td className="whitespace-nowrap">{formatDate(a.allocation_date, user.locale)}</td>
                  <td>{a.type_label}</td><td>{a.narration}</td><td><StatusBadge status={a.status} /></td><td className="num"><Money value={a.total} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {creating && <AllocationForm options={options} projects={open} onClose={() => setCreating(false)} />}
    </>
  );
}

function CostClasses({ options }: { options: any }) {
  const { can } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['projects', 'cost-classes'], queryFn: () => api('/projects/cost-classes') });
  const save = useMutation({
    mutationFn: (body: { accountId: string; classCode: string }) => api('/projects/cost-classes', { method: 'PUT', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['projects'] }),
  });
  const fallback = options.classes.find((c: any) => c.is_default);
  return (
    <Card title="How expense accounts count on projects">
      <p className="px-4 pt-3 text-[13px] text-ink-2">Direct and indirect cost, and the budget lines, follow this mapping. An unmapped account counts as {fallback?.label}.</p>
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} />}
      <FormError error={save.error} />
      {Boolean(query.data?.length) && (
        <table className="fin-table">
          <thead><tr><th>Account</th><th>Cost class</th></tr></thead>
          <tbody>
            {query.data!.map((a) => (
              <tr key={a.account_id}>
                <td>{a.code} {a.name}</td>
                <td>
                  <select
                    className="field" aria-label={`Cost class for ${a.code}`} disabled={!can('projects.manage')} value={a.class_code ?? fallback?.code ?? ''}
                    onChange={(e) => save.mutate({ accountId: a.account_id, classCode: e.target.value })}
                  >
                    {options.classes.map((c: any) => <option key={c.code} value={c.code}>{c.label}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default function ProjectsPage() {
  const [tab, setTab] = useState<Tab>('projects');
  const options = useOptions();
  return (
    <>
      <PageHeader title="Project Accounting" description="Job cost, contract revenue and profitability, all read from project-tagged ledger lines. Amounts are in the entity's functional currency." />
      <FinancialContext />
      <div role="tablist" aria-label="Project accounting" className="mb-3 inline-flex rounded-control border border-line bg-surface p-0.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>
      {options.isPending && <Skeleton />}
      {options.error && <ErrorState error={options.error} onRetry={() => options.refetch()} />}
      {options.data && tab === 'projects' && <Projects options={options.data} />}
      {options.data && tab === 'allocations' && <Allocations options={options.data} />}
      {options.data && tab === 'classes' && <CostClasses options={options.data} />}
    </>
  );
}
