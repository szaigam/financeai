# FinAI Suite — AI Implementation Report

Date: 2026-12-01.

## Original condition

The AI architecture was inspected before any change.

- **Provider abstraction exists** (`apps/api/src/modules/intelligence/gateway.ts`, `providers.ts`). Providers live in
  `ai_providers` (adapter, model, prices per million tokens, encrypted key or an environment variable name). Adapters:
  Anthropic, OpenAI, Gemini and a self-hosted model ("pip"). Business logic calls the gateway, never a vendor SDK.
- **Resilience exists**: time-outs per provider, retries with doubling waits on rate limits, time-outs and server
  errors, a circuit breaker that skips a failing provider for a configured time, then the next provider
  (`ai_retry_count`, `ai_circuit_failures`, `ai_circuit_seconds` settings).
- **Usage and cost tracking exists**: every attempt is logged in `ai_inference_audit` with provider, model, purpose,
  outcome, HTTP status, tokens in and out, estimated cost and latency, and never the key or the prompt text.
- **The assistant reads real, authorised data** (`copilot.ts`): it can only call read tools (periods, trial balance,
  statements, ratios, ageing, cash, ledger, formula metrics), each tool is offered only if the user holds its
  permission (`ledger.read`, `reports.read`), and the assistant itself needs `copilot.use`. Figures in an answer that
  appear in no tool result are flagged on the answer.
- **Blocker**: the default provider (Anthropic, model `claude-opus-5-5`) has no key: neither `ANTHROPIC_API_KEY` in `.env`
  nor a key stored for the provider. Without it the assistant answers with a configuration message, not a fabricated
  reply.
- **A second, unused model registry** (`ai_models`, `ai_routing_policies`) was editable in Super Admin but read by no
  inference, and listed retired models (Claude 3.5 Sonnet, Gemini 1.5 Pro, GPT-4o) as active.

## Work performed

1. **Answer structure** (`copilot.ts`, standing rules): an answer about figures is laid out under Facts, Calculated,
   Forecast, Interpretation, Recommendations and Missing, leaving out empty sections; interpretation is worded as
   opinion; every fact carries its period and source.
2. **Removed the unused model registry** (migration `117_drop_unused_ai_model_registry.sql`): the two tables, their six
   Super Admin endpoints and service methods (`modules/platform/ai-admin.ts`), and the two tabs in
   `components/platform/ai-infrastructure.tsx`. The model and price that actually apply stay editable per provider.
   No audit history referenced the tables (the request log stores provider and model as text; it had no rows).

## Files changed

- `apps/api/src/modules/intelligence/copilot.ts`
- `apps/api/src/modules/platform/ai-admin.ts`
- `apps/web/src/components/platform/ai-infrastructure.tsx`
- `apps/api/migrations/117_drop_unused_ai_model_registry.sql`

## Tests

- `npm run test:ai` (AI service): 8 passed.
- API suite modules `ai-gateway.test.ts` and `intelligence.test.ts` (restored): see FINAI_FINAL_REGRESSION_REPORT.md.
- `npm run verify:security`: Super Admin AI routes refuse company sessions; 0 failures.

## Outstanding

- **A provider key is required** before the assistant can answer: add `ANTHROPIC_API_KEY` to `.env` (the provider
  reads that variable) or store a key in Super Admin → AI → Providers, then use "Test" there to validate the model.
- Model availability is validated by the provider "Test" call; there is no automatic listing of a vendor's models.
- Management presentation generation and scheduled AI commentary were not built in this phase.
