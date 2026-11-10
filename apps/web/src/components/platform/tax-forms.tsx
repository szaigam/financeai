'use client';

import { useState } from 'react';
import { Input, Nothing, Problem, Section, op, useAct, useData } from './shared';

type Box = { boxCode: string; label: string; kind: 'SUM' | 'FORMULA'; measure?: string | null; ledger?: string | null; wholeUnits: boolean; terms: { boxCode: string; sign: 1 | -1 }[] };
type Draft = { id?: string; code: string; jurisdictionCode: string; taxType: string; name: string; authority: string; sourceNote: string; effectiveFrom: string; boxes: Box[] };

const emptyBox = (n: number): Box => ({ boxCode: String(n), label: '', kind: 'SUM', measure: 'TAX', ledger: 'AR', wholeUnits: false, terms: [] });
const fromForm = (f: any): Draft => ({
  id: f.status === 'DRAFT' ? f.id : undefined, code: f.code, jurisdictionCode: f.jurisdiction_code, taxType: f.tax_type, name: f.name, authority: f.authority,
  sourceNote: f.source_note, effectiveFrom: f.status === 'DRAFT' ? f.effective_from : '',
  boxes: f.boxes.map((b: any) => ({ boxCode: b.box_code, label: b.label, kind: b.kind, measure: b.measure, ledger: b.ledger, wholeUnits: b.whole_units, terms: b.terms.map((t: any) => ({ boxCode: t.box_code, sign: t.sign })) })),
});
// Terms are typed as "+1 -2" so a formula reads as it does on the authority's form.
const termsText = (terms: Box['terms']) => terms.map((t) => `${t.sign > 0 ? '+' : '-'}${t.boxCode}`).join(' ');
const parseTerms = (text: string) => text.split(/\s+/).filter(Boolean).map((t) => ({ boxCode: t.replace(/^[+-]/, ''), sign: (t.startsWith('-') ? -1 : 1) as 1 | -1 }));

