-- Inventory and employee expenses. Both post through journal approval, like every other subledger.

INSERT INTO control_account_roles (code, label, default_account_code, subledger_only) VALUES
  ('INVENTORY_ADJUSTMENT','Inventory adjustments and write-downs','5900',FALSE),
  ('EXPENSE_PAYABLE','Employee reimbursements payable','2400',TRUE);
-- @@
INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag) VALUES
  ('STANDARD','2400','Employee reimbursements payable','OTHER_CURRENT_LIABILITY','OPERATING'),
  ('STANDARD','5900','Inventory adjustments and write-downs','COGS','OPERATING'),
  ('STANDARD','6300','Travel and subsistence','OPEX','OPERATING'),
  ('STANDARD','6310','Office and sundry expenses','OPEX','OPERATING');
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.subtype, x.cash_flow_tag, UTC_TIMESTAMP(3)
  FROM tenants t JOIN account_templates x ON x.template_code = 'STANDARD' AND x.code IN ('1200','2400','5900','6300','6310')
  WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND a.code = x.code);
-- @@
INSERT INTO control_accounts (tenant_id, role_code, account_id)
  SELECT a.tenant_id, r.code, a.id FROM control_account_roles r JOIN accounts a ON a.code = r.default_account_code
  WHERE r.code IN ('INVENTORY_ADJUSTMENT','EXPENSE_PAYABLE');
