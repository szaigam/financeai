'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Calculator, GitBranch, History } from 'lucide-react';
import Link from 'next/link';
import { Drawer } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';
import { NOT_AVAILABLE, useFinancialFormat } from '@/lib/financial-format';
import { DataSourceBadge, ratioSource } from './data-source-badge';

/** A ratio row as the ratio report returns it (`/analysis/ratios`). */
export interface TracedRatio {
  ratio_key: string; formula_id?: string | null; label: string; formula: string; unit_code: string; suffix?: string;
  value: string | null; comparative: string | null; change: string | null; value_closing?: string | null; value_average?: string | null;
  numerator: string | null; denominator: string | null; averaged: boolean; status: string; reason: string | null;
  source_basis?: string | null; lower_is_better?: boolean; category_code?: string;
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-4 border-b border-line/70 py-1.5 last:border-0">
    <dt className="text-ink-2">{label}</dt>
    <dd className="text-end font-medium tabular">{children}</dd>
  </div>
);

const Section = ({ icon: Icon, title, children }: { icon: typeof Calculator; title: string; children: React.ReactNode }) => (
  <section className="space-y-2">
    <h3 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-2"><Icon size={13} aria-hidden />{title}</h3>
    {children}
  </section>
);

/**
 * Where a ratio comes from: the engine's result on each basis, the formula and the inputs it used, and, when the ratio
 * is in the formula registry, the registry's definition and version, what it depends on and feeds, and the latest
 * recorded calculation. Everything shown comes from the API; nothing here is calculated.
 */
