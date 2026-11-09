'use client';

import { type FormEvent, useMemo, useState } from 'react';
import { Input, Loading, Nothing, op, Problem, Section, useAct, useData } from './shared';

interface Field {
  name: string; label: string; type: string; maxLength: number | null; required: boolean; isKey: boolean; locked: boolean; generated: boolean;
  options: { value: string; label: string }[] | null;
}

const toForm = (field: Field, value: unknown) => {
  if (value === null || value === undefined) return '';
  if (field.type === 'boolean') return Number(value) ? '1' : '0';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};

function FieldInput({ field, value, disabled, onChange }: { field: Field; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const label = `${field.label}${field.required ? '' : ' (optional)'}`;
  if (field.type === 'boolean') {
    return (
      <label className="flex items-center gap-2 text-[13px] font-medium">
        <input type="checkbox" checked={value === '1'} disabled={disabled} onChange={(e) => onChange(e.target.checked ? '1' : '0')} /> {field.label}
      </label>
    );
  }
  if (field.options) {
    return (
      <label className="block text-[13px] font-medium">{label}
        <select className="field mt-1 block w-full" value={value} disabled={disabled} required={field.required} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {field.options.map((o) => <option key={o.value} value={o.value}>{o.label === o.value ? o.value : `${o.label} (${o.value})`}</option>)}
        </select>
      </label>
    );
  }
  if (field.type === 'textarea') {
    return <label className="block text-[13px] font-medium">{label}<textarea className="field mt-1 block min-h-16 w-full" value={value} disabled={disabled} required={field.required} maxLength={field.maxLength ?? undefined} onChange={(e) => onChange(e.target.value)} /></label>;
  }
  return (
    <Input
      label={label} value={value} disabled={disabled} required={field.required} maxLength={field.maxLength ?? undefined} inputMode={['integer', 'decimal'].includes(field.type) ? 'decimal' : undefined}
      type={field.type === 'date' ? 'date' : 'text'} onChange={(e) => onChange(e.target.value)}
    />
  );
}

function RowForm({ table, fields, row, onDone }: { table: string; fields: Field[]; row: any | null; onDone: () => void }) {
  const editable = fields.filter((f) => !f.generated);
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(editable.map((f) => [f.name, row ? toForm(f, row[f.name]) : f.type === 'boolean' ? '1' : ''])));
  const key = row ? Object.fromEntries(fields.filter((f) => f.isKey).map((f) => [f.name, row[f.name]])) : null;
  const save = useAct(() => {
    const present = editable.filter((f) => (row ? !f.isKey && !f.locked : form[f.name] !== '' || f.required));
    const values = Object.fromEntries(present.map((f) => [f.name, form[f.name] === '' ? null : form[f.name]]));
    return row ? op(`/masters/${table}`, 'PATCH', { key, values }) : op(`/masters/${table}`, 'POST', { values });
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onDone }); };
  return (
    <form onSubmit={submit} className="grid gap-3 border-b border-line bg-subtle p-4 sm:grid-cols-2">
      {editable.map((f) => (
        <FieldInput key={f.name} field={f} value={form[f.name]} disabled={Boolean(row) && (f.isKey || f.locked)} onChange={(v) => setForm({ ...form, [f.name]: v })} />
      ))}
      <div className="flex items-center gap-2 sm:col-span-2">
        <button className="btn btn-primary" disabled={save.isPending}>{row ? 'Save changes' : 'Add row'}</button>
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
        {row && fields.some((f) => f.locked) && <span className="text-[12px] text-ink-2">Dimmed fields stay fixed, because behaviour depends on them.</span>}
      </div>
      <div className="sm:col-span-2"><Problem error={save.error} /></div>
    </form>
  );
}

const cell = (field: Field, value: unknown) => {
  if (value === null || value === undefined || value === '') return <span className="text-ink-3">—</span>;
  if (field.type === 'boolean') return Number(value) ? 'Yes' : 'No';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
};

