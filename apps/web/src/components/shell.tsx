'use client';

import {
  ArrowRight, ArrowUpRight, Bell, BookOpen, Bot, Briefcase, Building2, CalendarDays, ChevronDown, Circle, Clock, Cog, Coins, LayoutDashboard, LifeBuoy, LineChart, Lock, LogOut, type LucideIcon,
  Menu, PanelLeftClose, PanelLeftOpen, Plug, Search, ShieldAlert, ShieldCheck, Star, Wallet, Workflow, X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { type Module, useWorkspace } from '@/lib/context';
import { MenuPageContext } from '@/lib/menu-page';
import { MetricCards } from '@/components/metrics/metric-cards';

// Modules name their icon in the database; this only maps those names to the imported components.
const ICONS: Record<string, LucideIcon> = {
  BookOpen, Bot, Briefcase, Building2, Cog, LayoutDashboard, LineChart, Plug, ShieldCheck, Wallet, Workflow,
};

interface OrgStatus {
  plan: { code: string; name: string; status: string; status_label: string } | null;
  notice: { tone: 'warning' | 'negative'; message: string } | null;
  locked_modules: string[];
  announcements: { id: string; title: string; body: string; severity: string; tone: string }[];
  answered_tickets: number;
}

const TONES: Record<string, string> = {
  info: 'bg-info-soft text-info', warning: 'bg-warning-soft text-warning', negative: 'bg-negative-soft text-negative',
};

/** A route owns a path only up to a segment boundary, so /account never claims /accounts/upload. */
const within = (pathname: string, route: string) => {
  const base = route.split('?')[0];
  return pathname === base || pathname.startsWith(`${base}/`);
};

const OPEN_GROUPS = 'nav.openGroups';
const readOpenGroups = (): string[] => {
  try { return JSON.parse(window.localStorage.getItem(OPEN_GROUPS) ?? '[]'); } catch { return []; }
};
const writeOpenGroup = (code: string, open: boolean) => {
  try {
    const now = new Set(readOpenGroups());
    if (open) now.add(code); else now.delete(code);
    window.localStorage.setItem(OPEN_GROUPS, JSON.stringify([...now]));
  } catch { /* storage unavailable: the menu still works, it just forgets */ }
};

/** The menu item a page belongs to. Items sharing a path differ by query string (?view=kpi); the one matching wins. */
function ownerOf(modules: Module[], pathname: string, query: URLSearchParams) {
  const candidates = modules.filter((m) => m.route && within(pathname, m.route)).sort((a, b) => b.route!.split('?')[0].length - a.route!.split('?')[0].length);
  if (!candidates.length) return undefined;
  const base = candidates[0].route!.split('?')[0];
  const same = candidates.filter((m) => m.route!.split('?')[0] === base);
  return same.find((m) => m.route!.includes('?') && [...new URLSearchParams(m.route!.split('?')[1])].every(([k, v]) => query.get(k) === v))
    ?? same.find((m) => !m.route!.includes('?')) ?? same[0];
}

function Group({ group, items, collapsed, lockedCodes, badges, activeCode, favourites, onPin, onExpand, onNavigate }: {
  group: Module; items: Module[]; collapsed: boolean; lockedCodes: Set<string>; badges: Record<string, number>; activeCode: string | null;
  favourites: Set<string>; onPin: (code: string, on: boolean) => void; onExpand: () => void; onNavigate: () => void;
}) {
  const locked = lockedCodes.has(group.code);
  const visibleItems = items;
  const built = visibleItems.filter((i) => i.route).length;
  const containsActive = items.some((i) => i.code === activeCode);
  const [open, setOpen] = useState(() => containsActive || readOpenGroups().includes(group.code));
  useEffect(() => {
    if (containsActive) setOpen(true);
  }, [containsActive]);
  const toggle = () => setOpen((v) => { writeOpenGroup(group.code, !v); return !v; });
  const Icon = (group.icon && ICONS[group.icon]) || Circle;

  if (collapsed) {
    return (
      <button
        className={`mx-auto flex size-10 items-center justify-center rounded-[10px] transition hover:bg-white/10 ${containsActive ? 'bg-accent text-white shadow-[0_4px_12px_rgba(37,99,235,0.35)]' : 'text-slate-300'}`}
        aria-label={group.label} title={group.label} onClick={() => { setOpen(true); onExpand(); }}
      >
        <Icon size={17} aria-hidden />
      </button>
    );
  }
  return (
    <div>
      <button
        className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13.5px] font-medium transition hover:bg-white/10 ${containsActive ? 'text-white' : 'text-slate-200'}`}
        aria-expanded={open} onClick={toggle}
      >
        <Icon size={17} className={containsActive ? 'text-blue-300' : 'text-slate-400'} aria-hidden />
        <span className="flex-1 text-start">{group.label}</span>
        {locked ? <Lock size={12} className="text-white/60" aria-label="Not in your plan" /> : built === 0 && <span className="text-[11px] font-normal text-white/60">Planned</span>}
        <ChevronDown size={14} className={`text-white/60 ${open ? '' : '-rotate-90'}`} aria-hidden />
      </button>
      {open && (
        <ul className="mb-2 ms-[18px] space-y-0.5 border-s border-white/10 ps-2.5 pt-0.5">
          {visibleItems.map((item) => {
            if (!item.route) {
              return (
                <li key={item.code} className="flex items-center justify-between gap-2 px-2 py-1 text-[13px] text-white/60" title="Planned; not built yet">
                  <span>{item.label}</span>
                </li>
              );
            }
            // The owner of the current page (path and any ?view=) is the one active item.
            const active = item.code === activeCode;
            if (locked || lockedCodes.has(item.code)) {
              return (
                <li key={item.code}>
                  <Link href="/admin/billing" onClick={onNavigate} title="Not in your plan" className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-white/50 hover:bg-white/10 hover:text-white/80">{item.label}<Lock size={11} aria-label="Not in your plan" /></Link>
                </li>
              );
            }
            return (
              <li key={item.code} className="group/item relative">
                <Link
                  href={item.route} onClick={onNavigate} aria-current={active ? 'page' : undefined} title={item.description ?? undefined}
                  className={`flex items-center justify-between gap-2 rounded-[9px] px-2.5 py-[7px] pe-7 text-[13px] transition-colors ${active ? 'bg-accent font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.35)]' : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'}`}
                >
                  {item.label}
                  {Boolean(badges[item.code]) && <span className="rounded-full bg-white/20 px-1.5 text-[11px] font-semibold tabular text-white">{badges[item.code]}</span>}
                </Link>
                <PinButton code={item.code} label={item.label} pinned={favourites.has(item.code)} onPin={onPin} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function PinButton({ code, label, pinned, onPin }: { code: string; label: string; pinned: boolean; onPin: (code: string, on: boolean) => void }) {
  return (
    <button
      type="button" onClick={() => onPin(code, !pinned)} aria-pressed={pinned}
      aria-label={pinned ? `Remove ${label} from favourites` : `Add ${label} to favourites`} title={pinned ? 'Remove from favourites' : 'Add to favourites'}
      className={`absolute end-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 focus:opacity-100 ${pinned ? 'text-amber-300' : 'text-white/50 opacity-0 group-hover/item:opacity-100 hover:text-amber-200'}`}
    >
      <Star size={12} fill={pinned ? 'currentColor' : 'none'} aria-hidden />
    </button>
  );
}

/** Favourites and recently visited pages, kept per person on the server; both lists are module codes from the menu. */
function useNavigationPreferences() {
  const client = useQueryClient();
  const query = useQuery<{ favourites: string[]; recent: string[] }>({ queryKey: ['navigation-preferences'], queryFn: () => api('/workspace/navigation'), retry: false });
  const pin = useMutation({
    mutationFn: ({ code, on }: { code: string; on: boolean }) =>
      api<{ favourites: string[]; recent: string[] }>(`/workspace/navigation/favourites/${encodeURIComponent(code)}`, { method: on ? 'PUT' : 'DELETE' }),
    onSuccess: (data) => client.setQueryData(['navigation-preferences'], data),
  });
  return { favourites: query.data?.favourites ?? [], recent: query.data?.recent ?? [], pin: (code: string, on: boolean) => pin.mutate({ code, on }) };
}

/** Reports which menu item owns the current page (path and query) and records the visit. Reads the query string, so it sits in Suspense. */
function OwnerTracker({ modules, onOwner }: { modules: Module[]; onOwner: (code: string | null) => void }) {
  const pathname = usePathname();
  const query = useSearchParams();
  const owner = ownerOf(modules, pathname, query);
  const code = owner?.parent_code ? owner.code : null;
  const client = useQueryClient();
  useEffect(() => {
    onOwner(code);
    if (!code) return;
    api(`/workspace/navigation/recent/${encodeURIComponent(code)}`, { method: 'POST', body: {} })
      .then(() => client.invalidateQueries({ queryKey: ['navigation-preferences'] }))
      .catch(() => { /* a visit that is not recorded changes nothing on the page */ });
  }, [code, onOwner, client]);
  return null;
}

/** A short list of menu items (favourites or recent), shown above the groups. Locked items lead to the plan page. */
function QuickList({ title, icon: Icon, codes, modules, lockedCodes, activeCode, onNavigate }: {
  title: string; icon: LucideIcon; codes: string[]; modules: Module[]; lockedCodes: Set<string>; activeCode: string | null; onNavigate: () => void;
}) {
  const items = codes.map((c) => modules.find((m) => m.code === c)).filter((m): m is Module => Boolean(m?.route));
  if (!items.length) return null;
  const isLocked = (m: Module) => lockedCodes.has(m.code) || Boolean(m.parent_code && lockedCodes.has(m.parent_code));
  return (
    <div className="mb-2">
      <p className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400"><Icon size={12} aria-hidden />{title}</p>
      <ul className="space-y-0.5">
        {items.map((m) => (
          <li key={m.code}>
            <Link
              href={isLocked(m) ? '/admin/billing' : m.route!} onClick={onNavigate} aria-current={m.code === activeCode ? 'page' : undefined}
              className={`flex items-center justify-between gap-2 rounded-[9px] px-2.5 py-1.5 text-[13px] ${m.code === activeCode ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'}`}
            >
              <span className="truncate">{m.label}</span>
              {isLocked(m) && <Lock size={11} aria-label="Not in your plan" />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Shown on every page of a support session: who is acting, for whom, that it is read-only, and how to leave. */
function SupportSessionBanner({ impersonation, user }: {
  impersonation: { operatorName: string; scope: string; expiresAt: number | null }; user: { name: string; email: string };
}) {
  const [leaving, setLeaving] = useState(false);
  const minutes = impersonation.expiresAt ? Math.max(0, Math.round((impersonation.expiresAt - Date.now()) / 60000)) : null;
  async function leave() {
    setLeaving(true);
    try { await api('/auth/exit-impersonation', { method: 'POST', body: {} }); } catch { /* the session ends with the cookie either way */ }
    window.location.assign('/platform');
  }
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-[12.5px] text-amber-950">
      <p>
        <strong>Support session (read-only).</strong> {impersonation.operatorName} is viewing as {user.name} ({user.email}).
        {minutes !== null && <> Ends in {minutes} min.</>} Every page opened is recorded.
      </p>
      <button className="btn" onClick={leave} disabled={leaving}>{leaving ? 'Leaving…' : 'End support session'}</button>
    </div>
  );
}

/** What the Super Admin has set for this organisation. Refreshes in the background, so plan and module changes reach open workspaces. */
function useOrgStatus() {
  return useQuery({ queryKey: ['org-status'], queryFn: () => api<OrgStatus>('/org/status'), refetchInterval: 120_000, retry: false });
}

function Banners({ status }: { status: OrgStatus }) {
  const client = useQueryClient();
  const dismiss = useMutation({
    mutationFn: (id: string) => api(`/org/announcements/${id}/dismiss`, { method: 'POST', body: {} }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['org-status'] }),
  });
  return (
    <>
      {status.notice && (
        <div className={`flex flex-wrap items-center gap-2 border-t border-line px-4 py-1 text-[12px] font-medium ${TONES[status.notice.tone]}`}>
          {status.notice.message} <Link href="/admin/billing" className="underline">Subscription & Billing</Link>
        </div>
      )}
      {status.announcements.map((a) => (
        <div key={a.id} className={`flex items-start gap-2 border-t border-line px-4 py-1 text-[12px] ${TONES[a.tone] ?? TONES.info}`}>
          <p className="flex-1"><span className="font-medium">{a.title}.</span> {a.body}</p>
          <button aria-label={`Dismiss ${a.title}`} onClick={() => dismiss.mutate(a.id)}><X size={14} aria-hidden /></button>
        </div>
      ))}
    </>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.current?.focus(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const results = useQuery<{ results: { kind: string; title: string; detail: string; link: string }[] }>({
    queryKey: ['global-search', q], enabled: q.trim().length >= 2, staleTime: 15_000, queryFn: ({ signal }) => api(`/workspace/search?q=${encodeURIComponent(q.trim())}`, { signal }),
  });
  const open = q.trim().length >= 2;
  return (
    <div className="relative max-md:hidden">
      <Search size={14} className="absolute start-2.5 top-2.5 text-ink-3" aria-hidden />
      <input ref={box} aria-label="Search accounts, deals and reports" placeholder="Search accounts, deals, reports…" className="field h-9 w-72 rounded-full border border-line bg-subtle/60 ps-8 pe-14 text-[12px] placeholder:text-ink-3 hover:bg-subtle/90 focus:bg-surface focus:border-accent max-xl:w-56 transition" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQ(''); }} />
      <kbd className="pointer-events-none absolute end-2.5 top-2 rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-2">Ctrl K</kbd>
      {open && (
        <div className="absolute end-0 z-50 mt-1 max-h-96 w-96 overflow-y-auto rounded-card border border-line bg-surface shadow-lg">
          {results.data?.results.length ? results.data.results.map((r, i) => (
            <Link key={i} href={r.link} onClick={() => setQ('')} className="block px-3 py-2 text-[13px] hover:bg-subtle"><span className="text-[11px] text-ink-3">{r.kind}</span><span className="block">{r.title}</span>{r.detail && <span className="block truncate text-[12px] text-ink-2">{r.detail}</span>}</Link>
          )) : <p className="p-3 text-[13px] text-ink-2">{results.isFetching ? 'Searching…' : 'Nothing found.'}</p>}
        </div>
      )}
    </div>
  );
}

/** Every menu item whose name matches, with its group, so a page is two keystrokes away. */
function NavSearch({ modules, lockedCodes, onNavigate }: { modules: Module[]; lockedCodes: Set<string>; onNavigate: () => void }) {
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  // Label matches first, then description matches, so a term such as "accruals" finds the page that covers it.
  const matches = term ? [
    ...modules.filter((m) => m.route && m.parent_code && m.label.toLowerCase().includes(term)),
    ...modules.filter((m) => m.route && m.parent_code && !m.label.toLowerCase().includes(term) && (m.description ?? '').toLowerCase().includes(term)),
  ] : [];
  const router = useRouter();
  const hrefOf = (m: Module) => (lockedCodes.has(m.code) || (m.parent_code && lockedCodes.has(m.parent_code)) ? '/admin/billing' : m.route!);
  return (
    <div className="px-2 pb-2">
      <div className="relative">
        <Search size={13} className="absolute start-2.5 top-2.5 text-slate-400" aria-hidden />
        <input aria-label="Find a page" placeholder="Find a page" className="h-8 w-full rounded-lg border border-white/10 bg-navy/70 ps-8 pe-2 text-[12px] text-white placeholder:text-slate-400 focus:border-accent focus:bg-navy outline-none transition" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Escape') setQ('');
          if (e.key === 'Enter' && matches[0]) { router.push(hrefOf(matches[0])); setQ(''); onNavigate(); }
        }} />
      </div>
      {term && (
        <ul className="mt-1 max-h-80 overflow-y-auto" aria-label="Matching pages">
          {matches.length ? matches.map((m) => (
            <li key={m.code}>
              <Link href={hrefOf(m)} onClick={() => { setQ(''); onNavigate(); }} className="flex items-center justify-between gap-2 rounded-[6px] px-2 py-1 text-[13px] text-white/90 hover:bg-white/10">
                <span>{m.label}<span className="block text-[11px] text-white/60">{modules.find((g) => g.code === m.parent_code)?.label}</span></span>
                {lockedCodes.has(m.code) && <Lock size={12} className="text-white/60" aria-label="Not in your plan" />}
              </Link>
            </li>
          )) : <li className="px-2 py-1 text-[13px] text-white/70">No page matches.</li>}
        </ul>
      )}
    </div>
  );
}

/** Group, page and any deeper level, read from the menu tree so they always agree with it. */
function Breadcrumbs({ modules }: { modules: Module[] }) {
  const pathname = usePathname();
  const owner = ownerOf(modules, pathname, useSearchParams());
  if (!owner) return null;
  const group = modules.find((m) => m.code === owner.parent_code);
  const base = owner.route!.split('?')[0];
  const deeper = pathname !== base && pathname.startsWith(`${base}/`);
  return (
    <nav aria-label="Breadcrumb" className="no-print mb-2 text-[12px] text-ink-2">
      <ol className="flex flex-wrap items-center gap-1">
        {group && <li>{group.label}</li>}
        {group && <li aria-hidden>/</li>}
        <li>{deeper ? <Link href={owner.route!} className="hover:text-accent hover:underline">{owner.label}</Link> : <span aria-current="page" className="text-ink">{owner.label}</span>}</li>
        {deeper && <><li aria-hidden>/</li><li aria-current="page" className="text-ink">Details</li></>}
      </ol>
    </nav>
  );
}

function LockedModule({ label, canManage }: { label: string; canManage: boolean }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-card border border-line bg-surface p-6 text-center">
      <Lock size={20} className="mx-auto text-ink-3" aria-hidden />
      <h1 className="mt-2 text-lg font-semibold tracking-tight">{label} is not in your plan</h1>
      <p className="mt-1 text-[13px] text-ink-2">{canManage ? 'Choose a plan that includes it.' : 'Ask your administrator to change the plan.'}</p>
      {canManage && <Link href="/admin/billing" className="btn btn-primary mt-4">Subscription & Billing</Link>}
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { tenant, user, entities, entity, period, periods, modules, setEntityId, setPeriodId, can } = useWorkspace();
  const [collapsed, setCollapsedState] = useState(false);
  useEffect(() => { try { setCollapsedState(window.localStorage.getItem('nav.collapsed') === '1'); } catch { /* not remembered */ } }, []);
  const setCollapsed = (next: boolean | ((v: boolean) => boolean)) => setCollapsedState((v) => {
    const value = typeof next === 'function' ? next(v) : next;
    try { window.localStorage.setItem('nav.collapsed', value ? '1' : '0'); } catch { /* not remembered */ }
    return value;
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const status = useOrgStatus().data;
  const unread = useQuery<{ unread: number }>({ queryKey: ['notifications'], queryFn: () => api('/workspace/notifications'), refetchInterval: 120_000, retry: false }).data?.unread ?? 0;
  const taskCount = useQuery<{ assigned_open: number }>({ queryKey: ['task-summary'], queryFn: () => api('/tasks/summary'), refetchInterval: 120_000, retry: false }).data?.assigned_open ?? 0;
  const badges: Record<string, number> = { tasks: taskCount, notifications: unread };
  const initials = user.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const plainPeriods = periods;
  const locked = new Set(status?.locked_modules ?? []);
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const onOwner = useCallback((code: string | null) => setActiveCode(code), []);
  const nav = useNavigationPreferences();
  const favourites = new Set(nav.favourites);
  const menuPage = useMemo(() => {
    const page = modules.find((m) => m.code === activeCode) ?? null;
    const group = page ? modules.find((m) => m.code === page.parent_code) ?? null : null;
    const deeper = Boolean(page?.route && pathname !== page.route.split('?')[0]);
    return { page, group, icon: (group?.icon && ICONS[group.icon]) || null, deeper, afterHeader: page && !deeper ? <MetricCards module={page.code} /> : null };
  }, [modules, activeCode, pathname]);
  const routeOwner = modules.filter((m) => m.route && within(pathname, m.route)).sort((a, b) => b.route!.length - a.route!.length)[0];
  const blockedBy = routeOwner && locked.has(routeOwner.code) ? routeOwner
    : routeOwner?.parent_code && locked.has(routeOwner.parent_code) ? modules.find((m) => m.code === routeOwner.parent_code) : null;

  async function signOut() {
    await api('/auth/logout', { method: 'POST', body: {} });
    window.location.assign('/login');
  }

  return (
    <div className="flex min-h-screen">
      {mobileOpen && <div className="fixed inset-0 z-30 bg-ink/30 lg:hidden" onClick={() => setMobileOpen(false)} />}
      <aside
        className={`fixed inset-y-0 start-0 z-40 flex flex-col bg-[linear-gradient(180deg,#0b1f3a_0%,#0f2a4f_55%,#0b1f3a_100%)] border-e border-white/5 text-white lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          collapsed ? 'lg:w-16' : 'lg:w-64'} w-64 ${mobileOpen ? '' : 'max-lg:-translate-x-full rtl:max-lg:translate-x-full'} transition-all duration-200`}
      >
        <div className="flex h-16 items-center justify-between gap-2 px-3">
          {!collapsed && (
            <span className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-[10px] bg-[linear-gradient(135deg,#3b82f6,#2563eb)] text-[16px] font-bold text-white shadow-[0_4px_12px_rgba(37,99,235,0.4)]">F</span>
              <span className="leading-tight"><span className="block text-[15px] font-semibold tracking-tight text-white">FinanceAI</span><span className="block text-[11px] text-slate-400">Enterprise Finance Suite</span></span>
            </span>
          )}
          <button
            className="hidden rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:block transition"
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
        {!collapsed && <NavSearch modules={modules} lockedCodes={locked} onNavigate={() => setMobileOpen(false)} />}
        <Suspense fallback={null}><OwnerTracker modules={modules} onOwner={onOwner} /></Suspense>
        <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
          {!collapsed && (
            <>
              <QuickList title="Favourites" icon={Star} codes={nav.favourites} modules={modules} lockedCodes={locked} activeCode={activeCode} onNavigate={() => setMobileOpen(false)} />
              <QuickList title="Recent" icon={Clock} codes={nav.recent.filter((c) => !favourites.has(c)).slice(0, 5)} modules={modules} lockedCodes={locked} activeCode={activeCode} onNavigate={() => setMobileOpen(false)} />
            </>
          )}
          {modules.filter((m) => !m.parent_code).map((group) => (
            <Group
              key={group.code} group={group} items={modules.filter((m) => m.parent_code === group.code)} lockedCodes={locked} badges={badges}
              activeCode={activeCode} favourites={favourites} onPin={nav.pin}
              collapsed={collapsed} onExpand={() => setCollapsed(false)} onNavigate={() => setMobileOpen(false)}
            />
          ))}
        </nav>
        {!collapsed && can('copilot.use') && (
          <div className="mx-3 mb-2 rounded-2xl border border-indigo-400/20 bg-[linear-gradient(145deg,#1e3a8a_0%,#312e81_100%)] p-3.5 shadow-md">
            <div className="flex items-center gap-1.5">
              <Bot size={15} className="text-blue-400" />
              <p className="text-[13px] font-semibold text-white">AI Finance Copilot</p>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">Ask, analyse and get finance insights from your ledger.</p>
            <Link href="/copilot" onClick={() => setMobileOpen(false)} className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-[12px] font-semibold text-navy-dark shadow-xs transition hover:bg-slate-100">
              Ask FinanceAI <ArrowRight size={13} aria-hidden />
            </Link>
          </div>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/85">
          {user.impersonation?.isImpersonated && <SupportSessionBanner impersonation={user.impersonation} user={user} />}
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <button className="btn lg:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={16} /></button>
            <span className="flex items-center gap-1.5 rounded-lg border border-line bg-subtle/70 px-2.5 py-1 text-[13px] font-semibold text-ink max-xl:hidden" title="Organisation"><Building2 size={14} className="text-accent" />{tenant.name}</span>
            <label className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 hover:border-slate-300 transition cursor-pointer">
              <Building2 size={14} className="text-ink-2" aria-hidden />
              <span className="text-[11px] font-medium text-ink-2">Company:</span>
              <select className="bg-transparent text-[13px] font-semibold outline-none cursor-pointer" value={entity.id} onChange={(e) => setEntityId(e.target.value)}>
                {entities.map((e) => <option key={e.id} value={e.id}>{e.name}{e.status_code === 'ARCHIVED' ? ' (archived)' : ''}</option>)}
              </select>
            </label>
            <label className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition cursor-pointer ${
              period?.has_postings ? 'border-emerald-300 bg-emerald-50/40 text-emerald-900' : 'border-line bg-surface hover:border-slate-300'
            }`}>
              <CalendarDays size={14} className={period?.has_postings ? 'text-emerald-600' : 'text-ink-2'} aria-hidden />
              <span className={`text-[11px] font-medium ${period?.has_postings ? 'text-emerald-700' : 'text-ink-2'}`}>Period:</span>
              <select className="bg-transparent text-[13px] font-semibold outline-none cursor-pointer" value={period?.id ?? ''} onChange={(e) => setPeriodId(e.target.value)} disabled={!plainPeriods.length}>
                {plainPeriods.map((p) => <option key={p.id} value={p.id}>{p.name}{p.has_postings ? ' · posted' : ''}{p.status === 'CLOSED' ? ' · closed' : ''}</option>)}
              </select>
              {period?.has_postings && <span className="size-1.5 rounded-full bg-emerald-500" title="This period has posted journals" />}
            </label>
            <span className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1" title="Functional Currency">
              <Coins size={14} className="text-ink-2" aria-hidden />
              <span className="text-[11px] font-medium text-ink-2">Currency:</span>
              <span className="text-[13px] font-semibold text-ink">{entity.functional_currency}</span>
            </span>
            <div className="ms-auto flex items-center gap-2">
              <GlobalSearch />
              {user.isOperator && !user.impersonation?.isImpersonated && (
                <Link href="/platform" className="flex items-center gap-1.5 rounded-lg border border-line bg-subtle px-2.5 py-1 text-[12px] font-semibold text-ink-2 hover:text-accent transition" title="Platform operator console">
                  <ShieldAlert size={14} aria-hidden /><span className="max-md:hidden">Operator Console</span><ArrowUpRight size={12} aria-hidden />
                </Link>
              )}
              {status?.plan && (can('billing.manage')
                ? <Link href="/admin/billing" className="rounded-lg border border-line bg-subtle px-2.5 py-1 text-[12px] font-semibold text-ink-2 hover:bg-accent-soft hover:text-accent max-sm:hidden transition" title={`Status: ${status.plan.status_label}`}>{status.plan.name} plan</Link>
                : <span className="rounded-lg border border-line bg-subtle px-2.5 py-1 text-[12px] font-semibold text-ink-2 max-sm:hidden">{status.plan.name} plan</span>)}
              <Link href="/notifications" className="flex size-8 items-center justify-center rounded-full border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink transition relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} title="Notifications">
                <Bell size={15} aria-hidden />
                {unread > 0 && <span className="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-negative ring-2 ring-white" />}
              </Link>
              <Link href="/admin/organisation" className="flex size-8 items-center justify-center rounded-full border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink transition" aria-label="Settings" title="Settings">
                <Cog size={15} aria-hidden />
              </Link>
              <Link href="/support" className="flex size-8 items-center justify-center rounded-full border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink transition relative" aria-label={status?.answered_tickets ? `Help and support, ${status.answered_tickets} answered` : 'Help and support'} title="Help and support">
                <LifeBuoy size={15} aria-hidden />
                {Boolean(status?.answered_tickets) && <span className="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-accent ring-2 ring-white" />}
              </Link>
              <Link href="/account" className="flex items-center gap-2 rounded-full py-0.5 pe-2.5 ps-1 hover:bg-subtle transition" title="My account">
                <span className="flex size-8 items-center justify-center rounded-full bg-accent text-[12px] font-bold text-white shadow-2xs">{initials}</span>
                <span className="max-md:hidden leading-tight"><span className="block text-[13px] font-semibold text-ink">{user.name}</span><span className="block text-[10px] text-ink-2">{user.roles.map((r) => r.replaceAll('_', ' ').toLowerCase()).join(', ') || user.email}</span></span>
              </Link>
              <button className="flex size-8 items-center justify-center rounded-full border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-negative transition" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={15} aria-hidden /></button>
            </div>
          </div>
          {status && <Banners status={status} />}
        </header>
        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 md:p-6">
          <Suspense fallback={null}>
            <Breadcrumbs modules={modules} />
          </Suspense>
          {blockedBy ? <LockedModule label={blockedBy.label} canManage={can('billing.manage')} /> : <MenuPageContext.Provider value={menuPage}>{children}</MenuPageContext.Provider>}
        </main>
      </div>
    </div>
  );
}
