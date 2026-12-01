'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import { AlertCircle, BadgeCheck, Building2, ChevronDown, ChevronUp, Database, LineChart, Scale } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Chart, SERIES_COLORS } from '@/components/chart';
import { FinancialKpiCard } from '@/components/financial-ui/financial-kpi-card';
import { Card, ErrorState, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { chartValue, compactAmount, headlineAmount, periodLabel } from '@/lib/chart-format';
import { CHART_TOKENS } from '@/lib/chart-theme';
import { useWorkspace } from '@/lib/context';

/** Figures the baseline reads from the overview engine for each financial year (reports/overview, range YTD at the year end). */
type Year = { label: string; end: string; current: Record<string, any> | null; partial: boolean };

/** The valuation inputs a model needs beyond the ledger, read from the metric engine with what each still needs. */
const READINESS = [
  { metric: 'market_cap', label: 'Market capitalisation', unit: 'money' },
  { metric: 'enterprise_value', label: 'Enterprise value', unit: 'money' },
  { metric: 'wacc', label: 'WACC', unit: 'percent' },
  { metric: 'eps', label: 'Earnings per share', unit: 'money' },
  { metric: 'ev_to_ebitda', label: 'EV / EBITDA', unit: 'times' },
  { metric: 'pe_ratio', label: 'P / E', unit: 'times' },
] as const;

const fyLabel = (end: string, startMonth: number) => {
  const [y, m] = end.split('-').map(Number);
  if (startMonth === 1) return `FY${y}`;
  const first = m >= startMonth ? y : y - 1;
  return `FY${first}-${String((first + 1) % 100).padStart(2, '0')}`;
};

/**
 * What every valuation starts from, shown before any model exists: the company's own figures for its last five financial
 * years from the posted ledger (actuals, from the overview engine), the latest year against the one before, and what the
 * valuation still needs that a ledger cannot hold (share data, cost of capital). Nothing here is estimated.
 */
export function ValuationBaseline({ compact = false }: { compact?: boolean }) {
  const { entity, period, periods, user } = useWorkspace();
  const startMonth = Number(entity.fiscal_year_start_month) || 4;
  const currency = entity.functional_currency;
  const [open, setOpen] = useState(!compact);

  // The financial-year ends up to the selected period that hold postings, the latest five, and the selected period itself
  // when it falls inside a year (the year to date).
  const years = useMemo(() => {
    if (!period) return [] as { id: string; end: string; partial: boolean }[];
    const upTo = String(period.end_date).slice(0, 10);
    const yearEnd = (p: any) => Number(String(p.end_date).slice(5, 7)) === (startMonth === 1 ? 12 : startMonth - 1);
    const ends = periods.filter((p) => p.has_postings && yearEnd(p) && String(p.end_date).slice(0, 10) <= upTo)
      .sort((a, b) => String(a.end_date).localeCompare(String(b.end_date))).slice(-5)
      .map((p) => ({ id: p.id, end: String(p.end_date).slice(0, 10), partial: false }));
    if (!ends.some((e) => e.id === period.id) && period.has_postings) ends.push({ id: period.id, end: upTo, partial: true });
    return ends.slice(-5);
  }, [periods, period, startMonth]);

  const results = useQueries({
    queries: years.map((y) => ({
      queryKey: ['valuation-baseline', entity.id, y.id],
      queryFn: () => api<any>(`/reports/overview?entityId=${entity.id}&periodId=${y.id}&range=YTD`),
      staleTime: 5 * 60_000,
    })),
  });
  const readiness = useQuery<any>({
    queryKey: ['valuation-readiness', entity.id, period?.id],
    enabled: Boolean(period),
    queryFn: () => api(`/formulas/metrics?entityId=${entity.id}&periodId=${period!.id}&metrics=${READINESS.map((r) => r.metric).join(',')}&history=0`),
  });

  const data: Year[] = years.map((y, i) => ({
    label: y.partial ? `${fyLabel(y.end, startMonth)} YTD` : fyLabel(y.end, startMonth),
    end: y.end, partial: y.partial, current: results[i]?.data?.current ?? null,
  }));
  const loading = results.some((r) => r.isPending);
  const failed = results.find((r) => r.error)?.error;
  const full = data.filter((d) => !d.partial && d.current);
  const latest = full[full.length - 1] ?? data[data.length - 1];
  const prior = full.length > 1 ? full[full.length - 2] : null;
  const v = (y: Year | null | undefined, key: string) => chartValue(y?.current?.[key]);
  const series = (key: string) => full.map((y) => v(y, key));

  if (!period) return null;
  if (failed) return <Card className="mb-4"><ErrorState error={failed} onRetry={() => { for (const r of results) r.refetch(); }} /></Card>;
  if (loading) return <Card className="mb-4"><Skeleton rows={6} /></Card>;
  if (!data.some((d) => d.current)) return null;

  const fmt = (n: number | null) => (n === null ? '—' : headlineAmount(n, { currency, locale: user.locale, accounting: true }));
  const pct = (n: number | null) => (n === null ? '—' : `${n.toFixed(2)}%`);
  const times = (n: number | null) => (n === null ? '—' : `${n.toFixed(2)}x`);
  const growth = (key: string, i: number) => {
    const a = v(data[i - 1], key);
    const b = v(data[i], key);
    return i === 0 || data[i].partial || a === null || b === null || a === 0 ? null : ((b - a) / Math.abs(a)) * 100;
  };
  // Compound annual growth between the first and last full years of the table.
  const cagr = (key: string) => {
    const first = full[0];
    const last = full[full.length - 1];
    const a = v(first, key);
    const b = v(last, key);
    const n = full.length - 1;
    return n < 1 || a === null || b === null || a <= 0 || b <= 0 ? null : (Math.pow(b / a, 1 / n) - 1) * 100;
  };
  const fcf = (y: Year) => {
    const o = v(y, 'operating_cash_flow');
    const inv = v(y, 'investing_cash_flow');
    return o === null || inv === null ? null : o + inv;
  };

  type Row = { label: string; get: (y: Year, i: number) => string; cagr?: string; strong?: boolean; sub?: boolean; title?: string };
  const amount = (key: string, label: string, opts: Partial<Row> = {}): Row => ({ label, get: (y) => fmt(v(y, key)), cagr: cagr(key) === null ? '—' : pct(cagr(key)), ...opts });
  const sections: { title: string; rows: Row[] }[] = [
    { title: 'Income statement', rows: [
      amount('net_revenue', 'Revenue', { strong: true }),
      { label: 'Revenue growth', sub: true, get: (_y, i) => pct(growth('net_revenue', i)) },
      amount('gross_profit', 'Gross profit'),
      { label: 'Gross margin', sub: true, get: (y) => pct(v(y, 'gross_profit_margin')) },
      amount('ebitda', 'EBITDA', { strong: true }),
      { label: 'EBITDA margin', sub: true, get: (y) => pct(v(y, 'ebitda_margin')) },
      amount('ebit', 'EBIT'),
      { label: 'EBIT margin', sub: true, get: (y) => pct(v(y, 'ebit_margin')) },
      amount('net_income', 'Profit after tax', { strong: true }),
      { label: 'Net margin', sub: true, get: (y) => pct(v(y, 'net_profit_margin')) },
    ] },
    { title: 'Cash flow', rows: [
      amount('operating_cash_flow', 'Operating cash flow'),
      amount('investing_cash_flow', 'Investing cash flow'),
      { label: 'Free cash flow', strong: true, title: 'Operating cash flow plus investing cash flow (capital expenditure net of disposals).', get: (y) => fmt(fcf(y)) },
      { label: 'Cash conversion (OCF ÷ EBITDA)', sub: true, get: (y) => { const o = v(y, 'operating_cash_flow'); const e = v(y, 'ebitda'); return o === null || !e ? '—' : pct((o / e) * 100); } },
    ] },
    { title: 'Balance sheet', rows: [
      amount('total_assets', 'Total assets'),
      amount('total_equity', 'Book equity', { strong: true }),
      amount('total_debt', 'Total debt'),
      amount('cash', 'Cash and bank'),
      { label: 'Net debt (net cash)', strong: true, title: 'Debt less cash; a figure in brackets is net cash.', get: (y) => fmt(v(y, 'net_debt')) },
      amount('working_capital', 'Working capital'),
    ] },
    { title: 'Returns and leverage', rows: [
      { label: 'Return on equity', get: (y) => pct(v(y, 'return_on_equity')) },
      { label: 'Return on assets', get: (y) => pct(v(y, 'return_on_assets')) },
      { label: 'Debt to equity', get: (y) => times(v(y, 'debt_to_equity')) },
      { label: 'Interest cover', get: (y) => times(v(y, 'interest_cover')) },
    ] },
  ];

  const labels = full.map((y) => y.label);
  const missing = (readiness.data?.metrics ?? []).filter((m: any) => m.value === null);
  const ready = (readiness.data?.metrics ?? []).filter((m: any) => m.value !== null);

  return (
    <section aria-label="Valuation baseline" className="mb-5 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-ink"><Building2 size={17} className="text-accent" aria-hidden /> Valuation baseline: {entity.name}</h2>
          <p className="text-[12px] text-ink-2">
            Actuals from the posted ledger, {data[0]?.label} to {data[data.length - 1]?.label}, in {currency}. These are the historical figures every model below starts from; nothing here is estimated.
          </p>
        </div>
        {compact && <button type="button" className="btn btn-sm" onClick={() => setOpen((o) => !o)}>{open ? <><ChevronUp size={14} aria-hidden /> Hide history</> : <><ChevronDown size={14} aria-hidden /> Show history</>}</button>}
      </div>

      <div className="kpi-grid">
        <FinancialKpiCard id="vb-revenue" title={`Revenue, ${latest.label}`} icon={LineChart} currency={currency} value={v(latest, 'net_revenue')} previousValue={v(prior, 'net_revenue')}
          change={prior && v(latest, 'net_revenue') !== null && v(prior, 'net_revenue') !== null ? v(latest, 'net_revenue')! - v(prior, 'net_revenue')! : null} changePct={growth('net_revenue', data.indexOf(latest))}
          sparkline={series('net_revenue')} sparklineLabels={labels} comparativeLabel={prior ? `vs ${prior.label}` : undefined} formula="Net revenue for the financial year" accentTheme="blue" />
        <FinancialKpiCard id="vb-ebitda" title={`EBITDA, ${latest.label}`} icon={BadgeCheck} currency={currency} value={v(latest, 'ebitda')} previousValue={v(prior, 'ebitda')}
          change={prior && v(latest, 'ebitda') !== null && v(prior, 'ebitda') !== null ? v(latest, 'ebitda')! - v(prior, 'ebitda')! : null} changePct={growth('ebitda', data.indexOf(latest))}
          sparkline={series('ebitda')} sparklineLabels={labels} comparativeLabel={prior ? `vs ${prior.label}` : undefined} formula="Earnings before interest, tax, depreciation and amortisation" accentTheme="emerald" />
        <FinancialKpiCard id="vb-margin" title="EBITDA margin" icon={Scale} unit="%" value={v(latest, 'ebitda_margin')} previousValue={v(prior, 'ebitda_margin')}
          change={prior && v(latest, 'ebitda_margin') !== null && v(prior, 'ebitda_margin') !== null ? v(latest, 'ebitda_margin')! - v(prior, 'ebitda_margin')! : null}
          sparkline={series('ebitda_margin')} sparklineLabels={labels} comparativeLabel={prior ? `vs ${prior.label}` : undefined} formula="EBITDA ÷ revenue × 100" accentTheme="purple" />
        <FinancialKpiCard id="vb-netdebt" title={`Net debt, ${formatDate(latest.end, user.locale)}`} icon={Database} currency={currency} value={v(latest, 'net_debt')} previousValue={v(prior, 'net_debt')}
          change={prior && v(latest, 'net_debt') !== null && v(prior, 'net_debt') !== null ? v(latest, 'net_debt')! - v(prior, 'net_debt')! : null}
          sparkline={series('net_debt')} sparklineLabels={labels} comparativeLabel={prior ? `vs ${prior.label}` : undefined} formula="Total debt − cash and equivalents" isLowerBetter negativeLabel="Net cash: cash exceeds borrowings" accentTheme="amber" />
      </div>

      {open && (
        <div className="grid gap-4 2xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
          <Card title="Five-year performance">
            <div className="p-4">
              <Chart labels={labels} height={300} title={`${entity.name} revenue, EBITDA and profit after tax`}
                summary={`Revenue, EBITDA and profit after tax by financial year, ${labels[0]} to ${labels[labels.length - 1]}.`}
                format={(n) => compactAmount(n, { currency, locale: user.locale, digits: 1 })}
                series={[
                  { name: 'Revenue', type: 'bar', color: SERIES_COLORS[0], values: series('net_revenue') },
                  { name: 'EBITDA', type: 'bar', color: SERIES_COLORS[1], values: series('ebitda') },
                  { name: 'Profit after tax', type: 'line', color: CHART_TOKENS.positiveFill, values: series('net_income') },
                ]}
                tooltipValue={(s, i) => headlineAmount(series(['net_revenue', 'ebitda', 'net_income'][s])[i], { currency, locale: user.locale, accounting: true })} />
            </div>
          </Card>
          <Card title="Valuation readiness" actions={<Link href="/administration/entities" className="text-[13px] text-accent hover:underline">Company settings</Link>}>
            <div className="space-y-3 p-4 text-[13px]">
              <p className="text-ink-2">What a market-based valuation needs beyond the ledger. Each figure is worked out by the metric engine once its inputs are set.</p>
              {readiness.isPending ? <Skeleton rows={4} /> : (
                <ul className="divide-y divide-line">
                  {ready.map((m: any) => (
                    <li key={m.metric} className="flex items-center justify-between gap-3 py-2">
                      <span className="flex items-center gap-2"><BadgeCheck size={15} className="text-positive" aria-hidden />{READINESS.find((r) => r.metric === m.metric)?.label ?? m.name}</span>
                      <span className="tabular font-medium">{m.unit === 'PERCENT' ? pct(Number(m.value)) : m.unit === 'TIMES' ? times(Number(m.value)) : fmt(Number(m.value))}</span>
                    </li>
                  ))}
                  {missing.map((m: any) => (
                    <li key={m.metric} className="py-2">
                      <span className="flex items-center gap-2 font-medium"><AlertCircle size={15} className="text-warning" aria-hidden />{READINESS.find((r) => r.metric === m.metric)?.label ?? m.name}</span>
                      <span className="block ps-6 text-[12px] text-ink-2">{m.explanation?.recommended_action ?? 'Not available for this period.'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      )}

      {open && (
        <Card title="Historical financials" actions={<span className="text-[12px] text-ink-2">{currency}, financial years {startMonth === 4 ? 'April to March' : ''}</span>}>
          <div className="overflow-x-auto">
            <table className="fin-table text-[13px]">
              <thead>
                <tr>
                  <th className="min-w-52">Line</th>
                  {data.map((y) => <th key={y.end} className="num whitespace-nowrap">{y.label}{y.partial && <span className="block text-[11px] font-normal text-ink-3">to {periodLabel(y.end)}</span>}</th>)}
                  <th className="num whitespace-nowrap" title="Compound annual growth rate across the full years shown">CAGR</th>
                </tr>
              </thead>
              {sections.map((s) => (
                <tbody key={s.title}>
                  <tr><td colSpan={data.length + 2} className="bg-subtle/60 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-2">{s.title}</td></tr>
                  {s.rows.map((r) => (
                    <tr key={r.label} title={r.title}>
                      <td className={r.sub ? 'ps-6 text-ink-2' : r.strong ? 'font-semibold' : ''}>{r.label}</td>
                      {data.map((y, i) => <td key={y.end} className={`num tabular whitespace-nowrap ${r.sub ? 'text-ink-2' : r.strong ? 'font-semibold' : ''}`}>{y.current ? r.get(y, i) : '—'}</td>)}
                      <td className="num tabular text-ink-2">{r.cagr ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </Card>
      )}
    </section>
  );
}
