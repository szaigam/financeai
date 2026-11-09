'use client';

import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Building2,
  Calendar,
  ChevronDown,
  Coins,
  Filter,
  Layers,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { type Entity, type Period, useWorkspace } from '@/lib/context';

export type RangeGrain = 'MTD' | 'QTD' | 'YTD';
export type ReportingBasis = 'actual' | 'budget' | 'forecast';
export type ComparisonMode = 'previous' | 'year' | 'budget' | 'forecast';

export interface DashboardFilterState {
  range: RangeGrain;
  basis: ReportingBasis;
  comparison: ComparisonMode;
  dimensionId: string | null;
  targetCurrency: string | null;
  isConsolidated: boolean;
}

interface Dimension {
  id: string;
  type_code: string;
  type_label: string;
  code: string;
  name: string;
  is_active: boolean;
}

interface ConsolidationGroup {
  id: string;
  code: string;
  name: string;
  parent_entity_id: string;
  parent_name: string;
}

interface Props {
  filters: DashboardFilterState;
  onChange: (next: DashboardFilterState) => void;
  conversionInfo?: {
    target_currency: string;
    rate: string;
    rate_date: string;
    source: string;
  } | null;
  className?: string;
}

export function DashboardFilters({ filters, onChange, conversionInfo, className = '' }: Props) {
  const { tenant, entity, entities, period, periods, currencies, setEntityId, setPeriodId } = useWorkspace();
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Fetch dimensions for Department / Cost Centre filtering
  const dimensionsQuery = useQuery<Dimension[]>({
    queryKey: ['dimensions'],
    queryFn: () => api('/dimensions'),
    staleTime: 60_000,
  });

  // Fetch consolidation groups
  const groupsQuery = useQuery<ConsolidationGroup[]>({
    queryKey: ['consolidation-groups'],
    queryFn: () => api('/consolidation/groups'),
    staleTime: 60_000,
  });

  const dimensions = dimensionsQuery.data ?? [];
  const groups = groupsQuery.data ?? [];
  const activeDimensions = dimensions.filter((d) => d.is_active);

  const resetFilters = () => {
    onChange({
      range: 'MTD',
      basis: 'actual',
      comparison: 'previous',
      dimensionId: null,
      targetCurrency: null,
      isConsolidated: false,
    });
  };

  const isFiltered = Boolean(
    filters.dimensionId ||
    (filters.targetCurrency && filters.targetCurrency !== entity.functional_currency) ||
    filters.basis !== 'actual' ||
    filters.comparison !== 'previous' ||
    filters.isConsolidated
  );

  return (
    <div className={`rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-xs ${className}`}>
      {/* Top Primary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Organization badge */}
          <span className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F7F9FC] px-2.5 py-1 text-[12px] font-semibold text-[#172B4D]">
            <Building2 size={13} className="text-[#2563EB]" />
            <span className="text-[#64748B]">Org:</span> {tenant.name}
          </span>

          {/* Company / Entity Selector */}
          <label className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[12px] font-semibold text-[#172B4D] hover:border-slate-300 transition cursor-pointer">
            <span className="text-[#64748B]">Entity:</span>
            <select
              aria-label="Select Entity"
              className="bg-transparent text-[13px] font-semibold text-[#172B4D] outline-none cursor-pointer"
              value={entity.id}
              onChange={(e) => setEntityId(e.target.value)}
            >
              {entities.map((ent) => (
                <option key={ent.id} value={ent.id}>
                  {ent.name} ({ent.functional_currency})
                </option>
              ))}
            </select>
          </label>

          {/* Consolidated vs Standalone toggle if groups exist */}
          {groups.length > 0 && (
            <button
              type="button"
              onClick={() => onChange({ ...filters, isConsolidated: !filters.isConsolidated })}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-semibold transition ${
                filters.isConsolidated
                  ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]'
                  : 'border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#172B4D]'
              }`}
              title="Toggle Consolidated Group View"
            >
              <Layers size={13} />
              {filters.isConsolidated ? 'Consolidated Group' : 'Standalone'}
            </button>
          )}

          {/* Period Selector */}
          <label
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-semibold transition cursor-pointer ${
              period?.has_postings
                ? 'border-emerald-300 bg-emerald-50/40 text-emerald-900'
                : 'border-[#E2E8F0] bg-white text-[#172B4D] hover:border-slate-300'
            }`}
          >
            <Calendar size={13} className={period?.has_postings ? 'text-emerald-600' : 'text-[#64748B]'} />
            <span className={period?.has_postings ? 'text-emerald-700' : 'text-[#64748B]'}>Period:</span>
            <select
              aria-label="Select Accounting Period"
              className="bg-transparent text-[13px] font-semibold outline-none cursor-pointer"
              value={period?.id ?? ''}
              onChange={(e) => setPeriodId(e.target.value)}
              disabled={!periods.length}
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.has_postings ? ' ★ (Active Data)' : ''}
                  {p.status === 'CLOSED' ? ' [Closed]' : ''}
                </option>
              ))}
            </select>
          </label>

          {/* Range grain MTD / QTD / YTD */}
          <div role="tablist" aria-label="Reporting Range" className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F7F9FC] p-0.5">
            {(['MTD', 'QTD', 'YTD'] as RangeGrain[]).map((r) => (
              <button
                key={r}
                role="tab"
                aria-selected={filters.range === r}
                onClick={() => onChange({ ...filters, range: r })}
                className={`rounded-md px-2.5 py-1 text-[12px] font-semibold transition ${
                  filters.range === r
                    ? 'bg-[#2563EB] text-white shadow-2xs'
                    : 'text-[#64748B] hover:text-[#172B4D]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* Right side controls: Currency, Accounting Standard, Filter Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Currency Selector */}
          <label className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[12px] font-semibold text-[#172B4D] hover:border-slate-300 transition cursor-pointer">
            <Coins size={13} className="text-[#64748B]" />
            <span className="text-[#64748B]">Currency:</span>
            <select
              aria-label="Select Currency"
              className="min-w-0 max-w-[11rem] bg-transparent text-[13px] font-semibold text-[#172B4D] outline-none cursor-pointer"
              value={filters.targetCurrency ?? entity.functional_currency}
              onChange={(e) => {
                const val = e.target.value;
                onChange({
                  ...filters,
                  targetCurrency: val === entity.functional_currency ? null : val,
                });
              }}
            >
              <option value={entity.functional_currency}>
                {entity.functional_currency} (Functional)
              </option>
              {currencies
                .filter((c) => c.code !== entity.functional_currency)
                .map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} - {c.name}
                  </option>
                ))}
            </select>
          </label>

          {/* Accounting Standard Badge */}
          <span
            className="rounded-lg border border-[#E2E8F0] bg-[#F7F9FC] px-2.5 py-1 text-[11px] font-semibold text-[#64748B]"
            title={`Accounting Standard: ${entity.accounting_standard}`}
          >
            {entity.standard_code || 'IFRS'}
          </span>

          {/* Advanced Filters Button */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1 text-[12px] font-semibold transition ${
              showAdvanced || isFiltered
                ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]'
                : 'border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#172B4D]'
            }`}
          >
            <SlidersHorizontal size={13} />
            Filters {isFiltered ? '(Active)' : ''}
            <ChevronDown size={13} className={`transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
          </button>

          {/* Reset Filters button */}
          {isFiltered && (
            <button
              type="button"
              onClick={resetFilters}
              className="flex items-center gap-1 text-[12px] font-medium text-[#B91C1C] hover:underline"
              title="Reset all filters to default"
            >
              <RotateCcw size={12} /> Reset
            </button>
          )}
        </div>
      </div>

      {/* Conversion Notice Banner */}
      {conversionInfo && filters.targetCurrency && filters.targetCurrency !== entity.functional_currency && (
        <div className="mt-2.5 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[12px] text-amber-900">
          <span className="flex items-center gap-2">
            <ArrowLeftRight size={13} className="text-amber-700" />
            <span>
              Values converted from <b>{entity.functional_currency}</b> to <b>{conversionInfo.target_currency}</b> at rate <b>{conversionInfo.rate}</b> (Date: {conversionInfo.rate_date})
            </span>
          </span>
          <span className="text-[11px] font-medium text-amber-800">Source: {conversionInfo.source}</span>
        </div>
      )}

      {/* Advanced Filters Expandable Drawer */}
      {showAdvanced && (
        <div className="mt-3 border-t border-[#E2E8F0] pt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Dimension: Department / Cost Centre */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
              Department / Cost Centre
            </label>
            <select
              aria-label="Department or Cost Centre"
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[13px] font-medium text-[#172B4D] outline-none focus:border-[#2563EB]"
              value={filters.dimensionId ?? ''}
              onChange={(e) => onChange({ ...filters, dimensionId: e.target.value ? e.target.value : null })}
            >
              <option value="">All Departments & Cost Centres</option>
              {activeDimensions.map((d) => (
                <option key={d.id} value={d.id}>
                  [{d.type_label || d.type_code}] {d.code} - {d.name}
                </option>
              ))}
            </select>
          </div>

          {/* Reporting Basis: Actual vs Budget vs Forecast */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
              Reporting Basis
            </label>
            <select
              aria-label="Reporting Basis"
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[13px] font-medium text-[#172B4D] outline-none focus:border-[#2563EB]"
              value={filters.basis}
              onChange={(e) => onChange({ ...filters, basis: e.target.value as ReportingBasis })}
            >
              <option value="actual">Actual Financials</option>
              <option value="budget">Budgeted Targets</option>
              <option value="forecast">Forecast Estimates</option>
            </select>
          </div>

          {/* Comparison Baseline */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
              Comparison Period
            </label>
            <select
              aria-label="Comparison Baseline"
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[13px] font-medium text-[#172B4D] outline-none focus:border-[#2563EB]"
              value={filters.comparison}
              onChange={(e) => onChange({ ...filters, comparison: e.target.value as ComparisonMode })}
            >
              <option value="previous">Previous Period (MoM / QoQ)</option>
              <option value="year">Prior Year Same Period (YoY)</option>
              <option value="budget">Against Approved Budget</option>
              <option value="forecast">Against Latest Forecast</option>
            </select>
          </div>

          {/* Scope Indicator */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
              Active Scope
            </label>
            <div className="mt-1 flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F7F9FC] px-2.5 py-1.5 text-[12px] font-semibold text-[#172B4D]">
              <span>{filters.isConsolidated ? 'Consolidated Group' : entity.name}</span>
              <span className="text-[11px] text-[#64748B]">{filters.range}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
