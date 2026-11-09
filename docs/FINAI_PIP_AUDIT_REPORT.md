# FINAI PRIVATE INTELLIGENCE PLATFORM (FinAI-PIP)
# System Audit & Architecture Gap Report

Date: 4 November 2026
Status: Verified & Audited

---

## 1. Executive Summary

FinAI Suite currently contains:
- **Frontend (`apps/web`)**: Next.js 16 with React 19, Tailwind CSS 4, and TanStack Query 5. Both user modules and Super Admin operator console (`/platform/*`) reside here.
- **Backend API (`apps/api`)**: NestJS 12 running on Express with MySQL/MariaDB database, strict SQL mode, and multi-tenant scoping.
- **Calculation Engine (`services/calc`)**: Dedicated Python FastAPI service enforcing deterministic financial precision with `Decimal`, pypdf, and 265 passing unit tests. Money never touches a float.
- **System of Record**: MySQL / MariaDB (currently migrations 001–049 applied) with comprehensive ledger, tax, asset, planning, consolidation, and existing AI tables (`ai_providers`, `ai_personas`, `ai_conversations`, `ai_messages`, `ai_tool_calls`).

### Critical Gaps Identified:
1. **External AI Dependency**: The existing AI copilot (`apps/api/src/modules/intelligence/copilot.ts` and `providers.ts`) is hardcoded to Anthropic Claude via the external Anthropic TypeScript SDK. Because external API keys are unavailable/blocked and the system requires a self-hosted private platform, it is non-operational.
2. **Missing Independent AI Service**: In accordance with Rule 2, AI operations must NOT run directly coupled within the NestJS API. They must reside in an independent FastAPI AI microservice (`services/ai`) with model adapters, a model registry, and dynamic model routing.
3. **No Vector RAG Infrastructure**: Ingestion, document chunking, embeddings, hybrid retrieval (dense + sparse keyword), reranking, and multi-tenant vector isolation do not exist.
4. **Agent Tools & Output Schemas**: While 9 persona definitions exist in MySQL (`ai_personas`), they share a single prompt and unspecialized tool execution without tailored output schemas, specialized agent permissions, or verification guarantees.
5. **Super Admin AI Infrastructure**: The platform console (`/platform`) lacks real management pages for AI models, active runtimes, prompt versioning, agent definitions, vector knowledge bases, evaluation benchmarks, and live inference telemetry.
6. **Inference Runtimes**: CPU-first local deployment with Ollama / OpenAI-compatible / local quantised Qwen instruct models with streaming and queue control, designed for seamless migration to vLLM GPU inference without breaking frontend contracts.

---

## 2. Architecture Comparison & Target Blueprint

| Component | Existing Application | FinAI-PIP Target State |
|---|---|---|
| **AI Runtime** | External Anthropic API (`claude-opus-5-5`) | Self-hosted local inference: Ollama / CPU-quantised Qwen instruct (primary) & gpt-oss (secondary); vLLM GPU migration ready |
| **Service Boundaries** | Embedded in `apps/api/src/modules/intelligence` | Dedicated `services/ai` FastAPI service on port 8002 |
| **Financial Calculations** | Handled deterministically by `services/calc` | Kept strictly intact! `services/ai` tools invoke `services/calc` via internal signed requests |
| **Retrieval Engine (RAG)** | None | Hybrid retrieval (Dense BGE-M3 embeddings + BM25 keyword matching) with tenant & entity filtering |
| **Vector Storage** | None | Qdrant / embedded high-speed vector index with strict tenant collection isolation |
| **Specialist Agents** | 9 persona labels with generic prompt | 9 fully differentiated agents: CFO, Accountant, Analyst, FP&A, Auditor, Tax, Treasury, Valuation, Investment Banking with dedicated system prompts, tool permissions, and structured schemas |
| **Super Admin Platform** | Platform settings & masters | 10 dedicated working AI infrastructure views: Models, Deployments, Prompts, Agents, Knowledge, Evaluation, Monitoring, Security & Audit |
| **User Copilot UI** | Basic chat box | Rich Financial Copilot with dynamic KPI cards, tables, scenario modeling, citations, and source verifications |
