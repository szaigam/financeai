'use client';

import { useQuery } from '@tanstack/react-query';
import { type LucideIcon, MoreHorizontal, Pencil } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { type ModelKind, ModelWorkspace } from '@/components/corporate/model-workspace';
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** What a dashboard tab draws from: the chosen model's latest saved version. */
export interface ModelView {
  model: { id: string; name: string; deal_id: string | null; kind_code: string };
  assumptions: Record<string, any>;
  result: any;
  savedAt: string;
}

export interface DashboardTab { id: string; label: string; render: (view: ModelView) => ReactNode }

/**
 * The frame every model dashboard shares: the deal and model chosen at the top (kept in the address, so a link opens the
 * same view), the page's own tabs drawn from the model's latest saved version, and the assumptions editor as the last tab.
 */
export function ModelDashboard({ kind, icon: Icon, description, tabs, title, byDeal = true, links = [] }: {
  kind: ModelKind; icon: LucideIcon; description: string; tabs: DashboardTab[]; title?: string;
  /** False for models that belong to the company rather than a deal, such as a forecast. */
  byDeal?: boolean;
  /** Related pages shown as tabs after the model's own. */
  links?: { href: string; label: string }[];
}) {
  const { entity, user, can } = useWorkspace();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const dealId = byDeal ? params.get('deal') : null;
  const tab = params.get('tab') ?? tabs[0]!.id;
  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    router.replace(`${path}?${next.toString()}`, { scroll: false });
  };
  const deals = useQuery<any[]>({ queryKey: ['deals', entity.id], enabled: byDeal, queryFn: () => api(`/deals?entityId=${entity.id}`) });
  const models = useQuery<any[]>({
    queryKey: ['models', entity.id, kind.code, dealId],
    queryFn: () => api(`/corporate/models?entityId=${entity.id}&kind=${kind.code}${dealId ? `&dealId=${dealId}` : ''}`),
  });
  const modelId = params.get('model') ?? models.data?.[0]?.id ?? null;
  const detail = useQuery<any>({ queryKey: ['model', modelId], enabled: Boolean(modelId), queryFn: () => api(`/corporate/models/${modelId}`) });
  const latest = detail.data?.versions[0];
  const view: ModelView | null = latest ? { model: detail.data, assumptions: latest.assumptions, result: latest.result, savedAt: latest.created_at } : null;
  const all = [...tabs, { id: 'model', label: 'Model & Assumptions' }];
  const error = deals.error ?? models.error ?? detail.error;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3.5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-50/90 text-[#2563eb] border border-blue-100/70 shadow-2xs">
            <Icon size={22} aria-hidden />
          </span>
          <div>
            <div className="mb-1 text-[12px] font-medium text-slate-500">
              Investment Banking / Valuation / {title ?? kind.label}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title ?? kind.label}</h1>
            <p className="mt-0.5 text-[13px] text-slate-500">{description}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {byDeal && (
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1 text-[13px] shadow-xs">
              <span className="text-slate-500 font-medium">Deal</span>
              <select
                className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer"
                value={dealId ?? ''}
                onChange={(e) => set({ deal: e.target.value || null, model: null })}
              >
                <option value="">All deals</option>
                {deals.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
          )}
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1 text-[13px] shadow-xs">
            <span className="text-slate-500 font-medium">Scenario</span>
            <select
              className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer"
              value={modelId ?? ''}
              disabled={!models.data?.length}
              onChange={(e) => set({ model: e.target.value })}
            >
              {!models.data?.length && <option value="">Base Case</option>}
              {models.data?.map((m) => <option key={m.id} value={m.id}>{m.name}{m.deal_name && !dealId ? ` (${m.deal_name})` : ''}</option>)}
            </select>
          </div>
          <button className="btn h-9 px-2.5 rounded-xl border-slate-200 text-slate-500 hover:text-slate-800" aria-label="More options">
            <MoreHorizontal size={16} />
          </button>
          {can('corporate.edit') && (
            <button className="btn btn-primary h-9 rounded-xl px-4 font-semibold shadow-sm" onClick={() => set({ tab: 'model' })}>
              <Pencil size={15} aria-hidden />
              {view ? 'Edit Model' : 'Build Model'}
            </button>
          )}
        </div>
      </div>
      <nav aria-label={`${kind.label} sections`} className="mb-4 flex gap-2 overflow-x-auto border-b border-slate-200/80">
        {all.map((t) => (
          <button
            key={t.id}
            aria-current={t.id === tab ? 'page' : undefined}
            onClick={() => set({ tab: t.id === tabs[0]!.id ? null : t.id })}
            className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 text-[14px] font-semibold transition-all ${
              t.id === tab
                ? 'border-[#2563eb] text-[#2563eb]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="whitespace-nowrap border-b-2 border-transparent px-3.5 py-2.5 text-[14px] font-semibold text-slate-500 hover:text-slate-800"
          >
            {l.label}
          </Link>
        ))}
      </nav>
      {view && tab !== 'model' && (
        <p className="mb-3.5 text-[12px] font-medium text-slate-500">
          {view.model.name}, version {detail.data.versions[0].version_no} saved {formatDate(view.savedAt, user.locale, user.timeZone)}. A model built on the assumptions entered, in {entity.functional_currency}; not actuals.
        </p>
      )}

      {error && <Card><ErrorState error={error} onRetry={() => { deals.refetch(); models.refetch(); detail.refetch(); }} /></Card>}
      {tab === 'model' && <ModelWorkspace key={`${dealId}-${modelId}`} kind={kind} dealId={dealId} initialId={modelId} onSaved={(id) => set({ model: id })} />}
      {tab !== 'model' && !error && (
        !models.data || (modelId && !detail.data) ? <Card><Skeleton rows={8} /></Card>
          : !view ? (
            <Card>
              <EmptyState title={dealId ? `No ${kind.label.toLowerCase()} saved for this deal` : `No ${kind.label.toLowerCase()} saved yet`}>
                Build one under Model & Assumptions. Every figure on this page is calculated from the assumptions you save.
              </EmptyState>
            </Card>
          ) : (tabs.find((t) => t.id === tab) ?? tabs[0]!).render(view)
      )}
    </>
  );
}
