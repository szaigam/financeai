-- Purchasing: orders approved by a second person, goods receipts, bills drawn from what was received, a three-way check at
-- submission, and refusal of a vendor bill entered twice.

CREATE TABLE purchase_orders (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  party_id CHAR(36) NOT NULL,
  number VARCHAR(32) NULL,
  order_date DATE NOT NULL,
  expected_date DATE NULL,
  currency CHAR(3) NOT NULL,
  narration VARCHAR(255) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  created_by CHAR(36) NOT NULL,
  submitted_by CHAR(36) NULL,
  approved_by CHAR(36) NULL,
  approved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_po_entity (entity_id, status),
  CONSTRAINT chk_po_status CHECK (status IN ('DRAFT','PENDING_APPROVAL','APPROVED','CLOSED','CANCELLED')),
  CONSTRAINT chk_po_checker CHECK (approved_by IS NULL OR approved_by <> created_by),
  CONSTRAINT fk_po_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_po_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_po_party FOREIGN KEY (party_id) REFERENCES parties(id),
  CONSTRAINT fk_po_currency FOREIGN KEY (currency) REFERENCES currencies(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE purchase_order_lines (
  id CHAR(36) PRIMARY KEY,
  po_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  description VARCHAR(255) NOT NULL,
  account_id CHAR(36) NOT NULL,
  quantity DECIMAL(19,4) NOT NULL,
  unit_price DECIMAL(19,4) NOT NULL,
  CONSTRAINT chk_po_line CHECK (quantity > 0 AND unit_price >= 0),
  CONSTRAINT fk_po_line FOREIGN KEY (po_id) REFERENCES purchase_orders(id),
  CONSTRAINT fk_po_line_account FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE goods_receipts (
  id CHAR(36) PRIMARY KEY,
  po_id CHAR(36) NOT NULL,
  receipt_date DATE NOT NULL,
  reference VARCHAR(64) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_receipt_po FOREIGN KEY (po_id) REFERENCES purchase_orders(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE goods_receipt_lines (
  receipt_id CHAR(36) NOT NULL,
  po_line_id CHAR(36) NOT NULL,
  quantity DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (receipt_id, po_line_id),
  CONSTRAINT chk_receipt_qty CHECK (quantity > 0),
  CONSTRAINT fk_receipt_line FOREIGN KEY (receipt_id) REFERENCES goods_receipts(id),
  CONSTRAINT fk_receipt_po_line FOREIGN KEY (po_line_id) REFERENCES purchase_order_lines(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER goods_receipt_lines_guard_update BEFORE UPDATE ON goods_receipt_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A goods receipt cannot change. Record a new one instead.';
-- @@
CREATE TABLE purchase_bill_links (
  document_id CHAR(36) PRIMARY KEY,
  po_id CHAR(36) NOT NULL,
  CONSTRAINT fk_bill_link_document FOREIGN KEY (document_id) REFERENCES documents(id),
  CONSTRAINT fk_bill_link_po FOREIGN KEY (po_id) REFERENCES purchase_orders(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('three_way_match_tolerance_percent','2','How far a bill may exceed the value received on its purchase order, in percent'),
  ('duplicate_bill_window_days','7','Days apart within which two bills of the same vendor and amount are flagged as possible duplicates');
-- @@
INSERT INTO permissions (code, description) VALUES ('purchasing.manage','Raise purchase orders and record goods received'),('purchasing.approve','Approve purchase orders');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ADMIN','purchasing.manage'),('ADMIN','purchasing.approve'),('ACCOUNTANT','purchasing.manage'),('CONTROLLER','purchasing.manage'),('CONTROLLER','purchasing.approve'),('CFO','purchasing.approve');
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order) VALUES ('purchasing','accounts','Purchase Orders','/purchasing','ledger.read',7);
-- @@
INSERT INTO module_api_prefixes (path_prefix, module_code) VALUES ('/api/purchasing','purchasing');
-- @@
INSERT IGNORE INTO plan_modules (plan_code, module_code) SELECT DISTINCT plan_code, 'purchasing' FROM plan_modules WHERE module_code = 'payable';
