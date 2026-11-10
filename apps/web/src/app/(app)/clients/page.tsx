'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Activity, Archive, ArchiveRestore, BookOpen, Briefcase, Building2, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Download, Eye,
  FileBarChart, FileUp, LayoutGrid, MoreVertical, Pencil, Plus, Rows3, Search, Settings, ShieldCheck, Trash2, Upload, UserCog, Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveDialog, CompanyAvatar, CompanyEditDrawer, CompanyWizard, DeleteCompanyDialog, useCompanyOptions,
} from '@/components/companies/company-dialogs';
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { api, formatDate } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const SOURCE: Record<string, string> = { UPLOADED: 'Uploaded statements', BOOKKEEPING: 'Bookkeeping', BOTH: 'Bookkeeping and uploads', NONE: 'No figures yet' };
const STATE_KEY = 'clients.view';
const PAGE_SIZES = [12, 24, 48];

interface Filters {
  q: string; status: string; source: string; data: string; team: string; fy: string; sort: string; layout: 'cards' | 'table'; page: number; size: number;
}
const DEFAULTS: Filters = { q: '', status: 'DEFAULT', source: '', data: '', team: '', fy: '', sort: 'name', layout: 'cards', page: 0, size: 12 };

/** Filter, sort and page state survive navigation within the session, so returning to the list keeps the person's place. */
function useRemembered(): [Filters, (patch: Partial<Filters>) => void] {
  const [state, setState] = useState<Filters>(DEFAULTS);
  useEffect(() => {
    try { const saved = window.sessionStorage.getItem(STATE_KEY); if (saved) setState({ ...DEFAULTS, ...JSON.parse(saved) }); } catch { /* none */ }
  }, []);
  const update = (patch: Partial<Filters>) => setState((s) => {
    const next = { ...s, ...patch, page: 'page' in patch ? patch.page! : 0 };
    try { window.sessionStorage.setItem(STATE_KEY, JSON.stringify(next)); } catch { /* not remembered */ }
    return next;
  });
  return [state, update];
}

function MenuItem({ icon: Icon, label, onClick, href, danger, hint }: { icon: typeof Eye; label: string; onClick?: () => void; href?: string; danger?: boolean; hint?: string }) {
  const cls = `flex w-full items-center gap-2.5 px-3 py-2 text-start text-[13px] ${danger ? 'text-negative hover:bg-negative-soft' : 'text-ink hover:bg-subtle'}`;
  return href
    ? <Link role="menuitem" href={href} title={hint} className={cls}><Icon size={14} aria-hidden />{label}</Link>
    : <button role="menuitem" type="button" title={hint} className={cls} onClick={onClick}><Icon size={14} aria-hidden />{label}</button>;
}

