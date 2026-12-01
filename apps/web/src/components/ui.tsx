'use client';

import {
  AlertTriangle, Ban, CheckCircle2, CircleDashed, Clock3, FileEdit, Info, RotateCcw, X, XCircle, type LucideIcon,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState, isValidElement } from 'react';
import { ApiError, formatMoney, humanize } from '@/lib/api';
import { useOptionalWorkspace, useWorkspace } from '@/lib/context';
import { useMenuPage } from '@/lib/menu-page';

export function PageHeader({
  title,
  description,
  actions,
  icon: Icon,
  breadcrumb,
  badge,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: LucideIcon | ReactNode;
  breadcrumb?: ReactNode;
  badge?: ReactNode;
}) {
  // On a menu page the menu (modules table) names it: the title matches the sidebar on every page, the menu description
  // stands in where the page gives none, the group icon where it has none,
  // and the shell already shows the breadcrumb. Record pages below a menu address keep their own title.
  const menu = useMenuPage();
  const fromMenu = Boolean(menu.page && !menu.deeper);
  if (fromMenu) {
    title = menu.page!.label;
    description = description ?? menu.page!.description ?? undefined;
    breadcrumb = undefined;
  }
  Icon = Icon ?? menu.icon ?? undefined;
  return (
    <>
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3.5">
        {Icon && (
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-50/90 text-accent border border-blue-100/70 shadow-2xs">
            {isValidElement(Icon) ? Icon : (() => { const C = Icon as LucideIcon; return <C size={22} aria-hidden />; })()}
          </div>
        )}
        <div>
          {breadcrumb && <div className="mb-1 text-[12px] font-medium text-slate-500">{breadcrumb}</div>}
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
            {badge}
          </div>
          {description && <p className="mt-0.5 text-[13px] text-ink-2">{description}</p>}
        </div>
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {fromMenu && menu.afterHeader && <div className="mb-5">{menu.afterHeader}</div>}
    </>
  );
}

/** Entity, period, currency and standard, shown wherever they affect the figures on screen. */
export function FinancialContext({ note }: { note?: string }) {
  const { entity, period, periods, setPeriodId } = useWorkspace();
  const latestWithData = periods.find((p) => p.has_postings);
  const noPostings = period && !period.has_postings && Boolean(latestWithData);
  return (
    <div className="mb-4">
      <p className="text-[13px] text-ink-2">
        {entity.name} · {period?.name ?? 'No period'}{period?.has_postings ? ' (Active Financial Data)' : ''} · {entity.functional_currency} · {entity.accounting_standard}
        {note ? ` · ${note}` : ''}
      </p>
      {noPostings && latestWithData && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2 text-[13px] text-amber-900 shadow-xs">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-amber-500 animate-pulse" />
            <span><strong>{period.name}</strong> has no posted journals yet. Showing live calculations requires a period with transactions.</span>
          </span>
          <button
            onClick={() => setPeriodId(latestWithData.id)}
            className="rounded-lg bg-accent px-3 py-1 text-[12px] font-semibold text-white hover:bg-accent-hover transition shadow-xs"
          >
            Switch to {latestWithData.name} (Live Financial Data)
          </button>
        </div>
      )}
    </div>
  );
}

