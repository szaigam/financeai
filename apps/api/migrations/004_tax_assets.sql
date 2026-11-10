-- Tax and fixed assets. Tax packs are starting points only: every rate is a draft until a second person approves it.

ALTER TABLE control_account_roles ADD COLUMN subledger_only BOOLEAN NOT NULL DEFAULT TRUE;
-- @@
UPDATE control_account_roles SET subledger_only = FALSE WHERE code = 'FX_GAIN_LOSS';
-- @@
INSERT INTO control_account_roles (code, label, default_account_code, subledger_only) VALUES
  ('OUTPUT_TAX','Tax collected on sales','2300',TRUE),
  ('INPUT_TAX','Tax recoverable on purchases','1300',TRUE),
  ('TAX_PAYABLE','Tax due to or from the authority','2320',FALSE),
  ('ASSET_DISPOSAL','Gain or loss on asset disposal','7200',FALSE);
-- @@
ALTER TABLE subledgers ADD COLUMN tax_role VARCHAR(32) NULL;
-- @@
UPDATE subledgers SET tax_role = 'OUTPUT_TAX' WHERE code = 'AR';
-- @@
UPDATE subledgers SET tax_role = 'INPUT_TAX' WHERE code = 'AP';
-- @@
INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag) VALUES
  ('STANDARD','1300','Tax recoverable','OTHER_CURRENT_ASSET','OPERATING'),
  ('STANDARD','2300','Tax collected','OTHER_CURRENT_LIABILITY','OPERATING'),
  ('STANDARD','2320','Tax payable to authorities','OTHER_CURRENT_LIABILITY','OPERATING'),
  ('STANDARD','7200','Gain or loss on asset disposal','OTHER_INCOME','OPERATING');
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.subtype, x.cash_flow_tag, UTC_TIMESTAMP(3)
  FROM tenants t JOIN account_templates x ON x.template_code = 'STANDARD' AND x.code IN ('1300','2300','2320','7200')
  WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND a.code = x.code);
-- @@
INSERT INTO control_accounts (tenant_id, role_code, account_id)
  SELECT a.tenant_id, r.code, a.id FROM control_account_roles r JOIN accounts a ON a.code = r.default_account_code
  WHERE r.code IN ('OUTPUT_TAX','INPUT_TAX','TAX_PAYABLE','ASSET_DISPOSAL');
