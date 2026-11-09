'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Card, ErrorState, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';

function Choices({ title, items, chosen, onToggle }: { title: string; items: any[]; chosen: Set<string>; onToggle: (code: string) => void }) {
  const [search, setSearch] = useState('');
  const shown = items.filter((i) => i.name.toLowerCase().includes(search.toLowerCase()));
  return (
    <Card title={title} actions={<input aria-label={`Search ${title}`} placeholder="Search" className="field w-40" value={search} onChange={(e) => setSearch(e.target.value)} />}>
      <ul className="grid max-h-96 gap-1 overflow-auto p-4 text-[13px] sm:grid-cols-2">
        {shown.map((i) => (
          <li key={i.code}>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={chosen.has(i.code)} disabled={i.in_use} onChange={() => onToggle(i.code)} />
              {i.name}{i.in_use && <span className="text-ink-2">(in use)</span>}
            </label>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function StandardsPage() {
  const client = useQueryClient();
  const query = useQuery<any>({ queryKey: ['standards'], queryFn: () => api('/org/standards') });
  const [standards, setStandards] = useState(new Set<string>());
  const [jurisdictions, setJurisdictions] = useState(new Set<string>());
  useEffect(() => {
    if (!query.data) return;
    setStandards(new Set(query.data.standards.filter((s: any) => s.selected).map((s: any) => s.code)));
    setJurisdictions(new Set(query.data.jurisdictions.filter((j: any) => j.selected).map((j: any) => j.code)));
  }, [query.data]);
  const toggle = (set: Set<string>, apply: (next: Set<string>) => void) => (code: string) => {
    const next = new Set(set);
    if (!next.delete(code)) next.add(code);
    apply(next);
  };
  const save = useMutation({
    mutationFn: () => api('/org/standards', { method: 'PUT', body: { standards: [...standards], jurisdictions: [...jurisdictions] } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['standards'] }),
  });
  if (query.isPending) return <Skeleton />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  return (
    <>
      <PageHeader
        title="Standards & Jurisdictions"
        description="The accounting standards and jurisdictions your organisation works with. Those used by an entity stay selected."
        actions={<button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Save</button>}
      />
      <FormError error={save.error} />
      <div className="grid gap-4">
        <Choices title="Accounting standards" items={query.data.standards} chosen={standards} onToggle={toggle(standards, setStandards)} />
        <Choices title="Jurisdictions" items={query.data.jurisdictions} chosen={jurisdictions} onToggle={toggle(jurisdictions, setJurisdictions)} />
      </div>
    </>
  );
}
