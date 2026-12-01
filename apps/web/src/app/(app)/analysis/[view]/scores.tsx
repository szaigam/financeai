'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, Check, Gauge, Minus, ScanSearch, ShieldCheck, Sprout, TrendingUp, X } from 'lucide-react';
import { useState } from 'react';
import { Panel, Segmented } from '@/components/finance';
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** Scores arrive from the engine as exact decimal strings; null means the score cannot be given, and `missing` says why. */
interface Component {
  key: string; label: string; formula: string; unit_code: string; coefficient: string | null; value: string | null; contribution?: string | null;
  point?: number | null; prior_value?: string | null; prior_reason?: string | null; years?: number | null;
  inputs: { label: string; value: string | null }[]; status: string; reason: string | null; basis: string | null;
}
interface Zone { code: string; label: string; lower_bound: string | null; lower_inclusive: boolean; tone: string; description: string }
interface Score {
  code: string; family: string; label: string; method: string; intercept: string; applicability: string; source: string; primary: boolean;
  status: string; value: string | null; zone: Omit<Zone, 'lower_bound' | 'lower_inclusive'> | null; zones: Zone[]; components: Component[];
  missing: string[]; points?: number; tested?: number; possible?: number;
}

const TONE: Record<string, string> = {
  positive: 'bg-positive-soft text-positive', warning: 'bg-warning-soft text-warning', negative: 'bg-negative-soft text-negative',
};
const unit = (u: string) => (u === 'PERCENT' ? '%' : '');
const figure = (v: string | null | undefined, u = 'TIMES') => (v === null || v === undefined ? 'n/a' : `${v}${unit(u)}`);
const signed = (v: string) => (v.startsWith('-') ? `− ${v.slice(1)}` : `+ ${v}`);

function ZoneBadge({ score }: { score: Score }) {
  if (!score.zone) return <span className="rounded-full bg-subtle px-2.5 py-0.5 text-[12px] font-medium text-ink-2">{score.value === null ? 'Incomplete' : 'No zone'}</span>;
  return <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${TONE[score.zone.tone]}`}>{score.zone.label}</span>;
}

/** The published cut-offs in order, with the zone the score falls in marked. */
function ZoneScale({ score }: { score: Score }) {
  if (!score.zones.length) return null;
  const sorted = [...score.zones].sort((a, b) => (a.lower_bound === null ? -1 : b.lower_bound === null ? 1 : Number(a.lower_bound) - Number(b.lower_bound)));
  return (
    <ol className="mt-3 grid gap-1" style={{ gridTemplateColumns: `repeat(${sorted.length}, minmax(0, 1fr))` }} aria-label="Zones">
      {sorted.map((z, i) => {
        const next = sorted[i + 1];
        const range = z.lower_bound === null ? `${next ? (next.lower_inclusive ? 'below ' : 'up to ') + next.lower_bound : 'all'}`
          : next ? `${z.lower_bound} to ${next.lower_bound}` : `${z.lower_inclusive ? 'from' : 'above'} ${z.lower_bound}`;
        const here = score.zone?.code === z.code;
        return (
          <li key={z.code} title={z.description} aria-current={here ? 'true' : undefined}
            className={`rounded-[8px] border px-2 py-1.5 text-[12px] ${here ? `${TONE[z.tone]} border-transparent font-semibold` : 'border-line text-ink-2'}`}>
            <span className="block">{z.label}</span><span className="block tabular">{range}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Missing({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="mt-3 rounded-[10px] border border-warning/30 bg-warning-soft p-3 text-[13px]">
      <p className="flex items-center gap-1.5 font-semibold text-warning"><AlertTriangle size={15} aria-hidden /> Needed before this can be given</p>
      <ul className="mt-1 list-disc space-y-0.5 ps-5 text-ink">{items.map((m) => <li key={m}>{m}</li>)}</ul>
    </div>
  );
}

function About({ score }: { score: Score }) {
  return (
    <details className="mt-3 text-[12px] text-ink-2">
      <summary className="cursor-pointer select-none font-medium text-ink">When this applies, and its source</summary>
      <p className="mt-1.5">{score.applicability}</p>
      <p className="mt-1.5 flex gap-1.5"><BookOpen size={13} className="mt-0.5 shrink-0" aria-hidden />{score.source}</p>
    </details>
  );
}

function Inputs({ c }: { c: Component }) {
  const { user } = useWorkspace();
  if (c.status !== 'AVAILABLE') return <p className="mt-0.5 text-[12px] text-warning">{c.reason}</p>;
  // Amounts read with grouping and two decimals; small figures (ratios, counts) keep up to four.
  const show = (v: string | null) => {
    if (v === null) return 'n/a';
    const n = Number(v);
    if (!Number.isFinite(n)) return v;
    return n.toLocaleString(user.locale, { maximumFractionDigits: Math.abs(n) >= 1000 ? 2 : 4, minimumFractionDigits: Math.abs(n) >= 1000 ? 2 : 0 });
  };
  return (
    <>
      {c.inputs.length > 0 && <p className="mt-0.5 text-[12px] text-ink-2">{c.inputs.map((i) => `${i.label} ${show(i.value)}`).join(' · ')}</p>}
      {c.basis && <p className="mt-0.5 text-[12px] italic text-ink-3">{c.basis}</p>}
    </>
  );
}

/** Linear models: each ratio, its published coefficient and what it adds to the score. */
function LinearTable({ score }: { score: Score }) {
  const hasIntercept = Number(score.intercept) !== 0;
  return (
    <div className="overflow-auto">
      <table className="fin-table">
        <thead><tr><th>Component</th><th className="num">Value</th><th className="num">Coefficient</th><th className="num">Adds</th></tr></thead>
        <tbody>
          {hasIntercept && <tr><td>Constant</td><td className="num">—</td><td className="num">—</td><td className="num tabular">{score.intercept}</td></tr>}
          {score.components.map((c) => (
            <tr key={c.key}>
              <td><span className="font-medium">{c.label}</span><span className="block text-[12px] text-ink-2">{c.formula}</span><Inputs c={c} /></td>
              <td className="num">{figure(c.value, c.unit_code)}</td>
              <td className="num">{c.coefficient === null ? '—' : signed(c.coefficient)}</td>
              <td className="num">{c.contribution ?? 'n/a'}</td>
            </tr>
          ))}
          <tr className="font-semibold"><td>Score</td><td className="num" /><td className="num" /><td className="num">{score.value ?? 'n/a'}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function SignalList({ score }: { score: Score }) {
  return (
    <ul className="divide-y divide-line">
      {score.components.map((c) => {
        const Icon = c.point === 1 ? Check : c.point === 0 ? X : Minus;
        const tone = c.point === 1 ? 'bg-positive-soft text-positive' : c.point === 0 ? 'bg-negative-soft text-negative' : 'bg-subtle text-ink-3';
        return (
          <li key={c.key} className="flex gap-3 py-2 text-[13px]">
            <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${tone}`} aria-label={c.point === 1 ? '1 point' : c.point === 0 ? 'No point' : 'Not tested'}><Icon size={14} aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{c.label}</span><span className="tabular">{figure(c.value, c.unit_code)}</span></div>
              <p className="text-[12px] text-ink-2">{c.formula}</p>
              <Inputs c={c} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Headline({ score, caption }: { score: Score; caption?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[13px] text-ink-2">{caption ?? score.label}</p>
        <p className="text-[30px] font-semibold leading-tight tabular">{score.value ?? 'Not available'}</p>
      </div>
      <ZoneBadge score={score} />
    </div>
  );
}

