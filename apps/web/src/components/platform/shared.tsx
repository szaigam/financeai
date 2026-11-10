'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InputHTMLAttributes, ReactNode } from 'react';

export class OperatorError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** A stored code read as words: ACTIVE -> Active, PAST_DUE -> Past due. */
export const words = (code: string | null | undefined) => (code ? code.charAt(0) + code.slice(1).toLowerCase().replaceAll('_', ' ') : '');

const TONES: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', PUBLISHED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', COMPLETED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', PAID: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  TRIAL: 'bg-blue-50 text-blue-700 ring-blue-600/20', DRAFT: 'bg-slate-50 text-slate-600 ring-slate-500/20', ISSUED: 'bg-blue-50 text-blue-700 ring-blue-600/20', OPEN: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  PAST_DUE: 'bg-amber-50 text-amber-800 ring-amber-600/20', PENDING: 'bg-amber-50 text-amber-800 ring-amber-600/20', APPROVED: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  SUSPENDED: 'bg-red-50 text-red-700 ring-red-600/20', CANCELLED: 'bg-red-50 text-red-700 ring-red-600/20', FAILED: 'bg-red-50 text-red-700 ring-red-600/20', REJECTED: 'bg-red-50 text-red-700 ring-red-600/20',
  RETIRED: 'bg-slate-50 text-slate-500 ring-slate-500/20', CREDITED: 'bg-slate-50 text-slate-600 ring-slate-500/20',
};

/** A status as a small pill, in the same colours on every screen. The label defaults to the code in words. */
export const StatusPill = ({ code, label }: { code: string | null | undefined; label?: string | null }) => (code ? (
  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${TONES[code] ?? 'bg-slate-50 text-slate-600 ring-slate-500/20'}`}>{label ?? words(code)}</span>
) : <span className="text-slate-400">—</span>);

/** Below a table: a loading placeholder while it loads, and a plain sentence when it has no rows. */
export const TableState = ({ query, empty }: { query: { isPending: boolean; data?: unknown[] | undefined }; empty: string }) => (
  query.isPending ? <Loading rows={3} /> : !query.data?.length ? <p className="px-5 py-4 text-[13px] text-slate-500">{empty}</p> : null
);

/** Not lib/api: that one sends a 401 to the tenant sign-in, and an operator has none. */
export async function op<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api/platform${path}`, {
    method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new OperatorError(res.status, typeof data?.message === 'string' ? data.message : 'The request could not be completed.');
  return data as T;
}

export const Section = ({ title, actions, children, className = '' }: { title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`mb-5 rounded-2xl border border-slate-200/90 bg-white shadow-xs transition-shadow hover:shadow-sm ${className}`}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
      <h2 className="text-[14px] font-bold text-slate-900">{title}</h2>
      {actions}
    </div>
    <div>{children}</div>
  </section>
);

export const Problem = ({ error }: { error: unknown }) => (
  error ? (
    <div role="alert" className="mx-4 my-3 rounded-xl border border-rose-200 bg-rose-50/80 px-3.5 py-2.5 text-[13px] text-rose-800">
      {(error as Error).message}
    </div>
  ) : null
);

export const Input = ({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) => (
  <label className="block text-[13px] font-medium text-slate-800">
    {label}
    <input className="field mt-1 block w-full" {...props} />
  </label>
);

export const Loading = ({ rows = 4 }: { rows?: number }) => (
  <div className="space-y-2.5 p-5" role="status" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="skeleton h-5 w-full" />
    ))}
  </div>
);

export const Nothing = ({ children, title = 'No records found' }: { children?: ReactNode; title?: string }) => (
  <div className="flex flex-col items-center justify-center p-8 text-center">
    <p className="text-[14px] font-semibold text-slate-700">{title}</p>
    {children && <p className="mt-1 max-w-sm text-[12px] text-slate-500">{children}</p>}
  </div>
);

export function useData<T = any>(key: string, path: string) {
  return useQuery<T>({ queryKey: ['op', key], queryFn: () => op<T>(path), retry: false });
}
export function useAct(fn: (input: any) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: ['op'] }) });
}
