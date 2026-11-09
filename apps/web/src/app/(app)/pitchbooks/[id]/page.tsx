'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, use, useState } from 'react';
import { ModelResult } from '@/components/corporate/model-workspace';
import { ErrorState, FormError, Money, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

function StatementTable({ rows }: { rows: any[] }) {
  return (
    <table className="fin-table">
      <thead><tr><th>Line</th><th className="num">Current</th><th className="num">Prior year</th><th className="num">Change %</th></tr></thead>
      <tbody>{rows.map((r, i) => (
        <Fragment key={i}>
          <tr className="font-medium"><td>{r.label}</td><td className="num"><Money value={r.current} /></td><td className="num"><Money value={r.comparative} /></td><td className="num">{r.change_pct === null || r.change_pct === undefined ? '—' : `${r.change_pct}%`}</td></tr>
          {r.lines?.map((l: any, j: number) => <tr key={j}><td className="ps-6">{l.label ?? l.name}</td><td className="num"><Money value={l.current} /></td><td className="num"><Money value={l.comparative} /></td><td className="num">{l.change_pct === null || l.change_pct === undefined ? '—' : `${l.change_pct}%`}</td></tr>)}
        </Fragment>
      ))}</tbody>
    </table>
  );
}

function SectionBody({ section }: { section: any }) {
  const d = section.data;
  if (section.type_code === 'FINANCIALS' && d) return <><h3 className="mt-2 text-[13px] font-medium">Income statement</h3><StatementTable rows={d.income} /><h3 className="mt-4 text-[13px] font-medium">Balance sheet</h3><StatementTable rows={d.balance} /></>;
  if (section.type_code === 'RATIOS' && d) {
    return (
      <table className="fin-table">
        <thead><tr><th>Ratio</th><th className="num">Current</th><th className="num">Prior year</th></tr></thead>
        <tbody>{d.ratios.map((r: any) => <tr key={r.ratio_key}><td>{r.label}</td><td className="num">{r.value === null ? 'Not available' : `${r.value}${r.suffix}`}</td><td className="num">{r.comparative === null ? '—' : `${r.comparative}${r.suffix}`}</td></tr>)}</tbody>
      </table>
    );
  }
  if (section.type_code === 'VALUATION') {
    if (!d?.length) return <p className="text-[13px] text-ink-2">No valuation has been saved for this company.</p>;
    return (
      <table className="fin-table">
        <thead><tr><th>Method</th><th>Model</th><th className="num">Low</th><th className="num">High</th></tr></thead>
        <tbody>{d.map((r: any) => <tr key={r.id}><td>{r.method}</td><td>{r.name}</td><td className="num"><Money value={r.low} /></td><td className="num"><Money value={r.high} /></td></tr>)}</tbody>
      </table>
    );
  }
  if (section.type_code === 'MODEL') return d?.result ? <><p className="mb-2 text-[12px] text-ink-2">{d.name}, version {d.version}. A model built on stated assumptions, not actuals.</p><ModelResult result={d.result} /></> : <p className="text-[13px] text-ink-2">The model is no longer available.</p>;
  if (section.type_code === 'DEAL' && d) {
    return (
      <dl className="grid gap-3 text-[13px] sm:grid-cols-3">
        <div><dt className="text-ink-2">Counterparty</dt><dd>{d.counterparty}</dd></div>
        <div><dt className="text-ink-2">Indicative value</dt><dd>{d.indicative_value === null ? '—' : <><Money value={d.indicative_value} /> {d.currency}</>}</dd></div>
        <div><dt className="text-ink-2">Diligence</dt><dd>{d.tasks_done} of {d.tasks} tasks complete</dd></div>
        {d.profile && <div className="sm:col-span-3"><dt className="text-ink-2">Profile</dt><dd>{d.profile}</dd></div>}
      </dl>
    );
  }
  return null;
}

function Editor({ section, editable, onChange }: { section: any; editable: boolean; onChange: () => void }) {
  const [heading, setHeading] = useState(section.heading);
  const [text, setText] = useState(section.commentary ?? '');
  const save = useMutation({ mutationFn: (body: object) => api(`/pitchbooks/sections/${section.id}`, { method: 'PATCH', body }), onSuccess: onChange });
  const remove = useMutation({ mutationFn: () => api(`/pitchbooks/sections/${section.id}`, { method: 'DELETE' }), onSuccess: onChange });
  if (!editable) return section.commentary ? <p className="mb-3 whitespace-pre-wrap text-[13px]">{section.commentary}</p> : null;
  return (
    <div className="no-print mb-3 grid gap-2">
      <div className="flex gap-2">
        <input aria-label="Section heading" className="field flex-1" value={heading} onChange={(e) => setHeading(e.target.value)} onBlur={() => heading !== section.heading && save.mutate({ heading })} />
        <button className="btn" onClick={() => save.mutate({ sortOrder: Math.max(section.sort_order - 15, 0) })}>Move up</button>
        <button className="btn" onClick={() => save.mutate({ sortOrder: section.sort_order + 15 })}>Move down</button>
        <button className="btn btn-danger" onClick={() => { if (window.confirm('Remove this section?')) remove.mutate(); }}>Remove</button>
      </div>
      <textarea aria-label={`Commentary for ${section.heading}`} className="field min-h-20 w-full" placeholder="Commentary" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text !== (section.commentary ?? '') && save.mutate({ commentary: text || null })} />
      <FormError error={save.error ?? remove.error} />
    </div>
  );
}

