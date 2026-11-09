'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Card, CheckBadge, ConfirmDialog, Drawer, ErrorState, Field, FormError, Money, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export function OverrunFlag({ flag }: { flag: string }) {
  if (flag === 'ON_TRACK') return <CheckBadge ok good="On budget" bad="" />;
  if (flag === 'WARNING') return <span className="inline-flex items-center rounded-full bg-warning-soft px-2 py-0.5 text-[12px] font-medium text-warning">Near budget</span>;
  return <CheckBadge ok={false} good="" bad="Over budget" />;
}

const percentText = (value: string | null | undefined) => (value === null || value === undefined ? '—' : `${value}%`);

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-[12px] text-ink-2">{label}</dt><dd className="font-medium">{children}</dd></div>;
}

function ContractForm({ project, options, onClose }: { project: any; options: any; onClose: () => void }) {
  const client = useQueryClient();
  const current = project.contract;
  const [form, setForm] = useState({
    reference: current?.reference ?? '', contractValue: current?.contract_value ?? '', methodCode: current?.method_code ?? options.methods[0]?.code ?? '',
    estimatedTotalCost: current?.estimated_total_cost ?? '',
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const method = options.methods.find((m: any) => m.code === form.methodCode);
  const save = useMutation({
    mutationFn: () => api(`/projects/${project.id}/contract`, { method: 'PUT', body: { ...form, estimatedTotalCost: form.estimatedTotalCost || null } }),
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
    <Drawer title={current ? 'Update contract' : 'Add contract'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Contract reference"><input required className="field w-full" value={form.reference} onChange={set('reference')} /></Field>
        <Field label="Contract value"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.contractValue} onChange={set('contractValue')} /></Field>
        <Field label="Completion method">
          <select className="field w-full" value={form.methodCode} onChange={set('methodCode')}>
            {options.methods.map((m: any) => <option key={m.code} value={m.code}>{m.label}</option>)}
          </select>
        </Field>
        {Boolean(method?.needs_estimate) && (
          <Field label="Estimated total cost" hint="An estimate you maintain. Each recognition keeps the estimate it used.">
            <input required inputMode="decimal" className="field tabular w-full text-end" value={form.estimatedTotalCost} onChange={set('estimatedTotalCost')} />
          </Field>
        )}
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>Save contract</button>
      </form>
    </Drawer>
  );
}

function RecognitionDialog({ project, needsPercent, onClose }: { project: any; needsPercent: boolean; onClose: () => void }) {
  const { period } = useWorkspace();
  const client = useQueryClient();
  const [surveyedPercent, setPercent] = useState('');
  const body = { periodId: period?.id, surveyedPercent: surveyedPercent || null };
  const ready = !needsPercent || Boolean(surveyedPercent);
  const preview = useQuery<any>({
    queryKey: ['projects', 'recognition', project.id, period?.id, surveyedPercent],
    queryFn: () => api(`/projects/${project.id}/recognition/preview`, { method: 'POST', body }), enabled: Boolean(period) && ready,
  });
  const run = useMutation({
    mutationFn: () => api(`/projects/${project.id}/recognition`, { method: 'POST', body }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['projects'] });
      onClose();
    },
  });
  const data = preview.data;
  return (
    <ConfirmDialog
      title={`Recognise revenue for ${period?.name ?? 'period'}`} confirmLabel="Send for approval" pending={run.isPending} error={run.error ?? preview.error}
      onCancel={onClose} onConfirm={() => run.mutate()}
      extra={(
        <div className="mt-3 space-y-2 text-[13px]">
          {needsPercent && (
            <Field label="Surveyed percentage complete"><input inputMode="decimal" className="field tabular w-full text-end" value={surveyedPercent} onChange={(e) => setPercent(e.target.value)} /></Field>
          )}
          {data?.valid && (
            <dl className="grid grid-cols-2 gap-2">
              <Fact label="Complete">{percentText(data.percent_complete)}</Fact>
              <Fact label="Earned to date"><Money value={data.cumulative_revenue} /></Fact>
              <Fact label="Billed to date"><Money value={data.billed_to_date} /></Fact>
              <Fact label="Revenue adjustment"><Money value={data.revenue_adjustment} signed /></Fact>
              <Fact label="Contract asset after"><Money value={data.contract_asset} /></Fact>
              <Fact label="Contract liability after"><Money value={data.contract_liability} /></Fact>
            </dl>
          )}
          {data?.expected_loss && <p className="text-negative">Estimated cost exceeds the contract value by <Money value={data.expected_loss} />. No onerous contract provision is posted here; assess it separately.</p>}
          {data?.errors?.map((e: string) => <p key={e} className="text-negative">{e}</p>)}
        </div>
      )}
    >
      This is a cumulative catch-up dated at period end, sent as one journal for approval. Only the latest recognition can be reversed.
    </ConfirmDialog>
  );
}

export function ProjectDetail({ id, options, onClose }: { id: string; options: any; onClose: () => void }) {
  const { user, can } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [recognising, setRecognising] = useState(false);
  const query = useQuery<any>({ queryKey: ['projects', 'detail', id], queryFn: () => api(`/projects/${id}`) });
  const p = query.data;
  const method = options.methods.find((m: any) => m.code === p?.contract?.method_code);
  return (
    <Drawer title={p ? `${p.code} ${p.name}` : 'Project'} onClose={onClose}>
      {query.isPending && <Skeleton />}
      {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {p && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span>{p.status_label}</span><span>·</span><span>{p.customer_name ?? 'No customer'}</span><OverrunFlag flag={p.flag} />
          </div>
          <dl className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-3">
            <Fact label="Revenue"><Money value={p.revenue} /></Fact>
            <Fact label="Direct cost"><Money value={p.direct_cost} /></Fact>
            <Fact label="Indirect cost"><Money value={p.indirect_cost} /></Fact>
            <Fact label="Gross margin"><Money value={p.gross_margin} signed /></Fact>
            <Fact label="Net margin"><Money value={p.net_margin} signed /></Fact>
            <Fact label="Net margin %">{percentText(p.net_margin_percent)}</Fact>
          </dl>

          <Card title="Budget against actual">
            <table className="fin-table">
              <thead><tr><th>Cost class</th><th className="num">Budget</th><th className="num">Actual</th><th className="num">Variance</th><th>Flag</th></tr></thead>
              <tbody>
                {p.classes.map((c: any) => (
                  <tr key={c.code}>
                    <td>{c.label}{c.is_direct ? '' : ' (indirect)'}</td>
                    <td className="num"><Money value={c.budget} /></td><td className="num"><Money value={c.actual} /></td>
                    <td className="num"><Money value={c.variance} signed /></td><td><OverrunFlag flag={c.flag} /></td>
                  </tr>
                ))}
                <tr className="subtotal grand">
                  <td>Total</td><td className="num"><Money value={p.budget_cost} /></td><td className="num"><Money value={p.total_cost} /></td>
                  <td className="num"><Money value={p.budget_variance} signed /></td><td>{percentText(p.budget_used_percent)}</td>
                </tr>
              </tbody>
            </table>
          </Card>

          <Card
            title="Contract"
            actions={can('projects.manage') && (
              <div className="flex gap-2">
                <button className="btn" onClick={() => setEditing(true)}>{p.contract ? 'Update' : 'Add contract'}</button>
                {p.contract && <button className="btn btn-primary" onClick={() => setRecognising(true)}>Recognise revenue</button>}
              </div>
            )}
          >
            {!p.contract && <p className="p-4 text-[13px] text-ink-2">No contract. Revenue on this project is whatever is invoiced to it.</p>}
            {p.contract && (
              <dl className="grid grid-cols-2 gap-3 p-4 text-[13px]">
                <Fact label="Reference">{p.contract.reference}</Fact>
                <Fact label="Value"><Money value={p.contract.contract_value} /></Fact>
                <Fact label="Method">{p.contract.method_label}</Fact>
                <Fact label="Estimated total cost (estimate)">{p.contract.estimated_total_cost ? <Money value={p.contract.estimated_total_cost} /> : '—'}</Fact>
              </dl>
            )}
            {p.recognitions.length > 0 && (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Period</th><th>Status</th><th className="num">Complete</th><th className="num">Earned</th><th className="num">Billed</th><th className="num">Asset</th><th className="num">Liability</th></tr></thead>
                  <tbody>
                    {p.recognitions.map((r: any) => (
                      <tr key={r.id}>
                        <td>{r.period}</td><td><StatusBadge status={r.status} /></td><td className="num">{percentText(r.percent_complete)}</td>
                        <td className="num"><Money value={r.cumulative_revenue} /></td><td className="num"><Money value={r.billed_to_date} /></td>
                        <td className="num"><Money value={r.contract_asset} /></td><td className="num"><Money value={r.contract_liability} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Project cash flow">
            <p className="px-4 pt-3 text-[12px] text-ink-2">
              Cash attributed to this project: settled invoices and bills by their tagged share, paid expense claims, and tagged journals that hit a bank account. Allocations are not cash.
            </p>
            {p.cash_flow.months.length === 0 && <p className="p-4 text-[13px] text-ink-2">No cash attributed yet.</p>}
            {p.cash_flow.months.length > 0 && (
              <table className="fin-table">
                <thead><tr><th>Month</th><th className="num">In</th><th className="num">Out</th><th className="num">Net</th><th className="num">Cumulative</th></tr></thead>
                <tbody>
                  {p.cash_flow.months.map((m: any) => (
                    <tr key={m.month}>
                      <td className="tabular">{m.month}</td><td className="num"><Money value={m.inflow} /></td><td className="num"><Money value={m.outflow} /></td>
                      <td className="num"><Money value={m.net} signed /></td><td className="num"><Money value={m.cumulative} signed /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Tagged ledger lines">
            {p.ledger.length === 0 && <p className="p-4 text-[13px] text-ink-2">Tag journal, invoice, bill or expense lines with project {p.dimension_code} and they appear here.</p>}
            {p.ledger.length > 0 && (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Date</th><th>Journal</th><th>Account</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
                  <tbody>
                    {p.ledger.map((l: any, index: number) => (
                      <tr key={`${l.journal_id}-${index}`}>
                        <td className="whitespace-nowrap">{formatDate(l.journal_date, user.locale)}</td><td className="tabular">{l.number}</td><td>{l.account_code} {l.account_name}</td>
                        <td className="num"><Money value={l.base_debit} /></td><td className="num"><Money value={l.base_credit} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
      {editing && p && <ContractForm project={p} options={options} onClose={() => setEditing(false)} />}
      {recognising && p && <RecognitionDialog project={p} needsPercent={Boolean(method?.needs_percent)} onClose={() => setRecognising(false)} />}
    </Drawer>
  );
}
