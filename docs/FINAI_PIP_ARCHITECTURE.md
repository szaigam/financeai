# FinAI Private Intelligence Platform (FinAI-PIP) Architecture Document

## 1. System Overview

FinAI-PIP is an independent, self-hosted, enterprise-ready Financial LLM and Agent platform integrated into the FinAI Suite.

```
┌────────────────────────────────────────────────────────┐
│                   Next.js 16 Web App                   │
│   (User AI Copilot + Super Admin AI Infrastructure)    │
└───────────────────────────┬────────────────────────────┘
                            │ /api/copilot & /api/platform/ai
                            ▼
┌────────────────────────────────────────────────────────┐
│                   NestJS 12 API                        │
│   (Auth, Permissions, Tenant Scoping, Rate Limiting)   │
└─────────────┬────────────────────────────┬─────────────┘
              │ Direct Financial Data      │ AI Orchestration Proxy
              ▼                            ▼
┌───────────────────────────┐  ┌──────────────────────────────────────────────┐
│       MySQL / MariaDB     │  │          services/ai (FastAPI :8002)         │
│  (System of Record &      │  │  - Model Registry & Dynamic Router           │
│   AI Platform Metadata)   │  │  - Local CPU Inference (Ollama / Local Qwen) │
└─────────────┬─────────────┘  │  - vLLM GPU Migration Adapter Engine         │
              │                │  - Hybrid Vector RAG (Dense + BM25)          │
              │                │  - 9 Specialist Financial Agent Engines      │
              │                │  - Real-time Queue & Concurrency Controller  │
              │                └──────────────────────┬───────────────────────┘
              │                                       │
              ▼                                       ▼
┌───────────────────────────┐        ┌────────────────────────────────────────┐
│ services/calc (FastAPI)   │◄───────┤ Deterministic Financial Calculations   │
│ (265 Precision Formulas)  │        │ (Zero LLM Number Hallucinations)       │
└───────────────────────────┘        └────────────────────────────────────────┘
```

## 2. Core Service Specifications (`services/ai`)

1. **Port**: `8002` (configurable via `AI_SERVICE_PORT`).
2. **Framework**: Python 3.15 FastAPI with Pydantic v2 schemas and Uvicorn.
3. **Model Adapters**:
   - `OllamaAdapter`: Connects to local Ollama instance (default `http://localhost:11434`), supporting `qwen2.5:7b-instruct-q4_K_M` or `qwen2.5:1.5b-instruct` on CPU.
   - `VLLMAdapter`: High-throughput OpenAI-compatible GPU runtime (`/v1/chat/completions`) ready for production scale.
   - `LocalMockAdapter`: Zero-dependency fallback ensuring 100% deterministic local test suite passing without external daemon requirements.
4. **Deterministic Calculation Guardrail**:
   - The LLM is strictly prohibited from performing mental arithmetic or fabricating numbers.
   - Agent tool runners call `services/calc` endpoints (ratios, cash runway, dupont, dcf, lbo, statements) to compute exact figures.
   - Outputs are verified by a verification parser that flags any numbers not traceable to tool payloads.
5. **RAG Engine**:
   - Document chunking with financial token boundaries.
   - Dual-retrieval: High-dimensional embeddings + Sparse keyword frequency (BM25) with reciprocal rank fusion (RRF).
   - Strict multi-tenant isolation: documents are partitioned by `tenant_id` and `entity_id`.

## 3. Specialist Financial Agents

1. **CFO Agent**: Executive performance, liquidity runway, strategic variance commentary.
2. **Accountant Agent**: General ledger, journal vouchers, double-entry balance validation, reconciliations.
3. **Analyst Agent**: Financial ratios (liquidity, solvency, profitability, efficiency) and multi-period trends.
4. **FP&A Agent**: Budget vs. actual variances, rolling forecasts, revenue and expense drivers.
5. **Auditor Agent**: Journal anomaly flags, maker-checker rule inspection, compliance checks, audit trail.
6. **Tax Agent**: Tax code balances, provisional tax computations, deferred tax liabilities/assets.
7. **Treasury Agent**: Cash position by bank account, FX exposure, working capital liquidity.
8. **Valuation Agent**: DCF models, WACC sensitivity, trading comps, peer multiples.
9. **Investment Banking Agent**: M&A deal pipelines, LBO debt schedules, accretion/dilution analysis.
