-- AI copilot, automation, notifications and search. Keys stay in environment variables, and no AI tool can write anything.

CREATE TABLE ai_providers (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  adapter VARCHAR(24) NOT NULL,
  model VARCHAR(64) NOT NULL,
  api_key_env VARCHAR(64) NOT NULL,
  request_options TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL,
  CONSTRAINT chk_provider_options CHECK (JSON_VALID(request_options))
) ENGINE=InnoDB;
-- @@
INSERT INTO ai_providers (code, label, adapter, model, api_key_env, request_options, is_enabled, is_default, sort_order) VALUES
  ('claude','Anthropic Claude','anthropic','claude-opus-5-5','ANTHROPIC_API_KEY','{"betas":["server-side-fallback-2026-07-01"],"fallbacks":"default","output_config":{"effort":"medium"}}',1,1,1),
  ('openai','OpenAI','openai','','OPENAI_API_KEY','{}',0,0,2),
  ('gemini','Google Gemini','gemini','','GEMINI_API_KEY','{}',0,0,3);
-- @@
CREATE TABLE ai_personas (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  instructions VARCHAR(1000) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO ai_personas (code, label, description, instructions, sort_order) VALUES
  ('cfo','AI CFO','Performance, liquidity and what deserves attention.','Answer as a chief financial officer briefing the board: lead with what matters and why.',1),
  ('accountant','AI Accountant','Ledger questions and balances.','Answer as a careful financial accountant. Explain which accounts drive a figure.',2),
  ('analyst','AI Financial Analyst','Ratios and trends.','Answer as a financial analyst. Explain ratios and what moved them.',3),
  ('fpa','AI FP&A Assistant','Results against plan.','Answer as an FP&A lead. Focus on drivers of results.',4),
  ('auditor','AI Auditor','Anomalies and open items.','Answer as an auditor. Point out what should be tested and why. Do not conclude on compliance.',5),
  ('tax','AI Tax Assistant','Tax balances.','Answer as a tax accountant. You do not give advice on what a law requires; say a qualified adviser must confirm it.',6),
  ('treasury','AI Treasury Assistant','Cash and liquidity.','Answer as a treasurer. Focus on cash, debt and liquidity.',7),
  ('valuation','AI Valuation Assistant','Value drivers from your results.','Answer as a valuation specialist. Say clearly that no market data is available to you.',8),
  ('banking','AI Investment Banking Assistant','Transaction readiness.','Answer as an investment banker preparing a client. Say clearly that no market data is available to you.',9);
-- @@
CREATE TABLE ai_conversations (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  persona_code VARCHAR(24) NOT NULL,
  title VARCHAR(160) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_ai_user (user_id, updated_at),
  CONSTRAINT fk_ai_conv_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_ai_conv_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_ai_conv_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_ai_conv_persona FOREIGN KEY (persona_code) REFERENCES ai_personas(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE ai_messages (
  id CHAR(36) PRIMARY KEY,
  conversation_id CHAR(36) NOT NULL,
  role VARCHAR(12) NOT NULL,
  content LONGTEXT NOT NULL,
  provider_code VARCHAR(24) NULL,
  model VARCHAR(64) NULL,
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  sources LONGTEXT NULL,
  unmatched_figures TEXT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_ai_message (conversation_id, created_at),
  CONSTRAINT chk_ai_role CHECK (role IN ('USER','ASSISTANT')),
  CONSTRAINT fk_ai_message FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE ai_tool_calls (
  id CHAR(36) PRIMARY KEY,
  message_id CHAR(36) NOT NULL,
  tool VARCHAR(64) NOT NULL,
  input TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  error VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_ai_call (message_id),
  CONSTRAINT fk_ai_call FOREIGN KEY (message_id) REFERENCES ai_messages(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE check_definitions (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  threshold_label VARCHAR(64) NOT NULL,
  default_threshold INT NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO check_definitions (code, label, description, threshold_label, default_threshold, sort_order) VALUES
  ('OVERDUE_RECEIVABLE','Overdue receivables','Customer invoices still open past their due date.','Days overdue',30,1),
  ('STALE_APPROVAL','Journals waiting for approval','Journals submitted and not yet decided.','Days waiting',3,2),
  ('UNMATCHED_BANK','Unmatched bank lines','Statement lines not matched to the ledger.','Days old',14,3),
  ('COMPLIANCE_OVERDUE','Compliance overdue','Obligations past their due date.','Days overdue',0,4),
  ('UNCLOSED_PERIOD','Periods left open','Periods still open after they ended.','Days since period end',45,5);
-- @@
CREATE TABLE automation_rules (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  check_code VARCHAR(32) NOT NULL,
  threshold INT NOT NULL,
  severity_code VARCHAR(16) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_rule UNIQUE (tenant_id, check_code),
  CONSTRAINT chk_rule_threshold CHECK (threshold >= 0),
  CONSTRAINT fk_rule_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_rule_check FOREIGN KEY (check_code) REFERENCES check_definitions(code),
  CONSTRAINT fk_rule_severity FOREIGN KEY (severity_code) REFERENCES finding_severities(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE automation_exceptions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  check_code VARCHAR(32) NOT NULL,
  fingerprint VARCHAR(96) NOT NULL,
  title VARCHAR(255) NOT NULL,
  link VARCHAR(160) NULL,
  severity_code VARCHAR(16) NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'OPEN',
  first_seen_at DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NOT NULL,
  resolved_at DATETIME(3) NULL,
  resolved_by_name VARCHAR(160) NULL,
  resolution_note VARCHAR(255) NULL,
  CONSTRAINT uq_exception UNIQUE (tenant_id, fingerprint),
  CONSTRAINT chk_exception_status CHECK (status IN ('OPEN','CLEARED','DISMISSED')),
  CONSTRAINT fk_exception_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_exception_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE approval_rules (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  min_amount DECIMAL(19,4) NOT NULL,
  role_code VARCHAR(32) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_approval_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_approval_role FOREIGN KEY (role_code) REFERENCES roles(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE scheduled_jobs (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  interval_minutes INT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at DATETIME(3) NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO scheduled_jobs (code, label, interval_minutes) VALUES ('RUN_CHECKS','Run automation checks for every organisation',60);
-- @@
CREATE TABLE job_runs (
  id CHAR(36) PRIMARY KEY,
  job_code VARCHAR(32) NOT NULL,
  tenant_id CHAR(36) NULL,
  started_at DATETIME(3) NOT NULL,
  finished_at DATETIME(3) NULL,
  status VARCHAR(12) NOT NULL,
  summary VARCHAR(255) NULL,
  INDEX idx_job_runs (tenant_id, started_at),
  CONSTRAINT fk_job_run FOREIGN KEY (job_code) REFERENCES scheduled_jobs(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE notification_reads (
  user_id CHAR(36) NOT NULL,
  item_key VARCHAR(96) NOT NULL,
  read_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, item_key),
  CONSTRAINT fk_read_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('ai_max_tool_rounds','6','Tool rounds the copilot may take for one question'),
  ('ai_max_tokens','16000','Largest answer the copilot may generate in one round');
-- @@
INSERT INTO permissions (code, description) VALUES
  ('copilot.use','Ask the AI copilot, within the access the user already has'),
  ('automation.read','See exceptions, rules and job history'),('automation.manage','Maintain rules and resolve exceptions');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ADMIN','copilot.use'),('ADMIN','automation.read'),('ADMIN','automation.manage'),('CFO','copilot.use'),('CFO','automation.read'),('CFO','automation.manage'),
  ('CONTROLLER','copilot.use'),('CONTROLLER','automation.read'),('CONTROLLER','automation.manage'),('ACCOUNTANT','copilot.use'),('ACCOUNTANT','automation.read'),
  ('AUDITOR','copilot.use'),('AUDITOR','automation.read');
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/copilot','copilot'),('/api/automation','automation');
-- @@
UPDATE modules SET route = CONCAT('/copilot?persona=', SUBSTRING(code, 4)), permission_code = 'copilot.use' WHERE parent_code = 'copilot';
-- @@
UPDATE modules SET route = '/copilot', permission_code = 'copilot.use' WHERE code = 'ai-insights';
-- @@
UPDATE modules SET route = '/automation?view=exceptions', permission_code = 'automation.read' WHERE code = 'exceptions';
-- @@
UPDATE modules SET route = '/automation?view=rules', permission_code = 'automation.read' WHERE code IN ('rules','workflow');
-- @@
UPDATE modules SET route = '/automation?view=jobs', permission_code = 'automation.read' WHERE code IN ('jobs','automation-history');
-- @@
UPDATE modules SET route = '/automation?view=approvals', permission_code = 'automation.read' WHERE code = 'approval-flows';
-- @@
UPDATE modules SET route = '/notifications' WHERE code = 'notifications';
-- @@
UPDATE modules SET route = '/activity' WHERE code = 'recent-activity';
-- @@
UPDATE modules SET route = '/overview' WHERE code = 'accounting-overview';
-- @@
UPDATE modules SET route = '/analysis/overview', permission_code = 'reports.read' WHERE code = 'performance';
-- @@
INSERT INTO master_groups (code, label, sort_order) VALUES ('INTELLIGENCE','AI & automation',10);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('ai_providers','INTELLIGENCE','AI providers','Which provider and model answer. Keys stay in environment variables.','EDIT','adapter,api_key_env',1),
  ('ai_personas','INTELLIGENCE','AI personas','Copilot personas and their instructions.','FULL','',2),
  ('check_definitions','INTELLIGENCE','Automation checks','Wording and default thresholds of each check.','EDIT','',3),
  ('scheduled_jobs','INTELLIGENCE','Scheduled jobs','How often background jobs run.','EDIT','last_run_at',4);
