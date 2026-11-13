'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers, Sparkles, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Panel } from '@/components/finance';
import { EmptyState, FormError, Money } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

export function FpaModelingSuite({ periodId }: { periodId: string }) {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const [scenario, setScenario] = useState<'BASE' | 'BEST' | 'WORST'>('BASE');

  const bridgeQuery = useQuery<any>({
    queryKey: ['fpa-flexed-bridge', entity.id, periodId],
    enabled: Boolean(entity.id && periodId),
    queryFn: () => api('/planning/fpa/flexed-bridge', { method: 'POST', body: { entityId: entity.id, periodId } }),
  });

  const afnQuery = useQuery<any>({
    queryKey: ['fpa-afn-growth', entity.id, periodId],
    enabled: Boolean(entity.id && periodId),
    queryFn: () => api('/planning/fpa/afn-growth', { method: 'POST', body: { entityId: entity.id, periodId } }),
  });

  const suiteQuery = useQuery<any>({
    queryKey: ['fpa-scenario-suite', entity.id, periodId, scenario],
    enabled: Boolean(entity.id && periodId),
    queryFn: () => api('/planning/fpa/scenario-suite', { method: 'POST', body: { entityId: entity.id, periodId, activeScenario: scenario } }),
  });

  const bootstrap = useMutation({
    mutationFn: () => api('/planning/fpa/bootstrap-forecast', {
      method: 'POST',
      body: { entityId: entity.id, periodId, activeScenario: scenario },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['fpa'] });
      client.invalidateQueries({ queryKey: ['plan-versions'] });
    },
  });

  const bridge = bridgeQuery.data;
  const afn = afnQuery.data;
  const suite = suiteQuery.data;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Flexed Budget & EBITDA Bridge" icon={Layers} info="Separates volume variance from cost efficiency and fixed overhead spend variance.">
          {!bridge ? (
            <p className="text-[13px] text-ink-2">Loading flexed budget analysis…</p>
          ) : !bridge.valid ? (
            <EmptyState title="Flexed budget incomplete">
              {bridge.reason} <Link href="/admin/entities" className="text-accent hover:underline">Configure in Entity Assumptions</Link>
            </EmptyState>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[
                  ['Budget EBITDA', bridge.ebitda_bridge.budget_ebitda],
                  ['Volume variance', bridge.ebitda_bridge.volume_variance],
                  ['COGS efficiency', bridge.ebitda_bridge.cogs_efficiency_variance],
                  ['OPEX spend', bridge.ebitda_bridge.opex_spending_variance],
                  ['Actual EBITDA', bridge.ebitda_bridge.actual_ebitda],
                ].map(([lbl, val]) => (
                  <div key={String(lbl)} className="rounded-lg border border-line bg-subtle p-2">
                    <p className="text-[11px] text-ink-2">{lbl}</p>
                    <p className="mt-0.5 font-mono text-[13px] font-semibold"><Money value={val} /></p>
                  </div>
                ))}
              </div>
              <div className="overflow-auto">
                <table className="fin-table text-[12px]">
                  <thead><tr><th>Line</th><th className="num">Budget</th><th className="num">Flexed</th><th className="num">Actual</th><th>Status</th></tr></thead>
                  <tbody>
                    {bridge.rows.map((r: any) => (
                      <tr key={r.key} className={r.cost_behavior === 'TOTAL' ? 'font-semibold' : ''}>
                        <td>{r.label}</td>
                        <td className="num"><Money value={r.budget} /></td>
                        <td className="num"><Money value={r.flexed_budget} /></td>
                        <td className="num"><Money value={r.actual} /></td>
                        <td>{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Sustainable Growth & Additional Funds Needed (AFN)" icon={TrendingUp} info="SGR, IGR and external financing required under planned revenue growth.">
          {!afn ? (
            <p className="text-[13px] text-ink-2">Loading growth funding analysis…</p>
          ) : !afn.valid ? (
            <EmptyState title="Growth assumptions required">
              {afn.reason} <Link href="/admin/entities" className="text-accent hover:underline">Configure in Entity Assumptions</Link>
            </EmptyState>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[
                ['ROE', `${afn.roe_pct}%`],
                ['Sustainable growth (SGR)', afn.sgr_pct ? `${afn.sgr_pct}%` : 'n/a'],
                ['Internal growth (IGR)', afn.igr_pct ? `${afn.igr_pct}%` : 'n/a'],
                ['Spontaneous assets', <Money key="as" value={afn.spontaneous_assets} />],
                ['Additional funds needed', <Money key="afn" value={afn.afn} />],
                ['Funding status', afn.financing_status],
              ].map(([lbl, val]) => (
                <div key={String(lbl)} className="rounded-lg border border-line bg-subtle p-3">
                  <p className="text-[11px] text-ink-2">{lbl}</p>
                  <p className="mt-1 font-mono text-[14px] font-semibold">{val}</p>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="5-Year 3-Statement Forecast & Scenario Sensitivity"
        icon={Sparkles}
        info="Linked Income Statement, Cash Flow, and Balance Sheet projection with ±10% Tornado and 2D EBITDA sensitivity."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {(['BASE', 'BEST', 'WORST'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setScenario(s)}
                className={`btn btn-sm ${scenario === s ? 'btn-primary' : ''}`}
              >
                {s}
              </button>
            ))}
            {can('planning.manage') && suite?.valid && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={bootstrap.isPending}
                onClick={() => bootstrap.mutate()}
              >
                {bootstrap.isPending ? 'Generating…' : 'Create 12M Draft Forecast'}
              </button>
            )}
          </div>
        }
      >
        <FormError error={bootstrap.error} />
        {bootstrap.data?.ok && (
          <p className="mb-3 rounded-lg bg-positive-soft px-3 py-2 text-[12px] font-medium text-positive">
            Created forecast version &ldquo;{bootstrap.data.name}&rdquo; ({bootstrap.data.months} months, {bootstrap.data.line_count} derived lines).
          </p>
        )}
        {!suite ? (
          <p className="text-[13px] text-ink-2">Running integrated 5-year forecast…</p>
        ) : !suite.valid ? (
          <EmptyState title="Forecast assumptions required">
            {suite.reason} <Link href="/admin/entities" className="text-accent hover:underline">Configure in Entity Assumptions</Link>
          </EmptyState>
        ) : (
          <div className="space-y-4">
            <div className="overflow-auto">
              <table className="fin-table text-[12px]">
                <thead>
                  <tr>
                    <th>Year</th>
                    <th className="num">Growth</th>
                    <th className="num">Revenue</th>
                    <th className="num">EBITDA</th>
                    <th className="num">Net Income</th>
                    <th className="num">FCF</th>
                    <th className="num">Closing Cash</th>
                    <th className="num">Closing Equity</th>
                  </tr>
                </thead>
                <tbody>
                  {suite.projection.map((yr: any) => (
                    <tr key={yr.year_index}>
                      <td className="font-medium">Year +{yr.year_index}</td>
                      <td className="num">{yr.revenue_growth_pct}%</td>
                      <td className="num"><Money value={yr.revenue} /></td>
                      <td className="num"><Money value={yr.ebitda} /></td>
                      <td className="num"><Money value={yr.net_income} /></td>
                      <td className="num"><Money value={yr.free_cash_flow} /></td>
                      <td className="num"><Money value={yr.closing_cash} /></td>
                      <td className="num"><Money value={yr.closing_equity} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {suite.tornado?.length > 0 && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <h4 className="mb-2 text-[12px] font-semibold text-ink-2">Tornado Sensitivity (±10% on Year-1 Net Income)</h4>
                  <table className="fin-table text-[12px]">
                    <thead><tr><th>Driver</th><th className="num">-10% Δ</th><th className="num">+10% Δ</th><th className="num">Swing</th></tr></thead>
                    <tbody>
                      {suite.tornado.map((t: any) => (
                        <tr key={t.driver}>
                          <td>{t.label}</td>
                          <td className="num"><Money value={t.low_delta} /></td>
                          <td className="num"><Money value={t.high_delta} /></td>
                          <td className="num font-semibold"><Money value={t.swing} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {suite.grid_2d_ebitda && (
                  <div>
                    <h4 className="mb-2 text-[12px] font-semibold text-ink-2">2D Year-1 EBITDA Grid (Growth % × Gross Margin %)</h4>
                    <div className="overflow-auto">
                      <table className="fin-table text-[11px]">
                        <thead>
                          <tr>
                            <th>Growth \ GM</th>
                            {suite.grid_2d_ebitda.margin_axis_pct.map((m: string) => <th key={m} className="num">{m}%</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {suite.grid_2d_ebitda.growth_axis_pct.map((g: string, gi: number) => (
                            <tr key={g}>
                              <td className="font-medium">{g}%</td>
                              {suite.grid_2d_ebitda.rows[gi].map((val: string, mi: number) => (
                                <td key={`${gi}-${mi}`} className="num"><Money value={val} /></td>
                              ))}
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
        )}
      </Panel>
    </div>
  );
}
