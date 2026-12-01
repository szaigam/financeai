'use client';

import { chartValue } from '@/lib/chart-format';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notFound } from 'next/navigation';
import { use, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  Coins,
  Layers,
  Lock,
  Percent,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Unlock,
  Wallet,
} from 'lucide-react';
import { Chart } from '@/components/chart';
import { ForecastVersions } from '@/components/treasury/forecast-versions';
import { TreasuryTabs } from '@/components/treasury/tabs';
import { Card, CheckBadge, EmptyState, ErrorState, Field, FinancialContext, FormError, Money, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate, formatMoney } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { CHART_TOKENS, SERIES_PALETTE } from '@/lib/chart-theme';

function useTreasury(path: string, key: string) {
  const { entity, period } = useWorkspace();
  const asOf = period?.end_date ?? new Date().toISOString().slice(0, 10);
  const periodParam = period?.id ? `&periodId=${period.id}` : '';
  return {
    asOf,
    query: useQuery<any>({
      queryKey: ['treasury', key, entity.id, asOf, period?.id],
      queryFn: ({ signal }) => api(`/treasury/${path}?entityId=${entity.id}&asOf=${asOf}${periodParam}`, { signal }),
    }),
  };
}

function Load({ query, children }: { query: any; children: (data: any) => React.ReactNode }) {
  if (query.error) return <Card><ErrorState error={query.error} onRetry={() => query.refetch()} /></Card>;
  if (!query.data) return <Card><Skeleton rows={7} /></Card>;
  return <>{children(query.data)}</>;
}

function ExecutiveTile({
  label,
  value,
  icon: Icon = Wallet,
  theme = 'blue',
  subtitle,
}: {
  label: string;
  value: React.ReactNode;
  icon?: any;
  theme?: 'blue' | 'amber' | 'purple' | 'emerald' | 'violet' | 'orange' | 'rose';
  subtitle?: string;
}) {
  const themes = {
    blue: { iconBg: 'bg-blue-50 text-blue-600', border: 'hover:border-blue-300' },
    amber: { iconBg: 'bg-amber-50 text-amber-600', border: 'hover:border-amber-300' },
    purple: { iconBg: 'bg-purple-50 text-purple-600', border: 'hover:border-purple-300' },
    emerald: { iconBg: 'bg-emerald-50 text-emerald-600', border: 'hover:border-emerald-300' },
    violet: { iconBg: 'bg-indigo-50 text-indigo-600', border: 'hover:border-indigo-300' },
    orange: { iconBg: 'bg-orange-50 text-orange-600', border: 'hover:border-orange-300' },
    rose: { iconBg: 'bg-rose-50 text-rose-600', border: 'hover:border-rose-300' },
  };
  const t = themes[theme] || themes.blue;

  return (
    <div className={`group relative rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-all duration-200 hover:shadow-md ${t.border}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[12px] font-semibold text-slate-700 truncate" title={label}>
          {label}
        </span>
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-100 ${t.iconBg}`}>
          <Icon size={14} />
        </span>
      </div>
      <div className="text-[22px] font-extrabold text-slate-900 tracking-tight font-mono">
        {value}
      </div>
      {subtitle && (
        <p className="mt-1 text-[11px] text-slate-500 truncate">{subtitle}</p>
      )}
    </div>
  );
}

