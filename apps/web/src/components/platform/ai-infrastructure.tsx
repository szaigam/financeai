'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Input, Loading, Problem, Section, op, useAct, useData } from './shared';

export function AIInfrastructure() {
  const [subTab, setSubTab] = useState<'providers' | 'models' | 'routing' | 'rag' | 'agents' | 'telemetry'>('providers');
  const qc = useQueryClient();

  // Queries
  const providers = useData<any[]>('ai-providers', '/ai/providers');
  const models = useData<any[]>('ai-models', '/ai/models');
  const routing = useData<any[]>('ai-routing', '/ai/routing');
  const telemetry = useData<any>('ai-telemetry', '/ai/telemetry');
  const agents = useData<any[]>('ai-agents', '/ai/agents');
  const tenantUsage = useData<any[]>('ai-tenant-usage', '/ai/tenant-usage');
  const documents = useData<any[]>('ai-documents', '/knowledge/documents');

  // Test provider state
  const [testResult, setTestResult] = useState<Record<string, any>>({});
  const [testingCode, setTestingCode] = useState<string | null>(null);

  const testProvider = async (code: string) => {
    setTestingCode(code);
    try {
      const res = await op(`/ai/providers/${code}/test`, 'POST');
      setTestResult((prev) => ({ ...prev, [code]: res }));
    } catch (err: any) {
      setTestResult((prev) => ({ ...prev, [code]: { ok: false, error: err.message } }));
    } finally {
      setTestingCode(null);
    }
  };

  // Provider forms
  const [keyInput, setKeyInput] = useState<{ code: string; key: string } | null>(null);
  const saveKey = useAct(async () => {
    if (!keyInput) return;
    await op(`/ai/providers/${keyInput.code}`, 'PATCH', { apiKey: keyInput.key });
    setKeyInput(null);
  });

  // Model and prices per provider: the model id is the provider's own; prices are the operator's, per million tokens.
  const [settings, setSettings] = useState<{ code: string; model: string; input: string; output: string } | null>(null);
  const saveSettings = useAct(async () => {
    if (!settings) return;
    const price = (v: string) => (v.trim() === '' ? null : Number(v));
    await op(`/ai/providers/${settings.code}`, 'PATCH', { model: settings.model.trim(), inputPricePerMtok: price(settings.input), outputPricePerMtok: price(settings.output) });
    setSettings(null);
  });

  const toggleProvider = useAct(async ({ code, isEnabled }: { code: string; isEnabled: boolean }) => {
    await op(`/ai/providers/${code}`, 'PATCH', { isEnabled });
  });

  const setDefaultProvider = useAct(async (code: string) => {
    await op(`/ai/providers/${code}`, 'PATCH', { isDefault: true });
  });

  // Model form
  const [showNewModel, setShowNewModel] = useState(false);
  const [modelForm, setModelForm] = useState({
    id: '',
    name: '',
    providerCode: 'pip',
    contextWindow: 16384,
    maxOutputTokens: 4096,
    temperature: 0.10,
    priorityTier: 'PRIMARY',
    isActive: true,
    costPer1kInput: 0,
    costPer1kOutput: 0,
  });

  const createModel = useAct(async () => {
    await op('/ai/models', 'POST', modelForm);
    setShowNewModel(false);
    setModelForm({
      id: '', name: '', providerCode: 'pip', contextWindow: 16384, maxOutputTokens: 4096,
      temperature: 0.10, priorityTier: 'PRIMARY', isActive: true, costPer1kInput: 0, costPer1kOutput: 0
    });
  });

  const toggleModelActive = useAct(async ({ id, isActive }: { id: string; isActive: boolean }) => {
    await op(`/ai/models/${id}`, 'PATCH', { isActive });
  });

  // Knowledge RAG form & search
  const [docForm, setDocForm] = useState({
    title: '',
    documentType: 'FINANCIAL_REPORT',
    contentText: '',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [searching, setSearching] = useState(false);

  const ingestDoc = useAct(async () => {
    await op('/knowledge/documents', 'POST', docForm);
    setDocForm({ title: '', documentType: 'FINANCIAL_REPORT', contentText: '' });
  });

  const deleteDoc = useAct(async (id: string) => {
    await op(`/knowledge/documents/${id}`, 'DELETE');
  });

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await op('/knowledge/search', 'POST', { query: searchQuery });
      setSearchResults(res);
    } catch (err: any) {
      setSearchResults({ error: err.message, matches: [] });
    } finally {
      setSearching(false);
    }
  };

  return (
    <Section title="FinAI Private Intelligence Platform (FinAI-PIP) & Enterprise LLM Registry">
      <div className="flex flex-wrap gap-2 border-b border-line p-3 bg-surface">
        {([
          ['providers', 'LLM Providers & Keys'],
          ['models', 'Model Registry & Pricing'],
          ['routing', 'Routing & Fallbacks'],
          ['rag', 'Knowledge Base (RAG)'],
          ['agents', 'Specialist Financial Agents'],
          ['telemetry', 'Telemetry & Usage'],
        ] as const).map(([t, label]) => (
          <button
            key={t}
            onClick={() => setSubTab(t)}
            className={`rounded px-3 py-1.5 text-[13px] font-medium transition ${
              subTab === t ? 'bg-accent text-white shadow-sm' : 'bg-subtle text-ink-2 hover:bg-line'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. PROVIDERS */}
      {subTab === 'providers' && (
        <div className="p-4 space-y-4">
          <div className="rounded-card border border-line bg-subtle p-3 text-[13px]">
            <p className="font-semibold text-ink">Enterprise Multi-LLM Provider Registry</p>
            <p className="text-ink-2">
              Enabled providers answer in order: the default first, then by sort order. A rate limit, time-out or server error is retried, then the
              next provider answers and the reply says so. Keys are sealed with AES-256-GCM and never returned. Test sends one short request through
              the provider and is logged like any other.
            </p>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Provider Name</th>
                <th>Adapter</th>
                <th>Model</th>
                <th>Prices / M tokens</th>
                <th>Credentials</th>
                <th>Default</th>
                <th>Status</th>
                <th>Test & Actions</th>
              </tr>
            </thead>
            <tbody>
              {providers.data?.map((p) => {
                const test = testResult[p.code];
                return (
                  <tr key={p.code}>
                    <td className="font-mono text-xs font-semibold">{p.code}</td>
                    <td className="font-medium text-ink">{p.label}</td>
                    <td className="uppercase text-[11px] font-mono">{p.adapter}</td>
                    <td className="text-xs text-ink-2">{p.model || '—'}</td>
                    <td className="text-xs tabular text-ink-2">
                      {p.input_price_per_mtok === null || p.output_price_per_mtok === null
                        ? <span className="text-ink-3">Not set</span>
                        : <>{Number(p.input_price_per_mtok)} in · {Number(p.output_price_per_mtok)} out</>}
                    </td>
                    <td>
                      {p.code === 'pip' ? (
                        <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] text-accent font-medium">Internal Daemon (8002)</span>
                      ) : p.has_custom_key ? (
                        <span className="rounded bg-success-soft px-1.5 py-0.5 text-[11px] text-success font-medium">Sealed (AES-GCM)</span>
                      ) : p.api_key_env ? (
                        <span className="rounded bg-line px-1.5 py-0.5 text-[11px] font-mono text-ink-2">{p.api_key_env}</span>
                      ) : (
                        <span className="text-ink-3 text-xs">Not configured</span>
                      )}
                    </td>
                    <td>
                      {p.is_default ? (
                        <span className="text-xs font-semibold text-success">PRIMARY</span>
                      ) : (
                        <button
                          onClick={() => setDefaultProvider.mutate(p.code)}
                          className="text-xs text-accent hover:underline"
                        >
                          Set default
                        </button>
                      )}
                    </td>
                    <td>
                      <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${p.is_enabled ? 'bg-success-soft text-success' : 'bg-subtle text-ink-3'}`}>
                        {p.is_enabled ? 'ENABLED' : 'DISABLED'}
                      </span>
                      {p.circuit?.open && <span className="mt-1 block text-[11px] text-negative">Skipped until {String(p.circuit.until).slice(11, 19)} after failures</span>}
                      {p.last_outcome && <span className="mt-1 block text-[11px] text-ink-3">Last request: {p.last_outcome === 'OK' ? 'answered' : 'failed'}, {String(p.last_used_at).slice(0, 16)}</span>}
                    </td>
                    <td className="space-x-2">
                      <button
                        onClick={() => testProvider(p.code)}
                        disabled={testingCode === p.code}
                        className="btn btn-sm text-xs"
                      >
                        {testingCode === p.code ? 'Testing…' : 'Test Ping'}
                      </button>
                      <button
                        onClick={() => setSettings({ code: p.code, model: p.model ?? '', input: p.input_price_per_mtok ?? '', output: p.output_price_per_mtok ?? '' })}
                        className="text-xs text-accent hover:underline"
                      >
                        Model & prices
                      </button>
                      {p.code !== 'pip' && (
                        <button
                          onClick={() => setKeyInput({ code: p.code, key: '' })}
                          className="text-xs text-accent hover:underline"
                        >
                          Set Key
                        </button>
                      )}
                      <button
                        onClick={() => toggleProvider.mutate({ code: p.code, isEnabled: !p.is_enabled })}
                        className="text-xs text-ink-2 hover:underline"
                      >
                        {p.is_enabled ? 'Disable' : 'Enable'}
                      </button>
                      {test && (
                        <div className={`mt-1 text-xs p-1 rounded ${test.ok ? 'bg-success-soft text-success' : 'bg-negative-soft text-negative'}`}>
                          {test.ok ? `Answered in ${test.latency_ms} ms: ${test.message}${test.reply ? ` Reply: "${test.reply}"` : ''}` : `Failed: ${test.error}`}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {settings && (
            <div className="rounded-card border border-accent bg-surface p-4 max-w-md space-y-3">
              <h3 className="text-sm font-semibold">Model and prices for {settings.code}</h3>
              <p className="text-xs text-ink-2">
                The model id as the provider names it. Prices per million tokens, from the provider's current price list; left empty, costs show as unknown.
              </p>
              <Input label="Model id" value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <Input label="Input price" type="number" min="0" step="0.0001" value={settings.input} onChange={(e) => setSettings({ ...settings, input: e.target.value })} />
                <Input label="Output price" type="number" min="0" step="0.0001" value={settings.output} onChange={(e) => setSettings({ ...settings, output: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <button onClick={() => saveSettings.mutate(undefined)} disabled={!settings.model.trim()} className="btn btn-primary btn-sm">Save</button>
                <button onClick={() => setSettings(null)} className="btn btn-sm">Cancel</button>
              </div>
            </div>
          )}

          {keyInput && (
            <div className="rounded-card border border-accent bg-surface p-4 max-w-md space-y-3">
              <h3 className="text-sm font-semibold">Update API Key for {keyInput.code}</h3>
              <p className="text-xs text-ink-2">Key will be sealed with AES-256-GCM before database storage.</p>
              <Input
                label="API Secret Key"
                type="password"
                value={keyInput.key}
                onChange={(e) => setKeyInput({ ...keyInput, key: e.target.value })}
                placeholder="sk-..."
              />
              <div className="flex gap-2">
                <button onClick={() => saveKey.mutate(undefined)} disabled={!keyInput.key} className="btn btn-primary btn-sm">
                  Save Encrypted Key
                </button>
                <button onClick={() => setKeyInput(null)} className="btn btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. MODELS */}
      {subTab === 'models' && (
        <div className="p-4 space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <p className="font-semibold text-ink">Enterprise Model Registry</p>
              <p className="text-xs text-ink-2">Configure models, context boundaries, token limits, and unit costs per 1,000 tokens.</p>
            </div>
            <button onClick={() => setShowNewModel(true)} className="btn btn-primary btn-sm">
              + Register Model
            </button>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Model ID</th>
                <th>Display Name</th>
                <th>Provider</th>
                <th>Context Window</th>
                <th>Max Output</th>
                <th>Input Cost / 1k</th>
                <th>Output Cost / 1k</th>
                <th>Tier</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {models.data?.map((m) => (
                <tr key={m.id}>
                  <td className="font-mono text-xs font-semibold">{m.id}</td>
                  <td className="font-medium text-ink">{m.name}</td>
                  <td className="uppercase text-[11px] font-mono text-ink-2">{m.provider_name || m.provider_code}</td>
                  <td className="tabular text-xs">{Number(m.context_window).toLocaleString()}</td>
                  <td className="tabular text-xs">{Number(m.max_output_tokens).toLocaleString()}</td>
                  <td className="tabular text-xs">${Number(m.cost_per_1k_input).toFixed(4)}</td>
                  <td className="tabular text-xs">${Number(m.cost_per_1k_output).toFixed(4)}</td>
                  <td>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      m.priority_tier === 'PRIMARY' ? 'bg-accent-soft text-accent' :
                      m.priority_tier === 'SECONDARY' ? 'bg-line text-ink' : 'bg-warning-soft text-warning'
                    }`}>
                      {m.priority_tier}
                    </span>
                  </td>
                  <td>
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${m.is_active ? 'bg-success-soft text-success' : 'bg-subtle text-ink-3'}`}>
                      {m.is_active ? 'ACTIVE' : 'STANDBY'}
                    </span>
                  </td>
                  <td>
                    <button
                      onClick={() => toggleModelActive.mutate({ id: m.id, isActive: !m.is_active })}
                      className="text-xs text-accent hover:underline"
                    >
                      {m.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {showNewModel && (
            <div className="rounded-card border border-line bg-surface p-4 space-y-3 max-w-xl">
              <h3 className="text-sm font-semibold text-ink">Register New Financial LLM</h3>
              <div className="grid grid-cols-2 gap-3">
                <Input label="Model ID" value={modelForm.id} onChange={(e) => setModelForm({ ...modelForm, id: e.target.value })} placeholder="e.g. qwen2.5-32b-instruct" />
                <Input label="Display Name" value={modelForm.name} onChange={(e) => setModelForm({ ...modelForm, name: e.target.value })} placeholder="e.g. Qwen 2.5 32B Instruct" />
                <div>
                  <label className="block text-[13px] font-medium text-ink">Provider</label>
                  <select
                    className="field mt-1 block w-full text-xs"
                    value={modelForm.providerCode}
                    onChange={(e) => setModelForm({ ...modelForm, providerCode: e.target.value })}
                  >
                    {providers.data?.map((p) => (
                      <option key={p.code} value={p.code}>{p.label} ({p.code})</option>
                    ))}
                  </select>
                </div>
                <Input label="Context Window (tokens)" type="number" value={modelForm.contextWindow} onChange={(e) => setModelForm({ ...modelForm, contextWindow: Number(e.target.value) })} />
                <Input label="Max Output Tokens" type="number" value={modelForm.maxOutputTokens} onChange={(e) => setModelForm({ ...modelForm, maxOutputTokens: Number(e.target.value) })} />
                <Input label="Temperature" type="number" step="0.05" value={modelForm.temperature} onChange={(e) => setModelForm({ ...modelForm, temperature: Number(e.target.value) })} />
                <Input label="Cost per 1k Input ($)" type="number" step="0.0001" value={modelForm.costPer1kInput} onChange={(e) => setModelForm({ ...modelForm, costPer1kInput: Number(e.target.value) })} />
                <Input label="Cost per 1k Output ($)" type="number" step="0.0001" value={modelForm.costPer1kOutput} onChange={(e) => setModelForm({ ...modelForm, costPer1kOutput: Number(e.target.value) })} />
              </div>
              <div className="flex gap-2">
                <button onClick={() => createModel.mutate(undefined)} disabled={!modelForm.id || !modelForm.name} className="btn btn-primary btn-sm">
                  Save Model
                </button>
                <button onClick={() => setShowNewModel(false)} className="btn btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. ROUTING & CIRCUIT BREAKER */}
      {subTab === 'routing' && (
        <div className="p-4 space-y-4">
          <div className="rounded-card border border-line bg-subtle p-3 text-[13px]">
            <p className="font-semibold text-ink">Intelligent Financial Model Routing & Circuit Breakers</p>
            <p className="text-ink-2">
              Route financial calculations and specialist agent prompts dynamically. When the primary local model experiences latency spikes or errors beyond the threshold, requests fail over to the secondary or tertiary model seamlessly.
            </p>
          </div>

          <table className="fin-table">
            <thead>
              <tr>
                <th>Policy Name</th>
                <th>Primary Model</th>
                <th>Fallback Model</th>
                <th>Strategy</th>
                <th>Circuit Breaker</th>
                <th>Retries</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {routing.data?.map((r) => (
                <tr key={r.id}>
                  <td className="font-medium text-ink">{r.name}</td>
                  <td className="font-mono text-xs text-accent font-semibold">{r.primary_model_name || r.primary_model_id}</td>
                  <td className="font-mono text-xs text-ink-2">{r.fallback_model_name || r.fallback_model_id || 'None'}</td>
                  <td><span className="rounded bg-line px-1.5 py-0.5 text-[11px] font-mono">{r.routing_strategy}</span></td>
                  <td className="tabular text-xs">{r.circuit_breaker_threshold} consecutive errors</td>
                  <td className="tabular text-xs">{r.retry_count} attempts</td>
                  <td>
                    <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${r.is_active ? 'bg-success-soft text-success' : 'bg-subtle text-ink-3'}`}>
                      {r.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 4. KNOWLEDGE BASE & RAG */}
      {subTab === 'rag' && (
        <div className="p-4 space-y-4">
          <div className="rounded-card border border-line bg-subtle p-3 text-[13px]">
            <p className="font-semibold text-ink">Multi-Tenant Knowledge Retrieval Engine (BGE-M3 + BM25 Hybrid)</p>
            <p className="text-ink-2">
              Financial documents, accounting policies, contracts, and charts of accounts are chunked, stored in MariaDB, and indexed in the Python AI microservice vector store with strict tenant isolation.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Ingestion Form */}
            <div className="rounded-card border border-line bg-surface p-4 space-y-3">
              <h3 className="text-sm font-semibold text-ink">Ingest Financial Knowledge Document</h3>
              <Input
                label="Document Title"
                value={docForm.title}
                onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                placeholder="e.g. Revenue Recognition Policy (IFRS 15)"
              />
              <div>
                <label className="block text-[13px] font-medium text-ink">Document Category</label>
                <select
                  className="field mt-1 block w-full text-xs"
                  value={docForm.documentType}
                  onChange={(e) => setDocForm({ ...docForm, documentType: e.target.value })}
                >
                  <option value="FINANCIAL_REPORT">Financial Report / Schedule</option>
                  <option value="POLICY">Accounting Policy / Manual</option>
                  <option value="REGULATORY_FILING">Regulatory / Statutory Filing</option>
                  <option value="CHART_OF_ACCOUNTS">Chart of Accounts Mapping</option>
                  <option value="AUDIT_NOTE">Audit Workpaper / Memo</option>
                </select>
              </div>
              <div>
                <label className="block text-[13px] font-medium text-ink">Document Content Text</label>
                <textarea
                  className="field mt-1 block w-full h-32 text-xs font-mono"
                  value={docForm.contentText}
                  onChange={(e) => setDocForm({ ...docForm, contentText: e.target.value })}
                  placeholder="Paste accounting policies, notes, financial guidelines here..."
                />
              </div>
              <button
                onClick={() => ingestDoc.mutate(undefined)}
                disabled={!docForm.title || !docForm.contentText}
                className="btn btn-primary btn-sm"
              >
                Ingest & Split into Chunks
              </button>
            </div>

            {/* Test Hybrid Search */}
            <div className="rounded-card border border-line bg-surface p-4 space-y-3">
              <h3 className="text-sm font-semibold text-ink">Test Hybrid Vector & Keyword Retrieval</h3>
              <form onSubmit={runSearch} className="flex gap-2">
                <input
                  className="field flex-1 text-xs"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Query accounting standards, leases, revenue..."
                />
                <button type="submit" disabled={searching} className="btn btn-sm">
                  {searching ? 'Searching…' : 'Query RAG'}
                </button>
              </form>

              {searchResults && (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  <p className="text-xs font-medium text-ink-2">
                    Method: <span className="font-mono text-accent">{searchResults.method}</span> ({searchResults.matches?.length ?? 0} matches{searchResults.terms?.length ? `, terms: ${searchResults.terms.join(", ")}` : ""})
                  </p>
                  {searchResults.matches?.map((m: any, idx: number) => (
                    <div key={idx} className="rounded bg-subtle p-2 text-xs space-y-1 border border-line">
                      <div className="flex justify-between font-semibold text-ink">
                        <span>{m.document_title || `Chunk #${m.chunk_id?.slice(0, 8)}`}</span>
                        <span className="text-accent font-mono" title="Share of the search terms this passage contains">{Math.round(Number(m.score) * 100)}% of terms</span>
                      </div>
                      <p className="text-ink-2 line-clamp-3">{m.text}</p>
                    </div>
                  ))}
                  {searchResults.matches?.length === 0 && (
                    <p className="text-xs text-ink-3">No matching chunks found for this query.</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Ingested Documents Table */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-ink">Ingested Knowledge Documents</h3>
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Tenant</th>
                  <th>Type</th>
                  <th>Chunks</th>
                  <th>Ingested Date</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {documents.data?.map((d) => (
                  <tr key={d.id}>
                    <td className="font-medium text-ink">{d.title}</td>
                    <td className="text-xs">{d.tenant_name || 'Global Platform'}</td>
                    <td><span className="rounded bg-line px-1.5 py-0.5 text-[11px] font-mono">{d.document_type}</span></td>
                    <td className="tabular text-xs font-semibold">{d.chunk_count} chunks</td>
                    <td className="tabular text-xs text-ink-2">{d.created_at?.slice(0, 19)}</td>
                    <td>
                      <button onClick={() => deleteDoc.mutate(d.id)} className="text-xs text-negative hover:underline">
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
                {documents.data?.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center text-xs text-ink-3 py-4">No documents ingested yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. SPECIALIST AGENTS */}
      {subTab === 'agents' && (
        <div className="p-4 space-y-4">
          <div className="rounded-card border border-line bg-subtle p-3 text-[13px]">
            <p className="font-semibold text-ink">Assistants ({agents.data?.length ?? 0})</p>
            <p className="text-ink-2">
              The assistants people choose in the copilot, from the personas table. Each adds its instructions to FinAI's common rules: figures only
              from the calculation engine's tools, read-only access, and the person's own permissions.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {agents.data?.map((a) => (
              <div key={a.code} className="rounded-card border border-line bg-surface p-4 space-y-2">
                <div className="flex justify-between items-start">
                  <h4 className="font-semibold text-sm text-ink">{a.title}</h4>
                  <span className="font-mono text-[10px] bg-accent-soft text-accent px-1.5 py-0.5 rounded font-semibold uppercase">{a.code}</span>
                </div>
                <p className="text-xs text-ink-2 line-clamp-3">{a.system_prompt}</p>
                <div className="pt-2 border-t border-line flex justify-between items-center text-[11px] text-ink-3">
                  <span>Permission:</span>
                  <span className="font-mono font-medium text-ink">{a.required_permission}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. TELEMETRY & USAGE */}
      {subTab === 'telemetry' && (
        <div className="p-4 space-y-4">
          <p className="text-[12px] text-ink-2">Every request FinAI sent to an AI provider in the last {telemetry.data?.window_days ?? 30} days, including retries, failures and connection tests.</p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="rounded-card border border-line bg-surface p-4">
              <span className="text-xs text-ink-2">Requests</span>
              <p className="text-2xl font-semibold tabular text-ink mt-1">{(telemetry.data?.total_inferences ?? 0).toLocaleString()}</p>
              <span className="text-[11px] text-ink-3">{(telemetry.data?.succeeded ?? 0).toLocaleString()} answered · {(telemetry.data?.failed ?? 0).toLocaleString()} failed</span>
            </div>
            <div className="rounded-card border border-line bg-surface p-4">
              <span className="text-xs text-ink-2">Tokens reported by providers</span>
              <p className="text-2xl font-semibold tabular text-ink mt-1">{((telemetry.data?.prompt_tokens ?? 0) + (telemetry.data?.completion_tokens ?? 0)).toLocaleString()}</p>
              <span className="text-[11px] text-ink-3">{(telemetry.data?.prompt_tokens ?? 0).toLocaleString()} in · {(telemetry.data?.completion_tokens ?? 0).toLocaleString()} out</span>
            </div>
            <div className="rounded-card border border-line bg-surface p-4">
              <span className="text-xs text-ink-2">Average time to answer</span>
              <p className="text-2xl font-semibold tabular text-ink mt-1">{telemetry.data?.succeeded ? `${(telemetry.data.avg_latency_ms / 1000).toFixed(1)} s` : '—'}</p>
              <span className="text-[11px] text-ink-3">Answered requests only</span>
            </div>
            <div className="rounded-card border border-line bg-surface p-4">
              <span className="text-xs text-ink-2">Tokens consumed (credit ledger)</span>
              <p className="text-2xl font-semibold tabular text-accent mt-1">{(telemetry.data?.database_ledger?.total_consumed_tokens ?? 0).toLocaleString()}</p>
              <span className="text-[11px] text-ink-3">Billed to tenants' AI credits</span>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-ink">By provider and model</h3>
            <table className="fin-table">
              <thead>
                <tr><th>Provider</th><th>Model</th><th className="text-right">Requests</th><th className="text-right">Failed</th><th className="text-right">Tokens in</th><th className="text-right">Tokens out</th><th className="text-right">Avg time</th><th className="text-right">Estimated cost</th></tr>
              </thead>
              <tbody>
                {telemetry.data?.by_model?.map((r: any) => (
                  <tr key={`${r.provider_code}-${r.model_id}`}>
                    <td className="font-mono text-xs">{r.provider_code}</td>
                    <td className="text-xs">{r.model_id}</td>
                    <td className="tabular text-xs text-right">{r.requests.toLocaleString()}</td>
                    <td className={`tabular text-xs text-right ${r.failed ? 'text-negative' : ''}`}>{r.failed.toLocaleString()}</td>
                    <td className="tabular text-xs text-right">{r.prompt_tokens.toLocaleString()}</td>
                    <td className="tabular text-xs text-right">{r.completion_tokens.toLocaleString()}</td>
                    <td className="tabular text-xs text-right">{r.avg_latency_ms === null ? '—' : `${(r.avg_latency_ms / 1000).toFixed(1)} s`}</td>
                    <td className="tabular text-xs text-right" title={r.unpriced ? 'Some requests have no price set for their provider' : undefined}>
                      {r.estimated_cost === null ? <span className="text-ink-3">Prices not set</span> : `${r.estimated_cost.toFixed(4)}${r.unpriced ? ' +' : ''}`}
                    </td>
                  </tr>
                ))}
                {telemetry.data?.by_model?.length === 0 && (
                  <tr><td colSpan={8} className="text-center text-xs text-ink-3 py-4">No AI requests in this window.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {telemetry.data?.recent_failures?.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-ink">Recent failures</h3>
              <table className="fin-table">
                <thead><tr><th>When</th><th>Provider</th><th>Model</th><th>Status</th><th>Error</th></tr></thead>
                <tbody>
                  {telemetry.data.recent_failures.map((r: any, i: number) => (
                    <tr key={i}>
                      <td className="tabular text-xs">{String(r.created_at).slice(0, 19)}</td>
                      <td className="font-mono text-xs">{r.provider_code}</td>
                      <td className="text-xs">{r.model_id}</td>
                      <td className="tabular text-xs">{r.http_status ?? '—'}</td>
                      <td className="text-xs text-ink-2">{r.error_message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-ink">Tenant Token Consumption & Balance Breakdown</h3>
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Tenant</th>
                  <th>Granted Tokens</th>
                  <th>Purchased Tokens</th>
                  <th>Consumed Tokens</th>
                  <th>Remaining Balance</th>
                  <th>Last Activity</th>
                </tr>
              </thead>
              <tbody>
                {tenantUsage.data?.map((u) => (
                  <tr key={u.tenant_id}>
                    <td className="font-medium text-ink">{u.tenant_name}</td>
                    <td className="tabular text-xs">{u.granted_tokens.toLocaleString()}</td>
                    <td className="tabular text-xs">{u.purchased_tokens.toLocaleString()}</td>
                    <td className="tabular text-xs font-semibold text-negative">{u.consumed_tokens.toLocaleString()}</td>
                    <td className="tabular text-xs font-semibold text-accent">{u.balance_tokens.toLocaleString()}</td>
                    <td className="tabular text-xs text-ink-2">{u.updated_at?.slice(0, 19)}</td>
                  </tr>
                ))}
                {tenantUsage.data?.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center text-xs text-ink-3 py-4">No tenant credit consumption recorded yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Section>
  );
}