export function CalculationTraceDrawer({ ratio, currentLabel, comparativeLabel, onClose }: {
  ratio: TracedRatio; currentLabel: string; comparativeLabel: string; onClose: () => void;
}) {
  const { entity, period, user } = useWorkspace();
  const f = useFinancialFormat();
  const trace = useQuery<any>({
    queryKey: ['formula-trace', ratio.formula_id, entity.id, period?.id],
    enabled: Boolean(ratio.formula_id),
    queryFn: ({ signal }) => api(`/formulas/${ratio.formula_id}/trace?entityId=${entity.id}${period ? `&periodId=${period.id}` : ''}`, { signal }),
    retry: false,
  });
  const show = (v: string | null | undefined) => f.unit(v, ratio.unit_code);
  const source = ratioSource(ratio);
  const def = trace.data?.formula;
  const latest = trace.data?.latest;

  return (
    <Drawer title={<span className="flex items-center gap-2">{ratio.label}<DataSourceBadge type={source} title={ratio.reason ?? undefined} /></span>} onClose={onClose}>
      <div className="space-y-6 text-[13px]">
        <dl className="grid grid-cols-3 gap-3 rounded-[10px] border border-line p-3">
          <div><dt className="text-[11px] text-ink-2">{currentLabel}</dt><dd className="mt-1 text-[18px] font-semibold tabular">{show(ratio.value)}</dd></div>
          <div><dt className="text-[11px] text-ink-2">{comparativeLabel}</dt><dd className="mt-1 text-[18px] font-semibold tabular text-ink-2">{show(ratio.comparative)}</dd></div>
          <div><dt className="text-[11px] text-ink-2">Change</dt><dd className="mt-1 text-[18px] font-semibold tabular">{ratio.change === null ? NOT_AVAILABLE : f.unit(ratio.change, ratio.unit_code)}</dd></div>
        </dl>
        {ratio.reason && <p role="note" className="rounded-[10px] bg-warning-soft p-3 text-warning">{ratio.reason}</p>}

        <Section icon={Calculator} title="Calculation">
          <p className="rounded-[10px] bg-canvas p-3 font-mono text-[12px]">{ratio.formula}</p>
          <dl>
            <Row label="Numerator">{ratio.numerator === null ? 'Not used: this ratio is composed of others' : f.amount(ratio.numerator, { scaled: false })}</Row>
            <Row label="Denominator">{ratio.denominator === null ? 'Not used: this ratio is composed of others' : f.amount(ratio.denominator, { scaled: false })}</Row>
            <Row label="Basis used">{ratio.averaged ? 'Average of opening and closing balances' : 'Closing balances, or flows for the range'}</Row>
            <Row label="On closing balances">{show(ratio.value_closing)}</Row>
            <Row label="On average balances">{ratio.value_average ? show(ratio.value_average) : <span className="font-normal text-ink-2">Not applicable: no opening balance, or no balance-sheet input</span>}</Row>
            {ratio.source_basis && <Row label="Input source">{ratio.source_basis.replaceAll('_', ' ').toLowerCase()}</Row>}
          </dl>
        </Section>

        <Section icon={GitBranch} title="Formula registry">
          {!ratio.formula_id ? (
            <p className="text-ink-2">This ratio is not in the formula registry yet, so the engine's formula above is its only definition.</p>
          ) : trace.isPending ? (
            <p className="text-ink-2">Loading the registry entry…</p>
          ) : trace.error ? (
            <p className="text-ink-2">The registry entry could not be read: {(trace.error as Error).message}</p>
          ) : (
            <>
              <dl>
                <Row label="Formula">{def.formula_id}, version {def.formula_version}</Row>
                <Row label="Name">{def.name}</Row>
                <Row label="Basis">{def.basis_mode?.toLowerCase()}</Row>
                <Row label="If an input is missing">{def.missing_input_policy?.replaceAll('_', ' ').toLowerCase()}</Row>
                <Row label="If the denominator is zero">{def.zero_denominator_policy?.replaceAll('_', ' ').toLowerCase()}</Row>
              </dl>
              <p className="rounded-[10px] bg-canvas p-3 font-mono text-[12px]">{def.formula_expression}</p>
              {def.conflict_note && <p className="text-[12px] text-warning">Note: {def.conflict_note}</p>}
              <div className="flex flex-wrap items-center gap-2" aria-label="Dependencies">
                <Chips ids={trace.data.upstream} empty="No inputs from other formulas" />
                <ArrowRight size={14} className="text-ink-3" aria-hidden />
                <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">{def.formula_id}</span>
                <ArrowRight size={14} className="text-ink-3" aria-hidden />
                <Chips ids={trace.data.downstream} empty="Feeds no other formula" />
              </div>
            </>
          )}
        </Section>

        {ratio.formula_id && !trace.isPending && !trace.error && (
          <Section icon={History} title="Recorded calculations">
            {!latest ? (
              <p className="text-ink-2">No calculation run has been recorded for {entity.name}{period ? ` in ${period.name}` : ''} yet. The figures above are calculated live from posted journals.</p>
            ) : (
              <dl>
                <Row label="Latest result">{latest.result_value ?? latest.result_text ?? NOT_AVAILABLE} ({latest.status?.toLowerCase()})</Row>
                <Row label="Calculated">{formatDate(latest.calculated_at, user.locale, user.timeZone)}</Row>
                <Row label="Period">{latest.period_name}</Row>
                <Row label="Formula version">{latest.formula_version}</Row>
                {latest.missing_dependencies?.length > 0 && <Row label="Missing inputs">{latest.missing_dependencies.join(', ')}</Row>}
              </dl>
            )}
          </Section>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Link href="/accounts/statements" className="btn justify-between">Financial statements <ArrowRight size={13} aria-hidden /></Link>
          <Link href="/accounts/trial-balance" className="btn justify-between">Trial balance <ArrowRight size={13} aria-hidden /></Link>
        </div>
      </div>
    </Drawer>
  );
}

function Chips({ ids, empty }: { ids: unknown[]; empty: string }) {
  const list = (ids ?? []).map((x: any) => (typeof x === 'string' ? x : x?.formula_id ?? x?.id)).filter(Boolean);
  if (!list.length) return <span className="text-[12px] text-ink-2">{empty}</span>;
  return <span className="flex flex-wrap gap-1">{list.map((id: string) => <span key={id} className="rounded-full bg-subtle px-2 py-0.5 font-mono text-[11px]">{id}</span>)}</span>;
}
