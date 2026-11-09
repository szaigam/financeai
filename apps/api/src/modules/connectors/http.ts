import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/** A sync failure. Transient ones (network, timeouts, rate limits, server errors) are retried; the rest need a person. */
export class SyncError extends Error {
  constructor(message: string, readonly transient: boolean) {
    super(message);
  }
}

function privateAddress(ip: string) {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return privateAddress(v.slice(7));
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export interface HttpOptions { timeoutSeconds: number; allowPrivate: boolean }
export interface HttpRequest { method?: string; headers?: Record<string, string>; body?: string | URLSearchParams }

/**
 * Fetches from an outside system. Addresses come from tenant settings, so private and local networks are refused
 * unless the platform allows them; otherwise a connection could be pointed at the server's own network.
 */
export async function request(url: string, init: HttpRequest, options: HttpOptions): Promise<{ status: number; text: string; headers: Headers }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SyncError(`"${url}" is not a valid address.`, false);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new SyncError('Only http and https addresses can be used.', false);
  if (!options.allowPrivate) {
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    let addresses: string[];
    try {
      addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
    } catch {
      throw new SyncError(`${host} could not be found.`, true);
    }
    if (addresses.some(privateAddress)) {
      throw new SyncError(`${host} is on a private or local network, which this server does not call. A platform operator can allow it under Platform settings.`, false);
    }
  }
  let res: Response;
  try {
    res = await fetch(parsed, { method: init.method ?? 'GET', headers: init.headers, body: init.body, redirect: 'error', signal: AbortSignal.timeout(options.timeoutSeconds * 1000) });
  } catch (error) {
    const timedOut = (error as Error).name === 'TimeoutError';
    throw new SyncError(timedOut ? `${parsed.host} did not answer within ${options.timeoutSeconds} seconds.` : `${parsed.host} could not be reached: ${(error as Error).message}`, true);
  }
  const text = await res.text();
  if (res.status === 429 || res.status >= 500) throw new SyncError(`${parsed.host} answered ${res.status}: ${text.slice(0, 300)}`, true);
  if (res.status === 401 || res.status === 403) throw new SyncError(`${parsed.host} refused the credentials (${res.status}): ${text.slice(0, 300)}`, false);
  if (res.status >= 400) throw new SyncError(`${parsed.host} answered ${res.status}: ${text.slice(0, 300)}`, false);
  return { status: res.status, text, headers: res.headers };
}

export function json(text: string, source: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new SyncError(`${source} did not send JSON: ${text.slice(0, 200)}`, false);
  }
}
