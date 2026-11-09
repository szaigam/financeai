'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { DimensionSelects, useDimensions } from '@/components/dimension-selects';
import { Card, Money } from '@/components/ui';
import { api, ApiError, savedRate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

interface Line {
  key: number; accountId: string; description: string; currency: string; debit: string; credit: string;
  exchangeRate: string; dimensionIds: string[];
}
export interface JournalDraft { id?: string; journalDate: string; reference: string; narration: string; lines: Omit<Line, 'key'>[] }

const AMOUNT = /^\d{1,15}(\.\d{1,4})?$/;
const RATE = /^\d{1,9}(\.\d{1,10})?$/;
const validAmount = (value: string) => value === '' || AMOUNT.test(value);
let nextKey = 1;

export function JournalEditor({ initial }: { initial?: JournalDraft }) {
  const { entity, period, currencies } = useWorkspace();
  const router = useRouter();
  const client = useQueryClient();
  const accounts = useQuery<any[]>({ queryKey: ['accounts'], queryFn: () => api('/accounts') });
  const { types: usedTypes } = useDimensions();

  const blank = (): Line => ({
    key: nextKey++, accountId: '', description: '', currency: entity.functional_currency, debit: '', credit: '', exchangeRate: '1', dimensionIds: [],
  });
  const [journalDate, setJournalDate] = useState(initial?.journalDate ?? period?.end_date ?? '');
  const [reference, setReference] = useState(initial?.reference ?? '');
  const [narration, setNarration] = useState(initial?.narration ?? '');
  const [lines, setLines] = useState<Line[]>(
    () => initial?.lines.map((l) => ({ ...l, key: nextKey++ })) ?? [blank(), blank()],
  );
  const [latest, setLatest] = useState<{ key: string; result: any } | null>(null);

  const update = (key: number, patch: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // A foreign line starts from the saved rate; with none saved it stays empty rather than defaulting to 1.
  const changeCurrency = async (line: Line, currency: string) => {
    if (currency === entity.functional_currency) return update(line.key, { currency, exchangeRate: '1' });
    update(line.key, { currency, exchangeRate: '' });
    const rate = await savedRate(currency, entity.functional_currency, journalDate);
    if (rate) update(line.key, { exchangeRate: rate });
  };

  const payload = useMemo(() => lines.map(({ key: _key, ...line }) => line), [lines]);
  const payloadKey = useMemo(() => JSON.stringify(payload), [payload]);
  const amountsValid = lines.every((l) => validAmount(l.debit) && validAmount(l.credit) && RATE.test(l.exchangeRate));

  // Totals come from the calculation engine, so the screen can never disagree with what gets saved.
  useEffect(() => {
    if (!amountsValid) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api('/journals/preview', { method: 'POST', body: { entityId: entity.id, lines: payload }, signal: controller.signal })
        .then((result) => setLatest({ key: payloadKey, result }))
        .catch((e) => { if (e.name !== 'AbortError') setLatest(null); });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [payload, payloadKey, amountsValid, entity.id]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        entityId: entity.id, journalDate, reference: reference || null, narration,
        lines: payload.map((l) => ({ ...l, debit: l.debit || '0', credit: l.credit || '0', description: l.description || null })),
      };
      return initial?.id
        ? api(`/journals/${initial.id}`, { method: 'PATCH', body })
        : api('/journals', { method: 'POST', body });
    },
    onSuccess: (journal) => {
      client.invalidateQueries({ queryKey: ['journals'] });
      client.invalidateQueries({ queryKey: ['journal', journal.id] });
      router.push(`/accounts/journals/${journal.id}`);
    },
  });

  // A result only counts for the exact lines it was calculated from, so a stale "Balanced" can never show or enable saving.
  const preview = latest?.key === payloadKey ? latest.result : null;
  const lineErrors: any[] = preview?.errors?.filter((e: any) => e.line !== null) ?? [];
  const started = lines.some((l) => l.debit || l.credit);
  const complete = lines.every((l) => l.accountId) && journalDate && narration.trim() && amountsValid;
  const canSave = complete && preview?.valid && !save.isPending;
  const serverErrors: any[] = save.error instanceof ApiError ? save.error.body?.errors ?? [] : [];

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (canSave) save.mutate(); }} className="space-y-4">
      <Card title={`Journal header · ${entity.name}`}>
        <div className="grid gap-3 p-4 text-[13px] font-medium md:grid-cols-[180px_200px_1fr]">
          <label className="block">Journal date<input type="date" required className="field mt-1 w-full" value={journalDate} onChange={(e) => setJournalDate(e.target.value)} /></label>
          <label className="block">Reference<input className="field mt-1 w-full" maxLength={64} value={reference} onChange={(e) => setReference(e.target.value)} /></label>
          <label className="block">Narration<input required className="field mt-1 w-full" maxLength={500} value={narration} onChange={(e) => setNarration(e.target.value)} /></label>
        </div>
      </Card>

      <Card title="Lines">
        <div className="overflow-x-auto">
          <table className="fin-table min-w-[900px]">
            <thead><tr><th>#</th><th>Account</th><th>Description</th><th>Currency</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Rate</th><th><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {lines.map((line, index) => {
                const foreign = line.currency !== entity.functional_currency;
                const errors = lineErrors.filter((e) => e.line === index + 1);
                return (
                  <Fragment key={line.key}>
                  <tr>
                    <td className="tabular text-ink-2">{index + 1}</td>
                    <td>
                      <select className="field w-64" aria-label={`Line ${index + 1} account`} value={line.accountId} onChange={(e) => update(line.key, { accountId: e.target.value })}>
                        <option value="">Select account</option>
                        {accounts.data?.map((a: any) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                      </select>
                      {started && errors.map((e) => (e.code !== 'ZERO_LINE' || line.accountId) && <p key={e.code} className="mt-1 text-[12px] text-negative">{e.message}</p>)}
                    </td>
                    <td><input className="field w-full min-w-36" aria-label={`Line ${index + 1} description`} maxLength={255} value={line.description} onChange={(e) => update(line.key, { description: e.target.value })} /></td>
                    <td>
                      <select className="field" aria-label={`Line ${index + 1} currency`} value={line.currency} onChange={(e) => changeCurrency(line, e.target.value)}>
                        {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                      </select>
                    </td>
                    {(['debit', 'credit'] as const).map((side) => (
                      <td key={side} className="num">
                        <input
                          inputMode="decimal" aria-label={`Line ${index + 1} ${side}`} aria-invalid={!validAmount(line[side])}
                          className={`field tabular w-32 text-end ${validAmount(line[side]) ? '' : 'border-negative'}`}
                          value={line[side]} onChange={(e) => update(line.key, { [side]: e.target.value })}
                        />
                      </td>
                    ))}
                    <td className="num">
                      <input inputMode="decimal" aria-label={`Line ${index + 1} exchange rate`} disabled={!foreign} className="field tabular w-24 text-end" value={line.exchangeRate} onChange={(e) => update(line.key, { exchangeRate: e.target.value })} />
                    </td>
                    <td>
                      <button type="button" className="btn" aria-label={`Remove line ${index + 1}`} disabled={lines.length <= 2} onClick={() => setLines((all) => all.filter((l) => l.key !== line.key))}>
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </td>
                  </tr>
                  {usedTypes.length > 0 && (
                    <tr>
                      <td />
                      <td colSpan={7}>
                        <DimensionSelects label={`Line ${index + 1}`} value={line.dimensionIds} onChange={(dimensionIds) => update(line.key, { dimensionIds })} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4">
          <button type="button" className="btn" onClick={() => setLines((all) => [...all, blank()])}><Plus size={15} aria-hidden /> Add line</button>
          <div className="flex flex-wrap items-center gap-5 text-[13px]" aria-live="polite">
            <span>Debits ({entity.functional_currency}) <b><Money value={(preview ?? latest?.result)?.total_debit ?? '0'} /></b></span>
            <span>Credits ({entity.functional_currency}) <b><Money value={(preview ?? latest?.result)?.total_credit ?? '0'} /></b></span>
            {started && preview && (preview.balanced
              ? <span className="inline-flex items-center gap-1 font-medium text-positive"><CheckCircle2 size={15} aria-hidden /> Balanced</span>
              : <span className="inline-flex items-center gap-1 font-medium text-negative"><AlertTriangle size={15} aria-hidden /> Out of balance by <Money value={preview.difference} /></span>)}
          </div>
        </div>
      </Card>

      {save.error && (
        <div role="alert" className="rounded-card border border-negative bg-negative-soft p-3 text-[13px] text-negative">
          {save.error.message}
          {serverErrors.map((e) => <div key={`${e.line}-${e.code}`}>{e.line ? `Line ${e.line}: ` : ''}{e.message}</div>)}
        </div>
      )}
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={!canSave}>{save.isPending ? 'Saving…' : 'Save draft'}</button>
        <button type="button" className="btn" onClick={() => router.back()}>Cancel</button>
        <p className="self-center text-[12px] text-ink-2">Saving does not affect the ledger. A journal needs approval before it can be posted.</p>
      </div>
    </form>
  );
}
