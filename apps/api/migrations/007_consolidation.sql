-- Intercompany and consolidation. Intercompany transactions and revaluation post through journal approval.
-- Consolidation itself is a separate layer: eliminations are derived on request and adjustments live in their
-- own tables, so nothing here ever writes to an entity ledger.

INSERT INTO permissions (code, description) VALUES
  ('consolidation.manage','Maintain groups, raise intercompany transactions, revaluations and consolidation adjustments'),
  ('consolidation.approve','Approve or void consolidation adjustments');
-- @@
INSERT INTO role_permissions (role_code, permission_code) VALUES
  ('ACCOUNTANT','consolidation.manage'),('CONTROLLER','consolidation.manage'),('CONTROLLER','consolidation.approve'),
  ('CFO','consolidation.approve');
-- @@
INSERT INTO control_account_roles (code, label, default_account_code, subledger_only) VALUES
  ('IC_RECEIVABLE','Intercompany receivables','1180',TRUE),
  ('IC_PAYABLE','Intercompany payables','2180',TRUE),
  ('IC_LOAN_RECEIVABLE','Intercompany loans receivable','1685',TRUE),
  ('IC_LOAN_PAYABLE','Intercompany loans payable','2585',TRUE),
  ('IC_DIVIDEND_INCOME','Dividend income from group entities','7390',FALSE),
  ('DIVIDENDS_DECLARED','Dividends declared','3190',FALSE),
  ('INVESTMENT_IN_SUBSIDIARY','Investments in subsidiaries','1680',FALSE),
  ('FX_REVALUATION_ASSET','Revaluation of foreign receivables','1195',TRUE),
  ('FX_REVALUATION_LIABILITY','Revaluation of foreign payables','2195',TRUE),
  ('CONS_GOODWILL','Goodwill on consolidation','1690',TRUE),
  ('CONS_IC_DIFFERENCE','Intercompany differences on consolidation','1695',TRUE),
  ('CONS_TRANSLATION_RESERVE','Foreign currency translation reserve','3180',TRUE),
  ('CONS_NCI','Non-controlling interests','3185',TRUE);
-- @@
INSERT INTO account_templates (template_code, code, name, subtype, cash_flow_tag) VALUES
  ('STANDARD','1180','Intercompany receivables','RECEIVABLES','OPERATING'),
  ('STANDARD','1195','Revaluation of foreign receivables','RECEIVABLES','OPERATING'),
  ('STANDARD','1680','Investments in subsidiaries','NON_CURRENT_ASSET','INVESTING'),
  ('STANDARD','1685','Intercompany loans receivable','NON_CURRENT_ASSET','INVESTING'),
  ('STANDARD','1690','Goodwill on consolidation','NON_CURRENT_ASSET','NON_CASH'),
  ('STANDARD','1695','Intercompany differences on consolidation','OTHER_CURRENT_ASSET','OPERATING'),
  ('STANDARD','2180','Intercompany payables','PAYABLES','OPERATING'),
  ('STANDARD','2195','Revaluation of foreign payables','PAYABLES','OPERATING'),
  ('STANDARD','2585','Intercompany loans payable','LONG_TERM_DEBT','FINANCING'),
  ('STANDARD','3180','Foreign currency translation reserve','EQUITY','FINANCING'),
  ('STANDARD','3185','Non-controlling interests','EQUITY','FINANCING'),
  ('STANDARD','3190','Dividends declared','EQUITY','FINANCING'),
  ('STANDARD','4890','Intercompany service income','OTHER_INCOME','OPERATING'),
  ('STANDARD','6490','Intercompany charges','OPEX','OPERATING'),
  ('STANDARD','7390','Dividend income from group entities','OTHER_INCOME','OPERATING');
-- @@
INSERT INTO accounts (id, tenant_id, code, name, subtype, cash_flow_tag, created_at)
  SELECT UUID(), t.id, x.code, x.name, x.subtype, x.cash_flow_tag, UTC_TIMESTAMP(3)
  FROM tenants t JOIN account_templates x ON x.template_code = 'STANDARD'
    AND x.code IN ('1180','1195','1680','1685','1690','1695','2180','2195','2585','3180','3185','3190','4890','6490','7390')
  WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.tenant_id = t.id AND a.code = x.code);
