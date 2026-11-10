-- Usage metering: what each organisation uses, by meter and day, with an event log for business events and a
-- monthly export limit. Counts already kept in their own tables (users, companies, journals, connections, imports)
-- stay where they are; these meters cover use that leaves no other record.
CREATE TABLE usage_meters (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(80) NOT NULL,
  unit VARCHAR(32) NOT NULL,
  description VARCHAR(255) NOT NULL,
  -- Whether each occurrence is also kept as an event (who, what, when). API requests are counted per day only.
  keeps_events BOOLEAN NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO usage_meters (code, label, unit, description, keeps_events, sort_order) VALUES
('API_REQUESTS','API requests','requests','Requests made to the FinAI API by signed-in people and integrations.',0,1),
('AI_TOKENS','AI tokens','tokens','Tokens sent to and received from the AI model for copilot answers.',1,2),
('REPORT_EXPORTS','Report exports','exports','Report definitions and report packs exported to a file.',1,3),
('MODEL_CALCULATIONS','Model calculations','calculations','Financial model and valuation calculations run by the engine.',1,4),
('STATEMENT_IMPORTS','Statement uploads','uploads','Financial statement uploads started.',1,5);
-- @@
CREATE TABLE usage_daily (
  tenant_id CHAR(36) NOT NULL,
  meter_code VARCHAR(32) NOT NULL,
  usage_day DATE NOT NULL,
  quantity BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, meter_code, usage_day),
  KEY idx_usage_meter_day (meter_code, usage_day),
  CONSTRAINT fk_usage_daily_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_usage_daily_meter FOREIGN KEY (meter_code) REFERENCES usage_meters (code),
  CONSTRAINT chk_usage_daily_quantity CHECK (quantity >= 0)
) ENGINE=InnoDB;
-- @@
CREATE TABLE usage_events (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  meter_code VARCHAR(32) NOT NULL,
  quantity BIGINT NOT NULL,
  user_id CHAR(36) NULL,
  subject_type VARCHAR(48) NULL,
  subject_id VARCHAR(64) NULL,
  occurred_at DATETIME(3) NOT NULL,
  KEY idx_usage_event_tenant (tenant_id, meter_code, occurred_at),
  CONSTRAINT fk_usage_event_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id),
  CONSTRAINT fk_usage_event_meter FOREIGN KEY (meter_code) REFERENCES usage_meters (code),
  CONSTRAINT chk_usage_event_quantity CHECK (quantity > 0)
) ENGINE=InnoDB;
-- @@
ALTER TABLE plans ADD COLUMN max_monthly_exports INT NULL;
-- @@
INSERT INTO plan_limit_kinds (code, label, noun, description, sort_order) VALUES
('exports','Report exports a month','report exports this month','Report definitions and packs exported to a file since the first of the month.',7);
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
('usage_meters','PLATFORM','Usage meters','What the platform meters for each organisation.','EDIT','code,keeps_events',67);
