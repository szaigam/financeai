-- Migration 056: FinAI-PIP Self-Hosted Provider
-- @@
INSERT INTO ai_providers (code, label, adapter, model, api_key_env, request_options, is_enabled, is_default, sort_order)
VALUES ('pip', 'FinAI Private Intelligence Platform', 'pip', 'qwen2.5:7b-instruct-q4_K_M', '', '{}', 0, 0, 10)
ON DUPLICATE KEY UPDATE label = 'FinAI Private Intelligence Platform', adapter = 'pip', model = 'qwen2.5:7b-instruct-q4_K_M', sort_order = 10;
-- @@
