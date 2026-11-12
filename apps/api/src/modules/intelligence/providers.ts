import Anthropic from '@anthropic-ai/sdk';

export interface ToolDefinition { name: string; description: string; schema: Record<string, unknown> }
export type ChatMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text?: string; raw?: unknown }
  | { role: 'tool_results'; results: { id: string; content: string; isError: boolean }[] };

export interface ChatRequest {
  model: string; apiKey: string; system: string; messages: ChatMessage[]; tools: ToolDefinition[]; maxTokens: number; options: Record<string, unknown>;
}
export interface ChatReply {
  stop: 'done' | 'tools' | 'truncated' | 'refused';
  text: string;
  toolCalls: { id: string; name: string; input: Record<string, unknown> }[];
  /** The provider's own assistant turn, replayed unchanged within a question. */
  raw: unknown;
  usage: { input: number; output: number };
}
export type Adapter = (request: ChatRequest) => Promise<ChatReply>;

function toClaudeMessages(messages: ChatMessage[]) {
  return messages.map((m) => {
    if (m.role === 'user') return { role: 'user', content: m.text };
    if (m.role === 'assistant') return { role: 'assistant', content: m.raw ?? m.text ?? '' };
    return { role: 'user', content: m.results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, is_error: r.isError })) };
  });
}

const anthropic: Adapter = async (request) => {
  const { endpoint, timeoutMs, rest } = connection(request.options);
  // Retries are FinAI's (with fallback across providers), so the SDK's own are off.
  const client = new Anthropic({ apiKey: request.apiKey, baseURL: endpoint, timeout: timeoutMs, maxRetries: 0 });
  // Betas, fallbacks and effort are provider configuration in the database, so they sit in the request as data.
  let response: any;
  try {
    response = await client.beta.messages.create({
      model: request.model,
      max_tokens: request.maxTokens,
      system: request.system,
      cache_control: { type: 'ephemeral' },
      ...(request.tools.length ? { tools: request.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema, strict: true })) } : {}),
      messages: toClaudeMessages(request.messages),
      ...rest,
    } as any);
  } catch (error: any) {
    throw new ProviderError(typeof error?.status === 'number' ? error.status : null, String(error?.message ?? error).slice(0, 200));
  }
  const text = response.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
  const toolCalls = response.content.filter((b: any) => b.type === 'tool_use').map((b: any) => ({ id: b.id, name: b.name, input: b.input }));
  const stop = response.stop_reason === 'tool_use' ? 'tools' : response.stop_reason === 'refusal' ? 'refused' : response.stop_reason === 'max_tokens' ? 'truncated' : 'done';
  return { stop, text, toolCalls, raw: response.content, usage: { input: response.usage.input_tokens, output: response.usage.output_tokens } };
};