function Altman({ scores, data, profile, setProfile }: { scores: Score[]; data: any; profile: string; setProfile: (p: string) => void }) {
  const primary = scores.find((s) => s.primary) ?? scores[0];
  const others = scores.filter((s) => s !== primary);
  if (!primary) return null;
  return (
    <Panel title="Distress risk · Altman Z" icon={ShieldCheck}
      info="Altman's discriminant models of the risk of failure. The variant follows the company profile; the others are shown for reference."
      actions={data.profiles.length > 1 && <Segmented label="Company profile" value={profile} onChange={setProfile} options={data.profiles.map((p: any) => ({ id: p.code, label: p.label, hint: p.description }))} />}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <div>
          <Headline score={primary} />
          <p className="mt-2 text-[12px] text-ink-2">
            <span className="font-medium text-ink">Variant used: {primary.label}.</span> {data.profile?.description}
          </p>
          <ZoneScale score={primary} />
          <Missing items={primary.missing} />
          <About score={primary} />
        </div>
        <LinearTable score={primary} />
      </div>
      {others.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-ink-3">Other variants</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {others.map((s) => (
              <details key={s.code} className="rounded-[10px] border border-line p-3">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium">{s.label}</span>
                  <span className="flex items-center gap-2"><span className="tabular font-semibold">{s.value ?? 'n/a'}</span><ZoneBadge score={s} /></span>
                </summary>
                <div className="mt-3"><LinearTable score={s} /><Missing items={s.missing} /><About score={s} /></div>
              </details>
            ))}
          </div>
        </div>
      )}
    </Panel>
  );
}

