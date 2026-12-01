'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import {
  Card, CheckBadge, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge,
} from '@/components/ui';
import { api, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { LedgerAnalysis } from '@/components/financial/ledger-analysis';

type Tab = 'returns' | 'forms' | 'codes' | 'packs' | 'registrations';
const TABS: [Tab, string][] = [['returns', 'Returns'], ['forms', 'Statutory forms'], ['codes', 'Tax codes'], ['packs', 'Country packs'], ['registrations', 'Registrations']];
const percent = (value: string) => `${Number(value)}%`;

function Returns() {
  const { entity, period, taxTypes, user, can } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({ taxType: taxTypes[0]?.code ?? '', periodFrom: period?.start_date ?? '', periodTo: period?.end_date ?? '', reference: '', formCode: '' });
  const statutory = useQuery<any>({ queryKey: ['tax-forms', entity.id, form.periodTo], queryFn: () => api(`/tax/forms?entityId=${entity.id}&on=${form.periodTo}`), enabled: Boolean(form.periodTo) });
  const formsForTax = (statutory.data?.forms ?? []).filter((f: any) => f.tax_type === form.taxType);
  const filled = useQuery<any>({
    queryKey: ['tax-form-preview', entity.id, form.formCode, form.periodTo],
    queryFn: () => api(`/tax/forms/${form.formCode}/preview?entityId=${entity.id}&to=${form.periodTo}`),
    enabled: Boolean(form.formCode && form.periodTo) && can('reports.read'),
  });
  const [confirm, setConfirm] = useState(false);
  const preview = useQuery<any>({
    queryKey: ['tax-preview', entity.id, form.taxType, form.periodTo],
    queryFn: () => api(`/tax/preview?entityId=${entity.id}&taxType=${form.taxType}&to=${form.periodTo}`),
    enabled: Boolean(form.taxType && form.periodTo) && can('reports.read'),
  });
  const returns = useQuery<any[]>({ queryKey: ['tax-returns', entity.id], queryFn: () => api(`/tax/returns?entityId=${entity.id}`), enabled: can('reports.read') });
  const calendar = useQuery<any[]>({ queryKey: ['tax-calendar', entity.id], queryFn: () => api(`/tax/calendar?entityId=${entity.id}`) });
  const check = useQuery<any>({
    queryKey: ['tax-rec', entity.id, form.periodTo],
    queryFn: () => api(`/tax/reconciliation?entityId=${entity.id}&asOf=${form.periodTo}`), enabled: Boolean(form.periodTo) && can('reports.read'),
  });
  const file = useMutation({
    mutationFn: () => api('/tax/returns', { method: 'POST', body: { ...form, entityId: entity.id, reference: form.reference || null, formCode: form.formCode || undefined } }),
    onSuccess: () => {
      client.invalidateQueries();
      setConfirm(false);
    },
  });
  const data = preview.data;
  const hasLines = data?.boxes.length > 0;
  const reconciled = check.data && check.data.output.reconciled && check.data.input.reconciled;

  return (
    <div className="space-y-4">
      {Boolean(calendar.data?.length) && (
        <Card title="Filing calendar">
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Tax</th><th>Period</th><th>Due</th><th>Status</th></tr></thead>
              <tbody>
                {calendar.data!.map((c) => (
                  <tr key={`${c.tax_type}-${c.period_from}`}>
                    <td>{c.tax_label}</td>
                    <td>{formatDate(c.period_from, user.locale)} to {formatDate(c.period_to, user.locale)}</td>
                    <td>{formatDate(c.due_date, user.locale)}</td>
                    <td><StatusBadge status={c.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Card title="Prepare a return">
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
          <Field label="Tax">
            <select className="field" value={form.taxType} onChange={(e) => setForm({ ...form, taxType: e.target.value })}>
              {taxTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="From"><input type="date" className="field" value={form.periodFrom} onChange={(e) => setForm({ ...form, periodFrom: e.target.value })} /></Field>
          <Field label="To"><input type="date" className="field" value={form.periodTo} onChange={(e) => setForm({ ...form, periodTo: e.target.value })} /></Field>
          {formsForTax.length > 0 && (
            <Field label="Statutory form">
              <select className="field" value={form.formCode} onChange={(e) => setForm({ ...form, formCode: e.target.value })}>
                <option value="">None</option>
                {formsForTax.map((f: any) => <option key={f.code} value={f.code}>{f.name} (version {f.version})</option>)}
              </select>
            </Field>
          )}
          <Field label="Authority reference"><input className="field" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
          {check.data && <CheckBadge ok={reconciled} good="Agrees to the tax accounts" bad="Differs from the tax accounts" />}
        </div>
        {preview.isPending && <Skeleton rows={3} />}
        {preview.error && <ErrorState error={preview.error} />}
        {data && !hasLines && <EmptyState title="Nothing to report">Posted invoices and bills with this tax appear here until they are filed, including late ones from earlier periods.</EmptyState>}
        {hasLines && (
          <>
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Ledger</th><th>Tax code</th><th className="num">Taxable ({entity.functional_currency})</th><th className="num">Tax</th></tr></thead>
                <tbody>
                  {data.boxes.map((b: any) => (
                    <tr key={`${b.ledger}-${b.tax_code}`}>
                      <td>{b.ledger === 'AR' ? 'Sales' : 'Purchases'}</td><td>{b.tax_name}</td>
                      <td className="num"><Money value={b.taxable} /></td><td className="num"><Money value={b.tax} /></td>
                    </tr>
                  ))}
                  <tr className="subtotal"><td colSpan={3}>Tax collected</td><td className="num"><Money value={data.output_tax} /></td></tr>
                  <tr className="subtotal"><td colSpan={3}>Tax recoverable</td><td className="num"><Money value={data.input_tax} /></td></tr>
                  <tr className="subtotal grand"><td colSpan={3}>{data.net_payable.startsWith('-') ? 'Refund due' : 'Payable'}</td><td className="num"><Money value={data.net_payable} /></td></tr>
                </tbody>
              </table>
            </div>
            {form.formCode && filled.error && <ErrorState error={filled.error} />}
            {form.formCode && filled.data && (
              <div className="overflow-auto border-t border-line">
                {filled.data.unmapped_tax_codes.length > 0 && (
                  <p className="p-3 text-[13px] text-negative">Map these tax codes to a box under Statutory forms before filing: {filled.data.unmapped_tax_codes.join(', ')}.</p>
                )}
                <table className="fin-table">
                  <thead><tr><th>Box</th><th>{filled.data.form.name}, version {filled.data.form.version}</th><th className="num">Value</th></tr></thead>
                  <tbody>{filled.data.boxes.map((b: any) => <tr key={b.box_code}><td className="tabular">{b.box_code}</td><td>{b.label}</td><td className="num"><Money value={b.value} /></td></tr>)}</tbody>
                </table>
                <p className="px-3 pb-3 text-[11px] text-ink-2">Layout source: {filled.data.form.source_note}</p>
              </div>
            )}
            {can('tax.manage') && <div className="p-4"><button className="btn btn-primary" onClick={() => { file.reset(); setConfirm(true); }}>Submit return for approval</button></div>}
          </>
        )}
      </Card>
      <Card title="Filed returns">
        {returns.isPending && <Skeleton rows={2} />}
        {returns.data?.length === 0 && <EmptyState title="No returns yet" />}
        {Boolean(returns.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Tax</th><th>Period</th><th>Reference</th><th>Status</th><th className="num">Collected</th><th className="num">Recoverable</th><th className="num">Net</th></tr></thead>
              <tbody>
                {returns.data!.map((r) => (
                  <tr key={r.id}>
                    <td>{humanize(r.tax_type)}</td>
                    <td>{formatDate(r.period_from, user.locale)} to {formatDate(r.period_to, user.locale)}</td>
                    <td>{r.reference ?? '—'}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="num"><Money value={r.output_tax} /></td><td className="num"><Money value={r.input_tax} /></td><td className="num"><Money value={r.net_payable} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {confirm && (
        <ConfirmDialog title="Submit return" confirmLabel="Submit" pending={file.isPending} error={file.error} onCancel={() => setConfirm(false)} onConfirm={() => file.mutate()}>
          This sends a journal for approval. Once posted the return is filed and cannot be changed; corrections go in the next return. This does not submit anything to the tax authority.
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Each statutory form in force for this company, and which of the organisation's tax codes go into each box. */
function StatutoryForms() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const q = useQuery<any>({ queryKey: ['tax-forms', entity.id, 'today'], queryFn: () => api(`/tax/forms?entityId=${entity.id}`) });
  const [editing, setEditing] = useState<Record<string, Record<string, string[]>>>({});
  const save = useMutation({
    mutationFn: (code: string) => api(`/tax/forms/${code}/mapping`, {
      method: 'PUT', body: { boxes: Object.entries(editing[code] ?? {}).map(([boxCode, taxCodeIds]) => ({ boxCode, taxCodeIds })) },
    }),
    onSuccess: (_d, code) => {
      setEditing((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== code)));
      client.invalidateQueries({ queryKey: ['tax-forms'] });
    },
  });
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton rows={3} />;
  if (!q.data.forms.length) {
    return <EmptyState title="No statutory form for this company">A form appears here when the platform has published one for this company's jurisdiction and a tax it is registered for.</EmptyState>;
  }
  return (
    <div className="space-y-4">
      {q.data.forms.map((f: any) => {
        const saved = Object.fromEntries(f.boxes.filter((b: any) => b.kind === 'SUM')
          .map((b: any) => [b.box_code, f.mapping.filter((m: any) => m.box_code === b.box_code).map((m: any) => m.tax_code_id)]));
        const current: Record<string, string[]> = editing[f.code] ?? saved;
        const codes = q.data.tax_codes.filter((c: any) => c.tax_type === f.tax_type);
        return (
          <Card key={f.id} title={`${f.name}, version ${f.version}`}>
            <p className="border-b border-line px-4 py-2 text-[12px] text-ink-2">
              {f.authority}. In force from {f.effective_from}{f.effective_to ? ` to ${f.effective_to}` : ''}. Layout source: {f.source_note}
            </p>
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Box</th><th>Label</th><th>Takes</th></tr></thead>
                <tbody>
                  {f.boxes.map((b: any) => (
                    <tr key={b.box_code}>
                      <td className="tabular">{b.box_code}</td>
                      <td>{b.label}</td>
                      <td>
                        {b.kind === 'FORMULA' ? (
                          <span className="text-ink-2">{b.terms.map((t: any) => `${t.sign > 0 ? '+' : '−'} box ${t.box_code}`).join(' ')}</span>
                        ) : (
                          <>
                            <select multiple disabled={!can('tax.manage')} className="field min-w-[12rem]" aria-label={`Tax codes for box ${b.box_code}`}
                              value={current[b.box_code] ?? []}
                              onChange={(e) => setEditing({ ...editing, [f.code]: { ...current, [b.box_code]: Array.from(e.target.selectedOptions, (o) => o.value) } })}>
                              {codes.map((c: any) => <option key={c.id} value={c.id}>{c.code}: {c.name}</option>)}
                            </select>
                            <span className="block text-[11px] text-ink-2">
                              {b.measure === 'TAX' ? 'Tax' : 'Amount before tax'}{b.ledger ? (b.ledger === 'AR' ? ' on sales' : ' on purchases') : ''}
                            </span>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {can('tax.manage') && editing[f.code] && (
              <div className="flex items-center gap-2 p-4">
                <button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate(f.code)}>Save mapping</button>
                <FormError error={save.error} />
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

function Codes() {
  const { user, can, jurisdictions, taxTypes } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['tax-codes'], queryFn: () => api('/tax/codes') });
  const [adding, setAdding] = useState<any | null>(null);
  const [creating, setCreating] = useState(false);
  const [rate, setRate] = useState({ rate: '', effectiveFrom: '', note: '' });
  const [code, setCode] = useState({ code: '', name: '', authority: '', jurisdictionCode: '', taxType: taxTypes[0]?.code ?? '' });
  const refresh = () => client.invalidateQueries({ queryKey: ['tax-codes'] });
  const approve = useMutation({ mutationFn: (id: string) => api(`/tax/rates/${id}/approve`, { method: 'POST', body: {} }), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api(`/tax/rates/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const addRate = useMutation({
    mutationFn: () => api(`/tax/codes/${adding.id}/rates`, { method: 'POST', body: rate }),
    onSuccess: () => {
      refresh();
      setAdding(null);
    },
  });
  const addCode = useMutation({
    mutationFn: () => api('/tax/codes', { method: 'POST', body: code }),
    onSuccess: () => {
      refresh();
      setCreating(false);
    },
  });
  const submitRate = (e: FormEvent) => {
    e.preventDefault();
    addRate.mutate();
  };
  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    addCode.mutate();
  };
  return (
    <>
      {can('tax.manage') && <div className="mb-3 flex justify-end"><button className="btn btn-primary" onClick={() => setCreating(true)}>New tax code</button></div>}
      <FormError error={approve.error ?? remove.error} />
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {query.data?.length === 0 && <EmptyState title="No tax codes yet" requires="tax.manage">Install a country pack or create a code.</EmptyState>}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Code</th><th>Rate</th><th>From</th><th>To</th><th>Status</th><th>Prepared by</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {query.data!.flatMap((c) => [
                  <tr key={c.id}>
                    <td colSpan={6} className="bg-canvas"><span className="font-semibold tabular">{c.code}</span> <span className="text-ink-2">{c.name} · {c.authority}</span></td>
                    <td className="bg-canvas text-end">{can('tax.manage') && <button className="text-accent hover:underline" onClick={() => setAdding(c)}>Add rate</button>}</td>
                  </tr>,
                  ...c.rates.map((r: any) => (
                    <tr key={r.id}>
                      <td />
                      <td className="tabular">{percent(r.rate)}</td>
                      <td>{formatDate(r.effective_from, user.locale)}</td>
                      <td>{formatDate(r.effective_to, user.locale)}</td>
                      <td><StatusBadge status={r.status} />{r.note && <span className="block max-w-72 text-[12px] text-ink-2">{r.note}</span>}</td>
                      <td>{r.prepared_by_name}{r.approved_by_name && <span className="block text-[12px] text-ink-2">Approved by {r.approved_by_name}</span>}</td>
                      <td className="whitespace-nowrap text-end">
                        {r.status === 'DRAFT' && can('tax.approve') && r.prepared_by !== user.id && <button className="text-accent hover:underline" onClick={() => approve.mutate(r.id)}>Approve</button>}
                        {r.status === 'DRAFT' && can('tax.manage') && <button className="ms-3 text-negative hover:underline" onClick={() => remove.mutate(r.id)}>Delete</button>}
                      </td>
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {adding && (
        <Drawer title={`Add rate to ${adding.code}`} onClose={() => setAdding(null)}>
          <form onSubmit={submitRate} className="space-y-3">
            <Field label="Rate (%)"><input required inputMode="decimal" className="field tabular w-full text-end" value={rate.rate} onChange={(e) => setRate({ ...rate, rate: e.target.value })} /></Field>
            <Field label="Effective from"><input required type="date" className="field w-full" value={rate.effectiveFrom} onChange={(e) => setRate({ ...rate, effectiveFrom: e.target.value })} /></Field>
            <Field label="Source or note"><input className="field w-full" value={rate.note} onChange={(e) => setRate({ ...rate, note: e.target.value })} /></Field>
            <FormError error={addRate.error} />
            <button className="btn btn-primary" disabled={addRate.isPending}>Save draft rate</button>
            <p className="text-[12px] text-ink-2">A second person must approve this before it can be used.</p>
          </form>
        </Drawer>
      )}
      {creating && (
        <Drawer title="New tax code" onClose={() => setCreating(false)}>
          <form onSubmit={submitCode} className="space-y-3">
            <Field label="Code"><input required className="field w-full" value={code.code} onChange={(e) => setCode({ ...code, code: e.target.value })} /></Field>
            <Field label="Name"><input required className="field w-full" value={code.name} onChange={(e) => setCode({ ...code, name: e.target.value })} /></Field>
            <Field label="Tax">
              <select className="field w-full" value={code.taxType} onChange={(e) => setCode({ ...code, taxType: e.target.value })}>
                {taxTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
              </select>
            </Field>
            <Field label="Jurisdiction">
              <select required className="field w-full" value={code.jurisdictionCode} onChange={(e) => setCode({ ...code, jurisdictionCode: e.target.value })}>
                <option value="">Select</option>
                {jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}
              </select>
            </Field>
            <Field label="Tax authority"><input required className="field w-full" value={code.authority} onChange={(e) => setCode({ ...code, authority: e.target.value })} /></Field>
            <FormError error={addCode.error} />
            <button className="btn btn-primary" disabled={addCode.isPending}>Save</button>
          </form>
        </Drawer>
      )}
    </>
  );
}

function Packs() {
  const { can } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['tax-packs'], queryFn: () => api('/tax/packs') });
  const install = useMutation({
    mutationFn: (code: string) => api(`/tax/packs/${code}/install`, { method: 'POST', body: {} }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['tax-packs'] });
      client.invalidateQueries({ queryKey: ['tax-codes'] });
    },
  });
  return (
    <>
      <p className="mb-3 max-w-3xl text-[13px] text-ink-2">
        Packs are unverified starting points. Installing one creates draft rates that nothing can use until someone other than the installer checks them against the tax authority and approves them.
      </p>
      <FormError error={install.error} />
      <Card>
        {query.isPending && <Skeleton />}
        {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
        {Boolean(query.data?.length) && (
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr><th>Country</th><th>Tax</th><th>Authority</th><th>Rates</th><th><span className="sr-only">Install</span></th></tr></thead>
              <tbody>
                {query.data!.map((p) => (
                  <tr key={p.pack_code}>
                    <td className="font-medium">{p.jurisdiction_name}</td>
                    <td>{p.name}</td>
                    <td>{p.authority}</td>
                    <td className="tabular">{p.rates.map((r: any) => percent(r.rate)).join(', ')}</td>
                    <td className="text-end">
                      {p.installed ? <span className="text-ink-2">Installed</span> : can('tax.manage') && <button className="btn" disabled={install.isPending} onClick={() => install.mutate(p.pack_code)}>Install</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function Registrations() {
  const { entity, taxTypes, jurisdictions, filingFrequencies, user, can } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any[]>({ queryKey: ['tax-registrations', entity.id], queryFn: () => api(`/tax/registrations?entityId=${entity.id}`) });
  const blank = {
    taxType: taxTypes[0]?.code ?? '', jurisdictionCode: entity.jurisdiction_code, registrationNumber: '',
    filingFrequency: filingFrequencies[0]?.code ?? '', dueDays: '30', effectiveFrom: '',
  };
  const [form, setForm] = useState(blank);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => api('/tax/registrations', { method: 'POST', body: { ...form, entityId: entity.id } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['tax-registrations'] });
      client.invalidateQueries({ queryKey: ['tax-calendar'] });
      setForm(blank);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <>
      {can('tax.manage') && (
        <Card className="mb-4">
          <form onSubmit={submit} className="flex flex-wrap items-end gap-3 p-4">
            <Field label="Tax">
              <select className="field" value={form.taxType} onChange={set('taxType')}>{taxTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</select>
            </Field>
            <Field label="Jurisdiction">
              <select className="field w-48" value={form.jurisdictionCode} onChange={set('jurisdictionCode')}>{jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}</select>
            </Field>
            <Field label="Registration number"><input required className="field" value={form.registrationNumber} onChange={set('registrationNumber')} /></Field>
            <Field label="Filing">
              <select className="field" value={form.filingFrequency} onChange={set('filingFrequency')}>{filingFrequencies.map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}</select>
            </Field>
            <Field label="Due days after period"><input required inputMode="numeric" className="field w-24" value={form.dueDays} onChange={set('dueDays')} /></Field>
            <Field label="From"><input required type="date" className="field" value={form.effectiveFrom} onChange={set('effectiveFrom')} /></Field>
            <button className="btn btn-primary" disabled={save.isPending}>Add</button>
            <FormError error={save.error} />
          </form>
        </Card>
      )}
      <Card>
        {query.isPending && <Skeleton />}
        {query.data?.length === 0 && <EmptyState title="No registrations for this entity" />}
        {Boolean(query.data?.length) && (
          <table className="fin-table">
            <thead><tr><th>Tax</th><th>Jurisdiction</th><th>Number</th><th>Filing</th><th>From</th></tr></thead>
            <tbody>
              {query.data!.map((r) => (
                <tr key={r.id}>
                  <td>{r.tax_label}</td><td>{jurisdictions.find((j) => j.code === r.jurisdiction_code)?.name}</td>
                  <td className="tabular">{r.registration_number}</td><td>{r.frequency_label}</td><td>{formatDate(r.effective_from, user.locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

export default function TaxPage() {
  const [tab, setTab] = useState<Tab>('returns');
  return (
    <>
      <PageHeader title="Tax Management" description="Tax codes, rate history, returns and filing dates." />
      <FinancialContext />
      <div className="mb-5"><LedgerAnalysis section="tax" highlights={["pbt","tax","etr","tax_shield"]} /></div>
      <div role="tablist" aria-label="Tax" className="mb-3 inline-flex rounded-control border border-line bg-surface p-0.5">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`rounded-[5px] px-3 py-1 text-[13px] ${tab === id ? 'bg-accent-soft font-medium text-accent' : 'text-ink-2 hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'returns' && <Returns />}
      {tab === 'forms' && <StatutoryForms />}
      {tab === 'codes' && <Codes />}
      {tab === 'packs' && <Packs />}
      {tab === 'registrations' && <Registrations />}
    </>
  );
}
