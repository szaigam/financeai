'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Card, EmptyState, ErrorState, Field, FormError, Money, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const STATUS_TONE: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700', SUBMITTED: 'bg-amber-50 text-amber-800', APPROVED: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-rose-50 text-rose-700', SUPERSEDED: 'bg-slate-50 text-slate-500',
};

function Status({ value }: { value: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[value] ?? ''}`}>{value}</span>;
}

/** Saved cash forecasts: save the current forecast (optionally under a liquidity scenario), approve, compare, and check against actuals. */
export function ForecastVersions({ asOf }: { asOf: string }) {
  const { entity, can, user } = useWorkspace();
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [scenarioCode, setScenarioCode] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [compareWith, setCompareWith] = useState('');
  const [note, setNote] = useState('');

  const versions = useQuery<any[]>({
    queryKey: ['treasury', 'forecast-versions', entity.id],
    queryFn: ({ signal }) => api(`/treasury/forecast/versions?entityId=${entity.id}`, { signal }),
  });
  const scenarios = useQuery<any[]>({ queryKey: ['treasury', 'scenarios'], queryFn: ({ signal }) => api('/treasury/scenarios', { signal }), enabled: can('treasury.manage') });
  const detail = useQuery<any>({
    queryKey: ['treasury', 'forecast-version', selected],
    queryFn: ({ signal }) => api(`/treasury/forecast/versions/${selected}`, { signal }),
    enabled: !!selected,
  });
  const actuals = useQuery<any>({
    queryKey: ['treasury', 'forecast-actuals', selected],
    queryFn: ({ signal }) => api(`/treasury/forecast/versions/${selected}/actuals`, { signal }),
    enabled: !!selected,
  });
  const compare = useQuery<any>({
    queryKey: ['treasury', 'forecast-compare', selected, compareWith],
    queryFn: ({ signal }) => api(`/treasury/forecast/compare?base=${compareWith}&other=${selected}`, { signal }),
    enabled: !!selected && !!compareWith,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['treasury'] });

  const save = useMutation({
    mutationFn: () => api('/treasury/forecast/versions', { method: 'POST', body: { entityId: entity.id, name, asOf, scenarioCode: scenarioCode || null } }),
    onSuccess: (r: any) => { setName(''); setSelected(r.id); refresh(); },
  });
  const act = useMutation({
    mutationFn: (action: string) => api(`/treasury/forecast/versions/${selected}/${action}`, { method: 'POST', body: action === 'reject' || action === 'approve' ? { note: note || null } : {} }),
    onSuccess: () => { setNote(''); refresh(); },
  });

  const d = detail.data;
  const mine = d && d.created_by === user.id;

  return (
    <Card title="Saved forecast versions">
      {can('treasury.manage') && (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} className="flex flex-wrap items-end gap-3 border-b border-line p-4">
          <Field label="Version name"><input required maxLength={120} className="field w-56" value={name} onChange={(e) => setName(e.target.value)} placeholder={`Forecast ${asOf}`} /></Field>
          <Field label="Scenario">
            <select className="field w-56" value={scenarioCode} onChange={(e) => setScenarioCode(e.target.value)}>
              <option value="">Base (no stress)</option>
              {scenarios.data?.filter((s) => s.is_active).map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
          </Field>
          <button type="submit" className="btn btn-primary" disabled={save.isPending || !name}>{save.isPending ? 'Saving…' : `Save forecast as of ${asOf}`}</button>
          <FormError error={save.error} />
        </form>
      )}

      {versions.error ? <ErrorState error={versions.error} onRetry={() => versions.refetch()} />
        : !versions.data ? <Skeleton rows={3} />
          : !versions.data.length ? <EmptyState title="No saved forecasts yet">Save the forecast above to keep it, approve it, and later check it against what actually happened.</EmptyState>
            : (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead><tr><th>Name</th><th>As of</th><th>Scenario</th><th className="num">Opening</th><th className="num">Closing</th><th>Status</th><th>Prepared by</th><th>Decided by</th></tr></thead>
                  <tbody>
                    {versions.data.map((v) => (
                      <tr key={v.id} className={selected === v.id ? 'bg-accent-soft' : ''}>
                        <td><button type="button" className="text-accent hover:underline" onClick={() => setSelected(v.id)}>{v.name}</button></td>
                        <td className="font-mono text-[12px]">{String(v.as_of).slice(0, 10)}</td>
                        <td>{v.scenario_code ?? 'Base'}</td>
                        <td className="num"><Money value={v.opening_cash} /></td>
                        <td className="num"><Money value={v.closing_cash} /></td>
                        <td><Status value={v.status} /></td>
                        <td>{v.created_by_name}</td>
                        <td>{v.decided_by_name ?? '—'}{v.decision_note ? <span className="block text-[11px] text-ink-3">{v.decision_note}</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

      {selected && (detail.error ? <ErrorState error={detail.error} onRetry={() => detail.refetch()} /> : !d ? <Skeleton rows={4} /> : (
        <div className="space-y-4 border-t border-line p-4">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-semibold text-ink">{d.name}</h3>
            <Status value={d.status} />
            <span className="text-[12px] text-ink-2">
              Basis of the forecast: {d.evidence.contractual_pct ?? '—'}% from posted invoices, bills and loan schedules, {d.evidence.entered_pct ?? '—'}% entered by hand,
              {' '}{d.evidence.run_rate_pct ?? '—'}% from the ledger's cash run-rate.
            </span>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {d.status === 'DRAFT' && mine && <button type="button" className="btn btn-sm" onClick={() => act.mutate('submit')}>Submit for approval</button>}
            {d.status === 'SUBMITTED' && mine && <button type="button" className="btn btn-sm" onClick={() => act.mutate('withdraw')}>Withdraw</button>}
            {d.status === 'SUBMITTED' && !mine && can('treasury.approve') && (
              <>
                <input className="field w-72" placeholder="Note (required to reject)" value={note} onChange={(e) => setNote(e.target.value)} />
                <button type="button" className="btn btn-primary btn-sm" onClick={() => act.mutate('approve')}>Approve</button>
                <button type="button" className="btn btn-sm" disabled={!note} onClick={() => act.mutate('reject')}>Reject</button>
              </>
            )}
            <FormError error={act.error} />
          </div>

          <div>
            <h4 className="mb-2 text-[13px] font-semibold text-ink">By month</h4>
            <table className="fin-table">
              <thead><tr><th>Month</th><th className="num">Opening</th><th className="num">Inflows</th><th className="num">Outflows</th><th className="num">Net</th><th className="num">Closing</th></tr></thead>
              <tbody>
                {d.forecast.months?.map((m: any) => (
                  <tr key={m.month}>
                    <td>{m.month}{m.partial ? <span className="ml-1 text-[11px] text-ink-3">({m.start} to {m.end})</span> : null}</td>
                    <td className="num"><Money value={m.opening} /></td><td className="num"><Money value={m.total_in} /></td>
                    <td className="num"><Money value={m.total_out} /></td><td className="num"><Money value={m.net} /></td><td className="num"><Money value={m.closing} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h4 className="mb-2 text-[13px] font-semibold text-ink">Actual against forecast</h4>
            {actuals.error ? <ErrorState error={actuals.error} onRetry={() => actuals.refetch()} /> : !actuals.data ? <Skeleton rows={3} /> : !actuals.data.weeks_compared ? (
              <p className="text-[12px] text-ink-2">No forecast week has ended yet; actuals appear here week by week.</p>
            ) : (
              <>
                <p className="mb-2 text-[12px] text-ink-2">
                  {actuals.data.weeks_compared} week(s) compared, {actuals.data.weeks_remaining} still to come.
                  {' '}Accuracy {actuals.data.accuracy_pct ?? 'not measurable (no cash moved)'}{actuals.data.accuracy_pct ? '%' : ''} (100 less the weighted absolute error of weekly net cash flow);
                  {' '}bias <Money value={actuals.data.bias} /> (positive: more cash than forecast).
                </p>
                <div className="overflow-auto">
                  <table className="fin-table">
                    <thead><tr><th>Week</th><th className="num">Forecast net</th><th className="num">Actual net</th><th className="num">Variance</th><th className="num">Closing variance</th><th>Why</th></tr></thead>
                    <tbody>
                      {actuals.data.weeks.map((w: any) => (
                        <tr key={w.week}>
                          <td className="font-mono text-[12px]">{w.start} to {w.end}</td>
                          <td className="num"><Money value={w.forecast_net} /></td><td className="num"><Money value={w.actual_net} /></td>
                          <td className="num"><Money value={w.variance} signed /></td><td className="num"><Money value={w.closing_variance} signed /></td>
                          <td className="text-[12px]">{w.explanation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h4 className="text-[13px] font-semibold text-ink">Compare with</h4>
              <select className="field w-64" value={compareWith} onChange={(e) => setCompareWith(e.target.value)}>
                <option value="">Choose a version…</option>
                {versions.data?.filter((v) => v.id !== selected).map((v) => <option key={v.id} value={v.id}>{v.name} ({String(v.as_of).slice(0, 10)})</option>)}
              </select>
            </div>
            {compareWith && (compare.error ? <ErrorState error={compare.error} onRetry={() => compare.refetch()} /> : !compare.data ? <Skeleton rows={3} /> : (
              <table className="fin-table">
                <thead><tr><th>Week</th><th className="num">{compare.data.base.name} net</th><th className="num">{compare.data.other.name} net</th><th className="num">Change</th><th className="num">Closing change</th><th>What moved</th></tr></thead>
                <tbody>
                  {compare.data.weeks.map((w: any) => (
                    <tr key={w.start}>
                      <td className="font-mono text-[12px]">{w.start}</td>
                      <td className="num"><Money value={w.base_net} /></td><td className="num"><Money value={w.other_net} /></td>
                      <td className="num"><Money value={w.net_change} signed /></td><td className="num"><Money value={w.closing_change} signed /></td>
                      <td className="text-[12px]">{Object.entries(w.by_category).map(([k, x]) => `${k} ${x}`).join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        </div>
      ))}
    </Card>
  );
}
