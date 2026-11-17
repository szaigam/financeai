'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, History, Link2, Search, Unlink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Metric } from '@/components/finance';
import { Card, Drawer, EmptyState, ErrorState, FormError, PageHeader, Pagination, Skeleton, ToolbarSelect } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

const PAGE = 50;
const CONFIDENCE: Record<string, string> = { HIGH: 'text-positive', MEDIUM: 'text-warning', LOW: 'text-negative' };

/** One line's history: who mapped it to what, how, and when. */
function LineHistory({ line, onClose }: { line: any; onClose: () => void }) {
  const { entity, user } = useWorkspace();
  const h = useQuery<any[]>({
    queryKey: ['mapping-history', entity.id, line.kind_code, line.line_key],
    queryFn: () => api(`/account-mappings/history?entityId=${entity.id}&kindCode=${line.kind_code}&lineKey=${encodeURIComponent(line.line_key)}`),
  });
  return (
    <Drawer title={`History: ${line.label ?? line.line_key}`} onClose={onClose}>
      {h.error ? <ErrorState error={h.error} /> : !h.data ? <Skeleton rows={4} /> : !h.data.length ? <EmptyState title="No changes recorded">Mappings saved before history was kept have none.</EmptyState> : (
        <ol className="space-y-3 text-[13px]">
          {h.data.map((e, i) => (
            <li key={i} className="rounded-card border border-line p-3">
              <p className="font-semibold">{({ SUGGESTED: 'Suggested', CONFIRMED: 'Confirmed', CHANGED: 'Changed by a person', CLEARED: 'Cleared' } as Record<string, string>)[e.action] ?? e.action}</p>
              <p>{e.treatment === 'ACCOUNT' ? `${e.account_code} ${e.account_name}` : e.treatment === 'IGNORE' ? 'Not posted (total, heading or memo)' : e.treatment ?? '—'}</p>
              <p className="text-ink-2">{e.method_label ?? '—'} · {e.changed_by_name ?? 'Unknown'} · {formatDate(e.changed_at, user.locale, user.timeZone)}</p>
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}

/** The company's account mapping: how every uploaded line posts, how sure each mapping is, what waits for review, and what has no mapping. */
export default function AccountMappingPage() {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const [status, setStatus] = useState('ALL');
  const [kindCode, setKindCode] = useState('');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [offset, setOffset] = useState(0);
  const [history, setHistory] = useState<any>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // ?status=PENDING_REVIEW or UNMAPPED, from the Data Validation page.
  useEffect(() => { const s = new URLSearchParams(window.location.search).get('status'); if (s) setStatus(s); }, []);
  useEffect(() => { const t = setTimeout(() => { setTerm(q); setOffset(0); }, 300); return () => clearTimeout(t); }, [q]);
  const params = new URLSearchParams({ entityId: entity.id, status, limit: String(PAGE), offset: String(offset), ...(kindCode ? { kindCode } : {}), ...(term ? { q: term } : {}) });
  const data = useQuery<any>({ queryKey: ['account-mappings', entity.id, status, kindCode, term, offset], queryFn: () => api(`/account-mappings?${params}`) });
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const refresh = () => { setSelected(new Set()); client.invalidateQueries({ queryKey: ['account-mappings'] }); };
  const confirm = useMutation<any, Error, { kindCode: string; lineKey: string }[]>({
    mutationFn: (lines) => api('/account-mappings/confirm', { method: 'POST', body: { entityId: entity.id, lines } }), onSuccess: refresh,
  });
  const change = useMutation<any, Error, { kindCode: string; lineKey: string; value: string }>({
    mutationFn: ({ kindCode: k, lineKey, value }) => api('/account-mappings', {
      method: 'PUT', body: { entityId: entity.id, kindCode: k, lineKey, treatment: value === '__IGNORE' ? 'IGNORE' : 'ACCOUNT', accountId: value === '__IGNORE' ? null : value },
    }),
    onSuccess: refresh,
  });
  const editable = can('statements.import');
  const d = data.data;
  const keyOf = (r: any) => `${r.kind_code}|${r.line_key}`;
  const pendingShown = (d?.rows ?? []).filter((r: any) => r.review_status === 'PENDING_REVIEW');
  const exportCsv = () => downloadCsv(`account-mapping-${entity.name}.csv`, [
    ['Statement', 'Line', 'Treatment', 'Account', 'Method', 'Confidence', 'Status', 'Updated'],
    ...(d?.rows ?? []).map((r: any) => [r.kind_code, r.label ?? r.line_key, r.treatment ?? 'Unmapped', r.account_code ? `${r.account_code} ${r.account_name}` : '', r.method_label, r.confidence, r.review_status ?? 'UNMAPPED', r.updated_at ? String(r.updated_at).slice(0, 19) : '']),
  ]);
  return (
    <>
      <PageHeader title="Account Mapping" actions={<button className="btn" disabled={!d?.rows.length} onClick={exportCsv}><Download size={15} aria-hidden /> Export</button>} />
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {!d && !data.error && <Card><Skeleton rows={8} /></Card>}
      {d && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Metric label="Mapped lines" icon={Link2} tint="bg-accent-soft text-accent" value={String(d.counts.total)} sub={`${d.counts.to_accounts} post to accounts, ${d.counts.not_posted} not posted`} />
            <Metric label="Awaiting confirmation" icon={AlertTriangle} tint="bg-warning-soft text-warning" value={String(d.counts.pending)} sub="Uploads using them cannot post" />
            <Metric label="Unmapped lines" icon={Unlink} tint="bg-negative-soft text-negative" value={String(d.counts.unmapped)} sub="In uploads, with no account yet" />
            <Metric label="Approved" icon={CheckCircle2} tint="bg-positive-soft text-positive" value={String(d.counts.approved)} sub="Confirmed or chosen by a person" />
          </div>
          <Card
            title={`Lines (${d.total})`}
            actions={editable && pendingShown.length > 0 && (
              <button className="btn btn-primary" disabled={confirm.isPending} onClick={() => confirm.mutate(
                (selected.size ? pendingShown.filter((r: any) => selected.has(keyOf(r))) : pendingShown).map((r: any) => ({ kindCode: r.kind_code, lineKey: r.line_key })),
              )}>
                <CheckCircle2 size={15} aria-hidden /> {selected.size ? `Confirm ${selected.size} selected` : `Confirm ${pendingShown.length} shown`}
              </button>
            )}
          >
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <label className="relative">
                <Search size={14} className="absolute start-2.5 top-2.5 text-ink-3" aria-hidden />
                <input aria-label="Search lines or accounts" className="field w-64 ps-8" placeholder="Search lines or accounts" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              <ToolbarSelect label="Status" value={status} onChange={(v) => { setStatus(v); setOffset(0); }}>
                <option value="ALL">All mapped</option><option value="PENDING_REVIEW">Awaiting confirmation</option><option value="APPROVED">Approved</option><option value="UNMAPPED">Unmapped</option>
              </ToolbarSelect>
              <ToolbarSelect label="Statement" value={kindCode} onChange={(v) => { setKindCode(v); setOffset(0); }}>
                <option value="">All</option>
                {d.kinds.map((k: any) => <option key={k.code} value={k.code}>{k.label}</option>)}
              </ToolbarSelect>
            </div>
            <FormError error={confirm.error ?? change.error} />
            {!d.rows.length ? <EmptyState title={status === 'UNMAPPED' ? 'Every uploaded line is mapped' : 'No mapping matches'}>{status === 'UNMAPPED' ? 'Nothing waits for an account.' : 'Upload statements under Data & Integrations, or change the filters.'}</EmptyState> : (
              <>
                <div className="overflow-auto">
                  <table className="fin-table">
                    <thead><tr>{editable && <th><span className="sr-only">Select</span></th>}<th>Line</th><th>Statement</th><th>Maps to</th><th>How it was found</th><th>Status</th><th><span className="sr-only">History</span></th></tr></thead>
                    <tbody>
                      {d.rows.map((r: any) => {
                        const value = r.treatment === 'ACCOUNT' ? r.account_id : r.treatment ? `__${r.treatment}` : '';
                        return (
                          <tr key={keyOf(r)}>
                            {editable && <td>{r.review_status === 'PENDING_REVIEW' && <input type="checkbox" aria-label={`Select ${r.label ?? r.line_key}`} checked={selected.has(keyOf(r))} onChange={(e) => { const n = new Set(selected); if (e.target.checked) n.add(keyOf(r)); else n.delete(keyOf(r)); setSelected(n); }} />}</td>}
                            <td className="min-w-56 font-medium">{r.label ?? r.line_key}{r.uploads ? <span className="block text-[11px] text-ink-3">In {r.uploads} upload(s)</span> : null}</td>
                            <td>{d.kinds.find((k: any) => k.code === r.kind_code)?.label ?? r.kind_code}</td>
                            <td className="min-w-72">
                              {editable ? (
                                <select aria-label={`Account for ${r.label ?? r.line_key}`} className="field w-full" value={value} disabled={change.isPending}
                                  onChange={(e) => e.target.value && change.mutate({ kindCode: r.kind_code, lineKey: r.line_key, value: e.target.value })}>
                                  <option value="">Choose…</option>
                                  <option value="__IGNORE">Not posted (total, heading or memo)</option>
                                  {r.treatment === 'NET_CASH_CHANGE' && <option value="__NET_CASH_CHANGE">Net change in cash (checked)</option>}
                                  {accounts.data?.filter((a) => a.is_active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                                </select>
                              ) : r.treatment === 'ACCOUNT' ? `${r.account_code} ${r.account_name}` : r.treatment ?? 'Unmapped'}
                            </td>
                            <td>{r.method_label ? <>{r.method_label}<span className={`block text-[11px] font-semibold ${CONFIDENCE[r.confidence] ?? ''}`}>{r.confidence?.toLowerCase()} confidence</span></> : '—'}</td>
                            <td>{r.review_status === 'PENDING_REVIEW' ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[12px] font-semibold text-warning">Awaiting confirmation</span>
                              : r.review_status === 'APPROVED' ? <span className="rounded-full bg-positive-soft px-2 py-0.5 text-[12px] font-semibold text-positive">Approved</span>
                                : <span className="rounded-full bg-negative-soft px-2 py-0.5 text-[12px] font-semibold text-negative">Unmapped</span>}</td>
                            <td>{r.review_status && <button className="btn h-8 px-2" aria-label={`History of ${r.label ?? r.line_key}`} onClick={() => setHistory(r)}><History size={14} aria-hidden /></button>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination total={d.total} limit={PAGE} offset={offset} onChange={setOffset} />
              </>
            )}
          </Card>
          <Card title="How mappings are found">
            <ul className="divide-y divide-line text-[13px]">
              {d.methods.map((m: any) => (
                <li key={m.code} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <span><span className="font-medium">{m.label}</span><span className="block text-ink-2">{m.description}</span></span>
                  <span className={`text-[12px] font-semibold ${CONFIDENCE[m.confidence]}`}>{m.confidence.toLowerCase()} confidence{m.needs_review ? ' · needs confirmation' : ''}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
      {history && <LineHistory line={history} onClose={() => setHistory(null)} />}
    </>
  );
}
