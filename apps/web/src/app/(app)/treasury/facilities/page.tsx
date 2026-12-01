'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CreditCard, Layers, Plus, TrendingDown } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { TreasuryTabs } from '@/components/treasury/tabs';
import { Card, Drawer, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function ExecutiveTile({
  label,
  value,
  icon: Icon = Building2,
  theme = 'blue',
  subtitle,
}: {
  label: string;
  value: React.ReactNode;
  icon?: any;
  theme?: 'blue' | 'amber' | 'purple' | 'emerald';
  subtitle?: string;
}) {
  const themes = {
    blue: { iconBg: 'bg-blue-50 text-blue-600', border: 'hover:border-blue-300' },
    amber: { iconBg: 'bg-amber-50 text-amber-600', border: 'hover:border-amber-300' },
    purple: { iconBg: 'bg-purple-50 text-purple-600', border: 'hover:border-purple-300' },
    emerald: { iconBg: 'bg-emerald-50 text-emerald-600', border: 'hover:border-emerald-300' },
  };
  const t = themes[theme] || themes.blue;

  return (
    <div className={`group relative rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-all duration-200 hover:shadow-md ${t.border}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[12px] font-semibold text-slate-700 truncate" title={label}>
          {label}
        </span>
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 ${t.iconBg}`}>
          <Icon size={14} />
        </span>
      </div>
      <div className="text-[22px] font-extrabold text-slate-900 tracking-tight font-mono">
        {value}
      </div>
      {subtitle && (
        <p className="mt-1 text-[11px] text-slate-500 truncate">{subtitle}</p>
      )}
    </div>
  );
}

function NewFacilityDrawer({ onClose }: { onClose: () => void }) {
  const { entity } = useWorkspace();
  const client = useQueryClient();
  const options = useQuery<any>({ queryKey: ['treasury', 'options'], queryFn: () => api('/treasury/options') });
  const [form, setForm] = useState({
    code: '', name: '', lender: '', typeCode: '', limitAmount: '', isCommitted: true, rateBasis: '', interestRate: '', dayCount: '', methodCode: '', frequencyCode: '', termPeriods: '', startDate: '', maturityDate: '',
    scheduleText: '',
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const method = options.data?.methods.find((m: any) => m.code === form.methodCode);
  const lender = form.methodCode === 'LENDER_SCHEDULE';
  // One instalment per line, as the lender's schedule states it: due date, principal, interest. The server checks the dates
  // run forward and the principal repays the facility exactly.
  const scheduleLines = form.scheduleText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    // Semicolons or tabs separate the columns when amounts carry thousands commas (pasted from a spreadsheet); otherwise commas.
    const parts = /[;\t]/.test(l) ? l.split(/[;\t]/) : l.split(',');
    const [dueDate = '', principal = '', interest = '0'] = parts.map((x) => x.trim().replace(/,/g, ''));
    return { dueDate, principal, interest: interest || '0' };
  });
  const save = useMutation({
    mutationFn: () => api('/treasury/facilities', {
      method: 'POST',
      body: {
        ...form, scheduleText: undefined, entityId: entity.id,
        frequencyCode: method?.has_schedule && !lender ? form.frequencyCode : null, termPeriods: method?.has_schedule && !lender ? form.termPeriods : null,
        maturityDate: method?.has_schedule ? null : form.maturityDate, scheduleLines: lender ? scheduleLines : null,
      },
    }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ['treasury'] }); onClose(); },
  });
  const choices = (list?: any[]) => list?.map((o) => <option key={o.code} value={o.code}>{o.label}</option>);
  return (
    <Drawer title="New debt facility" onClose={onClose}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Code"><input required className="field w-full" value={form.code} onChange={set('code')} /></Field>
          <Field label="Type"><select required className="field w-full" value={form.typeCode} onChange={set('typeCode')}><option value="">Choose…</option>{choices(options.data?.facilityTypes)}</select></Field>
        </div>
        <Field label="Facility name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <Field label="Lender"><input required className="field w-full" value={form.lender} onChange={set('lender')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Limit (${entity.functional_currency})`}><input required inputMode="decimal" className="field tabular w-full text-end" value={form.limitAmount} onChange={set('limitAmount')} /></Field>
          <Field label="Interest rate %"><input required inputMode="decimal" className="field tabular w-full text-end" value={form.interestRate} onChange={set('interestRate')} /></Field>
          <Field label="Rate basis"><select required className="field w-full" value={form.rateBasis} onChange={set('rateBasis')}><option value="">Choose…</option>{choices(options.data?.rateBases)}</select></Field>
          <Field label="Day count"><select required className="field w-full" value={form.dayCount} onChange={set('dayCount')}><option value="">Choose…</option>{choices(options.data?.dayCounts)}</select></Field>
          <Field label="Repayment"><select required className="field w-full" value={form.methodCode} onChange={set('methodCode')}><option value="">Choose…</option>{choices(options.data?.methods)}</select></Field>
          <Field label="Start date"><input required type="date" className="field w-full" value={form.startDate} onChange={set('startDate')} /></Field>
          {lender ? null : method?.has_schedule ? (
            <>
              <Field label="Frequency"><select required className="field w-full" value={form.frequencyCode} onChange={set('frequencyCode')}><option value="">Choose…</option>{choices(options.data?.frequencies)}</select></Field>
              <Field label="Repayments"><input required inputMode="numeric" className="field w-full" value={form.termPeriods} onChange={set('termPeriods')} /></Field>
            </>
          ) : method && <Field label="Maturity date"><input required type="date" className="field w-full" value={form.maturityDate} onChange={set('maturityDate')} /></Field>}
        </div>
        {lender && (
          <Field label={`Lender's instalments (${scheduleLines.length}): due date, principal, interest, one per line`}>
            <textarea required rows={6} className="field w-full font-mono text-[12px]" value={form.scheduleText} onChange={set('scheduleText')}
              placeholder={'2026-05-15, 10000, 500\n2026-06-15, 0, 450\n2026-07-15, 90000, 450'} />
          </Field>
        )}
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={form.isCommitted} onChange={(e) => setForm({ ...form, isCommitted: e.target.checked })} /> Committed facility</label>
        <p className="text-[12px] text-ink-2">Principal and interest post to the debt and interest control accounts.</p>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Create facility'}</button>
      </form>
    </Drawer>
  );
}

