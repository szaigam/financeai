'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, type LucideIcon, Pencil } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { type ModelKind, ModelWorkspace } from '@/components/corporate/model-workspace';
import { ValuationBaseline } from '@/components/corporate/valuation-baseline';
import { Card, EmptyState, ErrorState, FormError, PageHeader, Skeleton, ToolbarSelect } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

/** Models the engine can draw from the company's ledger and capital-market assumptions (POST /corporate/models/bootstrap). */
const FROM_ACTUALS = new Set(['wacc', 'capital-structure', 'eva', 'dcf', 'projection']);
/** The forecast reads every driver from the company's completed financial years (POST /corporate/projection/from-actuals). */
const fromActualsPath = (kind: string) => (kind === 'projection' ? '/corporate/projection/from-actuals' : '/corporate/models/bootstrap');
/** Transaction models that are not valuations themselves but are read against the company's own history. */
const BASELINE_KINDS = new Set(['lbo', 'merger']);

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
  kind: ModelKind; icon?: LucideIcon; description?: string; tabs: DashboardTab[]; title?: string;
  /** False for models that belong to the company rather than a deal, such as a forecast. */
  byDeal?: boolean;
  /** Related pages shown as tabs after the model's own. */
  links?: { href: string; label: string }[];
}) {
  const { entity, period, user, can } = useWorkspace();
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
  const client = useQueryClient();
  const fromActuals = useMutation({
    mutationFn: () => api<any>(fromActualsPath(kind.code), { method: 'POST', body: { entityId: entity.id, periodId: period?.id } }),
    onSuccess: (res) => {
      client.invalidateQueries({ queryKey: ['models'] });
      client.invalidateQueries({ queryKey: ['model'] });
      if (res?.model?.id) set({ model: res.model.id });
    },
  });
  const built = fromActuals.data;
  // Valuation and transaction models (DCF, comparables, precedents, sum of the parts, LBO, merger) open on the baseline.
  const showBaseline = kind.is_valuation || BASELINE_KINDS.has(kind.code);
  const skippedHere = built?.skipped?.find((x: any) => x.kind === kind.code)?.reason as string | undefined;

  return (
    <>
      <PageHeader
        title={title ?? kind.label}
        description={description}
        icon={Icon}
        actions={(
          <>
            {byDeal && (
              <ToolbarSelect label="Deal" value={dealId ?? ''} onChange={(v) => set({ deal: v || null, model: null })}>
                <option value="">All deals</option>
                {deals.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </ToolbarSelect>
            )}
            <ToolbarSelect label="Model" value={modelId ?? ''} disabled={!models.data?.length} onChange={(v) => set({ model: v })}>
              {!models.data?.length && <option value="">None saved</option>}
              {models.data?.map((m) => <option key={m.id} value={m.id}>{m.name}{m.deal_name && !dealId ? ` (${m.deal_name})` : ''}</option>)}
            </ToolbarSelect>
            {can('corporate.edit') && kind.code === 'projection' && !dealId && view && period && (
              <button className="btn" disabled={fromActuals.isPending} onClick={() => fromActuals.mutate()}
                title={`Re-read every driver from the ledger to ${period.name}; saved as a new version`}>
                <Database size={15} aria-hidden /> {fromActuals.isPending ? 'Reading the ledger…' : 'Refresh from actuals'}
              </button>
            )}
            {can('corporate.edit') && (
              <button className="btn btn-primary" onClick={() => set({ tab: 'model' })}>
                <Pencil size={15} aria-hidden />
                {view ? 'Edit model' : 'Build model'}
              </button>
            )}
          </>
        )}
      />
      <nav aria-label={`${kind.label} sections`} className="mb-4 flex gap-2 overflow-x-auto border-b border-slate-200/80">
        {all.map((t) => (
          <button
            key={t.id}
            aria-current={t.id === tab ? 'page' : undefined}
            onClick={() => set({ tab: t.id === tabs[0]!.id ? null : t.id })}
            className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 text-[14px] font-semibold transition-all ${
              t.id === tab
                ? 'border-accent text-accent'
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
      {/* The company's own figures, before any model: a valuation of the company starts from its posted history. A model for
          a deal values another business, so its page shows that deal's model alone. */}
      {showBaseline && !dealId && tab !== 'model' && view && <ValuationBaseline compact />}
      {view && tab !== 'model' && (
        <p className="mb-3.5 text-[12px] font-medium text-slate-500">
          {view.model.name}, version {detail.data.versions[0].version_no} saved {formatDate(view.savedAt, user.locale, user.timeZone)}, in {entity.functional_currency}.{' '}
          {kind.code === 'projection' ? 'Future years are projected from the saved drivers; how each was read from the ledger is under Basis & Accuracy.' : 'A model built on the assumptions entered; not actuals.'}
        </p>
      )}
      {view && tab !== 'model' && (built?.status === 'INCOMPLETE' || fromActuals.error) && (
        <div className="mb-3.5">
          {built?.status === 'INCOMPLETE' && <p role="status" className="text-[13px] text-warning">{built.reason}</p>}
          <FormError error={fromActuals.error} />
        </div>
      )}

      {error && <Card><ErrorState error={error} onRetry={() => { deals.refetch(); models.refetch(); detail.refetch(); }} /></Card>}
      {tab === 'model' && <ModelWorkspace key={`${dealId}-${modelId}`} kind={kind} dealId={dealId} initialId={modelId} onSaved={(id) => set({ model: id })} />}
      {tab !== 'model' && !error && (
        !models.data || (modelId && !detail.data) ? <Card><Skeleton rows={8} /></Card>
          : !view ? (
            <Card>
              <EmptyState requires="corporate.edit" title={dealId ? `No ${kind.label.toLowerCase()} saved for this deal` : `No ${kind.label.toLowerCase()} saved yet`}>
                {FROM_ACTUALS.has(kind.code) && !dealId
                  ? <>Start from {entity.name}'s ledger for {period?.name ?? 'the selected period'}, or build one by hand under Model & Assumptions. Every figure is calculated from the assumptions saved.</>
                  : <>Build one under Model & Assumptions. Every figure on this page is calculated from the assumptions you save.</>}
              </EmptyState>
              {can('corporate.edit') && (
                <div className="flex flex-col items-center gap-2 pb-6">
                  <div className="flex flex-wrap justify-center gap-2">
                    {FROM_ACTUALS.has(kind.code) && !dealId && period && (
                      <button className="btn btn-primary" disabled={fromActuals.isPending} onClick={() => fromActuals.mutate()}>
                        <Database size={15} aria-hidden /> {fromActuals.isPending ? 'Building from the ledger…' : 'Build from actuals'}
                      </button>
                    )}
                    <button className="btn" onClick={() => set({ tab: 'model' })}><Pencil size={15} aria-hidden /> Build by hand</button>
                  </div>
                  {built?.status === 'INCOMPLETE' && <p role="status" className="max-w-xl text-center text-[13px] text-warning">{built.reason}</p>}
                  {skippedHere && <p role="status" className="max-w-xl text-center text-[13px] text-warning">Not built: {skippedHere}</p>}
                  <FormError error={fromActuals.error} />
                </div>
              )}
            </Card>
          ) : (tabs.find((t) => t.id === tab) ?? tabs[0]!).render(view)
      )}
      {/* No model yet: the next step above, the company's history below it to build from. */}
      {showBaseline && !dealId && tab !== 'model' && !error && models.data && !view && !(modelId && !detail.data) && <div className="mt-5"><ValuationBaseline /></div>}
    </>
  );
}
