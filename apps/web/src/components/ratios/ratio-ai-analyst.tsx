'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bot, MessageSquare, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Panel } from '@/components/finance';
import { FormError } from '@/components/ui';
import { api } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface RatioAiAnalystProps {
  /** Kept for callers; the assistant reads the company's figures itself, through the calculation engine's tools. */
  ratios?: any[]; dupont?: any[]; health?: any; measures?: Record<string, any>; previousLabel?: string;
}

const QUESTIONS = [
  'Why has the current ratio changed against the prior year?',
  'Is our debt level sustainable, given interest cover and cash flow?',
  'What drives the change in return on equity (DuPont)?',
  'What is causing the change in the cash conversion cycle?',
];

/**
 * AI commentary on the ratios, kept apart from the calculated findings. Questions go to the FinAI copilot, which reads
 * the engine's results through its tools, cites them, and has any figure that came from no tool flagged. Nothing is
 * written here without a model, and a model's text is never shown as a calculated fact.
 */
export function RatioAiAnalyst(_: RatioAiAnalystProps) {
  const { entity, period, can } = useWorkspace();
  const [question, setQuestion] = useState('');
  const options = useQuery<any>({ queryKey: ['copilot-options'], queryFn: () => api('/copilot/options'), enabled: can('copilot.use'), retry: false });
  const ask = useMutation({
    mutationFn: (q: string) => api<any>('/copilot/ask', {
      method: 'POST',
      body: { entityId: entity.id, personaCode: 'analyst', question: `${q}${period ? ` (Period: ${period.name}.)` : ''}` },
    }),
  });
  const answer = ask.data;
  const notReady = options.data?.not_configured as string | null | undefined;

  return (
    <Panel
      title="AI commentary on these ratios"
      icon={Sparkles}
      info="Written by an AI model from the calculated figures, which it reads through FinAI's tools. Commentary, not a calculation: the figures and findings above are the source."
    >
      {!can('copilot.use') ? (
        <p className="text-[13px] text-ink-2">Your role does not include the AI copilot.</p>
      ) : notReady ? (
        <p className="text-[13px] text-ink-2">AI commentary is not available: {notReady}</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {QUESTIONS.map((q) => (
              <button key={q} type="button" className="btn btn-sm" disabled={ask.isPending} onClick={() => { setQuestion(q); ask.mutate(q); }}>{q}</button>
            ))}
          </div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (question.trim()) ask.mutate(question.trim()); }}>
            <label className="sr-only" htmlFor="ratio-question">Ask about these ratios</label>
            <input id="ratio-question" className="field flex-1" placeholder="Ask about these ratios" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={1000} />
            <button className="btn btn-primary" disabled={ask.isPending || !question.trim()}><MessageSquare size={14} aria-hidden /> {ask.isPending ? 'Asking…' : 'Ask'}</button>
          </form>
          <FormError error={ask.error} />
          {answer && (
            <div className="rounded-[10px] border border-line p-3 text-[13px]" aria-live="polite">
              <p className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-ink-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-subtle px-2 py-0.5 font-medium"><Bot size={11} aria-hidden /> {answer.label}</span>
                {answer.provider && <span>{answer.provider}{answer.model ? ` · ${answer.model}` : ''}</span>}
                {answer.sources?.length > 0 && <span>Read: {[...new Set(answer.sources.map((s: any) => s.tool))].join(', ')}</span>}
              </p>
              <p className="whitespace-pre-wrap leading-relaxed">{answer.answer}</p>
              {answer.unmatched_figures?.length > 0 && (
                <p role="note" className="mt-2 flex gap-1.5 rounded-[8px] bg-warning-soft p-2 text-[12px] text-warning">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
                  These figures in the answer came from no FinAI tool; check them before relying on them: {answer.unmatched_figures.join(', ')}.
                </p>
              )}
              <Link href="/ai-copilot" className="mt-2 inline-block text-[12px] text-accent hover:underline">Continue in the copilot</Link>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
