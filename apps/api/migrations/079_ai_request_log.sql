-- Every request FinAI sends to an AI provider is logged, including failed ones and retries: which provider and
-- model, for which tenant, person, company and assistant, how long it took, the tokens the provider reported, the
-- outcome and the estimated cost. ai_inference_audit already had the shape for this and was never written; it is
-- extended rather than duplicated. Each step can run again safely, because MariaDB cannot roll back DDL.
--
-- ai_providers.api_key_enc (the key an operator saves in AI Infrastructure, sealed) was added to the live database
-- outside any migration, so a fresh install lacked it. It is created here where missing.
ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS api_key_enc TEXT NULL AFTER sort_order;
-- @@
ALTER TABLE ai_inference_audit
  ADD COLUMN IF NOT EXISTS provider_code VARCHAR(24) NULL AFTER user_id,
  ADD COLUMN IF NOT EXISTS conversation_id CHAR(36) NULL AFTER entity_id,
  ADD COLUMN IF NOT EXISTS purpose VARCHAR(16) NOT NULL DEFAULT 'ANSWER' AFTER agent_code,
  ADD COLUMN IF NOT EXISTS attempt INT NOT NULL DEFAULT 1 AFTER purpose,
  ADD COLUMN IF NOT EXISTS outcome VARCHAR(16) NOT NULL DEFAULT 'OK' AFTER attempt,
  ADD COLUMN IF NOT EXISTS http_status INT NULL AFTER outcome,
  ADD COLUMN IF NOT EXISTS error_message VARCHAR(255) NULL AFTER http_status,
  ADD COLUMN IF NOT EXISTS estimated_cost DECIMAL(14,6) NULL AFTER completion_tokens,
  MODIFY COLUMN user_id CHAR(36) NULL,
  MODIFY COLUMN entity_id CHAR(36) NULL,
  ADD INDEX IF NOT EXISTS idx_ai_audit_provider (provider_code, created_at),
  ADD INDEX IF NOT EXISTS idx_ai_audit_conversation (conversation_id);
-- @@
-- Prices per million tokens, as the operator states them for the model a provider row uses. Left empty, the cost
-- of a request is unknown and shown as such; FinAI does not carry its own price list, which would go out of date.
ALTER TABLE ai_providers
  ADD COLUMN IF NOT EXISTS input_price_per_mtok DECIMAL(12,4) NULL AFTER api_key_enc,
  ADD COLUMN IF NOT EXISTS output_price_per_mtok DECIMAL(12,4) NULL AFTER input_price_per_mtok;
-- @@
-- A knowledge document FinAI shares with every organisation has no tenant. AI Infrastructure stored such documents
-- under the tenant id 'system', which the foreign key to tenants refuses, so they could never be saved. The tenant
-- is now optional: empty means shared.
ALTER TABLE ai_knowledge_documents MODIFY COLUMN tenant_id CHAR(36) NULL;
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('ai_retry_count', '2', 'Retries of one AI provider after a rate limit, time-out or server error, with a doubling wait'),
  ('ai_circuit_failures', '3', 'Failed requests in a row after which an AI provider is skipped for a while'),
  ('ai_circuit_seconds', '60', 'How long an AI provider is skipped after repeated failures')
ON DUPLICATE KEY UPDATE description = VALUES(description);
