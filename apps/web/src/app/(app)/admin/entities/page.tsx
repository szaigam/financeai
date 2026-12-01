'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Card, Drawer, Field, FormError, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';
import { type Entity, useWorkspace } from '@/lib/context';

const monthName = (month: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, month - 1, 1)));

function EntityForm({ entity, onClose }: { entity: Entity | null; onClose: () => void }) {
  const { jurisdictions, standards, currencies, user } = useWorkspace();
  const client = useQueryClient();
  const [form, setForm] = useState({
    name: entity?.name ?? '', jurisdictionCode: entity?.jurisdiction_code ?? '', functionalCurrency: entity?.functional_currency ?? '',
    fiscalYearStartMonth: String(entity?.fiscal_year_start_month ?? 1), standardCode: entity?.standard_code ?? '',
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const save = useMutation({
    mutationFn: () => {
      const { name, jurisdictionCode, standardCode } = form;
      return entity
        ? api(`/entities/${entity.id}`, { method: 'PATCH', body: { name, jurisdictionCode, standardCode } })
        : api('/entities', { method: 'POST', body: form });
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['context'] });
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Drawer title={entity ? `Edit ${entity.name}` : 'New legal entity'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name"><input required className="field w-full" value={form.name} onChange={set('name')} /></Field>
        <Field label="Country">
          <select required className="field w-full" value={form.jurisdictionCode} onChange={set('jurisdictionCode')}>
            <option value="">Select</option>
            {jurisdictions.map((j) => <option key={j.code} value={j.code}>{j.name}</option>)}
          </select>
        </Field>
        <Field label="Accounting standard">
          <select required className="field w-full" value={form.standardCode} onChange={set('standardCode')}>
            <option value="">Select</option>
            {standards.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Functional currency" hint="Cannot be changed after creation.">
          <select required disabled={Boolean(entity)} className="field w-full" value={form.functionalCurrency} onChange={set('functionalCurrency')}>
            <option value="">Select</option>
            {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
          </select>
        </Field>
        <Field label="Fiscal year starts" hint="Cannot be changed after creation. This year's periods are created for you.">
          <select disabled={Boolean(entity)} className="field w-full" value={form.fiscalYearStartMonth} onChange={set('fiscalYearStartMonth')}>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{monthName(i + 1, user.locale)}</option>)}
          </select>
        </Field>
        <FormError error={save.error} />
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save entity'}</button>
      </form>
    </Drawer>
  );
}

/** Labels for the assumptions the ledger can suggest, shown beside each value and how it was read. */
const SUGGESTION_LABELS: Record<string, string> = {
  revenue_growth_y1: 'Year-1 revenue growth', growth_fade_pp: 'Annual growth fade', capex_pct_revenue: 'CapEx % of revenue',
  forecast_da_rate: 'D&A % of depreciable PP&E', scheduled_ltd_repayment: 'Scheduled annual debt repayment', dividend_payout_ratio: 'Dividend payout ratio',
};

/**
 * Assumptions the company's own completed years can support (GET /corporate/projection/history), offered for review:
 * applying them fills the form and marks the source as the ledger; nothing is saved until the person saves.
 */
function LedgerSuggestions({ entity, onApply }: { entity: Entity; onApply: (values: Record<string, string>) => void }) {
  const { entity: current, period, user } = useWorkspace();
  const usable = Boolean(period) && current.id === entity.id;
  const q = useQuery<any>({
    queryKey: ['projection-history', entity.id, period?.id],
    enabled: usable,
    queryFn: () => api(`/corporate/projection/history?entityId=${entity.id}&periodId=${period!.id}`),
  });
  if (!usable) return null;
  const list: { key: string; value: string; method: string }[] = q.data?.suggested_assumptions ?? [];
  const show = (key: string, v: string) => (key === 'scheduled_ltd_repayment'
    ? Number(v).toLocaleString(user.locale, { maximumFractionDigits: 2 })
    : `${(Number(v) * 100).toLocaleString(user.locale, { maximumFractionDigits: 2 })}%`);
  return (
    <div className="rounded-lg border border-accent/30 bg-accent-soft/40 p-3 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink">Suggested from the ledger to {period!.name}</p>
        {list.length > 0 && (
          <button type="button" className="btn" onClick={() => onApply(Object.fromEntries(list.map((s) => [s.key, s.value])))}>Fill these fields</button>
        )}
      </div>
      {q.isPending ? <p className="mt-1 text-ink-2">Reading completed financial years…</p>
        : !list.length ? <p className="mt-1 text-ink-2">{q.data?.reason ?? 'The ledger has too little history to suggest assumptions.'}</p>
          : (
            <ul className="mt-2 space-y-1">
              {list.map((s) => (
                <li key={s.key} className="flex flex-wrap justify-between gap-x-3">
                  <span><span className="font-medium">{SUGGESTION_LABELS[s.key] ?? s.key}</span> <span className="text-ink-2">· {s.method}</span></span>
                  <span className="font-mono tabular">{show(s.key, s.value)}</span>
                </li>
              ))}
            </ul>
          )}
      <p className="mt-2 text-[11px] text-ink-2">Share price, beta, risk-free rate, terminal growth, materiality and cash policy are market data or judgement, so they are not suggested.</p>
    </div>
  );
}

/**
 * The formulas an assumption feeds, directly or through others (POST /formulas/impact), so the effect of a change is
 * visible before it is saved. Saving recalculates exactly these.
 */
function Affects({ assumption, names }: { assumption: string; names: Map<string, string> }) {
  const q = useQuery<any>({
    queryKey: ['formula-impact', assumption],
    queryFn: () => api('/formulas/impact', { method: 'POST', body: { changedKeys: [assumption] } }),
    staleTime: 5 * 60_000,
  });
  const ids: string[] = q.data?.affected_formula_ids ?? [];
  if (!q.data) return null;
  if (!ids.length) return <span className="text-[11px] text-ink-3">Feeds no formula</span>;
  const list = ids.map((id) => names.get(id) ?? id);
  return (
    <span className="text-[11px] text-ink-2" title={list.join(', ')}>
      Feeds {ids.length} formula{ids.length > 1 ? 's' : ''}: {list.slice(0, 3).join(', ')}{ids.length > 3 ? ` +${ids.length - 3}` : ''}
    </span>
  );
}

function AssumptionsDrawer({ entity, onClose }: { entity: Entity; onClose: () => void }) {
  const formulaList = useQuery<any>({ queryKey: ['formulas', 'names'], queryFn: () => api('/formulas?activeOnly=true'), staleTime: 5 * 60_000 });
  const formulaNames = new Map<string, string>((formulaList.data?.formulas ?? []).map((f: any) => [f.formula_id, f.name]));
  const { currencies, reportingScales } = useWorkspace();
  const client = useQueryClient();
  const query = useQuery<any>({
    queryKey: ['entity-assumptions', entity.id],
    queryFn: () => api(`/companies/${entity.id}/assumptions`),
  });
  const historyQuery = useQuery<any>({
    queryKey: ['entity-assumptions-history', entity.id],
    queryFn: () => api(`/companies/${entity.id}/assumptions/history`),
  });
  const [form, setForm] = useState<Record<string, string>>({});
  const [showHistory, setShowHistory] = useState(false);
  useEffect(() => {
    if (!query.data) return;
    const d = query.data;
    const str = (v: any) => (v === null || v === undefined ? '' : String(v));
    setForm({
      share_price: str(d.share_price),
      shares_outstanding: str(d.shares_outstanding),
      diluted_shares_outstanding: str(d.diluted_shares_outstanding),
      risk_free_rate: str(d.risk_free_rate),
      equity_beta: str(d.equity_beta),
      equity_risk_premium: str(d.equity_risk_premium),
      terminal_growth_rate: str(d.terminal_growth_rate),
      forecast_da_rate: str(d.forecast_da_rate),
      scheduled_ltd_repayment: str(d.scheduled_ltd_repayment),
      dividend_payout_ratio: str(d.dividend_payout_ratio),
      revenue_growth_y1: str(d.revenue_growth_y1),
      growth_fade_pp: str(d.growth_fade_pp),
      capex_pct_revenue: str(d.capex_pct_revenue),
      sti_market_yield: str(d.sti_market_yield),
      min_operating_cash_days: str(d.min_operating_cash_days),
      audit_materiality_pct: str(d.audit_materiality_pct),
      days_in_year: String(d.days_in_year ?? 365),
      ratio_basis: d.ratio_basis ?? 'average',
      score_convention: d.score_convention ?? 'strict',
      reporting_currency: d.reporting_currency ?? entity.functional_currency,
      reporting_scale: d.reporting_scale ?? 'UNITS',
      assumption_source: d.assumption_source ?? 'USER',
      validation_status: d.validation_status ?? 'VALID',
    });
  }, [query.data, entity.functional_currency]);

  const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));
  const save = useMutation({
    mutationFn: () => api(`/companies/${entity.id}/assumptions`, {
      method: 'PUT',
      body: {
        share_price: numOrNull(form.share_price ?? ''),
        shares_outstanding: numOrNull(form.shares_outstanding ?? ''),
        diluted_shares_outstanding: numOrNull(form.diluted_shares_outstanding ?? ''),
        risk_free_rate: numOrNull(form.risk_free_rate ?? ''),
        equity_beta: numOrNull(form.equity_beta ?? ''),
        equity_risk_premium: numOrNull(form.equity_risk_premium ?? ''),
        terminal_growth_rate: numOrNull(form.terminal_growth_rate ?? ''),
        forecast_da_rate: numOrNull(form.forecast_da_rate ?? ''),
        scheduled_ltd_repayment: numOrNull(form.scheduled_ltd_repayment ?? ''),
        dividend_payout_ratio: numOrNull(form.dividend_payout_ratio ?? ''),
        revenue_growth_y1: numOrNull(form.revenue_growth_y1 ?? ''),
        growth_fade_pp: numOrNull(form.growth_fade_pp ?? ''),
        capex_pct_revenue: numOrNull(form.capex_pct_revenue ?? ''),
        sti_market_yield: numOrNull(form.sti_market_yield ?? ''),
        min_operating_cash_days: numOrNull(form.min_operating_cash_days ?? ''),
        audit_materiality_pct: numOrNull(form.audit_materiality_pct ?? ''),
        days_in_year: Math.max(1, Math.min(366, Number(form.days_in_year || 365))),
        ratio_basis: (form.ratio_basis || 'average') as 'average' | 'closing',
        score_convention: (form.score_convention || 'strict') as 'strict' | 'workbook',
        reporting_currency: form.reporting_currency || entity.functional_currency,
        reporting_scale: form.reporting_scale || 'UNITS',
        assumption_source: (form.assumption_source || 'USER') as 'USER' | 'WORKBOOK_IMPORT' | 'SYSTEM_DEFAULT' | 'API' | 'LEDGER',
        validation_status: (form.validation_status || 'VALID') as 'VALID' | 'PENDING_REVIEW' | 'STALE',
      },
    }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['entity-assumptions', entity.id] });
      // The reporting scale and ratio basis live in the workspace context, so every screen picks them up at once.
      client.invalidateQueries({ queryKey: ['context'] });
      client.invalidateQueries({ queryKey: ['entity-assumptions-history', entity.id] });
      client.invalidateQueries({ queryKey: ['analysis-ratios'] });
      client.invalidateQueries({ queryKey: ['analysis', 'scores'] });
      client.invalidateQueries({ queryKey: ['treasury'] });
      client.invalidateQueries({ queryKey: ['formula-runs'] });
      onClose();
    },
  });

  const numField = (key: string, label: string, hint?: string) => (
    <Field key={key} label={label} hint={hint}>
      <input
        type="number"
        step="any"
        className="field w-full font-mono"
        value={form[key] ?? ''}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
      <Affects assumption={key} names={formulaNames} />
    </Field>
  );

  return (
    <Drawer title={`Financial & Valuation Assumptions · ${entity.name}`} onClose={onClose}>
      {query.isPending ? (
        <p className="text-[13px] text-ink-2">Loading saved assumptions…</p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
          <p className="text-[12px] text-ink-2">
            Rates use decimal form (e.g. <span className="font-mono">0.04</span> = 4%). Leave blank where unknown so dependent models explicitly report missing inputs instead of guessing zero.
          </p>
          <LedgerSuggestions entity={entity} onApply={(values) => setForm((f) => ({ ...f, ...values, assumption_source: 'LEDGER' }))} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {numField('share_price', `Share price (${entity.functional_currency})`)}
            {numField('shares_outstanding', 'Shares outstanding')}
            {numField('diluted_shares_outstanding', 'Weighted average diluted shares (for diluted EPS)')}
            {numField('risk_free_rate', 'Risk-free rate (decimal)')}
            {numField('equity_beta', 'Equity beta')}
            {numField('equity_risk_premium', 'Equity risk premium (decimal)')}
            {numField('terminal_growth_rate', 'Terminal growth rate (decimal)')}
            {numField('revenue_growth_y1', 'Year-1 revenue growth (decimal)')}
            {numField('growth_fade_pp', 'Annual growth fade (decimal)')}
            {numField('capex_pct_revenue', 'CapEx % of revenue (decimal)')}
            {numField('forecast_da_rate', 'D&A % of depreciable PP&E')}
            {numField('scheduled_ltd_repayment', 'Scheduled annual debt repayment')}
            {numField('dividend_payout_ratio', 'Dividend payout ratio (decimal)')}
            {numField('sti_market_yield', 'STI market yield (decimal)')}
            {numField('min_operating_cash_days', 'Min operating cash buffer (days)')}
            {numField('audit_materiality_pct', 'Audit materiality % of PBT')}
            {numField('days_in_year', 'Days in year basis (365/360)')}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12px]">
            <span>
              Version <strong>v{query.data?.assumption_version ?? 0}</strong> · Source: <strong>{query.data?.assumption_source ?? 'SYSTEM_DEFAULT'}</strong> · Status: <strong>{query.data?.validation_status ?? 'PENDING_REVIEW'}</strong>
            </span>
            <button type="button" className="text-accent hover:underline" onClick={() => setShowHistory((v) => !v)}>
              {showHistory ? 'Hide edit history' : `Audit history (${historyQuery.data?.history?.length ?? 0})`}
            </button>
          </div>
          {showHistory && (
            <div className="max-h-48 overflow-auto rounded-lg border border-slate-200 bg-white p-2.5 text-[12px] space-y-1.5">
              {(historyQuery.data?.history ?? []).length === 0 ? (
                <p className="text-ink-2">No assumption modifications recorded yet.</p>
              ) : (
                historyQuery.data.history.map((h: any) => (
                  <div key={h.id} className="border-b border-slate-100 pb-1 last:border-b-0">
                    <div className="flex justify-between font-medium">
                      <span>v{h.assumption_version} · {h.assumption_source} ({h.validation_status})</span>
                      <span className="font-mono text-[11px] text-ink-2">{String(h.changed_at).slice(0, 19).replace('T', ' ')}</span>
                    </div>
                    <p className="text-[11px] text-ink-2">
                      Changed: {(h.changed_fields ?? []).length ? h.changed_fields.join(', ') : 'Initial save'} {h.changed_by_name ? `by ${h.changed_by_name}` : ''}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Default ratio denominator basis">
              <select className="field w-full" value={form.ratio_basis ?? 'average'} onChange={(e) => setForm({ ...form, ratio_basis: e.target.value })}>
                <option value="average">Average (opening + closing) ÷ 2</option>
                <option value="closing">Closing balance (workbook parity)</option>
              </select>
            </Field>
            <Field label="Score calculation convention">
              <select className="field w-full" value={form.score_convention ?? 'strict'} onChange={(e) => setForm({ ...form, score_convention: e.target.value })}>
                <option value="strict">Strict (opening TA / full PP&amp;E / OPEX)</option>
                <option value="workbook">Workbook parity (closing TA / excl. Land &amp; R&amp;D)</option>
              </select>
            </Field>
            <Field label="Reporting currency (display/override)">
              <select className="field w-full" value={form.reporting_currency ?? entity.functional_currency} onChange={(e) => setForm({ ...form, reporting_currency: e.target.value })}>
                {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
              </select>
            </Field>
            <Field label="Reporting scale">
              <select className="field w-full" value={form.reporting_scale ?? 'UNITS'} onChange={(e) => setForm({ ...form, reporting_scale: e.target.value })}>
                {(reportingScales ?? []).map((sc) => <option key={sc.code} value={sc.code}>{sc.label}{sc.suffix ? ` (${sc.suffix})` : ''}</option>)}
              </select>
            </Field>
            <Field label="Assumption source">
              <select className="field w-full" value={form.assumption_source ?? 'USER'} onChange={(e) => setForm({ ...form, assumption_source: e.target.value })}>
                <option value="USER">Manual user entry</option>
                <option value="WORKBOOK_IMPORT">Workbook / model import</option>
                <option value="SYSTEM_DEFAULT">System default</option>
                <option value="API">API integration</option>
                <option value="LEDGER">Derived from the ledger</option>
              </select>
            </Field>
            <Field label="Validation status">
              <select className="field w-full" value={form.validation_status ?? 'VALID'} onChange={(e) => setForm({ ...form, validation_status: e.target.value })}>
                <option value="VALID">Validated</option>
                <option value="PENDING_REVIEW">Pending review</option>
                <option value="STALE">Stale / needs update</option>
              </select>
            </Field>
          </div>
          <FormError error={save.error} />
          <button className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Saving & recalculating…' : 'Save assumptions'}
          </button>
        </form>
      )}
    </Drawer>
  );
}

export default function EntitiesPage() {
  const { entities, jurisdictions, user } = useWorkspace();
  const [editing, setEditing] = useState<Entity | null | undefined>(undefined);
  const [assuming, setAssuming] = useState<Entity | null>(null);
  return (
    <>
      <PageHeader
        title="Entity Management"
        description="Each legal entity keeps its own books, currency, fiscal year and financial modeling assumptions."
        actions={<button className="btn btn-primary" onClick={() => setEditing(null)}><Plus size={15} aria-hidden /> New entity</button>}
      />
      <Card>
        <div className="overflow-auto">
          <table className="fin-table">
            <thead><tr><th>Name</th><th>Country</th><th>Currency</th><th>Fiscal year starts</th><th>Standard</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {entities.map((e) => (
                <tr key={e.id}>
                  <td className="font-medium">{e.name}</td>
                  <td>{jurisdictions.find((j) => j.code === e.jurisdiction_code)?.name ?? e.jurisdiction_code}</td>
                  <td>{e.functional_currency}</td>
                  <td>{monthName(e.fiscal_year_start_month, user.locale)}</td>
                  <td>{e.accounting_standard}</td>
                  <td className="space-x-3 text-end">
                    <button className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => setAssuming(e)}>
                      <SlidersHorizontal size={13} aria-hidden /> Assumptions
                    </button>
                    <button className="text-accent hover:underline" onClick={() => setEditing(e)}>Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {editing !== undefined && <EntityForm entity={editing} onClose={() => setEditing(undefined)} />}
      {assuming && <AssumptionsDrawer entity={assuming} onClose={() => setAssuming(null)} />}
    </>
  );
}