function ActionMenu({ children, label }: { children: ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className="flex size-8 items-center justify-center rounded-[8px] text-ink-2 hover:bg-subtle hover:text-ink" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((v) => !v)}>
        <MoreVertical size={16} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute end-0 z-30 mt-1 w-60 overflow-hidden rounded-[12px] border border-line bg-surface py-1 shadow-lg" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

function StatusPill({ c }: { c: any }) {
  const archived = c.status_code === 'ARCHIVED';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${archived ? 'bg-subtle text-ink-2' : 'bg-positive-soft text-positive'}`}>
      {archived ? <Archive size={11} aria-hidden /> : <CheckCircle2 size={11} aria-hidden />}{c.status_label}
    </span>
  );
}

export default function ClientsPage() {
  const { entity, setEntityId, can, user, modules } = useWorkspace();
  const router = useRouter();
  const clients = useQuery<any[]>({ queryKey: ['clients'], queryFn: () => api('/clients') });
  const options = useCompanyOptions().data;
  const [f, set] = useRemembered();
  const [dialog, setDialog] = useState<null | { kind: 'add' } | { kind: 'edit' | 'archive' | 'delete'; company: any }>(null);
  const route = (code: string) => modules.find((m) => m.code === code)?.route ?? null;
  const open = (id: string, to: string | null) => { setEntityId(id); if (to) router.push(to); };
  const manage = can('entities.manage');
  const remove = can('entities.delete');
  const date = (d: string | null) => (d ? formatDate(String(d).slice(0, 10), user.locale) : '—');
  const month = (m: number) => new Intl.DateTimeFormat(user.locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m - 1, 1)));

  const all = clients.data ?? [];
  const term = f.q.trim().toLowerCase();
  const people = useMemo(() => [...new Map(all.flatMap((c) => c.team ?? []).map((u: any) => [u.id, u])).values()].sort((a: any, b: any) => a.name.localeCompare(b.name)), [all]);
  const rows = useMemo(() => {
    const matched = all.filter((c) =>
      (!term || [c.name, c.legal_name, c.registration_number, c.jurisdiction, c.jurisdiction_code, c.functional_currency, c.standard, c.industry].some((v) => v && String(v).toLowerCase().includes(term)))
      && (f.status === 'ALL' || (f.status === 'DEFAULT' ? c.is_default_listed : c.status_code === f.status))
      && (!f.source || c.source === f.source)
      && (!f.data || (f.data === 'WITH' ? c.source !== 'NONE' : f.data === 'WITHOUT' ? c.source === 'NONE' : f.data === 'APPROVAL' ? c.awaiting_approval > 0 : c.open_tasks > 0))
      && (!f.team || (c.team ?? []).some((u: any) => u.id === f.team))
      && (!f.fy || String(c.fiscal_year_start_month) === f.fy));
    const by: Record<string, (a: any, b: any) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      posting: (a, b) => String(b.last_posting ?? '').localeCompare(String(a.last_posting ?? '')),
      transactions: (a, b) => b.posted_lines - a.posted_lines,
      approvals: (a, b) => b.awaiting_approval - a.awaiting_approval,
      created: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
    };
    return [...matched].sort(by[f.sort] ?? by.name);
  }, [all, term, f]);
  const pages = Math.max(1, Math.ceil(rows.length / f.size));
  const page = Math.min(f.page, pages - 1);
  const shown = rows.slice(page * f.size, page * f.size + f.size);
  const active = all.filter((c) => c.status_code !== 'ARCHIVED');

  const kpis: { label: string; value: number; icon: typeof Eye; tint: string; apply: Partial<Filters> }[] = [
    { label: 'Total companies', value: all.length, icon: Building2, tint: 'bg-accent-soft text-accent', apply: { status: 'ALL', data: '' } },
    { label: 'Active companies', value: active.length, icon: CheckCircle2, tint: 'bg-positive-soft text-positive', apply: { status: 'ACTIVE', data: '' } },
    { label: 'Awaiting approval', value: all.filter((c) => c.awaiting_approval > 0).length, icon: ClipboardList, tint: 'bg-warning-soft text-warning', apply: { status: 'ALL', data: 'APPROVAL' } },
    { label: 'With financial data', value: all.filter((c) => c.source !== 'NONE').length, icon: BookOpen, tint: 'bg-accent-soft text-accent', apply: { status: 'ALL', data: 'WITH' } },
    { label: 'Without financial data', value: all.filter((c) => c.source === 'NONE').length, icon: FileUp, tint: 'bg-subtle text-ink-2', apply: { status: 'ALL', data: 'WITHOUT' } },
    { label: 'With pending tasks', value: all.filter((c) => c.open_tasks > 0).length, icon: Activity, tint: 'bg-negative-soft text-negative', apply: { status: 'ALL', data: 'TASKS' } },
  ];

  /** The register as CSV, from the same rows the list shows, so the export matches what is on screen. */
  const exportRegister = () => {
    const head = ['Company', 'Legal name', 'Registration number', 'Status', 'Country', 'Currency', 'Framework', 'Financial year starts', 'Company type', 'Industry',
      'Figures from', 'Latest posting', 'Posted journal lines', 'Awaiting approval', 'Open tasks', 'Team size', 'Created'];
    const cell = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = rows.map((c) => [c.name, c.legal_name, c.registration_number, c.status_label, c.jurisdiction, c.functional_currency, c.standard, month(c.fiscal_year_start_month),
      c.company_type, c.industry, SOURCE[c.source], c.last_posting ? String(c.last_posting).slice(0, 10) : '', c.posted_lines, c.awaiting_approval, c.open_tasks, c.team_size,
      String(c.created_at).slice(0, 10)].map(cell).join(','));
    const blob = new Blob([[head.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `company-register-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const menu = (c: any) => (
    <ActionMenu label={`Actions for ${c.name}`}>
      <MenuItem icon={Briefcase} label="Open workspace" onClick={() => open(c.id, route('overview'))} />
      <MenuItem icon={Eye} label="View company" href={`/workspace/clients/${c.id}`} />
      {manage && <MenuItem icon={Pencil} label="Edit company" onClick={() => setDialog({ kind: 'edit', company: c })} />}
      {can('users.manage') && <MenuItem icon={UserCog} label="Manage users" href={`/workspace/clients/${c.id}?tab=users`} />}
      <MenuItem icon={Settings} label="Financial settings" href={`/workspace/clients/${c.id}?tab=settings`} />
      {c.allows_postings && can('statements.import') && route('statement-upload') && <MenuItem icon={Upload} label="Upload financial data" onClick={() => open(c.id, route('statement-upload'))} />}
      <MenuItem icon={Activity} label="View activity" href={`/workspace/clients/${c.id}?tab=activity`} />
      {(manage || remove) && <div className="my-1 border-t border-line" role="separator" />}
      {manage && <MenuItem icon={c.status_code === 'ARCHIVED' ? ArchiveRestore : Archive} label={c.status_code === 'ARCHIVED' ? 'Restore company' : 'Archive company'} onClick={() => setDialog({ kind: 'archive', company: c })} />}
      {remove && (
        <div className="mt-1 border-t border-negative/20 bg-negative-soft/40 pt-1">
          <p className="px-3 pb-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-negative">Danger zone</p>
          <MenuItem icon={Trash2} label="Delete company…" danger hint="Permanently delete the company and all its records" onClick={() => setDialog({ kind: 'delete', company: c })} />
        </div>
      )}
    </ActionMenu>
  );

  const quick = (c: any) => (
    <div className="flex flex-wrap gap-1.5">
      <button className="btn h-8 px-2.5 text-[12px] btn-primary" onClick={() => open(c.id, route('overview'))}><Briefcase size={13} aria-hidden /> Open workspace</button>
      {c.allows_postings && can('statements.import') && route('statement-upload') && <button className="btn h-8 px-2.5 text-[12px]" onClick={() => open(c.id, route('statement-upload'))}><Upload size={13} aria-hidden /> Upload data</button>}
      {can('reports.read') && route('statements') && <button className="btn h-8 px-2.5 text-[12px]" onClick={() => open(c.id, route('statements'))}><FileBarChart size={13} aria-hidden /> Statements</button>}
      <Link className="btn h-8 px-2.5 text-[12px]" href={`/workspace/clients/${c.id}`}><Settings size={13} aria-hidden /> Manage</Link>
    </div>
  );

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-[12px] border border-blue-100 bg-accent-soft text-accent"><Building2 size={24} aria-hidden /></span>
          <div>
            <h1 className="text-[24px] font-bold tracking-tight text-ink">Client Companies</h1>
            <p className="mt-0.5 max-w-2xl text-[13px] text-ink-2">Manage your companies, financial entities, accounting records, reporting periods and access permissions from one centralised workspace.</p>
          </div>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          {manage && <button className="btn btn-primary" onClick={() => setDialog({ kind: 'add' })}><Plus size={15} aria-hidden /> Add company</button>}
          {can('statements.import') && route('statement-upload') && <Link className="btn" href={route('statement-upload')!}><Upload size={15} aria-hidden /> Import company data</Link>}
          <button className="btn" onClick={exportRegister} disabled={!rows.length}><Download size={15} aria-hidden /> Export register</button>
          <Link className="btn" href={`/workspace/clients/${entity.id}?tab=settings`}><Settings size={15} aria-hidden /> Company settings</Link>
        </div>
      </div>

      {clients.error && <Card><ErrorState error={clients.error} onRetry={() => clients.refetch()} /></Card>}
      {!clients.data && !clients.error && <Card><Skeleton rows={6} /></Card>}
      {clients.data && (
        <>
          <section aria-label="Company summary" className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {kpis.map((k) => (
              <button key={k.label} type="button" onClick={() => set(k.apply)} title={`Show: ${k.label.toLowerCase()}`}
                className="min-w-0 rounded-[14px] border border-line bg-surface p-3.5 text-start shadow-[0_1px_2px_rgba(23,43,77,0.05)] transition hover:border-accent/40 hover:shadow-md">
                <span className={`flex size-8 items-center justify-center rounded-[9px] ${k.tint}`}><k.icon size={16} aria-hidden /></span>
                <span className="mt-2 block text-[12px] font-medium text-ink-2">{k.label}</span>
                <span className="block text-[24px] font-bold tabular text-ink">{k.value}</span>
              </button>
            ))}
          </section>

          <Card>
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <div className="relative min-w-56 flex-1">
                <Search size={14} className="absolute start-2.5 top-2.5 text-ink-3" aria-hidden />
                <input aria-label="Search companies" placeholder="Name, registration number, country, currency or framework" className="field w-full ps-8" value={f.q} onChange={(e) => set({ q: e.target.value })} />
              </div>
              <select aria-label="Status" className="field" value={f.status} onChange={(e) => set({ status: e.target.value })}>
                <option value="DEFAULT">Active companies</option>
                {options?.statuses.map((s) => <option key={s.code} value={s.code}>{s.label} only</option>)}
                <option value="ALL">All statuses</option>
              </select>
              <select aria-label="Where figures come from" className="field" value={f.source} onChange={(e) => set({ source: e.target.value })}>
                <option value="">Any data source</option>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select aria-label="Financial data" className="field" value={f.data} onChange={(e) => set({ data: e.target.value })}>
                <option value="">Any financial data</option><option value="WITH">With financial data</option><option value="WITHOUT">Without financial data</option>
                <option value="APPROVAL">Awaiting approval</option><option value="TASKS">With pending tasks</option>
              </select>
              <select aria-label="Team member" className="field" value={f.team} onChange={(e) => set({ team: e.target.value })}>
                <option value="">Any team member</option>{people.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select aria-label="Financial year" className="field" value={f.fy} onChange={(e) => set({ fy: e.target.value })}>
                <option value="">Any financial year</option>
                {[...new Set(all.map((c) => c.fiscal_year_start_month))].sort((a, b) => a - b).map((m) => <option key={m} value={m}>Starts {month(m)}</option>)}
              </select>
              <select aria-label="Sort by" className="field" value={f.sort} onChange={(e) => set({ sort: e.target.value })}>
                <option value="name">Sort: name</option><option value="posting">Sort: latest posting</option><option value="transactions">Sort: transactions</option>
                <option value="approvals">Sort: awaiting approval</option><option value="created">Sort: newest</option>
              </select>
              <div className="inline-flex rounded-control border border-line p-0.5" role="group" aria-label="Layout">
                <button className={`rounded-[7px] p-1.5 ${f.layout === 'cards' ? 'bg-accent-soft text-accent' : 'text-ink-2'}`} aria-pressed={f.layout === 'cards'} aria-label="Grid view" onClick={() => set({ layout: 'cards', page })}><LayoutGrid size={15} /></button>
                <button className={`rounded-[7px] p-1.5 ${f.layout === 'table' ? 'bg-accent-soft text-accent' : 'text-ink-2'}`} aria-pressed={f.layout === 'table'} aria-label="List view" onClick={() => set({ layout: 'table', page })}><Rows3 size={15} /></button>
              </div>
            </div>

            {!rows.length ? (
              <EmptyState title={all.length ? 'No company matches these filters' : 'No companies yet'}>
                {all.length ? <button className="text-accent hover:underline" onClick={() => set(DEFAULTS)}>Clear filters</button> : manage ? <button className="text-accent hover:underline" onClick={() => setDialog({ kind: 'add' })}>Add the first company</button> : null}
              </EmptyState>
            ) : f.layout === 'cards' ? (
              <div className="grid gap-3 p-3 md:grid-cols-2 2xl:grid-cols-3">
                {shown.map((c) => (
                  <article key={c.id} className={`flex min-w-0 flex-col rounded-[14px] border bg-surface p-4 ${c.id === entity.id ? 'border-accent ring-1 ring-accent/30' : 'border-line'}`}>
                    <header className="flex items-start gap-3">
                      <CompanyAvatar name={c.name} archived={c.status_code === 'ARCHIVED'} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/workspace/clients/${c.id}`} className="block truncate text-[15px] font-semibold text-ink hover:text-accent" title={c.legal_name ?? c.name}>{c.name}</Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <StatusPill c={c} />
                          {c.id === entity.id && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">Current</span>}
                          {c.legal_hold && <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning"><ShieldCheck size={11} aria-hidden />Legal hold</span>}
                        </div>
                      </div>
                      {menu(c)}
                    </header>
                    <p className="mt-2 truncate text-[12.5px] text-ink-2" title={`Registration ${c.registration_number ?? 'not set'}`}>
                      {c.jurisdiction} · {c.functional_currency} · {c.standard} · FY starts {month(c.fiscal_year_start_month)}{c.registration_number ? ` · ${c.registration_number}` : ''}
                    </p>
                    <dl className="mt-3 grid grid-cols-3 gap-2 text-[12px]">
                      <div className="min-w-0 rounded-[10px] bg-canvas px-2.5 py-2"><dt className="text-ink-2">Latest posting</dt><dd className="truncate font-semibold text-ink">{date(c.last_posting)}</dd></div>
                      <div className="min-w-0 rounded-[10px] bg-canvas px-2.5 py-2"><dt className="text-ink-2">Transactions</dt><dd className="truncate font-semibold tabular text-ink">{c.posted_lines.toLocaleString(user.locale)} lines</dd></div>
                      <div className="min-w-0 rounded-[10px] bg-canvas px-2.5 py-2"><dt className="text-ink-2">Approvals</dt><dd className={`font-semibold tabular ${c.awaiting_approval ? 'text-warning' : 'text-ink'}`}>{c.awaiting_approval} pending</dd></div>
                    </dl>
                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-2">
                      <span>{SOURCE[c.source]}</span>
                      <span>Period {c.latest_period_with_data ?? c.earliest_open_period ?? '—'}</span>
                      <span className="inline-flex items-center gap-1" title={(c.team ?? []).map((u: any) => u.name).join(', ')}><Users size={12} aria-hidden /> {c.team_size} {c.team_size === 1 ? 'person' : 'people'}</span>
                    </p>
                    <div className="mt-3 border-t border-line pt-3">{quick(c)}</div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="fin-table">
                  <thead><tr><th>Company</th><th>Status</th><th>Country</th><th>Currency</th><th>Framework</th><th>Data source</th><th>Latest posting</th><th className="num">Lines</th><th className="num">Approvals</th><th className="num">Tasks</th><th className="num">Team</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>{shown.map((c) => (
                    <tr key={c.id} className={c.id === entity.id ? 'bg-accent-soft/50' : ''}>
                      <td className="min-w-52">
                        <span className="flex items-center gap-2.5">
                          <CompanyAvatar name={c.name} archived={c.status_code === 'ARCHIVED'} />
                          <span className="min-w-0"><Link href={`/workspace/clients/${c.id}`} className="font-semibold hover:text-accent">{c.name}</Link>
                            <span className="block text-[11.5px] text-ink-2">{c.registration_number ?? c.legal_name ?? ''}{c.id === entity.id ? ' · Current' : ''}</span></span>
                        </span>
                      </td>
                      <td><StatusPill c={c} /></td>
                      <td>{c.jurisdiction}</td><td>{c.functional_currency}</td><td>{c.standard}</td><td>{SOURCE[c.source]}</td>
                      <td className="whitespace-nowrap">{date(c.last_posting)}</td>
                      <td className="num">{c.posted_lines.toLocaleString(user.locale)}</td>
                      <td className={`num ${c.awaiting_approval ? 'font-semibold text-warning' : ''}`}>{c.awaiting_approval}</td>
                      <td className="num">{c.open_tasks}</td><td className="num">{c.team_size}</td>
                      <td><span className="flex items-center gap-1"><button className="btn h-8 px-2.5 text-[12px]" onClick={() => open(c.id, route('overview'))}>Open</button>{menu(c)}</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}

            {rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2.5 text-[12.5px] text-ink-2">
                <span>{page * f.size + 1}–{Math.min(rows.length, (page + 1) * f.size)} of {rows.length} {rows.length === 1 ? 'company' : 'companies'}</span>
                <span className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5">Per page
                    <select className="field h-8" value={f.size} onChange={(e) => set({ size: Number(e.target.value) })}>{PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select>
                  </label>
                  <button className="btn h-8 px-2" aria-label="Previous page" disabled={page === 0} onClick={() => set({ page: page - 1 })}><ChevronLeft size={15} /></button>
                  <span className="tabular">Page {page + 1} of {pages}</span>
                  <button className="btn h-8 px-2" aria-label="Next page" disabled={page >= pages - 1} onClick={() => set({ page: page + 1 })}><ChevronRight size={15} /></button>
                </span>
              </div>
            )}
          </Card>
        </>
      )}

      {dialog?.kind === 'add' && <CompanyWizard onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <CompanyEditDrawer company={dialog.company} hasJournals={dialog.company.booked_journals + dialog.company.uploaded_periods + dialog.company.awaiting_approval > 0} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'archive' && <ArchiveDialog company={dialog.company} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete' && <DeleteCompanyDialog company={dialog.company} onClose={() => setDialog(null)} onDeleted={() => setDialog(null)} />}
    </>
  );
}
