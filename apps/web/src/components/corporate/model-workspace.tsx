'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, Skeleton } from '@/components/ui';
import { api, formatDate, formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { CalculationStatus } from '@/components/metrics/metric-cards';

interface FormField {
  key: string; label: string; type: 'percent' | 'amount' | 'number' | 'series' | 'text' | 'choice' | 'rows';
  hint?: string; optional?: boolean; /** Where the company's own figure comes from (model_kinds.fields_json). */ source?: string; options?: { value: string; label: string }[]; columns?: { key: string; label: string }[];
}
export interface ModelKind { code: string; label: string; description: string; is_valuation: boolean; fields: FormField[] }
type Values = Record<string, any>;

function Rows({ field, value, onChange }: { field: FormField; value: Record<string, string>[]; onChange: (rows: Record<string, string>[]) => void }) {
  const columns = field.columns ?? [];
  const rows = value.length ? value : [Object.fromEntries(columns.map((c) => [c.key, '']))];
  return (
    <fieldset className="sm:col-span-2">
      <legend className="text-[13px] font-medium">{field.label}{field.optional ? ' (optional)' : ''}</legend>
      <table className="mt-1 w-full text-[13px]">
        <thead><tr>{columns.map((c) => <th key={c.key} className="pb-1 text-start font-normal text-ink-2">{c.label}</th>)}<th><span className="sr-only">Remove</span></th></tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((c) => <td key={c.key} className="pe-1 pb-1"><input aria-label={`${c.label} ${i + 1}`} className="field w-full" value={row[c.key] ?? ''} onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, [c.key]: e.target.value } : r)))} /></td>)}
              <td className="pb-1"><button type="button" aria-label={`Remove row ${i + 1}`} className="p-1 text-ink-3 hover:text-negative" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 size={14} aria-hidden /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="btn mt-1" onClick={() => onChange([...rows, Object.fromEntries(columns.map((c) => [c.key, '']))])}><Plus size={14} aria-hidden /> Add a row</button>
    </fieldset>
  );
}

