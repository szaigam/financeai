'use client';

import { AlertCircle, CheckCircle2, FileSpreadsheet, X } from 'lucide-react';

interface CrossCheck { sheet: string; against: string; compared: number; agreed: number; differences: string[]; note: string }

interface SheetReport {
  sheet: string;
  kind_code: string | null;
  lines: number;
  columns: number;
  balanced?: boolean | null;
  skipped?: string | null;
  hidden?: boolean;
  note?: string;
  check?: CrossCheck;
}

interface FileReport {
  file: string;
  sheets?: SheetReport[];
  all_sheets?: { name: string; hidden: boolean; rows: number }[];
  frequency_code?: string | null;
  error?: string;
  auto_map?: { mapped: number; created: any[]; unmatched: string[]; to_review?: number };
}

export interface UploadSummaryProps {
  summary: { files?: FileReport[]; auto_map?: { mapped: number; created: any[]; unmatched: string[]; to_review?: number } };
  options?: any;
  currentEntityName?: string;
  /** Reads the file again, taking only the named worksheet. */
  onReadSheet?: (file: string, sheet: string) => void;
  onDismiss: () => void;
}

const ROLE: Record<string, { label: string; tone: string }> = {
  POSTED: { label: 'Posted from', tone: 'bg-positive-soft text-positive' },
  CHECK: { label: 'Checks', tone: 'bg-accent-soft text-accent' },
  STATEMENT: { label: 'Statement', tone: 'bg-positive-soft text-positive' },
  REFERENCE: { label: 'Reference', tone: 'bg-subtle text-ink-2' },
  SCHEDULE: { label: 'Schedule', tone: 'bg-subtle text-ink-2' },
  SKIPPED: { label: 'Not read', tone: 'bg-warning-soft text-warning' },
};

function roleOf(s: SheetReport) {
  if (s.check) return 'CHECK';
  if (s.kind_code === 'REFERENCE') return 'REFERENCE';
  if (s.kind_code === 'SCHEDULE' || s.kind_code === 'LEDGER') return s.kind_code === 'LEDGER' ? 'CHECK' : 'SCHEDULE';
  if (s.skipped) return 'SKIPPED';
  return s.kind_code === 'TRIAL_BALANCE' ? 'POSTED' : 'STATEMENT';
}

/** What reading each file did with each worksheet: which one posts, which ones check it, and which were set aside and why. */
export function UploadSummaryCard({ summary, onReadSheet, onDismiss }: UploadSummaryProps) {
  const files = summary.files ?? [];
  const failed = files.filter((f) => f.error);
  const auto = summary.auto_map;
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line bg-subtle/50 px-4 py-3">
        <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          {failed.length && failed.length === files.length ? <AlertCircle size={16} className="text-negative" /> : <FileSpreadsheet size={16} className="text-accent" />}
          {failed.length === files.length && files.length ? 'The file could not be read' : 'What was read'}
        </span>
        <button onClick={onDismiss} className="rounded-lg p-1 text-ink-3 hover:bg-subtle hover:text-ink" aria-label="Dismiss summary"><X size={16} /></button>
      </div>
      {files.map((f) => (
        <div key={f.file} className="border-b border-line px-4 py-3 last:border-b-0">
          <p className="text-[13px] font-medium text-ink">{f.file}{f.frequency_code && <span className="ms-2 text-[12px] font-normal text-ink-2">· each column covers {f.frequency_code.toLowerCase().replace('_', ' ')}</span>}</p>
          {f.error ? <p className="mt-1 text-[13px] text-negative">{f.error}</p> : (
            <ul className="mt-2 space-y-1.5">
              {(f.sheets ?? []).map((s) => {
                const role = ROLE[roleOf(s)];
                const canChoose = onReadSheet && (f.all_sheets?.length ?? 0) > 1 && roleOf(s) !== 'POSTED' && ['TRIAL_BALANCE', null].includes(s.kind_code) && !s.hidden;
                return (
                  <li key={s.sheet} className="flex flex-wrap items-start gap-2 text-[13px]">
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${role.tone}`}>{role.label}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium text-ink">{s.sheet}</span>
                      {s.lines > 0 && <span className="text-ink-2"> · {s.lines} {s.kind_code === 'LEDGER' ? 'postings' : 'lines'}{s.columns > 0 ? ` · ${s.columns} period(s)` : ''}</span>}
                      {s.balanced === false && <span className="text-negative"> · does not balance</span>}
                      {s.check && (
                        <span className={s.check.agreed === s.check.compared ? 'text-positive' : 'text-warning'}>
                          {' '}· {s.check.compared ? `${s.check.agreed} of ${s.check.compared} figures agree` : 'no period in common'}
                        </span>
                      )}
                      {(s.note || s.skipped) && <span className="block text-[12px] text-ink-2">{s.note ?? s.skipped}</span>}
                      {s.check?.differences?.length ? <span className="block text-[12px] text-warning">{s.check.differences.slice(0, 3).join('; ')}</span> : null}
                    </span>
                    {canChoose && <button type="button" className="btn btn-sm" onClick={() => onReadSheet!(f.file, s.sheet)}>Post from this sheet instead</button>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
      {auto && (auto.mapped > 0 || auto.created.length > 0 || auto.unmatched.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-subtle/30 px-4 py-2.5 text-[12px] text-ink-2">
          <span className="inline-flex items-center gap-1"><CheckCircle2 size={13} className="text-positive" /> {auto.mapped} line(s) mapped automatically</span>
          {auto.created.length > 0 && <span>{auto.created.length} new account(s) added to the chart of accounts</span>}
          {(auto.to_review ?? 0) > 0 && <span className="text-warning">{auto.to_review} suggestion(s) to confirm</span>}
          {auto.unmatched.length > 0 && <span className="text-warning">{auto.unmatched.length} line(s) need a choice: {auto.unmatched.slice(0, 5).join(', ')}{auto.unmatched.length > 5 ? '…' : ''}</span>}
        </div>
      )}
    </div>
  );
}
