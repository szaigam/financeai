# FinAI intelligence platform: assessment and plan

Phase 1 of the "Enterprise Accounting & Financial Intelligence Platform" brief: what exists, what is broken, what is missing, and the order of work. Written on 2026-11-12 from the code and the live database. Each finding gives its file or table so it can be checked.

Status key:
- **Exists**: works and is tested.
- **Partial**: present but incomplete.
- **Defect**: present and wrong.
- **Missing**: not built.

## 1. What the brief asks for that is already in place

| Area (brief section) | Status | Where |
|---|---|---|
| Double entry, posting, reversals, period controls (6.2) | Exists | `apps/api/src/ledger`, maker-checker approval |
| General ledger, trial balance (6.3, 6.4) | Exists | `reports/reports.ts` (`trialBalance`, ledger drill-down) |
| AR, AP, ageing, DSO, DPO (6.5, 6.6) | Exists | `subledger/`, `modules/collections` |
| Bank import and matching (6.7) | Exists | `modules/treasury`, Banking pages |
| Fixed assets, depreciation (6.8) | Exists; impairment Partial | Assets module |
| Inventory, weighted average (6.9) | Partial: no FIFO | Inventory module |
| Balance sheet, income statement, indirect cash flow (7.1–7.3) | Exists; direct method Missing | `services/calc/app/statements.py`, `reports.ts` |
| Statement upload: detect, map, validate, post, analyse (7.4) | Exists for CSV and Excel; PDF and scanned Missing | `modules/statements`, checks V1–V18 |
| Ratio library with formula, inputs, units and missing-data reasons (8.1–8.5, 8.7) | Exists: 39 ratios in `ratio_definitions`, DuPont models, compositions | `services/calc/app/plugins/treasury.py` |
| Growth, horizontal and vertical analysis, findings (8.6, 9.1, 9.2) | Exists | Ratio report `growth` and `insights`; `/analysis/statements` |
| Health score with disclosed components and thresholds (9.6) | Exists | `health_rules`, `health_bands`, `overview.py` |
| Budgets, forecasts, scenarios, sensitivity, DCF, LBO, comparables (10.x) | Exists | `modules/planning`, `modules/corporate` |
| Specialist assistants (12) | Exists: 13 personas in `ai_personas` | `modules/intelligence/copilot.ts` |
| Controlled query flow: permission-filtered read-only tools, figures checked against tool output, audit, metering (13) | Exists | `copilot.ts` (`ask`, `unmatched`) |
| Provider-independent adapter interface (4.2) | Exists | `providers.ts` (`ChatRequest` / `ChatReply`; adapter chosen by `ai_providers.adapter`) |
| Encrypted provider keys (19) | Exists in the console | `ai_providers.api_key_enc`, `platform/crypto.ts` |
| Token packages, credits, tenant usage (21) | Exists | `ai_token_packages`, `tenant_ai_token_credits` |
| Knowledge documents and chunks (11) | Partial: keyword search only | `ai_knowledge_documents`, `ai_knowledge_chunks` |

The financial calculation side of the brief is largely built and verified. The weak side is the AI layer around it.

## 2. Defects found

| # | Defect | Evidence | Effect |
|---|---|---|---|
| D1 | The copilot ignores keys entered in the console. | `copilot.ts` `provider()` reads only `process.env[api_key_env]`; `ai_providers.api_key_enc` is never unsealed there. | A key an administrator saves in AI Infrastructure is never used, and the provider stays "not ready". |
| D2 | The connection test does not connect. | `ai-admin.ts` `testProvider`: for cloud providers it only checks that a key decrypts, then reports "credentials verified". | A wrong or revoked key shows as healthy. |
| D3 | Only Anthropic and the local service have adapters. | `providers.ts` `adapters = { anthropic, pip }`; rows `openai` and `gemini` exist in `ai_providers`. | OpenAI and Gemini cannot be enabled. |
| D4 | No fallback or retry. | `copilot.ts` calls one provider; `ai_routing_policies` (stored by the console) is read by nothing. | One provider outage stops every assistant. |
| D5 | The copilot's answer cards are fabricated in two ways. | `copilot.ts` lines 190–206: a "Cash Position" card always uses `$`, and a ratio card reads `ratios.gross_margin`, which never exists because `ratios` is a list. | The wrong currency symbol is shown, and cards that should appear never do. |
| D6 | The agents list is hardcoded. | `ai-admin.ts` `specialistAgents()` returns a fixed list of 9, different from the 13 in `ai_personas`. | The console shows assistants that are not the ones users get. |
| D7 | Telemetry does not read FinAI's own records. | `ai-admin.ts` `telemetry()` reads the Python service's counters and falls back to the label "CPU_LOCAL_OPTIMIZED". `ai_messages` holds the real tokens per provider and model; `ai_inference_audit` is never written. | Usage and cost by provider, model and tenant are not visible. |
| D8 | Knowledge search invents relevance. | `ai-admin.ts` `searchKnowledge`: every keyword match gets `relevance_score: 0.85`, and the whole query must appear as one phrase. | Scores mean nothing, and most multi-word questions find nothing. |
| D9 | The assistants cannot use the knowledge base. | No knowledge tool in `copilot.ts`. | Documents uploaded for a tenant never inform an answer. |
| D10 | The local service invents token counts. | `services/ai/app/adapters/runtime.py`: `prompt_tokens = words + 40`. | Metering records counts that were never measured. |
| D11 | Duplicate and stale model configuration. | `ai_model_registry` (4 rows) is referenced by no code. `ai_models` holds Claude 3.5 Sonnet, Gemini 1.5 Pro and GPT-4o with typed-in prices. | This is the outdated, hardcoded model data the brief rules out. |

