import Link from 'next/link';
import type { ReactNode } from 'react';

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <Link href="/" className="flex items-center gap-3" aria-label="FinAI Suite home">
          <svg viewBox="0 0 32 32" className="size-10" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#356AE6" /><path d="M9 21v-6M16 21V10M23 21v-9" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" /></svg>
          <div><h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>{subtitle && <p className="text-[12px] font-medium text-slate-500">{subtitle}</p>}</div>
        </Link>
        <div className="mt-5">{children}</div>
      </div>
    </main>
  );
}
