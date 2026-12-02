import type { Metadata } from 'next';

/** The site's public address, when the deployment sets it; canonical URLs and the sitemap use it, and are left out without it. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? '').replace(/\/$/, '');

export function pageMeta(title: string, description: string, path: string): Metadata {
  return {
    title: `${title} | FinAI Suite`,
    description,
    ...(SITE_URL ? { alternates: { canonical: `${SITE_URL}${path}` } } : {}),
    openGraph: { title: `${title} | FinAI Suite`, description, type: 'website', siteName: 'FinAI Suite', ...(SITE_URL ? { url: `${SITE_URL}${path}` } : {}) },
  };
}