## 3. Missing against the brief

| Brief section | Missing |
|---|---|
| 4.2 | OpenAI and Gemini adapters; structured output and embeddings through the adapter; usage cost estimate |
| 4.3–4.5 | Routing by task and benchmark result; retries with backoff; circuit breaker; per-request log of provider, model, latency, outcome and cost |
| 5 | Dataset repository with categories and review states; evaluation datasets, runs and results; versioned prompt library (`ai_prompt_templates` exists but is unused); fine-tuning export |
| 6.9, 7.3 | FIFO inventory; direct-method cash flow |
| 7.4 | PDF and scanned-statement extraction (OCR) |
| 8.8 | Cash flow margin, cash flow to debt and CAGR as library ratios. Runway and burn exist on the overview, not in the library. |
| 11 | Embeddings, vector and hybrid retrieval, re-ranking, citations by section, conflicting-source detection |
| 14 | One generated analysis report (PDF, Excel, web) holding all twenty sections, with the evidence |
| 22.4 | Comparing providers on one benchmark |

## 4. Plan

Work runs in this order. Each step ships with tests, and migrations are rehearsed on a copy before live.

**Step A: make the existing AI layer truthful and reliable (D1–D10).** Nothing new for users to learn; what is there starts to work.
1. Credentials: the copilot uses the console's encrypted key, else the environment variable.
2. A real connection test: one minimal request through the provider's adapter.
3. OpenAI (Chat Completions) and Gemini (`generateContent`) adapters on their official REST APIs, with tool calling mapped to the common interface.
4. Fallback: enabled providers in order, retry with backoff on rate limits and server errors, and a circuit breaker per provider. Every attempt is written to `ai_inference_audit`, with outcome, latency, tokens and estimated cost. The answer names the provider that produced it, so a fallback is never silent.
5. Cards built from the engine's results in the company's currency, or not shown.
6. The console's agents and telemetry read `ai_personas`, `ai_messages` and `ai_inference_audit`.
7. Knowledge search scored by term overlap, with a knowledge tool for assistants, limited to the tenant's own and global documents.
8. Measured token counts only. Where the local service cannot measure, it reports none.

**Step B: model registry and routing by task.** Fold `ai_models` and `ai_model_registry` into one table of capabilities and prices kept by operators. Route by task class (calculation, summary, analysis, extraction), with calculations always going to the engine.

**Step C: training and evaluation.**
- Dataset categories, records with the governance fields of section 5.3, and review states (Draft through Archived).
- Evaluation datasets built only from approved records, scored against the engine's own results.
- Runs per provider and model.
- Prompt library versions in `ai_prompt_templates`.
- A fine-tuning export, run only on request.

**Step D: knowledge retrieval.** Embeddings through the adapter, hybrid retrieval, section citations and supersession dates.

**Step E: financial gaps.** FIFO, the direct-method cash flow, cash-flow library ratios, CAGR, and PDF statement extraction.

**Step F: the analysis report.** All twenty sections of brief section 14, generated from the engine and the findings, as web, PDF and Excel.

## 5. Decisions recorded

- No foundation model is trained or hosted. Providers are reached only through their official APIs.
- Calculations are never delegated to a model. Assistants read engine results through tools, and figures in an answer that match no tool result are flagged to the reader.
- Fine-tuning is not started without a stated reason, the provider's terms and the user's approval (brief 5.1 E).
- Provider data-processing terms (retention, training use, region) are the operator's decision. FinAI sends only the tool results an answer needs.
