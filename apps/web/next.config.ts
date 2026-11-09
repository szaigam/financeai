import { join } from 'node:path';
import type { NextConfig } from 'next';
import { ROUTE_ALIASES } from './src/lib/routes';

const apiUrl = process.env.API_URL ?? 'http://127.0.0.1:4000';
const isDev = process.env.NODE_ENV !== 'production';

// Every script, style, font and request is same-origin; nothing is loaded from elsewhere. Next's inline bootstrap scripts
// need 'unsafe-inline' without per-request nonces, and the development server also needs eval and its reload socket.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  poweredByHeader: false,
  // Lets a second dev server run beside the usual one without sharing its build folder.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  // The dev server only trusts localhost by default, which blocks live reload when opened on the IP.
  allowedDevOrigins: ['127.0.0.1', 'localhost', '10.209.64.106', '192.168.137.81'],
  turbopack: { root: join(__dirname, '..', '..') },
  // Same-origin proxy: the browser only ever talks to this app, so the session cookie stays strict.
  // Module addresses (/finance/ratios) are served by the existing pages, ahead of dynamic routes such as /integrations/[slug].
  async rewrites() {
    return {
      beforeFiles: ROUTE_ALIASES.map((a) => ({ source: a.path, destination: a.page })),
      afterFiles: [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }],
      fallback: [],
    };
  },
  // Old addresses send people to the new ones, keeping any query string, so bookmarks and links keep working.
  async redirects() {
    return ROUTE_ALIASES.filter((a) => !a.noRedirect).map((a) => ({ source: a.page, destination: a.path, permanent: false }));
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        // Browsers ignore this over plain HTTP, so it only takes effect once the site is served over HTTPS.
        ...(isDev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
      ],
    }];
  },
};

export default config;
