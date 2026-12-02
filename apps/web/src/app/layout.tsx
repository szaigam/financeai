import '@fontsource-variable/inter';
import './globals.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';

export const metadata: Metadata = { title: 'FinAI Suite', description: 'Financial analysis, planning and reporting software for finance teams.' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // Browser extensions such as Grammarly add attributes to <html> and <body> before React loads. Ignoring attribute
    // differences on these two elements only (it does not reach their children) keeps that from being reported as an error,
    // while real mismatches inside the application are still caught. The workspace also changes lang and dir after load.
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
