-- Uploaded financial statements. Each upload is mapped line by line to accounts, then posted as ordinary journals through
-- approval, so every report, ratio, plan, model and risk measure reads it exactly as it reads bookkeeping.

INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag) VALUES ('STANDARD','3100','Retained earnings','EQUITY','FINANCING');
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.subtype, x.cash_flow_tag, UTC_TIMESTAMP(3)
  FROM tenants t JOIN account_templates x ON x.template_code = 'STANDARD' AND x.code = '3100'
  WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND a.code = x.code);
-- @@
INSERT INTO control_account_roles (code, label, default_account_code, subledger_only) VALUES ('RETAINED_EARNINGS','Retained earnings','3100',FALSE);
-- @@
INSERT INTO control_accounts (tenant_id, role_code, account_id)
  SELECT a.tenant_id, 'RETAINED_EARNINGS', a.id FROM accounts a WHERE a.code = '3100';
-- @@
CREATE TABLE statement_kinds (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  statement CHAR(2) NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO statement_kinds (code, label, statement, sort_order) VALUES ('INCOME','Income statement','PL',1),('BALANCE','Balance sheet','BS',2),('CASH_FLOW','Cash flow statement',NULL,3);
-- @@
CREATE TABLE statement_frequencies (code VARCHAR(16) PRIMARY KEY, label VARCHAR(48) NOT NULL, months INT NOT NULL, sort_order INT NOT NULL) ENGINE=InnoDB;
-- @@
INSERT INTO statement_frequencies (code, label, months, sort_order) VALUES ('ANNUAL','Annual',12,1),('HALF_YEAR','Half-yearly',6,2),('QUARTERLY','Quarterly',3,3),('MONTHLY','Monthly',1,4);
-- @@
-- Labels that are subtotals rather than lines. They are suggested as ignored, so nothing is counted twice.
CREATE TABLE statement_total_patterns (pattern VARCHAR(64) PRIMARY KEY) ENGINE=InnoDB;
-- @@
INSERT INTO statement_total_patterns (pattern) VALUES ('total'),('gross profit'),('operating profit'),('profit before'),('profit after'),('profit for'),('net income'),('net profit'),
  ('net loss'),('ebitda'),('ebit'),('net assets'),('net current assets'),('working capital'),('net cash'),('cash at end'),('cash at beginning'),('closing cash'),('opening cash');
-- @@
CREATE TABLE statement_imports (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  frequency_code VARCHAR(16) NOT NULL DEFAULT 'ANNUAL',
  expenses_negative BOOLEAN NOT NULL DEFAULT FALSE,
  retained_account_id CHAR(36) NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'DRAFT',
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  INDEX idx_statement_import (entity_id, created_at),
  CONSTRAINT chk_statement_import_status CHECK (status IN ('DRAFT','SUBMITTED','POSTED','REJECTED')),
  CONSTRAINT fk_stmt_import_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_stmt_import_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_stmt_import_frequency FOREIGN KEY (frequency_code) REFERENCES statement_frequencies(code),
  CONSTRAINT fk_stmt_import_retained FOREIGN KEY (retained_account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE statement_import_columns (
  import_id CHAR(36) NOT NULL,
  kind_code VARCHAR(16) NOT NULL,
  column_no INT NOT NULL,
  heading VARCHAR(64) NOT NULL,
  period_end DATE NULL,
  PRIMARY KEY (import_id, kind_code, column_no),
  CONSTRAINT fk_stmt_column_import FOREIGN KEY (import_id) REFERENCES statement_imports(id),
  CONSTRAINT fk_stmt_column_kind FOREIGN KEY (kind_code) REFERENCES statement_kinds(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE statement_import_lines (
  import_id CHAR(36) NOT NULL,
  kind_code VARCHAR(16) NOT NULL,
  line_no INT NOT NULL,
  line_key VARCHAR(160) NOT NULL,
  label VARCHAR(255) NOT NULL,
  amounts TEXT NOT NULL,
  PRIMARY KEY (import_id, kind_code, line_no),
  CONSTRAINT fk_stmt_line_import FOREIGN KEY (import_id) REFERENCES statement_imports(id)
) ENGINE=InnoDB;
-- @@
-- What each client's line means, remembered so the next upload maps itself.
CREATE TABLE statement_line_maps (
  entity_id CHAR(36) NOT NULL,
  kind_code VARCHAR(16) NOT NULL,
  line_key VARCHAR(160) NOT NULL,
  treatment VARCHAR(16) NOT NULL,
  account_id CHAR(36) NULL,
  updated_by CHAR(36) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (entity_id, kind_code, line_key),
  CONSTRAINT chk_stmt_treatment CHECK (treatment IN ('ACCOUNT','IGNORE','NET_CASH_CHANGE')),
  CONSTRAINT chk_stmt_account CHECK ((treatment = 'ACCOUNT') = (account_id IS NOT NULL)),
  CONSTRAINT fk_stmt_map_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_stmt_map_account FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE statement_import_journals (
  import_id CHAR(36) NOT NULL,
  journal_id CHAR(36) NOT NULL,
  period_end DATE NOT NULL,
  PRIMARY KEY (import_id, journal_id),
  CONSTRAINT fk_stmt_journal_import FOREIGN KEY (import_id) REFERENCES statement_imports(id),
  CONSTRAINT fk_stmt_journal FOREIGN KEY (journal_id) REFERENCES journals(id)
) ENGINE=InnoDB;
-- @@
INSERT INTO master_definitions (table_name, group_code, label, description, mode, locked_columns, sort_order) VALUES
  ('statement_kinds','ACCOUNTING','Uploaded statement types','Statements a client can upload.','EDIT','statement',11),
  ('statement_frequencies','ACCOUNTING','Uploaded statement frequencies','How long each uploaded column covers.','FULL','',12),
  ('statement_total_patterns','ACCOUNTING','Subtotal wording','Line names treated as subtotals and suggested as ignored.','FULL','',13);
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, always_included, sort_order) VALUES ('clients','workspace','Client Companies','/clients','ledger.read',1,2);
