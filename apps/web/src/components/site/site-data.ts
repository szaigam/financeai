'use client';

import { useQuery } from '@tanstack/react-query';

/** Public endpoints. Plain fetch: a signed-out visitor must never be redirected to sign-in from a public page. */
export async function publicApi<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? 'GET', headers: { 'content-type': 'application/json' },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const issues = Array.isArray(data?.message?.issues) ? data.message.issues : Array.isArray(data?.issues) ? data.issues : null;
    const message = issues?.length ? issues.map((i: any) => i.message).join(' ') : typeof data?.message === 'string' ? data.message : typeof data?.message?.message === 'string' ? data.message.message : 'The request could not be completed.';
    const error = new Error(message) as Error & { status?: number };
    error.status = res.status;
    throw error;
  }
  return data as T;
}

export interface SiteInfo {
  signup_enabled: boolean; legal_entity: string | null; contact_email: string | null; inquiry_types: { code: string; label: string }[];
  email_delivery: 'AVAILABLE' | 'NOT_CONFIGURED'; enquiries_emailed: boolean;
}

export const useSiteInfo = () => useQuery<SiteInfo>({ queryKey: ['public', 'site'], queryFn: () => publicApi('/public/site'), staleTime: 60_000 });
export const usePlans = () => useQuery<any>({ queryKey: ['public', 'plans'], queryFn: () => publicApi('/public/plans'), staleTime: 60_000 });
export const useFeatures = () => useQuery<any[]>({ queryKey: ['public', 'features'], queryFn: () => publicApi('/public/features'), staleTime: 60_000 });
export const useIntegrations = () => useQuery<any[]>({ queryKey: ['public', 'integrations'], queryFn: () => publicApi('/public/integrations'), staleTime: 60_000 });

/** Whether this browser holds a session: decides between "Open the app" and "Sign in" without redirecting anyone. */
export const useSession = () => useQuery<boolean>({
  queryKey: ['public', 'session'], staleTime: 60_000, retry: false,
  queryFn: async () => (await fetch('/api/auth/me')).ok,
});

/** A feature is on offer when at least one of its modules is customer-available and in an active plan. */
export function featureAvailability(catalogue: any[] | undefined, modules: string[]) {
  if (!catalogue) return null;
  const found = catalogue.filter((m) => modules.includes(m.code));
  const offered = found.filter((m) => m.available && m.plans.length);
  const plans = [...new Set(offered.flatMap((m) => m.plans as string[]))];
  return { available: offered.length > 0, plans, modules: found };
}