export default function FacilitiesPage() {
  const { entity, can, user } = useWorkspace();
  const [showNew, setShowNew] = useState(false);
  const facilities = useQuery<any>({ queryKey: ['treasury', 'facilities', entity.id], queryFn: ({ signal }) => api(`/treasury/facilities?entityId=${entity.id}`, { signal }) });
  const d = facilities.data;
  return (
    <>
      <PageHeader title="Debt facilities" actions={can('treasury.manage') && <button className="btn btn-primary" onClick={() => setShowNew(true)}><Plus size={15} aria-hidden /> New facility</button>} />
      <FinancialContext />
      <TreasuryTabs current="facilities" />
      {facilities.error && <Card><ErrorState error={facilities.error} onRetry={() => facilities.refetch()} /></Card>}
      {!d && !facilities.error && <Card><Skeleton rows={8} /></Card>}
      {d && (() => {
        const totalLimit = d.rows.reduce((acc: number, f: any) => acc + Number(f.limit_amount || 0), 0);
        const totalOutstanding = d.rows.reduce((acc: number, f: any) => acc + Number(f.outstanding || 0), 0);
        const totalUndrawn = d.rows.reduce((acc: number, f: any) => acc + Number(f.undrawn || 0), 0);
        const totalAccrued = d.rows.reduce((acc: number, f: any) => acc + Number(f.accrued_interest || 0), 0);

        return (
          <>
            <div className="mb-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <ExecutiveTile
                label="Total Borrowing Limit"
                value={<Money value={String(totalLimit)} />}
                icon={Building2}
                theme="blue"
                subtitle="Approved committed borrowing capacity"
              />
              <ExecutiveTile
                label="Total Outstanding Debt"
                value={<Money value={String(totalOutstanding)} />}
                icon={CreditCard}
                theme="purple"
                subtitle="Drawn principal on balance sheet"
              />
              <ExecutiveTile
                label="Available Undrawn Buffer"
                value={<Money value={String(totalUndrawn)} />}
                icon={Layers}
                theme="emerald"
                subtitle="Immediately available liquidity headroom"
              />
              <ExecutiveTile
                label="Accrued Interest Payable"
                value={<Money value={String(totalAccrued)} />}
                icon={TrendingDown}
                theme="amber"
                subtitle="Cumulative interest accrued to date"
              />
            </div>

            <Card title="Facilities">
            {d.rows.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Facility</th><th>Type</th><th className="num">Limit</th><th className="num">Outstanding</th><th className="num">Undrawn</th><th className="num">Accrued interest</th><th className="num">Rate</th><th>Maturity</th><th>Next payment</th></tr></thead>
                  <tbody>{d.rows.map((f: any) => (
                    <tr key={f.id}>
                      <td><Link href={`/treasury/facilities/${f.id}`} className="text-accent hover:underline">{f.name}</Link><span className="block text-[12px] text-ink-2">{f.code}, {f.lender}</span></td>
                      <td>{f.type_label}</td><td className="num"><Money value={f.limit_amount} /></td><td className="num"><Money value={f.outstanding} /></td><td className="num"><Money value={f.undrawn} /></td>
                      <td className="num"><Money value={f.accrued_interest} /></td><td className="num">{f.interest_rate}% {f.rate_label}</td><td className="whitespace-nowrap">{formatDate(f.maturity_date, user.locale)}</td>
                      <td className="whitespace-nowrap">{f.next_due ? formatDate(f.next_due.due_date, user.locale) : '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <EmptyState title="No facilities yet" requires="treasury.manage">Add one to track drawdowns, repayments and interest.</EmptyState>}
          </Card>
          {d.rows.length > 0 && (
            <Card title="Maturity ladder" className="mt-4">
              <table className="fin-table"><thead><tr><th>Falling due</th><th className="num">Principal</th></tr></thead>
                <tbody>{d.ladder.map((l: any) => <tr key={l.label}><td>{l.label}</td><td className="num"><Money value={l.amount} /></td></tr>)}</tbody></table>
            </Card>
          )}
          </>
        );
      })()}
      {showNew && <NewFacilityDrawer onClose={() => setShowNew(false)} />}
    </>
  );
}
