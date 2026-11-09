'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Card, EmptyState, ErrorState, FinancialContext, FormError, PageHeader, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const SUGGESTED_PROMPTS: Record<string, string[]> = {
  cfo: [
    "What is our current cash runway and gross margin?",
    "Summarize our financial health and solvency indicators for the board.",
    "Evaluate whether we can afford an investment of $1,500,000 this quarter."
  ],
  analyst: [
    "Deconstruct our DuPont profitability drivers and ROE.",
    "Perform horizontal and vertical margin analysis on our revenue and COGS.",
    "Identify any margin contraction or expense anomalies."
  ],
  accountant: [
    "Validate our trial balance and check for debit/credit balance integrity.",
    "List our current accounting periods and posting status.",
    "Check for unposted or pending maker-checker journals."
  ],
  treasury: [
    "Provide a consolidated book cash position by bank account.",
    "Generate a rolling 13-week cash flow and liquidity forecast.",
    "Identify our upcoming debt service schedule and foreign exchange exposure."
  ],
  fpa: [
    "Explain our budget vs. actual variance for the year to date.",
    "Analyze fixed vs. variable cost structures and contribution margins.",
    "What is our revenue run rate and forecast accuracy?"
  ],
  controller: [
    "What is our month-end close readiness status?",
    "Verify balance sheet integrity and check for unlinked control accounts.",
    "Are all accruals and prepayments substantiated for period lock?"
  ],
  tax: [
    "Summarize our indirect tax balances, GST/VAT accruals, and return status.",
    "List upcoming statutory tax filing deadlines for our jurisdiction.",
    "Calculate our input tax credit vs. output liability balance."
  ],
  auditor: [
    "Scan for journal entry anomalies or round-number postings.",
    "Identify any maker-checker segregation of duties bypasses.",
    "Generate an audit evidence trail for our latest period postings."
  ],
  risk: [
    "Calculate our Days Sales Outstanding (DSO) aging migration and credit risk.",
    "Assess our top customer concentration exposure and default risk.",
    "Model our liquidity stress survival horizon if receipts are delayed 30 days."
  ],
  valuation: [
    "Compute our enterprise value using a 5-year DCF model and WACC sensitivity.",
    "What is our implied cost of equity using CAPM?",
    "Benchmark our valuation multiples against sector peers."
  ],
  banking: [
    "Review our M&A deal pipeline status and transaction multiples.",
    "Model an LBO debt repayment schedule and senior debt coverage.",
    "Run an accretion/dilution analysis for a proposed acquisition target."
  ],
  cost_accountant: [
    "Break down our Cost of Goods Sold (COGS) by inventory cost layer.",
    "Analyze our manufacturing overhead allocation and standard cost variance.",
    "Identify any slow-moving inventory write-down exposure."
  ],
  working_capital: [
    "Calculate our Cash Conversion Cycle (CCC = DSO + DIO - DPO).",
    "Identify cash release opportunities across receivables and payables.",
    "Assess our vendor payment terms and dynamic discounting potential."
  ]
};

