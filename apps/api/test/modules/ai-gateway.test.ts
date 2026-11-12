import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import { startWorld, type World } from '../harness.js';

// A stand-in for the OpenAI and Gemini APIs on a local port, answering in their documented formats, so the real
// adapters are exercised end to end: headers, request bodies, tool calls and replies. Every request is kept.
interface Seen { path: string; headers: http.IncomingHttpHeaders; body: any }
const seen: Seen[] = [];
let answers: ((s: Seen) => { status: number; json: unknown })[] = [];
let server: http.Server;
let base = '';

let w: World;
const ok = (res: { status: number; body: any }, status = 200) => { assert.equal(res.status, status, JSON.stringify(res.body).slice(0, 600)); return res.body; };
const ask = (question: string) => w.sessions.cfo.post('/copilot/ask', { entityId: w.entityId, personaCode: 'analyst', question });

const openaiTool = (id: string, name: string, args: object = {}) => () => ({
  status: 200,
  json: {
    choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }],
    usage: { prompt_tokens: 120, completion_tokens: 15 },
  },
});
const openaiText = (text: string) => () => ({
  status: 200, json: { choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 300, completion_tokens: 40 } },
});
const geminiTool = (name: string, args: object = {}) => () => ({
  status: 200,
  json: { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 10 } },
});
const geminiText = (text: string) => () => ({
  status: 200, json: { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 30 } },
});
const failure = (status: number) => () => ({ status, json: { error: { message: `simulated ${status}` } } });

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const s = { path: req.url ?? '', headers: req.headers, body: raw ? JSON.parse(raw) : null };
      seen.push(s);
      const next = answers.shift();
      const { status, json } = next ? next(s) : { status: 500, json: { error: { message: 'the test did not expect this request' } } };
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  process.env.SCHEDULER_DISABLED = '1';
  w = await startWorld({ name: 'aigateway', calcPort: 18172 });
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const { seal } = await import('../../src/modules/platform/crypto.js');
  await w.db.run(`UPDATE ai_providers SET is_enabled = 0, is_default = 0`);
  // Keys saved the way AI Infrastructure saves them: sealed in the row, with no environment variable set.
  await w.db.run(`UPDATE ai_providers SET model = 'gpt-test', api_key_enc = ?, request_options = ?, is_enabled = 1, sort_order = 2, input_price_per_mtok = 2, output_price_per_mtok = 8 WHERE code = 'openai'`,
    [seal('sk-test'), JSON.stringify({ endpoint: `${base}/openai/v1` })]);
  await w.db.run(`UPDATE ai_providers SET model = 'gemini-test', api_key_enc = ?, request_options = ?, is_enabled = 0, sort_order = 1 WHERE code = 'gemini'`,
    [seal('g-test'), JSON.stringify({ endpoint: `${base}/gemini/v1beta` })]);
  await w.db.run(`UPDATE platform_settings SET value = '1' WHERE setting_key = 'ai_retry_count'`);
});
after(async () => { await w?.close(); server?.close(); });

beforeEach(async () => {
  seen.length = 0;
  answers = [];
  const { resetCircuits } = await import('../../src/modules/intelligence/gateway.js');
  resetCircuits();
});

const audit = (conversationId: string) => w.db.query(
  'SELECT provider_code, attempt, outcome, http_status, prompt_tokens, completion_tokens, estimated_cost FROM ai_inference_audit WHERE conversation_id = ? ORDER BY created_at, attempt', [conversationId],
);