-- @@
CREATE TABLE party_credit_limits (
  party_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  credit_limit DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (party_id, entity_id),
  CONSTRAINT fk_pcl_party FOREIGN KEY (party_id) REFERENCES parties(id),
  CONSTRAINT fk_pcl_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO party_credit_limits (party_id, entity_id, credit_limit)
  SELECT p.id, e.id, p.credit_limit FROM parties p JOIN legal_entities e ON e.tenant_id = p.tenant_id AND e.functional_currency = p.currency
  WHERE p.credit_limit IS NOT NULL;
-- @@
ALTER TABLE parties DROP COLUMN credit_limit;
-- @@
CREATE TABLE costing_methods (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE costing_method_standards (
  method_code VARCHAR(24) NOT NULL,
  standard_code VARCHAR(16) NOT NULL,
  PRIMARY KEY (method_code, standard_code),
  CONSTRAINT fk_cms_method FOREIGN KEY (method_code) REFERENCES costing_methods(code),
  CONSTRAINT fk_cms_standard FOREIGN KEY (standard_code) REFERENCES accounting_standards(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE item_types (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE stock_document_types (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  flow VARCHAR(8) NOT NULL,
  needs_offset BOOLEAN NOT NULL DEFAULT FALSE,
  number_prefix VARCHAR(8) NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL,
  CONSTRAINT chk_stock_flow CHECK (flow IN ('IN','OUT','MOVE','VALUE'))
) ENGINE=InnoDB;
-- @@
CREATE TABLE warehouses (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_warehouse UNIQUE (entity_id, code),
  CONSTRAINT fk_warehouse_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE items (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  sku VARCHAR(48) NOT NULL,
  name VARCHAR(160) NOT NULL,
  unit VARCHAR(16) NOT NULL DEFAULT 'each',
  item_type VARCHAR(16) NOT NULL,
  costing_method VARCHAR(24) NOT NULL,
  inventory_account_id CHAR(36) NOT NULL,
  cogs_account_id CHAR(36) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_item UNIQUE (tenant_id, sku),
  CONSTRAINT fk_item_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_item_type FOREIGN KEY (item_type) REFERENCES item_types(code),
  CONSTRAINT fk_item_method FOREIGN KEY (costing_method) REFERENCES costing_methods(code),
  CONSTRAINT fk_item_inventory FOREIGN KEY (inventory_account_id) REFERENCES accounts(id),
  CONSTRAINT fk_item_cogs FOREIGN KEY (cogs_account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE item_entity_values (
  item_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  net_realisable_value DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (item_id, entity_id),
  CONSTRAINT fk_iev_item FOREIGN KEY (item_id) REFERENCES items(id),
  CONSTRAINT fk_iev_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE stock_documents (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  type_code VARCHAR(16) NOT NULL,
  number VARCHAR(32) NULL,
  document_date DATE NOT NULL,
  reference VARCHAR(64) NULL,
  narration VARCHAR(500) NOT NULL,
  offset_account_id CHAR(36) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  journal_id CHAR(36) NULL,
  source_document_id CHAR(36) NULL,
  total_value DECIMAL(19,4) NOT NULL DEFAULT 0,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_stock_number UNIQUE (entity_id, type_code, number),
  CONSTRAINT chk_stock_status CHECK (status IN ('DRAFT','SUBMITTED','POSTED','REJECTED')),
  CONSTRAINT fk_stockdoc_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_stockdoc_type FOREIGN KEY (type_code) REFERENCES stock_document_types(code),
  CONSTRAINT fk_stockdoc_offset FOREIGN KEY (offset_account_id) REFERENCES accounts(id),
  CONSTRAINT fk_stockdoc_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  CONSTRAINT fk_stockdoc_source FOREIGN KEY (source_document_id) REFERENCES documents(id),
  INDEX idx_stockdoc (tenant_id, entity_id, status, document_date)
) ENGINE=InnoDB;
-- @@
CREATE TABLE stock_lines (
  id CHAR(36) PRIMARY KEY,
  stock_document_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  item_id CHAR(36) NOT NULL,
  warehouse_id CHAR(36) NOT NULL,
  to_warehouse_id CHAR(36) NULL,
  quantity DECIMAL(19,4) NOT NULL DEFAULT 0,
  unit_cost DECIMAL(19,4) NULL,
  value DECIMAL(19,4) NOT NULL DEFAULT 0,
  consumption TEXT NULL,
  CONSTRAINT uq_stock_line UNIQUE (stock_document_id, line_no),
  CONSTRAINT fk_stockline_doc FOREIGN KEY (stock_document_id) REFERENCES stock_documents(id),
  CONSTRAINT fk_stockline_item FOREIGN KEY (item_id) REFERENCES items(id),
  CONSTRAINT fk_stockline_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  CONSTRAINT fk_stockline_to FOREIGN KEY (to_warehouse_id) REFERENCES warehouses(id),
  INDEX idx_stockline_item (item_id, warehouse_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE cost_layers (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  item_id CHAR(36) NOT NULL,
  warehouse_id CHAR(36) NOT NULL,
  received_on DATE NOT NULL,
  qty_remaining DECIMAL(19,4) NOT NULL,
  value_remaining DECIMAL(19,4) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_layer_qty CHECK (qty_remaining >= 0),
  CONSTRAINT fk_layer_item FOREIGN KEY (item_id) REFERENCES items(id),
  CONSTRAINT fk_layer_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  INDEX idx_layer (item_id, warehouse_id, received_on)
) ENGINE=InnoDB;
-- @@
ALTER TABLE document_lines
  ADD COLUMN item_id CHAR(36) NULL,
  ADD COLUMN warehouse_id CHAR(36) NULL,
  ADD CONSTRAINT fk_docline_item FOREIGN KEY (item_id) REFERENCES items(id),
  ADD CONSTRAINT fk_docline_wh FOREIGN KEY (warehouse_id) REFERENCES warehouses(id);
-- @@
CREATE TRIGGER stock_documents_guard_update BEFORE UPDATE ON stock_documents FOR EACH ROW
BEGIN
  IF OLD.status = 'POSTED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted stock documents are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER stock_documents_guard_delete BEFORE DELETE ON stock_documents FOR EACH ROW
BEGIN
  IF OLD.status = 'POSTED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted stock documents are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER stock_lines_guard_update BEFORE UPDATE ON stock_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM stock_documents WHERE id = OLD.stock_document_id) = 'POSTED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted stock documents are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER stock_lines_guard_delete BEFORE DELETE ON stock_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM stock_documents WHERE id = OLD.stock_document_id) = 'POSTED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted stock documents are immutable';
  END IF;
END;
-- @@
CREATE TABLE expense_category_templates (
  code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(96) NOT NULL,
  account_code VARCHAR(32) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE expense_categories (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(96) NOT NULL,
  account_id CHAR(36) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_expense_category UNIQUE (tenant_id, code),
  CONSTRAINT fk_expcat_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_expcat_account FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE expense_policies (
  category_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  limit_amount DECIMAL(19,4) NULL,
  receipt_required_above DECIMAL(19,4) NULL,
  PRIMARY KEY (category_id, entity_id),
  CONSTRAINT fk_policy_category FOREIGN KEY (category_id) REFERENCES expense_categories(id),
  CONSTRAINT fk_policy_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE expense_claims (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  employee_id CHAR(36) NOT NULL,
  number VARCHAR(32) NULL,
  claim_date DATE NOT NULL,
  purpose VARCHAR(255) NOT NULL,
  currency CHAR(3) NOT NULL,
  exchange_rate DECIMAL(19,10) NOT NULL DEFAULT 1,
  total DECIMAL(19,4) NOT NULL DEFAULT 0,
  base_total DECIMAL(19,4) NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  journal_id CHAR(36) NULL,
  payment_journal_id CHAR(36) NULL,
  bank_account_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_claim_number UNIQUE (entity_id, number),
  CONSTRAINT chk_claim_status CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED','PAYING','PAID','VOID')),
  CONSTRAINT fk_claim_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_claim_employee FOREIGN KEY (employee_id) REFERENCES users(id),
  CONSTRAINT fk_claim_currency FOREIGN KEY (currency) REFERENCES currencies(code),
  CONSTRAINT fk_claim_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  CONSTRAINT fk_claim_payment FOREIGN KEY (payment_journal_id) REFERENCES journals(id),
  CONSTRAINT fk_claim_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id),
  INDEX idx_claim (tenant_id, entity_id, status),
  INDEX idx_claim_employee (employee_id, status)
) ENGINE=InnoDB;
-- @@
CREATE TABLE expense_lines (
  id CHAR(36) PRIMARY KEY,
  claim_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  category_id CHAR(36) NOT NULL,
  expense_date DATE NOT NULL,
  merchant VARCHAR(120) NOT NULL,
  description VARCHAR(255) NULL,
  amount DECIMAL(19,4) NOT NULL,
  receipt_reference VARCHAR(96) NULL,
  justification VARCHAR(255) NULL,
  CONSTRAINT uq_expense_line UNIQUE (claim_id, line_no),
  CONSTRAINT chk_expense_amount CHECK (amount > 0),
  CONSTRAINT fk_expline_claim FOREIGN KEY (claim_id) REFERENCES expense_claims(id),
  CONSTRAINT fk_expline_category FOREIGN KEY (category_id) REFERENCES expense_categories(id),
  INDEX idx_expline_dup (merchant, expense_date, amount)
) ENGINE=InnoDB;
-- @@
CREATE TABLE expense_line_dimensions (
  line_id CHAR(36) NOT NULL,
  dimension_id CHAR(36) NOT NULL,
  PRIMARY KEY (line_id, dimension_id),
  CONSTRAINT fk_eld_line FOREIGN KEY (line_id) REFERENCES expense_lines(id),
  CONSTRAINT fk_eld_dimension FOREIGN KEY (dimension_id) REFERENCES dimensions(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER expense_claims_guard_delete BEFORE DELETE ON expense_claims FOR EACH ROW
BEGIN
  IF OLD.status NOT IN ('DRAFT','REJECTED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submitted claims cannot be deleted';
  END IF;
END;
-- @@
CREATE TRIGGER expense_lines_guard_insert BEFORE INSERT ON expense_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM expense_claims WHERE id = NEW.claim_id) NOT IN ('DRAFT','REJECTED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'claim lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER expense_lines_guard_update BEFORE UPDATE ON expense_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM expense_claims WHERE id = OLD.claim_id) NOT IN ('DRAFT','REJECTED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'claim lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER expense_lines_guard_delete BEFORE DELETE ON expense_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM expense_claims WHERE id = OLD.claim_id) NOT IN ('DRAFT','REJECTED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'claim lines are locked once submitted';
  END IF;
END;
-- @@
INSERT INTO costing_methods (code, label, sort_order) VALUES
  ('FIFO','First in, first out',1),('WEIGHTED_AVERAGE','Weighted average',2),('LIFO','Last in, first out',3);
-- @@
INSERT INTO costing_method_standards (method_code, standard_code) VALUES ('LIFO','US_GAAP');
-- @@
INSERT INTO item_types (code, label, sort_order) VALUES
  ('RAW','Raw materials',1),('WIP','Work in progress',2),('FINISHED','Finished goods',3),('TRADING','Trading goods',4);
-- @@
INSERT INTO stock_document_types (code, label, flow, needs_offset, number_prefix, is_system, sort_order) VALUES
  ('RECEIPT','Stock receipt','IN',1,'GRN',0,1),
  ('ISSUE','Stock issue','OUT',1,'ISS',0,2),
  ('ADJUST_IN','Count gain','IN',0,'ADJ',0,3),
  ('ADJUST_OUT','Count loss','OUT',0,'ADJ',0,4),
  ('TRANSFER','Warehouse transfer','MOVE',0,'TRF',0,5),
  ('WRITE_DOWN','Write-down','VALUE',0,'WDN',0,6),
  ('BILL_RECEIPT','Received on a bill','IN',0,'GRN',1,7),
  ('SALE_ISSUE','Issued on an invoice','OUT',0,'ISS',1,8);
-- @@
INSERT INTO expense_category_templates (code, name, account_code, sort_order) VALUES
  ('TRAVEL','Travel','6300',1),('ACCOMMODATION','Accommodation','6300',2),('MEALS','Meals','6300',3),('OFFICE','Office and sundry','6310',4);
-- @@
INSERT INTO expense_categories (id, tenant_id, code, name, account_id, created_at)
  SELECT UUID(), t.id, c.code, c.name, a.id, UTC_TIMESTAMP(3)
  FROM tenants t CROSS JOIN expense_category_templates c JOIN accounts a ON a.tenant_id = t.id AND a.code = c.account_code;
-- @@
INSERT INTO roles (code, name, description) VALUES ('EMPLOYEE','Employee','Submits their own expense claims');
-- @@
INSERT INTO permissions (code, description) VALUES
  ('inventory.manage','Maintain items and warehouses, and prepare stock documents'),
  ('expenses.submit','Submit your own expense claims'),
  ('expenses.manage','See all claims, maintain categories and reimburse');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ACCOUNTANT','inventory.manage'),('CONTROLLER','inventory.manage'),('ADMIN','inventory.manage'),
  ('EMPLOYEE','expenses.submit'),('ACCOUNTANT','expenses.submit'),('CONTROLLER','expenses.submit'),('CFO','expenses.submit'),('ADMIN','expenses.submit'),
  ('ACCOUNTANT','expenses.manage'),('CONTROLLER','expenses.manage'),('ADMIN','expenses.manage');
-- @@
UPDATE modules SET route = '/inventory', permission_code = 'ledger.read' WHERE code = 'inventory';
-- @@
UPDATE modules SET sort_order = sort_order + 1 WHERE parent_code = 'accounts' AND sort_order >= 11;
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order) VALUES
  ('expenses','accounts','Expenses','/expenses','expenses.submit',11);