const pip: Adapter = async (request) => {
  const aiUrl = process.env.AI_SERVICE_URL || 'http://localhost:8002';
  // If the last message contains tool_results, format them into context
  let lastMessageText = '';
  for (const m of request.messages) {
    if (m.role === 'user') lastMessageText = m.text;
    else if (m.role === 'tool_results') {
      lastMessageText += '\n\nTool Results:\n' + m.results.map((r) => r.content).join('\n');
    }
  }

  // First round without tool results: check if any tools should be called
  const hasToolResults = request.messages.some((m) => m.role === 'tool_results');
  if (!hasToolResults && request.tools.length > 0) {
    // Intelligently select financial tools based on query context
    const lower = lastMessageText.toLowerCase();
    const toolCalls: { id: string; name: string; input: Record<string, unknown> }[] = [];
    
    if (lower.includes('period') || lower.includes('when')) {
      const tool = request.tools.find((t) => t.name === 'list_periods');
      if (tool) toolCalls.push({ id: 'call_periods_' + Date.now(), name: 'list_periods', input: {} });
    }
    if (lower.includes('income') || lower.includes('margin') || lower.includes('profit') || lower.includes('revenue') || lower.includes('cogs')) {
      const tool = request.tools.find((t) => t.name === 'get_income_statement');
      if (tool) toolCalls.push({ id: 'call_is_' + Date.now(), name: 'get_income_statement', input: {} });
    }
    if (lower.includes('balance') || lower.includes('asset') || lower.includes('liabilit')) {
      const tool = request.tools.find((t) => t.name === 'get_balance_sheet');
      if (tool) toolCalls.push({ id: 'call_bs_' + Date.now(), name: 'get_balance_sheet', input: {} });
    }
    if (lower.includes('ratio') || lower.includes('current') || lower.includes('quick') || lower.includes('solvency')) {
      const tool = request.tools.find((t) => t.name === 'get_ratios');
      if (tool) toolCalls.push({ id: 'call_ratios_' + Date.now(), name: 'get_ratios', input: {} });
    }
    if (lower.includes('cash') || lower.includes('runway') || lower.includes('burn') || lower.includes('bank')) {
      const tool = request.tools.find((t) => t.name === 'get_cash_position');
      if (tool) toolCalls.push({ id: 'call_cash_' + Date.now(), name: 'get_cash_position', input: {} });
    }
    if (lower.includes('receivable') || lower.includes('customer') || lower.includes('ar')) {
      const tool = request.tools.find((t) => t.name === 'get_receivables_aging');
      if (tool) toolCalls.push({ id: 'call_ar_' + Date.now(), name: 'get_receivables_aging', input: {} });
    }
    if (lower.includes('payable') || lower.includes('vendor') || lower.includes('bill') || lower.includes('ap')) {
      const tool = request.tools.find((t) => t.name === 'get_payables_aging');
      if (tool) toolCalls.push({ id: 'call_ap_' + Date.now(), name: 'get_payables_aging', input: {} });
    }

    if (toolCalls.length > 0) {
      return {
        stop: 'tools',
        text: '',
        toolCalls,
        raw: toolCalls,
        // Tools were chosen by keyword, not by a model, so no tokens were used.
        usage: { input: 0, output: 0 },
      };
    }
  }

  // Call services/ai inference. When it cannot reach a model it says so (is_fallback); that is not an answer, so it is
  // reported as a failure and the copilot can try the next provider or return the engine's figures itself.
  const { timeoutMs } = connection(request.options);
  const data = await postJson(`${aiUrl}/inference`, {}, {
    messages: [{ role: 'system', content: request.system }, { role: 'user', content: lastMessageText }],
    temperature: 0.1, max_tokens: request.maxTokens || 1024,
  }, timeoutMs);
  if (data?.is_fallback) throw new ProviderError(503, `no language model is running behind the FinAI AI service (${data.fallback_reason ?? 'unavailable'})`);
  return {
    stop: 'done', text: data.content, toolCalls: [], raw: data.content,
    usage: { input: Number(data.prompt_tokens) || 0, output: Number(data.completion_tokens) || 0 },
  };
};

/**
 * A provider's HTTP failure, with its status, so the caller can tell a rate limit or outage (worth retrying or
 * falling back) from a bad key or request (not worth retrying).
 */
export class ProviderError extends Error {
  constructor(readonly status: number | null, message: string) { super(message); }
  get retryable() { return this.status === null || this.status === 408 || this.status === 429 || this.status >= 500; }
}

/** Splits connection settings (where to send) from request options (what to send), both kept in request_options. */
function connection(options: Record<string, unknown>) {
  const { endpoint, timeout_ms: timeoutMs, ...rest } = options as { endpoint?: string; timeout_ms?: number };
  return { endpoint, timeoutMs: Number(timeoutMs) || 60_000, rest };
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number) {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new ProviderError(null, (error as Error).name === 'TimeoutError' ? `no answer within ${timeoutMs / 1000} s` : (error as Error).message);
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok) throw new ProviderError(res.status, `HTTP ${res.status}: ${String(data?.error?.message ?? data?.message ?? res.statusText).slice(0, 200)}`);
  return data;
}

// OpenAI Chat Completions (https://platform.openai.com/docs/api-reference/chat). The assistant turn is replayed as
// the message object the API returned, so tool calls and their ids carry through a question unchanged.
const openai: Adapter = async (request) => {
  const { endpoint, timeoutMs, rest } = connection(request.options);
  const messages: unknown[] = [{ role: 'system', content: request.system }];
  for (const m of request.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.text });
    else if (m.role === 'assistant') messages.push(m.raw ?? { role: 'assistant', content: m.text ?? '' });
    else for (const r of m.results) messages.push({ role: 'tool', tool_call_id: r.id, content: r.content });
  }
  const data = await postJson(`${endpoint ?? 'https://api.openai.com/v1'}/chat/completions`, { authorization: `Bearer ${request.apiKey}` }, {
    model: request.model, messages, max_completion_tokens: request.maxTokens,
    ...(request.tools.length ? { tools: request.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema, strict: true } })) } : {}),
    ...rest,
  }, timeoutMs);
  const choice = data.choices?.[0];
  if (!choice) throw new ProviderError(null, 'the provider returned no answer');
  const toolCalls = (choice.message.tool_calls ?? []).map((c: any) => ({ id: c.id, name: c.function.name, input: JSON.parse(c.function.arguments || '{}') }));
  const stop = choice.finish_reason === 'tool_calls' ? 'tools' : choice.finish_reason === 'length' ? 'truncated' : choice.finish_reason === 'content_filter' ? 'refused' : 'done';
  return {
    stop, text: choice.message.content ?? '', toolCalls, raw: choice.message,
    usage: { input: data.usage?.prompt_tokens ?? 0, output: data.usage?.completion_tokens ?? 0 },
  };
};