describe('AI providers through the gateway', () => {
  it('uses the key saved in AI Infrastructure and speaks OpenAI tool calling', async () => {
    answers = [openaiTool('call_1', 'list_periods'), openaiText('The entity has twelve monthly periods.')];
    const answer = ok(await ask('Which periods exist?'), 201);
    assert.equal(answer.answer, 'The entity has twelve monthly periods.');
    assert.equal(answer.provider, 'OpenAI');
    assert.equal(seen[0].path, '/openai/v1/chat/completions');
    assert.equal(seen[0].headers.authorization, 'Bearer sk-test', 'the sealed key, not an environment variable');
    assert.equal(seen[0].body.model, 'gpt-test');
    assert.ok(seen[0].body.tools.some((t: any) => t.type === 'function' && t.function.name === 'get_ratios' && t.function.parameters));
    // The assistant's tool call is replayed as returned, and the result is matched to it by id.
    const replay = seen[1].body.messages;
    assert.ok(replay.some((m: any) => m.role === 'assistant' && m.tool_calls?.[0]?.id === 'call_1'));
    const result = replay.find((m: any) => m.role === 'tool');
    assert.equal(result.tool_call_id, 'call_1');
    assert.match(result.content, /start_date/);
    const rows = await audit(answer.conversation_id);
    assert.deepEqual(rows.map((r: any) => [r.provider_code, r.outcome]), [['openai', 'OK'], ['openai', 'OK']]);
    // Cost at the operator's prices: (300 × 2 + 40 × 8) ÷ 1,000,000
    assert.equal(Number(rows[1].estimated_cost), 0.00092);
  });

  it('speaks Gemini function calling, without schema keywords Gemini rejects', async () => {
    await w.db.run(`UPDATE ai_providers SET is_enabled = 1, is_default = 1 WHERE code = 'gemini'`);
    answers = [geminiTool('list_periods'), geminiText('Twelve periods are open for the year.')];
    const answer = ok(await ask('Which periods exist?'), 201);
    assert.equal(answer.provider, 'Google Gemini');
    assert.equal(seen[0].path, '/gemini/v1beta/models/gemini-test:generateContent');
    assert.equal(seen[0].headers['x-goog-api-key'], 'g-test');
    assert.ok(!JSON.stringify(seen[0].body.tools).includes('additionalProperties'));
    const response = seen[1].body.contents.at(-1).parts[0].functionResponse;
    assert.equal(response.name, 'list_periods');
    assert.match(response.response.content, /start_date/);
    const rows = await audit(answer.conversation_id);
    assert.ok(rows.every((r: any) => r.estimated_cost === null), 'no price set for Gemini, so no cost is guessed');
  });

  it('retries a server error, then answers from the next provider and says so', async () => {
    answers = [failure(503), failure(503), openaiText('Answered by the second provider.')];
    const answer = ok(await ask('How is liquidity?'), 201);
    assert.match(answer.answer, /^Answered by the second provider\./);
    assert.match(answer.answer, /Answered by OpenAI\. Google Gemini did not answer \(HTTP 503: simulated 503\)\./);
    assert.equal(answer.provider, 'OpenAI');
    const rows = await audit(answer.conversation_id);
    assert.deepEqual(rows.map((r: any) => [r.provider_code, r.attempt, r.outcome, r.http_status]), [
      ['gemini', 1, 'FAILED', 503], ['gemini', 2, 'FAILED', 503], ['openai', 1, 'OK', null],
    ]);
  });

  it('does not retry a request the provider refused as invalid', async () => {
    answers = [failure(401), openaiText('Fine.')];
    const answer = ok(await ask('Hello'), 201);
    const rows = await audit(answer.conversation_id);
    assert.deepEqual(rows.map((r: any) => [r.provider_code, r.http_status]), [['gemini', 401], ['openai', null]]);
  });

  it('skips a provider that keeps failing for a while', async () => {
    await w.db.run(`UPDATE platform_settings SET value = '1' WHERE setting_key = 'ai_circuit_failures'`);
    answers = [failure(500), failure(500), openaiText('First.')];
    ok(await ask('One'), 201);
    seen.length = 0;
    answers = [openaiText('Second.')];
    const second = ok(await ask('Two'), 201);
    assert.ok(seen.every((s) => s.path.startsWith('/openai/')), 'Gemini was not called while its circuit is open');
    assert.match(second.answer, /Google Gemini was skipped after repeated failures/);
    await w.db.run(`UPDATE platform_settings SET value = '3' WHERE setting_key = 'ai_circuit_failures'`);
  });

  it('returns the engine figures, and no analysis, when the provider stops part-way', async () => {
    answers = [geminiTool('list_periods'), failure(500), failure(500)];
    await w.db.run(`UPDATE ai_providers SET is_enabled = 0 WHERE code = 'openai'`);
    const answer = ok(await ask('Which periods exist?'), 201);
    assert.match(answer.answer, /Google Gemini stopped before finishing .* FinAI has not written an analysis\. These are the figures from the calculation engine/);
    assert.match(answer.answer, /start_date/);
    await w.db.run(`UPDATE ai_providers SET is_enabled = 1 WHERE code = 'openai'`);
  });

  it('refuses with every reason when nothing can answer', async () => {
    answers = [failure(500), failure(500), failure(500), failure(500)];
    const res = await ask('Hello');
    assert.equal(res.status, 503);
    assert.match(res.body.message, /No AI provider answered\. Google Gemini did not answer .* OpenAI did not answer/);
  });

  it('finds knowledge from the organisation and FinAI, never another organisation', async () => {
    const [{ tenant_id: own }] = await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.entityId]);
    const [{ tenant_id: other }] = await w.db.query('SELECT tenant_id FROM legal_entities WHERE id = ?', [w.strangerEntityId]);
    const doc = async (tenant: string | null, title: string, text: string) => {
      const id = crypto.randomUUID();
      await w.db.run(`INSERT INTO ai_knowledge_documents (id, tenant_id, entity_id, title, document_type, content_text, chunk_count, created_by, created_at) VALUES (?, ?, NULL, ?, 'POLICY', ?, 1, 'test', NOW())`, [id, tenant, title, text]);
      await w.db.run(`INSERT INTO ai_knowledge_chunks (id, document_id, chunk_index, content_text, token_count, created_at) VALUES (?, ?, 0, ?, 10, NOW())`, [crypto.randomUUID(), id, text]);
    };
    await w.db.run(`UPDATE ai_providers SET is_enabled = 1, is_default = 1 WHERE code = 'gemini'`);
    await doc(own, 'Own revenue policy', 'Revenue recognition: revenue is recognised when goods are delivered to the customer.');
    await doc(other, 'Another organisation', 'Revenue recognition for a different organisation, private.');
    await doc(null, 'IFRS 15 summary', 'Revenue recognition under IFRS 15 follows five steps.');
    answers = [geminiTool('get_knowledge_passages', { query: 'revenue recognition policy' }), geminiText('Revenue is recognised on delivery, per the policy.')];
    const answer = ok(await ask('What is our revenue recognition policy?'), 201);
    const passages = JSON.parse(seen[1].body.contents.at(-1).parts[0].functionResponse.response.content);
    const titles = passages.matches.map((m: any) => m.document_title);
    assert.equal(titles[0], 'Own revenue policy', 'it contains every term, so it ranks first');
    assert.ok(titles.includes('IFRS 15 summary'));
    assert.ok(!titles.includes('Another organisation'));
    assert.equal(passages.matches[0].score, 1);
    assert.equal(answer.sources[0].label, 'Knowledge documents');
  });

  it('shows cards in the company currency from the engine results only', async () => {
    answers = [geminiTool('get_cash_position', { as_of: '2026-02-28' }), geminiText('Book cash is shown above.')];
    const answer = ok(await ask('What is our cash?'), 201);
    assert.equal(answer.cards.length, 1);
    assert.equal(answer.cards[0].title, 'Book cash');
    assert.match(answer.cards[0].value, /^USD /);
  });
});
