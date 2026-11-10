-- Platform: security, administration, subscriptions, report builder and the platform operator.
-- Depends only on 001-005. Applies to a database that already holds tenants.

CREATE TABLE user_mfa (
  user_id CHAR(36) PRIMARY KEY,
  secret_enc VARCHAR(255) NOT NULL,
  confirmed_at DATETIME(3) NULL,
  last_step BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_mfa_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE user_recovery_codes (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  used_at DATETIME(3) NULL,
  CONSTRAINT uq_recovery UNIQUE (user_id, code_hash),
  CONSTRAINT fk_recovery_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE login_failures (
  login_key VARCHAR(190) PRIMARY KEY,
  failures INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE mfa_challenges (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NULL,
  attempts INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_challenge_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE user_sessions (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  CONSTRAINT fk_session_user FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_session_user (user_id, revoked_at, expires_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE user_security (
  user_id CHAR(36) PRIMARY KEY,
  sessions_valid_after DATETIME(3) NOT NULL,
  CONSTRAINT fk_security_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE oidc_providers (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(96) NOT NULL,
  issuer VARCHAR(190) NOT NULL,
  client_id VARCHAR(190) NOT NULL,
  client_secret_enc VARCHAR(512) NOT NULL,
  email_domain VARCHAR(190) NOT NULL,
  scopes VARCHAR(190) NOT NULL DEFAULT 'openid email profile',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_oidc_domain UNIQUE (email_domain),
  CONSTRAINT fk_oidc_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  INDEX idx_oidc_tenant (tenant_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE oidc_flows (
  state_hash CHAR(64) PRIMARY KEY,
  provider_id CHAR(36) NOT NULL,
  nonce VARCHAR(96) NOT NULL,
  code_verifier VARCHAR(128) NOT NULL,
  browser_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NULL,
  CONSTRAINT fk_flow_provider FOREIGN KEY (provider_id) REFERENCES oidc_providers(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE user_identities (
  provider_id CHAR(36) NOT NULL,
  subject VARCHAR(190) NOT NULL,
  user_id CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (provider_id, subject),
  CONSTRAINT fk_identity_provider FOREIGN KEY (provider_id) REFERENCES oidc_providers(id),
  CONSTRAINT fk_identity_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE invitations (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  email VARCHAR(190) NOT NULL,
  name VARCHAR(160) NOT NULL,
  roles VARCHAR(500) NOT NULL,
  all_entities BOOLEAN NOT NULL DEFAULT TRUE,
  entity_ids TEXT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL,
  accepted_at DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  accepted_user_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_invitation_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  INDEX idx_invitation_tenant (tenant_id, created_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE organisation_settings (
  tenant_id CHAR(36) PRIMARY KEY,
  legal_name VARCHAR(160) NULL,
  registration_number VARCHAR(64) NULL,
  address VARCHAR(500) NULL,
  contact_email VARCHAR(190) NULL,
  default_locale VARCHAR(16) NOT NULL DEFAULT 'en',
  default_time_zone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  mfa_required BOOLEAN NOT NULL DEFAULT FALSE,
  billing_country CHAR(2) NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_org_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE import_kinds (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  columns_spec VARCHAR(255) NOT NULL,
  needs_entity BOOLEAN NOT NULL DEFAULT FALSE,
  posts_journal BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO import_kinds (code, label, columns_spec, needs_entity, posts_journal, sort_order) VALUES
  ('ACCOUNTS','Chart of accounts','code,name,subtype',0,0,1),
  ('CUSTOMERS','Customers','code,name,currency,email,tax_id,payment_terms_days',0,0,2),
  ('VENDORS','Vendors','code,name,currency,email,tax_id,payment_terms_days',0,0,3),
  ('OPENING_BALANCES','Opening balances','date,account_code,debit,credit,description',1,1,4),
  ('JOURNALS','Journals','journal_ref,date,narration,account_code,debit,credit,description',1,1,5);
-- @@
CREATE TABLE import_batches (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NULL,
  kind VARCHAR(24) NOT NULL,
  file_name VARCHAR(190) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'VALIDATED',
  row_count INT NOT NULL DEFAULT 0,
  error_count INT NOT NULL DEFAULT 0,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  committed_at DATETIME(3) NULL,
  CONSTRAINT chk_import_status CHECK (status IN ('VALIDATED','FAILED','COMMITTED','SUBMITTED','POSTED','REJECTED','REVERSED')),
  CONSTRAINT fk_batch_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_batch_kind FOREIGN KEY (kind) REFERENCES import_kinds(code),
  INDEX idx_batch_tenant (tenant_id, created_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE import_rows (
  batch_id CHAR(36) NOT NULL,
  row_no INT NOT NULL,
  data TEXT NOT NULL,
  errors TEXT NULL,
  PRIMARY KEY (batch_id, row_no),
  CONSTRAINT fk_row_batch FOREIGN KEY (batch_id) REFERENCES import_batches(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE import_journals (
  journal_id CHAR(36) PRIMARY KEY,
  batch_id CHAR(36) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED',
  CONSTRAINT chk_import_journal CHECK (status IN ('SUBMITTED','POSTED','REJECTED','REVERSED')),
  CONSTRAINT fk_ij_batch FOREIGN KEY (batch_id) REFERENCES import_batches(id),
  INDEX idx_ij_batch (batch_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tenant_standards (
  tenant_id CHAR(36) NOT NULL,
  standard_code VARCHAR(16) NOT NULL,
  PRIMARY KEY (tenant_id, standard_code),
  CONSTRAINT fk_ts_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_ts_standard FOREIGN KEY (standard_code) REFERENCES accounting_standards(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tenant_jurisdictions (
  tenant_id CHAR(36) NOT NULL,
  jurisdiction_code CHAR(2) NOT NULL,
  PRIMARY KEY (tenant_id, jurisdiction_code),
  CONSTRAINT fk_tj_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_tj_jurisdiction FOREIGN KEY (jurisdiction_code) REFERENCES jurisdictions(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE formula_versions (
  formula_key VARCHAR(32) NOT NULL,
  version INT NOT NULL,
  label VARCHAR(64) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  formula VARCHAR(160) NOT NULL,
  lower_is_better BOOLEAN NOT NULL DEFAULT FALSE,
  effective_from DATETIME(3) NOT NULL,
  PRIMARY KEY (formula_key, version)
) ENGINE=InnoDB;
-- @@
INSERT INTO formula_versions (formula_key, version, label, kind, formula, lower_is_better, effective_from)
SELECT kpi_key, 1, label, kind, formula, lower_is_better, UTC_TIMESTAMP(3) FROM kpi_definitions;
-- @@
CREATE TRIGGER formula_versions_no_update BEFORE UPDATE ON formula_versions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'formula versions are immutable';
-- @@
CREATE TRIGGER formula_versions_no_delete BEFORE DELETE ON formula_versions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'formula versions are immutable';
-- @@
CREATE TRIGGER kpi_definitions_version_insert AFTER INSERT ON kpi_definitions FOR EACH ROW
  INSERT INTO formula_versions (formula_key, version, label, kind, formula, lower_is_better, effective_from)
  VALUES (NEW.kpi_key, 1, NEW.label, NEW.kind, NEW.formula, NEW.lower_is_better, UTC_TIMESTAMP(3));
-- @@
CREATE TRIGGER kpi_definitions_version_update AFTER UPDATE ON kpi_definitions FOR EACH ROW
BEGIN
  IF NEW.formula <> OLD.formula OR NEW.label <> OLD.label OR NEW.kind <> OLD.kind OR NEW.lower_is_better <> OLD.lower_is_better THEN
    INSERT INTO formula_versions (formula_key, version, label, kind, formula, lower_is_better, effective_from)
    SELECT NEW.kpi_key, COALESCE(MAX(version), 0) + 1, NEW.label, NEW.kind, NEW.formula, NEW.lower_is_better, UTC_TIMESTAMP(3)
    FROM formula_versions WHERE formula_key = NEW.kpi_key;
  END IF;
END;
-- @@
CREATE TABLE integration_catalog (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  category VARCHAR(48) NOT NULL,
  description VARCHAR(255) NOT NULL,
  detector VARCHAR(24) NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO integration_catalog (code, label, category, description, detector, sort_order) VALUES
  ('calc-engine','Calculation engine','Core','Decimal engine that produces every financial figure.','calc',1),
  ('oidc','OIDC single sign-on','Identity','Sign-in through your identity provider.','oidc',2),
  ('saml','SAML single sign-on','Identity','Not built. Use OIDC.',NULL,3),
  ('email','Outbound email','Messaging','Not connected: invitation links are shown on screen and reports are not sent.',NULL,4),
  ('bank-feeds','Bank feeds','Banking','Not connected: statements are imported from CSV.',NULL,5),
  ('payments','Subscription payments','Billing','Hosted checkout through the gateways the platform operator has enabled.','payments',6),
  ('e-invoicing','Tax e-invoicing','Tax','Not connected: nothing is submitted to any tax authority.',NULL,7),
  ('object-storage','Object storage','Infrastructure','Not connected.',NULL,8),
  ('ocr','Document OCR','Documents','Not connected.',NULL,9);
-- @@
CREATE TABLE plans (
  code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  price DECIMAL(19,4) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL,
  billing_period VARCHAR(16) NOT NULL DEFAULT 'MONTHLY',
  is_sample_price BOOLEAN NOT NULL DEFAULT TRUE,
  trial_days INT NOT NULL DEFAULT 0,
  max_users INT NULL,
  max_entities INT NULL,
  max_monthly_journals INT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL,
  CONSTRAINT chk_plan_period CHECK (billing_period IN ('MONTHLY','QUARTERLY','ANNUAL')),
  CONSTRAINT chk_plan_price CHECK (price >= 0)
) ENGINE=InnoDB;
-- @@
INSERT INTO plans (code, name, description, price, currency, billing_period, is_sample_price, trial_days, max_users, max_entities, max_monthly_journals, is_default, sort_order) VALUES
  ('TRIAL','Trial','Sample pricing. Evaluate the product with a small team.','0.0000','USD','MONTHLY',1,30,25,5,1000,1,1),
  ('GROWTH','Growth','Sample pricing. For a finance team running several entities.','99.0000','USD','MONTHLY',1,0,50,10,10000,0,2),
  ('ENTERPRISE','Enterprise','Sample pricing. No set limits.','499.0000','USD','MONTHLY',1,0,NULL,NULL,NULL,0,3);
-- @@
CREATE TABLE plan_modules (
  plan_code VARCHAR(32) NOT NULL,
  module_code VARCHAR(48) NOT NULL,
  PRIMARY KEY (plan_code, module_code),
  CONSTRAINT fk_pm_plan FOREIGN KEY (plan_code) REFERENCES plans(code),
  CONSTRAINT fk_pm_module FOREIGN KEY (module_code) REFERENCES modules(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO plan_modules (plan_code, module_code)
SELECT p.code, m.code FROM plans p JOIN modules m ON m.parent_code IS NULL
WHERE p.code IN ('GROWTH','ENTERPRISE') OR m.code IN ('workspace','accounts');
-- @@
CREATE TABLE tenant_subscriptions (
  tenant_id CHAR(36) PRIMARY KEY,
  plan_code VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'TRIAL',
  trial_ends_on DATE NULL,
  renews_on DATE NULL,
  grace_ends_on DATE NULL,
  gateway_code VARCHAR(32) NULL,
  provider_subscription_ref VARCHAR(96) NULL,
  provider_customer_ref VARCHAR(96) NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_subscription_status CHECK (status IN ('TRIAL','ACTIVE','PAST_DUE','CANCELLED')),
  CONSTRAINT fk_subscription_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_subscription_plan FOREIGN KEY (plan_code) REFERENCES plans(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO tenant_subscriptions (tenant_id, plan_code, status, trial_ends_on, updated_at)
SELECT t.id, p.code, 'TRIAL', DATE_ADD(UTC_DATE(), INTERVAL p.trial_days DAY), UTC_TIMESTAMP(3)
FROM tenants t JOIN plans p ON p.is_default = 1;
-- @@
INSERT INTO organisation_settings (tenant_id, legal_name, updated_at)
SELECT id, name, UTC_TIMESTAMP(3) FROM tenants;
-- @@
CREATE TABLE tenant_status (
  tenant_id CHAR(36) PRIMARY KEY,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
  reason VARCHAR(255) NULL,
  changed_by CHAR(36) NULL,
  changed_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_tenant_status CHECK (status IN ('ACTIVE','SUSPENDED')),
  CONSTRAINT fk_status_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO tenant_status (tenant_id, status, changed_at)
SELECT id, 'ACTIVE', UTC_TIMESTAMP(3) FROM tenants;
-- @@
CREATE TABLE plan_change_requests (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  from_plan VARCHAR(32) NOT NULL,
  to_plan VARCHAR(32) NOT NULL,
  note VARCHAR(255) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  requested_by CHAR(36) NOT NULL,
  requested_at DATETIME(3) NOT NULL,
  decided_by CHAR(36) NULL,
  decided_at DATETIME(3) NULL,
  decision_note VARCHAR(255) NULL,
  CONSTRAINT chk_change_status CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  CONSTRAINT fk_change_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_change_plan FOREIGN KEY (to_plan) REFERENCES plans(code),
  INDEX idx_change_status (status, requested_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE subscription_invoices (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  number VARCHAR(32) NOT NULL UNIQUE,
  plan_code VARCHAR(32) NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  subtotal DECIMAL(19,4) NOT NULL,
  tax_label VARCHAR(64) NULL,
  tax_rate DECIMAL(7,4) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ISSUED',
  issued_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_invoice_status CHECK (status IN ('ISSUED','PAID','VOID')),
  CONSTRAINT fk_invoice_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  INDEX idx_invoice_tenant (tenant_id, issued_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE platform_sequences (
  sequence_key VARCHAR(32) PRIMARY KEY,
  next_value BIGINT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO platform_sequences (sequence_key, next_value) VALUES ('SUBSCRIPTION_INVOICE', 1);
-- @@
CREATE TABLE invoice_tax_rules (
  id CHAR(36) PRIMARY KEY,
  country_code CHAR(2) NULL,
  label VARCHAR(64) NOT NULL,
  rate_percent DECIMAL(7,4) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_tax_rule_country UNIQUE (country_code),
  CONSTRAINT chk_tax_rule_rate CHECK (rate_percent >= 0)
) ENGINE=InnoDB;
-- @@
CREATE TABLE payment_gateways (
  code VARCHAR(32) PRIMARY KEY,
  display_name VARCHAR(96) NOT NULL,
  adapter VARCHAR(32) NOT NULL,
  mode VARCHAR(8) NOT NULL DEFAULT 'TEST',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL,
  CONSTRAINT chk_gateway_mode CHECK (mode IN ('TEST','LIVE'))
) ENGINE=InnoDB;
-- @@
INSERT INTO payment_gateways (code, display_name, adapter, mode, is_enabled, is_default, sort_order) VALUES
  ('stripe','Stripe','stripe','TEST',1,1,1),
  ('razorpay','Razorpay','razorpay','TEST',1,0,2);
-- @@
CREATE TABLE gateway_currencies (
  gateway_code VARCHAR(32) NOT NULL,
  currency CHAR(3) NOT NULL,
  PRIMARY KEY (gateway_code, currency),
  CONSTRAINT fk_gc_gateway FOREIGN KEY (gateway_code) REFERENCES payment_gateways(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO gateway_currencies (gateway_code, currency) VALUES
  ('stripe','USD'),('stripe','EUR'),('stripe','GBP'),('razorpay','INR'),('razorpay','USD');
-- @@
CREATE TABLE gateway_country_defaults (
  country_code CHAR(2) PRIMARY KEY,
  gateway_code VARCHAR(32) NOT NULL,
  CONSTRAINT fk_gcd_gateway FOREIGN KEY (gateway_code) REFERENCES payment_gateways(code)
) ENGINE=InnoDB;
-- @@
INSERT INTO gateway_country_defaults (country_code, gateway_code) VALUES ('IN','razorpay');
-- @@
CREATE TABLE payment_checkouts (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  plan_code VARCHAR(32) NOT NULL,
  gateway_code VARCHAR(32) NOT NULL,
  mode VARCHAR(8) NOT NULL,
  provider_ref VARCHAR(96) NULL,
  subtotal DECIMAL(19,4) NOT NULL,
  tax_label VARCHAR(64) NULL,
  tax_rate DECIMAL(7,4) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  amount DECIMAL(19,4) NOT NULL,
  amount_minor VARCHAR(24) NOT NULL,
  currency CHAR(3) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'CREATED',
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  completed_at DATETIME(3) NULL,
  CONSTRAINT chk_checkout_status CHECK (status IN ('CREATED','COMPLETED','FAILED','CANCELLED')),
  CONSTRAINT fk_checkout_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  INDEX idx_checkout_tenant (tenant_id, created_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE payment_events (
  gateway_code VARCHAR(32) NOT NULL,
  event_id VARCHAR(128) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  outcome VARCHAR(32) NOT NULL,
  tenant_id CHAR(36) NULL,
  received_at DATETIME(3) NOT NULL,
  PRIMARY KEY (gateway_code, event_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE subscription_payments (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  invoice_id CHAR(36) NULL,
  method VARCHAR(8) NOT NULL,
  gateway_code VARCHAR(32) NULL,
  mode VARCHAR(8) NULL,
  provider_ref VARCHAR(96) NULL,
  amount DECIMAL(19,4) NOT NULL,
  currency CHAR(3) NOT NULL,
  status VARCHAR(16) NOT NULL,
  reference VARCHAR(96) NULL,
  recorded_by CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_payment_method CHECK (method IN ('GATEWAY','MANUAL')),
  CONSTRAINT chk_payment_status CHECK (status IN ('SUCCEEDED','FAILED')),
  CONSTRAINT fk_payment_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_payment_invoice FOREIGN KEY (invoice_id) REFERENCES subscription_invoices(id),
  INDEX idx_payment_tenant (tenant_id, created_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE status_labels (
  domain VARCHAR(24) NOT NULL,
  code VARCHAR(24) NOT NULL,
  label VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  PRIMARY KEY (domain, code)
) ENGINE=InnoDB;
-- @@
INSERT INTO status_labels (domain, code, label, description) VALUES
  ('SUBSCRIPTION','TRIAL','Trial','Evaluating the product.'),
  ('SUBSCRIPTION','ACTIVE','Active','The subscription is paid up.'),
  ('SUBSCRIPTION','PAST_DUE','Past due','A payment failed. Limits apply when the grace period ends.'),
  ('SUBSCRIPTION','CANCELLED','Cancelled','The subscription has ended.'),
  ('TENANT','ACTIVE','Active','Users can sign in.'),
  ('TENANT','SUSPENDED','Suspended','Nobody in this organisation can sign in.'),
  ('INVOICE','ISSUED','Issued','Awaiting payment.'),
  ('INVOICE','PAID','Paid','A payment has been recorded.'),
  ('INVOICE','VOID','Void','Cancelled.'),
  ('PAYMENT','SUCCEEDED','Succeeded','The payment was taken or recorded.'),
  ('PAYMENT','FAILED','Failed','The payment did not go through.'),
  ('PAYMENT_METHOD','GATEWAY','Payment gateway','Confirmed by a verified gateway webhook.'),
  ('PAYMENT_METHOD','MANUAL','Recorded manually','Entered by a platform operator. No money moved through this system.'),
  ('CHANGE_REQUEST','PENDING','Pending','Waiting for the platform operator.'),
  ('CHANGE_REQUEST','APPROVED','Approved','The plan was changed.'),
  ('CHANGE_REQUEST','REJECTED','Rejected','The request was declined.'),
  ('CHANGE_REQUEST','CANCELLED','Cancelled','Withdrawn.');
-- @@
CREATE TABLE report_sources (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  columns_spec VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO report_sources (code, label, columns_spec, sort_order) VALUES
  ('TRIAL_BALANCE','Trial balance','code,name,type,closing_debit,closing_credit',1),
  ('INCOME_STATEMENT','Income statement','label,current,comparative',2),
  ('BALANCE_SHEET','Balance sheet','label,current,comparative',3);
-- @@
CREATE TABLE report_definitions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  source_code VARCHAR(32) NOT NULL,
  columns_json VARCHAR(1000) NOT NULL,
  filter_text VARCHAR(96) NULL,
  is_template BOOLEAN NOT NULL DEFAULT FALSE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_report_name UNIQUE (tenant_id, name),
  CONSTRAINT fk_definition_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_definition_source FOREIGN KEY (source_code) REFERENCES report_sources(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE report_packs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  finalised_at DATETIME(3) NULL,
  CONSTRAINT chk_pack_status CHECK (status IN ('DRAFT','FINAL')),
  CONSTRAINT fk_pack_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_pack_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  INDEX idx_pack_entity (tenant_id, entity_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE report_pack_sections (
  id CHAR(36) PRIMARY KEY,
  pack_id CHAR(36) NOT NULL,
  sort_order INT NOT NULL,
  source_code VARCHAR(32) NOT NULL,
  commentary TEXT NULL,
  CONSTRAINT fk_section_pack FOREIGN KEY (pack_id) REFERENCES report_packs(id),
  CONSTRAINT fk_section_source FOREIGN KEY (source_code) REFERENCES report_sources(code)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER report_pack_sections_guard_update BEFORE UPDATE ON report_pack_sections FOR EACH ROW
BEGIN
  IF (SELECT status FROM report_packs WHERE id = OLD.pack_id) = 'FINAL' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a final report pack cannot change';
  END IF;
END;
-- @@
CREATE TABLE report_schedule_frequencies (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO report_schedule_frequencies (code, label, sort_order) VALUES
  ('MONTHLY','Monthly',1),('QUARTERLY','Quarterly',2),('ANNUAL','Annually',3);
-- @@
CREATE TABLE report_schedules (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  definition_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  frequency_code VARCHAR(16) NOT NULL,
  recipients VARCHAR(500) NOT NULL,
  next_run_on DATE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_schedule_definition FOREIGN KEY (definition_id) REFERENCES report_definitions(id),
  CONSTRAINT fk_schedule_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_schedule_frequency FOREIGN KEY (frequency_code) REFERENCES report_schedule_frequencies(code),
  INDEX idx_schedule_tenant (tenant_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE notification_topics (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  default_on BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO notification_topics (code, label, description, default_on, sort_order) VALUES
  ('approvals','Approvals waiting for me','Journals and documents that need my approval.',1,1),
  ('rejections','Rejected work','When something I prepared is returned.',1,2),
  ('close','Period close','Close reminders for my entities.',0,3),
  ('security','Security events','New sign-ins and changes to my password or two-step verification.',1,4);
-- @@
CREATE TABLE user_notification_prefs (
  user_id CHAR(36) NOT NULL,
  topic_code VARCHAR(32) NOT NULL,
  enabled BOOLEAN NOT NULL,
  PRIMARY KEY (user_id, topic_code),
  CONSTRAINT fk_pref_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_pref_topic FOREIGN KEY (topic_code) REFERENCES notification_topics(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE platform_operators (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  totp_secret_enc VARCHAR(255) NOT NULL,
  totp_last_step BIGINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE operator_sessions (
  id CHAR(36) PRIMARY KEY,
  operator_id CHAR(36) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_opsession_operator FOREIGN KEY (operator_id) REFERENCES platform_operators(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE platform_audit_log (
  seq BIGINT PRIMARY KEY AUTO_INCREMENT,
  operator_id CHAR(36) NULL,
  operator_name VARCHAR(160) NOT NULL,
  action VARCHAR(64) NOT NULL,
  subject_type VARCHAR(32) NOT NULL,
  subject_id VARCHAR(64) NOT NULL,
  detail TEXT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_platform_audit_subject (subject_type, subject_id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER platform_audit_no_update BEFORE UPDATE ON platform_audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'platform_audit_log is append-only';
-- @@
CREATE TRIGGER platform_audit_no_delete BEFORE DELETE ON platform_audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'platform_audit_log is append-only';
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('invitation_ttl_hours','72','How long an invitation link stays valid'),
  ('mfa_challenge_minutes','5','Time allowed to enter a two-step code after the password'),
  ('oidc_flow_minutes','10','Time allowed to return from the identity provider'),
  ('operator_session_hours','2','Length of a platform operator session'),
  ('payment_grace_days','7','Days after a failed payment before limits apply'),
  ('invoice_number_prefix','SUB','Prefix of subscription invoice numbers'),
  ('invoice_number_padding','6','Digits in a subscription invoice number'),
  ('plan_warn_percent','80','Usage percentage at which a limit shows a warning'),
  ('webhook_tolerance_seconds','300','Age at which a timestamped webhook signature is refused'),
  ('mfa_max_attempts','5','Wrong codes allowed on one two-step sign-in'),
  ('mfa_recovery_codes','10','Recovery codes issued at a time'),
  ('import_max_rows','20000','Most rows accepted in one import file');
-- @@
INSERT INTO permissions (code, description) VALUES
  ('org.manage','Change organisation settings and single sign-on'),
  ('imports.manage','Import master data, opening balances and journals'),
  ('standards.manage','Choose the standards and jurisdictions the organisation uses'),
  ('integrations.read','See which integrations are connected'),
  ('formulas.read','Read KPI and ratio definitions'),
  ('billing.manage','See the subscription and request plan changes'),
  ('reports.build','Create report definitions, packs and schedules');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ADMIN','org.manage'),('ADMIN','imports.manage'),('ADMIN','standards.manage'),('ADMIN','integrations.read'),
  ('ADMIN','formulas.read'),('ADMIN','billing.manage'),('ADMIN','reports.build'),
  ('CONTROLLER','imports.manage'),('CONTROLLER','formulas.read'),('CONTROLLER','reports.build'),
  ('CFO','formulas.read'),('CFO','reports.build'),('ACCOUNTANT','formulas.read'),('ACCOUNTANT','reports.build'),
  ('AUDITOR','formulas.read');
-- @@
UPDATE modules SET route = '/admin/organisation', permission_code = 'org.manage' WHERE code = 'org-settings';
-- @@
UPDATE modules SET route = '/admin/imports', permission_code = 'imports.manage' WHERE code = 'data-imports';
-- @@
UPDATE modules SET route = '/admin/integrations', permission_code = 'integrations.read' WHERE code = 'integrations';
-- @@
UPDATE modules SET route = '/admin/standards', permission_code = 'standards.manage' WHERE code = 'standards';
-- @@
UPDATE modules SET route = '/admin/formulas', permission_code = 'formulas.read' WHERE code = 'formula-mgmt';
-- @@
UPDATE modules SET route = '/admin/billing', permission_code = 'billing.manage' WHERE code = 'billing';
-- @@
UPDATE modules SET route = '/reports', permission_code = 'reports.read' WHERE code = 'custom-reports';
-- @@
UPDATE modules SET route = '/reports?view=kpi', permission_code = 'reports.read' WHERE code = 'kpi-monitoring';
-- @@
UPDATE modules SET route = '/reports?view=bi', permission_code = 'reports.read' WHERE code = 'bi';
-- @@
UPDATE modules SET route = '/reports?view=analytics', permission_code = 'reports.read' WHERE code = 'fin-analytics';
-- @@
INSERT INTO modules (code, parent_code, label, icon, route, permission_code, sort_order) VALUES
  ('account','workspace','My Account',NULL,'/account',NULL,90);