export function Card({ title, actions, children, className = '' }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-slate-200/80 bg-surface shadow-xs transition-shadow hover:shadow-sm ${className}`}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-[14px] font-bold text-slate-900">{title}</h2>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Money({ value, signed = false }: { value: string | null | undefined; signed?: boolean }) {
  const { entity, user } = useWorkspace();
  const negative = value?.startsWith('-');
  return (
    <span className={`tabular ${signed && negative ? 'text-negative' : ''}`}>
      {formatMoney(value, { locale: user.locale, minorUnits: entity.minor_units })}
    </span>
  );
}

const STATUS: Record<string, { icon: typeof Info; className: string }> = {
  DRAFT: { icon: FileEdit, className: 'bg-slate-100 text-slate-700 border border-slate-200/60' },
  PENDING_APPROVAL: { icon: Clock3, className: 'bg-amber-50 text-amber-700 border border-amber-200/60' },
  APPROVED: { icon: CheckCircle2, className: 'bg-blue-50 text-blue-700 border border-blue-200/60' },
  POSTED: { icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  REJECTED: { icon: XCircle, className: 'bg-rose-50 text-rose-700 border border-rose-200/60' },
  REVERSED: { icon: RotateCcw, className: 'bg-slate-100 text-slate-700 border border-slate-200/60' },
  OPEN: { icon: CircleDashed, className: 'bg-blue-50 text-blue-700 border border-blue-200/60' },
  CLOSED: { icon: Ban, className: 'bg-slate-100 text-slate-700 border border-slate-200/60' },
  SUBMITTED: { icon: Clock3, className: 'bg-amber-50 text-amber-700 border border-amber-200/60' },
  VOID: { icon: Ban, className: 'bg-slate-100 text-slate-700 border border-slate-200/60' },
  ACTIVE: { icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  PENDING: { icon: Clock3, className: 'bg-amber-50 text-amber-700 border border-amber-200/60' },
  IN_PROGRESS: { icon: Clock3, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  HIGH: { icon: AlertTriangle, className: 'bg-rose-50 text-rose-700 border border-rose-200/60' },
  MEDIUM: { icon: AlertTriangle, className: 'bg-amber-50 text-amber-700 border border-amber-200/60' },
  LOW: { icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  REVIEWED: { icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  IN_REVIEW: { icon: Clock3, className: 'bg-blue-50 text-blue-700 border border-blue-200/60' },
  DISPOSAL_PENDING: { icon: Clock3, className: 'bg-amber-50 text-amber-700 border border-amber-200/60' },
  DISPOSED: { icon: Ban, className: 'bg-slate-100 text-slate-700 border border-slate-200/60' },
  PAYING: { icon: Clock3, className: 'bg-amber-50 text-amber-700 border border-amber-200/60' },
  PAID: { icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  FILED: { icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  DUE: { icon: Clock3, className: 'bg-amber-50 text-amber-700 border border-amber-200/60' },
  OVERDUE: { icon: AlertTriangle, className: 'bg-rose-50 text-rose-700 border border-rose-200/60' },
  NEW: { icon: CircleDashed, className: 'bg-slate-100 text-slate-700 border border-slate-200/60' },
  CONNECTED: { icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  DISCONNECTED: { icon: Ban, className: 'bg-slate-100 text-slate-700 border border-slate-200/60' },
  ERROR: { icon: AlertTriangle, className: 'bg-rose-50 text-rose-700 border border-rose-200/60' },
  RUNNING: { icon: Clock3, className: 'bg-blue-50 text-blue-700 border border-blue-200/60' },
  SUCCEEDED: { icon: CheckCircle2, className: 'bg-emerald-50 text-emerald-700 border border-emerald-200/60' },
  PARTIAL: { icon: AlertTriangle, className: 'bg-amber-50 text-amber-700 border border-amber-200/60' },
  FAILED: { icon: XCircle, className: 'bg-rose-50 text-rose-700 border border-rose-200/60' },
  VALIDATED: { icon: CheckCircle2, className: 'bg-blue-50 text-blue-700 border border-blue-200/60' },
  COMMITTED: { icon: CheckCircle2, className: 'bg-blue-50 text-blue-700 border border-blue-200/60' },
};

export function StatusBadge({ status }: { status: string }) {
  const norm = status.toUpperCase().replace(/\s+/g, '_');
  const { icon: Icon, className } = STATUS[norm] ?? STATUS[status] ?? STATUS.DRAFT;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${className}`}>
      <Icon size={12} aria-hidden /> {humanize(status)}
    </span>
  );
}

export function CheckBadge({ ok, good, bad }: { ok: boolean; good: string; bad: string }) {
  const Icon = ok ? CheckCircle2 : AlertTriangle;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold border ${
      ok ? 'bg-emerald-50 text-emerald-700 border-emerald-200/60' : 'bg-rose-50 text-rose-700 border-rose-200/60'}`}>
      <Icon size={12} aria-hidden /> {ok ? good : bad}
    </span>
  );
}

export function Skeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 p-5" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-5" />)}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const forbidden = error instanceof ApiError && error.status === 403;
  return (
    <div role="alert" className="flex flex-col items-center gap-2 p-10 text-center">
      <AlertTriangle className={forbidden ? 'text-ink-2' : 'text-negative'} aria-hidden />
      <p className="font-medium">{forbidden ? 'You do not have access to this' : 'This could not be loaded'}</p>
      <p className="max-w-md text-[13px] text-ink-2">{error instanceof Error ? error.message : 'Unexpected error.'}</p>
      {onRetry && !forbidden && <button className="btn mt-1" onClick={onRetry}>Try again</button>}
    </div>
  );
}

/**
 * What a page shows when there is nothing yet. With `requires`, the permission the next step needs: a person without it
 * is told that, and which roles hold it (from the organisation's own roles), instead of being invited to do something
 * the page will not let them do.
 */
export function EmptyState({ title, children, requires }: { title: string; children?: ReactNode; requires?: string }) {
  const workspace = useOptionalWorkspace();
  const blocked = Boolean(requires && workspace && !workspace.can(requires));
  const holders = blocked && workspace
    ? workspace.roles.filter((r) => workspace.rolePermissions.some((rp) => rp.role_code === r.code && rp.permission_code === requires)).map((r) => r.name)
    : [];
  return (
    <div className="flex flex-col items-center gap-1.5 p-10 text-center">
      <p className="font-medium text-slate-800">{title}</p>
      {children && <div className="max-w-md text-[13px] text-ink-2">{children}</div>}
      {blocked && (
        <p className="mt-1 max-w-md rounded-[8px] bg-subtle px-3 py-1.5 text-[12px] text-ink-2">
          Your role cannot do this here.{holders.length ? ` It needs a role such as ${holders.slice(0, 3).join(', ')}; an administrator can give you one under User Management.` : ' Ask an administrator for access.'}
        </p>
      )}
    </div>
  );
}

export function Pagination({ total, limit, offset, onChange }: {
  total: number; limit: number; offset: number; onChange: (offset: number) => void;
}) {
  if (total <= limit) return null;
  const currentPage = Math.floor(offset / limit) + 1;
  const totalPages = Math.ceil(total / limit);
  return (
    <div className="no-print flex items-center justify-between border-t border-slate-100 px-5 py-3 text-[13px] text-slate-500">
      <span className="tabular">Showing {offset + 1}–{Math.min(offset + limit, total)} of {total}</span>
      <div className="flex items-center gap-1.5">
        <button
          className="btn h-8 px-2.5 rounded-lg border-slate-200"
          disabled={offset === 0}
          onClick={() => onChange(Math.max(0, offset - limit))}
          aria-label="Previous"
        >
          ‹
        </button>
        {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
          const page = i + 1;
          const isActive = page === currentPage;
          return (
            <button
              key={page}
              onClick={() => onChange((page - 1) * limit)}
              className={`h-8 w-8 rounded-lg text-xs font-semibold transition-all ${
                isActive ? 'bg-accent text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {page}
            </button>
          );
        })}
        <button
          className="btn h-8 px-2.5 rounded-lg border-slate-200"
          disabled={offset + limit >= total}
          onClick={() => onChange(offset + limit)}
          aria-label="Next"
        >
          ›
        </button>
      </div>
    </div>
  );
}

