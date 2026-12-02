import type { MetadataRoute } from 'next';
import { ARTICLES } from '@/lib/site/articles';
import { FEATURES, INDUSTRIES, SERVICES, SOLUTIONS } from '@/lib/site/content';
import { SITE_URL } from '@/lib/site/meta';

/** Public pages only. Without NEXT_PUBLIC_SITE_URL the addresses are relative, which crawlers do not accept: set it in production. */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ['', '/about', '/services', '/features', '/solutions', '/industries', '/connectors', '/pricing', '/contact', '/faq', '/resources', '/insights', '/careers', '/security', '/privacy', '/terms', '/cookies',
    ...SERVICES.map((s) => `/services/${s.slug}`), ...FEATURES.map((f) => `/features/${f.slug}`), ...SOLUTIONS.map((s) => `/solutions/${s.slug}`),
    ...INDUSTRIES.map((s) => `/industries/${s.slug}`), ...ARTICLES.map((a) => `/insights/${a.slug}`)];
  return pages.map((p) => ({ url: `${SITE_URL}${p || '/'}` }));
}
