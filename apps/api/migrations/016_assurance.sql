-- Risk, audit, close and compliance. Measured, modelled and manual figures stay distinct, and the auditor records findings without touching financial records.

CREATE TABLE risk_categories (code VARCHAR(24) PRIMARY KEY, label VARCHAR(64) NOT NULL, sort_order INT NOT NULL) ENGINE=InnoDB;
-- @@
INSERT INTO risk_categories (code, label, sort_order) VALUES ('FINANCIAL','Financial',1),('CREDIT','Credit',2),('MARKET','Market',3),('LIQUIDITY','Liquidity',4),('OPERATIONAL','Operational',5),('COMPLIANCE','Compliance',6),('STRATEGIC','Strategic',7);
-- @@
CREATE TABLE risk_ratings (
  from_score INT PRIMARY KEY,
  to_score INT NOT NULL,
  label VARCHAR(32) NOT NULL,
  tone VARCHAR(16) NOT NULL,
  CONSTRAINT chk_rating_tone CHECK (tone IN ('positive','warning','negative'))
) ENGINE=InnoDB;
-- @@
INSERT INTO risk_ratings (from_score, to_score, label, tone) VALUES (1,5,'Low','positive'),(6,14,'Medium','warning'),(15,25,'High','negative');
-- @@
CREATE TABLE risks (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  title VARCHAR(160) NOT NULL,
  category_code VARCHAR(24) NOT NULL,
  likelihood TINYINT NOT NULL,
  impact TINYINT NOT NULL,
  owner_name VARCHAR(160) NULL,
  mitigation VARCHAR(1000) NULL,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_risk_code UNIQUE (entity_id, code),
  CONSTRAINT chk_risk_scale CHECK (likelihood BETWEEN 1 AND 5 AND impact BETWEEN 1 AND 5),
  CONSTRAINT fk_risk_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_risk_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_risk_category FOREIGN KEY (category_code) REFERENCES risk_categories(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE operational_events (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  occurred_on DATE NOT NULL,
  estimated_loss DECIMAL(19,4) NULL,
  action_taken VARCHAR(1000) NULL,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_event_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_event_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE ecl_rates (
  entity_id CHAR(36) NOT NULL,
  bucket_order INT NOT NULL,
  rate_percent DECIMAL(9,4) NOT NULL,
  updated_by CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (entity_id, bucket_order),
  CONSTRAINT chk_ecl_rate CHECK (rate_percent BETWEEN 0 AND 100),
  CONSTRAINT fk_ecl_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_ecl_bucket FOREIGN KEY (bucket_order) REFERENCES aging_buckets(sort_order)
) ENGINE=InnoDB;
-- @@
CREATE TABLE ecl_runs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  as_of DATE NOT NULL,
  required DECIMAL(19,4) NOT NULL,
  existing DECIMAL(19,4) NOT NULL,
  adjustment DECIMAL(19,4) NOT NULL,
  detail LONGTEXT NOT NULL,
  journal_id CHAR(36) NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'SUBMITTED',
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_ecl_status CHECK (status IN ('SUBMITTED','POSTED','REJECTED','VOID')),
  CONSTRAINT fk_ecl_run_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_ecl_run_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag) VALUES
  ('STANDARD','1190','Allowance for expected credit losses','RECEIVABLES','OPERATING'),
  ('STANDARD','6950','Expected credit loss expense','OPEX','NON_CASH');
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.subtype, x.cash_flow_tag, UTC_TIMESTAMP(3)
  FROM tenants t JOIN account_templates x ON x.template_code = 'STANDARD' AND x.code IN ('1190','6950')
  WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND a.code = x.code);
-- @@
INSERT INTO control_account_roles (code, label, default_account_code, subledger_only) VALUES
  ('ECL_ALLOWANCE','Allowance for expected credit losses','1190',TRUE),('ECL_EXPENSE','Expected credit loss expense','6950',FALSE);
-- @@
INSERT INTO control_accounts (tenant_id, role_code, account_id)
  SELECT a.tenant_id, r.code, a.id FROM control_account_roles r JOIN accounts a ON a.code = r.default_account_code WHERE r.code IN ('ECL_ALLOWANCE','ECL_EXPENSE');
-- @@
CREATE TABLE close_task_templates (
  code VARCHAR(32) PRIMARY KEY,
  title VARCHAR(160) NOT NULL,
  area VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO close_task_templates (code, title, area, sort_order) VALUES
  ('BANK','Reconcile every bank account','Cash',1),('AR','Tie receivables to the control account','Receivables',2),('AP','Tie payables to the control account','Payables',3),
  ('INVENTORY','Tie stock valuation to the ledger','Inventory',4),('ASSETS','Run depreciation and tie the register','Fixed assets',5),('ACCRUALS','Post accruals and prepayments','Accruals',6),
  ('TAX','Reconcile the tax accounts','Tax',7),('INTERCOMPANY','Agree intercompany balances','Group',8),('REVIEW','Review the financial statements','Reporting',9);
-- @@
CREATE TABLE close_tasks (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  template_code VARCHAR(32) NOT NULL,
  evidence_reference VARCHAR(255) NULL,
  prepared_by CHAR(36) NULL,
  prepared_at DATETIME(3) NULL,
  reviewed_by CHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  CONSTRAINT uq_close_task UNIQUE (period_id, template_code),
  CONSTRAINT chk_close_reviewer CHECK (reviewed_by IS NULL OR reviewed_by <> prepared_by),
  CONSTRAINT fk_close_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_close_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_close_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  CONSTRAINT fk_close_template FOREIGN KEY (template_code) REFERENCES close_task_templates(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE account_substantiations (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  supported_balance DECIMAL(19,4) NOT NULL,
  evidence_reference VARCHAR(255) NOT NULL,
  prepared_by CHAR(36) NOT NULL,
  prepared_at DATETIME(3) NOT NULL,
  reviewed_by CHAR(36) NULL,
  reviewed_at DATETIME(3) NULL,
  CONSTRAINT uq_substantiation UNIQUE (period_id, account_id),
  CONSTRAINT chk_substantiation_reviewer CHECK (reviewed_by IS NULL OR reviewed_by <> prepared_by),
  CONSTRAINT fk_subst_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_subst_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  CONSTRAINT fk_subst_account FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE audit_engagement_types (code VARCHAR(24) PRIMARY KEY, label VARCHAR(64) NOT NULL, sort_order INT NOT NULL) ENGINE=InnoDB;
-- @@
INSERT INTO audit_engagement_types (code, label, sort_order) VALUES ('INTERNAL','Internal audit',1),('EXTERNAL','External audit',2),('STATUTORY','Statutory audit',3);
-- @@
CREATE TABLE finding_severities (code VARCHAR(16) PRIMARY KEY, label VARCHAR(48) NOT NULL, tone VARCHAR(16) NOT NULL, sort_order INT NOT NULL) ENGINE=InnoDB;
-- @@
INSERT INTO finding_severities (code, label, tone, sort_order) VALUES ('LOW','Low','positive',1),('MEDIUM','Medium','warning',2),('HIGH','High','negative',3);
-- @@
CREATE TABLE audit_engagements (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  type_code VARCHAR(24) NOT NULL,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  lead_name VARCHAR(160) NULL,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_engagement_code UNIQUE (entity_id, code),
  CONSTRAINT fk_engagement_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_engagement_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_engagement_type FOREIGN KEY (type_code) REFERENCES audit_engagement_types(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE audit_samples (
  id CHAR(36) PRIMARY KEY,
  engagement_id CHAR(36) NOT NULL,
  seed VARCHAR(64) NOT NULL,
  method VARCHAR(96) NOT NULL,
  population_size INT NOT NULL,
  journal_ids LONGTEXT NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_sample_engagement FOREIGN KEY (engagement_id) REFERENCES audit_engagements(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE audit_findings (
  id CHAR(36) PRIMARY KEY,
  engagement_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  detail VARCHAR(2000) NOT NULL,
  severity_code VARCHAR(16) NOT NULL,
  corrective_action VARCHAR(1000) NULL,
  action_owner VARCHAR(160) NULL,
  due_on DATE NULL,
  closed_at DATETIME(3) NULL,
  closed_by CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_finding_engagement FOREIGN KEY (engagement_id) REFERENCES audit_engagements(id),
  CONSTRAINT fk_finding_severity FOREIGN KEY (severity_code) REFERENCES finding_severities(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE audit_workpapers (
  id CHAR(36) PRIMARY KEY,
  engagement_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  evidence_reference VARCHAR(255) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_workpaper_engagement FOREIGN KEY (engagement_id) REFERENCES audit_engagements(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE compliance_obligations (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  jurisdiction_code CHAR(2) NOT NULL,
  authority VARCHAR(160) NULL,
  is_regulatory_report BOOLEAN NOT NULL DEFAULT FALSE,
  frequency_code VARCHAR(16) NOT NULL,
  next_due_on DATE NOT NULL,
  owner_name VARCHAR(160) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_obligation_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_obligation_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_obligation_jurisdiction FOREIGN KEY (jurisdiction_code) REFERENCES jurisdictions(code),
  CONSTRAINT fk_obligation_frequency FOREIGN KEY (frequency_code) REFERENCES payment_frequencies(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE compliance_completions (
  id CHAR(36) PRIMARY KEY,
  obligation_id CHAR(36) NOT NULL,
  due_on DATE NOT NULL,
  completed_on DATE NOT NULL,
  evidence_reference VARCHAR(255) NOT NULL,
  completed_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_completion_obligation FOREIGN KEY (obligation_id) REFERENCES compliance_obligations(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE journal_templates (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  narration VARCHAR(255) NOT NULL,
  frequency_code VARCHAR(16) NOT NULL,
  next_run_on DATE NOT NULL,
  ends_on DATE NULL,
  lines_json LONGTEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_journal_template UNIQUE (entity_id, name),
  CONSTRAINT fk_template_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_template_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_template_frequency FOREIGN KEY (frequency_code) REFERENCES payment_frequencies(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO model_kinds (code, label, description, engine_code, is_valuation, fields_json, sort_order) VALUES
('value-at-risk','Value at risk','Historical and parametric value at risk from returns you enter. No market data feed is connected.','VAR',0,'[
 {"key":"returns","label":"Period returns %","type":"series"},{"key":"position_value","label":"Position value","type":"amount"},
 {"key":"confidence","label":"Confidence %","type":"choice","options":[{"value":"90","label":"90"},{"value":"95","label":"95"},{"value":"99","label":"99"}]}]',14);
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES ('credit_concentration_top','5','Largest customers counted in the concentration measure');
-- @@
INSERT INTO permissions (code, description) VALUES
  ('risk.read','See risks and credit exposure'),('risk.manage','Maintain the risk register, loss rates and allowance runs'),
  ('assurance.read','See audit engagements, close and compliance records'),('audit.record','Record samples, findings and workpapers'),
  ('close.manage','Prepare and review close tasks and substantiation'),('compliance.manage','Maintain obligations and recurring journals');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ADMIN','risk.read'),('ADMIN','assurance.read'),('ADMIN','compliance.manage'),
  ('CFO','risk.read'),('CFO','risk.manage'),('CFO','assurance.read'),('CFO','close.manage'),
  ('CONTROLLER','risk.read'),('CONTROLLER','risk.manage'),('CONTROLLER','assurance.read'),('CONTROLLER','close.manage'),('CONTROLLER','compliance.manage'),
  ('ACCOUNTANT','risk.read'),('ACCOUNTANT','assurance.read'),('ACCOUNTANT','close.manage'),('ACCOUNTANT','compliance.manage'),
  ('AUDITOR','risk.read'),('AUDITOR','assurance.read'),('AUDITOR','audit.record');
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/risk','risk'),('/api/assurance','risk');
-- @@
UPDATE modules SET route = '/risk', permission_code = 'risk.read' WHERE code = 'financial-risk';
-- @@
UPDATE modules SET route = '/risk/credit', permission_code = 'risk.read' WHERE code = 'credit-risk';
-- @@
UPDATE modules SET route = '/corporate/value-at-risk', permission_code = 'corporate.read' WHERE code = 'market-risk';
-- @@
UPDATE modules SET route = '/risk/operational', permission_code = 'risk.read' WHERE code = 'operational-risk';
-- @@
UPDATE modules SET route = '/compliance', permission_code = 'assurance.read' WHERE code = 'compliance';
-- @@
UPDATE modules SET route = '/compliance?view=regulatory', permission_code = 'assurance.read' WHERE code = 'regulatory';
-- @@
UPDATE modules SET route = '/audit', permission_code = 'assurance.read' WHERE code = 'audit-mgmt';
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order) VALUES
  ('close-checklist','risk','Close Checklist','/audit/close','assurance.read',90),('recurring-journals','risk','Recurring Journals','/audit/recurring','assurance.read',91);
-- @@
INSERT INTO master_groups (code, label, sort_order) VALUES ('ASSURANCE','Risk, audit & compliance',9);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('risk_categories','ASSURANCE','Risk categories','Groups of the risk register.','FULL','',1),
  ('risk_ratings','ASSURANCE','Risk ratings','Which likelihood-by-impact scores count as low, medium or high.','FULL','',2),
  ('close_task_templates','ASSURANCE','Close checklist','Tasks created for every period close.','FULL','',3),
  ('audit_engagement_types','ASSURANCE','Engagement types','Kinds of audit.','FULL','',4),
  ('finding_severities','ASSURANCE','Finding severities','Grades of an audit finding.','FULL','',5);