export function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-ink/20" onClick={onClose}>
      <aside
        role="dialog" aria-modal="true"
        className="h-full w-full max-w-[560px] overflow-y-auto bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 flex items-center justify-between border-b border-line bg-surface px-5 py-3">
          <h2 className="font-semibold">{title}</h2>
          <button className="btn" aria-label="Close" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="p-5">{children}</div>
      </aside>
    </div>
  );
}

/** Spells out the consequence of a sensitive action; an input makes a reason mandatory. */
export function ConfirmDialog({ title, children, confirmLabel, reasonLabel, reasonOptional, danger, pending, error, onConfirm, onCancel, extra }: {
  title: string; children: ReactNode; confirmLabel: string; reasonLabel?: string; reasonOptional?: boolean; danger?: boolean;
  pending?: boolean; error?: unknown; onConfirm: (reason: string) => void; onCancel: () => void; extra?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} onCancel={onCancel} className="m-auto w-full max-w-md rounded-card border border-line bg-surface p-5 text-ink">
      <h2 className="text-[16px] font-semibold">{title}</h2>
      <div className="mt-2 text-[13px] text-ink-2">{children}</div>
      {extra}
      {reasonLabel && (
        <label className="mt-3 block text-[13px] font-medium">
          {reasonLabel}
          <textarea className="field mt-1 block h-20 w-full py-2" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {error ? <p role="alert" className="mt-2 text-[13px] text-negative">{(error as Error).message}</p> : null}
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn" onClick={onCancel} disabled={pending}>Cancel</button>
        <button
          className={danger ? 'btn btn-danger' : 'btn btn-primary'}
          disabled={pending || (Boolean(reasonLabel) && !reasonOptional && !reason.trim())}
          onClick={() => onConfirm(reason.trim())}
        >
          {pending ? 'Working…' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

export function Explain({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button" aria-label={`How ${label} is calculated`} aria-expanded={open}
        className="rounded text-ink-3 hover:text-ink" onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
      >
        <Info size={13} aria-hidden />
      </button>
      {open && (
        <span role="tooltip" className="absolute start-0 top-5 z-30 w-60 rounded-control border border-line bg-surface p-2.5 text-[12px] font-normal text-ink-2 shadow-md">
          {children}
        </span>
      )}
    </span>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-[13px] font-medium">
      {label}
      <span className="mt-1 block font-normal">{children}</span>
      {hint && <span className="mt-0.5 block text-[12px] font-normal text-ink-2">{hint}</span>}
    </label>
  );
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return <p role="alert" className="text-[13px] text-negative">{(error as Error).message}</p>;
}

/** A labelled picker for page toolbars (Deal, Scenario, Model): the same look wherever a page narrows what it shows. */
export function ToolbarSelect({ label, value, onChange, disabled, children }: {
  label: string; value: string; onChange: (value: string) => void; disabled?: boolean; children: ReactNode;
}) {
  return (
    <label className="flex h-9 items-center gap-1.5 rounded-control border border-line bg-surface px-3 text-[13px] shadow-xs">
      <span className="font-medium text-ink-2">{label}</span>
      <select className="cursor-pointer bg-transparent font-semibold text-ink outline-none disabled:cursor-default" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </label>
  );
}