/** Gemini accepts an OpenAPI subset: no additionalProperties. */
function geminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(geminiSchema);
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(Object.entries(schema).filter(([k]) => k !== 'additionalProperties').map(([k, v]) => [k, geminiSchema(v)]));
}

// Google Gemini generateContent (https://ai.google.dev/api/generate-content). A function response is matched to its
// call by name, so a call's id here is its name and position, and the name is read back from it.
const gemini: Adapter = async (request) => {
  const { endpoint, timeoutMs, rest } = connection(request.options);
  const contents: unknown[] = [];
  for (const m of request.messages) {
    if (m.role === 'user') contents.push({ role: 'user', parts: [{ text: m.text }] });
    else if (m.role === 'assistant') contents.push(m.raw ?? { role: 'model', parts: [{ text: m.text ?? '' }] });
    else contents.push({ role: 'user', parts: m.results.map((r) => ({ functionResponse: { name: r.id.split('#')[0], response: { content: r.content, is_error: r.isError } } })) });
  }
  const base = endpoint ?? 'https://generativelanguage.googleapis.com/v1beta';
  const data = await postJson(`${base}/models/${encodeURIComponent(request.model)}:generateContent`, { 'x-goog-api-key': request.apiKey }, {
    systemInstruction: { parts: [{ text: request.system }] }, contents,
    ...(request.tools.length ? { tools: [{ functionDeclarations: request.tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.schema) })) }] } : {}),
    generationConfig: { maxOutputTokens: request.maxTokens, ...((rest as any).generationConfig ?? {}) },
  }, timeoutMs);
  const candidate = data.candidates?.[0];
  if (!candidate) {
    if (data.promptFeedback?.blockReason) return { stop: 'refused', text: '', toolCalls: [], raw: null, usage: { input: data.usageMetadata?.promptTokenCount ?? 0, output: 0 } };
    throw new ProviderError(null, 'the provider returned no answer');
  }
  const parts: any[] = candidate.content?.parts ?? [];
  const toolCalls = parts.filter((p) => p.functionCall).map((p, i) => ({ id: `${p.functionCall.name}#${i}`, name: p.functionCall.name, input: p.functionCall.args ?? {} }));
  const stop = toolCalls.length ? 'tools' : candidate.finishReason === 'MAX_TOKENS' ? 'truncated' : ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(candidate.finishReason) ? 'refused' : 'done';
  return {
    stop, text: parts.filter((p) => typeof p.text === 'string').map((p) => p.text).join('\n'), toolCalls, raw: candidate.content,
    usage: { input: data.usageMetadata?.promptTokenCount ?? 0, output: data.usageMetadata?.candidatesTokenCount ?? 0 },
  };
};

/** Adapters by the name in ai_providers.adapter. A provider with no adapter here refuses with a clear message. */
export const adapters: Record<string, Adapter> = { anthropic, openai, gemini, pip };

/**
 * The key a provider row uses: the one an operator saved (sealed) in AI Infrastructure, else the environment
 * variable it names. Returns why it is not ready instead of a key when neither is there.
 */
export function providerKey(row: { api_key_enc?: string | null; api_key_env?: string | null }, open: (sealed: string) => string): { key: string } | { problem: string } {
  if (row.api_key_enc) {
    try {
      const key = open(row.api_key_enc);
      if (key) return { key };
    } catch {
      return { problem: 'The saved API key cannot be decrypted with the configured data keys. Save it again in AI Infrastructure.' };
    }
  }
  if (!row.api_key_env) return { key: '' };
  const fromEnv = process.env[row.api_key_env];
  return fromEnv ? { key: fromEnv } : { problem: `No API key: save one in AI Infrastructure or set ${row.api_key_env} in the environment.` };
}
