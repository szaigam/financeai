import { randomUUID } from 'node:crypto';
import { envelope, resolveV1 } from './v1.js';

const INCOMING_ID = /^[A-Za-z0-9._-]{8,64}$/;
const VERSIONED = /^\/api\/v1(?=\/|\?|$)/;

/**
 * Runs before anything Nest installs, including PlatformGate, so every later check sees one canonical path.
 *
 * /api/v1/... is the published, versioned address and /api/... stays for existing clients; both reach the same handler
 * after the same checks. The rewrite has to come first because the plan check maps paths to modules and treats a path
 * it does not recognise as belonging to none.
 *
 * Every response carries X-Request-Id: the caller's own id when it sends a well-formed one, otherwise a new one. The
 * same id is on the log line, so a reported problem can be found.
 */
export function front(options: { log: boolean }) {
  return (req: any, res: any, next: () => void) => {
    const started = process.hrtime.bigint();
    const offered = String(req.headers['x-request-id'] ?? '');
    const id = INCOMING_ID.test(offered) ? offered : randomUUID();
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    // originalUrl too: PlatformGate reads it to pick the sign-in and webhook bodies it must inspect.
    // A v1 address is resolved to the route that serves it (canonical names in v1.ts), and its JSON answer is wrapped in
    // the v1 envelope (success, data, metadata, errors, warnings).
    if (VERSIONED.test(req.url)) {
      req.url = req.originalUrl = resolveV1(req.method, req.url);
      res.setHeader('X-API-Version', 'v1');
      const json = res.json?.bind(res);
      if (json) res.json = (body: any) => json(envelope(res.statusCode, body, { query: req.query ?? Object.fromEntries(new URLSearchParams(String(req.url).split('?')[1] ?? '')), body: req.body, requestId: id }));
    }

    if (options.log) {
      res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        // The query string is left out: feed tokens and OAuth codes travel there.
        const entry = {
          time: new Date().toISOString(), level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
          requestId: id, method: req.method, path: String(req.url).split('?')[0], status: res.statusCode, ms: Math.round(ms * 10) / 10,
          tenantId: req.actor?.tenantId, userId: req.actor?.id,
        };
        process.stdout.write(`${JSON.stringify(entry)}\n`);
      });
    }
    next();
  };
}