function Position() {
  const { query, asOf } = useTreasury('position', 'position');
  const { entity, period, user } = useWorkspace();
  const surplusQuery = useQuery<any>({
    queryKey: ['treasury-surplus', entity.id, period?.id],
    enabled: Boolean(entity.id && period?.id),
    queryFn: () => api(`/treasury/surplus-analysis?entityId=${entity.id}&periodId=${period!.id}`),
  });
  const surplus = surplusQuery.data;
  return (
    <Load query={query}>{(d) => {

      return (
        <>
          <div className="mb-4 kpi-grid">
            <ExecutiveTile
              label="Total Cash & Equivalents"
              value={<Money value={d.total} />}
              icon={Wallet}
              theme="blue"
              subtitle="Verified GL cash balance"
            />
            <ExecutiveTile
              label="Cash above the minimum"
              value={d.above_minimum == null ? 'No minimum set' : <Money value={d.above_minimum} />}
              icon={Unlock}
              theme="emerald"
              subtitle="Ledger cash less the treasury policy minimum"
            />
            <ExecutiveTile
              label="Minimum cash (treasury policy)"
              value={d.minimum_cash == null ? 'Not set' : <Money value={d.minimum_cash} />}
              icon={Lock}
              theme="amber"
              subtitle="Set under Treasury policy"
            />
            {/* Uploaded statements carry each month's cash change as one net line: show that, not a gross split. */}
            {d.movements_basis === 'NET_FROM_STATEMENTS' ? (
              <ExecutiveTile
                label="Net cash movement (period)"
                value={<Money value={d.movements ? String(Number(d.movements.total_inflows) - Number(d.movements.total_outflows)) : null} />}
                icon={ArrowDownRight}
                theme="purple"
                subtitle="From uploaded statements, which give the net change only"
              />
            ) : (
              <>
                <ExecutiveTile
                  label="Period Inflows"
                  value={<Money value={d.movements?.total_inflows ?? null} />}
                  icon={ArrowDownRight}
                  theme="purple"
                  subtitle="Receipts & customer collections"
                />
                <ExecutiveTile
                  label="Period Outflows"
                  value={<Money value={d.movements?.total_outflows ?? null} />}
                  icon={ArrowUpRight}
                  theme="orange"
                  subtitle="Vendor disbursements & debt service"
                />
              </>
            )}
          </div>

          <Card title={`Bank Accounts as of ${formatDate(asOf, user.locale)}`}>
            {d.rows.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Currency</th>
                      <th className="num">Book Balance</th>
                      <th className="num">In {d.currency}</th>
                      <th className="num">Bank Statement</th>
                      <th className="num">Variance</th>
                      <th>Reconciliation Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.rows.map((b: any, idx: number) => {
                      const unreconciledNum = b.unreconciled === null ? null : Number(b.unreconciled);
                      const isReconciled = unreconciledNum !== null && Math.abs(unreconciledNum) < 0.001;
                      const hasDiscrepancy = unreconciledNum !== null && Math.abs(unreconciledNum) >= 0.001;

                      return (
                        <tr key={b.id ? `${b.id}-${idx}` : `bank-${idx}`}>
                          <td>
                            <div className="font-semibold text-slate-900">{b.name}</div>
                            <span className="block text-[12px] font-mono text-slate-500">
                              {b.account_code} {b.account_number ? `• ${b.account_number}` : ''}
                            </span>
                          </td>
                          <td className="font-semibold text-slate-700">{b.currency}</td>
                          <td className="num font-mono font-medium">
                            <Money value={b.book_txn} />
                          </td>
                          <td className="num font-mono font-semibold">
                            <Money value={b.book_base} />
                          </td>
                          <td className="num font-mono text-slate-700">
                            {b.statement_balance === null ? (
                              <span className="text-slate-400">Not imported</span>
                            ) : (
                              <Money value={b.statement_balance} />
                            )}
                          </td>
                          <td className="num font-mono">
                            {b.unreconciled === null ? (
                              '—'
                            ) : (
                              <span className={hasDiscrepancy ? 'font-bold text-rose-600' : 'text-slate-600'}>
                                <Money value={b.unreconciled} />
                              </span>
                            )}
                          </td>
                          <td>
                            {isReconciled && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                                <CheckCircle2 size={12} /> Reconciled
                              </span>
                            )}
                            {hasDiscrepancy && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                                <AlertTriangle size={12} /> Variance Flagged
                              </span>
                            )}
                            {b.statement_balance === null && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                                <Clock size={12} /> Statement Pending
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No bank accounts configured" requires="bank.manage">
                {Number(d.other_cash) ? <>The ledger holds <strong className="text-ink"><Money value={d.other_cash} /></strong> of cash in its cash accounts, counted in the total above. Add each bank account under Banking and link it to its ledger account to see the split by bank and reconcile statements.</> : 'Add bank accounts under Banking and link each to its ledger account to see cash by bank.'}
              </EmptyState>
            )}
          </Card>

          {d.by_currency && d.by_currency.length > 1 && (
            <Card title="Currency Exposure Distribution" className="mt-4">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Currency</th>
                    <th className="num">Balance (Native)</th>
                    <th className="num">Functional Base ({d.currency})</th>
                    <th className="num">Share of Total</th>
                  </tr>
                </thead>
                <tbody>
                  {d.by_currency.map((c: any, idx: number) => {
                    const pct: string | null = c.share_pct ?? null;
                    return (
                      <tr key={c.currency ? `${c.currency}-${idx}` : `curr-${idx}`}>
                        <td className="font-semibold text-slate-800">{c.currency}</td>
                        <td className="num font-mono font-medium"><Money value={c.balance} /></td>
                        <td className="num font-mono font-semibold"><Money value={c.base} /></td>
                        <td className="num font-mono text-slate-600">{pct === null ? "—" : `${pct}%`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}

          {d.transactions && d.transactions.length > 0 && (
            <Card title="Recent Cash & Bank Transactions Drill-Down" className="mt-4">
              <div className="overflow-auto max-h-96">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Journal #</th>
                      <th>Narration</th>
                      <th>Account / Bank</th>
                      <th className="num">Debit</th>
                      <th className="num">Credit</th>
                      <th>Currency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.transactions.map((t: any, idx: number) => (
                      <tr key={t.id ? `${t.id}-${idx}` : `txn-${idx}`}>
                        <td className="whitespace-nowrap text-slate-600">{formatDate(t.date, user.locale)}</td>
                        <td className="font-mono text-[12px] font-medium text-blue-600">{t.journal_no}</td>
                        <td className="text-slate-800 font-medium max-w-xs truncate" title={t.narration}>{t.narration}</td>
                        <td className="text-slate-600">
                          {t.bank_name ? (
                            <span className="font-medium text-slate-900">{t.bank_name}</span>
                          ) : (
                            <span className="font-mono text-[12px] text-slate-500">{t.account_code}</span>
                          )}
                        </td>
                        <td className="num font-mono text-emerald-700">
                          {Number(t.txn_debit) > 0 ? <Money value={t.txn_debit} /> : '—'}
                        </td>
                        <td className="num font-mono text-rose-700">
                          {Number(t.txn_credit) > 0 ? <Money value={t.txn_credit} /> : '—'}
                        </td>
                        <td className="font-semibold text-slate-500 text-[12px]">{t.currency}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {surplus && (
            <Card title="Surplus Cash vs Debt Prepayment Analysis (F08)" className="mt-4">
              {surplus.status === 'INCOMPLETE' ? (
                <div className="p-4 text-[13px] text-amber-800 bg-amber-50 rounded-b-xl">
                  <span className="font-semibold">Assumptions required:</span> Configure{' '}
                  {Array.isArray(surplus.missing_assumptions) ? surplus.missing_assumptions.join(', ') : 'min operating cash days / STI yield'} under{' '}
                  <span className="font-medium">Entities → Assumptions</span> to evaluate debt prepayment vs short-term investment yield.
                </div>
              ) : (
                <div className="p-4 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 text-[13px]">
                    <div className="rounded-xl border border-line bg-subtle/40 p-3">
                      <div className="text-[11px] uppercase tracking-wider text-ink-2">Min Operating Cash</div>
                      <div className="mt-1 font-mono font-semibold text-ink"><Money value={String(surplus.minimum_operating_cash ?? '0')} /></div>
                    </div>
                    <div className="rounded-xl border border-line bg-subtle/40 p-3">
                      <div className="text-[11px] uppercase tracking-wider text-ink-2">Surplus Liquidity</div>
                      <div className="mt-1 font-mono font-semibold text-ink"><Money value={String(surplus.surplus_liquidity ?? '0')} /></div>
                    </div>
                    <div className="rounded-xl border border-line bg-subtle/40 p-3">
                      <div className="text-[11px] uppercase tracking-wider text-ink-2">Deployable for Debt</div>
                      <div className="mt-1 font-mono font-semibold text-ink"><Money value={String(surplus.deployable_surplus_for_debt ?? '0')} /></div>
                    </div>
                    <div className="rounded-xl border border-line bg-subtle/40 p-3">
                      <div className="text-[11px] uppercase tracking-wider text-ink-2">After-Tax Prepay Saving</div>
                      <div className="mt-1 font-mono font-semibold text-positive"><Money value={String(surplus.after_tax_debt_prepay_saving ?? '0')} /></div>
                    </div>
                    <div className="rounded-xl border border-line bg-subtle/40 p-3">
                      <div className="text-[11px] uppercase tracking-wider text-ink-2">After-Tax STI Return</div>
                      <div className="mt-1 font-mono font-semibold text-ink"><Money value={String(surplus.after_tax_sti_investment_return ?? '0')} /></div>
                    </div>
                    <div className="rounded-xl border border-line bg-accent-soft p-3">
                      <div className="text-[11px] uppercase tracking-wider text-accent">Recommendation</div>
                      <div className="mt-1 font-semibold text-accent">{String(surplus.recommendation ?? '—').replace(/_/g, ' ')}</div>
                    </div>
                  </div>
                </div>
              )}
            </Card>
          )}
        </>
      );
    }}</Load>
  );
}

function ScheduledItems({ asOf }: { asOf: string }) {
  const { entity, can } = useWorkspace();
  const client = useQueryClient();
  const items = useQuery<any[]>({ queryKey: ['treasury', 'items', entity.id], queryFn: () => api(`/treasury/items?entityId=${entity.id}`) });
  const empty = { description: '', flow: 'OUT', amount: '', dueDate: asOf };
  const [form, setForm] = useState(empty);
  const refresh = () => client.invalidateQueries({ queryKey: ['treasury'] });
  const add = useMutation({ mutationFn: () => api('/treasury/items', { method: 'POST', body: { ...form, entityId: entity.id } }), onSuccess: () => { setForm(empty); refresh(); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`/treasury/items/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  return (
    <Card title="Scheduled Forecast Adjustments & Overrides" className="mt-4">
      <p className="px-4 pt-3 text-[13px] text-slate-600">Offline treasury assumptions and scheduled manual adjustments isolated from ledger actuals.</p>
      {items.data?.length ? (
        <table className="fin-table">
          <thead>
            <tr>
              <th>Description</th>
              <th>Flow</th>
              <th>Due Date</th>
              <th className="num">Amount</th>
              <th><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {items.data.map((i, idx) => (
              <tr key={i.id ? `${i.id}-${idx}` : `item-${idx}`}>
                <td className="font-medium text-slate-900">{i.description}</td>
                <td>
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${i.flow === 'IN' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                    {i.flow === 'IN' ? 'Inflow' : 'Outflow'}
                  </span>
                </td>
                <td className="font-mono text-slate-600">{i.due_date}</td>
                <td className="num font-mono font-semibold"><Money value={i.amount} /></td>
                <td className="text-end">
                  {can('treasury.manage') && (
                    <button className="text-rose-600 hover:underline text-[12px] font-medium" onClick={() => remove.mutate(i.id)}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="No manual forecast adjustments active" />
      )}
      {can('treasury.manage') && (
        <form className="flex flex-wrap items-end gap-2 p-4 border-t border-slate-100" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label="Description"><input className="field" required placeholder="e.g. Tax installment, Grant received" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="Flow"><select className="field" value={form.flow} onChange={(e) => setForm({ ...form, flow: e.target.value })}><option value="IN">Inflow</option><option value="OUT">Outflow</option></select></Field>
          <Field label="Amount"><input className="field text-end font-mono" required inputMode="decimal" placeholder="0.00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Due Date"><input className="field" type="date" required value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
          <button className="btn btn-primary" disabled={add.isPending}>Add Adjustment</button>
        </form>
      )}
      <FormError error={add.error ?? remove.error} />
    </Card>
  );
}

function Forecast() {
  const { query, asOf } = useTreasury('forecast', 'forecast');
  const { entity, user } = useWorkspace();
  const [detailMode, setDetailMode] = useState<'summary' | 'granular'>('summary');
  const compact = useMemo(() => new Intl.NumberFormat(user.locale, { notation: 'compact', maximumFractionDigits: 1 }), [user.locale]);

  return (
    <>
      <Load query={query}>{(d) => {
        // The engine gives the change over the forecast; nothing is subtracted here.
        const netTotal: string | null = d.net_change ?? null;

        return (
          <>
            <div className="mb-4 kpi-grid">
              <ExecutiveTile
                label="Opening Cash"
                value={<Money value={d.opening_cash} />}
                icon={Wallet}
                theme="blue"
                subtitle="Starting operating liquidity"
              />
              <ExecutiveTile
                label="Forecast Closing (W13)"
                value={<Money value={d.closing_cash} />}
                icon={Coins}
                theme="emerald"
                subtitle="Projected 13-week ending cash"
              />
              <ExecutiveTile
                label="Minimum Trough"
                value={<Money value={d.lowest_cash} />}
                icon={TrendingDown}
                theme="amber"
                subtitle="Lowest projected balance"
              />
              <ExecutiveTile
                label="Undrawn Liquidity"
                value={<Money value={d.committed_undrawn} />}
                icon={Layers}
                theme="purple"
                subtitle="Committed credit buffer"
              />
              <ExecutiveTile
                label="13-Week Net Cash Flow"
                value={<Money value={netTotal} />}
                icon={Number(netTotal) >= 0 ? TrendingUp : TrendingDown}
                theme={Number(netTotal) >= 0 ? 'emerald' : 'rose'}
                subtitle="Cumulative forecast variance"
              />
            </div>

            {d.first_deficit && (
              <div role="alert" className="mb-4 flex items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-[13px] text-rose-800 shadow-xs">
                <AlertTriangle className="size-5 shrink-0 text-rose-600" />
                <div>
                  <span className="font-bold">Liquidity Deficit Warning:</span> Projected cash balance drops below policy minimum threshold in the week of <span className="font-semibold">{d.first_deficit}</span>.
                </div>
              </div>
            )}

            <Card
              title="Rolling 13-Week Cash Flow Forecast"
              actions={
                <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[12px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setDetailMode('summary')}
                    className={`rounded-md px-3 py-1 transition-all ${detailMode === 'summary' ? 'bg-white shadow-xs text-blue-700 font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    Summary View
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailMode('granular')}
                    className={`rounded-md px-3 py-1 transition-all ${detailMode === 'granular' ? 'bg-white shadow-xs text-blue-700 font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    Line-Item Breakdown
                  </button>
                </div>
              }
            >
              <div className="px-4 pt-4 pb-2">
                <Chart
                  labels={d.weeks.map((w: any) => formatDate(w.start, user.locale))}
                  series={[
                    { name: 'Weekly Net', values: d.weeks.map((w: any) => chartValue(w.net)), type: 'bar', polarity: true, color: CHART_TOKENS.accent },
                    { name: 'Closing Cash', values: d.weeks.map((w: any) => chartValue(w.closing)), type: 'line', color: CHART_TOKENS.teal },
                  ]}
                  summary={`Weekly cash forecast for ${entity.name}, closing at ${d.closing_cash}.`}
                  format={(v) => compact.format(v)}
                  tooltipValue={(s, i) => formatMoney(s === 0 ? d.weeks[i].net : d.weeks[i].closing, { locale: user.locale, minorUnits: entity.minor_units })}
                />
              </div>

              {detailMode === 'summary' ? (
                <div className="overflow-auto border-t border-slate-100">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Week (From)</th>
                        <th className="num">Inflows</th>
                        <th className="num">Outflows</th>
                        <th className="num">Net Weekly Flow</th>
                        <th className="num">Closing Cash</th>
                        <th>Status vs Minimum</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.weeks.map((w: any) => (
                        <tr key={w.week}>
                          <td>
                            <div className="font-medium text-slate-900">Week {w.week}</div>
                            <span className="text-[12px] text-slate-500 font-mono">{w.start} to {w.end}</span>
                          </td>
                          <td className="num font-mono text-emerald-700 font-medium"><Money value={w.total_in} /></td>
                          <td className="num font-mono text-rose-700 font-medium"><Money value={w.total_out} /></td>
                          <td className="num font-mono font-semibold">
                            <span className={Number(w.net) >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                              <Money value={w.net} />
                            </span>
                          </td>
                          <td className="num font-mono font-bold text-slate-900"><Money value={w.closing} /></td>
                          <td>
                            {w.status === null ? (
                              <span className="text-slate-400 text-[12px]">No threshold set</span>
                            ) : w.status === 'DEFICIT' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 border border-rose-200">
                                <AlertTriangle size={12} /> Below Minimum
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                                <CheckCircle2 size={12} /> Adequate
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-auto border-t border-slate-100">
                  <table className="fin-table text-[13px]">
                    <thead>
                      <tr>
                        <th className="w-48 sticky left-0 bg-white z-10">Cash Flow Category</th>
                        {d.weeks.map((w: any) => (
                          <th key={w.week} className="num text-center min-w-[90px]">
                            <div>W{w.week}</div>
                            <span className="text-[10px] text-slate-400 font-normal">{w.start.slice(5)}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="bg-slate-50/70 font-semibold">
                        <td className="sticky left-0 bg-slate-50/90 z-10 text-slate-800">Opening Balance</td>
                        {d.weeks.map((w: any) => (
                          <td key={w.week} className="num font-mono text-slate-900"><Money value={w.opening} /></td>
                        ))}
                      </tr>
                      <tr className="text-slate-500 font-semibold text-[11px] uppercase tracking-wider bg-slate-100/50">
                        <td colSpan={d.weeks.length + 1} className="sticky left-0 bg-slate-100/70 z-10">Cash Inflows</td>
                      </tr>
                      <tr>
                        <td className="sticky left-0 bg-white z-10 text-slate-700 pl-6">Customer AR Collections</td>
                        {d.weeks.map((w: any) => (
                          <td key={w.week} className="num font-mono text-emerald-700">
                            {w.inflows?.AR_OPEN ? <Money value={w.inflows.AR_OPEN} /> : '—'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="sticky left-0 bg-white z-10 text-slate-700 pl-6">Scheduled / Other Receipts</td>
                        {d.weeks.map((w: any) => {
                          const other = w.inflows?.SCHEDULED_IN || '0';
                          return (
                            <td key={w.week} className="num font-mono text-emerald-700">
                              {Number(other) > 0 ? <Money value={other} /> : '—'}
                            </td>
                          );
                        })}
                      </tr>
                      <tr className="font-semibold bg-emerald-50/40 border-t border-emerald-100">
                        <td className="sticky left-0 bg-emerald-50/90 z-10 text-emerald-900">Total Cash Inflows</td>
                        {d.weeks.map((w: any) => (
                          <td key={w.week} className="num font-mono text-emerald-800 font-bold"><Money value={w.total_in} /></td>
                        ))}
                      </tr>
                      <tr className="text-slate-500 font-semibold text-[11px] uppercase tracking-wider bg-slate-100/50">
                        <td colSpan={d.weeks.length + 1} className="sticky left-0 bg-slate-100/70 z-10">Cash Outflows</td>
                      </tr>
                      <tr>
                        <td className="sticky left-0 bg-white z-10 text-slate-700 pl-6">Vendor AP Disbursements</td>
                        {d.weeks.map((w: any) => (
                          <td key={w.week} className="num font-mono text-rose-700">
                            {w.outflows?.AP_OPEN ? <Money value={w.outflows.AP_OPEN} /> : '—'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="sticky left-0 bg-white z-10 text-slate-700 pl-6">Debt Service (P+I)</td>
                        {d.weeks.map((w: any) => (
                          <td key={w.week} className="num font-mono text-rose-700">
                            {w.outflows?.DEBT_SERVICE ? <Money value={w.outflows.DEBT_SERVICE} /> : '—'}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="sticky left-0 bg-white z-10 text-slate-700 pl-6">Scheduled OpEx & Taxes</td>
                        {d.weeks.map((w: any) => {
                          const sched = w.outflows?.SCHEDULED_OUT || '0';
                          return (
                            <td key={w.week} className="num font-mono text-rose-700">
                              {Number(sched) > 0 ? <Money value={sched} /> : '—'}
                            </td>
                          );
                        })}
                      </tr>
                      <tr className="font-semibold bg-rose-50/40 border-t border-rose-100">
                        <td className="sticky left-0 bg-rose-50/90 z-10 text-rose-900">Total Cash Outflows</td>
                        {d.weeks.map((w: any) => (
                          <td key={w.week} className="num font-mono text-rose-800 font-bold"><Money value={w.total_out} /></td>
                        ))}
                      </tr>
                      <tr className="font-bold border-t-2 border-slate-200 bg-slate-50">
                        <td className="sticky left-0 bg-slate-50/90 z-10 text-slate-900">Net Weekly Flow</td>
                        {d.weeks.map((w: any) => (
                          <td key={w.week} className="num font-mono">
                            <span className={Number(w.net) >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                              <Money value={w.net} />
                            </span>
                          </td>
                        ))}
                      </tr>
                      <tr className="font-extrabold bg-blue-50/60 border-t border-blue-200">
                        <td className="sticky left-0 bg-blue-50/90 z-10 text-blue-950">Closing Cash Balance</td>
                        {d.weeks.map((w: any) => (
                          <td key={w.week} className="num font-mono text-blue-900"><Money value={w.closing} /></td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              <div className="p-4 bg-slate-50/80 border-t border-slate-100 text-[12px] text-slate-600 flex flex-wrap items-center justify-between gap-3">
                <div>
                  {d.runway?.status === 'BURNING' && (
                    <span className="font-medium text-amber-800">
                      Estimated Runway: ~{d.runway.runway_months} months based on historical net burn.
                    </span>
                  )}
                  {Number(d.overdue_in) > 0 || Number(d.overdue_out) > 0 ? (
                    <span> Overdue receipts in: <b className="font-mono text-emerald-700"><Money value={d.overdue_in} /></b>, overdue disbursements: <b className="font-mono text-rose-700"><Money value={d.overdue_out} /></b> (recognized in Week 1).</span>
                  ) : null}
                </div>
                <div className="text-slate-500">
                  Beyond 13w horizon: Inflows <Money value={d.beyond_in} />, Outflows <Money value={d.beyond_out} />
                </div>
              </div>
            </Card>
          </>
        );
      }}</Load>
      <ForecastVersions asOf={asOf} />
      <ScheduledItems asOf={asOf} />
    </>
  );
}

function Stress() {
  const { query } = useTreasury('stress', 'stress');
  const { user } = useWorkspace();
  const compact = useMemo(() => new Intl.NumberFormat(user.locale, { notation: 'compact', maximumFractionDigits: 1 }), [user.locale]);

  return (
    <Load query={query}>{(d) => {
      const cases: any[] = d.cases || [];
      const lowestAcross = Math.min(Number(d.base.lowest_cash), ...cases.map((c) => Number(c.lowest_cash)));
      const worstClosing = cases.length ? Math.min(...cases.map((c) => Number(c.closing_cash))) : Number(d.base.closing_cash);
      const severeCase = cases.reduce((worst, c) => (Number(c.closing_cash) < Number(worst.closing_cash || 0) ? c : worst), cases[0] || d.base);

      // Prepare comparative multi-line chart series
      const chartLabels = d.base.weeks.map((w: any) => formatDate(w.start, user.locale));
      const seriesColors = [CHART_TOKENS.accent, CHART_TOKENS.warning, CHART_TOKENS.negative, SERIES_PALETTE[2], CHART_TOKENS.teal];

      const chartSeries: any[] = [
        {
          name: 'Base Forecast',
          type: 'line',
          color: seriesColors[0],
          values: d.base.weeks.map((w: any) => chartValue(w.closing)),
        },
        ...cases.map((c, idx) => ({
          name: c.name,
          type: 'line',
          color: seriesColors[(idx + 1) % seriesColors.length],
          dash: 'dashed',
          values: c.weeks.map((w: any) => chartValue(w.closing)),
        })),
      ];

      return (
        <>
          <div className="mb-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <ExecutiveTile
              label="Base Case Closing Cash"
              value={<Money value={d.base.closing_cash} />}
              icon={Wallet}
              theme="blue"
              subtitle="Unstressed baseline forecast"
            />
            <ExecutiveTile
              label="Severe Stress Closing Cash"
              value={<Money value={String(worstClosing)} />}
              icon={TrendingDown}
              theme="rose"
              subtitle={`Worst outcome (${severeCase?.name ?? 'Stress'})`}
            />
            <ExecutiveTile
              label="Peak Deficit Point"
              value={<Money value={String(lowestAcross)} />}
              icon={AlertTriangle}
              theme={lowestAcross < 0 ? 'rose' : 'amber'}
              subtitle="Lowest liquidity trough across scenarios"
            />
            <ExecutiveTile
              label="Shortfall Risk Horizon"
              value={severeCase?.first_deficit ? `Week of ${severeCase.first_deficit}` : 'No Deficit'}
              icon={Calendar}
              theme={severeCase?.first_deficit ? 'amber' : 'emerald'}
              subtitle="Earliest projected covenant break"
            />
          </div>

          <Card title="Comparative 13-Week Stressed Liquidity Trajectories">
            <p className="px-4 pt-3 text-[13px] text-slate-600">
              Sensitivity simulation replaying the rolling 13-week forecast under severe collections haircuts, vendor payment accelerations, and credit facility constraints.
            </p>
            <div className="px-4 pt-4 pb-2">
              <Chart
                labels={chartLabels}
                series={chartSeries}
                summary="Comparative liquidity trajectories across baseline and stress scenarios."
                format={(v) => compact.format(v)}
                tooltipValue={(s, i) => {
                  const targetSeries = chartSeries[s];
                  return targetSeries ? formatMoney(targetSeries.values[i], { locale: user.locale }) : '—';
                }}
              />
            </div>
          </Card>

          <Card title="Scenario Stress Parameters & Liquidity Impact" className="mt-4">
            <div className="overflow-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Scenario</th>
                    <th className="num">AR Delay</th>
                    <th className="num">AR Haircut</th>
                    <th className="num">AP Accel.</th>
                    <th className="num">Outflow Uplift</th>
                    <th className="num">Closing Cash</th>
                    <th className="num">Delta vs Base</th>
                    <th className="num">Lowest Cash</th>
                    <th>First Shortfall</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-slate-50/70 font-semibold">
                    <td>
                      <div className="text-blue-900 font-bold">Base Forecast</div>
                      <span className="text-[12px] text-slate-500 font-normal">Active operational plan</span>
                    </td>
                    <td className="num font-mono">0d</td>
                    <td className="num font-mono">0%</td>
                    <td className="num font-mono">0d</td>
                    <td className="num font-mono">0%</td>
                    <td className="num font-mono font-bold text-slate-900"><Money value={d.base.closing_cash} /></td>
                    <td className="num font-mono text-slate-500">—</td>
                    <td className="num font-mono text-slate-800"><Money value={d.base.lowest_cash} /></td>
                    <td className="text-slate-600 font-medium">{d.base.first_deficit ?? 'None'}</td>
                  </tr>
                  {cases.map((c: any, idx: number) => (
                    <tr key={c.code ? `${c.code}-${idx}` : `case-${idx}`}>
                      <td>
                        <div className="font-semibold text-slate-900">{c.name}</div>
                        <span className="block text-[12px] text-slate-500">{c.description}</span>
                      </td>
                      <td className="num font-mono text-amber-700">+{c.ar_delay_days || 0}d</td>
                      <td className="num font-mono text-rose-700">-{c.ar_haircut_pct || 0}%</td>
                      <td className="num font-mono text-amber-700">-{c.ap_accelerate_days || 0}d</td>
                      <td className="num font-mono text-rose-700">+{c.outflow_uplift_pct || 0}%</td>
                      <td className="num font-mono font-bold text-slate-900"><Money value={c.closing_cash} /></td>
                      <td className="num font-mono font-semibold text-rose-700">
                        <Money value={c.closing_change} />
                      </td>
                      <td className="num font-mono text-slate-800 font-medium"><Money value={c.lowest_cash} /></td>
                      <td>
                        {c.first_deficit ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 border border-rose-200">
                            <AlertTriangle size={11} /> Wk of {c.first_deficit}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                            <CheckCircle2 size={11} /> No Shortfall
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Actionable Liquidity Contingency Levers (Playbook)" className="mt-4">
            <div className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                <div className="flex items-center gap-2 font-bold text-slate-900 text-[13px] mb-1">
                  <span className="flex size-6 items-center justify-center rounded-md bg-blue-100 text-blue-700 text-[11px]">1</span>
                  Accelerate AR Collections
                </div>
                <p className="text-[12px] text-slate-600">
                  Institute early payment dynamic discounting (2/10 net 30) across high-volume trade receivables to advance collections by 14 days.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                <div className="flex items-center gap-2 font-bold text-slate-900 text-[13px] mb-1">
                  <span className="flex size-6 items-center justify-center rounded-md bg-amber-100 text-amber-700 text-[11px]">2</span>
                  Extend AP Working Capital Terms
                </div>
                <p className="text-[12px] text-slate-600">
                  Renegotiate standard vendor terms to 60 or 90 days for top-tier suppliers; prioritize critical path payroll and statutory obligations.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                <div className="flex items-center gap-2 font-bold text-slate-900 text-[13px] mb-1">
                  <span className="flex size-6 items-center justify-center rounded-md bg-purple-100 text-purple-700 text-[11px]">3</span>
                  Defer Non-Essential CapEx
                </div>
                <p className="text-[12px] text-slate-600">
                  Freeze discretionary growth and expansionary capital expenditures; restrict outlays to essential maintenance and regulatory compliance.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                <div className="flex items-center gap-2 font-bold text-slate-900 text-[13px] mb-1">
                  <span className="flex size-6 items-center justify-center rounded-md bg-emerald-100 text-emerald-700 text-[11px]">4</span>
                  Revolving Credit Drawdown
                </div>
                <p className="text-[12px] text-slate-600">
                  Drawdown available committed bank revolving credit facilities to establish a defensive cash buffer ahead of forecasted deficit windows.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                <div className="flex items-center gap-2 font-bold text-slate-900 text-[13px] mb-1">
                  <span className="flex size-6 items-center justify-center rounded-md bg-rose-100 text-rose-700 text-[11px]">5</span>
                  Discretionary OpEx Freeze
                </div>
                <p className="text-[12px] text-slate-600">
                  Implement an immediate temporary embargo on corporate travel, entertainment, uncommitted marketing campaigns, and external contractor hires.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                <div className="flex items-center gap-2 font-bold text-slate-900 text-[13px] mb-1">
                  <span className="flex size-6 items-center justify-center rounded-md bg-indigo-100 text-indigo-700 text-[11px]">6</span>
                  Intercompany Cash Pooling
                </div>
                <p className="text-[12px] text-slate-600">
                  Sweep surplus operating liquidity from profitable sister entities into the master corporate concentration account via intercompany loan agreements.
                </p>
              </div>
            </div>
          </Card>
        </>
      );
    }}</Load>
  );
}

function Covenants() {
  const { entity, period, can } = useWorkspace();
  const client = useQueryClient();
  const options = useQuery<any>({ queryKey: ['treasury', 'options'], queryFn: () => api('/treasury/options') });
  const report = useQuery<any>({
    queryKey: ['treasury', 'covenants', entity.id, period?.id],
    enabled: Boolean(period),
    queryFn: () => api(`/treasury/covenants?entityId=${entity.id}&periodId=${period!.id}`),
  });
  const empty = { code: '', name: '', ratioKey: '', operatorCode: '', threshold: '', warningMarginPct: '10', testView: 'ltm' };
  const [form, setForm] = useState(empty);
  const refresh = () => client.invalidateQueries({ queryKey: ['treasury'] });
  const add = useMutation({ mutationFn: () => api('/treasury/covenants', { method: 'POST', body: { ...form, entityId: entity.id } }), onSuccess: () => { setForm(empty); refresh(); } });
  const test = useMutation({ mutationFn: () => api('/treasury/covenants/test', { method: 'POST', body: { entityId: entity.id, periodId: period!.id } }), onSuccess: refresh });
  const label = (code: string) => options.data?.statuses.find((s: any) => s.code === code)?.label ?? code;

  if (!period) return <Card><EmptyState title="Please choose a financial period to evaluate debt covenants" /></Card>;

  return (
    <Load query={report}>{(d) => {
      const rows: any[] = d.rows || [];
      const safeCount = rows.filter((r) => r.status_code === 'SAFE').length;
      const warningCount = rows.filter((r) => r.status_code === 'WARNING').length;
      const breachCount = rows.filter((r) => r.status_code === 'BREACH').length;

      return (
        <>
          <div className="mb-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <ExecutiveTile
              label="Total Monitored Covenants"
              value={rows.length}
              icon={Scale}
              theme="blue"
              subtitle={`Active tests for ${d.period}`}
            />
            <ExecutiveTile
              label="In Full Compliance"
              value={safeCount}
              icon={ShieldCheck}
              theme="emerald"
              subtitle="All thresholds satisfied"
            />
            <ExecutiveTile
              label="Warning Margin"
              value={warningCount}
              icon={AlertTriangle}
              theme="amber"
              subtitle="Within buffer zone of threshold"
            />
            <ExecutiveTile
              label="Covenant Breaches"
              value={breachCount}
              icon={ShieldAlert}
              theme="rose"
              subtitle="Requires lender waiver / remedy"
            />
          </div>

          <Card
            title={`Debt Covenants – Compliance Report for ${d.period}`}
            actions={can('treasury.manage') && d.rows.length > 0 && (
              <button className="btn btn-primary" onClick={() => test.mutate()} disabled={test.isPending}>
                <RefreshCw size={14} className={test.isPending ? 'animate-spin' : ''} /> {test.isPending ? 'Testing…' : 'Record Official Test'}
              </button>
            )}
          >
            {rows.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Covenant & Facility</th>
                      <th>Financial Ratio</th>
                      <th className="num">Calculated Value</th>
                      <th>Threshold Rule</th>
                      <th className="num">Calculated Headroom</th>
                      <th>Visual Headroom</th>
                      <th>Compliance Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c: any, idx: number) => {
                      const isBreach = c.status_code === 'BREACH';
                      const isWarning = c.status_code === 'WARNING';
                      const isSafe = c.status_code === 'SAFE';

                      return (
                        <tr key={c.id ? `${c.id}-${idx}` : `cov-${idx}`}>
                          <td>
                            <div className="font-semibold text-slate-900">{c.name}</div>
                            <span className="block text-[12px] font-mono text-slate-500">
                              {c.facility_code ?? c.code}
                            </span>
                          </td>
                          <td className="text-slate-800 font-medium">{c.ratio_label}</td>
                          <td className="num font-mono font-bold text-slate-900">
                            {c.value ?? <span className="text-slate-400 font-normal" title={c.reason}>Not available</span>}
                          </td>
                          <td className="font-mono text-slate-700">
                            <span className="font-semibold text-blue-700">{c.symbol}</span> {c.threshold}
                          </td>
                          <td className="num font-mono font-semibold">
                            {c.headroom ?? '—'}
                          </td>
                          <td className="w-36">
                            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${isBreach ? 'bg-rose-600 w-full' : isWarning ? 'bg-amber-500 w-3/4' : 'bg-emerald-600 w-1/2'}`}
                              />
                            </div>
                          </td>
                          <td>
                            {isSafe && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                                <ShieldCheck size={12} /> Safe
                              </span>
                            )}
                            {isWarning && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 border border-amber-200">
                                <AlertTriangle size={12} /> Warning
                              </span>
                            )}
                            {isBreach && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 border border-rose-200">
                                <ShieldAlert size={12} /> Breach
                              </span>
                            )}
                            {!isSafe && !isWarning && !isBreach && (
                              <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                                {label(c.status_code)}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No covenants defined for this entity">
                Define loan covenants under facility terms to track financial compliance.
              </EmptyState>
            )}
            <FormError error={test.error} />
          </Card>

          {can('treasury.manage') && options.data && (
            <Card title="Add New Debt Covenant" className="mt-4">
              <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
                <Field label="Code"><input className="field font-mono" required placeholder="e.g. DSCR-01" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
                <Field label="Covenant Name"><input className="field" required placeholder="e.g. Min Debt Service Coverage" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                <Field label="Ratio Metric">
                  <select className="field" required value={form.ratioKey} onChange={(e) => setForm({ ...form, ratioKey: e.target.value })}>
                    <option value="">Choose…</option>
                    {options.data.ratios.map((r: any) => <option key={r.ratio_key} value={r.ratio_key}>{r.label}</option>)}
                  </select>
                </Field>
                <Field label="Condition">
                  <select className="field" required value={form.operatorCode} onChange={(e) => setForm({ ...form, operatorCode: e.target.value })}>
                    <option value="">Choose…</option>
                    {options.data.operators.map((o: any) => <option key={o.code} value={o.code}>{o.label} ({o.symbol})</option>)}
                  </select>
                </Field>
                <Field label="Threshold"><input className="field text-end font-mono" required inputMode="decimal" placeholder="1.25" value={form.threshold} onChange={(e) => setForm({ ...form, threshold: e.target.value })} /></Field>
                <Field label="Warning Margin %"><input className="field text-end font-mono" inputMode="decimal" placeholder="10" value={form.warningMarginPct} onChange={(e) => setForm({ ...form, warningMarginPct: e.target.value })} /></Field>
                <button className="btn btn-primary" disabled={add.isPending}>Add Covenant</button>
              </form>
              <FormError error={add.error} />
            </Card>
          )}

          {d.history && d.history.length > 0 && (
            <Card title="Historical Covenant Test Log" className="mt-4">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Covenant</th>
                    <th>Period</th>
                    <th className="num">Tested Ratio</th>
                    <th className="num">Threshold</th>
                    <th>Result</th>
                    <th>Tested By</th>
                  </tr>
                </thead>
                <tbody>
                  {d.history.map((h: any, idx: number) => (
                    <tr key={h.id ? `${h.id}-${idx}` : `hist-${idx}`}>
                      <td className="font-mono font-medium text-slate-800">{h.code}</td>
                      <td>{h.period}</td>
                      <td className="num font-mono font-semibold">{h.ratio_value ?? '—'}</td>
                      <td className="num font-mono text-slate-600">{h.threshold}</td>
                      <td>
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${h.status_code === 'SAFE' ? 'bg-emerald-50 text-emerald-700' : h.status_code === 'WARNING' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'}`}>
                          {label(h.status_code)}
                        </span>
                      </td>
                      <td className="text-slate-500 text-[12px]">{h.tested_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      );
    }}</Load>
  );
}

function Holdings() {
  const { entity, can, user } = useWorkspace();
  const client = useQueryClient();
  const data = useQuery<any>({ queryKey: ['treasury', 'holdings', entity.id], queryFn: () => api(`/treasury/holdings?entityId=${entity.id}`) });
  const options = useQuery<any>({ queryKey: ['treasury', 'options'], queryFn: () => api('/treasury/options') });
  const today = new Date().toISOString().slice(0, 10);
  const empty = { code: '', name: '', typeCode: '', cost: '', purchaseDate: today };
  const [form, setForm] = useState(empty);
  const refresh = () => client.invalidateQueries({ queryKey: ['treasury'] });
  const add = useMutation({ mutationFn: () => api('/treasury/holdings', { method: 'POST', body: { ...form, entityId: entity.id } }), onSuccess: () => { setForm(empty); refresh(); } });
  const value = useMutation({
    mutationFn: (h: any) => {
      const marketValue = window.prompt(`Market value of ${h.code}`);
      const source = marketValue && window.prompt('Source of this value (e.g. Bloomberg, Broker Statement)');
      if (!marketValue || !source) return Promise.resolve();
      return api(`/treasury/holdings/${h.id}/valuation`, { method: 'POST', body: { marketValue, valuationDate: today, source } });
    },
    onSuccess: refresh,
  });

  return (
    <Load query={data}>{(d) => {
      const rows: any[] = d.rows || [];
      // Totals are the engine's: cost of active holdings, and value, gain and return on the valued ones only.
      const unrealised = d.unrealised === null || d.unrealised === undefined ? null : Number(d.unrealised);
      const unvalued = Number(d.unvalued ?? 0);
      const valuedNote = unvalued ? `${unvalued} holding${unvalued === 1 ? '' : 's'} without a valuation ${unvalued === 1 ? 'is' : 'are'} left out` : null;

      return (
        <>
          <div className="mb-4 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <ExecutiveTile
              label="Total Cost Basis"
              value={<Money value={d.cost ?? null} />}
              icon={Wallet}
              theme="blue"
              subtitle="Acquisition cost of active holdings"
            />
            <ExecutiveTile
              label="Current Market Value"
              value={unvalued && d.market_value === '0.0000' ? 'Not valued' : <Money value={d.market_value ?? null} />}
              icon={Coins}
              theme="emerald"
              subtitle={valuedNote ?? 'Latest recorded valuation of each holding'}
            />
            <ExecutiveTile
              label="Unrealized Gain / Loss"
              value={unrealised === null ? 'Not valued' : <Money value={d.unrealised} />}
              icon={unrealised !== null && unrealised < 0 ? TrendingDown : TrendingUp}
              theme={unrealised !== null && unrealised < 0 ? 'rose' : 'emerald'}
              subtitle={valuedNote ? `Valued holdings only; ${valuedNote.toLowerCase()}` : 'Market value less cost'}
            />
            <ExecutiveTile
              label="Portfolio Return"
              value={d.return_pct === null || d.return_pct === undefined ? 'Not valued' : `${Number(d.return_pct) > 0 ? '+' : ''}${d.return_pct}%`}
              icon={Percent}
              theme={d.return_pct !== null && Number(d.return_pct) < 0 ? 'rose' : 'purple'}
              subtitle="Unrealized return on the cost of valued holdings"
            />
          </div>

          <Card title="Treasury Investment Holdings & Liquidity Assets">
            <p className="px-4 pt-3 text-[13px] text-slate-600">
              Money market instruments, commercial paper, treasury bills, and term deposits. Valuations are documented with audit-verifiable source references.
            </p>
            {rows.length ? (
              <div className="overflow-auto">
                <table className="fin-table">
                  <thead>
                    <tr>
                      <th>Holding</th>
                      <th>Asset Class</th>
                      <th>Purchase Date</th>
                      <th className="num">Cost Basis</th>
                      <th className="num">Market Value</th>
                      <th className="num">Unrealized P&L</th>
                      <th>Status</th>
                      <th><span className="sr-only">Action</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((h: any, idx: number) => {
                      const unrealisedNum = h.unrealised === null ? null : Number(h.unrealised);

                      return (
                        <tr key={h.id ? `${h.id}-${idx}` : `inv-${idx}`}>
                          <td>
                            <div className="font-semibold text-slate-900">{h.name}</div>
                            <span className="block text-[12px] font-mono text-slate-500">{h.code}</span>
                          </td>
                          <td className="text-slate-700 font-medium">{h.type_label}</td>
                          <td className="text-slate-600 font-mono text-[12px]">{formatDate(h.purchase_date, user.locale)}</td>
                          <td className="num font-mono font-medium"><Money value={h.cost} /></td>
                          <td className="num font-mono font-bold text-slate-900">
                            {h.market_value === null ? (
                              <span className="text-slate-400 font-normal">Not valued</span>
                            ) : (
                              <Money value={h.market_value} />
                            )}
                          </td>
                          <td className="num font-mono font-semibold">
                            {unrealisedNum === null ? (
                              '—'
                            ) : (
                              <span className={unrealisedNum >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                {unrealisedNum >= 0 ? '+' : ''}<Money value={h.unrealised} />
                              </span>
                            )}
                          </td>
                          <td>
                            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                              {h.status}
                            </span>
                          </td>
                          <td className="text-end">
                            {can('treasury.manage') && (
                              <button
                                className="btn btn-secondary text-[12px] py-1 px-2.5"
                                onClick={() => value.mutate(h)}
                              >
                                Revalue
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No treasury investments logged yet">
                Record surplus liquidity investments to track interest yield and mark-to-market performance.
              </EmptyState>
            )}
            <FormError error={value.error} />
          </Card>

          {can('treasury.manage') && options.data && (
            <Card title="Add Treasury Holding" className="mt-4">
              <form className="flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
                <Field label="Security Code"><input className="field font-mono" required placeholder="e.g. TBILL-91D" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
                <Field label="Holding Description"><input className="field" required placeholder="e.g. US Treasury Bill 91-Day" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                <Field label="Asset Class">
                  <select className="field" required value={form.typeCode} onChange={(e) => setForm({ ...form, typeCode: e.target.value })}>
                    <option value="">Choose…</option>
                    {options.data.investmentTypes.map((t: any) => <option key={t.code} value={t.code}>{t.label}</option>)}
                  </select>
                </Field>
                <Field label="Cost Basis"><input className="field text-end font-mono" required inputMode="decimal" placeholder="0.00" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></Field>
                <Field label="Acquisition Date"><input className="field" type="date" required value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })} /></Field>
                <button className="btn btn-primary" disabled={add.isPending}>Add Holding</button>
              </form>
              <FormError error={add.error} />
            </Card>
          )}
        </>
      );
    }}</Load>
  );
}

function Exposure() {
  const fx = useTreasury('fx-exposure', 'fx').query;
  const rates = useTreasury('rate-sensitivity', 'rates').query;
  const check = useTreasury('reconciliation', 'reconciliation').query;

  return (
    <>
      <Load query={fx}>{(d) => (
        <Card title="Foreign Currency Balance Sheet Exposure">
          <p className="px-4 pt-3 text-[13px] text-slate-600">
            Unhedged foreign currency positions across open receivables, payables, and foreign bank balances subjected to a standard {d.shock_percent}% FX shock.
          </p>
          {d.rows.length ? (
            <div className="overflow-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Currency</th>
                    <th className="num">Receivables</th>
                    <th className="num">Payables</th>
                    <th className="num">Cash</th>
                    <th className="num">Net Position</th>
                    <th className="num">Current FX Rate</th>
                    <th className="num">Unrealized P&L</th>
                    <th className="num">±{d.shock_percent}% Shock Impact</th>
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r: any, idx: number) => {
                    const netNum = Number(r.net || 0);

                    return (
                      <tr key={r.currency ? `${r.currency}-${idx}` : `fx-${idx}`}>
                        <td className="font-bold text-slate-900">{r.currency}</td>
                        <td className="num font-mono text-emerald-700"><Money value={r.receivables} /></td>
                        <td className="num font-mono text-rose-700"><Money value={r.payables} /></td>
                        <td className="num font-mono text-blue-700"><Money value={r.cash} /></td>
                        <td className="num font-mono font-bold">
                          <span className={netNum >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                            <Money value={r.net} />
                          </span>
                        </td>
                        <td className="num font-mono text-slate-700" title={r.rate_source ?? undefined}>
                          {r.rate ?? <span className="text-slate-400">No saved rate</span>}
                        </td>
                        <td className="num font-mono font-semibold">
                          {r.unrealised === null ? '—' : <Money value={r.unrealised} />}
                        </td>
                        <td className="num font-mono font-bold text-amber-700">
                          {r.shock_effect === null ? '—' : <Money value={r.shock_effect} />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No foreign currency balances identified">
              All ledger transactions are currently denominated in the functional currency.
            </EmptyState>
          )}
        </Card>
      )}</Load>

      <div className="mt-4">
        <Load query={rates}>{(d) => (
          <Card title={`Interest Rate Sensitivity & Basis Point Shocks (${d.months} Months)`}>
            <div className="px-4 pt-3 flex flex-wrap gap-4 text-[13px] text-slate-600">
              <div>Floating Debt: <b className="font-mono text-slate-900 font-bold"><Money value={d.floating} /></b></div>
              <div>Fixed Rate Debt: <b className="font-mono text-slate-900 font-bold"><Money value={d.fixed} /></b></div>
            </div>
            <div className="overflow-auto mt-2">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Shock Scenario</th>
                    <th className="num">Basis Points Shift</th>
                    <th className="num">Annualized Interest Impact</th>
                  </tr>
                </thead>
                <tbody>
                  {d.shocks.map((s: any, idx: number) => {
                    const impactNum = Number(s.interest_change || 0);

                    return (
                      <tr key={s.label ? `${s.label}-${idx}` : `shock-${idx}`}>
                        <td className="font-semibold text-slate-900">{s.label}</td>
                        <td className="num font-mono font-medium text-slate-700">
                          {s.basis_points > 0 ? `+${s.basis_points}` : s.basis_points} bps
                        </td>
                        <td className="num font-mono font-bold">
                          <span className={impactNum > 0 ? 'text-rose-700' : impactNum < 0 ? 'text-emerald-700' : 'text-slate-600'}>
                            {impactNum > 0 ? '+' : ''}<Money value={s.interest_change} />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}</Load>
      </div>

      <div className="mt-4">
        <Load query={check}>{(d) => (
          <Card title="Treasury to Balance Sheet General Ledger Reconciliation">
            <div className="flex flex-wrap gap-3 p-4 text-[13px]">
              <CheckBadge ok={d.debt.reconciled} good="Debt balances tie exactly to GL control accounts" bad={`Debt variance detected: ${d.debt.difference}`} />
              <CheckBadge ok={d.accrued_interest.reconciled} good="Accrued interest ties exactly to GL interest accrual account" bad={`Accrued interest variance: ${d.accrued_interest.difference}`} />
            </div>
          </Card>
        )}</Load>
      </div>
    </>
  );
}

const VIEWS: Record<string, [string, () => React.ReactNode]> = {
  position: ['Cash Position & Real-Time Liquidity', Position],
  forecast: ['13-Week Cash Forecast Engine', Forecast],
  stress: ['Liquidity Stress Testing & Scenarios', Stress],
  covenants: ['Debt Covenants & Headroom Tracking', Covenants],
  holdings: ['Treasury Investment Holdings & Yield', Holdings],
  exposure: ['Foreign Currency & Interest Rate Exposure', Exposure],
};

export default function TreasuryViewPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = use(params);
  const screen = VIEWS[view];
  if (!screen) notFound();
  const [title, View] = screen;
  return (
    <>
      <PageHeader title={title} />
      <FinancialContext />
      <TreasuryTabs current={view} />
      <View />
    </>
  );
}
