'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download, FileStack, RefreshCw, Search, Upload } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Metric } from '@/components/finance';
import { Card, EmptyState, ErrorState, PageHeader, Pagination, Skeleton, StatusBadge, ToolbarSelect } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { downloadCsv } from '@/lib/csv';

interface Row {
  id: string; source: string; name: string; status: string; created_at: string; finished_at: string | null; by_name: string | null;
  records: number | null; journals: number | null; errors: number | null;
}
const PAGE = 25;
/** STATEMENT_UPLOAD, FILE_<kind> or SYNC_<connector>: where the data came from, in words. */
const sourceLabel = (s: string) => s === 'STATEMENT_UPLOAD' ? 'Statement upload' : s.startsWith('FILE_') ? `File import: ${s.slice(5).toLowerCase().replace(/_/g, ' ')}` : `Sync: ${s.slice(5).toLowerCase().replace(/_/g, ' ')}`;
const kindOf = (s: string) => s === 'STATEMENT_UPLOAD' ? 'UPLOAD' : s.startsWith('FILE_') ? 'FILE' : 'SYNC';

/** Every upload, file import and connector sync for the company, newest first, with records, journals and errors. */
export default function ImportHistoryPage() {
  const { entity, user } = useWorkspace();
  const [kind, setKind] = useState('ALL');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const data = useQuery<{ rows: Row[] }>({ queryKey: ['import-history', entity.id], queryFn: () => api(`/data-quality/imports?entityId=${entity.id}&limit=500`) });
  const rows = (data.data?.rows ?? []).filter((r) => (kind === 'ALL' || kindOf(r.source) === kind) && (!q || `${r.name} ${r.by_name ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const all = data.data?.rows ?? [];
  const exportCsv = () => downloadCsv(`imports-${entity.name}.csv`, [
    ['Started', 'Source', 'Name', 'Status', 'Records', 'Journals', 'Errors', 'By'],
    ...rows.map((r) => [String(r.created_at).slice(0, 19), sourceLabel(r.source), r.name, r.status, r.records, r.journals, r.errors, r.by_name]),
  ]);
  const open = (r: Row) => (kindOf(r.source) === 'UPLOAD' ? `/data/statements?import=${r.id}` : kindOf(r.source) === 'FILE' ? '/integrations/files' : '/data/overview');
  return (
    <>
      <PageHeader title="Import History" actions={<button className="btn" disabled={!rows.length} onClick={exportCsv}><Download size={15} aria-hidden /> Export</button>} />
      {data.error && <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>}
      {!data.data && !data.error && <Card><Skeleton rows={8} /></Card>}
      {data.data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Metric label="Statement uploads" icon={Upload} tint="bg-accent-soft text-accent" value={String(all.filter((r) => kindOf(r.source) === 'UPLOAD').length)} />
            <Metric label="File imports" icon={FileStack} tint="bg-violet-soft text-violet" value={String(all.filter((r) => kindOf(r.source) === 'FILE').length)} />
            <Metric label="Connector syncs" icon={RefreshCw} tint="bg-info-soft text-info" value={String(all.filter((r) => kindOf(r.source) === 'SYNC').length)} />
            <Metric label="With errors" icon={AlertTriangle} tint="bg-negative-soft text-negative" value={String(all.filter((r) => (r.errors ?? 0) > 0).length)} sub="Rows rejected, never skipped silently" />
          </div>
          <Card title={`Imports (${rows.length})`}>
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <label className="relative">
                <Search size={14} className="absolute start-2.5 top-2.5 text-ink-3" aria-hidden />
                <input aria-label="Search imports" className="field w-64 ps-8" placeholder="Search by name or person" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} />
              </label>
              <ToolbarSelect label="Source" value={kind} onChange={(v) => { setKind(v); setOffset(0); }}>
                <option value="ALL">All</option><option value="UPLOAD">Statement uploads</option><option value="FILE">File imports</option><option value="SYNC">Connector syncs</option>
              </ToolbarSelect>
            </div>
            {!rows.length ? <EmptyState title={all.length ? 'No import matches' : 'No imports yet'}>{all.length ? 'Change the search or filter.' : 'Upload statements or import a file under Data & Integrations.'}</EmptyState> : (
              <>
                <div className="overflow-auto">
                  <table className="fin-table">
                    <thead><tr><th>Started</th><th>Source</th><th>Name</th><th>Status</th><th className="num">Records</th><th className="num">Journals</th><th className="num">Errors</th><th>By</th></tr></thead>
                    <tbody>
                      {rows.slice(offset, offset + PAGE).map((r) => (
                        <tr key={`${r.source}-${r.id}`}>
                          <td className="whitespace-nowrap">{formatDate(r.created_at, user.locale, user.timeZone)}</td>
                          <td>{sourceLabel(r.source)}</td>
                          <td><Link href={open(r)} className="text-accent hover:underline">{r.name}</Link></td>
                          <td><StatusBadge status={r.status} /></td>
                          <td className="num">{r.records ?? '—'}</td>
                          <td className="num">{r.journals ?? '—'}</td>
                          <td className={`num ${(r.errors ?? 0) > 0 ? 'font-semibold text-negative' : ''}`}>{r.errors ?? '—'}</td>
                          <td>{r.by_name ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination total={rows.length} limit={PAGE} offset={offset} onChange={setOffset} />
              </>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