-- @@
INSERT INTO control_accounts (tenant_id, role_code, account_id)
  SELECT a.tenant_id, r.code, a.id FROM control_account_roles r JOIN accounts a ON a.code = r.default_account_code
  WHERE r.code IN ('IC_RECEIVABLE','IC_PAYABLE','IC_LOAN_RECEIVABLE','IC_LOAN_PAYABLE','IC_DIVIDEND_INCOME','DIVIDENDS_DECLARED',
    'INVESTMENT_IN_SUBSIDIARY','FX_REVALUATION_ASSET','FX_REVALUATION_LIABILITY','CONS_GOODWILL','CONS_IC_DIFFERENCE',
    'CONS_TRANSLATION_RESERVE','CONS_NCI');
-- @@
-- Which balances count as monetary, by subtype or by control role. AR and AP are valued from open documents.
CREATE TABLE fx_monetary_classes (
  class_type VARCHAR(8) NOT NULL,
  code VARCHAR(32) NOT NULL,
  PRIMARY KEY (class_type, code),
  CONSTRAINT chk_fx_class CHECK (class_type IN ('SUBTYPE','ROLE'))
) ENGINE=InnoDB;
-- @@
INSERT INTO fx_monetary_classes (class_type, code) VALUES
  ('SUBTYPE','CASH'),('SUBTYPE','RECEIVABLES'),('SUBTYPE','OTHER_CURRENT_ASSET'),('SUBTYPE','PAYABLES'),
  ('SUBTYPE','OTHER_CURRENT_LIABILITY'),('SUBTYPE','SHORT_TERM_DEBT'),('SUBTYPE','LONG_TERM_DEBT'),
  ('SUBTYPE','OTHER_NON_CURRENT_LIABILITY'),('ROLE','IC_LOAN_RECEIVABLE');
-- @@
-- A null account means the person chooses it, usually a bank, income or expense account.
CREATE TABLE intercompany_types (
  code VARCHAR(24) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  balance_kind VARCHAR(8) NOT NULL,
  from_label VARCHAR(32) NOT NULL,
  to_label VARCHAR(32) NOT NULL,
  from_debit_role VARCHAR(32) NULL,
  from_credit_role VARCHAR(32) NULL,
  to_debit_role VARCHAR(32) NULL,
  to_credit_role VARCHAR(32) NULL,
  from_account_hint VARCHAR(64) NOT NULL,
  to_account_hint VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_ic_kind CHECK (balance_kind IN ('TRADE','LOAN'))
) ENGINE=InnoDB;
-- @@
INSERT INTO intercompany_types VALUES
  ('CHARGE','Charge or sale between entities','TRADE','Charging entity','Charged entity','IC_RECEIVABLE',NULL,NULL,'IC_PAYABLE','Income account','Expense account',1),
  ('SETTLEMENT','Settlement of a balance','TRADE','Receiving entity','Paying entity',NULL,'IC_RECEIVABLE','IC_PAYABLE',NULL,'Bank account received into','Bank account paid from',2),
  ('LOAN','Loan advanced','LOAN','Lender','Borrower','IC_LOAN_RECEIVABLE',NULL,NULL,'IC_LOAN_PAYABLE','Bank account paid from','Bank account received into',3),
  ('LOAN_REPAYMENT','Loan repayment','LOAN','Lender','Borrower',NULL,'IC_LOAN_RECEIVABLE','IC_LOAN_PAYABLE',NULL,'Bank account received into','Bank account paid from',4),
  ('DIVIDEND','Dividend declared to a group entity','TRADE','Receiving entity','Declaring entity','IC_RECEIVABLE','IC_DIVIDEND_INCOME','DIVIDENDS_DECLARED','IC_PAYABLE','','',5);
