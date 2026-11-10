-- Pitchbooks: a client presentation assembled from figures already in the product. Sections are data; a final pitchbook keeps the
-- figures it was approved with, so it never changes when the ledger or a model does.

CREATE TABLE pitchbook_section_types (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(96) NOT NULL,
  description VARCHAR(255) NOT NULL,
  needs_model BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO pitchbook_section_types (code, label, description, needs_model, sort_order) VALUES
  ('SUMMARY','Executive summary','Your commentary only.',0,1),
  ('FINANCIALS','Financial summary','Income statement and balance sheet for the chosen period, with the prior year.',0,2),
  ('RATIOS','Key ratios','Profitability, liquidity and leverage ratios for the period.',0,3),
  ('VALUATION','Valuation summary','The range from every saved valuation: the football field.',0,4),
  ('MODEL','Model output','The latest saved version of one model.',1,5),
  ('DEAL','Transaction overview','The deal profile, stage and diligence progress.',0,6),
  ('DISCLAIMER','Important notice','Your commentary only. Typically the basis of preparation and limitations.',0,7);
-- @@
CREATE TABLE pitchbooks (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  deal_id CHAR(36) NULL,
  title VARCHAR(160) NOT NULL,
  prepared_for VARCHAR(160) NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'DRAFT',
  snapshot LONGTEXT NULL,
  finalised_by CHAR(36) NULL,
  finalised_at DATETIME(3) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_pitchbook_entity (entity_id, updated_at),
  CONSTRAINT chk_pitchbook_status CHECK (status IN ('DRAFT','FINAL')),
  CONSTRAINT fk_pitchbook_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_pitchbook_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_pitchbook_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  CONSTRAINT fk_pitchbook_deal FOREIGN KEY (deal_id) REFERENCES deals(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE pitchbook_sections (
  id CHAR(36) PRIMARY KEY,
  pitchbook_id CHAR(36) NOT NULL,
  sort_order INT NOT NULL,
  type_code VARCHAR(24) NOT NULL,
  heading VARCHAR(160) NOT NULL,
  model_id CHAR(36) NULL,
  commentary VARCHAR(4000) NULL,
  INDEX idx_pitchbook_section (pitchbook_id, sort_order),
  CONSTRAINT fk_section_pitchbook FOREIGN KEY (pitchbook_id) REFERENCES pitchbooks(id),
  CONSTRAINT fk_section_type FOREIGN KEY (type_code) REFERENCES pitchbook_section_types(code),
  CONSTRAINT fk_section_model FOREIGN KEY (model_id) REFERENCES finance_models(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER pitchbooks_guard_final BEFORE UPDATE ON pitchbooks FOR EACH ROW
BEGIN
  IF OLD.status = 'FINAL' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A final pitchbook cannot change.'; END IF;
END;
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/pitchbooks','pitchbooks');
-- @@
UPDATE modules SET route = '/pitchbooks', permission_code = 'deals.read' WHERE code = 'pitchbooks';
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT DISTINCT plan_code, 'pitchbooks' FROM plan_modules WHERE module_code = 'mna';
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('pitchbook_section_types','CORPORATE','Pitchbook sections','Sections a pitchbook can hold, and their wording.','EDIT','needs_model',5);
