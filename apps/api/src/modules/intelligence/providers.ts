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
  const client = new Anthropic({ apiKey: request.apiKey });
  // Betas, fallbacks and effort are provider configuration in the database, so they sit in the request as data.
  const response: any = await client.beta.messages.create({
    model: request.model,
    max_tokens: request.maxTokens,
    system: request.system,
    cache_control: { type: 'ephemeral' },
    tools: request.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema, strict: true })),
    messages: toClaudeMessages(request.messages),
    ...request.options,
  } as any);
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

  // Call services/ai inference
  try {
    const res = await fetch(`${aiUrl}/inference`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: lastMessageText }
        ],
        temperature: 0.1,
        max_tokens: request.maxTokens || 1024
      })
    });
    if (res.ok) {
      const data: any = await res.json();
      return {
        stop: 'done',
        text: data.content,
        toolCalls: [],
        raw: data.content,
        usage: { input: data.prompt_tokens, output: data.completion_tokens }
      };
    }
  } catch (err) {
    // local fallback
  }

  // The AI service did not answer. Say so, and pass on only what the calculation engine returned; never an assessment.
  const figures = lastMessageText.includes('Tool Results:') ? lastMessageText.split('Tool Results:')[1].trim() : '';
  return {
    stop: 'done',
    text: figures
      ? `The AI service did not answer, so FinAI has not written an analysis. These are the figures from the calculation engine, as returned:\n\n${figures}`
      : 'The AI service did not answer, so FinAI has not written an analysis of this question. Try again, or ask your administrator to check AI Infrastructure.',
    toolCalls: [],
    raw: null,
    usage: { input: 0, output: 0 },
  };
};

/** Adapters by the name in ai_providers.adapter. A provider with no adapter here refuses with a clear message. */
export const adapters: Record<string, Adapter> = { anthropic, pip };
