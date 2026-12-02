'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { FOOTER, SITE_NAV } from '@/lib/site/content';
import { useSession, useSiteInfo } from './site-data';

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-accent" aria-label="FinAI Suite home">
      {/* The application's own mark (app/icon.svg). */}
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#356AE6" /><path d="M9 21v-6M16 21V10M23 21v-9" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" /></svg>
      <span className="text-[17px] font-bold tracking-tight text-navy">FinAI Suite</span>
    </Link>
  );
}

function AccountLinks({ stacked = false }: { stacked?: boolean }) {
  const session = useSession();
  const site = useSiteInfo();
  const cls = stacked ? 'flex flex-col gap-2' : 'flex items-center gap-2';
  if (session.data) return <div className={cls}><Link href="/overview" className="btn btn-primary justify-center">Open the app</Link></div>;
  return (
    <div className={cls}>
      <Link href="/sign-in" className="btn justify-center">Sign in</Link>
      {site.data?.signup_enabled !== false && <Link href="/signup" className="btn btn-primary justify-center">Get started</Link>}
    </div>
  );
}

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  const active = (href: string) => path === href || path.startsWith(`${href}/`);
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
        <Logo />
        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {SITE_NAV.map((n) => (
              <li key={n.href}>
                <Link href={n.href} aria-current={active(n.href) ? 'page' : undefined}
                  className={`rounded-md px-3 py-2 text-[14px] font-medium hover:bg-subtle ${active(n.href) ? 'text-accent' : 'text-ink'}`}>{n.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="hidden lg:block"><AccountLinks /></div>
        <button type="button" className="btn lg:hidden" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen(!open)}>
          <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Main" className="border-t border-line bg-white px-4 pb-4 lg:hidden">
          <ul className="py-2">
            {SITE_NAV.map((n) => (
              <li key={n.href}><Link href={n.href} className="block rounded-md px-2 py-3 text-[15px] font-medium text-ink hover:bg-subtle" aria-current={active(n.href) ? 'page' : undefined}>{n.label}</Link></li>
            ))}
            <li><Link href="/about" className="block rounded-md px-2 py-3 text-[15px] font-medium text-ink hover:bg-subtle">About</Link></li>
            <li><Link href="/contact" className="block rounded-md px-2 py-3 text-[15px] font-medium text-ink hover:bg-subtle">Contact</Link></li>
          </ul>
          <AccountLinks stacked />
        </nav>
      )}
    </header>
  );
}

export function SiteFooter() {
  const site = useSiteInfo();
  return (
    <footer className="mt-20 border-t border-line bg-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 lg:grid-cols-6">
        <div className="lg:col-span-1">
          <Logo />
          <p className="mt-3 text-[13px] text-ink-2">Financial analysis, planning and reporting software for finance teams.</p>
        </div>
        {FOOTER.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className="text-[13px] font-semibold text-ink">{group.title}</h2>
            <ul className="mt-3 space-y-2">
              {group.links.map(([href, label]) => <li key={href}><Link href={href} className="text-[13px] text-ink-2 hover:text-accent">{label}</Link></li>)}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-[12px] text-ink-2">
          <span>© {new Date().getFullYear()} {site.data?.legal_entity ?? 'FinAI Suite'}</span>
          <span>FinAI Suite is software. It does not provide financial, tax, legal or investment advice.</span>
        </div>
      </div>
    </footer>
  );
}

// ------------------------------------------------------------------------------------------ page building blocks

export function PageHero({ eyebrow, title, children, actions }: { eyebrow?: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <section className="border-b border-line bg-gradient-to-b from-accent-soft/60 to-white">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:py-20">
        {eyebrow && <p className="text-[13px] font-semibold uppercase tracking-wide text-accent">{eyebrow}</p>}
        <h1 className="mt-2 max-w-3xl text-3xl font-bold tracking-tight text-navy sm:text-4xl">{title}</h1>
        {children && <div className="mt-4 max-w-2xl text-[16px] leading-7 text-ink-2">{children}</div>}
        {actions && <div className="mt-6 flex flex-wrap gap-3">{actions}</div>}
      </div>
    </section>
  );
}

export function Section({ title, intro, children, id }: { title?: string; intro?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="mx-auto max-w-6xl px-4 py-12">
      {title && <h2 className="text-2xl font-bold tracking-tight text-navy">{title}</h2>}
      {intro && <div className="mt-2 max-w-3xl text-[15px] leading-7 text-ink-2">{intro}</div>}
      <div className={title || intro ? 'mt-6' : ''}>{children}</div>
    </section>
  );
}

export function Tile({ href, title, children }: { href?: string; title: string; children?: ReactNode }) {
  const body = (
    <>
      <h3 className="text-[16px] font-semibold text-ink">{title}</h3>
      {children && <div className="mt-2 text-[14px] leading-6 text-ink-2">{children}</div>}
    </>
  );
  return href
    ? <Link href={href} className="block rounded-2xl border border-line bg-white p-5 shadow-xs transition hover:border-accent hover:shadow-sm focus-visible:outline-2 focus-visible:outline-accent">{body}</Link>
    : <div className="rounded-2xl border border-line bg-white p-5 shadow-xs">{body}</div>;
}

export function Breadcrumbs({ items }: { items: [string, string | null][] }) {
  return (
    <nav aria-label="Breadcrumb" className="mx-auto max-w-6xl px-4 pt-4 text-[13px] text-ink-2">
      <ol className="flex flex-wrap gap-1">
        {items.map(([label, href], i) => (
          <li key={label} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden="true">/</span>}
            {href ? <Link href={href} className="hover:text-accent">{label}</Link> : <span aria-current="page" className="text-ink">{label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function CallToAction({ title = 'See it with your own figures', text = 'Create an organisation, upload a trial balance, and the statements and analysis are prepared from it.' }: { title?: string; text?: string }) {
  const site = useSiteInfo();
  return (
    <section className="mx-auto max-w-6xl px-4 py-12">
      <div className="rounded-3xl border border-line bg-navy px-6 py-10 text-white sm:px-10">
        <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
        <p className="mt-2 max-w-2xl text-[15px] text-white/80">{text}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          {site.data?.signup_enabled !== false
            ? <Link href="/signup" className="btn bg-white text-navy hover:bg-subtle">Get started</Link>
            : <Link href="/contact" className="btn bg-white text-navy hover:bg-subtle">Contact us</Link>}
          <Link href="/pricing" className="btn border-white/40 bg-transparent text-white hover:bg-white/10">View pricing</Link>
        </div>
      </div>
    </section>
  );
}

export function StatusPill({ status }: { status: string }) {
  const tone: Record<string, string> = {
    AVAILABLE: 'bg-positive-soft text-positive', BETA: 'bg-info-soft text-info', NOT_CONFIGURED: 'bg-warning-soft text-warning', NOT_OFFERED: 'bg-subtle text-ink-2',
  };
  const label: Record<string, string> = { AVAILABLE: 'Available', BETA: 'Beta', NOT_CONFIGURED: 'Not configured', NOT_OFFERED: 'Not in any plan' };
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${tone[status] ?? 'bg-subtle text-ink-2'}`}>{label[status] ?? status}</span>;
}
