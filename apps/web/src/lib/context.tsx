'use client';

import { useQuery } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { EmptyWorkspaceOnboarding } from '@/components/empty-workspace-onboarding';

export interface Entity {
  id: string; name: string; jurisdiction_code: string; functional_currency: string;
  fiscal_year_start_month: number; standard_code: string; accounting_standard: string; minor_units: number;
  legal_name?: string | null; registration_number?: string | null; status_code?: string;
  /** How amounts are shown: a code from reportingScales; ratio basis the company chose (null: each ratio's own). */
  reporting_scale?: string; ratio_basis?: string | null;
}
export interface Period { id: string; name: string; start_date: string; end_date: string; status: string; has_postings?: boolean }
interface Coded { code: string; name: string }
export interface Module {
  code: string; parent_code: string | null; label: string; icon: string | null; route: string | null; permission_code: string | null;
  description?: string | null;
  /** A heading inside the group that this item sits under (modules.nav_section); null for the group's first items. */
  nav_section?: string | null;
}
interface ContextData {
  tenant: { id: string; name: string };
  user: {
    id: string; name: string; email: string; locale: string; timeZone: string; roles: string[];
    /** From organisation roles; they apply in orgEntityIds (null: every company). */
    permissions: string[]; orgEntityIds: string[] | null;
    /** From roles held for one company, by company. */
    entityPermissions: Record<string, string[]>;
    isOperator?: boolean;
    impersonation?: {
      isImpersonated: boolean;
      operatorId: string;
      operatorName: string;
      scope: string;
      expiresAt: number | null;
    } | null;
  };
  entities: Entity[];
  currencies: { code: string; name: string; minor_units: number }[];
  jurisdictions: Coded[];
  standards: Coded[];
  subtypes: { code: string; label: string; account_type: string; default_cash_flow_tag: string }[];
  cashFlowTags: { code: string; label: string }[];
  dimensionTypes: { code: string; label: string }[];
  /** Platform roles, then the organisation's own (is_custom), which it can edit under Roles & Access. */
  roles: { code: string; name: string; description: string; is_custom: boolean }[];
  /** ORGANISATION permissions cover data the whole organisation shares and cannot be held for one company. */
  permissions: { code: string; description: string; scope: 'ORGANISATION' | 'COMPANY' }[];
  rolePermissions: { role_code: string; permission_code: string }[];
  modules: Module[];
  subledgers: {
    code: string; label: string; party_label: string; party_plural: string; document_plural: string;
    settlement_label: string; settlement_plural: string;
  }[];
  documentTypes: { code: string; ledger_code: string; label: string; direction: number; is_system: boolean }[];
  taxTypes: { code: string; label: string }[];
  filingFrequencies: { code: string; label: string }[];
  depreciationMethods: { code: string; label: string; needs_rate: number; needs_units: number }[];
  costingMethods: { code: string; label: string }[];
  itemTypes: { code: string; label: string }[];
  stockTypes: { code: string; label: string; flow: string; needs_offset: number }[];
  /** Units to billions, with lakhs and crores: divisor (decimal string) and suffix for each. */
  reportingScales?: { code: string; label: string; divisor: string; suffix: string }[];
}
/** The range a report covers, what it is compared with, and which balances balance-based ratios use. */
export type ReportRange = 'period' | 'ytd' | 'ltm';
export type Comparison = 'year' | 'previous';
export type CalculationBasis = 'default' | 'closing' | 'average';

interface Workspace extends ContextData {
  entity: Entity;
  period: Period | null;
  periods: Period[];
  setEntityId: (id: string) => void;
  setPeriodId: (id: string) => void;
  /** One choice for every analysis screen, kept across pages and visits. */
  range: ReportRange; setRange: (r: ReportRange) => void;
  comparison: Comparison; setComparison: (c: Comparison) => void;
  /** 'default': the company's chosen basis (else each ratio's own); 'closing' or 'average' override it. */
  basis: CalculationBasis; setBasis: (b: CalculationBasis) => void;
  /** Whether the user may do this in the company being viewed. */
  can: (permission: string) => boolean;
}

const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur']);
const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return value;
}

/** The workspace where there is one, else null: for shared components (charts) that can also render outside it. */
export function useOptionalWorkspace(): Workspace | null {
  return useContext(WorkspaceContext);
}

