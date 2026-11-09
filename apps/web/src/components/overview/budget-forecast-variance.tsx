'use client';

import { useQuery } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { Chart, type ChartSeries, SERIES_COLORS } from '@/components/chart';
import { TornadoChart } from '@/components/charts';
import { Panel, Segmented, useMoney } from '@/components/finance';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Props {
  range: string;
}

/**
 * Actuals against the approved budget, and the monthly actual, budget and forecast series, all from /planning/fpa.
 * Variance, its percentage and whether it is favourable come from the calculation engine; nothing is filled in here.
 */
export function BudgetForecastVariance({ range }: Props) {
  const { entity, period } = useWorkspace();
  const money = useMoney();
  const [displayType, setDisplayType] = useState<'table' | 'tornado' | 'trend'>('table');
  // The endpoint compares month to date or year to date; quarter to date is shown as year to date and said so.
  const fpaRange = range === 'MTD' ? 'MTD' : 'YTD';

  const fpaQuery = useQuery<any>({
    queryKey: ['planning-fpa-summary', entity.id, period?.id, fpaRange],
    queryFn: () => api(`/planning/fpa?entityId=${entity.id}&periodId=${period?.id}&range=${fpaRange}`),
    enabled: Boolean(period),
    retry: false,
    staleTime: 60_000,
  });

  const fpa = fpaQuery.data;
  const comparisonRows: any[] = fpa?.comparison ?? [];
  const months: any[] = fpa?.months ?? [];

  // Positive bars are favourable, whichever way the measure runs, using the engine's own favourable flag.
  const tornadoData = useMemo(() => comparisonRows
    .filter((r) => r.variance !== null && r.favourable !== null)
    .map((r) => ({ driver: r.label, variance: Math.abs(Number(r.variance)) * (r.favourable ? 1 : -1) })), [comparisonRows]);

  const labels = useMemo(() => months.map((m) => String(m.month).slice(0, 7)), [months]);
  const firstFuture = months.findIndex((m) => m.is_future);
  const trendSeries = useMemo<ChartSeries[]>(() => ([
    ['Actual', 'ACTUAL', undefined], ['Budget', 'BUDGET', 'dashed'], ['Forecast', 'FORECAST', 'dotted'],
  ] as const).map(([name, key, dash], i) => ({
    name, type: 'line' as const, dash, color: SERIES_COLORS[i],
    values: months.map((m) => (m[key]?.revenue === undefined || m[key]?.revenue === null ? null : Number(m[key].revenue))),
  })), [months]);
  const tooltip = useCallback((s: number, i: number) => {
    const key = ['ACTUAL', 'BUDGET', 'FORECAST'][s];
    return `${money.full(months[i]?.[key]?.revenue ?? null)} ${entity.functional_currency}`;
  }, [months, money, entity.functional_currency]);

  const noBudget = fpa && (!fpa.budget || !comparisonRows.length || !(fpa.compared_months ?? []).length);

  return (
    <Panel
      title="FP&A: Actual vs Budget & Forecast"
      icon={Compass}
      info={range === 'QTD'
        ? 'Budgets are compared month to date or year to date, so quarter to date shows year to date.'
        : 'Actual ledger postings against the approved budget for the months both cover.'}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Display"
            value={displayType}
            onChange={setDisplayType}
            options={[
              { id: 'table', label: 'Table' },
              { id: 'tornado', label: 'Variance drivers' },
              { id: 'trend', label: 'Revenue trend' },
            ]}
          />
          <Link href="/finance/fpa" className="text-[12px] font-semibold text-accent hover:underline">FP&A workspace</Link>
        </div>
      }
    >
      {fpaQuery.error ? (
        <ErrorState error={fpaQuery.error} onRetry={() => fpaQuery.refetch()} />
      ) : fpaQuery.isLoading || !fpa ? (
        <Skeleton rows={5} />
      ) : displayType === 'trend' ? (
        months.length ? (
          <Chart
            labels={labels}
            series={trendSeries}
            height={260}
            summary="Revenue by month: actual, budget and forecast."
            format={money.compact}
            tooltipValue={tooltip}
            shadeFrom={firstFuture >= 0 ? { index: firstFuture, label: 'Forecast' } : undefined}
          />
        ) : <EmptyState title="No months to show" />
      ) : noBudget ? (
        <EmptyState title="No approved budget covers this period">
          <Link href="/finance/budgets" className="text-accent hover:underline">Set up a budget</Link> to compare actuals against it.
        </EmptyState>
      ) : displayType === 'tornado' ? (
        tornadoData.length ? <TornadoChart data={tornadoData} height={260} /> : <EmptyState title="Actuals match the budget" />
      ) : (
        <div className="space-y-3">
          <p className="text-[12px] text-ink-2">
            Actuals against <b className="text-ink">{fpa.budget?.name ?? 'the approved budget'}</b> · {fpaRange === 'MTD' ? 'month to date' : 'year to date'} · {entity.functional_currency}
          </p>
          <div className="overflow-x-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Measure</th>
                  <th className="num">Actual</th>
                  <th className="num">Budget</th>
                  <th className="num">Variance</th>
                  <th className="num">Variance %</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map((row) => {
                  const tone = row.favourable === true ? 'text-positive' : row.favourable === false ? 'text-negative' : '';
                  return (
                    <tr key={row.measure}>
                      <td className="font-medium">{row.label}</td>
                      <td className="num font-semibold">{money.full(row.actual)}</td>
                      <td className="num text-ink-2">{money.full(row.plan)}</td>
                      <td className={`num font-semibold ${tone}`}>{money.full(row.variance)}</td>
                      <td className={`num font-semibold ${tone}`}>{row.variance_percent === null ? '—' : `${Number(row.variance_percent) > 0 ? '+' : ''}${row.variance_percent}%`}</td>
                      <td>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          row.favourable === true ? 'bg-positive-soft text-positive' : row.favourable === false ? 'bg-negative-soft text-negative' : 'bg-subtle text-ink-2'}`}>
                          {row.favourable === true ? 'Favourable' : row.favourable === false ? 'Adverse' : 'On budget'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  );
}
