-- 117_drop_unused_ai_model_registry.sql
-- ai_models and ai_routing_policies were a second AI model registry, edited on the Super Admin "Model Registry & Pricing"
-- and "Routing & Fallbacks" tabs, that no inference ever read: every request goes through ai_providers (adapter, model,
-- prices and key per provider, intelligence/gateway.ts). The registry listed retired models (Claude 3.5 Sonnet, Gemini
-- 1.5 Pro, GPT-4o) as active, so an operator editing it changed nothing while believing otherwise. Nothing references
-- these tables: no foreign keys, and the request log (ai_inference_audit) stores the provider and model as text, so its
-- history is unaffected. The tabs, endpoints and service methods are removed with them.
DROP TABLE IF EXISTS ai_routing_policies;
-- @@
DROP TABLE IF EXISTS ai_models;
