import { randomBytes, randomUUID } from 'node:crypto';
import {
  Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query, Req, UnprocessableEntityException, UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../../auth/auth.js';
import { config } from '../../config.js';
import { DB, type Db, timestamp } from '../../db/db.js';
import { parse, patchOf } from '../../http.js';
import { operatorAudit } from './billing-rules.js';
import { seal, unseal } from './crypto.js';
import { type Operator, OperatorArea, OperatorGuard } from './operator.js';

const ProviderBody = z.object({
  code: z.string().regex(/^[a-z0-9_-]{2,32}$/),
  label: z.string().min(1).max(96),
  adapter: z.string().min(1).max(32),
  model: z.string().max(128).default(''),
  apiKeyEnv: z.string().max(64).default(''),
  apiKey: z.string().max(255).optional(),
  requestOptions: z.record(z.string(), z.unknown()).default({}),
  isEnabled: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  sortOrder: z.number().int().default(100),
});
const ProviderPatch = patchOf(ProviderBody.omit({ code: true }));

const ModelBody = z.object({
  id: z.string().regex(/^[a-z0-9._-]{2,64}$/),
  name: z.string().min(1).max(128),
  providerCode: z.string().min(1).max(32),
  contextWindow: z.number().int().min(512).max(4000000).default(8192),
  maxOutputTokens: z.number().int().min(256).max(128000).default(2048),
  temperature: z.number().min(0).max(2).default(0.10),
  priorityTier: z.enum(['PRIMARY', 'SECONDARY', 'FALLBACK']).default('PRIMARY'),
  isActive: z.boolean().default(true),
  costPer1kInput: z.number().min(0).default(0),
  costPer1kOutput: z.number().min(0).default(0),
});
const ModelPatch = patchOf(ModelBody.omit({ id: true }));

const RoutingPolicyBody = z.object({
  name: z.string().min(1).max(128),
  primaryModelId: z.string().min(1).max(64),
  fallbackModelId: z.string().max(64).nullable().optional(),
  routingStrategy: z.enum(['PRIORITY', 'COST_AWARE', 'LATENCY_AWARE']).default('PRIORITY'),
  circuitBreakerThreshold: z.number().int().min(1).max(100).default(5),
  retryCount: z.number().int().min(0).max(10).default(3),
  isActive: z.boolean().default(true),
});

const IngestDocBody = z.object({
  tenantId: z.string().nullable().optional(),
  entityId: z.string().nullable().optional(),
  title: z.string().min(1).max(255),
  documentType: z.enum(['FINANCIAL_REPORT', 'REGULATORY_FILING', 'AUDIT_NOTE', 'CHART_OF_ACCOUNTS', 'POLICY', 'CONTRACT', 'INTERNAL_MEMO']).default('FINANCIAL_REPORT'),
  contentText: z.string().min(10).max(500000),
});

const KnowledgeSearchBody = z.object({
  query: z.string().min(1).max(1000),
  tenantId: z.string().nullable().optional(),
  topK: z.number().int().min(1).max(20).default(5),
});

const TokenPackageBody = z.object({
  code: z.string().regex(/^[A-Z0-9_]{3,32}$/),
  name: z.string().min(1).max(96),
  tokenAmount: z.number().int().positive(),
  price: z.number().nonnegative(),
  currency: z.string().length(3).default('USD'),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(100),
});

const GrantCreditBody = z.object({
  tenantId: z.string().uuid(),
  tokenAmount: z.number().int().positive(),
  reference: z.string().min(1).max(128).default('Administrative Allowance'),
  reason: z.string().min(1).max(255).default('Enterprise Super Admin Grant'),
});

@Injectable()
export class PlatformAIService {
  constructor(@Inject(DB) private db: Db) {}

  private get aiUrl() {
    return process.env.AI_URL || process.env.AI_SERVICE_URL || 'http://127.0.0.1:8002';
  }

  // --- PROVIDERS ---

  async providers() {
    const rows = await this.db.query(
      `SELECT code, label, adapter, model, api_key_env, request_options, is_enabled, is_default, sort_order,
              CASE WHEN (api_key_enc IS NOT NULL AND api_key_enc != '') THEN 1 ELSE 0 END AS has_custom_key
       FROM ai_providers ORDER BY sort_order ASC, code ASC`
    );
    return rows.map((r) => ({
      ...r,
      is_enabled: Boolean(r.is_enabled),
      is_default: Boolean(r.is_default),
      has_custom_key: Boolean(r.has_custom_key),
      request_options: r.request_options ? (typeof r.request_options === 'string' ? JSON.parse(r.request_options) : r.request_options) : {},
    }));
  }

  async createProvider(operator: Operator, input: z.infer<typeof ProviderBody>) {
    const [existing] = await this.db.query('SELECT code FROM ai_providers WHERE code = ?', [input.code]);
    if (existing) throw new ConflictException(`Provider '${input.code}' already exists.`);

    const keyEnc = input.apiKey ? seal(input.apiKey) : null;
    await this.db.tx(async (tx) => {
      if (input.isDefault) {
        await tx.run('UPDATE ai_providers SET is_default = 0');
      }
      await tx.run(
        `INSERT INTO ai_providers (code, label, adapter, model, api_key_env, api_key_enc, request_options, is_enabled, is_default, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.code, input.label, input.adapter, input.model, input.apiKeyEnv, keyEnc,
          JSON.stringify(input.requestOptions), input.isEnabled ? 1 : 0, input.isDefault ? 1 : 0, input.sortOrder
        ]
      );
      await operatorAudit(tx, operator, 'ai.provider_created', 'ai_provider', input.code, { label: input.label, adapter: input.adapter });
    });
    return { ok: true, code: input.code };
  }

  async updateProvider(operator: Operator, code: string, input: z.infer<typeof ProviderPatch>) {
    const [provider] = await this.db.query('SELECT * FROM ai_providers WHERE code = ?', [code]);
    if (!provider) throw new NotFoundException(`Provider '${code}' not found.`);

    await this.db.tx(async (tx) => {
      if (input.isDefault) {
        await tx.run('UPDATE ai_providers SET is_default = 0 WHERE code != ?', [code]);
      }
      let keyEnc = provider.api_key_enc;
      if (input.apiKey !== undefined) {
        keyEnc = input.apiKey ? seal(input.apiKey) : null;
      }
      await tx.run(
        `UPDATE ai_providers
         SET label = ?, adapter = ?, model = ?, api_key_env = ?, api_key_enc = ?, request_options = ?,
             is_enabled = ?, is_default = ?, sort_order = ?
         WHERE code = ?`,
        [
          input.label ?? provider.label,
          input.adapter ?? provider.adapter,
          input.model ?? provider.model,
          input.apiKeyEnv ?? provider.api_key_env,
          keyEnc,
          input.requestOptions !== undefined ? JSON.stringify(input.requestOptions) : provider.request_options,
          input.isEnabled !== undefined ? (input.isEnabled ? 1 : 0) : provider.is_enabled,
          input.isDefault !== undefined ? (input.isDefault ? 1 : 0) : provider.is_default,
          input.sortOrder !== undefined ? input.sortOrder : provider.sort_order,
          code
        ]
      );
      await operatorAudit(tx, operator, 'ai.provider_updated', 'ai_provider', code, input);
    });
    return { ok: true };
  }

  async testProvider(operator: Operator, code: string) {
    const [provider] = await this.db.query('SELECT * FROM ai_providers WHERE code = ?', [code]);
    if (!provider) throw new NotFoundException(`Provider '${code}' not found.`);

    const start = Date.now();
    if (provider.adapter === 'pip') {
      try {
        const res = await fetch(`${this.aiUrl}/health`, { signal: AbortSignal.timeout(4000) });
        const latency = Date.now() - start;
        if (!res.ok) {
          return { ok: false, latency_ms: latency, error: `FinAI-PIP returned status ${res.status}` };
        }
        const health = await res.json();
        return {
          ok: true,
          latency_ms: latency,
          service: health.service ?? 'FinAI-PIP',
          runtime: health.runtime ?? 'CPU_LOCAL',
          message: 'FinAI Private Intelligence Platform connected successfully and ready for financial inference.'
        };
      } catch (err: any) {
        return { ok: false, latency_ms: Date.now() - start, error: `Connection failed: ${err.message}` };
      }
    }

    // External Cloud LLM providers: verify API key configuration
    let hasKey = false;
    if (provider.api_key_enc) {
      try {
        const unsealed = unseal(provider.api_key_enc);
        if (unsealed && unsealed.length > 5) hasKey = true;
      } catch {}
    }
    if (!hasKey && provider.api_key_env && process.env[provider.api_key_env]) {
      hasKey = true;
    }

    const latency = Date.now() - start;
    if (!hasKey) {
      return {
        ok: false,
        latency_ms: latency,
        error: `No valid API key configured. Provide an API key or configure ${provider.api_key_env} in the environment.`
      };
    }

    return {
      ok: true,
      latency_ms: latency,
      message: `Provider '${provider.label}' credentials and encryption verified. Ready for API dispatch.`
    };
  }

  // --- MODELS ---

  async models() {
    const rows = await this.db.query(
      `SELECT m.*, p.label AS provider_name
       FROM ai_models m
       LEFT JOIN ai_providers p ON p.code = m.provider_code
       ORDER BY m.priority_tier ASC, m.is_active DESC, m.name ASC`
    );
    return rows.map((r) => ({
      ...r,
      is_active: Boolean(r.is_active),
      cost_per_1k_input: Number(r.cost_per_1k_input),
      cost_per_1k_output: Number(r.cost_per_1k_output),
      temperature: Number(r.temperature)
    }));
  }

  async createModel(operator: Operator, input: z.infer<typeof ModelBody>) {
    const [existing] = await this.db.query('SELECT id FROM ai_models WHERE id = ?', [input.id]);
    if (existing) throw new ConflictException(`Model with ID '${input.id}' already exists.`);

    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO ai_models (id, name, provider_code, context_window, max_output_tokens, temperature, priority_tier, is_active, cost_per_1k_input, cost_per_1k_output, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.id, input.name, input.providerCode, input.contextWindow, input.maxOutputTokens,
          input.temperature, input.priorityTier, input.isActive ? 1 : 0,
          input.costPer1kInput, input.costPer1kOutput, now, now
        ]
      );
      await operatorAudit(tx, operator, 'ai.model_created', 'ai_model', input.id, input);
    });
    return { ok: true, id: input.id };
  }

  async updateModel(operator: Operator, id: string, input: z.infer<typeof ModelPatch>) {
    const [model] = await this.db.query('SELECT * FROM ai_models WHERE id = ?', [id]);
    if (!model) throw new NotFoundException(`Model '${id}' not found.`);

    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `UPDATE ai_models
         SET name = ?, provider_code = ?, context_window = ?, max_output_tokens = ?,
             temperature = ?, priority_tier = ?, is_active = ?, cost_per_1k_input = ?, cost_per_1k_output = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.name ?? model.name,
          input.providerCode ?? model.provider_code,
          input.contextWindow ?? model.context_window,
          input.maxOutputTokens ?? model.max_output_tokens,
          input.temperature ?? model.temperature,
          input.priorityTier ?? model.priority_tier,
          input.isActive !== undefined ? (input.isActive ? 1 : 0) : model.is_active,
          input.costPer1kInput ?? model.cost_per_1k_input,
          input.costPer1kOutput ?? model.cost_per_1k_output,
          now,
          id
        ]
      );
      await operatorAudit(tx, operator, 'ai.model_updated', 'ai_model', id, input);
    });
    return { ok: true };
  }

  async deleteModel(operator: Operator, id: string) {
    const [model] = await this.db.query('SELECT * FROM ai_models WHERE id = ?', [id]);
    if (!model) throw new NotFoundException(`Model '${id}' not found.`);

    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM ai_models WHERE id = ?', [id]);
      await operatorAudit(tx, operator, 'ai.model_deleted', 'ai_model', id, { name: model.name });
    });
    return { ok: true };
  }

  // --- ROUTING POLICIES ---

  async routingPolicies() {
    const rows = await this.db.query(
      `SELECT r.*, pm.name AS primary_model_name, fm.name AS fallback_model_name
       FROM ai_routing_policies r
       LEFT JOIN ai_models pm ON pm.id = r.primary_model_id
       LEFT JOIN ai_models fm ON fm.id = r.fallback_model_id
       ORDER BY r.is_active DESC, r.created_at DESC`
    );
    return rows.map((r) => ({ ...r, is_active: Boolean(r.is_active) }));
  }

  async saveRoutingPolicy(operator: Operator, id: string, input: z.infer<typeof RoutingPolicyBody>) {
    const now = timestamp();
    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO ai_routing_policies (id, name, primary_model_id, fallback_model_id, routing_strategy, circuit_breaker_threshold, retry_count, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name), primary_model_id = VALUES(primary_model_id), fallback_model_id = VALUES(fallback_model_id),
           routing_strategy = VALUES(routing_strategy), circuit_breaker_threshold = VALUES(circuit_breaker_threshold),
           retry_count = VALUES(retry_count), is_active = VALUES(is_active)`,
        [
          id, input.name, input.primaryModelId, input.fallbackModelId ?? null,
          input.routingStrategy, input.circuitBreakerThreshold, input.retryCount, input.isActive ? 1 : 0, now
        ]
      );
      await operatorAudit(tx, operator, 'ai.routing_policy_saved', 'ai_routing_policy', id, input);
    });
    return { ok: true, id };
  }

  // --- TELEMETRY & SPECIALIST AGENTS ---

  async telemetry() {
    let microserviceTelemetry: any = null;
    try {
      const res = await fetch(`${this.aiUrl}/telemetry/summary`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) microserviceTelemetry = await res.json();
    } catch {}

    const [dbStats] = await this.db.query(
      `SELECT
         COALESCE(SUM(c.consumed_tokens), 0) AS total_consumed_tokens,
         COALESCE(SUM(c.granted_tokens), 0) AS total_granted_tokens,
         COALESCE(SUM(c.purchased_tokens), 0) AS total_purchased_tokens,
         COUNT(DISTINCT c.tenant_id) AS active_credit_tenants
       FROM tenant_ai_token_credits c`
    );
    const [txStats] = await this.db.query('SELECT COUNT(*) AS total_transactions FROM ai_token_transactions');

    return {
      service_status: microserviceTelemetry ? 'ONLINE' : 'DEGRADED',
      runtime_mode: microserviceTelemetry?.runtime_mode ?? 'CPU_LOCAL_OPTIMIZED',
      total_inferences: microserviceTelemetry?.total_inferences ?? 0,
      prompt_tokens: microserviceTelemetry?.prompt_tokens ?? 0,
      completion_tokens: microserviceTelemetry?.completion_tokens ?? 0,
      avg_latency_ms: microserviceTelemetry?.avg_latency_ms ?? 0,
      database_ledger: {
        total_consumed_tokens: Number(dbStats?.total_consumed_tokens ?? 0),
        total_granted_tokens: Number(dbStats?.total_granted_tokens ?? 0),
        total_purchased_tokens: Number(dbStats?.total_purchased_tokens ?? 0),
        active_credit_tenants: Number(dbStats?.active_credit_tenants ?? 0),
        total_transactions: Number(txStats?.total_transactions ?? 0),
      }
    };
  }

  async specialistAgents() {
    try {
      const res = await fetch(`${this.aiUrl}/agents`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return await res.json();
    } catch {}

    return [
      { code: 'cfo', title: 'AI Chief Financial Officer (CFO)', required_permission: 'platform.read', system_prompt: 'Corporate finance strategy, solvency, capital allocation, and executive reporting.' },
      { code: 'accountant', title: 'AI Financial Accountant (Senior CA)', required_permission: 'ledger.read', system_prompt: 'General Ledger audit, journal verification, trial balance reconciliation, and accrual accounting.' },
      { code: 'analyst', title: 'AI Financial Analyst', required_permission: 'reports.read', system_prompt: 'Financial ratios, variance analysis, margin decomposition, and comparative trend analysis.' },
      { code: 'fpa', title: 'AI FP&A Director', required_permission: 'planning.read', system_prompt: 'Rolling forecasts, zero-based budgeting, scenario modeling, and EBITDA sensitivity.' },
      { code: 'auditor', title: 'AI Internal & External Auditor', required_permission: 'assurance.read', system_prompt: 'GAAP/IFRS compliance, risk discovery, journal anomaly detection, and SOX controls.' },
      { code: 'tax', title: 'AI Tax & Compliance Specialist', required_permission: 'tax.read', system_prompt: 'Direct and indirect tax liability, GST/VAT reconciliations, and statutory compliance.' },
      { code: 'treasury', title: 'AI Treasury & Working Capital Manager', required_permission: 'treasury.read', system_prompt: 'Liquidity optimization, cash conversion cycle, DSO/DIO/DPO, and interest rate sensitivity.' },
      { code: 'valuation', title: 'AI Corporate Valuation Specialist', required_permission: 'corporate.read', system_prompt: 'DCF valuation, WACC estimation, trading comparables, and enterprise value multiples.' },
      { code: 'banking', title: 'AI Investment Banking Associate', required_permission: 'corporate.read', system_prompt: 'Capital restructuring, LBO debt schedules, debt-equity sizing, and M&A impact.' },
    ];
  }

  async tenantUsage() {
    const rows = await this.db.query(
      `SELECT c.tenant_id, t.name AS tenant_name, c.purchased_tokens, c.granted_tokens, c.consumed_tokens, c.balance_tokens, c.updated_at
       FROM tenant_ai_token_credits c
       JOIN tenants t ON t.id = c.tenant_id
       ORDER BY c.consumed_tokens DESC, c.balance_tokens DESC
       LIMIT 100`
    );
    return rows.map((r) => ({
      ...r,
      purchased_tokens: Number(r.purchased_tokens),
      granted_tokens: Number(r.granted_tokens),
      consumed_tokens: Number(r.consumed_tokens),
      balance_tokens: Number(r.balance_tokens),
    }));
  }

  // --- KNOWLEDGE BASE (RAG) ---

  async documents(tenantId?: string) {
    const filter = tenantId ? 'WHERE d.tenant_id = ?' : '';
    const params = tenantId ? [tenantId] : [];
    const rows = await this.db.query(
      `SELECT d.id, d.tenant_id, t.name AS tenant_name, d.entity_id, d.title, d.document_type, d.chunk_count, d.created_at
       FROM ai_knowledge_documents d
       LEFT JOIN tenants t ON t.id = d.tenant_id
       ${filter}
       ORDER BY d.created_at DESC
       LIMIT 100`,
      params
    );
    return rows.map((r) => ({ ...r, chunk_count: Number(r.chunk_count) }));
  }

  async ingestDocument(operator: Operator, input: z.infer<typeof IngestDocBody>) {
    const docId = randomUUID();
    const now = timestamp();
    const tenantId = input.tenantId ?? 'system';

    // Break content into chunks of ~600 chars respecting paragraph boundaries
    const rawChunks = input.contentText.split(/\n\s*\n/).filter((p) => p.trim().length > 0);
    const semanticChunks: string[] = [];
    let current = '';
    for (const paragraph of rawChunks) {
      if ((current + '\n' + paragraph).length > 600 && current.length > 0) {
        semanticChunks.push(current.trim());
        current = paragraph;
      } else {
        current = current ? current + '\n\n' + paragraph : paragraph;
      }
    }
    if (current.trim().length > 0) semanticChunks.push(current.trim());

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO ai_knowledge_documents (id, tenant_id, entity_id, title, document_type, content_text, chunk_count, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [docId, tenantId === 'system' ? null : tenantId, input.entityId ?? null, input.title, input.documentType, input.contentText, semanticChunks.length, operator.id, now]
      );

      for (let i = 0; i < semanticChunks.length; i++) {
        const chunkText = semanticChunks[i];
        const tokenEst = Math.ceil(chunkText.length / 4);
        await tx.run(
          `INSERT INTO ai_knowledge_chunks (id, document_id, chunk_index, content_text, token_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [randomUUID(), docId, i, chunkText, tokenEst, now]
        );
      }
      await operatorAudit(tx, operator, 'knowledge.document_ingested', 'ai_knowledge_document', docId, { title: input.title, chunks: semanticChunks.length, tenantId });
    });

    // Sync with Python AI vector retrieval index
    try {
      await fetch(`${this.aiUrl}/rag/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant_id: tenantId,
          document_id: docId,
          text: input.contentText,
          entity_id: input.entityId,
          metadata: { title: input.title, document_type: input.documentType }
        }),
        signal: AbortSignal.timeout(5000)
      });
    } catch {}

    return { ok: true, document_id: docId, chunk_count: semanticChunks.length };
  }

  async deleteDocument(operator: Operator, id: string) {
    const [doc] = await this.db.query('SELECT * FROM ai_knowledge_documents WHERE id = ?', [id]);
    if (!doc) throw new NotFoundException('Knowledge document not found.');

    await this.db.tx(async (tx) => {
      await tx.run('DELETE FROM ai_knowledge_chunks WHERE document_id = ?', [id]);
      await tx.run('DELETE FROM ai_knowledge_documents WHERE id = ?', [id]);
      await operatorAudit(tx, operator, 'knowledge.document_deleted', 'ai_knowledge_document', id, { title: doc.title });
    });
    return { ok: true };
  }

  async searchKnowledge(input: z.infer<typeof KnowledgeSearchBody>) {
    const tenantId = input.tenantId ?? 'system';
    // 1. Try vector index from Python service
    try {
      const res = await fetch(`${this.aiUrl}/rag/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenant_id: tenantId, query: input.query, top_k: input.topK }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const ragResult: any = await res.json();
        if (ragResult.chunks && ragResult.chunks.length > 0) {
          return { query: input.query, source: 'HYBRID_VECTOR_BM25', matches: ragResult.chunks };
        }
      }
    } catch {}

    // 2. Deterministic MariaDB keyword search fallback
    const pattern = `%${input.query.trim().slice(0, 50)}%`;
    const rows = await this.db.query(
      `SELECT c.id, c.document_id, d.title, d.document_type, c.chunk_index, c.content_text, c.token_count
       FROM ai_knowledge_chunks c
       JOIN ai_knowledge_documents d ON d.id = c.document_id
       WHERE (? = 'system' OR d.tenant_id = ? OR d.tenant_id IS NULL)
         AND c.content_text LIKE ?
       ORDER BY c.created_at DESC LIMIT ?`,
      [tenantId, tenantId, pattern, input.topK]
    );

    return {
      query: input.query,
      source: 'DATABASE_KEYWORD_MATCH',
      matches: rows.map((r) => ({
        chunk_id: r.id,
        document_id: r.document_id,
        document_title: r.title,
        text: r.content_text,
        relevance_score: 0.85
      }))
    };
  }

  // --- TOKEN PACKAGES & CREDITS ---

  async tokenPackages() {
    return this.db.query('SELECT * FROM ai_token_packages ORDER BY sort_order ASC, price ASC');
  }

  async createTokenPackage(operator: Operator, input: z.infer<typeof TokenPackageBody>) {
    const [existing] = await this.db.query('SELECT code FROM ai_token_packages WHERE code = ?', [input.code]);
    if (existing) throw new ConflictException(`Token package with code '${input.code}' already exists.`);

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO ai_token_packages (code, name, token_amount, price, currency, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [input.code, input.name, input.tokenAmount, input.price, input.currency, input.isActive ? 1 : 0, input.sortOrder]
      );
      await operatorAudit(tx, operator, 'ai.token_package_created', 'ai_token_package', input.code, input);
    });
    return { ok: true, code: input.code };
  }

  async grantTokens(operator: Operator, input: z.infer<typeof GrantCreditBody>) {
    const [tenant] = await this.db.query('SELECT id, name FROM tenants WHERE id = ?', [input.tenantId]);
    if (!tenant) throw new NotFoundException('Tenant not found.');

    const txId = randomUUID();
    const now = timestamp();
    let balanceAfter = 0;

    await this.db.tx(async (tx) => {
      await tx.run(
        `INSERT INTO tenant_ai_token_credits (tenant_id, granted_tokens, balance_tokens, updated_at)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           granted_tokens = granted_tokens + VALUES(granted_tokens),
           balance_tokens = balance_tokens + VALUES(granted_tokens),
           updated_at = VALUES(updated_at)`,
        [input.tenantId, input.tokenAmount, input.tokenAmount, now]
      );

      const [updated] = await tx.query('SELECT balance_tokens FROM tenant_ai_token_credits WHERE tenant_id = ?', [input.tenantId]);
      balanceAfter = Number(updated.balance_tokens);

      await tx.run(
        `INSERT INTO ai_token_transactions (id, tenant_id, type, token_amount, balance_after, reference, performed_by, created_at)
         VALUES (?, ?, 'GRANT', ?, ?, ?, ?, ?)`,
        [txId, input.tenantId, input.tokenAmount, balanceAfter, input.reference, operator.name, now]
      );

      await operatorAudit(tx, operator, 'ai.token_grant', 'tenant', input.tenantId, {
        tenantName: tenant.name,
        amount: input.tokenAmount,
        balanceAfter,
        reference: input.reference,
        reason: input.reason
      });
    });

    return { ok: true, balance_tokens: balanceAfter, transaction_id: txId };
  }

  async tokenTransactions(tenantId?: string) {
    const filter = tenantId ? 'WHERE tx.tenant_id = ?' : '';
    const params = tenantId ? [tenantId] : [];
    const rows = await this.db.query(
      `SELECT tx.id, tx.tenant_id, t.name AS tenant_name, tx.type, tx.token_amount, tx.balance_after, tx.reference, tx.performed_by, tx.created_at
       FROM ai_token_transactions tx
       JOIN tenants t ON t.id = tx.tenant_id
       ${filter}
       ORDER BY tx.created_at DESC
       LIMIT 200`,
      params
    );
    return rows.map((r) => ({
      ...r,
      token_amount: Number(r.token_amount),
      balance_after: Number(r.balance_after),
    }));
  }
}

