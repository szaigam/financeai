'use client';

import { AlertTriangle, ArrowRight, Bot, CheckCircle2, ListChecks } from 'lucide-react';
import Link from 'next/link';
import { Panel } from '@/components/finance';
import { Money } from '@/components/ui';
import { useWorkspace } from '@/lib/context';

interface BusinessInsightsProps {
  /** Findings from the observation rules (observation_rules): each names the measure, both figures and the periods. */
  observations: any[];
  /** Operational counts: approvals waiting, unmatched bank lines, failed syncs, overdue tasks. */
  opsData?: any;
}

/**
 * What needs attention, from records rather than written here: findings produced by the observation rules held in the
 * database, and actions counted from approvals, bank lines, connections and tasks. Nothing is judged against a number
 * in this file, and a check that could not run is not reported as passed. Questions go to the AI Finance Assistant, which
 * answers from the ledger with sources.
 */
export function AiCopilotPanel({ observations, opsData }: BusinessInsightsProps) {
  const { entity, can } = useWorkspace();
  const actions: { text: string; href: string }[] = [];
  if (opsData) {
    const approvals = (Object.values(opsData.approvals || {}) as number[]).reduce((n, v) => n + Number(v || 0), 0);
    if (approvals) actions.push({ text: `${approvals} item${approvals === 1 ? '' : 's'} waiting for approval`, href: '/dashboard/tasks' });
    for (const b of (opsData.banks || []).filter((x: any) => x.unmatched)) actions.push({ text: `${b.unmatched} unmatched bank line${b.unmatched === 1 ? '' : 's'} in ${b.name}`, href: '/accounting/banking' });
    for (const c of (opsData.connections || []).filter((x: any) => x.last_error)) actions.push({ text: `The ${c.name} sync failed: ${c.last_error}`, href: `/integrations/${c.slug}?connection=${c.id}` });
    if (opsData.tasks?.overdue) actions.push({ text: `${opsData.tasks.overdue} overdue task${opsData.tasks.overdue === 1 ? '' : 's'}`, href: '/dashboard/tasks' });
  }
  const questions = [
    ['cfo', 'Summarise revenue, margins and cash for this period, citing the accounts.'],
    ['controller', 'Which accounts moved most against the previous period, and which journals caused it?'],
    ['fpa', 'Where are actual results furthest from budget this period?'],
    ['auditor', 'List journals posted without a second person\'s approval this period.'],
  ] as const;

  return (
    <Panel title="Business Insights" info="Findings from the observation rules and counts from approvals, banking, connections and tasks. Nothing on this panel is written by AI.">
      <div className="grid gap-4 lg:grid-cols-3">
        <section aria-label="Findings" className="lg:col-span-2">
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-2">Findings</p>
          {observations?.length ? (
            <ul className="space-y-2.5">
              {observations.map((o) => {
                const warn = o.severity === 'warning';
                return (
                  <li key={o.title} className="flex gap-2.5 text-[13px]">
                    <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${warn ? 'bg-negative-soft text-negative' : 'bg-positive-soft text-positive'}`}>
                      {warn ? <AlertTriangle size={13} aria-hidden /> : <CheckCircle2 size={13} aria-hidden />}
                    </span>
                    <span>
                      <span className="font-medium">{o.title}</span>
                      <span className="block text-[12px] text-ink-2 tabular"><Money value={o.current} /> against <Money value={o.previous} /> {entity.functional_currency}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-[13px] text-ink-2">No observation rule found a movement worth reporting for this period.</p>}
        </section>
        <section aria-label="Actions">
          <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-2"><ListChecks size={13} aria-hidden />Needs attention</p>
          {actions.length ? (
            <ul className="space-y-1.5 text-[13px]">
              {actions.slice(0, 6).map((a) => <li key={a.text}><Link className="text-accent hover:underline" href={a.href}>{a.text}</Link></li>)}
            </ul>
          ) : <p className="text-[13px] text-ink-2">Nothing is waiting: no approvals, unmatched bank lines, failed syncs or overdue tasks.</p>}
        </section>
      </div>
      {can('copilot.use') && (
        <div className="mt-4 rounded-control border border-line p-3">
          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><Bot size={14} className="text-accent" aria-hidden />Ask the AI Finance Assistant</p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {questions.map(([persona, q]) => (
              <li key={persona}>
                <Link href={`/intelligence/assistant?persona=${persona}`} title={q} className="flex items-start gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] text-ink hover:bg-subtle">
                  <ArrowRight size={13} className="mt-0.5 shrink-0 text-accent" aria-hidden />{q}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
