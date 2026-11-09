'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Card, Drawer, Field, FormError, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { type Entity, useWorkspace } from '@/lib/context';

const monthName = (month: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, month - 1, 1)));

function EntityForm({ entity, onClose }: { entity: Entity | null; onClose: () => void }) {
  const { jurisdictions, standards, currencies, user } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({
    name: entity?.name ?? '', jurisdictionCode: entity?.jurisdiction_code ?? '', functionalCurrency: entity?.functional_currency ?? '',
    fiscalYearStartMonth: String(entity?.fiscal_year_start_month ?? 1), standardCode: entity?.standard_code ?? '',
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => {
      const { name, jurisdictionCode, standardCode } = form;
      return entity
        ? api(`/entities/${entity.id}`, { method: 'PATCH', body: { name, jurisdictionCode, standardCode } })
        : api('/entities', { method: 'POST', body: form });
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['context'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title={entity ? `Edit ${entity.name}` : 'New legal entity'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <Field label="Country">
          <select required className="field w-full" value={form.jurisdictionCode} onChange={set('jurisdictionCode')}>
            <option value="">Select</option>
            {jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}
          </select>
        </Field>
        <Field label="Accounting standard">
          <select required className="field w-full" value={form.standardCode} onChange={set('standardCode')}>
            <option value="">Select</option>
            {standards.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Functional currency" hint="Cannot be changed after creation.">
          <select required disabled={Boolean(entity)} className="field w-full" value={form.functionalCurrency} onChange={set('functionalCurrency')}>
            <option value="">Select</option>
            {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
          </select>
        </Field>
        <Field label="Fiscal year starts" hint="Cannot be changed after creation. This year's periods are created for you.">
          <select disabled={Boolean(entity)} className="field w-full" value={form.fiscalYearStartMonth} onChange={set('fiscalYearStartMonth')}>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthName(i + 1, user.locale)}</option>)}
          </select>
        </Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save entity'}</button>
      </form>
    </Drawer>
  );
}

export default function EntitiesPage() {
  const { entities, jurisdictions, user } = useWorkspace();
  const [editing, setEditing] = useState<Entity | null | undefined>(undefined);
  return (
    <>
      <PageHeader
        title="Entity Management"
        description="Each legal entity keeps its own books, currency and fiscal year."
        actions={<button className="btn btn-primary" onClick={() => setEditing(null)}><Plus size={15} aria-hidden /> New entity</button>}
      />
      <Card>
        <div className="overflow-auto">
          <table className="fin-table">
            <thead><tr><th>Name</th><th>Country</th><th>Currency</th><th>Fiscal year starts</th><th>Standard</th><th><span className="sr-only">Edit</span></th></tr></thead>
            <tbody>
              {entities.map((e) => (
                <tr key={e.id}>
                  <td className="font-medium">{e.name}</td>
                  <td>{jurisdictions.find((j) => j.code === e.jurisdiction_code)?.name ?? e.jurisdiction_code}</td>
                  <td>{e.functional_currency}</td>
                  <td>{monthName(e.fiscal_year_start_month, user.locale)}</td>
                  <td>{e.accounting_standard}</td>
                  <td className="text-end"><button className="text-accent hover:underline" onClick={() => setEditing(e)}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {editing !== undefined && <EntityForm entity={editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}