function MasterTable({ table }: { table: string }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const query = `?page=${page}${search ? `&search=${encodeURIComponent(search)}` : ''}`;
  const { data, error } = useData(`master-${table}-${query}`, `/masters/${table}${query}`);
  const remove = useAct((row: any) => op(`/masters/${table}/delete`, 'POST', { key: Object.fromEntries(data.fields.filter((f: Field) => f.isKey).map((f: Field) => [f.name, row[f.name]])) }));
  if (error) return <Section title="Master"><Problem error={error} /></Section>;
  if (!data) return <Section title="Master"><Loading /></Section>;
  const { definition, fields, rows, total, pageSize } = data as { definition: any; fields: Field[]; rows: any[]; total: number; pageSize: number };
  const shown = fields.filter((f) => !f.generated).slice(0, 7);
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const rowKey = (row: any) => fields.filter((f) => f.isKey).map((f) => row[f.name]).join('|');
  return (
    <Section
      title={definition.label}
      actions={definition.mode === 'FULL' ? <button className="btn btn-primary" onClick={() => setEditing('new')}>Add</button> : <span className="text-[12px] text-ink-2">{definition.mode === 'READ' ? 'Read-only' : 'Wording and order only'}</span>}
    >
      <p className="px-4 pt-3 text-[13px] text-ink-2">{definition.description}</p>
      <div className="p-4"><input aria-label={`Search ${definition.label}`} className="field w-full max-w-sm" placeholder="Search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
      {editing && <RowForm key={editing === 'new' ? 'new' : rowKey(editing)} table={table} fields={fields} row={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      <Problem error={remove.error} />
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="fin-table">
            <thead><tr>{shown.map((f) => <th key={f.name}>{f.label}</th>)}{definition.mode !== 'READ' && <th><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={rowKey(row)}>
                  {shown.map((f) => <td key={f.name} className={f.isKey ? 'tabular' : ''}>{cell(f, row[f.name])}</td>)}
                  {definition.mode !== 'READ' && (
                    <td className="space-x-2 whitespace-nowrap text-end">
                      <button className="text-accent hover:underline" onClick={() => setEditing(row)}>Edit</button>
                      {definition.mode === 'FULL' && <button className="text-negative hover:underline" onClick={() => { if (window.confirm(`Remove this row from ${definition.label}?`)) remove.mutate(row); }}>Remove</button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Nothing>{search ? 'Nothing matches that search.' : 'No rows yet.'}</Nothing>}
      <div className="flex items-center justify-between p-4 text-[13px] text-ink-2">
        <span>{total} {total === 1 ? 'row' : 'rows'}</span>
        <span className="flex items-center gap-2">
          <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          Page {page} of {pages}
          <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </span>
      </div>
    </Section>
  );
}

export function Masters() {
  const { data, error } = useData<any[]>('masters', '/masters');
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const groups = useMemo(
    () => (data ?? []).map((g) => ({ ...g, masters: g.masters.filter((m: any) => m.label.toLowerCase().includes(filter.toLowerCase())) })).filter((g) => g.masters.length),
    [data, filter],
  );
  if (error) return <Section title="Masters"><Problem error={error} /></Section>;
  if (!data) return <Section title="Masters"><Loading /></Section>;
  const current = selected ?? data[0]?.masters[0]?.table_name;
  return (
    <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <nav aria-label="Masters" className="rounded-card border border-line bg-surface p-2 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
        <input aria-label="Find a master" className="field mb-2 w-full" placeholder="Find a master" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {groups.map((g) => (
          <div key={g.code} className="mb-2">
            <p className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-ink-3">{g.label}</p>
            {g.masters.map((m: any) => (
              <button
                key={m.table_name} aria-current={m.table_name === current ? 'true' : undefined} onClick={() => setSelected(m.table_name)}
                className={`block w-full rounded-[5px] px-2 py-1 text-start text-[13px] ${m.table_name === current ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-subtle'}`}
              >{m.label}</button>
            ))}
          </div>
        ))}
      </nav>
      {current ? <MasterTable key={current} table={current} /> : <Section title="Masters"><Nothing>No masters are registered.</Nothing></Section>}
    </div>
  );
}

export function RoleMatrix() {
  const { data, error } = useData('role-matrix', '/role-matrix');
  const set = useAct(({ role, permissions }: any) => op(`/role-matrix/${role}`, 'PUT', { permissions }));
  const [search, setSearch] = useState('');
  if (error) return <Section title="Roles & permissions"><Problem error={error} /></Section>;
  if (!data) return <Section title="Roles & permissions"><Loading /></Section>;
  const granted = (role: string) => data.grants.filter((g: any) => g.role_code === role).map((g: any) => g.permission_code as string);
  const shown = data.permissions.filter((p: any) => `${p.code} ${p.description}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <Section title="Roles & permissions">
      <p className="px-4 pt-3 text-[13px] text-ink-2">Roles apply to every organisation, and a change takes effect on each user&apos;s next request. Add a role under Masters, then grant it permissions here.</p>
      <div className="p-4"><input aria-label="Search permissions" className="field w-full max-w-sm" placeholder="Search permissions" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <Problem error={set.error} />
      <div className="max-h-[70vh] overflow-auto">
        <table className="fin-table">
          <thead><tr><th>Permission</th>{data.roles.map((r: any) => <th key={r.code} className="text-center">{r.name}</th>)}</tr></thead>
          <tbody>
            {shown.map((p: any) => (
              <tr key={p.code}>
                <td><span className="tabular">{p.code}</span><span className="block text-[12px] text-ink-2">{p.description}</span></td>
                {data.roles.map((r: any) => {
                  const list = granted(r.code);
                  return (
                    <td key={r.code} className="text-center">
                      <input
                        type="checkbox" aria-label={`${r.name}: ${p.code}`} checked={list.includes(p.code)} disabled={set.isPending}
                        onChange={(e) => set.mutate({ role: r.code, permissions: e.target.checked ? [...list, p.code] : list.filter((c: string) => c !== p.code) })}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
