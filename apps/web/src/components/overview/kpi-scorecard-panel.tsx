'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Plus, Target } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Panel } from '@/components/finance';
import { Card, Drawer, EmptyState, FormError } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const STATUS_STYLE: Record<string, string> = {
  ON_TRACK: 'bg-positive-soft text-positive',
  WATCH: 'bg-warning-soft text-warning',
  OFF_TRACK: 'bg-negative-soft text-negative',
  NOT_AVAILABLE: 'bg-subtle text-ink-2',
};

export function KpiScorecardPanel({ periodId }: { periodId: string }) {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);

  const query = useQuery<any>({
    queryKey: ['kpi-scorecard', entity.id, periodId],
    enabled: Boolean(entity.id && periodId),
    queryFn: ({ signal }) => api(`/analysis/kpi-scorecard?entityId=${entity.id}&periodId=${periodId}&view=ytd&compare=year`, { signal }),
  });

  const [drafts, setDrafts] = useState<any[]>([]);
  const openEditor = () => {
    const d = query.data;
    if (!d) return;
    if (d.items?.length) {
      setDrafts(d.items.map((x: any, idx: number) => ({
        kpi_key: x.kpi_key,
        label: x.label,
        target_value: x.target_value,
        tolerance_pct: x.tolerance_pct,
        direction: x.direction,
        unit_code: x.unit_code,
        is_active: true,
        sort_order: idx + 1,
      })));
    } else if (d.available_kpis?.length) {
      setDrafts(d.available_kpis.slice(0, 5).map((k: any, idx: number) => ({
        kpi_key: k.kpi_key,
        label: k.label,
        target_value: k.current_value ?? 0,
        tolerance_pct: 10,
        direction: k.direction ?? 'HIGHER',
        unit_code: k.unit_code ?? 'PERCENT',
        is_active: true,
        sort_order: idx + 1,
      })));
    }
    setEditing(true);
  };

  const save = useMutation({
    mutationFn: () => api('/analysis/kpi-scorecard', {
      method: 'PUT',
      body: { entityId: entity.id, targets: drafts },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['kpi-scorecard', entity.id, periodId] });
      setEditing(false);
    },
  });

  const d = query.data;
  if (!d) return null;

  return (
    <Panel
      title="KPI Monitoring Scorecard"
      icon={Target}
      info="Compares actual ledger ratios and growth against entity-configured targets."
      actions={can('treasury.manage') ? (
        <button type="button" className="btn btn-sm" onClick={openEditor}>
          <Plus size={13} aria-hidden /> {d.configured ? 'Edit Targets' : 'Configure Targets'}
        </button>
      ) : undefined}
    >
      {!d.configured ? (
        <EmptyState title="No KPI targets configured for this entity">
          {can('treasury.manage')
            ? 'Click Configure Targets to track actual performance against your board targets.'
            : 'Ask a finance manager to configure entity KPI targets.'}
        </EmptyState>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-[12px]">
            <span className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2.5 py-0.5 font-medium text-positive">
              <CheckCircle2 size={12} /> {d.summary.on_track} On track
            </span>
            <span className="rounded-full bg-warning-soft px-2.5 py-0.5 font-medium text-warning">
              {d.summary.watch} Watch
            </span>
            <span className="rounded-full bg-negative-soft px-2.5 py-0.5 font-medium text-negative">
              {d.summary.off_track} Off track
            </span>
            <span className="text-ink-2">Basis: {d.basis_applied}</span>
          </div>
          <div className="overflow-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>KPI</th>
                  <th className="num">Actual</th>
                  <th className="num">Target</th>
                  <th className="num">Variance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((item: any) => (
                  <tr key={item.id ?? item.kpi_key}>
                    <td className="font-medium">{item.label}</td>
                    <td className="num font-mono">
                      {item.actual_value === null ? 'n/a' : `${item.actual_value}${item.unit_code === 'PERCENT' ? '%' : item.unit_code === 'DAYS' ? ' d' : 'x'}`}
                    </td>
                    <td className="num font-mono">
                      {item.target_value}{item.unit_code === 'PERCENT' ? '%' : item.unit_code === 'DAYS' ? ' d' : 'x'}
                    </td>
                    <td className="num font-mono">
                      {item.variance === null ? '—' : `${item.variance > 0 ? '+' : ''}${item.variance}`}
                    </td>
                    <td>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[item.status] ?? STATUS_STYLE.NOT_AVAILABLE}`}>
                        {item.status.replace('_', ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && (
        <Drawer title={`KPI Targets · ${entity.name}`} onClose={() => setEditing(false)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            {drafts.map((row, idx) => (
              <Card key={`${row.kpi_key}-${idx}`} className="p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <select
                    className="field text-[12px]"
                    value={row.kpi_key}
                    onChange={(e) => {
                      const meta = d.available_kpis?.find((k: any) => k.kpi_key === e.target.value);
                      const next = [...drafts];
                      next[idx] = {
                        ...row,
                        kpi_key: e.target.value,
                        label: meta?.label ?? e.target.value,
                        unit_code: meta?.unit_code ?? row.unit_code,
                        direction: meta?.direction ?? row.direction,
                      };
                      setDrafts(next);
                    }}
                  >
                    {(d.available_kpis ?? []).map((k: any) => (
                      <option key={k.kpi_key} value={k.kpi_key}>{k.label}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="any"
                    className="field font-mono text-[12px]"
                    value={row.target_value}
                    onChange={(e) => {
                      const next = [...drafts];
                      next[idx] = { ...row, target_value: Number(e.target.value) };
                      setDrafts(next);
                    }}
                    placeholder="Target"
                  />
                  <select
                    className="field text-[12px]"
                    value={row.direction}
                    onChange={(e) => {
                      const next = [...drafts];
                      next[idx] = { ...row, direction: e.target.value };
                      setDrafts(next);
                    }}
                  >
                    <option value="HIGHER">Higher is better</option>
                    <option value="LOWER">Lower is better</option>
                  </select>
                  <input
                    type="number"
                    step="any"
                    className="field font-mono text-[12px]"
                    value={row.tolerance_pct}
                    onChange={(e) => {
                      const next = [...drafts];
                      next[idx] = { ...row, tolerance_pct: Number(e.target.value) };
                      setDrafts(next);
                    }}
                    placeholder="Tol %"
                  />
                </div>
              </Card>
            ))}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                const first = d.available_kpis?.[0];
                if (!first) return;
                setDrafts([...drafts, {
                  kpi_key: first.kpi_key,
                  label: first.label,
                  target_value: first.current_value ?? 0,
                  tolerance_pct: 10,
                  direction: first.direction ?? 'HIGHER',
                  unit_code: first.unit_code ?? 'PERCENT',
                  is_active: true,
                  sort_order: drafts.length + 1,
                }]);
              }}
            >
              <Plus size={13} /> Add KPI Row
            </button>
            <FormError error={save.error} />
            <div className="flex items-center justify-between pt-2">
              <Link href="/admin/entities" className="text-[12px] text-accent hover:underline">Manage Entity Assumptions</Link>
              <button className="btn btn-primary" disabled={save.isPending}>
                {save.isPending ? 'Saving…' : 'Save Targets'}
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </Panel>
  );
}
