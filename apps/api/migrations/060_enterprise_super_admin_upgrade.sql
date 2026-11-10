-- Migration 060: Enterprise Super Admin Control Plane Upgrade
-- Introduces AI infrastructure management, knowledge base RAG, impersonation,
-- email infrastructure, AI token credit ledger, compliance data governance.

INSERT IGNORE INTO operator_areas (code, label, description, sort_order)
VALUES
  ('ai_infrastructure', 'AI Infrastructure', 'AI Provider and Model Registry, inference telemetry, specialist agents, and routing.', 9),
  ('compliance', 'Compliance & Governance', 'Tenant data exports, legal retention holds, deletion approvals, and audit evidence.', 10);
-- @@
INSERT IGNORE INTO operator_role_areas (role_code, area_code, can_manage)
VALUES
  ('SUPER_ADMIN', 'ai_infrastructure', 1),
  ('SUPER_ADMIN', 'compliance', 1),
  ('SECURITY', 'compliance', 1);
-- @@
CREATE TABLE IF NOT EXISTS ai_models (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  provider_code VARCHAR(32) NOT NULL,
  context_window INT NOT NULL DEFAULT 8192,
  max_output_tokens INT NOT NULL DEFAULT 2048,
  temperature DECIMAL(3, 2) NOT NULL DEFAULT 0.10,
  priority_tier ENUM('PRIMARY', 'SECONDARY', 'FALLBACK') NOT NULL DEFAULT 'PRIMARY',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  cost_per_1k_input DECIMAL(10, 6) NOT NULL DEFAULT 0.000000,
  cost_per_1k_output DECIMAL(10, 6) NOT NULL DEFAULT 0.000000,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_ai_model_provider (provider_code)
) ENGINE=InnoDB;
-- @@
INSERT INTO ai_models (id, name, provider_code, context_window, max_output_tokens, temperature, priority_tier, is_active, cost_per_1k_input, cost_per_1k_output, created_at, updated_at)
VALUES
  ('qwen2.5-7b-instruct-q4', 'Qwen 2.5 7B Instruct (Q4_K_M)', 'pip', 32768, 4096, 0.10, 'PRIMARY', 1, 0.000000, 0.000000, NOW(), NOW()),
  ('gpt-oss-reasoning', 'GPT-OSS Financial 20B (Q4)', 'pip', 16384, 2048, 0.20, 'SECONDARY', 1, 0.000000, 0.000000, NOW(), NOW()),
  ('claude-3-5-sonnet', 'Anthropic Claude 3.5 Sonnet', 'claude', 200000, 8192, 0.10, 'PRIMARY', 1, 0.003000, 0.015000, NOW(), NOW()),
  ('gpt-4o-financial', 'OpenAI GPT-4o Financial', 'openai', 128000, 4096, 0.10, 'SECONDARY', 1, 0.002500, 0.010000, NOW(), NOW()),
  ('gemini-1-5-pro', 'Google Gemini 1.5 Pro', 'gemini', 1000000, 8192, 0.10, 'SECONDARY', 1, 0.001250, 0.005000, NOW(), NOW())
