'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { readFile } from '@/lib/files';
import { UploadSummaryCard } from './upload-summary';

type Line = {
  kind_code: string; line_key: string; label: string; amounts: (string | null)[]; treatment: string | null; account_id: string | null; remembered: boolean;
  /** How the saved mapping was found, how sure it is, and whether a person must still confirm it (mapping_methods). */
  method_label: string | null; confidence: 'HIGH' | 'MEDIUM' | 'LOW' | null; review_status: 'APPROVED' | 'PENDING_REVIEW' | null;
  /** The account type the file stated for a trial balance line (Asset, Expense…). */
  source_type: string | null;
};

/** What the upload holds before anything posts: accounts and how they are mapped, the periods, the totals and the checks. */
function PreviewSummary({ preview }: { preview: any }) {
  const { user } = useWorkspace();
  const s = preview.summary;
  if (!s) return null;
  const v = preview.validation;
  const stat = (label: string, value: ReactNode, tone = '') => (
    <div className="rounded-[10px] border border-line px-3 py-2"><p className="text-[11px] text-ink-2">{label}</p><p className={`text-[15px] font-semibold tabular ${tone}`}>{value}</p></div>
  );
  return (
    <div className="space-y-3 border-b border-line p-4">
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {stat('Accounts', s.lines)}
        {stat('Mapped', s.mapped, 'text-positive')}
        {stat('To confirm', s.to_review, s.to_review ? 'text-warning' : '')}
        {stat('Unmapped', s.unmapped, s.unmapped ? 'text-negative' : '')}
        {stat('Periods', s.periods ? `${s.periods}${s.undated ? ` (+${s.undated} undated)` : ''}` : s.undated ? `${s.undated} undated` : '—', s.undated ? 'text-warning' : '')}
        {stat('Currency', s.currency)}
      </div>
      <p className="text-[13px] text-ink-2">
        {s.first_period && <>Reporting {formatDate(s.first_period, user.locale)}{s.last_period !== s.first_period ? ` to ${formatDate(s.last_period, user.locale)}` : ''}, each column {String(s.frequency).toLowerCase().replace('_', ' ')}. </>}
        {s.sheet && <>Read from “{s.sheet}”{v?.header_row ? `, heading row ${v.header_row}` : ''}{s.file ? ` of ${s.file}` : ''}. </>}
        {s.latest && <>Latest period ({s.latest.heading}): debits <Money value={s.latest.closing_debit} />, credits <Money value={s.latest.closing_credit} />{s.latest.balanced ? ', balanced.' : <span className="text-negative">, difference {s.latest.difference}.</span>} </>}
        {s.balanced_periods !== null && v?.periods?.length > 1 && <>{s.balanced_periods} of {v.periods.length} periods balance.</>}
      </p>
      {v?.checks?.length > 0 && (
        <ul className="space-y-0.5 text-[13px]">
          {v.checks.map((c: any) => (
            <li key={c.sheet} className={c.agreed === c.compared ? 'text-positive' : 'text-warning'}>
              {c.sheet}: {c.compared ? `${c.agreed} of ${c.compared} figures agree with ${c.against}` : `nothing in common with ${c.against}`}. <span className="text-ink-2">{c.note}</span>
            </li>
          ))}
        </ul>
      )}
      {preview.warnings?.length > 0 && (
        <details className="text-[13px]" open={preview.warnings.length <= 3}>
          <summary className="cursor-pointer text-warning">{preview.warnings.length} warning(s): these do not stop posting</summary>
          <ul className="mt-1 list-disc space-y-0.5 ps-6 text-ink-2">{preview.warnings.map((w: string) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}
    </div>
  );
}


function NewAccount({ statement, options, onCreated }: { statement: string; options: any; onCreated: (id: string) => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState({ code: '', name: '', subtype: '' });
  const subtypes = options.subtypes.filter((s: any) => statement === 'TB' || s.statement === statement);
  const create = useMutation<any>({
    mutationFn: () => api('/accounts', { method: 'POST', body: { ...form, cashFlowTag: subtypes.find((s: any) => s.code === form.subtype)?.default_cash_flow_tag } }),
    onSuccess: (r) => { client.invalidateQueries({ queryKey: ['statement-options'] }); onCreated(r.id); },
  });
  return (
    <span className="mt-1 flex flex-wrap items-end gap-1">
      <input aria-label="New account code" placeholder="Code" className="field w-20" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
      <input aria-label="New account name" placeholder="Name" className="field w-40" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <select aria-label="Classification" className="field" value={form.subtype} onChange={(e) => setForm({ ...form, subtype: e.target.value })}><option value="">Classification…</option>{subtypes.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}</select>
      <button type="button" className="btn" disabled={!form.code || !form.name || !form.subtype || create.isPending} onClick={() => create.mutate()}>Create</button>
      <FormError error={create.error} />
    </span>
  );
}

/** What the posted figures say, read back from the ledger by the same reports every module uses. */
function AnalysisResults({ periodEnd }: { periodEnd: string }) {
  const { entity, periods, setPeriodId, user } = useWorkspace();
  const period = useMemo(() => {
    if (!periodEnd) return undefined;
    const t = new Date(`${periodEnd.slice(0, 10)}T12:00:00Z`).getTime();
    return periods.find((p) => {
      const s = new Date(p.start_date).getTime();
      const e = new Date(p.end_date).getTime();
      return (s - 86_400_000) <= t && t <= (e + 86_400_000);
    }) ?? periods.find((p) => p.name.includes(periodEnd.slice(0, 4)) && p.has_postings) ?? periods.find((p) => p.has_postings);
  }, [periods, periodEnd]);
  useEffect(() => { if (period) setPeriodId(period.id); }, [period?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = period ? `entityId=${entity.id}&periodId=${period.id}&view=ytd` : '';
  const income = useQuery<any>({ queryKey: ['statement', 'income-statement', entity.id, period?.id, 'ytd', 'year'], queryFn: () => api(`/reports/income-statement?${q}&compare=year`), enabled: Boolean(period) });
  const balance = useQuery<any>({ queryKey: ['statement', 'balance-sheet', entity.id, period?.id, 'analysis'], queryFn: () => api(`/reports/balance-sheet?entityId=${entity.id}&periodId=${period!.id}`), enabled: Boolean(period) });
  const ratios = useQuery<any>({ queryKey: ['analysis', 'ratios', entity.id, period?.id, 'ytd'], queryFn: () => api(`/analysis/ratios?${q}&compare=year`), enabled: Boolean(period) });
  if (!period) return <Skeleton rows={4} />;
  const totals = (d: any) => (d?.rows ?? []).filter((r: any) => r.kind === 'total');
  const shownRatios = (ratios.data?.ratios ?? []).filter((r: any) => r.value !== null).slice(0, 10);
  const links: [string, string][] = [['/accounts/statements', 'Financial statements'], ['/analysis/ratios', 'Ratios'], ['/analysis/overview', 'Financial analysis'], ['/planning/variance', 'FP&A'], ['/corporate/football-field', 'Valuation'], ['/risk', 'Risk']];
  return (
    <div className="space-y-3 p-4">
      <p className="text-[13px] text-ink-2">Year to date ending {formatDate(periodEnd, user.locale)}, {entity.functional_currency}, from the posted figures. Every report, ratio, plan, valuation and risk measure now reads them.</p>
      <div className="grid gap-4 lg:grid-cols-3">
        {[['Income statement', income], ['Balance sheet', balance]].map(([title, query]: any) => (
          <div key={title} className="min-w-0 rounded-card border border-line">
            <p className="border-b border-line px-3 py-2 text-[13px] font-semibold">{title}</p>
            {query.error ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : !query.data ? <Skeleton rows={4} /> : (
              <table className="fin-table"><tbody>{totals(query.data).map((r: any) => (
                <tr key={r.key} className={r.emphasis ? 'font-semibold' : ''}><td>{r.label}</td><td className="num"><Money value={r.current} signed /></td></tr>
              ))}</tbody></table>
            )}
          </div>
        ))}
        <div className="min-w-0 rounded-card border border-line">
          <p className="border-b border-line px-3 py-2 text-[13px] font-semibold">Key ratios</p>
          {ratios.error ? <ErrorState error={ratios.error} onRetry={() => ratios.refetch()} /> : !ratios.data ? <Skeleton rows={4} /> : shownRatios.length ? (
            <table className="fin-table"><tbody>{shownRatios.map((r: any) => (
              <tr key={r.key ?? r.label}><td>{r.label}</td><td className="num">{r.value}{r.suffix ?? ''}</td></tr>
            ))}</tbody></table>
          ) : <p className="p-3 text-[13px] text-ink-2">No ratio can be worked out from these figures yet.</p>}
        </div>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">{links.map(([href, label]) => <Link key={href} className="text-accent hover:underline" href={href}>{label}</Link>)}</p>
    </div>
  );
}

function Mapping({ id, options }: { id: string; options: any }) {
  const { can, user, entity } = useWorkspace();
  const client = useQueryClient();
  const upload = useQuery<any>({ queryKey: ['statement-import', id], queryFn: () => api(`/statement-imports/${id}`) });
  const preview = useQuery<any>({ queryKey: ['statement-preview', id], queryFn: () => api(`/statement-imports/${id}/preview`) });
  const [lines, setLines] = useState<Record<string, { treatment: string | null; accountId: string | null }>>({});
  const [columns, setColumns] = useState<Record<string, string | null>>({});
  const [creating, setCreating] = useState<string | null>(null);
  // A statement type in the address (?kind=TRIAL_BALANCE, from the Trial Balance Import menu entry) is chosen for the upload.
  const [kind, setKind] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('kind')) ?? 'AUTO');

  const formatDateInputValue = (val: any, heading?: string): string => {
    if (val) {
      const str = String(val);
      if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        const d = str.slice(0, 10);
        if (d >= '1970-01-01' && d <= '2099-12-31') return d;
      }
    }
    if (heading) {
      const match = heading.match(/\b(20\d{2})[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\d|3[01])\b/);
      if (match) return `${match[1]}-${match[2]}-${match[3]}`;
      const iso = heading.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
      if (iso) return iso[1];
    }
    return '';
  };

  useEffect(() => {
    if (!upload.data) return;
    setLines(Object.fromEntries(upload.data.lines.map((l: Line) => [`${l.kind_code}|${l.line_key}`, { treatment: l.treatment, accountId: l.account_id }])));
    setColumns(Object.fromEntries(upload.data.columns.map((c: any) => [`${c.kind_code}|${c.column_no}`, formatDateInputValue(c.period_end, c.heading) || null])));
  }, [upload.data]);
  const refresh = () => {
    client.invalidateQueries({ queryKey: ['statement-import', id] });
    client.invalidateQueries({ queryKey: ['statement-preview', id] });
    client.invalidateQueries({ queryKey: ['statement-imports'] });
    client.refetchQueries({ queryKey: ['statement-import', id] });
    client.refetchQueries({ queryKey: ['statement-preview', id] });
  };
  // The statements follow a different financial year from the company's: change the company's year here and recheck.
  const fixYear = useMutation({
    mutationFn: (fix: any) => api(`/entities/${fix.entity_id}`, { method: 'PATCH', body: { fiscalYearStartMonth: fix.suggested_start_month } }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ['context'] }); client.invalidateQueries({ queryKey: ['clients'] }); refresh(); },
  });
  const [summary, setSummary] = useState<any>(null);
  const afterMapping = (r: any) => { setSummary(r); client.invalidateQueries({ queryKey: ['statement-options'] }); refresh(); };
  // Files are read one after another, so each sees what the previous ones added; the results are shown together.
  // How CSV files write their numbers; a workbook carries numbers as numbers and ignores this.
  const [csv, setCsv] = useState({ delimiter: ',', decimal: '.', thousands: ',' });
  // The files last read, so a person can read one again taking only the worksheet they choose.
  const [lastFiles, setLastFiles] = useState<File[]>([]);
  const addFile = useMutation<any[], Error, { files: File[]; sheets?: string[] }>({
    mutationFn: async ({ files, sheets }) => {
      const results: any[] = [];
      for (const file of files) {
        try {
          const r = await api(`/statement-imports/${id}/files`, { method: 'POST', body: { kindCode: kind, fileName: file.name, ...(await readFile(file)), ...(/.csv$/i.test(file.name) ? { csv } : {}), ...(sheets ? { sheets } : {}) } });
          results.push({ file: file.name, ...r });
        } catch (error) {
          results.push({ file: file.name, error: (error as Error).message });
        }
      }
      return results;
    },
    onSuccess: (results: any[]) => {
      const ok = results.filter((r) => !r.error);
      afterMapping({
        files: results,
        auto_map: {
          mapped: ok.reduce((n, r) => n + (r.auto_map?.mapped ?? 0), 0), created: ok.flatMap((r) => r.auto_map?.created ?? []),
          unmatched: ok.flatMap((r) => r.auto_map?.unmatched ?? []), to_review: ok.reduce((n, r) => n + (r.auto_map?.to_review ?? 0), 0),
        },
      });
    },
  });
  const readFiles = (files: File[]) => { setLastFiles(files); addFile.mutate({ files }); };
  const readSheet = (fileName: string, sheet: string) => {
    const file = lastFiles.find((f) => f.name === fileName);
    if (file) addFile.mutate({ files: [file], sheets: [sheet] });
  };
  const remap = useMutation<any, Error>({
    mutationFn: () => api(`/statement-imports/${id}/auto-map`, { method: 'POST', body: {} }),
    onSuccess: (r: any[]) => afterMapping({ auto_map: { mapped: r.reduce((n, k) => n + k.mapped, 0), created: r.flatMap((k) => k.created), unmatched: r.flatMap((k) => k.unmatched), to_review: r.reduce((n, k) => n + (k.to_review ?? 0), 0) } }),
  });
  // Lines ticked for mapping together, and the period a long trial balance shows (one column of many).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTarget, setBulkTarget] = useState('');
  const [shownColumn, setShownColumn] = useState<Record<string, number>>({});
  const [showPeriods, setShowPeriods] = useState(false);
  const applyBulk = () => {
    if (!bulkTarget || !selected.size) return;
    const value = bulkTarget === '__IGNORE' ? { treatment: 'IGNORE', accountId: null } : { treatment: 'ACCOUNT', accountId: bulkTarget };
    setLines({ ...lines, ...Object.fromEntries([...selected].map((key) => [key, value])) });
    setSelected(new Set());
    setBulkTarget('');
  };
  const confirm = useMutation<any, Error>({
    mutationFn: () => api(`/statement-imports/${id}/confirm-mappings`, { method: 'POST', body: {} }),
    onSuccess: refresh,
  });
  const save = useMutation({
    mutationFn: (extra: object = {}) => api(`/statement-imports/${id}`, {
      method: 'PATCH',
      body: {
        ...extra,
        columns: Object.entries(columns).map(([k, v]) => { const [kindCode, n] = k.split('|'); return { kindCode, columnNo: Number(n), periodEnd: v || null }; }),
        lines: Object.entries(lines).map(([k, v]) => { const [kindCode, lineKey] = k.split('|'); return { kindCode, lineKey, treatment: v.treatment, accountId: v.treatment === 'ACCOUNT' ? v.accountId : null }; }),
      },
    }),
    onSuccess: refresh,
  });
  const [analysed, setAnalysed] = useState<any>(null);
  const analyse = useMutation<any, Error>({
    mutationFn: async () => { await save.mutateAsync({}); return api(`/statement-imports/${id}/analyse`, { method: 'POST', body: {} }); },
    onSuccess: (r) => { setAnalysed(r); client.invalidateQueries({ queryKey: ['periods'] }); refresh(); },
  });
  const approve = useMutation({ mutationFn: () => api(`/statement-imports/${id}/approve`, { method: 'POST', body: {} }), onSuccess: refresh });
  const reject = useMutation({ mutationFn: () => { const reason = window.prompt('Why send it back?'); return reason ? api(`/statement-imports/${id}/reject`, { method: 'POST', body: { reason } }) : Promise.resolve(); }, onSuccess: refresh });
  const clearUpload = useMutation({
    mutationFn: () => api(`/statement-imports/${id}/clear`, { method: 'POST', body: {} }),
    onSuccess: () => { setSummary(null); refresh(); },
  });
  const deleteCol = useMutation({
    mutationFn: ({ kindCode, columnNo }: { kindCode: string; columnNo: number }) =>
      api(`/statement-imports/${id}/columns/${kindCode}/${columnNo}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const u = upload.data;
  const editable = u && ['DRAFT', 'REJECTED'].includes(u.status) && can('statements.import');
  const byKind = useMemo(() => options.kinds.map((k: any) => ({ ...k, lines: (u?.lines ?? []).filter((l: Line) => l.kind_code === k.code), cols: (u?.columns ?? []).filter((c: any) => c.kind_code === k.code) })), [u, options.kinds]);
  if (upload.error) return <ErrorState error={upload.error} onRetry={() => upload.refetch()} />;
  if (!u) return <Skeleton rows={8} />;
  const p = preview.data;
  return (
    <div className="space-y-4">
      <Card
        title={u.title}
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge status={u.status} />
            {editable && u.lines.length > 0 && (
              <button
                type="button"
                className="btn text-xs text-rose-600 hover:bg-rose-50 border-rose-200 inline-flex items-center gap-1"
                disabled={clearUpload.isPending}
                onClick={() => {
                  if (window.confirm('Clear all uploaded statements and columns in this draft to start fresh?')) {
                    clearUpload.mutate();
                  }
                }}
              >
                <Trash2 size={13} />
                <span>{clearUpload.isPending ? 'Clearing…' : 'Clear statements'}</span>
              </button>
            )}
          </div>
        }
      >
        <div className="grid gap-3 p-4 sm:grid-cols-3">
          <Field label="Each column covers">
            <select disabled={!editable} className="field w-full" value={u.frequency_code} onChange={(e) => save.mutate({ frequencyCode: e.target.value })}>{options.frequencies.map((f: any) => <option key={f.code} value={f.code}>{f.label}</option>)}</select>
          </Field>
          <Field label="Retained earnings account" hint="Takes the balancing figure each period.">
            <select disabled={!editable} className="field w-full" value={u.retained_account_id ?? ''} onChange={(e) => save.mutate({ retainedAccountId: e.target.value })}>{options.accounts.filter((a: any) => a.statement === 'BS').map((a: any) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
          </Field>
          <label className="flex items-center gap-2 self-end text-[13px]"><input type="checkbox" disabled={!editable} checked={u.expenses_negative} onChange={(e) => save.mutate({ expensesNegative: e.target.checked })} /> Expenses are shown as negative numbers or in brackets</label>
        </div>
        {editable && (
          <div className="flex flex-wrap items-end gap-2 border-t border-line p-4">
            <Field label="Statement"><select className="field" value={kind} onChange={(e) => setKind(e.target.value)}><option value="AUTO">Detect automatically</option>{options.kinds.map((k: any) => <option key={k.code} value={k.code}>{k.label}</option>)}</select></Field>
            <Field label="Files (.xlsx, .xls, .csv or .pdf)" hint="Choose one or several. Every sheet of a workbook is read: trial balances by their headings (account, debit, credit, period), wherever the heading row is; statements by their names. Later years are added beside earlier ones."><input type="file" multiple accept=".csv,.xlsx,.xls,.pdf" className="field" onChange={(e) => { const list = Array.from(e.target.files ?? []); if (list.length) readFiles(list); e.target.value = ''; }} /></Field>
            <Field label="CSV delimiter"><select className="field" value={csv.delimiter} onChange={(e) => setCsv({ ...csv, delimiter: e.target.value, decimal: e.target.value === ',' && csv.decimal === ',' ? '.' : csv.decimal })}>
              <option value=",">Comma</option><option value=";">Semicolon</option><option value={'	'}>Tab</option><option value="|">Pipe</option>
            </select></Field>
            <Field label="CSV numbers"><select className="field" value={`${csv.decimal}${csv.thousands}`} onChange={(e) => setCsv({ ...csv, decimal: e.target.value[0] as string, thousands: e.target.value.slice(1) })}>
              <option value=".,">1,234.56</option><option value=",.">1.234,56</option><option value=", ">1 234,56</option><option value={".'"}>1'234.56</option><option value=".">1234.56</option>
            </select></Field>
            {addFile.isPending && <span className="pb-2 text-[13px] text-ink-2">Reading every sheet and matching lines…</span>}
            <FormError error={addFile.error} />
          </div>
        )}
        {summary && (
          <div className="border-t border-line p-4">
            <UploadSummaryCard
              summary={summary}
              options={options}
              currentEntityName={entity.name}
              onReadSheet={editable ? readSheet : undefined}
              onDismiss={() => setSummary(null)}
            />
          </div>
        )}
      </Card>

      {byKind.filter((k: any) => k.lines.length).map((k: any) => {
        // A long trial balance (sixty months) shows one period at a time; its period ends are listed separately.
        const compact = k.cols.length > 4;
        const shown = Math.min(shownColumn[k.code] ?? k.cols.length - 1, k.cols.length - 1);
        const visibleCols = compact ? k.cols.filter((c: any) => c.column_no === k.cols[shown]?.column_no) : k.cols;
        const undated = k.cols.filter((c: any) => !columns[`${k.code}|${c.column_no}`]);
        const accountOptions = options.accounts.filter((a: any) => k.statement === 'TB' || a.statement === k.statement);
        const keys = k.lines.map((l: Line) => `${l.kind_code}|${l.line_key}`);
        const unmappedKeys = keys.filter((key: string) => !lines[key]?.treatment || k.lines.find((l: Line) => `${l.kind_code}|${l.line_key}` === key)?.review_status === 'PENDING_REVIEW');
        const columnHeader = (c: any) => (
          <div className="flex items-center justify-end gap-1.5">
            <span>{c.heading}</span>
            {editable && (
              <button
                type="button"
                className="rounded p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                title={`Delete column ${c.heading}`}
                disabled={deleteCol.isPending}
                onClick={() => {
                  if (window.confirm(`Delete column "${c.heading}" and its figures from this statement?`)) {
                    deleteCol.mutate({ kindCode: k.code, columnNo: c.column_no });
                  }
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>
        );
        const dateInput = (c: any) => (
          <input aria-label={`Period end for ${c.heading}`} type="date" disabled={!editable} className={`field mt-1 block w-36 ms-auto ${!columns[`${k.code}|${c.column_no}`] ? 'border-warning' : ''}`} value={columns[`${k.code}|${c.column_no}`] ?? ''} onChange={(e) => setColumns({ ...columns, [`${k.code}|${c.column_no}`]: e.target.value || null })} />
        );
        return (
          <Card key={k.code} title={k.label} actions={editable && k.statement && (
            <span className="flex flex-wrap gap-2">
              {k.lines.some((l: Line) => l.review_status === 'PENDING_REVIEW') && (
                <button className="btn btn-primary" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                  {confirm.isPending ? 'Confirming…' : `Confirm ${k.lines.filter((l: Line) => l.review_status === 'PENDING_REVIEW').length} suggestion(s) as shown`}
                </button>
              )}
              <button className="btn" disabled={remap.isPending} onClick={() => remap.mutate()}>{remap.isPending ? 'Matching…' : 'Map automatically'}</button>
            </span>
          )}>
            {compact && (
              <div className="border-b border-line px-4 py-3 text-[13px]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="text-ink-2">{k.cols.length} periods, {k.cols[0]?.heading} to {k.cols[k.cols.length - 1]?.heading}{undated.length ? <span className="text-warning"> · {undated.length} without a period end</span> : ' · all dated'}</span>
                  <label className="flex items-center gap-2">Show figures for
                    <select className="field" value={shown} onChange={(e) => setShownColumn({ ...shownColumn, [k.code]: Number(e.target.value) })}>
                      {k.cols.map((c: any, i: number) => <option key={c.column_no} value={i}>{c.heading}{columns[`${k.code}|${c.column_no}`] ? ` (${columns[`${k.code}|${c.column_no}`]})` : ''}</option>)}
                    </select>
                  </label>
                  <button type="button" className="text-accent hover:underline" onClick={() => setShowPeriods((v) => !v)}>{showPeriods ? 'Hide period ends' : undated.length ? 'Give the missing period ends' : 'Show period ends'}</button>
                </div>
                {(showPeriods || (undated.length > 0 && undated.length <= 6)) && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    {(showPeriods ? k.cols : undated).map((c: any) => <div key={c.column_no} className="rounded-[10px] border border-line p-2 text-end text-[12px]">{columnHeader(c)}{dateInput(c)}</div>)}
                  </div>
                )}
              </div>
            )}
            {editable && k.statement && (
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-[13px]">
                {selected.size > 0 ? (
                  <>
                    <span className="font-medium">{selected.size} selected</span>
                    <select aria-label="Map the selected lines to" className="field w-72" value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)}>
                      <option value="">Map the selected lines to…</option>
                      <option value="__IGNORE">Subtotal or heading: ignore</option>
                      {accountOptions.map((a: any) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                    </select>
                    <button type="button" className="btn btn-sm" disabled={!bulkTarget} onClick={applyBulk}>Apply</button>
                    <button type="button" className="btn btn-sm" onClick={() => setSelected(new Set())}>Clear selection</button>
                  </>
                ) : (
                  <span className="text-ink-2">
                    {unmappedKeys.length ? `${unmappedKeys.length} line(s) still need a choice or a confirmation.` : 'Every line has a treatment.'}
                    {unmappedKeys.length > 1 && <button type="button" className="ms-2 text-accent hover:underline" onClick={() => setSelected(new Set(unmappedKeys))}>Select them to map together</button>}
                  </span>
                )}
              </div>
            )}
            <div className="overflow-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    {editable && k.statement && <th className="w-8"><input type="checkbox" aria-label="Select every line" checked={selected.size > 0 && keys.every((key: string) => selected.has(key))} onChange={(e) => setSelected(e.target.checked ? new Set(keys) : new Set())} /></th>}
                    <th>Line</th>
                    {k.lines.some((l: Line) => l.source_type) && <th>Type in file</th>}
                    {visibleCols.map((c: any) => (
                      <th key={c.column_no} className="num">
                        {compact ? <span>{c.heading} closing</span> : <>{columnHeader(c)}{dateInput(c)}</>}
                      </th>
                    ))}
                    <th>Treatment</th>
                  </tr>
                </thead>
                <tbody>
                  {k.lines.map((l: Line) => {
                    const key = `${l.kind_code}|${l.line_key}`;
                    const v = lines[key] ?? { treatment: null, accountId: null };
                    const value = v.treatment === 'ACCOUNT' ? v.accountId ?? '' : v.treatment ? `__${v.treatment}` : '';
                    return (
                      <tr key={key} className={v.treatment === 'IGNORE' ? 'text-ink-3' : ''}>
                        {editable && k.statement && <td><input type="checkbox" aria-label={`Select ${l.label}`} checked={selected.has(key)} onChange={(e) => { const next = new Set(selected); if (e.target.checked) next.add(key); else next.delete(key); setSelected(next); }} /></td>}
                        <td>
                          {l.label}
                          {l.review_status === 'PENDING_REVIEW'
                            ? <span className="block text-[11px] font-medium text-warning">Suggested ({l.method_label}, {l.confidence?.toLowerCase()} confidence): confirm or change it before posting</span>
                            : l.remembered && <span className="block text-[11px] text-ink-3">Saved for this company{l.method_label ? ` · ${l.method_label}` : ''}</span>}
                        </td>
                        {k.lines.some((x: Line) => x.source_type) && <td className="text-[12px] text-ink-2">{l.source_type ?? '—'}</td>}
                        {visibleCols.map((c: any) => { const a = l.amounts[c.column_no]; return <td key={c.column_no} className="num">{a === null || a === undefined ? '—' : <Money value={a} />}</td>; })}
                        <td>
                          <select aria-label={`Treatment of ${l.label}`} disabled={!editable} className={`field w-64 ${!v.treatment ? 'border-warning' : ''}`} value={value} onChange={(e) => {
                            const next = e.target.value;
                            if (next === '__NEW') { setCreating(key); return; }
                            setLines({ ...lines, [key]: next.startsWith('__') ? { treatment: next.slice(2), accountId: null } : next ? { treatment: 'ACCOUNT', accountId: next } : { treatment: null, accountId: null } });
                          }}>
                            <option value="">Choose…</option>
                            {k.statement ? <>
                              <option value="__IGNORE">Subtotal or heading: ignore</option>
                              {can('accounts.manage') && <option value="__NEW">Create a new account…</option>}
                              {accountOptions.map((a: any) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                            </> : <>
                              <option value="__IGNORE">For reference only</option>
                              <option value="__NET_CASH_CHANGE">Net change in cash: check it</option>
                            </>}
                          </select>
                          {creating === key && k.statement && <NewAccount statement={k.statement} options={options} onCreated={(accountId) => { setLines({ ...lines, [key]: { treatment: 'ACCOUNT', accountId } }); setCreating(null); }} />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}

      {u.lines.length > 0 ? (
        <Card
          title={u.status === 'POSTED' ? 'Posted Figures' : 'What will be posted'}
          actions={
            u.status === 'SUBMITTED' && !u.approval_required && can('statements.import') ? (
              <button className="btn btn-primary shadow-xs font-semibold px-4" disabled={analyse.isPending} onClick={() => analyse.mutate()}>
                {analyse.isPending ? 'Analysing…' : 'Analyse'}
              </button>
            ) : editable && (
              <span className="flex items-center gap-2">
                <button className="btn" disabled={save.isPending} onClick={() => save.mutate({})}>
                  Save mapping
                </button>
                <button
                  className="btn btn-primary shadow-xs font-semibold px-4 inline-flex items-center gap-1.5"
                  disabled={analyse.isPending || Boolean(p?.problems?.length)}
                  onClick={() => analyse.mutate()}
                  title={p?.problems?.length ? `Resolve ${p.problems.length} issue(s) before posting` : 'Analyse statement figures and post to General Ledger'}
                >
                  <span>{analyse.isPending ? 'Analysing…' : u.approval_required ? 'Analyse and send for approval' : 'Analyse'}</span>
                </button>
              </span>
            )
          }
        >
          <FormError error={save.error ?? analyse.error ?? approve.error ?? reject.error ?? remap.error} />
          {u.status === 'SUBMITTED' && can('journal.approve') && u.created_by !== user.id && (
            <div className="flex gap-2 p-4"><button className="btn btn-primary" disabled={approve.isPending} onClick={() => approve.mutate()}>Approve and post</button><button className="btn" onClick={() => reject.mutate()}>Send back</button></div>
          )}
          {u.status === 'SUBMITTED' && u.created_by === user.id && <p className="p-4 text-[13px] text-ink-2">A second person approves before these figures post.</p>}
          {preview.error && <ErrorState error={preview.error} onRetry={() => preview.refetch()} />}
          {u.status === 'POSTED' ? (
            <p className="p-4 text-[13px]">These figures are in the ledger. Upload a corrected file into a new upload to post only the differences.</p>
          ) : u.status === 'SUBMITTED' && !u.approval_required ? (
            <p className="p-4 text-[13px]">Sent for approval before your organisation stopped requiring it. Analyse posts it now.</p>
          ) : p && (<><PreviewSummary preview={p} />{p.problems.length ? (
            <div>
              <p className="px-4 pt-4 text-[13px] font-medium text-negative">{p.problems.length} thing(s) to resolve before Analyse can post:</p>
              <ul className="list-disc p-4 pt-2 ps-8 text-[13px] text-warning">{p.problems.map((x: string) => <li key={x}>{x}</li>)}</ul>
              {p.fiscal_year_fix && (
                <div className="mx-4 mb-4 flex flex-wrap items-center gap-3 rounded-[10px] border border-line bg-canvas p-3 text-[13px]">
                  {!p.fiscal_year_fix.allowed ? (
                    <span className="text-ink-2">{p.fiscal_year_fix.reason}</span>
                  ) : can('entities.manage') ? (
                    <>
                      <span className="text-ink-2">These statements follow a different financial year. Periods stay as they are; year-to-date ranges and year boundaries move.</span>
                      <button type="button" className="btn btn-primary btn-sm" disabled={fixYear.isPending} onClick={() => fixYear.mutate(p.fiscal_year_fix)}>
                        {fixYear.isPending ? 'Changing…' : p.fiscal_year_fix.label}
                      </button>
                    </>
                  ) : (
                    <span className="text-ink-2">Ask someone who manages companies to change the financial year: {p.fiscal_year_fix.label.replace(/^Make /, '')}.</span>
                  )}
                  <FormError error={fixYear.error} />
                </div>
              )}
            </div>
          ) : p.nothing_to_post ? <EmptyState title="Nothing to post">The ledger already holds these figures.</EmptyState> : (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead><tr><th>Period ended</th><th className="num">Profit</th><th className="num">To retained earnings</th><th>Cash flow check</th><th className="num">Lines</th></tr></thead>
                <tbody>{p.periods.map((x: any) => (
                  <tr key={x.period_end}>
                    <td>{formatDate(x.period_end, user.locale)}</td><td className="num"><Money value={x.profit} /></td><td className="num"><Money value={x.balancing_to_retained} /></td>
                    <td>{x.cash_agrees === null ? 'Not checked' : x.cash_agrees ? 'Agrees' : <span className="text-negative">Stated {x.cash_change_stated}, derived {x.cash_change_derived}</span>}</td>
                    <td className="num">{x.lines.length}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}</>)}
          {analysed?.approval_required && <p className="p-4 text-[13px]">Sent for approval. Your organisation asks a second person to approve uploaded figures before they post; change this under Organisation Settings.</p>}
          {u.journals.length > 0 && <p className="p-4 text-[13px]">Journals: {u.journals.map((j: any) => <Link key={j.journal_id} className="me-2 text-accent hover:underline" href={`/accounts/journals/${j.journal_id}`}>{j.number ?? j.period_end} ({j.status.toLowerCase().replace('_', ' ')})</Link>)}</p>}
        </Card>
      ) : (
        <Card>
          <div className="flex flex-col items-center justify-center p-8 text-center text-ink-2">
            <span className="flex size-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500 mb-3">
              <Download size={22} className="rotate-180" />
            </span>
            <h3 className="text-sm font-semibold text-ink">Upload Financial Statements or Trial Balance</h3>
            <p className="max-w-md text-[13px] mt-1 text-ink-3">
              Select one or more Excel (.xlsx), CSV or PDF files above to import. Once parsed, statement lines and the <strong className="text-ink">Analyse</strong> button will appear here to verify mappings and post figures to the General Ledger.
            </p>
          </div>
        </Card>
      )}
      {p?.checks && p.periods.length > 0 && u.status !== 'POSTED' && <ValidationChecks preview={p} />}
      {(u.status === 'POSTED' || (analysed && !analysed.approval_required)) && (u.journals.length > 0 || analysed?.period_ends?.length > 0) && (
        <Card title="Analysis">
          <AnalysisResults periodEnd={(analysed?.period_ends?.length ? analysed.period_ends : u.journals.map((j: any) => String(j.period_end).slice(0, 10))).slice(-1)[0]} />
        </Card>
      )}
    </div>
  );
}

const CHECK_TONE: Record<string, string> = { PASS: 'bg-positive-soft text-positive', FAIL: 'bg-negative-soft text-negative', NOT_RUN: 'bg-subtle text-ink-2' };
const CHECK_LABEL: Record<string, string> = { PASS: 'Pass', FAIL: 'Fail', NOT_RUN: 'Not run' };

/** Each validation check by period. Critical failures stop posting; a check without the figures it needs says so rather than passing. */
function ValidationChecks({ preview }: { preview: any }) {
  const { user } = useWorkspace();
  const periods: any[] = preview.periods;
  const result = (code: string, period: any) => period.checks.find((c: any) => c.code === code);
  const failed = preview.checks.filter((d: any) => periods.some((p) => result(d.code, p)?.status === 'FAIL'));
  return (
    <Card title="Validation checks">
      <div className="overflow-auto">
        <table className="fin-table text-[13px]">
          <thead><tr><th>Check</th><th>Severity</th>{periods.map((p) => <th key={p.period_end}>{formatDate(p.period_end, user.locale)}</th>)}</tr></thead>
          <tbody>{preview.checks.map((d: any) => (
            <tr key={d.code}>
              <td><span className="font-medium">{d.code} {d.name}</span><span className="block text-[12px] text-ink-2">{d.description}</span></td>
              <td><span className={`rounded-full px-2 py-0.5 text-[12px] ${d.severity === 'CRITICAL' ? 'bg-negative-soft text-negative' : d.severity === 'HIGH' ? 'bg-warning-soft text-warning' : 'bg-subtle text-ink-2'}`}>{d.severity.toLowerCase()}</span></td>
              {periods.map((p) => {
                const r = result(d.code, p);
                if (!d.is_implemented || !r) return <td key={p.period_end} className="text-[12px] text-ink-3">Not yet available</td>;
                const detail = [r.expected !== null && `Expected ${r.expected}`, r.actual !== null && `actual ${r.actual}`, r.difference !== null && `difference ${r.difference}`, r.note].filter(Boolean).join(', ');
                return <td key={p.period_end} title={detail}><span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${CHECK_TONE[r.status]}`}>{CHECK_LABEL[r.status]}</span>{r.status === 'FAIL' && r.difference !== null && <span className="ms-2 tabular text-[12px] text-negative">{r.difference}</span>}</td>;
              })}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {failed.length > 0 && (
        <ul className="space-y-1 border-t border-line p-4 text-[13px]">
          {failed.map((d: any) => <li key={d.code}><span className="font-medium">{d.code}:</span> {d.resolution}</li>)}
        </ul>
      )}
    </Card>
  );
}

