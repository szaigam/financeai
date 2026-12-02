import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site/meta';

/** Public pages may be indexed; the application, its API and the sign-in flows may not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/super-admin', '/platform', '/overview', '/admin/', '/sign-in', '/signup', '/reset-password', '/verify-email', '/invite'] }],
    ...(SITE_URL ? { sitemap: `${SITE_URL}/sitemap.xml` } : {}),
  };
}
