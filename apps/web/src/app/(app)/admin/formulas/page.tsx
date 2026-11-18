'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2, Eye, GitBranch, Play, RefreshCw, Search,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Card, Drawer, Field, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

type TabKey = 'registry' | 'dag' | 'conflicts' | 'runs' | 'kpi_catalogue';

function Pill({ tone = 'neutral', children }: { tone?: 'ok' | 'warn' | 'bad' | 'neutral'; children: ReactNode }) {
  const cls =
    tone === 'ok'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : tone === 'warn'
        ? 'bg-amber-50 text-amber-700 border-amber-200'
        : tone === 'bad'
          ? 'bg-rose-50 text-rose-700 border-rose-200'
          : 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
      {children}
    </span>
  );
}

/** The calculation status standard: what a result is, or why there is none. */
const CALC_STATUS: Record<string, { tone: 'ok' | 'warn' | 'bad' | undefined; label: string }> = {
  ACTUAL: { tone: 'ok', label: 'Actual' }, CALCULATED: { tone: 'ok', label: 'Calculated' }, ESTIMATED: { tone: 'warn', label: 'Estimated' },
  FORECAST: { tone: undefined, label: 'Forecast' }, SCENARIO: { tone: undefined, label: 'Scenario' }, PARTIAL: { tone: 'warn', label: 'Partial' },
  MISSING_INPUT: { tone: 'bad', label: 'Missing input' }, UNMAPPED: { tone: 'bad', label: 'Unmapped' }, UNVERIFIED: { tone: 'warn', label: 'Unverified' },
  NOT_APPLICABLE: { tone: undefined, label: 'Not applicable' }, BLOCKED: { tone: 'bad', label: 'Blocked' },
};

function statusBadge(status?: string | null) {
  if (status && CALC_STATUS[status]) return <Pill tone={CALC_STATUS[status].tone}>{CALC_STATUS[status].label}</Pill>;
  if (status === 'COMPLETE' || status === 'COMPLETED' || status === 'RESOLVED') {
    return <Pill tone="ok">{status}</Pill>;
  }
  if (status === 'INCOMPLETE' || status === 'PARTIAL_INCOMPLETE') {
    return <Pill tone="warn">{status}</Pill>;
  }
  if (status === 'NOT_AVAILABLE') {
    return <Pill tone="bad">{status}</Pill>;
  }
  return <Pill>{status ?? '—'}</Pill>;
}