const remembered = (key: string) => (typeof window === 'undefined' ? null : window.localStorage.getItem(key));

export function WorkspaceProvider({ children, loading, failed }: {
  children: ReactNode; loading: ReactNode; failed: (error: Error, retry: () => void) => ReactNode;
}) {
  const context = useQuery({ queryKey: ['context'], queryFn: () => api<ContextData>('/context') });
  const [entityId, setEntityId] = useState<string | null>(null);
  const [periodId, setPeriodId] = useState<string | null>(null);
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const v = remembered(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  };
  const [range, setRange] = useState<ReportRange>(() => pick('workspace.range', ['period', 'ytd', 'ltm'] as const, 'ytd'));
  const [comparison, setComparison] = useState<Comparison>(() => pick('workspace.comparison', ['year', 'previous'] as const, 'year'));
  const [basis, setBasis] = useState<CalculationBasis>(() => pick('workspace.basis', ['default', 'closing', 'average'] as const, 'default'));

  const entity = useMemo(() => {
    const entities = context.data?.entities ?? [];
    const wanted = entityId ?? remembered('workspace.entity');
    if (wanted) {
      const match = entities.find((e) => e.id === wanted);
      if (match) return match;
    }
    // Otherwise the first active company; archived ones are listed last by the API.
    return entities.find((e) => e.status_code !== 'ARCHIVED') ?? entities[0];
  }, [context.data, entityId]);

  // The same rule the API applies: organisation roles where the user's company access reaches, company roles in their company.
  const holds = (permission: string, entityId: string | undefined) => {
    const user = context.data?.user;
    if (!user || !entityId) return false;
    return (user.permissions.includes(permission) && (user.orgEntityIds === null || user.orgEntityIds.includes(entityId)))
      || (user.entityPermissions[entityId] ?? []).includes(permission);
  };
  const canRead = holds('ledger.read', entity?.id);
  const periodsQuery = useQuery({
    queryKey: ['periods', entity?.id],
    queryFn: () => api<Period[]>(`/periods?entityId=${entity!.id}`),
    enabled: Boolean(entity) && canRead,
  });
  const periods = periodsQuery.data ?? [];

  // Default to the latest finished period that holds figures, so uploaded statements for an earlier year show at once;
  // failing that, the latest finished period, not the open month with partial numbers.
  const period = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const wanted = periodId ?? remembered(`workspace.period.${entity?.id}`);
    const foundWanted = wanted ? periods.find((p) => p.id === wanted) : null;
    if (periodId && foundWanted) return foundWanted;
    if (foundWanted && foundWanted.has_postings) return foundWanted;
    const postedPeriod = periods.find((p) => p.has_postings);
    if (postedPeriod) return postedPeriod;
    return foundWanted ?? periods.find((p) => p.end_date < today) ?? periods[0] ?? null;
  }, [periods, periodId, entity?.id]);

  useEffect(() => {
    if (context.data) {
      document.documentElement.lang = context.data.user.locale;
      document.documentElement.dir = RTL_LANGUAGES.has(context.data.user.locale.split('-')[0]) ? 'rtl' : 'ltr';
    }
  }, [context.data]);

  if (context.error) return <>{failed(context.error as Error, () => context.refetch())}</>;
  if (!context.data || (entity && canRead && periodsQuery.isPending)) return <>{loading}</>;
  if (!entity) return <EmptyWorkspaceOnboarding data={context.data as any} onCreated={() => context.refetch()} />;

  const value: Workspace = {
    ...context.data,
    entity,
    period,
    periods,
    setEntityId: (id) => {
      window.localStorage.setItem('workspace.entity', id);
      setEntityId(id);
      setPeriodId(null);
    },
    setPeriodId: (id) => {
      window.localStorage.setItem(`workspace.period.${entity.id}`, id);
      setPeriodId(id);
    },
    range, setRange: (r) => { window.localStorage.setItem('workspace.range', r); setRange(r); },
    comparison, setComparison: (c) => { window.localStorage.setItem('workspace.comparison', c); setComparison(c); },
    basis, setBasis: (b) => { window.localStorage.setItem('workspace.basis', b); setBasis(b); },
    /** Whether the user may do this in the company being viewed. */
    can: (permission) => holds(permission, entity.id),
  };
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
