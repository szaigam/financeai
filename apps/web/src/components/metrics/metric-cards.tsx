'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Database, FileUp, Link2, Plug } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { FinancialKpiCard } from '@/components/financial-ui';
import { Card, Drawer, ErrorState, FormError, Money, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** One metric as GET /formulas/metrics returns it: value, unit, status, formula, source, change and history. */
export interface Metric {
  metric: string; formulaId: string; name: string; module: string; value: string | null; text: string | null; unit: string | null;
  currency: string | null; status: string; formula: string; explanation: any;
  source: { formulaId: string; version: number; runId: string | null; calculatedAt: string | null };
  lowerIsBetter?: boolean; previous: string | null; change: string | null; changePct: string | null; changeNote: string | null;
  history: { periodId: string; period: string; value: string | null }[];
}

/** The calculation status standard, in words, with a tone for each. */
export const CALCULATION_STATUS: Record<string, { label: string; tone: string; good: boolean }> = {
  ACTUAL: { label: 'Actual', tone: 'bg-positive-soft text-positive', good: true },
  CALCULATED: { label: 'Calculated', tone: 'bg-positive-soft text-positive', good: true },
  ESTIMATED: { label: 'Estimated', tone: 'bg-warning-soft text-warning', good: true },
  FORECAST: { label: 'Forecast', tone: 'bg-info-soft text-info', good: true },
  SCENARIO: { label: 'Scenario', tone: 'bg-violet-soft text-violet', good: true },
  PARTIAL: { label: 'Partial', tone: 'bg-warning-soft text-warning', good: false },
  MISSING_INPUT: { label: 'Missing input', tone: 'bg-negative-soft text-negative', good: false },
  UNMAPPED: { label: 'Unmapped', tone: 'bg-negative-soft text-negative', good: false },
  UNVERIFIED: { label: 'Unverified', tone: 'bg-warning-soft text-warning', good: false },
  NOT_APPLICABLE: { label: 'Not applicable', tone: 'bg-subtle text-ink-2', good: false },
  BLOCKED: { label: 'Blocked', tone: 'bg-negative-soft text-negative', good: false },
  NOT_CALCULATED: { label: 'Not calculated', tone: 'bg-subtle text-ink-2', good: false },
};

export function CalculationStatus({ status }: { status: string }) {
  const s = CALCULATION_STATUS[status] ?? { label: status, tone: 'bg-subtle text-ink-2' };
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.tone}`}>{s.label}</span>;
}

const UNIT: Record<string, string> = { PERCENT: '%', TIMES: 'x', DAYS: 'days', SCORE: '', COUNT: '', NUMBER: '' };

/** What a missing value needs and where to provide it: the explanation, with the actions that fix each kind of gap. */
export function MissingGuide({ explanation }: { explanation: any }) {
  if (!explanation) return null;
  const sources: string[] = explanation.required_sources ?? [];
  const fromLedger = sources.some((s) => /journals|ledger|opening/i.test(s));
  const fromSettings = sources.some((s) => /assumptions|settings/i.test(s));
  return (
    <div className="space-y-2 text-[13px]">
      {explanation.reason && <p>{explanation.reason}</p>}
      {explanation.assumption && <p>Assumes: {explanation.assumption}</p>}
      {explanation.missing_inputs?.length > 0 && <p>Missing: <span className="font-medium">{explanation.missing_inputs.map((k: string) => k.replace(/^comparative\.(.*)$/, '$1 last period').replace(/_pct$/, ' %').replace(/_/g, ' ')).join(', ')}</span></p>}
      {sources.length > 0 && <p className="text-ink-2">Comes from: {[...new Set(sources)].join('; ')}</p>}
      {explanation.affected_calculations?.length > 0 && <p className="text-ink-2">Also holds up: {explanation.affected_calculations.length} other figure(s)</p>}
      {explanation.recommended_action && <p className="font-medium">{explanation.recommended_action}</p>}
      <div className="flex flex-wrap gap-2">
        {fromLedger && <Link href="/data/statements" className="btn h-8 px-2.5 text-[12px]"><FileUp size={13} aria-hidden /> Upload statements</Link>}
        {fromLedger && <Link href="/data/overview" className="btn h-8 px-2.5 text-[12px]"><Plug size={13} aria-hidden /> Connect a system</Link>}
        {/unmapped|mapping/i.test(explanation.recommended_action ?? '') && <Link href="/accounting/account-mapping" className="btn h-8 px-2.5 text-[12px]"><Link2 size={13} aria-hidden /> Account mapping</Link>}
        {fromSettings && <Link href="/administration/entities" className="btn h-8 px-2.5 text-[12px]"><Database size={13} aria-hidden /> Company settings</Link>}
      </div>
    </div>
  );
}

/** A metric's formula, inputs, sources, status and history, from the calculation that produced it. */
export function FormulaDetailDrawer({ metric, periodId, onClose }: { metric: Metric; periodId: string; onClose: () => void }) {
  const { entity, user } = useWorkspace();
  const trace = useQuery<any>({
    queryKey: ['formula-trace', metric.formulaId, entity.id, periodId],
    queryFn: () => api(`/formulas/${metric.formulaId}/trace?entityId=${entity.id}&periodId=${periodId}`),
  });
  const latest = trace.data?.latest;
  return (
    <Drawer title={metric.name} onClose={onClose}>
      <div className="space-y-4 text-[13px]">
        <div className="flex flex-wrap items-center gap-2"><CalculationStatus status={metric.status} /><span className="font-mono text-[12px] text-ink-2">{metric.formulaId} v{metric.source.version}</span></div>
        <div><p className="text-[11px] font-semibold uppercase tracking-wide text-ink-2">Formula</p><p className="font-mono">{metric.formula}</p></div>
        {metric.value === null ? <MissingGuide explanation={metric.explanation} /> : metric.explanation?.assumption && <p className="text-warning">Assumes: {metric.explanation.assumption}</p>}
        {trace.error ? <ErrorState error={trace.error} /> : !trace.data ? <Skeleton rows={4} /> : latest && (
          <>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-2">Inputs</p>
              <table className="fin-table"><tbody>
                {Object.entries(latest.inputs ?? {}).map(([k, v]) => <tr key={k}><td className="font-mono">{k}</td><td className="num">{v === null ? 'Not available' : String(v)}</td></tr>)}
              </tbody></table>
            </div>
            {latest.source_references?.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-2">Source accounts</p>
                <table className="fin-table"><tbody>
                  {latest.source_references.slice(0, 50).map((r: any, i: number) => (
                    <tr key={i}><td><Link className="text-accent hover:underline" href={`/accounting/ledger?account=${encodeURIComponent(r.code)}`}>{r.code} {r.name}</Link></td><td className="num"><Money value={r.amount} /></td></tr>
                  ))}
                </tbody></table>
              </div>
            )}
            <p className="text-ink-2">Calculated {latest.calculated_at ? formatDate(latest.calculated_at, user.locale, user.timeZone) : ''} for {latest.period_name}, run {String(latest.run_id ?? metric.source.runId ?? '').slice(0, 8)}.</p>
          </>
        )}
        {metric.history.length > 1 && (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-2">History</p>
            <table className="fin-table"><tbody>
              {metric.history.map((h) => <tr key={h.periodId}><td>{h.period}</td><td className="num">{h.value ?? 'Not available'}</td></tr>)}
            </tbody></table>
          </div>
        )}
      </div>
    </Drawer>
  );
}

/**
 * KPI cards for the given registry metrics, for the company and period at the top: each value from the calculation
 * engine with its unit, status, formula, previous period, change (worked out by the engine) and trend. A card opens the
 * formula drawer. Nothing is calculated in the browser.
 */
export function MetricCards({ metrics = [], module, title, lowerIsBetter = [] }: {
  /** The metrics to show, or the menu page whose configured metrics (module_metrics) to show. */
  metrics?: string[]; module?: string; title?: string; /** Kept for callers; every KPI row now uses the standard layout (kpi-grid). */ columns?: string; lowerIsBetter?: string[];
}) {
  const { entity, period, can } = useWorkspace();
  const client = useQueryClient();
  const [open, setOpen] = useState<Metric | null>(null);
  const data = useQuery<{ metrics: Metric[]; comparePeriod: { name: string } | null; warnings: string[] }>({
    queryKey: ['metrics', entity.id, period?.id, module ?? metrics.join(',')], enabled: Boolean(period) && (Boolean(module) || metrics.length > 0),
    queryFn: () => api(`/formulas/metrics?entityId=${entity.id}&periodId=${period!.id}&${module ? `module=${encodeURIComponent(module)}` : `metrics=${encodeURIComponent(metrics.join(','))}`}&history=12`),
  });
  const run = useMutation<any, Error>({
    mutationFn: () => api('/formulas/execute', { method: 'POST', body: { entityId: entity.id, periodId: period!.id } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['metrics'] }),
  });
  if (!period) return null;
  if (data.error) return <Card><ErrorState error={data.error} onRetry={() => data.refetch()} /></Card>;
  if (!data.data) return module ? null : <div className="kpi-grid">{metrics.map((m) => <div key={m} className="skeleton h-32" />)}</div>;
  const rows = module ? data.data.metrics : metrics.map((m) => data.data!.metrics.find((x) => x.metric === m)).filter((x): x is Metric => Boolean(x));
  if (module && !rows.length) return null;
  const notRun = rows.length > 0 && rows.every((r) => r.status === 'NOT_CALCULATED');
  const someNotRun = !notRun && rows.some((r) => r.status === 'NOT_CALCULATED');
  return (
    <section aria-label={title ?? 'Key figures'} className="space-y-2">
      {title && <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2">{title}</h2>}
      {notRun ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-[13px]">
            <span>These figures have not been calculated for {period.name} yet.</span>
            {can('reports.read') && <button className="btn btn-primary" disabled={run.isPending} onClick={() => run.mutate()}><Calculator size={15} aria-hidden /> {run.isPending ? 'Calculating…' : 'Calculate now'}</button>}
            <FormError error={run.error} />
          </div>
        </Card>
      ) : (
        <div className="kpi-grid">
          {rows.map((m) => (
            <FinancialKpiCard
              key={m.metric} id={m.metric} title={m.name} value={m.value}
              currency={m.unit === 'CURRENCY' || m.unit === 'PER_SHARE' ? m.currency ?? entity.functional_currency : undefined}
              unit={m.unit ? UNIT[m.unit] ?? '' : ''}
              previousValue={m.previous} change={m.change} changePct={m.changePct}
              comparativeLabel={data.data!.comparePeriod && m.previous !== null ? `vs ${data.data!.comparePeriod.name}${m.changeNote && m.value !== null ? ` (${m.changeNote})` : ''}` : undefined}
              sparkline={m.history.map((h) => (h.value === null ? null : Number(h.value)))} sparklineLabels={m.history.map((h) => h.period)}
              status={CALCULATION_STATUS[m.status]?.label ?? m.status} formula={m.formula}
              explanation={m.value === null ? m.explanation?.recommended_action ?? m.explanation?.reason : m.explanation?.assumption}
              isLowerBetter={m.lowerIsBetter ?? lowerIsBetter.includes(m.metric)}
              onClick={() => setOpen(m)} onShowFormula={() => setOpen(m)}
            />
          ))}
        </div>
      )}
      {someNotRun && can('reports.read') && (
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-ink-2">Some figures have not been calculated for {period.name} since they were added.
          <button className="btn h-7 px-2 text-[12px]" disabled={run.isPending} onClick={() => run.mutate()}><Calculator size={13} aria-hidden /> {run.isPending ? 'Calculating…' : 'Calculate now'}</button>
        </p>
      )}
      {data.data.warnings.filter((w) => !/No calculation has run/.test(w)).map((w) => <p key={w} className="text-[12px] text-warning">{w}</p>)}
      {open && <FormulaDetailDrawer metric={open} periodId={period.id} onClose={() => setOpen(null)} />}
    </section>
  );
}
