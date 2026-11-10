-- FinAI Private Intelligence Platform (FinAI-PIP) Database Schema
-- Provides model registry, prompt templates, agent definitions, vector knowledge bases, and inference telemetry.

CREATE TABLE IF NOT EXISTS ai_model_registry (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  provider ENUM('ollama', 'vllm', 'local_cpu', 'fallback') NOT NULL DEFAULT 'ollama',
  context_window INT NOT NULL DEFAULT 8192,
  quantization VARCHAR(32) NOT NULL DEFAULT 'Q4_K_M',
  endpoint_url VARCHAR(255) NOT NULL DEFAULT 'http://localhost:11434',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  parameters_json TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO ai_model_registry (id, name, provider, context_window, quantization, endpoint_url, is_active, is_default, parameters_json, created_at, updated_at)
VALUES
  ('qwen2.5-7b-instruct-q4', 'qwen2.5:7b-instruct-q4_K_M', 'ollama', 32768, 'Q4_K_M', 'http://localhost:11434', 1, 1, '{"temperature":0.1}', NOW(), NOW()),
  ('gpt-oss-reasoning', 'gpt-oss:20b-q4', 'ollama', 16384, 'Q4_K_M', 'http://localhost:11434', 1, 0, '{"temperature":0.2}', NOW(), NOW()),
  ('vllm-qwen2.5-32b-gpu', 'Qwen/Qwen2.5-32B-Instruct', 'vllm', 65536, 'AWQ', 'http://localhost:8000/v1', 0, 0, '{"temperature":0.1}', NOW(), NOW()),
  ('qwen-cpu-deterministic', 'Qwen-Deterministic-Engine', 'local_cpu', 8192, 'FP16', 'local://direct', 1, 0, '{"temperature":0.0}', NOW(), NOW())
ON DUPLICATE KEY UPDATE name=VALUES(name);
-- @@
CREATE TABLE IF NOT EXISTS ai_knowledge_documents (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NULL,
  title VARCHAR(255) NOT NULL,
  document_type VARCHAR(64) NOT NULL,
  content_text LONGTEXT NOT NULL,
  chunk_count INT NOT NULL DEFAULT 0,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_ai_doc_tenant (tenant_id, entity_id),
  CONSTRAINT fk_ai_doc_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS ai_prompt_templates (
  id CHAR(36) PRIMARY KEY,
  agent_code VARCHAR(32) NOT NULL,
  version INT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  system_prompt LONGTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS ai_inference_audit (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  model_id VARCHAR(64) NOT NULL,
  agent_code VARCHAR(32) NOT NULL,
  prompt_tokens INT NOT NULL DEFAULT 0,
  completion_tokens INT NOT NULL DEFAULT 0,
  latency_ms DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_ai_audit_tenant (tenant_id, created_at)
) ENGINE=InnoDB;