function FormulaTraceDrawer({
  formulaId,
  entityId,
  periodId,
  onSelectFormula,
  onClose,
}: {
  formulaId: string;
  entityId: string;
  periodId?: string;
  onSelectFormula: (id: string) => void;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const detail = useQuery<any>({
    queryKey: ['formula-detail', formulaId],
    queryFn: () => api(`/formulas/${formulaId}`),
  });
  const trace = useQuery<any>({
    queryKey: ['formula-trace', formulaId, entityId, periodId ?? ''],
    queryFn: () => {
      const qs = new URLSearchParams({ entityId });
      if (periodId) qs.set('periodId', periodId);
      return api(`/formulas/${formulaId}/trace?${qs.toString()}`);
    },
    enabled: Boolean(entityId),
  });

  const [showVersionForm, setShowVersionForm] = useState(false);
  const [precisionDigits, setPrecisionDigits] = useState('4');
  const [basisMode, setBasisMode] = useState('CLOSING');
  const [changeReason, setChangeReason] = useState('');

  useEffect(() => {
    if (!detail.data?.formula) return;
    setPrecisionDigits(String(detail.data.formula.precision_digits ?? 4));
    setBasisMode(String(detail.data.formula.basis_mode ?? 'CLOSING'));
  }, [detail.data]);

  const executeSingle = useMutation({
    mutationFn: () => api('/formulas/execute', {
      method: 'POST',
      body: { entityId, periodId },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['formula-trace', formulaId] });
      client.invalidateQueries({ queryKey: ['formula-runs'] });
      client.invalidateQueries({ queryKey: ['formula-compare'] });
    },
  });

  const createVersion = useMutation({
    mutationFn: () => api(`/formulas/${formulaId}`, {
      method: 'PUT',
      body: {
        precision_digits: Number(precisionDigits),
        basis_mode: basisMode,
        change_reason: changeReason || 'Updated precision/basis policy',
      },
    }),
    onSuccess: () => {
      setShowVersionForm(false);
      setChangeReason('');
      client.invalidateQueries({ queryKey: ['formula-detail', formulaId] });
      client.invalidateQueries({ queryKey: ['formula-list'] });
    },
  });

  const activateVersion = useMutation({
    mutationFn: (version: number) => api(`/formulas/${formulaId}/activate`, {
      method: 'POST',
      body: { version },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['formula-detail', formulaId] });
      client.invalidateQueries({ queryKey: ['formula-list'] });
    },
  });

  const f = detail.data?.formula;
  const latest = trace.data?.latest;

  return (
    <Drawer title={`${formulaId}${f ? ` · ${f.name}` : ''}`} onClose={onClose}>
      {detail.isPending ? (
        <Skeleton rows={6} />
      ) : !f ? (
        <p className="text-[13px] text-ink-2">Formula not found.</p>
      ) : (
        <div className="space-y-4 text-[13px]">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Pill>{f.module_code}</Pill>
                <Pill>{f.schedule_ref}</Pill>
                <Pill>Level {f.dag_level}</Pill>
                <Pill>v{f.active_version}</Pill>
                <Pill>{f.basis_mode}</Pill>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={executeSingle.isPending || !entityId}
                onClick={() => executeSingle.mutate()}
              >
                <Play size={13} aria-hidden /> {executeSingle.isPending ? 'Running DAG…' : 'Run DAG for Entity'}
              </button>
            </div>
            <p className="font-mono text-[12px] text-slate-800">{f.formula_expression}</p>
            <p className="text-[12px] text-ink-2">{f.description}</p>
            {f.conflict_note && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-900">
                Conflict Note: {f.conflict_note}
              </p>
            )}
          </div>

          <FormError error={executeSingle.error || createVersion.error || activateVersion.error} />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-2 mb-1.5">Upstream Dependencies</p>
              <div className="flex flex-wrap gap-1.5">
                {(f.dependencies ?? []).map((dep: string) => {
                  const isFormula = (detail.data?.upstream ?? []).includes(dep);
                  return isFormula ? (
                    <button
                      key={dep}
                      type="button"
                      onClick={() => onSelectFormula(dep)}
                      className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[11px] text-accent hover:underline"
                    >
                      {dep}
                    </button>
                  ) : (
                    <span key={dep} className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                      {dep}
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-2 mb-1.5">Downstream Dependents</p>
              <div className="flex flex-wrap gap-1.5">
                {(detail.data?.downstream ?? []).length === 0 ? (
                  <span className="text-[12px] text-ink-2">Terminal node (no downstream formulas)</span>
                ) : (
                  (detail.data?.downstream ?? []).map((child: string) => (
                    <button
                      key={child}
                      type="button"
                      onClick={() => onSelectFormula(child)}
                      className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700 hover:underline"
                    >
                      {child}
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">Latest Executed Trace</h3>
              {latest ? statusBadge(latest.status) : <Pill>NOT RUN YET</Pill>}
            </div>
            {trace.isPending ? (
              <p className="text-[12px] text-ink-2">Loading trace…</p>
            ) : !latest ? (
              <p className="text-[12px] text-ink-2">
                No persisted DAG execution found yet for this formula and entity. Click &ldquo;Run DAG for Entity&rdquo; to execute and inspect full provenance.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 text-[12px] sm:grid-cols-4">
                  <div>
                    <span className="block text-[11px] text-ink-2">Result</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {latest.result_value ?? latest.result_text ?? 'N/A'} {latest.currency}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-ink-2">Period</span>
                    <span className="font-medium">{latest.period_name}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-ink-2">Trigger</span>
                    <span className="font-mono text-[11px]">{latest.trigger_event}</span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-ink-2">Assump Ver</span>
                    <span className="font-mono">v{latest.assumptions_version ?? '—'}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[12px]"><span className="text-ink-2">Status</span>{statusBadge(latest.calculation_status ?? latest.status)}</div>
                {latest.explanation && (
                  <div className="space-y-1 rounded-lg border border-line bg-warning-soft px-3 py-2 text-[12px] text-ink">
                    {latest.explanation.reason && <p>{latest.explanation.reason}</p>}
                    {latest.explanation.assumption && <p>Assumes: {latest.explanation.assumption}</p>}
                    {latest.explanation.missing_inputs?.length > 0 && <p>Missing: <span className="font-mono">{latest.explanation.missing_inputs.join(', ')}</span></p>}
                    {latest.explanation.required_sources?.length > 0 && <p>Where it comes from: {latest.explanation.required_sources.join('; ')}</p>}
                    {latest.explanation.affected_calculations?.length > 0 && <p>Holds up: <span className="font-mono">{latest.explanation.affected_calculations.join(', ')}</span></p>}
                    {latest.explanation.recommended_action && <p className="font-medium">{latest.explanation.recommended_action}</p>}
                  </div>
                )}
                {!latest.explanation && latest.missing_dependencies?.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                    Missing Dependencies: <span className="font-mono">{latest.missing_dependencies.join(', ')}</span>
                  </div>
                )}

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-2 mb-1">Resolved Inputs &amp; Intermediate Values</p>
                  <pre className="max-h-40 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-100">
                    {JSON.stringify({ inputs: latest.inputs, intermediate: latest.intermediate }, null, 2)}
                  </pre>
                </div>

                {latest.source_references?.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-2 mb-1">Ledger Account Source Provenance</p>
                    <div className="max-h-40 overflow-auto rounded-lg border border-slate-200">
                      <table className="fin-table text-[12px]">
                        <thead>
                          <tr><th>Code</th><th>Account</th><th>Subtype</th><th className="text-right">Amount</th></tr>
                        </thead>
                        <tbody>
                          {latest.source_references.map((sr: any, i: number) => (
                            <tr key={`${sr.account_id}-${i}`}>
                              <td className="font-mono">{sr.code}</td>
                              <td>{sr.name}</td>
                              <td className="font-mono text-[11px]">{sr.subtype}</td>
                              <td className="text-right font-mono">{sr.amount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">Formula Version History</h3>
              <button
                type="button"
                className="text-[12px] text-accent hover:underline"
                onClick={() => setShowVersionForm((v) => !v)}
              >
                {showVersionForm ? 'Cancel' : '+ New Immutable Version'}
              </button>
            </div>
            {showVersionForm && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Precision Digits">
                    <input type="number" min={0} max={8} className="field w-full font-mono" value={precisionDigits} onChange={(e) => setPrecisionDigits(e.target.value)} />
                  </Field>
                  <Field label="Basis Mode">
                    <select className="field w-full" value={basisMode} onChange={(e) => setBasisMode(e.target.value)}>
                      <option value="CLOSING">CLOSING</option>
                      <option value="AVERAGE">AVERAGE</option>
                      <option value="FLOW">FLOW</option>
                      <option value="DYNAMIC">DYNAMIC</option>
                    </select>
                  </Field>
                </div>
                <Field label="Change Reason">
                  <input className="field w-full" placeholder="e.g. Align rounding policy with regulatory reporting" value={changeReason} onChange={(e) => setChangeReason(e.target.value)} />
                </Field>
                <button type="button" className="btn btn-primary" disabled={createVersion.isPending} onClick={() => createVersion.mutate()}>
                  {createVersion.isPending ? 'Validating DAG & saving…' : 'Create Version & Validate DAG'}
                </button>
              </div>
            )}
            <div className="space-y-1.5">
              {(detail.data?.versions ?? []).map((v: any) => (
                <div key={v.version} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-[12px]">
                  <div>
                    <span className="font-mono font-semibold">v{v.version}</span> · <span className="font-mono">{v.basis_mode}</span> · <span className="text-ink-2">{v.change_reason ?? 'Authoritative spec'}</span>
                  </div>
                  {v.is_active ? (
                    <Pill tone="ok">ACTIVE</Pill>
                  ) : (
                    <button
                      type="button"
                      className="text-accent hover:underline"
                      disabled={activateVersion.isPending}
                      onClick={() => activateVersion.mutate(v.version)}
                    >
                      Rollback to v{v.version}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}

export default function FormulasPage() {
  const { entity, period } = useWorkspace();
  const client = useQueryClient();
  const [tab, setTab] = useState<TabKey>('registry');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedFormula, setSelectedFormula] = useState<string | null>(null);
  const [impactKeysInput, setImpactKeysInput] = useState('share_price, revenue');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const fId = params.get('formulaId');
    if (fId) setSelectedFormula(fId);
  }, []);

  const registry = useQuery<any>({
    queryKey: ['formula-list', moduleFilter, search],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (moduleFilter !== 'ALL') qs.set('module', moduleFilter);
      if (search.trim()) qs.set('search', search.trim());
      return api(`/formulas?${qs.toString()}`);
    },
  });

  const dag = useQuery<any>({
    queryKey: ['formula-dag'],
    queryFn: () => api('/formulas/dag'),
  });

  const conflicts = useQuery<any>({
    queryKey: ['formula-conflicts'],
    queryFn: () => api('/formulas/conflicts'),
    enabled: tab === 'conflicts',
  });

  const runs = useQuery<any>({
    queryKey: ['formula-runs', entity?.id],
    queryFn: () => api(`/formulas/runs?entityId=${entity.id}`),
    enabled: Boolean(entity?.id) && (tab === 'runs' || tab === 'registry'),
  });

  const compare = useQuery<any>({
    queryKey: ['formula-compare', entity?.id],
    queryFn: () => api(`/formulas/compare?entityId=${entity.id}`),
    enabled: Boolean(entity?.id) && tab === 'runs',
  });

  const kpiCatalogue = useQuery<any[]>({
    queryKey: ['formulas'],
    queryFn: () => api('/org/formulas'),
    enabled: tab === 'kpi_catalogue',
  });

  const executeAll = useMutation({
    mutationFn: () => api('/formulas/execute', {
      method: 'POST',
      body: { entityId: entity.id, periodId: period?.id },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['formula-runs'] });
      client.invalidateQueries({ queryKey: ['formula-compare'] });
      client.invalidateQueries({ queryKey: ['formula-trace'] });
    },
  });

  const simulateImpact = useMutation({
    mutationFn: () => api('/formulas/impact', {
      method: 'POST',
      body: { changedKeys: impactKeysInput.split(',').map((s) => s.trim()).filter(Boolean) },
    }),
  });

  return (
    <>
      <PageHeader
        title="Formula Registry & Calculation DAG"
        description="Versioned executable financial formulas, dependency graph validation, conflict governance, and full calculation traceability."
        icon={GitBranch}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {dag.data && (
              <Pill tone={dag.data.valid ? 'ok' : 'bad'}>
                {dag.data.valid ? `DAG Valid · ${dag.data.node_count} Nodes` : 'DAG Issues Detected'}
              </Pill>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={executeAll.isPending || !entity?.id}
              onClick={() => executeAll.mutate()}
            >
              <Play size={14} aria-hidden /> {executeAll.isPending ? 'Executing DAG…' : `Execute DAG (${entity?.name ?? 'Entity'})`}
            </button>
          </div>
        }
      />

      <FormError error={executeAll.error || simulateImpact.error} />

      {executeAll.data && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13px] text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={16} aria-hidden />
            Executed <strong>{executeAll.data.scope_count}</strong> formulas for <strong>{executeAll.data.entity.name}</strong> ({executeAll.data.period.name}):
            {' '}{Object.entries(executeAll.data.status_counts ?? {}).map(([k, n]) => `${n} ${CALC_STATUS[k]?.label.toLowerCase() ?? k}`).join(', ') || `${executeAll.data.complete_count} complete, ${executeAll.data.incomplete_count} incomplete`}.
          </span>
          <span className="font-mono text-[11px]">Run ID: {executeAll.data.run_id}</span>
        </div>
      )}

      <div className="mb-4 flex flex-wrap gap-2">
        {([
          ['registry', 'Formula Registry', registry.data?.total ?? ''],
          ['dag', 'Dependency DAG & Impact', dag.data?.levels?.length ? `${dag.data.levels.length} levels` : ''],
          ['conflicts', 'Workbook Conflicts', '8'],
          ['runs', 'Execution Runs & Compare', runs.data?.runs?.length ?? ''],
          ['kpi_catalogue', 'KPI Formula Versions', ''],
        ] as [TabKey, string, string | number][]).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-xl border px-3.5 py-2 text-[13px] font-medium transition ${
              tab === key
                ? 'border-accent bg-blue-50 text-accent-hover'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label} {count !== '' ? <span className="ml-1 font-mono text-[11px] opacity-75">({count})</span> : null}
          </button>
        ))}
      </div>

      {tab === 'registry' && (
        <Card
          title="Authoritative Financial Formula Registry"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-slate-400" />
                <input
                  className="field pl-8 text-[12px]"
                  placeholder="Search formula ID, name, schedule…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select className="field text-[12px]" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
                <option value="ALL">All Modules</option>
                {(registry.data?.modules ?? []).map((m: string) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          }
        >
          {registry.isPending ? (
            <Skeleton rows={6} />
          ) : (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Formula Name</th>
                    <th>Module</th>
                    <th>Schedule</th>
                    <th>Level</th>
                    <th>Basis</th>
                    <th>Expression</th>
                    <th>Ver</th>
                    <th className="text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody>
                  {(registry.data?.formulas ?? []).map((f: any) => (
                    <tr key={f.formula_id}>
                      <td className="font-mono text-[12px] font-semibold text-slate-900">{f.formula_id}</td>
                      <td>
                        <div className="font-medium text-slate-900">{f.name}</div>
                        <div className="font-mono text-[11px] text-ink-2">{f.metric_key}</div>
                      </td>
                      <td><Pill>{f.module_code}</Pill></td>
                      <td className="font-mono text-[12px]">{f.schedule_ref}</td>
                      <td className="font-mono text-[12px]">L{f.dag_level}</td>
                      <td className="text-[12px]">{f.basis_mode}</td>
                      <td className="max-w-md font-mono text-[11px] text-slate-700">{f.formula_expression}</td>
                      <td className="font-mono text-[12px]">v{f.active_version}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedFormula(f.formula_id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[12px] font-medium text-accent hover:bg-blue-50"
                        >
                          <Eye size={12} aria-hidden /> Trace
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'dag' && (
        <div className="space-y-4">
          <Card title="Incremental Downstream Impact Simulator">
            <div className="flex flex-wrap items-end gap-3 p-4">
              <div className="min-w-[280px] flex-1">
                <Field label="Changed Inputs / Assumptions / Formula IDs (comma-separated)">
                  <input
                    className="field w-full font-mono text-[12px]"
                    value={impactKeysInput}
                    onChange={(e) => setImpactKeysInput(e.target.value)}
                    placeholder="e.g. share_price, inventory, INP-006"
                  />
                </Field>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={simulateImpact.isPending}
                onClick={() => simulateImpact.mutate()}
              >
                <RefreshCw size={13} aria-hidden /> Analyze Downstream Impact
              </button>
            </div>
            {simulateImpact.data && (
              <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-[12px]">
                <p className="mb-2 font-medium text-slate-900">
                  <strong>{simulateImpact.data.count}</strong> downstream formulas impacted in topological order:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {simulateImpact.data.affected_formula_ids.map((fid: string) => (
                    <button
                      key={fid}
                      type="button"
                      onClick={() => setSelectedFormula(fid)}
                      className="rounded-md border border-blue-200 bg-white px-2 py-0.5 font-mono text-[11px] text-accent hover:bg-blue-50"
                    >
                      {fid}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card title="Topological Dependency Levels">
            {dag.isPending ? (
              <Skeleton rows={6} />
            ) : (
              <div className="space-y-3 p-4">
                {(dag.data?.levels ?? []).map((levelNodes: string[], idx: number) => (
                  <div key={idx} className="rounded-xl border border-slate-200 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[12px] font-bold text-slate-800">DAG Wave {idx}</span>
                      <span className="font-mono text-[11px] text-ink-2">{levelNodes.length} formulas (parallel batch)</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {levelNodes.map((fid) => {
                        const node = dag.data?.nodes?.find((n: any) => n.formula_id === fid);
                        return (
                          <button
                            key={fid}
                            type="button"
                            onClick={() => setSelectedFormula(fid)}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:border-blue-300 hover:bg-blue-50/50 transition"
                          >
                            <div className="font-mono text-[11px] font-bold text-accent">{fid}</div>
                            <div className="text-[11px] text-slate-700">{node?.name ?? fid}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'conflicts' && (
        <Card title="Workbook vs Statutory Conflict Resolution Register">
          {conflicts.isPending ? (
            <Skeleton rows={6} />
          ) : (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Formula</th>
                    <th>Worksheet</th>
                    <th>Cell</th>
                    <th>Workbook Formula</th>
                    <th>FY15 Ref Value</th>
                    <th>Resolution</th>
                    <th>Rationale</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(conflicts.data?.conflicts ?? []).map((c: any) => (
                    <tr key={c.id}>
                      <td>
                        <button type="button" onClick={() => setSelectedFormula(c.formula_id)} className="font-mono font-semibold text-accent hover:underline">
                          {c.formula_id}
                        </button>
                      </td>
                      <td className="text-[12px]">{c.worksheet}</td>
                      <td className="font-mono text-[12px]">{c.cell_ref}</td>
                      <td className="font-mono text-[11px] text-slate-700">{c.workbook_formula}</td>
                      <td className="font-mono text-[12px] font-semibold">{c.expected_fy15_value}</td>
                      <td className="text-[12px] font-medium">{c.resolved_definition}</td>
                      <td className="max-w-sm text-[12px] text-ink-2">{c.resolution_rationale}</td>
                      <td>{statusBadge(c.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'runs' && (
        <div className="space-y-4">
          <Card title={`Calculation Execution Runs · ${entity?.name ?? ''}`}>
            {runs.isPending ? (
              <Skeleton rows={6} />
            ) : !(runs.data?.runs ?? []).length ? (
              <div className="p-5 text-[13px] text-ink-2">No DAG runs recorded yet for this entity. Click &ldquo;Execute DAG&rdquo; above to run now.</div>
            ) : (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Started</th>
                      <th>Period</th>
                      <th>Trigger</th>
                      <th>Target</th>
                      <th>Basis</th>
                      <th>Currency</th>
                      <th>Assump Ver</th>
                      <th>Complete / Incomplete</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(runs.data?.runs ?? []).map((r: any) => (
                      <tr key={r.id}>
                        <td className="font-mono text-[12px]">{String(r.started_at).slice(0, 19).replace('T', ' ')}</td>
                        <td className="font-medium">{r.period_name}</td>
                        <td className="font-mono text-[12px]">{r.trigger_event}</td>
                        <td className="max-w-xs truncate font-mono text-[11px] text-ink-2">{r.trigger_target}</td>
                        <td className="text-[12px]">{r.basis}</td>
                        <td className="font-mono text-[12px]">{r.currency}</td>
                        <td className="font-mono text-[12px]">v{r.assumptions_version ?? '—'}</td>
                        <td className="font-mono text-[12px]">{r.complete_count} / {r.incomplete_count}</td>
                        <td>{statusBadge(r.status)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title={`Period-on-Period Persisted Result Matrix · ${entity?.name ?? ''}`}>
            {compare.isPending ? (
              <Skeleton rows={6} />
            ) : !(compare.data?.periods ?? []).length ? (
              <div className="p-5 text-[13px] text-ink-2">Execute DAG across posted periods to populate the comparison matrix.</div>
            ) : (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Formula</th>
                      <th>Metric</th>
                      {(compare.data?.periods ?? []).map((p: any) => (
                        <th key={p.id} className="text-right">{p.name} ({p.end_date})</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(compare.data?.rows ?? []).map((row: any) => (
                      <tr key={row.formula_id}>
                        <td>
                          <button type="button" onClick={() => setSelectedFormula(row.formula_id)} className="font-mono font-semibold text-accent hover:underline">
                            {row.formula_id}
                          </button>
                        </td>
                        <td className="font-mono text-[12px] text-ink-2">{row.metric_key}</td>
                        {(compare.data?.periods ?? []).map((p: any) => {
                          const cell = row.values?.[p.id];
                          return (
                            <td key={p.id} className="text-right font-mono text-[12px]">
                              {cell ? (cell.value ?? cell.text ?? cell.status) : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'kpi_catalogue' && (
        <Card title="Legacy Organisation KPI Catalogue Versions (/org/formulas)">
          {kpiCatalogue.isPending ? (
            <Skeleton rows={6} />
          ) : (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead>
                  <tr><th>Metric</th><th>Current Version</th><th>Formula</th><th>Versions</th></tr>
                </thead>
                <tbody>
                  {(kpiCatalogue.data ?? []).map((f: any) => (
                    <tr key={f.key}>
                      <td className="font-medium">{f.label} <span className="font-mono text-[12px] text-ink-2">{f.key}</span></td>
                      <td>v{f.version}</td>
                      <td>{f.formula}</td>
                      <td className="text-[12px] text-ink-2">
                        {(f.history ?? []).map((h: any) => `v${h.version} (${String(h.effective_from).slice(0, 10)})`).join(', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {selectedFormula && entity?.id && (
        <FormulaTraceDrawer
          formulaId={selectedFormula}
          entityId={entity.id}
          periodId={period?.id}
          onSelectFormula={(id) => setSelectedFormula(id)}
          onClose={() => setSelectedFormula(null)}
        />
      )}
    </>
  );
}
