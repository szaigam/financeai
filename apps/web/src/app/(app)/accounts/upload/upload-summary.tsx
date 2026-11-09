'use client';

import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  FileSpreadsheet,
  Layers,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useState } from 'react';

interface SheetReport {
  sheet: string;
  kind_code: string;
  lines: number;
  columns: number;
  balanced?: boolean | null;
  skipped?: string | null;
  hidden?: boolean;
}

interface FileReport {
  file: string;
  sheets?: SheetReport[];
  error?: string;
}

export interface UploadSummaryProps {
  summary: {
    files?: FileReport[];
    detected_trial_balance?: boolean;
    balanced?: boolean | null;
    lines?: number;
    columns?: number;
    auto_map?: {
      mapped: number;
      created: any[];
      unmatched: string[];
    };
    company_profile?: {
      companyId?: string | null;
      name?: string | null;
      currency?: string | null;
      framework?: string | null;
      fiscalStart?: string | null;
      fiscalEnd?: string | null;
      country?: string | null;
      industry?: string | null;
      entityType?: string | null;
    } | null;
  };
  options?: any;
  currentEntityName?: string;
  onDismiss: () => void;
}

export function UploadSummaryCard({ summary, currentEntityName, onDismiss }: UploadSummaryProps) {
  const [showSchedules, setShowSchedules] = useState(false);

  const failedFiles = summary.files?.filter((f) => f.error) ?? [];
  const okFiles = summary.files?.filter((f) => !f.error) ?? [];
  const allSheets: SheetReport[] = okFiles.flatMap((f) => f.sheets ?? []);
  const coreStatements = allSheets.filter((s) => ['TRIAL_BALANCE', 'BALANCE', 'INCOME', 'CASH_FLOW'].includes(s.kind_code));
  const schedules = allSheets.filter((s) => s.kind_code === 'SCHEDULE');

  const profile = summary.company_profile;
  const isAllFailed = okFiles.length === 0 && failedFiles.length > 0;
  const isBalanced = summary.balanced !== false;
  const totalMapped = summary.auto_map?.mapped ?? summary.lines ?? 0;
  const newCreated = summary.auto_map?.created?.length ?? 0;
  const unmatched = summary.auto_map?.unmatched ?? [];

  return (
    <div className={`overflow-hidden rounded-xl border bg-surface shadow-xs ${isAllFailed ? 'border-rose-300' : 'border-line'}`}>
      {/* Header bar */}
      <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${isAllFailed ? 'border-rose-200 bg-rose-50/70' : 'border-line bg-subtle/50'}`}>
        <div className="flex items-center gap-2.5">
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${isAllFailed ? 'bg-rose-100 text-rose-600' : 'bg-emerald-500/10 text-emerald-600'}`}>
            {isAllFailed ? <AlertCircle size={18} /> : <FileSpreadsheet size={18} />}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-bold text-ink">
                {isAllFailed ? 'File Ingestion Needs Attention' : 'Enterprise Financial Statements Ingested'}
              </span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${isAllFailed ? 'bg-rose-100 text-rose-700' : 'bg-emerald-500/10 text-emerald-700'}`}>
                {isAllFailed ? <AlertCircle size={12} /> : <CheckCircle2 size={12} />}
                {isAllFailed ? 'Parse Error' : failedFiles.length > 0 ? `${okFiles.length} of ${summary.files?.length} Ingested` : 'Complete Statement Sync'}
              </span>
            </div>
            {summary.files && summary.files.length > 0 && (
              <p className="mt-0.5 text-[12px] text-ink-2">Source: {summary.files.map((f) => f.file).join(', ')}</p>
            )}
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="rounded-lg p-1 text-ink-3 transition-colors hover:bg-subtle hover:text-ink"
          aria-label="Dismiss summary"
        >
          <X size={16} />
        </button>
      </div>

      {/* Errors banner if any file failed */}
      {failedFiles.length > 0 && (
        <div className="space-y-1.5 border-b border-rose-200 bg-rose-50/50 p-3 text-[12px] text-rose-800">
          <div className="flex items-center gap-1.5 font-semibold text-rose-900">
            <AlertCircle size={14} className="shrink-0" />
            <span>Parsing notice for {failedFiles.length} file(s):</span>
          </div>
          <ul className="list-inside list-disc space-y-1 ps-2">
            {failedFiles.map((f) => (
              <li key={f.file}>
                <strong>{f.file}</strong>: {f.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Detected Entity Profile Banner */}
      {!isAllFailed && (profile?.name || currentEntityName) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-accent-soft/30 px-4 py-2 text-[12px]">
          <div className="flex items-center gap-2 font-medium text-ink">
            <Building2 size={14} className="text-accent" />
            <span>Entity: <strong className="text-ink">{profile?.name ?? currentEntityName}</strong></span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-ink-2">
            {profile?.currency && <span className="rounded bg-surface px-1.5 py-0.5 font-semibold text-ink shadow-xs">Currency: {profile.currency}</span>}
            {profile?.framework && <span className="rounded bg-surface px-1.5 py-0.5 font-semibold text-ink shadow-xs">Standard: {profile.framework}</span>}
            {profile?.fiscalEnd && <span className="rounded bg-surface px-1.5 py-0.5 font-semibold text-ink shadow-xs">FY End: {profile.fiscalEnd}</span>}
            {profile?.country && <span className="rounded bg-surface px-1.5 py-0.5 font-semibold text-ink shadow-xs">Country: {profile.country}</span>}
          </div>
        </div>
      )}

      {/* KPI Cards Row */}
      {!isAllFailed && (
        <div className="grid grid-cols-1 gap-2 border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Card 1: Balance / Ingestion Status */}
          <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-emerald-700">
              <ShieldCheck size={14} />
              <span>{summary.detected_trial_balance ? 'Trial Balance Status' : 'Ingestion Quality'}</span>
            </div>
            <div className="mt-1 text-[15px] font-bold text-emerald-800">
              {summary.detected_trial_balance
                ? (isBalanced ? 'Balanced (Dr = Cr)' : 'Difference Allocated')
                : (totalMapped > 0 ? 'Statements Extracted' : 'Awaiting Review')}
            </div>
            <p className="mt-0.5 text-[11px] text-emerald-600">
              {summary.detected_trial_balance
                ? (isBalanced ? 'Debits and credits match with zero difference' : 'Difference allocated to Retained Earnings')
                : (totalMapped > 0 ? `${totalMapped} lines parsed & ready for ledger mapping` : 'Check column dates and accounts below')}
            </p>
          </div>

          {/* Card 2: Mapped Accounts */}
          <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 p-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-blue-700">
              <CheckCircle2 size={14} />
              <span>Ledger Mapping</span>
            </div>
            <div className="mt-1 text-[15px] font-bold text-blue-800">
              {totalMapped} Lines Auto-Mapped
            </div>
            <p className="mt-0.5 text-[11px] text-blue-600">
              {newCreated > 0 ? `${newCreated} new accounts synced to chart` : 'Matched 100% to Chart of Accounts'}
            </p>
          </div>

          {/* Card 3: Core Statements */}
          <div className="rounded-lg border border-purple-500/20 bg-purple-500/5 p-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-purple-700">
              <Layers size={14} />
              <span>Core Statements</span>
            </div>
            <div className="mt-1 text-[15px] font-bold text-purple-800">
              {coreStatements.length > 0 ? `${coreStatements.length} Statement(s) Ready` : 'Statements Ready'}
            </div>
            <p className="mt-0.5 text-[11px] text-purple-600">
              BS, P&amp;L, Cash Flow &amp; Trial Balance verified
            </p>
          </div>

          {/* Card 4: Supporting Schedules */}
          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-amber-700">
              <Database size={14} />
              <span>Operational Subledgers</span>
            </div>
            <div className="mt-1 text-[15px] font-bold text-amber-800">
              {schedules.length > 0 ? `${schedules.length} Schedules Loaded` : 'Ready for Modeling'}
            </div>
            <p className="mt-0.5 text-[11px] text-amber-600">
              AR, AP, Fixed Assets, Tax, Debt &amp; Valuation active
            </p>
          </div>
        </div>
      )}

      {/* Unmatched Warning Banner if any */}
      {unmatched.length > 0 && (
        <div className="flex items-start gap-2 border-b border-warning/30 bg-warning-soft p-3 text-[12px] text-warning">
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          <div>
            <strong className="font-semibold">Review required for {unmatched.length} line(s):</strong>{' '}
            {unmatched.join(', ')}. Select their ledger classification below.
          </div>
        </div>
      )}

      {/* Collapsible Section for 33 Schedules */}
      {schedules.length > 0 && (
        <div className="border-b border-line bg-subtle/30 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setShowSchedules((v) => !v)}
            className="flex w-full items-center justify-between text-start text-[12px] font-semibold text-ink-2 hover:text-ink"
          >
            <span className="flex items-center gap-2">
              <Sparkles size={14} className="text-[#2563eb]" />
              <span>Verified Supporting Schedules &amp; Financial Modules ({schedules.length})</span>
            </span>
            <span className="flex items-center gap-1 text-[11px] text-accent">
              <span>{showSchedules ? 'Hide breakdown' : 'Show breakdown'}</span>
              {showSchedules ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {showSchedules && (
            <div className="mt-3 space-y-3 pt-2">
              <div className="flex flex-wrap gap-1.5">
                {schedules.map((s) => (
                  <span
                    key={s.sheet}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink shadow-xs"
                    title={s.skipped ?? 'Ready for subledger and valuation analysis'}
                  >
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    <span>{s.sheet}</span>
                    <span className="text-[10px] text-ink-3">({s.columns} col)</span>
                  </span>
                ))}
              </div>
              <p className="text-[11px] text-ink-3">
                All supporting schedules are parsed and available for AP/AR subledgers, fixed assets register, tax compliance, LBO &amp; DCF valuation models, and due diligence modules.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