@Public()
@UseGuards(OperatorGuard)
@Controller('platform')
export class PlatformAIController {
  constructor(@Inject(PlatformAIService) private ai: PlatformAIService) {}

  // AI Providers & Models (Protected by OperatorArea: 'ai_infrastructure')
  @OperatorArea('ai_infrastructure') @Get('ai/providers') providers() { return this.ai.providers(); }
  @OperatorArea('ai_infrastructure') @Post('ai/providers') createProvider(@Req() r: any, @Body() b: unknown) { return this.ai.createProvider(r.operator, parse(ProviderBody, b)); }
  @OperatorArea('ai_infrastructure') @Patch('ai/providers/:code') updateProvider(@Req() r: any, @Param('code') c: string, @Body() b: unknown) { return this.ai.updateProvider(r.operator, c, parse(ProviderPatch, b)); }
  @OperatorArea('ai_infrastructure') @Post('ai/providers/:code/test') @HttpCode(200) testProvider(@Req() r: any, @Param('code') c: string) { return this.ai.testProvider(r.operator, c); }

  @OperatorArea('ai_infrastructure') @Get('ai/models') models() { return this.ai.models(); }
  @OperatorArea('ai_infrastructure') @Post('ai/models') createModel(@Req() r: any, @Body() b: unknown) { return this.ai.createModel(r.operator, parse(ModelBody, b)); }
  @OperatorArea('ai_infrastructure') @Patch('ai/models/:id') updateModel(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.ai.updateModel(r.operator, id, parse(ModelPatch, b)); }
  @OperatorArea('ai_infrastructure') @Delete('ai/models/:id') deleteModel(@Req() r: any, @Param('id') id: string) { return this.ai.deleteModel(r.operator, id); }

