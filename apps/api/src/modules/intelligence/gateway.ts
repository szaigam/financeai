import { type Queryable, getSetting, timestamp } from '../../db/db.js';
import { unseal } from '../platform/crypto.js';
import { type Adapter, type ChatReply, type ChatRequest, ProviderError, adapters, providerKey } from './providers.js';

/**
 * The one way FinAI reaches an AI provider. Enabled providers are tried in order (default first, then sort order).
 * A rate limit, time-out or server error is retried with a doubling wait; a provider that keeps failing is skipped
 * for a while (circuit breaker); then the next provider is tried. Every attempt is logged in ai_inference_audit with
 * its outcome, latency, the tokens the provider reported and the cost at the operator's prices.
 *
 * Calculations never come through here: the assistants read the engine's results through tools.
 */
export interface ReadyProvider {
  code: string; label: string; model: string; adapter: Adapter; apiKey: string; options: Record<string, unknown>;
  input_price_per_mtok: string | null; output_price_per_mtok: string | null;
}

export interface CallContext {
  tenantId: string | null; userId: string | null; entityId?: string | null; conversationId?: string | null;
  agentCode: string; purpose: 'ANSWER' | 'TEST';
}

export class NoProviderAnswered extends Error {
  constructor(readonly attempts: string[]) { super(attempts.join(' ')); }
}

const circuits = new Map<string, { failures: number; openUntil: number }>();

/** For tests and for an operator who has just fixed a provider. */
export function resetCircuits(code?: string) { if (code) circuits.delete(code); else circuits.clear(); }

export function circuitState(code: string) {
  const c = circuits.get(code);
  return c && c.openUntil > Date.now() ? { open: true, until: new Date(c.openUntil).toISOString() } : { open: false, until: null };
}

function prepare(row: any): ReadyProvider | string {
  const adapter = adapters[row.adapter];
  if (!adapter) return `${row.label} has no adapter in this build.`;
  if (!row.model) return `${row.label} has no model set.`;
  const key = providerKey(row, unseal);
  if ('problem' in key) return `${row.label}: ${key.problem}`;
  let options: Record<string, unknown> = {};
  try { options = row.request_options ? JSON.parse(row.request_options) : {}; } catch { return `${row.label}: its request options are not valid JSON.`; }
  return { ...row, adapter, apiKey: key.key, options };
}

/** Enabled providers that can be called, in order, and why the others cannot. */
export async function readyProviders(db: Queryable): Promise<{ ready: ReadyProvider[]; problems: string[] }> {
  const rows = await db.query('SELECT * FROM ai_providers WHERE is_enabled = 1 ORDER BY is_default DESC, sort_order');
  const ready: ReadyProvider[] = [];
  const problems: string[] = [];
  for (const row of rows) {
    const p = prepare(row);
    if (typeof p === 'string') problems.push(p); else ready.push(p);
  }
  return { ready, problems };
}

/** One provider row by code, enabled or not, for the operator's connection test. */
export async function providerByCode(db: Queryable, code: string): Promise<ReadyProvider | string | null> {
  const [row] = await db.query('SELECT * FROM ai_providers WHERE code = ?', [code]);
  return row ? prepare(row) : null;
}

/** Cost at the operator's prices per million tokens; null when a price is not set, never a guess. */
export function estimateCost(p: Pick<ReadyProvider, 'input_price_per_mtok' | 'output_price_per_mtok'>, usage: { input: number; output: number }): number | null {
  if (p.input_price_per_mtok === null || p.output_price_per_mtok === null || p.input_price_per_mtok === undefined || p.output_price_per_mtok === undefined) return null;
  return (usage.input * Number(p.input_price_per_mtok) + usage.output * Number(p.output_price_per_mtok)) / 1_000_000;
}

async function log(db: Queryable, ctx: CallContext, p: ReadyProvider, attempt: number, ms: number, outcome: 'OK' | 'FAILED', usage: { input: number; output: number }, error?: ProviderError) {
  await db.run(
    `INSERT INTO ai_inference_audit (id, tenant_id, user_id, provider_code, entity_id, conversation_id, model_id, agent_code, purpose, attempt, outcome, http_status, error_message,
       prompt_tokens, completion_tokens, estimated_cost, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), ctx.tenantId ?? 'platform', ctx.userId, p.code, ctx.entityId ?? null, ctx.conversationId ?? null, p.model, ctx.agentCode, ctx.purpose, attempt, outcome,
      error?.status ?? null, error ? error.message.slice(0, 255) : null, usage.input, usage.output, estimateCost(p, usage), ms, timestamp()],
  ).catch(() => undefined); // The log must never stop an answer.
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sends one request, trying providers in turn. Within one question the provider that answered first must answer the
 * rest (its own turns are replayed), so callers pass `only` after the first round.
 */
export async function complete(
  db: Queryable, ctx: CallContext, providers: ReadyProvider[], request: Omit<ChatRequest, 'model' | 'apiKey' | 'options'>, retryBaseMs = 500,
): Promise<{ reply: ChatReply; provider: ReadyProvider; attempts: string[] }> {
  const [retries, threshold, openSeconds] = await Promise.all([
    getSetting(db, 'ai_retry_count'), getSetting(db, 'ai_circuit_failures'), getSetting(db, 'ai_circuit_seconds'),
  ]);
  const attempts: string[] = [];
  for (const p of providers) {
    if (circuitState(p.code).open) { attempts.push(`${p.label} was skipped after repeated failures.`); continue; }
    let last: ProviderError | null = null;
    for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
      const started = Date.now();
      try {
        const reply = await p.adapter({ ...request, model: p.model, apiKey: p.apiKey, options: p.options });
        await log(db, ctx, p, attempt, Date.now() - started, 'OK', reply.usage);
        circuits.delete(p.code);
        return { reply, provider: p, attempts };
      } catch (error) {
        last = error instanceof ProviderError ? error : new ProviderError(null, String((error as Error)?.message ?? error).slice(0, 200));
        await log(db, ctx, p, attempt, Date.now() - started, 'FAILED', { input: 0, output: 0 }, last);
        if (!last.retryable || attempt > retries) break;
        await wait(retryBaseMs * 2 ** (attempt - 1));
      }
    }
    attempts.push(`${p.label} did not answer (${last?.message ?? 'unknown error'}).`);
    const c = circuits.get(p.code) ?? { failures: 0, openUntil: 0 };
    c.failures += 1;
    if (c.failures >= threshold) { c.openUntil = Date.now() + openSeconds * 1000; c.failures = 0; }
    circuits.set(p.code, c);
  }
  throw new NoProviderAnswered(attempts);
}
