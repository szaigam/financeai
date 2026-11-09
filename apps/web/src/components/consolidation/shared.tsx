'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { EmptyState, ErrorState, Field, Skeleton } from '@/components/ui';
import { ApiError, api, formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export interface Group {
  id: string; code: string; name: string; presentation_currency: string; members: any[];
}

export function useGroups() {
  const query = useQuery<Group[]>({ queryKey: ['consolidation', 'groups'], queryFn: () => api('/consolidation/groups') });
  const [groupId, setGroupId] = useState('');
  useEffect(() => {
    if (!groupId && query.data?.length) setGroupId(query.data[0].id);
  }, [groupId, query.data]);
  return { query, groupId, setGroupId, group: query.data?.find((g) => g.id === groupId) };
}

export function GroupSelect({ groups, value, onChange }: { groups: Group[]; value: string; onChange: (id: string) => void }) {
  return (
    <Field label="Group">
      <select className="field min-w-56" value={value} onChange={(e) => onChange(e.target.value)}>
        {groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.presentation_currency})</option>)}
      </select>
    </Field>
  );
}

/** Amounts in a currency that may not be the selected entity's, so the minor units come with the figures. */
export function Figure({ value, minorUnits }: { value: string | null | undefined; minorUnits?: number }) {
  const { user } = useWorkspace();
  return <span className="tabular">{formatMoney(value, { locale: user.locale, minorUnits: minorUnits ?? 2 })}</span>;
}

export function ReportError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const missing: any[] = error instanceof ApiError ? error.body?.missing ?? [] : [];
  if (!missing.length) return <ErrorState error={error} onRetry={onRetry} />;
  return (
    <div role="alert" className="p-5">
      <p className="font-medium">Exchange rates are missing, so nothing has been translated</p>
      <p className="mb-2 text-[13px] text-ink-2">Figures are never calculated on a substitute rate. Add these under Administration, Exchange Rates.</p>
      <ul className="list-disc ps-5 text-[13px]">{missing.map((m) => <li key={`${m.kind}${m.when}${m.from}`}>{m.message}</li>)}</ul>
    </div>
  );
}

export function NoGroup({ loading, error }: { loading: boolean; error: unknown }) {
  if (loading) return <Skeleton />;
  if (error) return <ErrorState error={error} />;
  return <EmptyState title="No group yet">Set up the group structure under Intercompany first.</EmptyState>;
}

export function useReport(groupId: string, asOf: string, from: string) {
  return useQuery<any>({
    queryKey: ['consolidation', 'report', groupId, asOf, from],
    queryFn: () => api(`/consolidation/report?groupId=${groupId}&asOf=${asOf}${from ? `&from=${from}` : ''}`),
    enabled: Boolean(groupId && asOf),
    retry: false,
  });
}