function ModelForm({ kind, values, onChange }: { kind: ModelKind; values: Values; onChange: (v: Values) => void }) {
  const set = (key: string, value: unknown) => onChange({ ...values, [key]: value });
  return (
    <div className="grid gap-3 p-4 sm:grid-cols-2">
      {kind.fields.map((f) => {
        if (f.type === 'rows') return <Rows key={f.key} field={f} value={values[f.key] ?? []} onChange={(r) => set(f.key, r)} />;
        const label = `${f.label}${f.optional ? ' (optional)' : ''}`;
        if (f.type === 'choice') {
          return <Field key={f.key} label={label} hint={f.hint}><select required={!f.optional} className="field w-full" value={values[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)}><option value="">Choose…</option>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>;
        }
        if (f.type === 'series' || f.type === 'text') {
          return <div key={f.key} className="sm:col-span-2"><Field label={label} hint={f.hint}><textarea required={!f.optional} className="field tabular min-h-16 w-full" value={values[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} /></Field></div>;
        }
        return <Field key={f.key} label={label} hint={f.hint}><input required={!f.optional} inputMode="decimal" className="field tabular w-full text-end" value={values[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} /></Field>;
      })}
    </div>
  );
}

function Figure({ label, value, unit }: { label: string; value: string | null; unit: string }) {
  const { user } = useWorkspace();
  const shown = value === null ? 'Not available' : unit === 'money' ? formatMoney(value, { locale: user.locale }) : unit === 'percent' ? `${value}%` : unit === 'times' ? `${value}x` : unit === 'years' ? `${value} years` : value;
  return <div className="rounded-card border border-line bg-surface p-3"><dt className="text-[12px] text-ink-2">{label}</dt><dd className="tabular mt-1 text-lg font-semibold">{shown}</dd></div>;
}

export function ModelResult({ result }: { result: any }) {
  return (
    <div>
      {/* A model output is labelled with the status of its kind (Forecast, Estimated, Calculated), so it is never read as an actual. */}
      {result.calculation_status && (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-[12px] text-ink-2"><CalculationStatus status={result.calculation_status} />{result.calculation_note}</p>
      )}
      {result.warnings.map((w: string) => <p key={w} role="status" className="mb-3 rounded-card bg-warning-soft px-4 py-2 text-[13px] text-warning">{w}</p>)}
      <dl className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{result.summary.map((f: any) => <Figure key={f.label} {...f} />)}</dl>
      {result.tables.map((t: any) => (
        <Card key={t.title} title={t.title} className="mb-4">
          <div className="overflow-auto">
            <table className="fin-table">
              <thead><tr>{t.columns.map((c: string, i: number) => <th key={c} className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
              <tbody>{t.rows.map((row: (string | null)[], i: number) => <tr key={i}>{row.map((cell, j) => <td key={j} className={j ? 'num tabular' : ''}>{cell ?? 'Not available'}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}

/** A model type's whole workspace. The form comes from its row in model_kinds and the result from the engine, so every type uses this one screen. */
export function ModelWorkspace({ kind, dealId = null, initialId = null, onSaved }: { kind: ModelKind; dealId?: string | null; initialId?: string | null; onSaved?: (id: string) => void }) {
  const { entity, period, user, can } = useWorkspace();
  const client = useQueryClient();
  const scope = dealId ? `&dealId=${dealId}` : '';
  const models = useQuery<any[]>({ queryKey: ['models', entity.id, kind.code, dealId], queryFn: () => api(`/corporate/models?entityId=${entity.id}&kind=${kind.code}${scope}`) });
  const [selected, setSelected] = useState<string | null>(initialId);
  const [values, setValues] = useState<Values>({});
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [shown, setShown] = useState<any>(null);
  const detail = useQuery<any>({ queryKey: ['model', selected], enabled: Boolean(selected), queryFn: () => api(`/corporate/models/${selected}`) });
  useEffect(() => {
    const latest = detail.data?.versions[0];
    if (latest) { setValues(latest.assumptions); setShown(latest.result); }
  }, [detail.data]);
  const refresh = () => { client.invalidateQueries({ queryKey: ['models'] }); client.invalidateQueries({ queryKey: ['model', selected] }); };
  const calculate = useMutation<any>({ mutationFn: () => api('/corporate/calculate', { method: 'POST', body: { kind: kind.code, assumptions: values } }), onSuccess: setShown });
  const save = useMutation<any>({
    mutationFn: () => (selected
      ? api(`/corporate/models/${selected}/versions`, { method: 'POST', body: { assumptions: values, note: note || null } })
      : api('/corporate/models', { method: 'POST', body: { entityId: entity.id, kind: kind.code, name, assumptions: values, dealId } })),
    onSuccess: (r) => { setShown(r.result); setNote(''); if (r.id) setSelected(r.id); refresh(); onSaved?.(r.id ?? selected); },
  });
  // The fields this model can take from the company's ledger and assumptions; the engine fills them, or says why not.
  const sourced = kind.fields.filter((f) => f.source);
  const fill = useMutation<any>({
    mutationFn: () => api('/corporate/models/prefill', { method: 'POST', body: { entityId: entity.id, periodId: period?.id, kind: kind.code } }),
    onSuccess: (r) => setValues((v) => ({ ...v, ...r.values })),
  });
  const filled = fill.data ? Object.keys(fill.data.values).map((k) => kind.fields.find((f) => f.key === k)?.label ?? k) : [];
  const startNew = () => { setSelected(null); setValues({}); setShown(null); setName(''); };
  const editable = can('corporate.edit');
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div>
        <Card title="Assumptions" className="mb-4">
          <form onSubmit={(e) => { e.preventDefault(); calculate.mutate(); }}>
            {sourced.length > 0 && period && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas px-4 py-3 text-[13px]">
                <span className="text-ink-2">{sourced.length} of these figures can come from {entity.name}'s ledger and settings (twelve months to {period.name}).</span>
                <button type="button" className="btn" disabled={fill.isPending} onClick={() => fill.mutate()}>
                  <Database size={14} aria-hidden /> {fill.isPending ? 'Reading the ledger…' : `Fill from ${entity.name}`}
                </button>
                {fill.data && (
                  <div role="status" className="w-full space-y-1 text-[12px]">
                    {filled.length > 0 && <p className="text-positive">Filled from the company: {filled.join(', ')}. Check them before calculating.</p>}
                    {fill.data.missing.map((m: any) => <p key={m.key} className="text-warning">{m.label}: not filled, {m.reason}.</p>)}
                  </div>
                )}
                <FormError error={fill.error} />
              </div>
            )}
            <ModelForm kind={kind} values={values} onChange={setValues} />
            <div className="flex flex-wrap items-end gap-2 border-t border-line p-4">
              <button className="btn btn-primary" disabled={calculate.isPending}>{calculate.isPending ? 'Calculating…' : 'Calculate'}</button>
              {editable && !selected && <><input aria-label="Model name" className="field" placeholder="Name to save as" value={name} onChange={(e) => setName(e.target.value)} /><button type="button" className="btn" disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>Save</button></>}
              {editable && selected && <><input aria-label="What changed" className="field" placeholder="What changed" value={note} onChange={(e) => setNote(e.target.value)} /><button type="button" className="btn" disabled={save.isPending} onClick={() => save.mutate()}>Save as new version</button></>}
            </div>
            <FormError error={calculate.error ?? save.error} />
          </form>
        </Card>
        {shown ? <ModelResult result={shown} /> : <Card><EmptyState title="No result yet">Enter assumptions and calculate. Results are models, not actuals.</EmptyState></Card>}
      </div>
      <div className="space-y-4">
        <Card title="Saved models" actions={selected ? <button className="text-[13px] text-accent hover:underline" onClick={startNew}>New</button> : undefined}>
          {models.error ? <ErrorState error={models.error} onRetry={() => models.refetch()} /> : !models.data ? <Skeleton rows={3} /> : models.data.length ? (
            <ul className="divide-y divide-line text-[13px]">
              {models.data.map((m) => (
                <li key={m.id}><button className={`block w-full px-4 py-2 text-start hover:bg-subtle ${m.id === selected ? 'bg-accent-soft' : ''}`} onClick={() => setSelected(m.id)}>{m.name}<span className="block text-[12px] text-ink-2">Version {m.latest_version}, {formatDate(m.updated_at, user.locale, user.timeZone)}</span></button></li>
              ))}
            </ul>
          ) : <EmptyState title="None saved" />}
        </Card>
        {detail.data && (
          <Card title="Versions">
            <ul className="divide-y divide-line text-[13px]">
              {detail.data.versions.map((v: any) => (
                <li key={v.version_no}><button className="block w-full px-4 py-2 text-start hover:bg-subtle" onClick={() => { setValues(v.assumptions); setShown(v.result); }}>Version {v.version_no}{v.note ? `: ${v.note}` : ''}<span className="block text-[12px] text-ink-2">{v.created_by_name}, {formatDate(v.created_at, user.locale, user.timeZone)}</span></button></li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