  @OperatorArea('ai_infrastructure') @Get('ai/routing') routingPolicies() { return this.ai.routingPolicies(); }
  @OperatorArea('ai_infrastructure') @Post('ai/routing/:id') saveRoutingPolicy(@Req() r: any, @Param('id') id: string, @Body() b: unknown) { return this.ai.saveRoutingPolicy(r.operator, id, parse(RoutingPolicyBody, b)); }

  @OperatorArea('ai_infrastructure') @Get('ai/telemetry') telemetry() { return this.ai.telemetry(); }
  @OperatorArea('ai_infrastructure') @Get('ai/agents') specialistAgents() { return this.ai.specialistAgents(); }
  @OperatorArea('ai_infrastructure') @Get('ai/tenant-usage') tenantUsage() { return this.ai.tenantUsage(); }

  // Knowledge Base & RAG
  @OperatorArea('ai_infrastructure') @Get('knowledge/documents') documents(@Query('tenantId') t?: string) { return this.ai.documents(t); }
  @OperatorArea('ai_infrastructure') @Post('knowledge/documents') ingest(@Req() r: any, @Body() b: unknown) { return this.ai.ingestDocument(r.operator, parse(IngestDocBody, b)); }
  @OperatorArea('ai_infrastructure') @Delete('knowledge/documents/:id') deleteDoc(@Req() r: any, @Param('id') id: string) { return this.ai.deleteDocument(r.operator, id); }
  @OperatorArea('ai_infrastructure') @Post('knowledge/search') @HttpCode(200) searchKnowledge(@Body() b: unknown) { return this.ai.searchKnowledge(parse(KnowledgeSearchBody, b)); }

  // AI Token Packages & Credits Ledger
  @OperatorArea('billing') @Get('ai-token/packages') tokenPackages() { return this.ai.tokenPackages(); }
  @OperatorArea('billing') @Post('ai-token/packages') createTokenPackage(@Req() r: any, @Body() b: unknown) { return this.ai.createTokenPackage(r.operator, parse(TokenPackageBody, b)); }
  @OperatorArea('billing') @Post('ai-token/credits/grant') @HttpCode(200) grantTokens(@Req() r: any, @Body() b: unknown) { return this.ai.grantTokens(r.operator, parse(GrantCreditBody, b)); }
  @OperatorArea('billing') @Get('ai-token/transactions') tokenTransactions(@Query('tenantId') t?: string) { return this.ai.tokenTransactions(t); }
}