function Piotroski({ score }: { score: Score }) {
  return (
    <Panel title="Fundamental strength · Piotroski F" icon={Gauge} info="Nine pass or fail tests on this year against last year. Each pass scores one point.">
      <Headline score={score} caption={`${score.points ?? 0} of ${score.tested ?? 0} tested signals pass${score.tested !== score.possible ? ` (${score.possible} needed for a score)` : ''}`} />
      <ZoneScale score={score} />
      <Missing items={score.missing} />
      <div className="mt-3"><SignalList score={score} /></div>
      <About score={score} />
    </Panel>
  );
}

function Beneish({ score }: { score: Score }) {
  return (
    <Panel title="Earnings manipulation · Beneish M" icon={ScanSearch} info="Eight indices comparing this year with last year. A score above the cut-off is a reason to look closer, not evidence.">
      <Headline score={score} />
      <ZoneScale score={score} />
      <Missing items={score.missing} />
      <div className="mt-3"><LinearTable score={score} /></div>
      <About score={score} />
    </Panel>
  );
}

function Indicators({ score, icon, title, prior }: { score: Score; icon: typeof Gauge; title: string; prior: string }) {
  return (
    <Panel title={title} icon={icon}>
      <table className="fin-table">
        <thead><tr><th>Measure</th><th className="num">This year</th>{prior && <th className="num">{prior}</th>}</tr></thead>
        <tbody>
          {score.components.map((c) => (
            <tr key={c.key}>
              <td><span className="font-medium">{c.label}</span><span className="block text-[12px] text-ink-2">{c.formula}</span><Inputs c={c} /></td>
              <td className="num">{figure(c.value, c.unit_code)}{c.years ? <span className="block text-[11px] text-ink-3">over {c.years} {c.years === 1 ? 'year' : 'years'}</span> : null}</td>
              {prior && <td className="num" title={c.prior_reason ?? undefined}>{figure(c.prior_value, c.unit_code)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <Missing items={score.missing} />
      <About score={score} />
    </Panel>
  );
}

export function Scores() {
  const { entity, period } = useWorkspace();
  const [profile, setProfile] = useState('');
  const [convention, setConvention] = useState<'entity' | 'strict' | 'workbook'>('entity');
  const query = useQuery<any>({
    queryKey: ['analysis', 'scores', entity.id, period?.id, profile, convention], enabled: Boolean(period),
    queryFn: ({ signal }) => api(`/analysis/scores?entityId=${entity.id}&periodId=${period!.id}${profile ? `&profile=${profile}` : ''}${convention === 'entity' ? '' : `&convention=${convention}`}`, { signal }),
  });
  if (!period) return <Card><EmptyState title="Choose a period" /></Card>;
  if (query.error) return <Card><ErrorState error={query.error} onRetry={() => query.refetch()} /></Card>;
  if (!query.data) return <Card><Skeleton rows={10} /></Card>;
  const d = query.data;
  const all: Score[] = d.scores;
  const family = (f: string) => all.filter((s) => s.family === f);
  const prior = d.years[1];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-surface px-4 py-2.5 text-[13px] text-ink-2">
        <p className="flex-1">
          These models are annual, so they read the <span className="font-medium text-ink">twelve months {d.current_range.from} to {d.current_range.to}</span>
          {prior && <> against the twelve months {prior.start} to {prior.end}{prior.full_year_of_postings ? '' : ', which the ledger does not fully cover'}</>}.
          {' '}{d.history_start ? `Postings start on ${d.history_start}.` : 'Nothing is posted yet.'} Active convention: <span className="font-semibold text-ink">{d.convention ?? 'strict'}</span>.
        </p>
        <label className="flex items-center gap-2 text-[12px]">
          <span className="font-medium text-ink-2">Convention:</span>
          <select className="field h-8 py-1 text-[12px]" value={convention} onChange={(e) => setConvention(e.target.value as 'entity' | 'strict' | 'workbook')}>
            <option value="entity">Entity Default ({d.convention ?? 'strict'})</option>
            <option value="strict">Strict (Opening TA / Full PPE &amp; OPEX)</option>
            <option value="workbook">Workbook Parity (Closing TA / Excl. Land &amp; R&amp;D)</option>
          </select>
        </label>
      </div>
      <Altman scores={family('ALTMAN')} data={d} profile={d.profile?.code ?? profile} setProfile={setProfile} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {family('PIOTROSKI').map((s) => <Piotroski key={s.code} score={s} />)}
        {family('BENEISH').map((s) => <Beneish key={s.code} score={s} />)}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {family('QUALITY').map((s) => <Indicators key={s.code} score={s} icon={Sprout} title={s.label} prior={prior ? `To ${prior.end}` : ''} />)}
        {family('GROWTH').map((s) => <Indicators key={s.code} score={s} icon={TrendingUp} title={s.label} prior="" />)}
      </div>
    </div>
  );
}