-- @@
CREATE TABLE consolidation_groups (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  presentation_currency CHAR(3) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_cons_group UNIQUE (tenant_id, code),
  CONSTRAINT fk_cons_group_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_cons_group_currency FOREIGN KEY (presentation_currency) REFERENCES currencies(code)
) ENGINE=InnoDB;
-- @@
-- Dated ownership: one row per stake, so a change in holding is a new row and history never restates.
-- investment_cost is the consideration for that row, in the holder's functional currency.
CREATE TABLE group_members (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  group_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  holder_entity_id CHAR(36) NULL,
  ownership_percent DECIMAL(9,4) NOT NULL,
  investment_cost DECIMAL(19,4) NOT NULL DEFAULT 0,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_group_member UNIQUE (group_id, entity_id, effective_from),
  CONSTRAINT chk_member_percent CHECK (ownership_percent > 0 AND ownership_percent <= 100),
  CONSTRAINT chk_member_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_member_holder CHECK (holder_entity_id IS NULL OR holder_entity_id <> entity_id),
  CONSTRAINT fk_member_group FOREIGN KEY (group_id) REFERENCES consolidation_groups(id),
  CONSTRAINT fk_member_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_member_holder FOREIGN KEY (holder_entity_id) REFERENCES legal_entities(id),
  INDEX idx_member_group (tenant_id, group_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE intercompany_transactions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  group_id CHAR(36) NOT NULL,
  number VARCHAR(32) NOT NULL,
  type_code VARCHAR(24) NOT NULL,
  from_entity_id CHAR(36) NOT NULL,
  to_entity_id CHAR(36) NOT NULL,
  transaction_date DATE NOT NULL,
  currency CHAR(3) NOT NULL,
  amount DECIMAL(19,4) NOT NULL,
  from_rate DECIMAL(19,10) NOT NULL,
  to_rate DECIMAL(19,10) NOT NULL,
  reference VARCHAR(64) NULL,
  narration VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  from_journal_id CHAR(36) NULL,
  to_journal_id CHAR(36) NULL,
  from_posted BOOLEAN NOT NULL DEFAULT FALSE,
  to_posted BOOLEAN NOT NULL DEFAULT FALSE,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_ic_number UNIQUE (group_id, number),
  CONSTRAINT chk_ic_amount CHECK (amount > 0),
  CONSTRAINT chk_ic_pair CHECK (from_entity_id <> to_entity_id),
  CONSTRAINT chk_ic_status CHECK (status IN ('PENDING','PART_POSTED','POSTED','REJECTED','ONE_SIDED','PART_REVERSED','REVERSED')),
  CONSTRAINT fk_ic_group FOREIGN KEY (group_id) REFERENCES consolidation_groups(id),
  CONSTRAINT fk_ic_type FOREIGN KEY (type_code) REFERENCES intercompany_types(code),
  CONSTRAINT fk_ic_from FOREIGN KEY (from_entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_ic_to FOREIGN KEY (to_entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_ic_currency FOREIGN KEY (currency) REFERENCES currencies(code),
  INDEX idx_ic_group (tenant_id, group_id, transaction_date),
  INDEX idx_ic_from_journal (from_journal_id),
  INDEX idx_ic_to_journal (to_journal_id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER intercompany_guard_update BEFORE UPDATE ON intercompany_transactions FOR EACH ROW
BEGIN
  IF NEW.amount <> OLD.amount OR NEW.currency <> OLD.currency OR NEW.from_rate <> OLD.from_rate OR NEW.to_rate <> OLD.to_rate
     OR NEW.from_entity_id <> OLD.from_entity_id OR NEW.to_entity_id <> OLD.to_entity_id
     OR NEW.transaction_date <> OLD.transaction_date OR NEW.type_code <> OLD.type_code THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'intercompany transactions cannot change once raised';
  END IF;
END;
-- @@
CREATE TRIGGER intercompany_guard_delete BEFORE DELETE ON intercompany_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'intercompany transactions cannot be deleted';
-- @@
CREATE TABLE fx_revaluation_runs (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  as_of DATE NOT NULL,
  net_gain DECIMAL(19,4) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED',
  journal_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_fx_run_status CHECK (status IN ('SUBMITTED','POSTED','VOID')),
  CONSTRAINT fk_fx_run_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_fx_run_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  CONSTRAINT fk_fx_run_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  INDEX idx_fx_run (tenant_id, entity_id, as_of)
) ENGINE=InnoDB;
-- @@
CREATE TABLE fx_revaluation_lines (
  run_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  account_id CHAR(36) NOT NULL,
  posted_account_id CHAR(36) NOT NULL,
  currency CHAR(3) NOT NULL,
  counterparty_entity_id CHAR(36) NULL,
  foreign_balance DECIMAL(19,4) NOT NULL,
  carrying DECIMAL(19,4) NOT NULL,
  rate DECIMAL(19,10) NOT NULL,
  revalued DECIMAL(19,4) NOT NULL,
  adjustment DECIMAL(19,4) NOT NULL,
  PRIMARY KEY (run_id, line_no),
  CONSTRAINT fk_fx_line_run FOREIGN KEY (run_id) REFERENCES fx_revaluation_runs(id),
  CONSTRAINT fk_fx_line_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_fx_line_posted FOREIGN KEY (posted_account_id) REFERENCES accounts(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER fx_revaluation_lines_guard_update BEFORE UPDATE ON fx_revaluation_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'revaluation lines cannot change';
-- @@
CREATE TRIGGER fx_revaluation_lines_guard_delete BEFORE DELETE ON fx_revaluation_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM fx_revaluation_runs WHERE id = OLD.run_id) IN ('POSTED','VOID') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'revaluation lines of a posted run cannot be deleted';
  END IF;
END;
-- @@
CREATE TABLE consolidation_adjustments (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  group_id CHAR(36) NOT NULL,
  number VARCHAR(32) NOT NULL,
  adjustment_date DATE NOT NULL,
  narration VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING_APPROVAL',
  total DECIMAL(19,4) NOT NULL,
  created_by CHAR(36) NOT NULL,
  approved_by CHAR(36) NULL,
  reason VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_cons_adj UNIQUE (group_id, number),
  CONSTRAINT chk_adj_status CHECK (status IN ('PENDING_APPROVAL','APPROVED','REJECTED','VOID')),
  CONSTRAINT chk_adj_checker CHECK (approved_by IS NULL OR approved_by <> created_by),
  CONSTRAINT fk_adj_group FOREIGN KEY (group_id) REFERENCES consolidation_groups(id),
  INDEX idx_adj_group (tenant_id, group_id, adjustment_date)
) ENGINE=InnoDB;
-- @@
CREATE TABLE consolidation_adjustment_lines (
  adjustment_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  account_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NULL,
  description VARCHAR(255) NULL,
  debit DECIMAL(19,4) NOT NULL DEFAULT 0,
  credit DECIMAL(19,4) NOT NULL DEFAULT 0,
  PRIMARY KEY (adjustment_id, line_no),
  CONSTRAINT fk_adj_line FOREIGN KEY (adjustment_id) REFERENCES consolidation_adjustments(id),
  CONSTRAINT fk_adj_line_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_adj_line_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER consolidation_adjustments_guard_update BEFORE UPDATE ON consolidation_adjustments FOR EACH ROW
BEGIN
  IF OLD.status IN ('REJECTED','VOID') OR (OLD.status = 'APPROVED' AND NEW.status <> 'VOID')
     OR NEW.total <> OLD.total OR NEW.adjustment_date <> OLD.adjustment_date OR NEW.narration <> OLD.narration THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consolidation adjustments cannot change once decided';
  END IF;
END;
-- @@
CREATE TRIGGER consolidation_adjustments_guard_delete BEFORE DELETE ON consolidation_adjustments FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consolidation adjustments cannot be deleted';
-- @@
CREATE TRIGGER consolidation_adjustment_lines_guard_update BEFORE UPDATE ON consolidation_adjustment_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consolidation adjustment lines cannot change';
-- @@
CREATE TRIGGER consolidation_adjustment_lines_guard_delete BEFORE DELETE ON consolidation_adjustment_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consolidation adjustment lines cannot be deleted';
-- @@
INSERT INTO statement_lines (statement, line_key, kind, label, emphasis, sort_order) VALUES
  ('CONS','retained','LABEL','Accumulated results brought forward',0,1),
  ('CONS','owners','LABEL','Attributable to owners of the parent',0,2),
  ('CONS','nci','LABEL','Attributable to non-controlling interests',0,3),
  ('CONS','translation','LABEL','Exchange differences on translating foreign operations',0,4),
  ('CONS','comprehensive','LABEL','Total comprehensive income',1,5),
  ('SOCE','capital','LABEL','Share capital and other equity',0,1),
  ('SOCE','results','LABEL','Accumulated results',0,2),
  ('SOCE','translation','LABEL','Translation reserve',0,3),
  ('SOCE','owners','LABEL','Equity of owners',0,4),
  ('SOCE','nci','LABEL','Non-controlling interests',0,5),
  ('SOCE','total','LABEL','Total equity',1,6),
  ('SOCE','opening','LABEL','Opening balance',0,7),
  ('SOCE','profit','LABEL','Profit for the period',0,8),
  ('SOCE','oci','LABEL','Exchange differences on translation',0,9),
  ('SOCE','movements','LABEL','Capital, dividends and changes in group holdings',0,10),
  ('SOCE','closing','LABEL','Closing balance',1,11);
-- @@
UPDATE modules SET route = '/consolidation', permission_code = 'ledger.read' WHERE code = 'intercompany';
-- @@
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order)
  SELECT x.code, 'accounts', x.label, x.route, 'reports.read', m.sort_order
  FROM (SELECT 'fx-revaluation' AS code, 'Currency Revaluation' AS label, '/consolidation/revaluation' AS route
        UNION ALL SELECT 'consolidated-statements', 'Consolidated Statements', '/consolidation/statements') x
  JOIN modules m ON m.code = 'intercompany';
