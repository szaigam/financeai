-- 085_connector_webhooks.sql
-- Inbound ERP webhooks (GAP-A03). A provider's push is verified over its raw bytes, stored once per delivery, split
-- into events matched to a connection and dataset, and processed by a scheduled job through the existing sync engine.
-- Also: the three-way-match amount tolerance is a configured setting at 0, not a value assumed in code.

ALTER TABLE connector_types
  ADD COLUMN webhook_scheme VARCHAR(24) NULL COMMENT 'Signature scheme: INTUIT_HMAC or XERO_HMAC. NULL = no inbound webhooks.',
  ADD COLUMN webhook_secret_env VARCHAR(64) NULL COMMENT 'Environment variable holding the app-level webhook key. Never stored here.',
  ADD COLUMN webhook_match_key VARCHAR(48) NULL COMMENT 'Connection setting or credential the provider account id is matched against.';
-- @@
UPDATE connector_types SET webhook_scheme = 'INTUIT_HMAC', webhook_secret_env = 'QBO_WEBHOOK_VERIFIER_TOKEN', webhook_match_key = 'realm_id' WHERE code = 'QUICKBOOKS';
-- @@
UPDATE connector_types SET webhook_scheme = 'XERO_HMAC', webhook_secret_env = 'XERO_WEBHOOK_KEY', webhook_match_key = 'xero_tenant_id' WHERE code = 'XERO';
-- @@
ALTER TABLE connector_datasets
  ADD COLUMN webhook_entities VARCHAR(160) NULL COMMENT 'Comma-separated provider entity names whose change events refresh this dataset (case-insensitive).';
-- @@
UPDATE connector_datasets SET webhook_entities = 'Account' WHERE connector_code = 'QUICKBOOKS' AND code = 'ACCOUNTS';
-- @@
UPDATE connector_datasets SET webhook_entities = 'Customer' WHERE connector_code = 'QUICKBOOKS' AND code = 'CUSTOMERS';
-- @@
UPDATE connector_datasets SET webhook_entities = 'Vendor' WHERE connector_code = 'QUICKBOOKS' AND code = 'VENDORS';
-- @@
UPDATE connector_datasets SET webhook_entities = 'JournalEntry' WHERE connector_code = 'QUICKBOOKS' AND code = 'JOURNALS';
-- @@
UPDATE connector_datasets SET webhook_entities = 'CONTACT' WHERE connector_code = 'XERO' AND code = 'CUSTOMERS';
-- @@
CREATE TABLE connector_webhook_deliveries (
  id CHAR(36) PRIMARY KEY,
  connector_code VARCHAR(24) NOT NULL,
  payload_sha256 CHAR(64) NOT NULL,
  event_count INT NOT NULL DEFAULT 0,
  received_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_webhook_delivery (connector_code, payload_sha256),
  CONSTRAINT fk_webhook_delivery_connector FOREIGN KEY (connector_code) REFERENCES connector_types(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE connector_webhook_events (
  id CHAR(36) PRIMARY KEY,
  delivery_id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NULL,
  connection_id CHAR(36) NULL,
  dataset_code VARCHAR(24) NULL,
  provider_account VARCHAR(96) NULL,
  entity_name VARCHAR(64) NOT NULL,
  external_id VARCHAR(190) NULL,
  operation VARCHAR(32) NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'QUEUED',
  attempts INT NOT NULL DEFAULT 0,
  last_error VARCHAR(500) NULL,
  sync_run_id CHAR(36) NULL,
  claim_token CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL,
  processed_at DATETIME(3) NULL,
  INDEX idx_webhook_event_queue (status, created_at),
  INDEX idx_webhook_event_connection (connection_id, created_at),
  INDEX idx_webhook_event_tenant (tenant_id),
  CONSTRAINT chk_webhook_event_status CHECK (status IN ('QUEUED','PROCESSING','PROCESSED','UNMATCHED','IGNORED','FAILED')),
  CONSTRAINT fk_webhook_event_delivery FOREIGN KEY (delivery_id) REFERENCES connector_webhook_deliveries(id),
  CONSTRAINT fk_webhook_event_connection FOREIGN KEY (connection_id) REFERENCES connections(id),
  CONSTRAINT fk_webhook_event_run FOREIGN KEY (sync_run_id) REFERENCES sync_runs(id)
) ENGINE=InnoDB;
-- @@
ALTER TABLE sync_runs DROP CONSTRAINT chk_run_trigger;
-- @@
ALTER TABLE sync_runs ADD CONSTRAINT chk_run_trigger CHECK (trigger_code IN ('MANUAL','SCHEDULE','RETRY','INITIAL','UPLOAD','TEST','FEED','WEBHOOK'));
-- @@
INSERT IGNORE INTO scheduled_jobs (code, label, interval_minutes, is_active) VALUES ('PROCESS_WEBHOOKS','Process queued ERP webhook events through the connector sync engine',1,1);
-- @@
INSERT IGNORE INTO platform_settings (setting_key, value, description) VALUES
  ('webhook_max_attempts','5','Attempts before a queued ERP webhook event is marked FAILED (dead letter)'),
  ('three_way_match_tolerance_amount','0','Amount a supplier bill may exceed received value by, in document currency, on top of the percentage');
