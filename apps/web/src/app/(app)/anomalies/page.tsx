'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, BookOpen, FileSearch, Flag, ListChecks, ShieldAlert, Sigma } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useMemo, useState } from 'react';
import { Chart, type ChartSeries } from '@/components/chart';
import { Takeaways } from '@/components/corporate/figures';
import { Metric, Panel, Segmented, useMoney } from '@/components/finance';
import { Card, Drawer, EmptyState, ErrorState, Field, FormError, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const TONE: Record<string, string> = {
  CLOSE: 'bg-positive-soft text-positive', ACCEPTABLE: 'bg-positive-soft text-positive', MARGINAL: 'bg-warning-soft text-warning', NONCONFORMITY: 'bg-negative-soft text-negative',
};
const STATUS_TONE: Record<string, string> = { OPEN: 'bg-subtle text-ink-2', INVESTIGATING: 'bg-warning-soft text-warning', CLEARED: 'bg-positive-soft text-positive', ESCALATED: 'bg-negative-soft text-negative' };

function Pill({ tone, children }: { tone?: string; children: React.ReactNode }) {
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ${tone ?? 'bg-subtle text-ink-2'}`}>{children}</span>;
}

/** The last twelve periods up to the selected one, so a first visit tests a year of postings. */
function defaultRange(periods: { start_date: string; end_date: string }[], current: { start_date: string; end_date: string } | null) {
  const sorted = [...periods].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const end = current ?? sorted.at(-1);
  if (!end) return { from: '', to: '' };
  const upTo = sorted.filter((p) => p.start_date <= end.start_date);
  return { from: (upTo.at(-12) ?? upTo[0] ?? end).start_date.slice(0, 10), to: end.end_date.slice(0, 10) };
}

function Anomalies() {
  const { entity, period, periods, user, can } = useWorkspace();
  const money = useMoney();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const fallback = defaultRange(periods, period);
  const from = params.get('from') ?? fallback.from;
  const to = params.get('to') ?? fallback.to;
  const test = params.get('test') ?? 'FIRST';
  const [sort, setSort] = useState<'score' | 'date'>('score');
  const [reviewing, setReviewing] = useState<any>(null);
  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    router.replace(`${path}?${next.toString()}`, { scroll: false });
  };
  const query = `entityId=${entity.id}&from=${from}&to=${to}`;
  const ready = Boolean(from && to && from <= to);
  const benford = useQuery<any>({ queryKey: ['anomalies-benford', query], enabled: ready, queryFn: () => api(`/anomalies/benford?${query}`) });
  const flagged = useQuery<any>({ queryKey: ['anomalies-journals', query], enabled: ready, queryFn: () => api(`/anomalies/journals?${query}`) });

  const b = benford.data;
  const f = flagged.data;
  const t = b?.tests.find((x: any) => x.code === test) ?? b?.tests[0];
  const first = b?.tests.find((x: any) => x.digits === 1);
  const rows = useMemo(() => {
    const list = [...(f?.journals ?? [])];
    return sort === 'score' ? list.sort((a, c) => c.score - a.score || a.journal_date.localeCompare(c.journal_date)) : list.sort((a, c) => a.journal_date.localeCompare(c.journal_date));
  }, [f, sort]);
  const ruleName = (code: string) => f?.rules.find((r: any) => r.code === code)?.name ?? code;
  const statusLabel = (code: string) => f?.statuses.find((s: any) => s.code === code)?.label ?? code;

  const labels = useMemo(() => (t ? t.rows.map((r: any) => String(r.digit)) : []), [t]);
  const series = useMemo<ChartSeries[]>(() => (t ? [
    { name: 'Observed', type: 'bar', values: t.rows.map((r: any) => (r.observed_pct === null ? null : Number(r.observed_pct))) },
    { name: 'Expected (Benford)', type: 'line', values: t.rows.map((r: any) => Number(r.expected_pct)) },
  ] : []), [t]);
  const pctFormat = useCallback((v: number) => `${v}%`, []);
  const tooltip = useCallback((s: number, i: number) => {
    const r = t?.rows[i];
    if (!r) return '';
    return s === 0 ? (r.observed_pct === null ? 'n/a' : `${r.observed_pct}% (${r.observed})`) : `${r.expected_pct}% (${r.expected})`;
  }, [t]);

  const insights = b && f ? [
    first ? first.conclusion : 'No Benford test is set up.',
    ...(first?.sufficient && first.significant_digits.length ? [`First digits ${first.significant_digits.join(', ')} differ from Benford's expectation by more than z ${b.z_critical}.`] : []),
    `${f.totals.flagged} of ${f.totals.tested} posted journals meet at least one review rule; ${f.totals.open_reviews} still need a review decision.`,
    ...f.rules.filter((r: any) => r.ran === false).map((r: any) => `${r.name}: ${r.note}`),
  ] : [];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-[12px] bg-accent-soft text-accent"><ShieldAlert size={24} aria-hidden /></span>
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight">Fraud &amp; Anomaly Detection</h1>
            <p className="text-[14px] text-ink-2">Statistical tests and review rules over posted journals. Each flag is an indicator to review, not a finding.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[12px] text-ink-2">From<input type="date" className="field mt-0.5 block" value={from} onChange={(e) => go({ from: e.target.value })} /></label>
          <label className="text-[12px] text-ink-2">To<input type="date" className="field mt-0.5 block" value={to} onChange={(e) => go({ to: e.target.value })} /></label>
        </div>
      </div>

      {!ready && <Card><EmptyState title="Choose a date range">Pick a start date on or before the end date.</EmptyState></Card>}
      {(benford.error || flagged.error) && <Card><ErrorState error={benford.error ?? flagged.error} onRetry={() => { benford.refetch(); flagged.refetch(); }} /></Card>}
      {ready && (!b || !f) && !benford.error && !flagged.error && <Card><Skeleton rows={8} /></Card>}

      {b && f && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Lines tested" icon={Sigma} tint="bg-accent-soft text-accent" value={String(first?.records ?? 0)} sub={`${first?.below_minimum ?? 0} below ${money.full(b.min_amount)}`}
              title="Posted line amounts at or above the minimum, reversal journals left out." />
            <Metric label="Benford MAD (first digit)" icon={BarChart3} tint="bg-[#f1ecfe] text-[#6d28d9]" value={first?.mad ?? 'n/a'}
              sub={first?.conformity ? first.conformity.label : first?.records ? 'Too few records' : 'No data'} />
            <Metric label="Flagged journals" icon={Flag} tint="bg-warning-soft text-warning" value={String(f.totals.flagged)} sub={`of ${f.totals.tested} posted`} />
            <Metric label="Open reviews" icon={ListChecks} tint="bg-negative-soft text-negative" value={String(f.totals.open_reviews)} />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
            <Panel title="Benford's Law" icon={BarChart3}
              info="Share of amounts by leading digit against log10(1 + 1/d). Bars are observed, the line is expected; both in percent of amounts tested."
              actions={<Segmented label="Benford test" value={t?.code ?? 'FIRST'} onChange={(v) => go({ test: v === 'FIRST' ? null : v })} options={b.tests.map((x: any) => ({ id: x.code, label: x.label }))} />}>
              {t && t.records ? (
                <>
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
                    {t.conformity ? <Pill tone={TONE[t.conformity.code]}>{t.conformity.label}</Pill> : <Pill>Too few records for a conclusion</Pill>}
                    <span className="text-ink-2">MAD {t.mad} · χ² {t.chi_square} (critical {t.chi_square_critical} at {t.degrees_of_freedom} df{t.chi_square_exceeds ? ', exceeded' : ''}) · {t.records} amounts</span>
                  </div>
                  <Chart labels={labels} series={series} format={pctFormat} tooltipValue={tooltip} height={t.digits === 1 ? 240 : 280}
                    summary={`${t.label}: observed against expected share by digit. ${t.conclusion}`} />
                </>
              ) : <EmptyState title="Nothing to test">No posted amounts at or above {money.full(b.min_amount)} in this range.</EmptyState>}
            </Panel>
            <Takeaways items={insights} />
          </div>

          {t && t.records > 0 && (
            <Panel title={`${t.label}: per-digit results`} icon={Sigma} info={`z uses Nigrini's continuity correction 1/(2N). Digits above z ${b.z_critical} are highlighted.`}>
              <div className="max-h-[420px] overflow-auto">
                <table className="fin-table text-[13px]">
                  <thead><tr><th>Digit</th><th className="num">Observed</th><th className="num">Expected</th><th className="num">Observed %</th><th className="num">Expected %</th><th className="num">Difference</th><th className="num">z</th></tr></thead>
                  <tbody>{t.rows.map((r: any) => (
                    <tr key={r.digit} className={r.significant ? 'bg-warning-soft' : undefined}>
                      <td className="font-medium tabular">{r.digit}</td><td className="num tabular">{r.observed}</td><td className="num tabular">{r.expected}</td>
                      <td className="num tabular">{r.observed_pct ?? 'n/a'}%</td><td className="num tabular">{r.expected_pct}%</td>
                      <td className="num tabular">{r.difference_pct === null ? 'n/a' : `${r.difference_pct.startsWith('-') ? '' : '+'}${r.difference_pct} pp`}</td>
                      <td className={`num tabular ${r.significant ? 'font-semibold text-warning' : ''}`}>{r.z ?? 'n/a'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </Panel>
          )}

          <Panel title={`Flagged Journals (${rows.length})`} icon={FileSearch}
            info={`Score is the sum of the weights of the rules a journal meets, at most ${f.totals.max_score}.`}
            actions={<Segmented label="Sort" value={sort} onChange={setSort} options={[{ id: 'score', label: 'By score' }, { id: 'date', label: 'By date' }]} />}>
            {rows.length ? (
              <div className="overflow-x-auto">
                <table className="fin-table text-[13px]">
                  <thead><tr><th>Journal</th><th>Date</th><th className="num">Amount</th><th className="num">Score</th><th>Indicators</th><th>Review</th><th /></tr></thead>
                  <tbody>{rows.map((j: any) => (
                    <tr key={j.id}>
                      <td><Link className="tabular text-accent hover:underline" href={`/accounts/journals/${j.id}`}>{j.number ?? 'Unnumbered'}</Link><span className="block max-w-56 truncate text-[12px] text-ink-2" title={j.narration}>{j.narration}</span></td>
                      <td className="tabular whitespace-nowrap">{formatDate(j.journal_date, user.locale)}</td>
                      <td className="num tabular">{money.full(j.total)}</td>
                      <td className="num tabular font-semibold">{j.score}</td>
                      <td><ul className="space-y-1">{j.flags.map((x: any) => (
                        <li key={x.rule}><span className="font-medium">{ruleName(x.rule)}</span><span className="block text-[12px] text-ink-2">{x.reasons.join(' ')}</span></li>
                      ))}</ul></td>
                      <td><Pill tone={STATUS_TONE[j.review.status_code]}>{statusLabel(j.review.status_code)}</Pill>
                        {j.review.new_rules_since_review.length > 0 && <span className="block text-[12px] text-warning">New since review</span>}</td>
                      <td><button className="text-[13px] text-accent hover:underline" onClick={() => setReviewing(j)}>{can('risk.manage') ? 'Review' : 'Details'}</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <EmptyState title="No journal meets a review rule">{f.totals.tested} posted journals were tested in this range.</EmptyState>}
          </Panel>

          <Panel title="Method" icon={BookOpen}>
            <div className="space-y-2 text-[13px] text-ink-2">
              <p>
                Benford: the leading digit of each posted line amount at or above {money.full(b.min_amount)} (functional currency, one side per line, reversal journals left out) is compared with
                the expected share log10(1 + 1/d). Per-digit z = (|p − p₀| − 1/(2N)) / √(p₀(1 − p₀)/N), with the correction used only when smaller than |p − p₀|.
                Chi-square sums (O − E)²/E. Conformity follows Nigrini&apos;s mean absolute deviation bands (Forensic Analytics, 2nd ed.); below {b.min_records} amounts no conclusion is drawn.
              </p>
              <p>Review rules run over posted journals dated in the range, each against its parameters below. A journal&apos;s score adds each rule&apos;s weight once.</p>
              <table className="fin-table text-[13px]">
                <thead><tr><th>Rule</th><th className="num">Weight</th><th>Parameters</th><th className="num">Flagged</th></tr></thead>
                <tbody>{f.rules.map((r: any) => (
                  <tr key={r.code}><td><span className="font-medium text-ink">{r.name}</span><span className="block text-[12px]">{r.description}</span>{r.note && <span className="block text-[12px] text-warning">{r.note}</span>}</td>
                    <td className="num tabular">{r.weight}</td>
                    <td>{r.params.map((p: any) => <span key={p.key} className="block text-[12px]" title={p.description}>{p.description}: <b className="tabular">{p.value}</b></span>)}</td>
                    <td className="num tabular">{r.ran === false ? 'Not run' : r.hits}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}
      {period?.id && <StatementMovementsSection entityId={entity.id} periodId={period.id} />}
      {reviewing && f && <Review journal={reviewing} statuses={f.statuses} ruleName={ruleName} manage={can('risk.manage')} onClose={() => setReviewing(null)} />}
    </>
  );
}

function StatementMovementsSection({ entityId, periodId }: { entityId: string; periodId: string }) {
  const q = useQuery<any>({
    queryKey: ['anomalies-statement-movements', entityId, periodId],
    queryFn: () => api(`/anomalies/statement-movements?entityId=${entityId}&periodId=${periodId}`),
  });
  const d = q.data;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!d) return <Skeleton rows={4} />;
  return (
    <div className="mt-4">
      <Panel title="YoY Statement Movements & Consistency Checks" icon={Sigma}>
        <div className="space-y-4 text-[13px]">
          <div className="flex flex-wrap items-center gap-3 text-ink-2">
            <span>Period: <strong className="text-ink">{d.period}</strong></span>
            <span>Currency: <strong className="text-ink">{d.currency}</strong></span>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[12px] font-medium text-amber-800 border border-amber-200">
              Flagged fluctuations: {d.flagged_count ?? 0}
            </span>
          </div>
          {Array.isArray(d.consistency_checks) && d.consistency_checks.length > 0 && (
            <div className="grid gap-3 md:grid-cols-3">
              {d.consistency_checks.map((c: any, idx: number) => (
                <div key={c.key ?? idx} className="rounded-xl border border-line bg-subtle/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{c.label ?? c.key}</span>
                    <Pill tone={c.status === 'OK' ? 'bg-positive-soft text-positive' : 'bg-warning-soft text-warning'}>
                      {c.status}
                    </Pill>
                  </div>
                  {(c.detail ?? c.message) && <p className="mt-1 text-[12px] text-ink-2">{c.detail ?? c.message}</p>}
                  {(c.variance !== undefined || c.difference !== undefined) && (
                    <p className="mt-1 font-mono text-[12px] text-ink">Variance: {c.variance ?? c.difference}</p>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="overflow-auto">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Statement Line</th>
                  <th>Statement</th>
                  <th className="num">Prior</th>
                  <th className="num">Current</th>
                  <th className="num">Change</th>
                  <th className="num">Change %</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(d.movements ?? []).map((m: any) => (
                  <tr key={m.key}>
                    <td className="font-medium text-ink">{m.label ?? m.key}</td>
                    <td className="text-ink-2">{m.statement}</td>
                    <td className="num font-mono">{m.prior}</td>
                    <td className="num font-mono">{m.current}</td>
                    <td className="num font-mono">{m.change ?? m.diff ?? '—'}</td>
                    <td className="num font-mono">{m.pct_change !== null && m.pct_change !== undefined ? `${Number(m.pct_change).toFixed(2)}%` : '—'}</td>
                    <td>
                      <Pill tone={m.status === 'Investigate' ? 'bg-warning-soft text-warning' : 'bg-positive-soft text-positive'}>
                        {m.status}
                      </Pill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Panel>
    </div>
  );
}

function Review({ journal, statuses, ruleName, manage, onClose }: { journal: any; statuses: any[]; ruleName: (c: string) => string; manage: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const { user } = useWorkspace();
  const money = useMoney();
  const [statusCode, setStatus] = useState<string>(journal.review.status_code);
  const [note, setNote] = useState<string>(journal.review.note ?? '');
  const needsNote = statuses.find((s) => s.code === statusCode)?.requires_note;
  const save = useMutation({
    mutationFn: () => api(`/anomalies/reviews/${journal.id}`, { method: 'PATCH', body: { statusCode, note: note || null } }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ['anomalies-journals'] }); onClose(); },
  });
  return (
    <Drawer title={`Review ${journal.number ?? 'journal'}`} onClose={onClose}>
      <div className="space-y-3 text-[13px]">
        <p><Link className="text-accent hover:underline" href={`/accounts/journals/${journal.id}`}>Open the journal</Link> · {formatDate(journal.journal_date, user.locale)} · {money.full(journal.total)} · prepared by {journal.created_by_name ?? 'unknown'}</p>
        <p className="text-ink-2">{journal.narration}</p>
        <ul className="space-y-2 rounded-[10px] border border-line p-3">{journal.flags.map((x: any) => (
          <li key={x.rule}><span className="font-medium">{ruleName(x.rule)}</span> <span className="text-ink-2">(+{x.weight})</span>{x.reasons.map((r: string) => <span key={r} className="block text-ink-2">{r}</span>)}</li>
        ))}</ul>
        {journal.review.reviewed_at && <p className="text-ink-2">Last reviewed {formatDate(journal.review.reviewed_at, user.locale)} by {journal.review.reviewed_by_name}.</p>}
        {journal.review.new_rules_since_review.length > 0 && <p className="text-warning">Flagged since that review by: {journal.review.new_rules_since_review.map(ruleName).join(', ')}.</p>}
        {manage ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Field label="Status"><select className="field w-full" value={statusCode} onChange={(e) => setStatus(e.target.value)}>{statuses.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}</select></Field>
            <Field label={needsNote ? 'Note' : 'Note (optional)'} hint="What was checked and what it showed."><textarea required={needsNote} maxLength={1000} className="field min-h-24 w-full" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <FormError error={save.error} />
            <button className="btn btn-primary" disabled={save.isPending}>Save review</button>
          </form>
        ) : journal.review.note && <p>Note: {journal.review.note}</p>}
      </div>
    </Drawer>
  );
}

export default function AnomaliesPage() {
  return <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><Anomalies /></Suspense>;
}
