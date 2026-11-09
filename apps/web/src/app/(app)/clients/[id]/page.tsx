'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Archive, ArchiveRestore, Briefcase, CalendarDays, CheckCircle2, FileText, History, Landmark, Lock, Pencil, Plug, Settings, ShieldAlert, ShieldCheck, Trash2, Upload, Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, Suspense, useState } from 'react';
import { ArchiveDialog, CompanyAvatar, CompanyEditDrawer, DeleteCompanyDialog, useRefreshCompanies } from '@/components/companies/company-dialogs';
import { Card, EmptyState, ErrorState, FormError, Skeleton, StatusBadge } from '@/components/ui';
import { api, ApiError, formatDate, humanize } from '@/lib/api';
import { useWorkspace } from '@/lib/context';

const TABS = [
  { id: 'overview', label: 'Overview' }, { id: 'info', label: 'Company information' }, { id: 'settings', label: 'Financial settings' },
  { id: 'users', label: 'Users & permissions' }, { id: 'data', label: 'Financial data' }, { id: 'integrations', label: 'Integrations' },
  { id: 'documents', label: 'Documents' }, { id: 'activity', label: 'Activity history' }, { id: 'security', label: 'Security & access' },
] as const;
type Tab = typeof TABS[number]['id'];

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-line text-[13px]">
      {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-3 py-2"><dt className="text-ink-2">{k}</dt><dd className="min-w-0 break-words font-medium">{v ?? '—'}</dd></div>)}
    </dl>
  );
}

function Stat({ label, value, tone = '' }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 rounded-[12px] border border-line bg-surface p-3">
      <p className="text-[12px] text-ink-2">{label}</p>
      <p className={`mt-0.5 truncate text-[20px] font-bold tabular ${tone}`}>{value}</p>
    </div>
  );
}

function HoldCard({ company, canManage }: { company: any; canManage: boolean }) {
  const refresh = useRefreshCompanies();
  const [reason, setReason] = useState('');
  const hold = useMutation({
    mutationFn: (on: boolean) => api(`/companies/${company.id}/legal-hold`, { method: 'PUT', body: { hold: on, reason: on ? reason : undefined } }),
    onSuccess: () => { setReason(''); return refresh(); },
  });
  return (
    <Card title="Legal hold and retention">
      <div className="space-y-3 p-4 text-[13px]">
        <p className="flex items-start gap-2">
          {company.legal_hold ? <ShieldAlert size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden /> : <ShieldCheck size={16} className="mt-0.5 shrink-0 text-positive" aria-hidden />}
          <span>{company.legal_hold ? <>Under legal hold{company.legal_hold_reason ? `: ${company.legal_hold_reason}` : ''}. The company cannot be deleted until the hold is lifted.</> : 'No legal hold.'}</span>
        </p>
        <p className="text-ink-2">
          Statutory retention for {company.jurisdiction}: {company.record_retention_years ? `${company.record_retention_years} years after the latest posted journal. Deletion is blocked inside that window.` : 'not configured. A qualified person should set it under Standards & Jurisdictions before relying on it.'}
        </p>
        {canManage && (company.legal_hold ? (
          <button className="btn" disabled={hold.isPending} onClick={() => hold.mutate(false)}>Lift legal hold</button>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-56 flex-1">Reason<input className="field mt-1 w-full" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Dispute, investigation or regulator request" /></label>
            <button className="btn" disabled={hold.isPending || !reason.trim()} onClick={() => hold.mutate(true)}>Place legal hold</button>
          </div>
        ))}
        <FormError error={hold.error} />
      </div>
    </Card>
  );
}

function RetryJob({ job }: { job: any }) {
  const refresh = useRefreshCompanies();
  const [password, setPassword] = useState('');
  const retry = useMutation({ mutationFn: () => api(`/company-deletion-jobs/${job.id}/retry`, { method: 'POST', body: { password } }), onSuccess: () => refresh() });
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <input type="password" aria-label="Your password" placeholder="Password" className="field h-8 w-36" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button className="btn h-8" disabled={!password || retry.isPending} onClick={() => retry.mutate()}>Retry</button>
      <FormError error={retry.error} />
    </span>
  );
}