function Answer({ message }: { message: any }) {
  return (
    <li className="rounded-card bg-subtle p-3 text-[13px]">
      <div className="flex items-center justify-between mb-2">
        <p className="text-[12px] font-medium text-ink-2">Certified Financial Analysis (Deterministic Calc Grounded)</p>
        <span className="rounded bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">FinAI-PIP</span>
      </div>

      {message.cards && message.cards.length > 0 && (
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          {message.cards.map((c: any, idx: number) => (
            <div key={idx} className="rounded border border-line bg-surface p-2.5 shadow-sm">
              <p className="text-[11px] text-ink-2 uppercase tracking-wide">{c.title}</p>
              <p className="text-lg font-semibold text-ink tabular">{c.value}</p>
              {c.subtitle && <p className="text-[11px] text-ink-3">{c.subtitle}</p>}
            </div>
          ))}
        </div>
      )}

      <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>

      {message.unmatched_figures && message.unmatched_figures.length > 0 && (
        <p role="status" className="mt-2 rounded bg-warning-soft px-2 py-1 text-warning">
          These figures matched no verified source record: {message.unmatched_figures.join(', ')}. Treat them as unverified.
        </p>
      )}

      {message.sources && message.sources.length > 0 && (
        <details className="mt-2 text-[12px] text-ink-2">
          <summary className="cursor-pointer font-medium hover:text-ink">
            Verified Sources & Grounded Calculations ({message.sources.length})
          </summary>
          <ul className="mt-1 space-y-1 rounded bg-surface p-2 border border-line">
            {message.sources.map((s: any, i: number) => (
              <li key={i} className="font-mono text-[11px]">
                [{s.label}] Tool: {s.tool?.replace(/_/g, ' ')} | Scope: {s.entity}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

function Copilot() {
  const { entity, user } = useWorkspace();
  const client = useQueryClient();
  const params = useSearchParams();
  const options = useQuery<any>({ queryKey: ['copilot-options'], queryFn: () => api('/copilot/options') });
  const list = useQuery<any[]>({ queryKey: ['copilot-conversations'], queryFn: () => api('/copilot/conversations') });
  const [persona, setPersona] = useState(params.get('persona') ?? '');
  const [openId, setOpenId] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  useEffect(() => { if (!persona && options.data?.personas.length) setPersona(options.data.personas[0].code); }, [persona, options.data]);
  useEffect(() => { const p = params.get('persona'); if (p) { setPersona(p); setOpenId(null); } }, [params]);
  const conversation = useQuery<any>({ queryKey: ['copilot-conversation', openId], enabled: Boolean(openId), queryFn: () => api(`/copilot/conversations/${openId}`) });
  const ask = useMutation<any>({
    mutationFn: () => api('/copilot/ask', { method: 'POST', body: { conversationId: openId ?? undefined, entityId: entity.id, personaCode: persona, question } }),
    onSuccess: (r) => {
      setQuestion('');
      setOpenId(r.conversation_id);
      client.invalidateQueries({ queryKey: ['copilot-conversation'] });
      client.invalidateQueries({ queryKey: ['copilot-conversations'] });
      client.invalidateQueries({ queryKey: ['copilot-options'] });
    },
  });
  const current = options.data?.personas.find((p: any) => p.code === persona);
  return (
    <>
      <PageHeader title={current?.label ?? 'AI Financial Copilot'} description={current?.description} actions={openId && <button className="btn" onClick={() => setOpenId(null)}>New conversation</button>} />
      <FinancialContext note="Reads only what you can read" />
      {options.data?.not_configured && <p role="status" className="mb-4 rounded-card bg-warning-soft px-4 py-2 text-[13px] text-warning">{options.data.not_configured}</p>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card title="Conversation">
          {conversation.error && <ErrorState error={conversation.error} onRetry={() => conversation.refetch()} />}
          {openId && !conversation.data && !conversation.error && <Skeleton rows={4} />}
          {!openId && (
            <div className="p-4">
              <EmptyState title={`Ask the ${current?.label ?? 'Specialist'}`}>
                {current?.description ?? "The assistant reads the ledger with your own access. It cannot post, approve or change anything."}
              </EmptyState>
              <div className="mt-4">
                <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-3">Recommended Financial Inquiries:</p>
                <div className="flex flex-col gap-2">
                  {(SUGGESTED_PROMPTS[persona] ?? SUGGESTED_PROMPTS.cfo).map((prompt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setQuestion(prompt)}
                      className="rounded border border-line bg-surface p-2.5 text-start text-[12px] font-medium text-ink hover:bg-subtle hover:border-accent transition-colors"
                    >
                      &ldquo;{prompt}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {conversation.data && (
            <ol className="grid gap-2 p-4">
              {conversation.data.messages.map((m: any) => (m.role === 'USER' ? <li key={m.id} className="ms-auto max-w-[85%] rounded-card bg-accent-soft p-3 text-[13px]">{m.content}</li> : <Answer key={m.id} message={m} />))}
            </ol>
          )}
          <form className="grid gap-2 border-t border-line p-4" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
            <textarea aria-label="Your question" required className="field min-h-20 w-full" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={4000} placeholder="What drove the change in cash this period?" />
            <FormError error={ask.error} />
            <div className="flex flex-wrap items-center gap-2">
              {!openId && <select aria-label="Persona" className="field" value={persona} onChange={(e) => setPersona(e.target.value)}>{options.data?.personas.map((p: any) => <option key={p.code} value={p.code}>{p.label}</option>)}</select>}
              <button className="btn btn-primary" disabled={ask.isPending || !question.trim() || Boolean(options.data?.not_configured)}>{ask.isPending ? 'Working…' : 'Ask'}</button>
            </div>
          </form>
        </Card>
        <div className="space-y-4">
          <Card title="Your conversations">
            {list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data ? <Skeleton rows={3} /> : list.data.length ? (
              <ul className="divide-y divide-line text-[13px]">{list.data.map((c) => <li key={c.id}><button className={`block w-full px-4 py-2 text-start hover:bg-subtle ${c.id === openId ? 'bg-accent-soft' : ''}`} onClick={() => setOpenId(c.id)}>{c.title}<span className="block text-[12px] text-ink-2">{c.persona}, {formatDate(c.updated_at, user.locale, user.timeZone)}</span></button></li>)}</ul>
            ) : <EmptyState title="None yet" />}
          </Card>
          {options.data && <p className="px-1 text-[12px] text-ink-2">This month: {options.data.usage.answers} answers, {options.data.usage.input_tokens + options.data.usage.output_tokens} tokens across your organisation.</p>}
        </div>
      </div>
    </>
  );
}

export default function CopilotPage() {
  return <Suspense fallback={<Skeleton rows={6} />}><Copilot /></Suspense>;
}