ON DUPLICATE KEY UPDATE name=VALUES(name);
-- @@
CREATE TABLE IF NOT EXISTS ai_routing_policies (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  primary_model_id VARCHAR(64) NOT NULL,
  fallback_model_id VARCHAR(64) NULL,
  routing_strategy ENUM('PRIORITY', 'COST_AWARE', 'LATENCY_AWARE') NOT NULL DEFAULT 'PRIORITY',
  circuit_breaker_threshold INT NOT NULL DEFAULT 5,
  retry_count INT NOT NULL DEFAULT 3,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO ai_routing_policies (id, name, primary_model_id, fallback_model_id, routing_strategy, circuit_breaker_threshold, retry_count, is_active, created_at)
VALUES
  ('default-financial-routing', 'Default Financial Intelligence Router', 'qwen2.5-7b-instruct-q4', 'claude-3-5-sonnet', 'PRIORITY', 5, 3, 1, NOW())
ON DUPLICATE KEY UPDATE name=VALUES(name);
-- @@
CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
  id CHAR(36) PRIMARY KEY,
  document_id CHAR(36) NOT NULL,
  chunk_index INT NOT NULL,
  content_text LONGTEXT NOT NULL,
  token_count INT NOT NULL DEFAULT 0,
  embedding_json LONGTEXT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_chunk_doc (document_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS impersonation_requests (
  id CHAR(36) PRIMARY KEY,
  operator_id CHAR(36) NOT NULL,
  operator_name VARCHAR(160) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  target_user_id CHAR(36) NULL,
  reason VARCHAR(255) NOT NULL,
  scope ENUM('READ_ONLY', 'DIAGNOSTIC_SUPPORT') NOT NULL DEFAULT 'READ_ONLY',
  status ENUM('REQUESTED', 'APPROVED', 'ACTIVE', 'EXPIRED', 'REVOKED') NOT NULL DEFAULT 'ACTIVE',
  token_hash VARCHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  INDEX idx_imp_tenant (tenant_id),
  INDEX idx_imp_token (token_hash)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS impersonation_audit_log (
  id CHAR(36) PRIMARY KEY,
  impersonation_id CHAR(36) NOT NULL,
  operator_id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  action VARCHAR(128) NOT NULL,
  endpoint VARCHAR(255) NOT NULL,
  method VARCHAR(16) NOT NULL,
  details_json TEXT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_imp_audit (impersonation_id, created_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS platform_email_providers (
  id VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  adapter ENUM('smtp', 'sendgrid', 'ses', 'resend', 'mock') NOT NULL DEFAULT 'mock',
  host VARCHAR(255) NULL,
  port INT NOT NULL DEFAULT 587,
  username VARCHAR(255) NULL,
  password_enc TEXT NULL,
  from_address VARCHAR(190) NOT NULL DEFAULT 'support@finai.com',
  from_name VARCHAR(128) NOT NULL DEFAULT 'FinAI Platform',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO platform_email_providers (id, label, adapter, host, port, username, from_address, from_name, is_enabled, is_default, created_at)
VALUES
  ('default-email-service', 'Platform Mailer (Direct Dispatch)', 'mock', 'smtp.finai.internal', 587, 'mailer@finai.internal', 'notifications@finai.com', 'FinAI Enterprise Support', 1, 1, NOW())
ON DUPLICATE KEY UPDATE label=VALUES(label);
-- @@
CREATE TABLE IF NOT EXISTS email_templates (
  code VARCHAR(64) PRIMARY KEY,
  subject VARCHAR(255) NOT NULL,
  html_body LONGTEXT NOT NULL,
  variables_json TEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO email_templates (code, subject, html_body, variables_json, updated_at)
VALUES
  ('INVITATION', 'Welcome to FinAI Suite - Complete Your Setup', '<div style="font-family:sans-serif;padding:24px;background:#f8fafc;color:#0f172a"><h2>Welcome to FinAI, {{name}}!</h2><p>You have been invited to join <strong>{{organisation}}</strong> on the FinAI Enterprise Finance Platform.</p><p style="margin:24px 0;"><a href="{{link}}" style="background:#4f46e5;color:#fff;padding:12px 24px;text-decoration:none;border-radius:8px;font-weight:bold;">Accept Invitation & Setup Password</a></p><p style="color:#64748b;font-size:12px;">This single-use invitation link expires in 7 days.</p></div>', '["name","organisation","link"]', NOW()),
  ('PASSWORD_RESET', 'FinAI Suite - Password Reset Request', '<div style="font-family:sans-serif;padding:24px;background:#f8fafc;color:#0f172a"><h2>Reset Your Password</h2><p>A password reset was requested for your account. Click the button below to choose a new password.</p><p style="margin:24px 0;"><a href="{{link}}" style="background:#4f46e5;color:#fff;padding:12px 24px;text-decoration:none;border-radius:8px;font-weight:bold;">Reset Password</a></p><p style="color:#64748b;font-size:12px;">If you did not request this, please contact your administrator immediately.</p></div>', '["name","link"]', NOW()),
  ('INVOICE', 'FinAI Platform Invoice #{{invoice_number}}', '<div style="font-family:sans-serif;padding:24px;background:#f8fafc;color:#0f172a"><h2>Subscription Invoice {{invoice_number}}</h2><p>Your subscription invoice for <strong>{{plan_name}}</strong> is ready.</p><p>Total Amount: <strong>{{amount}} {{currency}}</strong></p><p>Period: {{period_start}} to {{period_end}}</p></div>', '["invoice_number","plan_name","amount","currency","period_start","period_end"]', NOW())
ON DUPLICATE KEY UPDATE subject=VALUES(subject);
-- @@
CREATE TABLE IF NOT EXISTS email_delivery_logs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NULL,
  recipient_email VARCHAR(190) NOT NULL,
  template_code VARCHAR(64) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  status ENUM('QUEUED', 'SENT', 'FAILED', 'BOUNCED') NOT NULL DEFAULT 'SENT',
  error_message VARCHAR(500) NULL,
  provider_code VARCHAR(32) NOT NULL DEFAULT 'mock',
  sent_at DATETIME(3) NOT NULL,
  INDEX idx_email_recipient (recipient_email),
  INDEX idx_email_tenant (tenant_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS ai_token_packages (
  code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(96) NOT NULL,
  token_amount BIGINT NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 100
) ENGINE=InnoDB;
-- @@
INSERT INTO ai_token_packages (code, name, token_amount, price, currency, is_active, sort_order)
VALUES
  ('AI_PACK_100K', '100,000 AI Tokens Pack', 100000, 15.00, 'USD', 1, 1),
  ('AI_PACK_250K', '250,000 AI Tokens Pack', 250000, 35.00, 'USD', 1, 2),
  ('AI_PACK_500K', '500,000 AI Tokens Pack', 500000, 60.00, 'USD', 1, 3),
  ('AI_PACK_1M', '1,000,000 AI Tokens Enterprise Pack', 1000000, 100.00, 'USD', 1, 4)
ON DUPLICATE KEY UPDATE name=VALUES(name);
-- @@
CREATE TABLE IF NOT EXISTS tenant_ai_token_credits (
  tenant_id CHAR(36) PRIMARY KEY,
  purchased_tokens BIGINT NOT NULL DEFAULT 0,
  granted_tokens BIGINT NOT NULL DEFAULT 0,
  consumed_tokens BIGINT NOT NULL DEFAULT 0,
  balance_tokens BIGINT NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_token_credit_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS ai_token_transactions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  type ENUM('PURCHASE', 'GRANT', 'CONSUMPTION', 'REFUND', 'EXPIRATION', 'ADJUSTMENT') NOT NULL,
  token_amount BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  reference VARCHAR(128) NULL,
  performed_by VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_token_tx_tenant (tenant_id, created_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS tenant_export_jobs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  requested_by VARCHAR(64) NOT NULL,
  status ENUM('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  manifest_json LONGTEXT NULL,
  file_path VARCHAR(255) NULL,
  archive_size_bytes BIGINT NOT NULL DEFAULT 0,
  checksum_sha256 VARCHAR(64) NULL,
  error_message VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL,
  completed_at DATETIME(3) NULL,
  INDEX idx_export_tenant (tenant_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS tenant_deletion_requests (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  requested_by VARCHAR(64) NOT NULL,
  reason VARCHAR(255) NOT NULL,
  legal_hold BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('PENDING', 'APPROVED', 'REJECTED', 'EXECUTED') NOT NULL DEFAULT 'PENDING',
  retention_notes TEXT NULL,
  approved_by VARCHAR(64) NULL,
  approved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_del_tenant (tenant_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE IF NOT EXISTS compliance_audit_log (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  operator_id VARCHAR(64) NOT NULL,
  action VARCHAR(96) NOT NULL,
  details_json TEXT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_comp_audit_tenant (tenant_id, created_at)
) ENGINE=InnoDB;