export default function UploadStatementsPage() {
  const { entity, can, user } = useWorkspace();
  const client = useQueryClient();
  const options = useQuery<any>({ queryKey: ['statement-options'], queryFn: () => api('/statement-imports/options'), enabled: can('statements.import') });
  const list = useQuery<any[]>({ queryKey: ['statement-imports', entity.id], queryFn: () => api(`/statement-imports?entityId=${entity.id}`) });
  const [open, setOpen] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  // ?import=<id> opens that upload, so other pages can hand over to it; ?kind=TRIAL_BALANCE names the page for a trial balance.
  const [trialBalance, setTrialBalance] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setOpen(q.get('import'));
    setTrialBalance(q.get('kind') === 'TRIAL_BALANCE');
  }, [entity.id]);
  const create = useMutation<any>({ mutationFn: () => api('/statement-imports', { method: 'POST', body: { entityId: entity.id, title } }), onSuccess: (r) => { setTitle(''); setOpen(r.id); client.invalidateQueries({ queryKey: ['statement-imports'] }); } });
  return (
    <>
      <PageHeader
        title={trialBalance ? 'Trial Balance Import' : 'Data Import Centre'}
        description="Upload a company's trial balance, or its income statement, balance sheet and cash flow. Lines are matched to accounts automatically; Analyse posts the figures, and every report, ratio, plan, valuation and risk measure uses them."
        actions={
          <div className="flex items-center gap-2">
            <a
              href="/FinAI_CA_Complete_Financial_Upload_Template.xlsx"
              download="FinAI_CA_Complete_Financial_Upload_Template.xlsx"
              className="btn inline-flex items-center gap-1.5 font-medium"
            >
              <Download size={15} />
              <span>Download CA Master Template (.xlsx)</span>
            </a>
            {open && <button className="btn" onClick={() => setOpen(null)}>All uploads</button>}
          </div>
        }
      />
      <FinancialContext />
      {open && options.data ? <Mapping id={open} options={options.data} /> : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <Card title={`Uploads for ${entity.name}`}>
            {list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data ? <Skeleton rows={4} /> : list.data.length ? (
              <table className="fin-table">
                <thead><tr><th>Title</th><th>Statements</th><th>Status</th><th>By</th><th>Created</th></tr></thead>
                <tbody>{list.data.map((i) => <tr key={i.id}><td><button className="text-start text-accent hover:underline" onClick={() => setOpen(i.id)}>{i.title}</button></td><td>{i.kinds ?? '—'}</td><td><StatusBadge status={i.status} /></td><td>{i.created_by_name}</td><td>{formatDate(i.created_at, user.locale, user.timeZone)}</td></tr>)}</tbody>
              </table>
            ) : <EmptyState title="No uploads yet" />}
          </Card>
          {can('statements.import') && (
            <Card title="New upload">
              <form className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
                <Field label="Title"><input required className="field w-full" placeholder="Accounts for the year ended 31 March 2026" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                <FormError error={create.error} />
                <button className="btn btn-primary justify-center" disabled={create.isPending}>Start</button>
                <p className="text-[12px] text-ink-2">Use a separate upload for each company. Choose the company in the Entity selector at the top.</p>
              </form>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