/** Statutory tax forms: entered from the authority's published layout, versioned, published, retired. */
export function TaxForms() {
  const forms = useData<any[]>('tax-forms', '/tax-forms');
  const reference = useData<any>('reference', '/reference');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<unknown>(null);
  const save = useAct(async () => {
    setError(null);
    const { id, code, jurisdictionCode, taxType, ...content } = draft!;
    const body = { ...content, boxes: draft!.boxes.map((b) => (b.kind === 'SUM' ? { ...b, terms: [] } : { ...b, measure: null, ledger: null })) };
    if (id) await op(`/tax-forms/${id}`, 'PUT', body);
    else await op('/tax-forms', 'POST', { ...body, code, jurisdictionCode, taxType });
    setDraft(null);
  });
  const act = useAct(({ id, action }: { id: string; action: 'publish' | 'retire' | 'delete' }) =>
    action === 'delete' ? op(`/tax-forms/${id}`, 'DELETE') : op(`/tax-forms/${id}/${action}`, 'POST', {}));
  const open = async (id: string, asNewVersion: boolean) => {
    try {
      const f = await op<any>(`/tax-forms/${id}`);
      setDraft(asNewVersion ? { ...fromForm({ ...f, status: 'PUBLISHED' }), id: undefined } : fromForm(f));
    } catch (e) { setError(e); }
  };
  const setBox = (i: number, patch: Partial<Box>) => setDraft((d) => d && { ...d, boxes: d.boxes.map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  if (forms.error) return <Problem error={forms.error} />;
  return (
    <Section title="Statutory tax forms" actions={!draft && (
      <button className="btn btn-sm" onClick={() => setDraft({ code: '', jurisdictionCode: '', taxType: '', name: '', authority: '', sourceNote: '', effectiveFrom: '', boxes: [emptyBox(1)] })}>New form</button>
    )}>
      <p className="border-b border-line px-4 py-2 text-[12px] text-ink-2">
        Enter each box exactly as the authority publishes the form, and say where the layout comes from. A published version cannot change; a new version replaces it from its start date, and earlier periods keep their version. Organisations map their own tax codes to the boxes that add tax codes.
      </p>
      {draft ? (
        <form className="grid gap-3 p-4 text-[13px]" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
          <div className="grid gap-2 sm:grid-cols-3">
            <Input label="Form code" required disabled={Boolean(draft.id)} value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })} />
            <label className="text-[13px] font-medium">Jurisdiction
              <select className="field mt-1 block w-full" required disabled={Boolean(draft.id)} value={draft.jurisdictionCode} onChange={(e) => setDraft({ ...draft, jurisdictionCode: e.target.value })}>
                <option value="">Choose…</option>{(reference.data?.jurisdictions ?? []).map((j: any) => <option key={j.code} value={j.code}>{j.name}</option>)}
              </select>
            </label>
            <label className="text-[13px] font-medium">Tax type
              <select className="field mt-1 block w-full" required disabled={Boolean(draft.id)} value={draft.taxType} onChange={(e) => setDraft({ ...draft, taxType: e.target.value })}>
                <option value="">Choose…</option>{(reference.data?.tax_types ?? []).map((t: any) => <option key={t.code} value={t.code}>{t.label}</option>)}
              </select>
            </label>
            <Input label="Name" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <Input label="Authority" required value={draft.authority} onChange={(e) => setDraft({ ...draft, authority: e.target.value })} />
            <Input label="In force from" type="date" required value={draft.effectiveFrom} onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })} />
          </div>
          <Input label="Source of the layout (publication, URL, notice number)" required value={draft.sourceNote} onChange={(e) => setDraft({ ...draft, sourceNote: e.target.value })} />
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead><tr><th>Box</th><th>Label</th><th>Kind</th><th>Adds</th><th>Side</th><th>Formula</th><th>Whole units</th><th><span className="sr-only">Remove</span></th></tr></thead>
              <tbody>
                {draft.boxes.map((b, i) => (
                  <tr key={i}>
                    <td><input className="field w-16" required value={b.boxCode} onChange={(e) => setBox(i, { boxCode: e.target.value })} aria-label="Box code" /></td>
                    <td><input className="field min-w-[14rem]" required value={b.label} onChange={(e) => setBox(i, { label: e.target.value })} aria-label="Label" /></td>
                    <td><select className="field" value={b.kind} onChange={(e) => setBox(i, { kind: e.target.value as Box['kind'] })} aria-label="Kind"><option value="SUM">Adds tax codes</option><option value="FORMULA">Formula</option></select></td>
                    <td>{b.kind === 'SUM' && <select className="field" value={b.measure ?? 'TAX'} onChange={(e) => setBox(i, { measure: e.target.value })} aria-label="Adds"><option value="TAX">Tax</option><option value="TAXABLE">Amount before tax</option></select>}</td>
                    <td>{b.kind === 'SUM' && <select className="field" value={b.ledger ?? ''} onChange={(e) => setBox(i, { ledger: e.target.value || null })} aria-label="Side"><option value="AR">Sales</option><option value="AP">Purchases</option><option value="">Both</option></select>}</td>
                    <td>{b.kind === 'FORMULA' && <input className="field w-32" placeholder="+1 -2" defaultValue={termsText(b.terms)} onBlur={(e) => setBox(i, { terms: parseTerms(e.target.value) })} aria-label="Formula" />}</td>
                    <td className="text-center"><input type="checkbox" checked={b.wholeUnits} onChange={(e) => setBox(i, { wholeUnits: e.target.checked })} aria-label="Whole units" /></td>
                    <td><button type="button" className="text-negative hover:underline" onClick={() => setDraft({ ...draft, boxes: draft.boxes.filter((_, j) => j !== i) })}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-sm" onClick={() => setDraft({ ...draft, boxes: [...draft.boxes, emptyBox(draft.boxes.length + 1)] })}>Add box</button>
            <button className="btn btn-primary btn-sm" disabled={save.isPending}>Save draft</button>
            <button type="button" className="btn btn-sm" onClick={() => setDraft(null)}>Cancel</button>
          </div>
          <Problem error={save.error} />
        </form>
      ) : !forms.data?.length ? (
        <Nothing title="No statutory forms yet">Add a form from the authority's published layout.</Nothing>
      ) : (
        <div className="overflow-x-auto">
          <table className="fin-table">
            <thead><tr><th>Form</th><th>Version</th><th>Jurisdiction</th><th>Tax</th><th>In force</th><th>Status</th><th className="num">Boxes</th><th className="num">Organisations mapped</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {forms.data.map((f) => (
                <tr key={f.id}>
                  <td><span className="font-medium">{f.code}</span><span className="block text-[11px] text-ink-2">{f.name}</span></td>
                  <td className="num">{f.version}</td><td>{f.jurisdiction_code}</td><td>{f.tax_type}</td>
                  <td className="text-[12px]">{f.effective_from} to {f.effective_to ?? 'now'}</td><td>{f.status.toLowerCase()}</td>
                  <td className="num">{f.boxes}</td><td className="num">{f.organisations_mapped}</td>
                  <td className="space-x-2 whitespace-nowrap text-end text-[12px]">
                    {f.status === 'DRAFT' ? (<>
                      <button className="text-accent hover:underline" onClick={() => open(f.id, false)}>Edit</button>
                      <button className="text-accent hover:underline" onClick={() => act.mutate({ id: f.id, action: 'publish' })}>Publish</button>
                      <button className="text-negative hover:underline" onClick={() => act.mutate({ id: f.id, action: 'delete' })}>Delete</button>
                    </>) : (<>
                      <button className="text-accent hover:underline" onClick={() => open(f.id, true)}>New version</button>
                      {f.status === 'PUBLISHED' && <button className="text-ink-2 hover:underline" onClick={() => act.mutate({ id: f.id, action: 'retire' })}>Retire</button>}
                    </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Problem error={act.error ?? error} />
    </Section>
  );
}
