'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitCompareArrows } from 'lucide-react';
import { useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, Money, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const STATUS: Record<string, { label: string; tone: string }> = {
  SINGLE_SOURCE: { label: 'One source', tone: 'bg-positive-soft text-positive' },
  SUPPLEMENTAL: { label: 'Sources complement each other', tone: 'bg-positive-soft text-positive' },
  CONFLICTING: { label: 'Sources conflict', tone: 'bg-negative-soft text-negative' },
};

/**
 * Figures for the period from more than one outside source: which sources posted, the accounts more than one of them
 * claims, past decisions, and (for people allowed to reverse journals) the choice of the authoritative source. Nothing is
 * combined or removed until a person chooses.
 */
export function SourceConflicts({ periodId }: { periodId: string }) {
  const { entity, can, user } = useWorkspace();
  const client = useQueryClient();
  const data = useQuery<any>({ queryKey: ['source-conflicts', entity.id, periodId], queryFn: () => api(`/data-quality/source-conflicts?entityId=${entity.id}&periodId=${periodId}`) });
  const [choice, setChoice] = useState('');
  const [reason, setReason] = useState('');
  const resolve = useMutation<any, Error>({
    mutationFn: () => api('/data-quality/source-conflicts/resolve', { method: 'POST', body: { entityId: entity.id, periodId, authoritativeSource: choice, reason } }),
    onSuccess: () => { setChoice(''); setReason(''); client.invalidateQueries({ queryKey: ['source-conflicts'] }); client.invalidateQueries({ queryKey: ['data-validation'] }); },
  });
  const d = data.data;
  return (
    <Card title="Sources of the period's figures" actions={d && <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${STATUS[d.status].tone}`}>{STATUS[d.status].label}</span>}>
      {data.error ? <ErrorState error={data.error} onRetry={() => data.refetch()} /> : !d ? <Skeleton rows={4} /> : !d.sources.length ? (
        <EmptyState title="No imported figures in this period">Statement uploads, file imports and syncs appear here.</EmptyState>
      ) : (
        <div className="space-y-4 p-4 text-[13px]">
          <ul className="grid gap-2 md:grid-cols-2">
            {d.sources.map((s: any) => (
              <li key={s.key} className="rounded-card border border-line p-3">
                <p className="font-medium">{s.label}</p>
                <p className="text-ink-2">{s.journals.length} journal(s), {s.accounts} account(s)</p>
              </li>
            ))}
          </ul>
          {d.conflicts.length > 0 && (
            <div className="overflow-auto">
              <p className="mb-1 flex items-center gap-1.5 font-semibold text-negative"><GitCompareArrows size={14} aria-hidden /> Accounts posted by more than one source ({d.conflicts.length})</p>
              <table className="fin-table">
                <thead><tr><th>Account</th>{d.sources.map((s: any) => <th key={s.key} className="num">{s.label}</th>)}</tr></thead>
                <tbody>
                  {d.conflicts.map((c: any) => (
                    <tr key={c.account_id}>
                      <td>{c.code} {c.name}</td>
                      {d.sources.map((s: any) => {
                        const v = c.by_source.find((b: any) => b.source === s.key);
                        return <td key={s.key} className="num">{v ? <>{Number(v.debit) ? <>Dr <Money value={v.debit} /></> : null}{Number(v.credit) ? <> Cr <Money value={v.credit} /></> : null}</> : '—'}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-ink-2">{d.supplemental_accounts} other account(s) are posted by one source only.</p>
            </div>
          )}
          {d.status === 'CONFLICTING' && (can('journal.reverse') ? (
            <form className="grid gap-3 rounded-card border border-line bg-canvas p-3 md:grid-cols-[1fr_2fr_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); resolve.mutate(); }}>
              <Field label="Authoritative source">
                <select required className="field w-full" value={choice} onChange={(e) => setChoice(e.target.value)}>
                  <option value="">Choose…</option>
                  {d.sources.map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </Field>
              <Field label="Reason" hint="The other sources' journals in this period are reversed; the originals stay in the ledger.">
                <input required className="field w-full" value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <button className="btn btn-primary" disabled={resolve.isPending || !choice || !reason.trim()}>{resolve.isPending ? 'Reversing…' : 'Keep this source'}</button>
              <div className="md:col-span-3"><FormError error={resolve.error} /></div>
            </form>
          ) : <p className="text-ink-2">Someone allowed to reverse journals chooses which source to keep.</p>)}
          {d.decisions.length > 0 && (
            <div>
              <p className="mb-1 font-semibold">Decisions</p>
              <ul className="space-y-1">
                {d.decisions.map((x: any) => (
                  <li key={x.id} className="text-ink-2">
                    Kept {d.sources.find((s: any) => s.key === x.authoritative_source)?.label ?? x.authoritative_source}; reversed {x.reversed_journals.length} journal(s) from {x.superseded_sources.map((s: any) => s.label).join(', ')}. {x.reason} ({x.decided_by_name}, {formatDate(x.decided_at, user.locale, user.timeZone)})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