export default function PitchbookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, user } = useWorkspace();
  const router = useRouter();
  const client = useQueryClient();
  const book = useQuery<any>({ queryKey: ['pitchbook', id], queryFn: () => api(`/pitchbooks/${id}`) });
  const options = useQuery<any>({ queryKey: ['pitchbook-options'], queryFn: () => api('/pitchbooks/options') });
  const models = useQuery<any[]>({ queryKey: ['models', book.data?.entity_id, 'all'], enabled: Boolean(book.data), queryFn: () => api(`/corporate/models?entityId=${book.data.entity_id}`) });
  const [add, setAdd] = useState({ typeCode: '', modelId: '' });
  const refresh = () => client.invalidateQueries({ queryKey: ['pitchbook', id] });
  const addSection = useMutation({
    mutationFn: () => {
      const type = options.data.sections.find((s: any) => s.code === add.typeCode);
      const model = models.data?.find((m) => m.id === add.modelId);
      return api(`/pitchbooks/${id}/sections`, { method: 'POST', body: { typeCode: add.typeCode, heading: model?.name ?? type.label, modelId: add.modelId || null } });
    },
    onSuccess: () => { setAdd({ typeCode: '', modelId: '' }); refresh(); },
  });
  const finalise = useMutation({ mutationFn: () => api(`/pitchbooks/${id}/finalise`, { method: 'POST', body: {} }), onSuccess: refresh });
  const copy = useMutation<any>({ mutationFn: () => api(`/pitchbooks/${id}/copy`, { method: 'POST', body: {} }), onSuccess: (r) => router.push(`/pitchbooks/${r.id}`) });
  const b = book.data;
  if (book.error) return <ErrorState error={book.error} onRetry={() => book.refetch()} />;
  if (!b) return <Skeleton rows={10} />;
  const editable = !b.frozen && can('deals.manage');
  const needsModel = options.data?.sections.find((s: any) => s.code === add.typeCode)?.needs_model;
  return (
    <div className="mx-auto max-w-4xl">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link className="btn" href="/pitchbooks">All pitchbooks</Link>
        <span className="flex flex-wrap gap-2">
          {b.frozen ? <span className="text-[13px] text-ink-2">Final, approved by {b.finalised_by_name} on {formatDate(b.finalised_at, user.locale, user.timeZone)}. Figures are frozen.</span>
            : can('deals.approve') && b.created_by !== user.id && <button className="btn" onClick={() => { if (window.confirm('Freeze the figures and make this final?')) finalise.mutate(); }}>Approve as final</button>}
          {can('deals.manage') && <button className="btn" onClick={() => copy.mutate()}>Copy as new draft</button>}
          <button className="btn btn-primary" onClick={() => window.print()}>Print or save as PDF</button>
        </span>
      </div>
      <FormError error={finalise.error ?? copy.error} />
      <article className="rounded-card border border-line bg-surface p-8 print:border-0 print:p-0">
        <header className="mb-8 border-b border-line pb-6">
          <p className="text-[12px] uppercase tracking-wide text-ink-2">{b.entity}{b.prepared_for ? `, prepared for ${b.prepared_for}` : ''}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{b.title}</h1>
          <p className="mt-2 text-[13px] text-ink-2">Figures for the year to {formatDate(b.period_end, user.locale)} in {b.currency}, under {b.standard}. {b.frozen ? 'Final.' : 'Draft: figures update until it is approved as final.'}</p>
        </header>
        {b.sections.map((s: any, n: number) => (
          <section key={s.id} className="mb-8 break-inside-avoid">
            <h2 className="mb-3 text-lg font-semibold">{n + 1}. {s.heading}</h2>
            <Editor key={`${s.id}-${s.sort_order}`} section={s} editable={editable} onChange={refresh} />
            <SectionBody section={s} />
          </section>
        ))}
      </article>
      {editable && options.data && (
        <div className="no-print mt-4 flex flex-wrap items-end gap-2 rounded-card border border-line bg-surface p-4">
          <label className="text-[13px] font-medium">Add a section
            <select className="field mt-1 block" value={add.typeCode} onChange={(e) => setAdd({ typeCode: e.target.value, modelId: '' })}><option value="">Choose…</option>{options.data.sections.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}</select>
          </label>
          {needsModel && <label className="text-[13px] font-medium">Model<select className="field mt-1 block" value={add.modelId} onChange={(e) => setAdd({ ...add, modelId: e.target.value })}><option value="">Choose…</option>{models.data?.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.kind_label})</option>)}</select></label>}
          <button className="btn" disabled={!add.typeCode || (needsModel && !add.modelId) || addSection.isPending} onClick={() => addSection.mutate()}>Add</button>
          <FormError error={addSection.error} />
        </div>
      )}
    </div>
  );
}