-- @@
CREATE TABLE tax_types (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_filing_frequencies (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  months INT NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_packs (
  pack_code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(96) NOT NULL,
  jurisdiction_code CHAR(2) NOT NULL,
  tax_type VARCHAR(16) NOT NULL,
  authority VARCHAR(96) NOT NULL,
  filing_frequency VARCHAR(16) NOT NULL,
  due_days INT NOT NULL,
  source_note VARCHAR(255) NOT NULL,
  CONSTRAINT fk_pack_jurisdiction FOREIGN KEY (jurisdiction_code) REFERENCES jurisdictions(code),
  CONSTRAINT fk_pack_type FOREIGN KEY (tax_type) REFERENCES tax_types(code),
  CONSTRAINT fk_pack_frequency FOREIGN KEY (filing_frequency) REFERENCES tax_filing_frequencies(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_pack_rates (
  pack_code VARCHAR(32) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(96) NOT NULL,
  rate DECIMAL(7,4) NOT NULL,
  effective_from DATE NOT NULL,
  PRIMARY KEY (pack_code, code),
  CONSTRAINT fk_packrate_pack FOREIGN KEY (pack_code) REFERENCES tax_packs(pack_code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_codes (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  jurisdiction_code CHAR(2) NOT NULL,
  tax_type VARCHAR(16) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(96) NOT NULL,
  authority VARCHAR(96) NOT NULL,
  pack_code VARCHAR(32) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_tax_code UNIQUE (tenant_id, code),
  CONSTRAINT fk_taxcode_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_taxcode_jurisdiction FOREIGN KEY (jurisdiction_code) REFERENCES jurisdictions(code),
  CONSTRAINT fk_taxcode_type FOREIGN KEY (tax_type) REFERENCES tax_types(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_rates (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  tax_code_id CHAR(36) NOT NULL,
  rate DECIMAL(7,4) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  note VARCHAR(255) NULL,
  prepared_by CHAR(36) NOT NULL,
  approved_by CHAR(36) NULL,
  approved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_tax_rate UNIQUE (tax_code_id, effective_from),
  CONSTRAINT chk_tax_rate_status CHECK (status IN ('DRAFT','APPROVED')),
  CONSTRAINT chk_tax_rate_range CHECK (rate >= 0 AND rate <= 100),
  CONSTRAINT chk_tax_rate_checker CHECK (approved_by IS NULL OR approved_by <> prepared_by),
  CONSTRAINT fk_taxrate_code FOREIGN KEY (tax_code_id) REFERENCES tax_codes(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_registrations (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  tax_type VARCHAR(16) NOT NULL,
  jurisdiction_code CHAR(2) NOT NULL,
  registration_number VARCHAR(64) NOT NULL,
  filing_frequency VARCHAR(16) NOT NULL,
  due_days INT NOT NULL DEFAULT 30,
  effective_from DATE NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_tax_registration UNIQUE (entity_id, tax_type, jurisdiction_code),
  CONSTRAINT fk_taxreg_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_taxreg_type FOREIGN KEY (tax_type) REFERENCES tax_types(code),
  CONSTRAINT fk_taxreg_jurisdiction FOREIGN KEY (jurisdiction_code) REFERENCES jurisdictions(code),
  CONSTRAINT fk_taxreg_frequency FOREIGN KEY (filing_frequency) REFERENCES tax_filing_frequencies(code)
) ENGINE=InnoDB;
-- @@
ALTER TABLE documents
  ADD COLUMN tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN net_total DECIMAL(19,4) NOT NULL DEFAULT 0,
  ADD COLUMN tax_total DECIMAL(19,4) NOT NULL DEFAULT 0;
-- @@
-- The immutability trigger is lifted only for this backfill, which changes no posted figure.
DROP TRIGGER documents_guard_update;
-- @@
UPDATE documents SET net_total = total;
-- @@
CREATE TRIGGER documents_guard_update BEFORE UPDATE ON documents FOR EACH ROW
BEGIN
  IF OLD.status = 'VOID' OR (OLD.status = 'POSTED' AND (
       NEW.status <> 'VOID' OR NOT (NEW.number <=> OLD.number) OR NEW.total <> OLD.total
       OR NEW.base_total <> OLD.base_total OR NEW.party_id <> OLD.party_id
       OR NEW.document_date <> OLD.document_date OR NEW.due_date <> OLD.due_date)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted documents are immutable';
  END IF;
END;
-- @@
ALTER TABLE document_lines
  ADD COLUMN tax_rate_id CHAR(36) NULL,
  ADD COLUMN tax_percent DECIMAL(7,4) NOT NULL DEFAULT 0,
  ADD COLUMN tax_amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  ADD COLUMN base_amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  ADD COLUMN base_tax_amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  ADD CONSTRAINT fk_docline_taxrate FOREIGN KEY (tax_rate_id) REFERENCES tax_rates(id);
-- @@
CREATE TABLE tax_returns (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  tax_type VARCHAR(16) NOT NULL,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  reference VARCHAR(64) NULL,
  output_tax DECIMAL(19,4) NOT NULL,
  input_tax DECIMAL(19,4) NOT NULL,
  net_payable DECIMAL(19,4) NOT NULL,
  detail TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED',
  journal_id CHAR(36) NULL,
  prepared_by CHAR(36) NOT NULL,
  filed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_tax_return_status CHECK (status IN ('SUBMITTED','FILED','REJECTED')),
  CONSTRAINT fk_taxreturn_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_taxreturn_type FOREIGN KEY (tax_type) REFERENCES tax_types(code),
  CONSTRAINT fk_taxreturn_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_taxreturn (entity_id, tax_type, period_from)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tax_return_lines (
  document_line_id CHAR(36) PRIMARY KEY,
  return_id CHAR(36) NOT NULL,
  CONSTRAINT fk_trl_line FOREIGN KEY (document_line_id) REFERENCES document_lines(id),
  CONSTRAINT fk_trl_return FOREIGN KEY (return_id) REFERENCES tax_returns(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER tax_rates_guard_update BEFORE UPDATE ON tax_rates FOR EACH ROW
BEGIN
  IF OLD.status = 'APPROVED' AND (NEW.status <> 'APPROVED' OR NEW.rate <> OLD.rate OR NEW.effective_from <> OLD.effective_from
       OR NEW.tax_code_id <> OLD.tax_code_id OR NOT (NEW.approved_by <=> OLD.approved_by)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'approved tax rates are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER tax_rates_guard_delete BEFORE DELETE ON tax_rates FOR EACH ROW
BEGIN
  IF OLD.status = 'APPROVED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'approved tax rates cannot be deleted';
  END IF;
END;
-- @@
CREATE TRIGGER tax_returns_guard_update BEFORE UPDATE ON tax_returns FOR EACH ROW
BEGIN
  IF OLD.status = 'FILED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'filed tax returns are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER tax_returns_guard_delete BEFORE DELETE ON tax_returns FOR EACH ROW
BEGIN
  IF OLD.status = 'FILED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'filed tax returns cannot be deleted';
  END IF;
END;
-- @@
CREATE TRIGGER tax_return_lines_guard_delete BEFORE DELETE ON tax_return_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM tax_returns WHERE id = OLD.return_id) = 'FILED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'filed tax returns are immutable';
  END IF;
END;
-- @@
CREATE TABLE depreciation_methods (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  needs_rate BOOLEAN NOT NULL DEFAULT FALSE,
  needs_units BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE asset_class_templates (
  code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(96) NOT NULL,
  method VARCHAR(24) NOT NULL,
  life_months INT NOT NULL,
  cost_account_code VARCHAR(32) NOT NULL,
  depreciation_account_code VARCHAR(32) NOT NULL,
  expense_account_code VARCHAR(32) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT fk_classtpl_method FOREIGN KEY (method) REFERENCES depreciation_methods(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE asset_classes (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(96) NOT NULL,
  method VARCHAR(24) NOT NULL,
  life_months INT NOT NULL,
  cost_account_id CHAR(36) NOT NULL,
  depreciation_account_id CHAR(36) NOT NULL,
  expense_account_id CHAR(36) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_asset_class UNIQUE (tenant_id, code),
  CONSTRAINT chk_class_life CHECK (life_months > 0),
  CONSTRAINT fk_class_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_class_method FOREIGN KEY (method) REFERENCES depreciation_methods(code),
  CONSTRAINT fk_class_cost FOREIGN KEY (cost_account_id) REFERENCES accounts(id),
  CONSTRAINT fk_class_dep FOREIGN KEY (depreciation_account_id) REFERENCES accounts(id),
  CONSTRAINT fk_class_exp FOREIGN KEY (expense_account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE fixed_assets (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  class_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  in_service_date DATE NOT NULL,
  cost DECIMAL(19,4) NOT NULL,
  residual_value DECIMAL(19,4) NOT NULL DEFAULT 0,
  method VARCHAR(24) NOT NULL,
  life_months INT NOT NULL,
  rate_percent DECIMAL(7,4) NULL,
  total_units DECIMAL(19,4) NULL,
  opening_accumulated DECIMAL(19,4) NOT NULL DEFAULT 0,
  opening_months INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  journal_id CHAR(36) NULL,
  disposal_journal_id CHAR(36) NULL,
  disposed_on DATE NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_asset_code UNIQUE (entity_id, code),
  CONSTRAINT chk_asset_status CHECK (status IN ('PENDING','ACTIVE','DISPOSAL_PENDING','DISPOSED','REJECTED')),
  CONSTRAINT chk_asset_values CHECK (cost > 0 AND residual_value >= 0 AND residual_value <= cost),
  CONSTRAINT fk_asset_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_asset_class FOREIGN KEY (class_id) REFERENCES asset_classes(id),
  CONSTRAINT fk_asset_method FOREIGN KEY (method) REFERENCES depreciation_methods(code),
  CONSTRAINT fk_asset_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  CONSTRAINT fk_asset_disposal FOREIGN KEY (disposal_journal_id) REFERENCES journals(id),
  INDEX idx_asset_status (entity_id, status)
) ENGINE=InnoDB;
-- @@
CREATE TABLE depreciation_runs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED',
  total DECIMAL(19,4) NOT NULL,
  journal_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_run_status CHECK (status IN ('SUBMITTED','POSTED','VOID')),
  CONSTRAINT fk_run_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_run_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  CONSTRAINT fk_run_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_run_entity (entity_id, status)
) ENGINE=InnoDB;
-- @@
CREATE TABLE depreciation_lines (
  run_id CHAR(36) NOT NULL,
  asset_id CHAR(36) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  units DECIMAL(19,4) NULL,
  PRIMARY KEY (run_id, asset_id),
  CONSTRAINT fk_depline_run FOREIGN KEY (run_id) REFERENCES depreciation_runs(id),
  CONSTRAINT fk_depline_asset FOREIGN KEY (asset_id) REFERENCES fixed_assets(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER depreciation_lines_guard_update BEFORE UPDATE ON depreciation_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'depreciation lines are immutable';
-- @@
CREATE TRIGGER depreciation_lines_guard_delete BEFORE DELETE ON depreciation_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM depreciation_runs WHERE id = OLD.run_id) IN ('POSTED','VOID') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'depreciation lines are immutable';
  END IF;
END;
-- @@
INSERT INTO tax_types (code, label, sort_order) VALUES
  ('VAT','VAT',1),('GST','GST',2),('SALES_TAX','Sales tax',3),('CONSUMPTION','Consumption tax',4);
-- @@
INSERT INTO tax_filing_frequencies (code, label, months, sort_order) VALUES
  ('MONTHLY','Monthly',1,1),('QUARTERLY','Quarterly',3,2),('ANNUAL','Annual',12,3);
-- @@
INSERT INTO tax_packs (pack_code, name, jurisdiction_code, tax_type, authority, filing_frequency, due_days, source_note) VALUES
  ('GB-VAT','United Kingdom VAT','GB','VAT','HM Revenue & Customs','QUARTERLY',37,'Unverified starting point. Confirm against HMRC guidance before approving.'),
  ('IN-GST','India GST','IN','GST','Goods and Services Tax Network','MONTHLY',20,'Unverified starting point. Confirm against current GST notifications before approving.'),
  ('AE-VAT','United Arab Emirates VAT','AE','VAT','Federal Tax Authority','QUARTERLY',28,'Unverified starting point. Confirm against FTA guidance before approving.'),
  ('SA-VAT','Saudi Arabia VAT','SA','VAT','Zakat, Tax and Customs Authority','QUARTERLY',30,'Unverified starting point. Confirm against ZATCA guidance before approving.'),
  ('SG-GST','Singapore GST','SG','GST','Inland Revenue Authority of Singapore','QUARTERLY',30,'Unverified starting point. Confirm against IRAS guidance before approving.'),
  ('AU-GST','Australia GST','AU','GST','Australian Taxation Office','QUARTERLY',28,'Unverified starting point. Confirm against ATO guidance before approving.'),
  ('CA-GST','Canada federal GST','CA','GST','Canada Revenue Agency','QUARTERLY',30,'Unverified starting point. Provincial HST, PST and QST are not included. Confirm before approving.'),
  ('DE-VAT','Germany VAT','DE','VAT','Bundeszentralamt für Steuern','MONTHLY',10,'Unverified starting point. Confirm against current German VAT law before approving.'),
  ('FR-VAT','France VAT','FR','VAT','Direction générale des Finances publiques','MONTHLY',24,'Unverified starting point. Confirm against current French VAT law before approving.'),
  ('JP-CT','Japan consumption tax','JP','CONSUMPTION','National Tax Agency','ANNUAL',60,'Unverified starting point. Confirm against National Tax Agency guidance before approving.');
-- @@
INSERT INTO tax_pack_rates (pack_code, code, name, rate, effective_from) VALUES
  ('GB-VAT','GB-STD','Standard rate',20,'2011-01-04'),('GB-VAT','GB-RED','Reduced rate',5,'2011-01-04'),('GB-VAT','GB-ZERO','Zero rate',0,'2011-01-04'),
  ('IN-GST','IN-18','GST 18%',18,'2025-09-22'),('IN-GST','IN-5','GST 5%',5,'2025-09-22'),('IN-GST','IN-40','GST 40%',40,'2025-09-22'),('IN-GST','IN-ZERO','Nil rated',0,'2025-09-22'),
  ('AE-VAT','AE-STD','Standard rate',5,'2018-01-01'),('AE-VAT','AE-ZERO','Zero rate',0,'2018-01-01'),
  ('SA-VAT','SA-STD','Standard rate',15,'2020-07-01'),('SA-VAT','SA-ZERO','Zero rate',0,'2020-07-01'),
  ('SG-GST','SG-STD','Standard rate',9,'2024-01-01'),('SG-GST','SG-ZERO','Zero rate',0,'2024-01-01'),
  ('AU-GST','AU-STD','Standard rate',10,'2000-07-01'),('AU-GST','AU-FREE','GST free',0,'2000-07-01'),
  ('CA-GST','CA-GST','Federal GST',5,'2008-01-01'),('CA-GST','CA-ZERO','Zero rated',0,'2008-01-01'),
  ('DE-VAT','DE-STD','Standard rate',19,'2021-01-01'),('DE-VAT','DE-RED','Reduced rate',7,'2021-01-01'),
  ('FR-VAT','FR-STD','Standard rate',20,'2014-01-01'),('FR-VAT','FR-INT','Intermediate rate',10,'2014-01-01'),('FR-VAT','FR-RED','Reduced rate',5.5,'2014-01-01'),('FR-VAT','FR-SUP','Super-reduced rate',2.1,'2014-01-01'),
  ('JP-CT','JP-STD','Standard rate',10,'2019-10-01'),('JP-CT','JP-RED','Reduced rate',8,'2019-10-01');
-- @@
INSERT INTO depreciation_methods (code, label, needs_rate, needs_units, sort_order) VALUES
  ('STRAIGHT_LINE','Straight line',0,0,1),('REDUCING_BALANCE','Reducing balance',1,0,2),('UNITS_OF_PRODUCTION','Units of production',0,1,3);
-- @@
INSERT INTO asset_class_templates (code, name, method, life_months, cost_account_code, depreciation_account_code, expense_account_code, sort_order) VALUES
  ('BUILDINGS','Buildings and fit-out','STRAIGHT_LINE',120,'1500','1590','6900',1),
  ('EQUIPMENT','Plant and equipment','STRAIGHT_LINE',60,'1500','1590','6900',2),
  ('VEHICLES','Vehicles','REDUCING_BALANCE',60,'1500','1590','6900',3);
-- @@
INSERT INTO asset_classes (id, tenant_id, code, name, method, life_months, cost_account_id, depreciation_account_id, expense_account_id, created_at)
  SELECT UUID(), t.id, c.code, c.name, c.method, c.life_months, cost.id, dep.id, exp.id, UTC_TIMESTAMP(3)
  FROM tenants t CROSS JOIN asset_class_templates c
  JOIN accounts cost ON cost.tenant_id = t.id AND cost.code = c.cost_account_code
  JOIN accounts dep ON dep.tenant_id = t.id AND dep.code = c.depreciation_account_code
  JOIN accounts exp ON exp.tenant_id = t.id AND exp.code = c.expense_account_code;
-- @@
INSERT INTO permissions (code, description) VALUES
  ('tax.manage','Maintain tax codes and registrations, and prepare returns'),
  ('tax.approve','Approve tax rates before they can be used'),
  ('assets.manage','Maintain the fixed asset register and run depreciation');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ACCOUNTANT','tax.manage'),('ACCOUNTANT','assets.manage'),('CONTROLLER','tax.manage'),('CONTROLLER','tax.approve'),
  ('CONTROLLER','assets.manage'),('ADMIN','tax.manage'),('ADMIN','assets.manage'),('CFO','tax.approve');
-- @@
UPDATE modules SET route = '/tax', permission_code = 'ledger.read' WHERE code = 'tax';
-- @@
UPDATE modules SET route = '/assets', permission_code = 'ledger.read' WHERE code = 'fixed-assets';
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('tax_calendar_periods','6','Filing periods shown on the tax calendar');
