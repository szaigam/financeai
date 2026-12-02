import Link from 'next/link';
import { SiteFooter, SiteHeader } from '@/components/site/site-chrome';

export const metadata = { title: 'Page not found | FinAI Suite' };

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main id="main" className="mx-auto flex max-w-3xl flex-1 flex-col items-start justify-center px-4 py-20">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-accent">404</p>
        <h1 className="mt-2 text-3xl font-bold text-navy">This page does not exist</h1>
        <p className="mt-3 text-[16px] text-ink-2">The address may be mistyped, or the page may have moved.</p>
        <div className="mt-6 flex flex-wrap gap-3"><Link href="/" className="btn btn-primary">Home</Link><Link href="/features" className="btn">Features</Link><Link href="/contact" className="btn">Contact</Link></div>
      </main>
      <SiteFooter />
    </div>
  );
}
