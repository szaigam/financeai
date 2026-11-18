'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface Change { key: string; change: string | null; change_pct: string | null; note: string | null }
type Value = string | number | null | undefined;

/** A value as the API takes it: a plain decimal string, or null when there is none (never a guessed zero). */
const decimal = (v: Value): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).replace(/,/g, '').trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
};

/**
 * Changes between two periods, worked out by the calculation engine (POST /analysis/compare): the browser never divides.
 * There is no percentage from a zero base or across a change of sign; the reason comes back instead.
 */
export async function compareValues(pairs: { key: string; current: Value; previous: Value }[]): Promise<Map<string, Change>> {
  if (!pairs.length) return new Map();
  const out = await api<{ changes: Change[] }>('/analysis/compare', {
    method: 'POST', body: { pairs: pairs.map((p) => ({ key: p.key, current: decimal(p.current), previous: decimal(p.previous) })) },
  });
  return new Map(out.changes.map((c) => [c.key, c]));
}

/** The same, for rendering: changes for the pairs given, refetched when any value changes. */
export function useCompare(pairs: { key: string; current: Value; previous: Value }[]) {
  const body = pairs.map((p) => ({ key: p.key, current: decimal(p.current), previous: decimal(p.previous) }));
  return useQuery({
    queryKey: ['compare', JSON.stringify(body)], enabled: body.length > 0, staleTime: Infinity,
    queryFn: () => compareValues(pairs),
  }).data ?? new Map<string, Change>();
}

/** "+12.50%" for display, or the dash when the engine gave no percentage. */
export const pctText = (c: Change | undefined) => (c?.change_pct === null || c?.change_pct === undefined ? '—' : `${Number(c.change_pct) > 0 ? '+' : ''}${c.change_pct}%`);
