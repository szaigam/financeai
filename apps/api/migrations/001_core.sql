-- Core schema for MySQL 8 and MariaDB 10.4+. Statements are split on lines containing only "-- @@".
-- Trigger creation needs SUPER or log_bin_trust_function_creators=1 when binary logging is on.

CREATE TABLE currencies (
  code CHAR(3) PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  minor_units TINYINT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE jurisdictions (
  code CHAR(2) PRIMARY KEY,
  name VARCHAR(96) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE accounting_standards (
  code VARCHAR(16) PRIMARY KEY,
  name VARCHAR(96) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE permissions (
  code VARCHAR(48) PRIMARY KEY,
  description VARCHAR(160) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE roles (
  code VARCHAR(32) PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  description VARCHAR(160) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE role_permissions (
  role_code VARCHAR(32) NOT NULL,
  permission_code VARCHAR(48) NOT NULL,
  PRIMARY KEY (role_code, permission_code),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_code) REFERENCES roles(code),
  CONSTRAINT fk_rp_permission FOREIGN KEY (permission_code) REFERENCES permissions(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE cash_flow_tags (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE account_subtypes (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  account_type VARCHAR(16) NOT NULL,
  statement CHAR(2) NOT NULL,
  section VARCHAR(32) NOT NULL,
  normal_side VARCHAR(6) NOT NULL,
  is_debt BOOLEAN NOT NULL DEFAULT FALSE,
  default_cash_flow_tag VARCHAR(16) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_subtype_type CHECK (account_type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
  CONSTRAINT chk_subtype_statement CHECK (statement IN ('BS','PL')),
  CONSTRAINT chk_subtype_side CHECK (normal_side IN ('DEBIT','CREDIT')),
  CONSTRAINT fk_subtype_tag FOREIGN KEY (default_cash_flow_tag) REFERENCES cash_flow_tags(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE statement_lines (
  statement VARCHAR(8) NOT NULL,
  line_key VARCHAR(32) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  label VARCHAR(96) NOT NULL,
  emphasis BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL,
  PRIMARY KEY (statement, line_key, kind),
  CONSTRAINT chk_line_kind CHECK (kind IN ('SECTION','TOTAL','LABEL'))
) ENGINE=InnoDB;
-- @@
CREATE TABLE kpi_definitions (
  kpi_key VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  formula VARCHAR(160) NOT NULL,
  lower_is_better BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL,
  CONSTRAINT chk_kpi_kind CHECK (kind IN ('amount','ratio'))
) ENGINE=InnoDB;
-- @@
CREATE TABLE dashboard_charts (
  chart_key VARCHAR(32) PRIMARY KEY,
  title VARCHAR(64) NOT NULL,
  source_note VARCHAR(96) NOT NULL,
  mark VARCHAR(8) NOT NULL,
  series VARCHAR(255) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_chart_mark CHECK (mark IN ('bar','line','area','polarity'))
) ENGINE=InnoDB;
-- @@
CREATE TABLE role_kpis (
  role_code VARCHAR(32) NOT NULL,
  kpi_key VARCHAR(32) NOT NULL,
  PRIMARY KEY (role_code, kpi_key),
  CONSTRAINT fk_rk_role FOREIGN KEY (role_code) REFERENCES roles(code),
  CONSTRAINT fk_rk_kpi FOREIGN KEY (kpi_key) REFERENCES kpi_definitions(kpi_key)
) ENGINE=InnoDB;
-- @@
CREATE TABLE observation_rules (
  id INT PRIMARY KEY,
  metric VARCHAR(32) NOT NULL,
  title VARCHAR(64) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  rise_is_bad BOOLEAN NOT NULL DEFAULT FALSE,
  threshold_pct DECIMAL(7,2) NOT NULL DEFAULT 0,
  calculation VARCHAR(160) NOT NULL,
  sort_order INT NOT NULL,
  CONSTRAINT chk_rule_kind CHECK (kind IN ('CHANGE','NEGATIVE'))
) ENGINE=InnoDB;
-- @@
CREATE TABLE platform_settings (
  setting_key VARCHAR(48) PRIMARY KEY,
  value VARCHAR(160) NOT NULL,
  description VARCHAR(160) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE modules (
  code VARCHAR(48) PRIMARY KEY,
  parent_code VARCHAR(48) NULL,
  label VARCHAR(64) NOT NULL,
  icon VARCHAR(32) NULL,
  route VARCHAR(96) NULL,
  permission_code VARCHAR(48) NULL,
  sort_order INT NOT NULL,
  CONSTRAINT fk_module_parent FOREIGN KEY (parent_code) REFERENCES modules(code),
  CONSTRAINT fk_module_permission FOREIGN KEY (permission_code) REFERENCES permissions(code),
  INDEX idx_module_parent (parent_code, sort_order)
) ENGINE=InnoDB;
-- @@
CREATE TABLE dimension_types (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(48) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE account_templates (
  template_code VARCHAR(32) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  subtype VARCHAR(32) NOT NULL,
  cash_flow_tag VARCHAR(16) NOT NULL,
  PRIMARY KEY (template_code, code),
  CONSTRAINT fk_template_subtype FOREIGN KEY (subtype) REFERENCES account_subtypes(code),
  CONSTRAINT fk_template_tag FOREIGN KEY (cash_flow_tag) REFERENCES cash_flow_tags(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE tenants (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
-- @@
CREATE TABLE users (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  locale VARCHAR(16) NOT NULL DEFAULT 'en',
  time_zone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  all_entities BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE user_roles (
  user_id CHAR(36) NOT NULL,
  role_code VARCHAR(32) NOT NULL,
  PRIMARY KEY (user_id, role_code),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_user_roles_role FOREIGN KEY (role_code) REFERENCES roles(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE legal_entities (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  jurisdiction_code CHAR(2) NOT NULL,
  functional_currency CHAR(3) NOT NULL,
  fiscal_year_start_month TINYINT NOT NULL,
  standard_code VARCHAR(16) NOT NULL,
  next_journal_number BIGINT NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_entity_fy CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  CONSTRAINT fk_entity_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_entity_currency FOREIGN KEY (functional_currency) REFERENCES currencies(code),
  CONSTRAINT fk_entity_jurisdiction FOREIGN KEY (jurisdiction_code) REFERENCES jurisdictions(code),
  CONSTRAINT fk_entity_standard FOREIGN KEY (standard_code) REFERENCES accounting_standards(code),
  INDEX idx_entity_tenant (tenant_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE user_entities (
  user_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  PRIMARY KEY (user_id, entity_id),
  CONSTRAINT fk_ue_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_ue_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE accounts (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  subtype VARCHAR(32) NOT NULL,
  cash_flow_tag VARCHAR(16) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_account_code UNIQUE (tenant_id, code),
  CONSTRAINT fk_account_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_account_subtype FOREIGN KEY (subtype) REFERENCES account_subtypes(code),
  CONSTRAINT fk_account_tag FOREIGN KEY (cash_flow_tag) REFERENCES cash_flow_tags(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE dimensions (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  type_code VARCHAR(16) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_dimension UNIQUE (tenant_id, type_code, code),
  CONSTRAINT fk_dimension_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_dimension_type FOREIGN KEY (type_code) REFERENCES dimension_types(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE exchange_rates (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  from_currency CHAR(3) NOT NULL,
  to_currency CHAR(3) NOT NULL,
  rate_date DATE NOT NULL,
  rate DECIMAL(19,10) NOT NULL,
  source VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_rate UNIQUE (tenant_id, from_currency, to_currency, rate_date),
  CONSTRAINT chk_rate_positive CHECK (rate > 0),
  CONSTRAINT chk_rate_pair CHECK (from_currency <> to_currency),
  CONSTRAINT fk_rate_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  CONSTRAINT fk_rate_from FOREIGN KEY (from_currency) REFERENCES currencies(code),
  CONSTRAINT fk_rate_to FOREIGN KEY (to_currency) REFERENCES currencies(code)
) ENGINE=InnoDB;
-- @@
CREATE TABLE accounting_periods (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  name VARCHAR(32) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
  closed_by CHAR(36) NULL,
  closed_at DATETIME(3) NULL,
  CONSTRAINT uq_period UNIQUE (entity_id, start_date),
  CONSTRAINT chk_period_dates CHECK (end_date >= start_date),
  CONSTRAINT chk_period_status CHECK (status IN ('OPEN','CLOSED')),
  CONSTRAINT fk_period_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE journals (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  entity_id CHAR(36) NOT NULL,
  period_id CHAR(36) NOT NULL,
  number VARCHAR(32) NULL,
  journal_date DATE NOT NULL,
  reference VARCHAR(64) NULL,
  narration VARCHAR(500) NOT NULL,
  source VARCHAR(16) NOT NULL DEFAULT 'MANUAL',
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  created_by CHAR(36) NOT NULL,
  submitted_by CHAR(36) NULL,
  approved_by CHAR(36) NULL,
  rejected_by CHAR(36) NULL,
  rejection_reason VARCHAR(500) NULL,
  posted_by CHAR(36) NULL,
  posted_at DATETIME(3) NULL,
  reversal_of_id CHAR(36) NULL,
  reversed_by_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  CONSTRAINT uq_journal_number UNIQUE (entity_id, number),
  CONSTRAINT chk_journal_status CHECK (status IN ('DRAFT','PENDING_APPROVAL','APPROVED','POSTED','REJECTED','REVERSED')),
  CONSTRAINT chk_maker_checker CHECK (approved_by IS NULL OR approved_by <> created_by),
  CONSTRAINT fk_journal_entity FOREIGN KEY (entity_id) REFERENCES legal_entities(id),
  CONSTRAINT fk_journal_period FOREIGN KEY (period_id) REFERENCES accounting_periods(id),
  INDEX idx_journal_lookup (tenant_id, entity_id, status, journal_date)
) ENGINE=InnoDB;
-- @@
CREATE TABLE journal_lines (
  id CHAR(36) PRIMARY KEY,
  tenant_id CHAR(36) NOT NULL,
  journal_id CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  account_id CHAR(36) NOT NULL,
  description VARCHAR(255) NULL,
  txn_currency CHAR(3) NOT NULL,
  txn_debit DECIMAL(19,4) NOT NULL DEFAULT 0,
  txn_credit DECIMAL(19,4) NOT NULL DEFAULT 0,
  exchange_rate DECIMAL(19,10) NOT NULL DEFAULT 1,
  base_debit DECIMAL(19,4) NOT NULL DEFAULT 0,
  base_credit DECIMAL(19,4) NOT NULL DEFAULT 0,
  CONSTRAINT uq_line UNIQUE (journal_id, line_no),
  CONSTRAINT fk_line_journal FOREIGN KEY (journal_id) REFERENCES journals(id),
  CONSTRAINT fk_line_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  CONSTRAINT fk_line_currency FOREIGN KEY (txn_currency) REFERENCES currencies(code),
  INDEX idx_line_account (tenant_id, account_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE journal_line_dimensions (
  line_id CHAR(36) NOT NULL,
  dimension_id CHAR(36) NOT NULL,
  PRIMARY KEY (line_id, dimension_id),
  CONSTRAINT fk_ld_line FOREIGN KEY (line_id) REFERENCES journal_lines(id),
  CONSTRAINT fk_ld_dimension FOREIGN KEY (dimension_id) REFERENCES dimensions(id),
  INDEX idx_ld_dimension (dimension_id)
) ENGINE=InnoDB;
-- @@
CREATE TABLE audit_log (
  seq BIGINT PRIMARY KEY AUTO_INCREMENT,
  id CHAR(36) NOT NULL UNIQUE,
  tenant_id CHAR(36) NOT NULL,
  actor_id CHAR(36) NOT NULL,
  actor_name VARCHAR(160) NOT NULL,
  action VARCHAR(64) NOT NULL,
  subject_type VARCHAR(32) NOT NULL,
  subject_id CHAR(36) NOT NULL,
  detail TEXT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_audit_subject (tenant_id, subject_type, subject_id),
  INDEX idx_audit_time (tenant_id, seq)
) ENGINE=InnoDB;
-- @@
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
-- @@
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
-- @@
CREATE TRIGGER journals_guard_delete BEFORE DELETE ON journals FOR EACH ROW
BEGIN
  IF OLD.status IN ('POSTED','REVERSED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted journals cannot be deleted';
  END IF;
END;
-- @@
CREATE TRIGGER journals_guard_update BEFORE UPDATE ON journals FOR EACH ROW
BEGIN
  DECLARE v_period_status VARCHAR(16);
  DECLARE v_lines INT;
  DECLARE v_debit DECIMAL(38,4);
  DECLARE v_credit DECIMAL(38,4);

  IF OLD.status = 'REVERSED' OR (OLD.status = 'POSTED' AND (
       NEW.status <> 'REVERSED'
       OR NOT (NEW.number <=> OLD.number)
       OR NEW.entity_id <> OLD.entity_id
       OR NEW.period_id <> OLD.period_id
       OR NEW.journal_date <> OLD.journal_date
       OR NEW.narration <> OLD.narration
       OR NOT (NEW.reference <=> OLD.reference)
       OR NOT (NEW.posted_by <=> OLD.posted_by)
       OR NOT (NEW.posted_at <=> OLD.posted_at)
       OR NEW.created_by <> OLD.created_by
       OR NOT (NEW.approved_by <=> OLD.approved_by))) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted journals are immutable';
  END IF;

  IF NEW.status = 'POSTED' AND OLD.status <> 'POSTED' THEN
    SELECT status INTO v_period_status FROM accounting_periods WHERE id = NEW.period_id;
    IF v_period_status <> 'OPEN' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'cannot post into a closed period';
    END IF;
    SELECT COUNT(*), COALESCE(SUM(base_debit), 0), COALESCE(SUM(base_credit), 0)
      INTO v_lines, v_debit, v_credit
      FROM journal_lines WHERE journal_id = NEW.id;
    IF v_lines < 2 OR v_debit <> v_credit THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'cannot post an unbalanced journal';
    END IF;
  END IF;
END;
-- @@
CREATE TRIGGER journal_lines_guard_insert BEFORE INSERT ON journal_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM journals WHERE id = NEW.journal_id) IN ('POSTED','REVERSED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted journals are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER journal_lines_guard_update BEFORE UPDATE ON journal_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM journals WHERE id = OLD.journal_id) IN ('PENDING_APPROVAL','APPROVED','POSTED','REVERSED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER journal_lines_guard_delete BEFORE DELETE ON journal_lines FOR EACH ROW
BEGIN
  IF (SELECT status FROM journals WHERE id = OLD.journal_id) IN ('PENDING_APPROVAL','APPROVED','POSTED','REVERSED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal lines are locked once submitted';
  END IF;
END;
-- @@
CREATE TRIGGER journal_line_dimensions_guard_insert BEFORE INSERT ON journal_line_dimensions FOR EACH ROW
BEGIN
  IF (SELECT j.status FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE l.id = NEW.line_id)
     IN ('POSTED','REVERSED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'posted journals are immutable';
  END IF;
END;
-- @@
CREATE TRIGGER journal_line_dimensions_guard_update BEFORE UPDATE ON journal_line_dimensions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal lines are locked once submitted';
-- @@
CREATE TRIGGER journal_line_dimensions_guard_delete BEFORE DELETE ON journal_line_dimensions FOR EACH ROW
BEGIN
  IF (SELECT j.status FROM journal_lines l JOIN journals j ON j.id = l.journal_id WHERE l.id = OLD.line_id)
     IN ('PENDING_APPROVAL','APPROVED','POSTED','REVERSED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'journal lines are locked once submitted';
  END IF;
END;