function Profile() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { user, entity, setEntityId, can, modules } = useWorkspace();
  const tab = (TABS.find((t) => t.id === search.get('tab'))?.id ?? 'overview') as Tab;
  const data = useQuery<any>({ queryKey: ['company', id], queryFn: () => api(`/companies/${id}`), retry: false });
  const [dialog, setDialog] = useState<null | 'edit' | 'archive' | 'delete'>(null);
  const route = (code: string) => modules.find((m) => m.code === code)?.route ?? null;
  const date = (d: string | null) => (d ? formatDate(String(d).slice(0, 10), user.locale) : '—');
  const stamp = (d: string | null) => (d ? formatDate(String(d), user.locale, user.timeZone) : '—');
  const month = (m: number) => new Intl.DateTimeFormat(user.locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m - 1, 1)));

  if (data.error) {
    const missing = data.error instanceof ApiError && data.error.status === 404;
    return <Card>{missing ? <EmptyState title="Company not found">It may have been deleted, or you may not have access. <Link className="text-accent hover:underline" href="/workspace/clients">Back to Client Companies</Link></EmptyState> : <ErrorState error={data.error} onRetry={() => data.refetch()} />}</Card>;
  }
  if (!data.data) return <Card><Skeleton rows={8} /></Card>;
  const { company: c, stats, periods, users, connections, imports, activity, deletions } = data.data;
  const archived = c.status_code === 'ARCHIVED';
  const manage = can('entities.manage');
  const open = (to: string | null) => { setEntityId(c.id); if (to) router.push(to); };

  const content: Record<Tab, ReactNode> = {
    overview: (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Posted journals" value={stats.posted_journals.toLocaleString(user.locale)} />
          <Stat label="Pending approvals" value={stats.awaiting_approval} tone={stats.awaiting_approval ? 'text-warning' : ''} />
          <Stat label="Open tasks" value={stats.open_tasks} />
          <Stat label="People with access" value={users ? users.length : '—'} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Profile">
            <div className="px-4 py-2"><Rows rows={[
              ['Reporting currency', c.functional_currency], ['Accounting framework', c.accounting_standard], ['Country', c.jurisdiction],
              ['Financial year', `Starts ${month(c.fiscal_year_start_month)}`], ['Current period', periods.current ? `${periods.current.name} (${humanize(periods.current.status)})` : '—'],
              ['Financial data', periods.with_postings ? `${periods.with_postings} of ${periods.total} periods have postings` : 'None yet'],
              ['Latest posting', date(stats.last_posting)],
            ]} /></div>
          </Card>
          <Card title="Recent activity" actions={<Link className="text-[12px] text-accent hover:underline" href={`?tab=activity`}>All activity</Link>}>
            {activity?.length ? (
              <ul className="divide-y divide-line px-4 text-[13px]">{activity.slice(0, 6).map((a: any) => (
                <li key={a.id} className="flex justify-between gap-3 py-2"><span>{humanize(a.action.replace(/\./g, ' '))}<span className="block text-[12px] text-ink-2">{a.actor_name}</span></span><span className="whitespace-nowrap text-[12px] text-ink-2">{stamp(a.created_at)}</span></li>
              ))}</ul>
            ) : <EmptyState title={activity ? 'No activity yet' : 'You do not have access to the activity history'} />}
          </Card>
        </div>
      </div>
    ),
    info: (
      <Card title="Company information" actions={manage && <button className="btn h-8" onClick={() => setDialog('edit')}><Pencil size={13} aria-hidden /> Edit</button>}>
        <div className="grid gap-x-8 px-4 py-2 lg:grid-cols-2">
          <Rows rows={[['Company name', c.name], ['Legal name', c.legal_name], ['Registration number', c.registration_number], ['Company type', c.company_type], ['Industry', c.industry]]} />
          <Rows rows={[['Address', [c.address_line, c.city, c.postal_code].filter(Boolean).join(', ') || null], ['Country', c.jurisdiction], ['Finance contact', c.contact_email], ['Phone', c.contact_phone], ['Created', stamp(c.created_at)]]} />
        </div>
      </Card>
    ),
    settings: (
      <Card title="Financial settings" actions={manage && <button className="btn h-8" onClick={() => setDialog('edit')}><Pencil size={13} aria-hidden /> Edit</button>}>
        <div className="px-4 py-2">
          <Rows rows={[
            ['Functional currency', <span key="c">{c.functional_currency} <span className="text-[12px] font-normal text-ink-2">{stats.all_journals ? '· fixed: the company has journals' : '· can change until the first journal'}</span></span>],
            ['Reporting currency', `${c.functional_currency}. Reports are in the functional currency; translation into another currency is not built.`],
            ['Accounting framework', c.accounting_standard], ['Fiscal calendar', `Monthly periods, year starting ${month(c.fiscal_year_start_month)}`],
            ['Periods', `${periods.total} (${periods.open} open, ${periods.closed} closed), ${date(periods.first)} to ${date(periods.last)}`],
            ['Number format', `${c.minor_units} decimal places, negatives in brackets`], ['Time zone', c.time_zone ?? 'Organisation default'],
            ['Consolidation', <span key="g">Set under <Link className="text-accent hover:underline" href={route('consolidated-statements') ?? '#'}>Consolidated Statements</Link></span>],
          ]} />
          <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
            {route('close') && <button className="btn h-8" onClick={() => open(route('close'))}><CalendarDays size={13} aria-hidden /> Manage periods</button>}
          </div>
        </div>
      </Card>
    ),
    users: (
      <Card title="Users & permissions" actions={can('users.manage') && route('users') && <Link className="btn h-8" href={route('users')!}><Users size={13} aria-hidden /> Manage users</Link>}>
        {!users ? <EmptyState title="Managing users needs the Users & Permissions permission" /> : !users.length ? <EmptyState title="No one has access yet" /> : (
          <div className="overflow-x-auto"><table className="fin-table">
            <thead><tr><th>Person</th><th>Access</th><th>Organisation roles</th><th>Roles in this company</th><th>Status</th></tr></thead>
            <tbody>{users.map((u: any) => (
              <tr key={u.id}><td>{u.name}<span className="block text-[12px] text-ink-2">{u.email}</span></td><td>{u.all_companies ? 'Every company' : 'Chosen companies'}</td>
                <td>{u.organisation_roles || '—'}</td><td>{u.company_roles.join(', ') || '—'}</td><td><StatusBadge status={u.is_active ? 'ACTIVE' : 'DISCONNECTED'} /></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    ),
    data: (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Posted journals" value={stats.posted_journals.toLocaleString(user.locale)} />
          <Stat label="Drafts" value={stats.drafts} />
          <Stat label="Periods with postings" value={`${periods.with_postings} / ${periods.total}`} />
          <Stat label="Bank accounts" value={stats.bank_accounts} />
        </div>
        <Card title="Work with the company's books">
          <div className="flex flex-wrap gap-2 p-4">
            {[['accounting-overview', 'Accounting overview', Briefcase], ['ledger', 'General ledger', FileText], ['trial-balance', 'Trial balance', FileText], ['statements', 'Financial statements', FileText], ['statement-upload', 'Upload financial data', Upload]]
              .filter(([code]) => route(code as string)).map(([code, label, Icon]: any) => (
                <button key={code} className="btn" disabled={code === 'statement-upload' && archived} onClick={() => open(route(code))}><Icon size={14} aria-hidden /> {label}</button>
              ))}
          </div>
        </Card>
      </div>
    ),
    integrations: (
      <Card title="Integrations" actions={route('sync-overview') && <button className="btn h-8" onClick={() => open(route('sync-overview'))}><Plug size={13} aria-hidden /> Connections</button>}>
        {!connections ? <EmptyState title="Viewing integrations needs the integrations permission" /> : !connections.length ? <EmptyState title="No connection is set for this company" /> : (
          <div className="overflow-x-auto"><table className="fin-table">
            <thead><tr><th>Connection</th><th>System</th><th>Status</th><th>Last successful sync</th></tr></thead>
            <tbody>{connections.map((k: any) => <tr key={k.id}><td><Link className="text-accent hover:underline" href={`/integrations/${k.slug}?connection=${k.id}`}>{k.name}</Link></td><td>{k.connector}</td><td><StatusBadge status={k.status} /></td><td>{stamp(k.last_success_at)}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
    ),
    documents: (
      <Card title="Uploaded financial documents">
        {!imports ? <EmptyState title="Viewing documents needs the ledger permission" /> : !imports.length ? <EmptyState title="No statements have been uploaded" /> : (
          <div className="overflow-x-auto"><table className="fin-table">
            <thead><tr><th>Upload</th><th>Status</th><th className="num">Periods</th><th>By</th><th>Uploaded</th></tr></thead>
            <tbody>{imports.map((i: any) => <tr key={i.id}><td>{i.title}</td><td><StatusBadge status={i.status} /></td><td className="num">{i.columns_count}</td><td>{i.created_by_name ?? '—'}</td><td>{stamp(i.created_at)}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
    ),
    activity: (
      <Card title="Activity history">
        {!activity ? <EmptyState title="Viewing activity needs the ledger permission" /> : !activity.length ? <EmptyState title="No activity yet" /> : (
          <div className="overflow-x-auto"><table className="fin-table">
            <thead><tr><th>When</th><th>Action</th><th>Record</th><th>By</th></tr></thead>
            <tbody>{activity.map((a: any) => <tr key={a.id}><td className="whitespace-nowrap">{stamp(a.created_at)}</td><td>{humanize(a.action.replace(/\./g, ' '))}</td><td>{humanize(a.subject_type)}</td><td>{a.actor_name}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
    ),
    security: (
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Status">
          <div className="space-y-3 p-4 text-[13px]">
            <p>{archived ? <>Archived {date(c.archived_at)}{c.archived_by_name ? ` by ${c.archived_by_name}` : ''}. It takes no new transactions; history stays readable.</> : 'Active. Transactions can be recorded.'}</p>
            {manage && <button className="btn" onClick={() => setDialog('archive')}>{archived ? <><ArchiveRestore size={14} aria-hidden /> Restore company</> : <><Archive size={14} aria-hidden /> Archive company</>}</button>}
          </div>
        </Card>
        <HoldCard company={c} canManage={manage} />
        <Card title="Deletion history">
          {!deletions.length ? <EmptyState title="No deletion has been requested" /> : (
            <ul className="divide-y divide-line px-4 text-[13px]">{deletions.map((d: any) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{d.status_label}<span className="block text-[12px] text-ink-2">{d.requested_by_name} · {stamp(d.created_at)}</span></span>
                {d.status_code === 'FAILED' && can('entities.delete') && <RetryJob job={d} />}
              </li>
            ))}</ul>
          )}
        </Card>
        {can('entities.delete') && (
          <section className="rounded-2xl border border-negative/30 bg-surface">
            <h2 className="flex items-center gap-2 border-b border-negative/20 px-5 py-3.5 text-[14px] font-bold text-negative"><Lock size={15} aria-hidden /> Danger zone</h2>
            <div className="space-y-3 p-4 text-[13px]">
              <p className="text-ink-2">Permanently delete the company and every record it owns: journals, ledgers, statements, subledgers, budgets, models, imports, integrations and AI history. People and organisation-wide data are kept. This cannot be undone.</p>
              <button className="btn btn-danger" onClick={() => setDialog('delete')}><Trash2 size={14} aria-hidden /> Delete company…</button>
            </div>
          </section>
        )}
      </div>
    ),
  };

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <CompanyAvatar name={c.name} archived={archived} size="lg" />
          <div className="min-w-0">
            <h1 className="text-[24px] font-bold tracking-tight text-ink">{c.name}</h1>
            <p className="mt-0.5 text-[13px] text-ink-2">{[c.legal_name, c.registration_number, c.jurisdiction, c.functional_currency, c.accounting_standard].filter(Boolean).join(' · ')}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${archived ? 'bg-subtle text-ink-2' : 'bg-positive-soft text-positive'}`}>{archived ? <Archive size={11} aria-hidden /> : <CheckCircle2 size={11} aria-hidden />}{c.status_label}</span>
              {c.id === entity.id && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">Current company</span>}
              {c.legal_hold && <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning"><ShieldAlert size={11} aria-hidden />Legal hold</span>}
            </div>
          </div>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => open(route('overview'))}><Briefcase size={15} aria-hidden /> Open workspace</button>
          {manage && <button className="btn" onClick={() => setDialog('edit')}><Pencil size={15} aria-hidden /> Edit company</button>}
          <Link className="btn" href="/workspace/clients"><Landmark size={15} aria-hidden /> All companies</Link>
        </div>
      </div>
      <nav aria-label="Company sections" className="no-print mb-4 flex max-w-full gap-1 overflow-x-auto rounded-[12px] border border-line bg-surface p-1">
        {TABS.map((t) => (
          <Link key={t.id} href={`?tab=${t.id}`} scroll={false} aria-current={tab === t.id ? 'page' : undefined}
            className={`whitespace-nowrap rounded-[9px] px-3 py-1.5 text-[13px] font-medium ${tab === t.id ? 'bg-navy text-white' : 'text-ink hover:bg-subtle'}`}>
            {t.id === 'security' ? <span className="inline-flex items-center gap-1"><Settings size={12} aria-hidden />{t.label}</span> : t.id === 'activity' ? <span className="inline-flex items-center gap-1"><History size={12} aria-hidden />{t.label}</span> : t.label}
          </Link>
        ))}
      </nav>
      {content[tab]}
      {dialog === 'edit' && <CompanyEditDrawer company={c} hasJournals={stats.all_journals > 0} onClose={() => setDialog(null)} />}
      {dialog === 'archive' && <ArchiveDialog company={c} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteCompanyDialog company={c} onClose={() => setDialog(null)} />}
    </>
  );
}

export default function CompanyProfilePage() {
  return <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><Profile /></Suspense>;
}
