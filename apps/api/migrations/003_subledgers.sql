-- Receivables, payables and banking. AR and AP share parties, documents and payments;
-- subledgers and document_types describe the differences as data.

CREATE TABLE control_account_roles (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  default_account_code VARCHAR(32) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE control_accounts (
  tenant_id CHAR(36) NOT NULL,
  role_code VARCHAR(32) NOT NULL,
  account_id CHAR(36) NOT NULL,
  PRIMARY KEY (tenant_id, role_code),
  CONSTRAINT fk_control_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_control_role FOREIGN KEY (role_code) REFERENCES control_account_roles(code),
  CONSTRAINT fk_control_account FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE subledgers (
  code CHAR(2) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  party_label VARCHAR(32) NOT NULL,
  party_plural VARCHAR(32) NOT NULL,
  document_plural VARCHAR(32) NOT NULL,
  settlement_label VARCHAR(32) NOT NULL,
  settlement_plural VARCHAR(32) NOT NULL,
  number_prefix VARCHAR(8) NOT NULL,
  control_role VARCHAR(32) NOT NULL,
  control_side VARCHAR(6) NOT NULL,
  on_account_type VARCHAR(32) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_subledger_side CHECK (control_side IN ('DEBIT','CREDIT')),
  CONSTRAINT fk_subledger_role FOREIGN KEY (control_role) REFERENCES control_account_roles(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE document_types (
  code VARCHAR(32) PRIMARY KEY,
  ledger_code CHAR(2) NOT NULL,
  label VARCHAR(48) NOT NULL,
  direction TINYINT NOT NULL,
  number_prefix VARCHAR(8) NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL,
  CONSTRAINT chk_document_direction CHECK (direction IN (1,-1)),
  CONSTRAINT fk_document_type_ledger FOREIGN KEY (ledger_code) REFERENCES subledgers(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE aging_buckets (
  sort_order INT PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  from_days INT NOT NULL,
  to_days INT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE parties (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  ledger_code CHAR(2) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  tax_id VARCHAR(64) NULL,
  email VARCHAR(190) NULL,
  payment_terms_days INT NOT NULL DEFAULT 30,
  credit_limit DECIMAL(19,4) NULL,
  currency CHAR(3) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_party UNIQUE (tenant_id, ledger_code, code),
  CONSTRAINT chk_party_terms CHECK (payment_terms_days >= 0),
  CONSTRAINT fk_party_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_party_ledger FOREIGN KEY (ledger_code) REFERENCES subledgers(code),
  CONSTRAINT fk_party_currency FOREIGN KEY (currency) REFERENCES currencies(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE document_sequences (
  entity_id CHAR(36) NOT NULL,
  sequence_key VARCHAR(32) NOT NULL,
  next_value BIGINT NOT NULL,
  PRIMARY KEY (entity_id, sequence_key),
  CONSTRAINT fk_docseq_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE documents (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  party_id CHAR(36) NOT NULL,
  type_code VARCHAR(32) NOT NULL,
  number VARCHAR(32) NULL,
  document_date DATE NOT NULL,
  due_date DATE NOT NULL,
  reference VARCHAR(64) NULL,
  narration VARCHAR(500) NOT NULL,
  currency CHAR(3) NOT NULL,
  exchange_rate DECIMAL(19,10) NOT NULL DEFAULT 1,
  total DECIMAL(19,4) NOT NULL DEFAULT 0,
  base_total DECIMAL(19,4) NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  journal_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_document_number UNIQUE (entity_id, type_code, number),
  CONSTRAINT chk_document_status CHECK (status IN ('DRAFT','SUBMITTED','POSTED','REJECTED','VOID')),
  CONSTRAINT fk_document_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_document_party FOREIGN KEY (party_id) REFERENCES parties(id),
  CONSTRAINT fk_document_type FOREIGN KEY (type_code) REFERENCES document_types(code),
  CONSTRAINT fk_document_currency FOREIGN KEY (currency) REFERENCES currencies(code),
  CONSTRAINT fk_document_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_document_open (tenant_id, entity_id, status, due_date),
  INDEX idx_document_party (party_id, status)
) ENGINE=InnoDB;
-- @@
CREATE TABLE document_lines (
  id CHAR(36) PRIMARY KEY,
  document_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  account_id CHAR(36) NOT NULL,
  description VARCHAR(255) NULL,
  quantity DECIMAL(19,4) NOT NULL DEFAULT 1,
  unit_price DECIMAL(19,4) NOT NULL DEFAULT 0,
  amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  CONSTRAINT uq_document_line UNIQUE (document_id, line_no),
  CONSTRAINT fk_docline_document FOREIGN KEY (document_id) REFERENCES documents(id),
  CONSTRAINT fk_docline_account FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE document_line_dimensions (
  line_id CHAR(36) NOT NULL,
  dimension_id CHAR(36) NOT NULL,
  PRIMARY KEY (line_id, dimension_id),
  CONSTRAINT fk_dld_line FOREIGN KEY (line_id) REFERENCES document_lines(id),
  CONSTRAINT fk_dld_dimension FOREIGN KEY (dimension_id) REFERENCES dimensions(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE bank_accounts (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  account_number VARCHAR(64) NULL,
  currency CHAR(3) NOT NULL,
  opening_balance DECIMAL(19,4) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_bank_account UNIQUE (entity_id, account_id),
  CONSTRAINT fk_bank_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_bank_gl FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_bank_currency FOREIGN KEY (currency) REFERENCES currencies(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE payments (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  ledger_code CHAR(2) NOT NULL,
  party_id CHAR(36) NOT NULL,
  bank_account_id CHAR(36) NULL,
  number VARCHAR(32) NULL,
  payment_date DATE NOT NULL,
  reference VARCHAR(64) NULL,
  currency CHAR(3) NOT NULL,
  exchange_rate DECIMAL(19,10) NOT NULL DEFAULT 1,
  amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  unapplied DECIMAL(19,4) NOT NULL DEFAULT 0,
  unapplied_base DECIMAL(19,4) NOT NULL DEFAULT 0,
  control_base DECIMAL(19,4) NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
  journal_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_payment_number UNIQUE (entity_id, ledger_code, number),
  CONSTRAINT chk_payment_status CHECK (status IN ('DRAFT','SUBMITTED','POSTED','REJECTED','VOID')),
  CONSTRAINT fk_payment_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_payment_ledger FOREIGN KEY (ledger_code) REFERENCES subledgers(code),
  CONSTRAINT fk_payment_party FOREIGN KEY (party_id) REFERENCES parties(id),
  CONSTRAINT fk_payment_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id),
  CONSTRAINT fk_payment_currency FOREIGN KEY (currency) REFERENCES currencies(code),
  CONSTRAINT fk_payment_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_payment_party (party_id, status)
) ENGINE=InnoDB;
-- @@
CREATE TABLE payment_allocations (
  payment_id CHAR(36) NOT NULL,
  document_id CHAR(36) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  base_amount DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (payment_id, document_id),
  CONSTRAINT chk_allocation_positive CHECK (amount > 0),
  CONSTRAINT fk_alloc_payment FOREIGN KEY (payment_id) REFERENCES payments(id),
  CONSTRAINT fk_alloc_document FOREIGN KEY (document_id) REFERENCES documents(id),
  INDEX idx_alloc_document (document_id)
) ENGINE=InnoDB;
-- @@
ALTER TABLE documents
  ADD COLUMN source_payment_id CHAR(36) NULL,
  ADD CONSTRAINT fk_document_payment FOREIGN KEY (source_payment_id) REFERENCES payments(id);
-- @@
CREATE TABLE bank_statement_lines (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  bank_account_id CHAR(36) NOT NULL,
  line_date DATE NOT NULL,
  description VARCHAR(255) NOT NULL,
  reference VARCHAR(64) NULL,
  amount DECIMAL(19,4) NOT NULL,
  import_hash CHAR(64) NOT NULL,
  matched_line_id CHAR(36) NULL,
  matched_by CHAR(36) NULL,
  matched_at DATETIME(3) NULL,
  journal_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_statement_import UNIQUE (bank_account_id, import_hash),
  CONSTRAINT uq_statement_match UNIQUE (matched_line_id),
  CONSTRAINT fk_statement_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id),
  CONSTRAINT fk_statement_line FOREIGN KEY (matched_line_id) REFERENCES journal_lines(id),
  CONSTRAINT fk_statement_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_statement_open (bank_account_id, matched_line_id, line_date)
) ENGINE=InnoDB;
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
CREATE TRIGGER documents_guard_delete BEFORE DELETE ON documents FOR EACH ROW
BEGIN
  IF OLD.status IN ('SUBMITTED','POSTED','VOID') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted documents cannot be deleted';
  END IF;
END;
-- @@
CREATE TRIGGER document_lines_guard_insert BEFORE INSERT ON document_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM documents WHERE id = NEW.document_id) IN ('SUBMITTED','POSTED','VOID') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'document lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER document_lines_guard_update BEFORE UPDATE ON document_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM documents WHERE id = OLD.document_id) IN ('SUBMITTED','POSTED','VOID') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'document lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER document_lines_guard_delete BEFORE DELETE ON document_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM documents WHERE id = OLD.document_id) IN ('SUBMITTED','POSTED','VOID') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'document lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER payments_guard_update BEFORE UPDATE ON payments FOR EACH ROW
BEGIN
  IF OLD.status = 'VOID' OR (OLD.status = 'POSTED' AND (
       NEW.status <> 'VOID' OR NOT (NEW.number <=> OLD.number) OR NEW.amount <> OLD.amount
       OR NEW.party_id <> OLD.party_id OR NEW.payment_date <> OLD.payment_date)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted payments are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER payments_guard_delete BEFORE DELETE ON payments FOR EACH ROW
BEGIN
  IF OLD.status IN ('SUBMITTED','POSTED','VOID') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted payments cannot be deleted';
  END IF;
END;
-- @@
CREATE TRIGGER payment_allocations_guard_update BEFORE UPDATE ON payment_allocations FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'allocations are replaced, never edited';
-- @@
CREATE TRIGGER payment_allocations_guard_delete BEFORE DELETE ON payment_allocations FOR EACH ROW
BEGIN
  IF (SELECT status FROM payments WHERE id = OLD.payment_id) IN ('SUBMITTED','POSTED','VOID') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'allocations are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER bank_statement_lines_guard_update BEFORE UPDATE ON bank_statement_lines FOR EACH ROW
BEGIN
  IF NEW.amount <> OLD.amount OR NEW.line_date <> OLD.line_date OR NEW.bank_account_id <> OLD.bank_account_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'statement lines are bank records and cannot change';
  END IF;
END;
-- @@
INSERT INTO control_account_roles (code, label, default_account_code) VALUES
  ('AR_CONTROL','Accounts receivable control','1100'),
  ('AP_CONTROL','Accounts payable control','2000'),
  ('FX_GAIN_LOSS','Realised exchange gain or loss','7100');
-- @@
INSERT INTO subledgers (code, label, party_label, party_plural, document_plural, settlement_label, settlement_plural, number_prefix, control_role, control_side, on_account_type, sort_order) VALUES
  ('AR','Accounts Receivable','Customer','Customers','Invoices','Receipt','Receipts','RCT','AR_CONTROL','DEBIT','CUSTOMER_ON_ACCOUNT',1),
  ('AP','Accounts Payable','Vendor','Vendors','Bills','Payment','Payments','PAY','AP_CONTROL','CREDIT','VENDOR_ON_ACCOUNT',2);
-- @@
INSERT INTO document_types (code, ledger_code, label, direction, number_prefix, is_system, sort_order) VALUES
  ('SALES_INVOICE','AR','Sales invoice',1,'INV',0,1),
  ('SALES_DEBIT_NOTE','AR','Debit note',1,'DN',0,2),
  ('SALES_CREDIT_NOTE','AR','Credit note',-1,'CN',0,3),
  ('CUSTOMER_ON_ACCOUNT','AR','Unapplied receipt',-1,'UNA',1,4),
  ('PURCHASE_BILL','AP','Purchase bill',1,'BILL',0,1),
  ('VENDOR_CREDIT_NOTE','AP','Vendor credit note',-1,'VCN',0,2),
  ('VENDOR_ON_ACCOUNT','AP','Unapplied payment',-1,'UNP',1,3);
-- @@
INSERT INTO aging_buckets (sort_order, label, from_days, to_days) VALUES
  (1,'Not due',-1000000,0),(2,'1–30 days',1,30),(3,'31–60 days',31,60),(4,'61–90 days',61,90),(5,'Over 90 days',91,NULL);
-- @@
INSERT INTO platform_settings (setting_key, value, description) VALUES
  ('bank_match_days','3','Days either side of a statement date that auto-match will search');
-- @@
INSERT INTO permissions (code, description) VALUES
  ('subledger.manage','Maintain customers and vendors, and prepare invoices, bills and payments'),
  ('bank.manage','Maintain bank accounts, import statements and reconcile');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ACCOUNTANT','subledger.manage'),('ACCOUNTANT','bank.manage'),
  ('CONTROLLER','subledger.manage'),('CONTROLLER','bank.manage'),('ADMIN','bank.manage');
-- @@
UPDATE modules SET route = '/ledgers/ar', permission_code = 'ledger.read' WHERE code = 'receivable';
-- @@
UPDATE modules SET route = '/ledgers/ap', permission_code = 'ledger.read' WHERE code = 'payable';
-- @@
UPDATE modules SET route = '/banking', permission_code = 'ledger.read' WHERE code = 'bank-rec';
-- @@
INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag) VALUES
  ('STANDARD','7100','Realised exchange gain or loss','OTHER_INCOME','OPERATING');
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, '7100', 'Realised exchange gain or loss', 'OTHER_INCOME', 'OPERATING', UTC_TIMESTAMP(3)
  FROM tenants t WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND a.code = '7100');
-- @@
INSERT INTO control_accounts (tenant_id, role_code, account_id)
  SELECT a.tenant_id, r.code, a.id FROM control_account_roles r JOIN accounts a ON a.code = r.default_account_code;
